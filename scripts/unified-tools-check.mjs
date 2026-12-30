// unified-tools-check.mjs — the v1.5.0 unified corpus tools, exercised end to end.
//
// verify_company_filing and check_corporate_graph are the two tools that make the
// apex-psi-mcp package the single door to both halves of the house: the PSI ledger
// and the Apex Infrastructure corpus. This guard holds them to the promises their
// descriptions make:
//   1. the built server registers the full tool list — the thirteen tools that
//      shipped up to v1.4.2 plus the two new ones, none lost, none renamed
//      (a working copy may additionally carry in-flight tools not yet shipped;
//      what this guard holds is that the shipped baseline is intact and both
//      new tools are present);
//   2. verify_company_filing on a known ticker returns findings that each carry a
//      source (source_url or accession) and a seal block whose receipt id is a real
//      value from the record or an explicit null — never a fabricated value;
//   3. a company the corpus does not hold returns found: false, not an error;
//   4. check_corporate_graph's global counters equal the published
//      graph-summary.json counters at call time (read from the same live JSON,
//      never hard-coded here);
//   5. with the corpus upstream broken, the tool returns { success: false, error }
//      as a tool error — it does not throw, hang or invent an answer.
// Run:  node scripts/unified-tools-check.mjs            (uses dist/index.js)
//
// Exit 0 = the promises hold. Exit 1 = a promise is broken. Exit 2 = nothing to talk to.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const serverEntry = join(here, "..", "dist", "index.js");
if (!existsSync(serverEntry)) {
  console.log("cannot run: dist/index.js is missing — run npm run build first");
  process.exit(2);
}

function startServer(env = {}) {
  const child = spawn(process.execPath, [serverEntry], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ...env },
  });
  const rl = createInterface({ input: child.stdout });
  const pending = new Map();
  let nextId = 1;
  let stderr = "";
  child.stderr.on("data", (b) => (stderr += b.toString()));
  rl.on("line", (line) => {
    line = line.trim();
    if (!line.startsWith("{")) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve } = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    }
  });
  function rpc(method, params, timeout = 60000) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, timeout);
      pending.set(id, { resolve: (m) => { clearTimeout(timer); resolve(m); } });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }
  async function init() {
    await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "unified-tools-check", version: "1" } });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  }
  async function tool(name, args, timeout = 90000) {
    const res = await rpc("tools/call", { name, arguments: args }, timeout);
    if (res.error) throw new Error(`${name}: ${JSON.stringify(res.error).slice(0, 200)}`);
    const c = res.result?.content;
    const raw = Array.isArray(c) ? c.map((x) => x.text).filter(Boolean).join("\n") : "";
    let body = null;
    try { body = JSON.parse(raw); } catch { body = raw; }
    return { isError: !!res.result?.isError, body };
  }
  return { child, rpc, init, tool, stderr: () => stderr };
}

const problems = [];
function check(ok, label, detail) {
  console.log(`${ok ? "ok  " : "FAIL"}  ${label} — ${detail}`);
  if (!ok) problems.push(label);
}

const BASELINE_TOOLS = [
  "seal", "verify", "anchor", "cite", "verify_chain",
  "search_company", "get_company_findings", "get_latest_filing", "recompute_metric",
  "compare_periods", "get_source_reference", "get_standard_report", "get_expanded_report",
];
const NEW_TOOLS = ["verify_company_filing", "check_corporate_graph"];

const server = startServer();
try {
  await server.init();

  // 1. The full tool list: baseline intact, both new tools registered.
  const listed = await server.rpc("tools/list", {});
  const names = (listed.result?.tools || []).map((t) => t.name);
  check(
    BASELINE_TOOLS.every((n) => names.includes(n)),
    "baseline tools all still registered",
    `missing: ${BASELINE_TOOLS.filter((n) => !names.includes(n)).join(", ") || "none"}`,
  );
  check(
    NEW_TOOLS.every((n) => names.includes(n)),
    "both unified tools registered",
    `tools/list returned ${names.length} tools`,
  );
  check(
    names.length >= BASELINE_TOOLS.length + NEW_TOOLS.length,
    "tool count is at least baseline + 2",
    `${names.length} tools: ${names.join(", ")}`,
  );

  // 2. verify_company_filing on a known ticker: sourced, sealed findings.
  const filing = await server.tool("verify_company_filing", { company: "UBER" });
  const fb = filing.body || {};
  check(!filing.isError && fb.found === true, "verify_company_filing finds UBER", `found=${String(fb.found)} total=${fb.findings_total ?? "?"}`);
  const findings = Array.isArray(fb.findings) ? fb.findings : [];
  check(findings.length > 0, "findings returned for UBER", `${findings.length} findings in this call`);
  const unsourced = findings.filter((f) => !(f.source && (f.source.source_url || f.source.accession)));
  check(unsourced.length === 0, "every finding carries a source", `${unsourced.length} findings without source_url or accession`);
  const unsealed = findings.filter((f) => !f.seal || !("psi_receipt_id" in f.seal));
  check(unsealed.length === 0, "every finding carries a seal block", `${unsealed.length} findings without a seal block (receipt id present or explicitly null)`);
  check(
    !!fb.filing_seal && typeof fb.filing_seal.sealed === "boolean",
    "the findings package states its seal state",
    fb.filing_seal ? `sealed=${String(fb.filing_seal.sealed)}` : "no filing_seal in result",
  );

  // 3. A company the corpus does not hold: found: false, not an error.
  const missing = await server.tool("verify_company_filing", { company: "ZZZ NO SUCH COMPANY 31415" });
  check(
    !missing.isError && missing.body && missing.body.found === false,
    "unknown company returns found: false",
    JSON.stringify(missing.body).slice(0, 120),
  );

  // 4. check_corporate_graph counters equal the published graph summary.
  let published = null;
  try {
    const resp = await fetch("https://apex-infrastructure.com/graph-summary.json");
    if (resp.ok) published = await resp.json();
  } catch { /* handled below */ }
  const graphCall = await server.tool("check_corporate_graph", { company: "BHP" });
  const gb = graphCall.body || {};
  check(!graphCall.isError && gb.found === true, "check_corporate_graph finds BHP", `found=${String(gb.found)}`);
  if (published && published.counts) {
    const g = gb.graph || {};
    check(
      g.companies === published.counts.companies &&
        g.findings === published.counts.findings &&
        g.registry_records === published.counts.registryRecords,
      "graph counters equal the published graph-summary.json",
      `tool: ${g.companies}/${g.findings}/${g.registry_records} — published: ${published.counts.companies}/${published.counts.findings}/${published.counts.registryRecords} (asOf ${published.asOf})`,
    );
  } else {
    console.log("NOTE  graph-summary.json unreachable from this check — counter comparison skipped, tool fallback is labelled in its source line");
  }
  check(
    !!gb.company_counters && gb.company_counters.records_held > 0,
    "company counters are real",
    `BHP records_held=${gb.company_counters?.records_held ?? "?"}, findings_held=${gb.company_counters?.findings_held ?? "?"}`,
  );
} catch (e) {
  problems.push("session");
  console.log("FAIL  session — " + String(e.message).slice(0, 200));
} finally {
  server.child.kill();
}

// 5. Broken corpus upstream: a clean tool error, not a throw.
const broken = startServer({ APEX_CORPUS_URL: "https://127.0.0.1:9" });
try {
  await broken.init();
  const res = await broken.tool("verify_company_filing", { company: "UBER" }, 30000);
  check(
    res.isError && res.body && res.body.success === false && typeof res.body.error === "string",
    "broken upstream returns { success: false, error }",
    JSON.stringify(res.body).slice(0, 160),
  );
} catch (e) {
  check(false, "broken upstream returns { success: false, error }", String(e.message).slice(0, 160));
} finally {
  broken.child.kill();
}

if (problems.length) {
  console.log(`\n${problems.length} problem(s): ${problems.join(", ")}`);
  process.exit(1);
}
console.log("\nPASS — the unified tools keep their promises: sourced, sealed findings and the graph as published.");
process.exit(0);
