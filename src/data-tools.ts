/**
 * APEX Infrastructure data tools — the corpus layer of the apex-psi-mcp server.
 *
 * Ten tools that read the Apex Infrastructure public corpus: the same live
 * Supabase project (bckoxhxwnuvyfgjmyrqa) the public website reads, through
 * PostgREST with the project's PUBLIC publishable (anon) key. That key is a
 * public credential by design — the website inlines it into every visitor's
 * browser bundle, and Row Level Security makes it read-only. It is NOT the
 * service_role key, and nothing in this file can write to the corpus.
 * Override with APEX_CORPUS_URL / APEX_CORPUS_ANON_KEY when self-hosting.
 *
 * Doctrine carried by every tool in this file:
 *  - Records, not verdicts. A row states what a company reported, what the
 *    arithmetic gives from the company's own published inputs, and the source
 *    for each. What a difference means is for the reader, their analyst or
 *    their counsel to decide.
 *  - Nothing here is invented. Every value returned is a value the corpus
 *    holds, or arithmetic this file performs on values the corpus holds,
 *    labelled as such. Where a record's inputs are not machine-readable, the
 *    local recomputation says so instead of guessing.
 *  - The five APEX PSI tools (seal, verify, anchor, cite, verify_chain) live
 *    in src/index.ts, are untouched by this file, and stay free forever on
 *    every channel. The two report tools below are the paid layer — priced
 *    per call where a billing channel meters this server (see the Phase 2
 *    pack). This stdio build carries no payment gate and no credit mechanic:
 *    cash per call, or the call does not happen on a metered channel.
 */

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const CORPUS_BASE = (
  process.env.APEX_CORPUS_URL || "https://bckoxhxwnuvyfgjmyrqa.supabase.co"
).replace(/\/$/, "");
const CORPUS_REST = `${CORPUS_BASE}/rest/v1`;

// The corpus project's public publishable key. Public by design: it ships in
// the website's browser bundle and Row Level Security limits it to reads of
// public tables. It grants no write access and is not the service_role key.
const CORPUS_KEY =
  process.env.APEX_CORPUS_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJja294aHh3bnV2eWZnam15cnFhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzAyOTE5MzYsImV4cCI6MjA4NTg2NzkzNn0.X_qotFbXxxgGrL2LDrpfkKM1v9rgb5x24_3CkjC_C2Q";

// The APEX PSI notary the report tools seal their packages with — the same
// backend and the same default the seal tool in src/index.ts uses.
const PSI_API_BASE = (
  process.env.APEX_API_BASE || "https://qhtntebpcribjiwrdtdd.supabase.co/functions/v1"
).replace(/\/$/, "");

const PAGE = 1000; // PostgREST answers at most 1,000 rows per request.
const MAX_PAGES = 100; // Safety stop: 100,000 rows per query, far above any real one.

// ---------------------------------------------------------------------------
// Small helpers (kept local so src/index.ts and its five tools stay untouched)
// ---------------------------------------------------------------------------

function mcpResult(result: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
}

function mcpError(error: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(
          { success: false, error: error instanceof Error ? error.message : String(error) },
          null,
          2,
        ),
      },
    ],
    isError: true,
  };
}

async function corpusGet(path: string): Promise<unknown> {
  const response = await fetch(`${CORPUS_REST}${path}`, {
    headers: { apikey: CORPUS_KEY, Authorization: `Bearer ${CORPUS_KEY}` },
  });
  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.text()).slice(0, 300);
    } catch {
      /* ignore */
    }
    throw new Error(`Corpus read failed: ${response.status} ${response.statusText}${detail ? ` — ${detail}` : ""}`);
  }
  return response.json();
}

/** Fetch every row a query matches, paging past the 1,000-row PostgREST cap. */
async function corpusAll<T>(path: string): Promise<T[]> {
  const sep = path.includes("?") ? "&" : "?";
  const out: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = (await corpusGet(`${path}${sep}limit=${PAGE}&offset=${page * PAGE}`)) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

/** Exact row count for a query, from PostgREST's content-range header. */
async function corpusCount(path: string): Promise<number> {
  const sep = path.includes("?") ? "&" : "?";
  const response = await fetch(`${CORPUS_REST}${path}${sep}select=id&limit=1`, {
    headers: {
      apikey: CORPUS_KEY,
      Authorization: `Bearer ${CORPUS_KEY}`,
      Prefer: "count=exact",
    },
  });
  if (!response.ok) throw new Error(`Corpus count failed: ${response.status} ${response.statusText}`);
  const range = response.headers.get("content-range") || "";
  const total = Number(range.split("/")[1]);
  return Number.isFinite(total) ? total : 0;
}

// ---------------------------------------------------------------------------
// Corpus row shape and projections
// ---------------------------------------------------------------------------

interface CorpusRow {
  id: string;
  ticker: string;
  market: string | null;
  metric: string;
  own_claim: string | null;
  apex_recomputation: string | null;
  variance: string | null;
  finding: string | null;
  finding_severity: string | null;
  as_of: string | null;
  status: string | null;
  computed_at: string | null;
  citation_page: string | null;
  citation_quote: string | null;
  source_quote: string | null;
  source_url: string | null;
  verify_url: string | null;
  verify_label: string | null;
  accession: string | null;
  period_start: string | null;
  period_end: string | null;
  worker_a_source_url: string | null;
  worker_b_source_url: string | null;
  pramaan_sha256: string | null;
  pramaan_btc_block: number | null;
  pramaan_sealed_at: string | null;
  pramaan_issuer: string | null;
  psi_receipt_id: string | null;
  psi_merkle_leaf: string | null;
  psi_merkle_root: string | null;
  psi_notarized_at: string | null;
}

const ROW_COLUMNS =
  "id,ticker,market,metric,own_claim,apex_recomputation,variance,finding,finding_severity,as_of,status,computed_at,citation_page,citation_quote,source_quote,source_url,verify_url,verify_label,accession,period_start,period_end,worker_a_source_url,worker_b_source_url,pramaan_sha256,pramaan_btc_block,pramaan_sealed_at,pramaan_issuer,psi_receipt_id,psi_merkle_leaf,psi_merkle_root,psi_notarized_at";

function sourceBlock(row: CorpusRow) {
  return {
    source_url: row.source_url,
    citation_page: row.citation_page,
    citation_quote: row.citation_quote,
    source_quote: row.source_quote,
    accession: row.accession,
    verify_url: row.verify_url,
    verify_label: row.verify_label,
    worker_a_source_url: row.worker_a_source_url,
    worker_b_source_url: row.worker_b_source_url,
  };
}

function sealBlock(row: CorpusRow) {
  return {
    psi_receipt_id: row.psi_receipt_id,
    pramaan_sha256: row.pramaan_sha256,
    psi_merkle_leaf: row.psi_merkle_leaf,
    psi_merkle_root: row.psi_merkle_root,
    pramaan_btc_block: row.pramaan_btc_block,
    pramaan_sealed_at: row.pramaan_sealed_at,
    psi_notarized_at: row.psi_notarized_at,
    pramaan_issuer: row.pramaan_issuer,
    note: "This record's seal can be checked with the free verify tool in this server, or on the public record. Verification is free forever.",
  };
}

/** The public shape of one corpus record: reported, recomputed, sourced, sealed. */
function recordShape(row: CorpusRow) {
  return {
    record_id: row.id,
    ticker: row.ticker,
    market: row.market,
    metric: row.metric,
    period: row.as_of,
    period_start: row.period_start,
    period_end: row.period_end,
    reported: row.own_claim,
    recomputation: row.apex_recomputation,
    variance: row.variance,
    finding: row.finding,
    severity: row.finding_severity,
    status: row.status,
    computed_at: row.computed_at,
    source: sourceBlock(row),
    seal: sealBlock(row),
  };
}

async function corpusStats() {
  const rows = (await corpusGet("/apex_stats?select=*")) as Array<Record<string, unknown>>;
  return rows[0] || {};
}

async function rowsForTicker(ticker: string): Promise<CorpusRow[]> {
  return corpusAll<CorpusRow>(
    `/reconciliation_rows?select=${ROW_COLUMNS}&ticker=eq.${encodeURIComponent(ticker)}&order=computed_at.desc`,
  );
}

// ---------------------------------------------------------------------------
// The recomputation engine
//
// The corpus's structured records carry their inputs in own_claim in labelled
// form ("FY2024 revenue 184992000000; FY2024 net income 5894000000"). For the
// metric families whose formula is fixed, this engine re-derives the result
// from those recorded inputs and compares it with the sealed recomputation
// the corpus holds. Where the inputs are prose, or the family has no fixed
// formula, it reports that plainly instead of inventing a check.
// ---------------------------------------------------------------------------

interface Figure {
  kind: "revenue" | "net_income";
  year: number | null;
  value: number;
}

const NUMBER_RE = /-?[\d]{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?/g;

function firstNumber(text: string): number | null {
  const cleaned = text.replace(/\(?FY\s?\d{4}\)?/gi, " ");
  const m = cleaned.match(NUMBER_RE);
  if (!m) return null;
  const n = Number(m[0].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseFigures(ownClaim: string): Figure[] {
  const figures: Figure[] = [];
  const segments = ownClaim.split(";");
  for (const seg of segments) {
    const yearMatch = seg.match(/FY\s?(\d{4})/i);
    const year = yearMatch ? Number(yearMatch[1]) : null;
    const hasNI = /net income/i.test(seg);
    const hasRev = /revenue/i.test(seg);
    if (hasNI && hasRev) {
      // One segment carrying both ("Net income ₹1,400 cr on revenue ₹11,939 cr").
      const ni = seg.match(/net income[^0-9-]*/i);
      const rev = seg.match(/revenue[^0-9-]*/i);
      if (ni && rev) {
        const niVal = firstNumber(seg.slice((ni.index ?? 0) + ni[0].length));
        const revVal = firstNumber(seg.slice((rev.index ?? 0) + rev[0].length));
        if (niVal !== null) figures.push({ kind: "net_income", year, value: niVal });
        if (revVal !== null) figures.push({ kind: "revenue", year, value: revVal });
      }
      continue;
    }
    if (hasNI || hasRev) {
      const value = firstNumber(seg);
      if (value !== null) {
        figures.push({ kind: hasNI ? "net_income" : "revenue", year, value });
      }
    }
  }
  return figures;
}

function percentsIn(text: string | null): number[] {
  if (!text) return [];
  const out: number[] = [];
  const re = /(-?\d+(?:\.\d+)?)\s*%/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) out.push(Number(m[1]));
  return out;
}

function metricYears(metric: string): number[] {
  const years: number[] = [];
  const re = /FY\s?(\d{4})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(metric)) !== null) years.push(Number(m[1]));
  return years;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface LocalRecompute {
  family: string;
  formula: string | null;
  local_value: number | null;
  local_unit: "%" | "ratio" | null;
  local_path: number[] | null;
  sealed_value: number | null;
  sealed_path: number[] | null;
  matches_sealed: boolean | null;
  note: string;
}

const NO_CHECK: Omit<LocalRecompute, "family"> = {
  formula: null,
  local_value: null,
  local_unit: null,
  local_path: null,
  sealed_value: null,
  sealed_path: null,
  matches_sealed: null,
  note: "No local recomputation: this record's inputs are not held in machine-readable form, or its metric has no single fixed formula. The sealed recomputation is returned as recorded.",
};

function recomputeLocally(row: CorpusRow): LocalRecompute {
  const metric = row.metric || "";
  const figures = row.own_claim ? parseFigures(row.own_claim) : [];
  const years = metricYears(metric);
  const sealedPercents = percentsIn(row.apex_recomputation);
  const fig = (kind: Figure["kind"], year: number | null) =>
    figures.find((f) => f.kind === kind && (year === null || f.year === year || f.year === null));

  // Revenue per dollar of earnings — revenue / net income, a ratio.
  if (/revenue per dollar of earnings/i.test(metric)) {
    const year = years[0] ?? null;
    const rev = fig("revenue", year);
    const ni = fig("net_income", year);
    const sealedMatch = row.apex_recomputation?.match(/(-?\d+(?:\.\d+)?)\s+revenue dollars/i);
    const sealed = sealedMatch ? Number(sealedMatch[1]) : null;
    if (rev && ni && ni.value !== 0) {
      const local = round2(rev.value / ni.value);
      return {
        family: "revenue_per_dollar_of_earnings",
        formula: "revenue / net income",
        local_value: local,
        local_unit: "ratio",
        local_path: null,
        sealed_value: sealed,
        sealed_path: null,
        matches_sealed: sealed === null ? null : Math.abs(local - sealed) <= 0.02,
        note: "Recomputed locally from the inputs this record itself carries.",
      };
    }
    return { family: "revenue_per_dollar_of_earnings", ...NO_CHECK, sealed_value: sealed };
  }

  // Three-year earnings consistency — the net margin path across three years.
  if (/earnings consistency/i.test(metric)) {
    const path: number[] = [];
    const pathYears = [...new Set(figures.map((f) => f.year).filter((y): y is number => y !== null))].sort();
    for (const y of pathYears) {
      const rev = fig("revenue", y);
      const ni = fig("net_income", y);
      if (rev && ni && rev.value !== 0) path.push(round2((ni.value / rev.value) * 100));
    }
    const sealedPath = sealedPercents.length >= 2 ? sealedPercents : null;
    if (path.length >= 2 && sealedPath) {
      const matches =
        path.length === sealedPath.length &&
        path.every((v, i) => Math.abs(v - sealedPath[i]) <= 0.06);
      return {
        family: "earnings_consistency_margin_path",
        formula: "net income / revenue x 100, per year",
        local_value: null,
        local_unit: "%",
        local_path: path,
        sealed_value: null,
        sealed_path: sealedPath,
        matches_sealed: matches,
        note: "Margin path recomputed locally from the inputs this record itself carries, year by year.",
      };
    }
    return { family: "earnings_consistency_margin_path", ...NO_CHECK, sealed_path: sealedPath };
  }

  // Growth families — (later - earlier) / earlier x 100.
  const growthKind: Figure["kind"] | null = /revenue growth/i.test(metric)
    ? "revenue"
    : /net income growth/i.test(metric)
      ? "net_income"
      : null;
  if (growthKind) {
    const kindFigures = figures
      .filter((f) => f.kind === growthKind && f.year !== null)
      .sort((a, b) => (a.year ?? 0) - (b.year ?? 0));
    const sealed = sealedPercents.length ? sealedPercents[sealedPercents.length - 1] : null;
    if (kindFigures.length >= 2) {
      const earlier = kindFigures[0];
      const later = kindFigures[kindFigures.length - 1];
      if (earlier.value !== 0) {
        const local = round2(((later.value - earlier.value) / Math.abs(earlier.value)) * 100);
        return {
          family: growthKind === "revenue" ? "revenue_growth" : "net_income_growth",
          formula: `(${growthKind.replace("_", " ")} FY${later.year} - FY${earlier.year}) / FY${earlier.year} x 100`,
          local_value: local,
          local_unit: "%",
          local_path: null,
          sealed_value: sealed,
          sealed_path: null,
          matches_sealed: sealed === null ? null : Math.abs(local - sealed) <= 0.06,
          note: "Recomputed locally from the inputs this record itself carries.",
        };
      }
    }
    return { family: growthKind === "revenue" ? "revenue_growth" : "net_income_growth", ...NO_CHECK, sealed_value: sealed };
  }

  // Net profit margin — net income / revenue x 100 for one period.
  if (/net profit margin|net margin/i.test(metric)) {
    const year = years[0] ?? null;
    const rev = fig("revenue", year);
    const ni = fig("net_income", year);
    const sealed = sealedPercents.length ? sealedPercents[sealedPercents.length - 1] : null;
    if (rev && ni && rev.value !== 0) {
      const local = round2((ni.value / rev.value) * 100);
      return {
        family: "net_profit_margin",
        formula: "net income / revenue x 100",
        local_value: local,
        local_unit: "%",
        local_path: null,
        sealed_value: sealed,
        sealed_path: null,
        matches_sealed: sealed === null ? null : Math.abs(local - sealed) <= 0.06,
        note: "Recomputed locally from the inputs this record itself carries.",
      };
    }
    return { family: "net_profit_margin", ...NO_CHECK, sealed_value: sealed };
  }

  return { family: "recorded_only", ...NO_CHECK };
}

/** Metric family key: the metric name with its period and variant stripped. */
function metricFamily(metric: string): { family: string; period: string | null; variant: string | null } {
  const years = metricYears(metric);
  let variant: string | null = null;
  const vm = metric.match(/—\s*(as reported|apex recomputation)\s*$/i);
  if (vm) variant = vm[1].toLowerCase();
  let family = metric
    .replace(/\(?FY\s?\d{4}\)?/gi, " ")
    .replace(/FY\s?\d{4}\s*(?:→|->|–|-)\s*FY?\s?\d{4}/gi, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/—\s*(as reported|apex recomputation)\s*$/i, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!family) family = metric.toLowerCase();
  const period =
    years.length === 0 ? null : years.length === 1 ? `FY${years[0]}` : `FY${years[0]}-FY${years[years.length - 1]}`;
  return { family, period, variant };
}

// ---------------------------------------------------------------------------
// Report sealing — a report package is sealed into the APEX PSI ledger with
// the same notary the seal tool uses, and its receipt verifies free forever.
// ---------------------------------------------------------------------------

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

async function sealReport(
  reportCore: unknown,
  version: string,
): Promise<
  | { receipt: unknown; receipt_id: unknown; verify_hash: string | null; mode: string; package_sha256: string }
  | { error: string }
> {
  try {
    const coreJson = stableStringify(reportCore);
    const packageSha = createHash("sha256").update(coreJson).digest("hex");
    // The notary takes a bounded payload. A small report is sealed whole; a
    // large one is sealed as its SHA-256 digest plus its identifying summary,
    // which binds the package exactly: anyone holding the package can
    // recompute the digest and check it against the receipt, free, forever.
    const core = reportCore as { report?: string; ticker?: string; records_held?: number; findings_held?: number };
    const decision =
      coreJson.length <= 9000
        ? coreJson
        : stableStringify({
            kind: "apex-infrastructure-report-digest",
            report: core.report ?? null,
            ticker: core.ticker ?? null,
            records_held: core.records_held ?? null,
            findings_held: core.findings_held ?? null,
            package_sha256: packageSha,
          });
    const mode = coreJson.length <= 9000 ? "full_package" : "package_digest";
    const response = await fetch(`${PSI_API_BASE}/notarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision,
        model_id: `apex-psi-mcp/${version}`,
        context: "mcp-report",
        predicate: "apex-infrastructure-report",
      }),
    });
    if (!response.ok) {
      return { error: `Notary answered ${response.status} ${response.statusText}; the report is returned unsealed.` };
    }
    const receipt = (await response.json()) as Record<string, unknown>;
    const hash =
      typeof receipt.decision_hash === "string" ? receipt.decision_hash.replace(/^sha256:/i, "") : null;
    return { receipt, receipt_id: receipt.receipt_id, verify_hash: hash, mode, package_sha256: packageSha };
  } catch (e) {
    return { error: `Sealing did not complete (${e instanceof Error ? e.message : String(e)}); the report is returned unsealed.` };
  }
}

// ---------------------------------------------------------------------------
// Company resolution — one resolver shared by the unified tools below.
//
// An exact corpus ticker wins. Otherwise the input is resolved by name
// exactly as search_company resolves: ticker ilike on reconciliation_rows
// plus company_name / ticker ilike on asx_universe. Only tickers the corpus
// actually holds records for can resolve — a name the universe knows but the
// corpus holds nothing for is not found, never guessed at. More than one held
// ticker is reported as ambiguous, with the candidates named.
// ---------------------------------------------------------------------------

type CompanyResolution =
  | { kind: "resolved"; ticker: string }
  | { kind: "not_found" }
  | { kind: "ambiguous"; candidates: string[] };

async function resolveCompany(company: string): Promise<CompanyResolution> {
  const q = company.trim();
  const upper = q.toUpperCase();
  const exact = await corpusCount(`/reconciliation_rows?ticker=eq.${encodeURIComponent(upper)}`);
  if (exact > 0) return { kind: "resolved", ticker: upper };

  const candidates = new Set<string>();
  const tickerRows = await corpusAll<{ ticker: string }>(
    `/reconciliation_rows?select=ticker&ticker=ilike.%25${encodeURIComponent(q)}%25`,
  );
  for (const r of tickerRows) candidates.add(r.ticker);
  const uniRows = await corpusAll<{ ticker: string }>(
    `/asx_universe?select=ticker&or=(company_name.ilike.%25${encodeURIComponent(q)}%25,ticker.ilike.%25${encodeURIComponent(q)}%25)`,
  );
  for (const r of uniRows) candidates.add(r.ticker);

  const held: string[] = [];
  for (const t of candidates) {
    const n = await corpusCount(`/reconciliation_rows?ticker=eq.${encodeURIComponent(t)}`);
    if (n > 0) held.push(t);
  }
  if (held.length === 1) return { kind: "resolved", ticker: held[0] };
  if (held.length > 1) return { kind: "ambiguous", candidates: held.sort() };
  return { kind: "not_found" };
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerDataTools(server: McpServer, version: string): void {
  const readOnly = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  } as const;

  // -- search_company -------------------------------------------------------
  server.registerTool(
    "search_company",
    {
      title: "Search the filings corpus by company",
      description:
        "Research a company against sealed evidence: find a company in the Apex Infrastructure corpus — the public record of company filings whose arithmetic has been recomputed and sealed. Search by ticker or by company name; returns each match with its market, the number of recomputed records held for it, how many of those records carry findings, and the periods covered. Use it to discover what the corpus holds before calling get_company_findings, recompute_metric or the report tools. Read-only; returns only records that exist. Output: JSON with corpus totals and a matches array. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        query: z.string().min(1).describe("Ticker (e.g. UBER, BHP) or company name (e.g. Uber, Commonwealth Bank)"),
        limit: z.number().int().min(1).max(25).optional().describe("Maximum matches to return (default 10)"),
      },
    },
    async ({ query, limit }) => {
      try {
        const q = query.trim();
        const max = limit ?? 10;
        const stats = await corpusStats();
        const tickers = new Map<string, { markets: Set<string>; name: string | null; sector: string | null }>();

        // Exact or partial ticker match in the corpus itself.
        const tickerRows = await corpusAll<{ ticker: string; market: string | null }>(
          `/reconciliation_rows?select=ticker,market&ticker=ilike.%25${encodeURIComponent(q)}%25`,
        );
        for (const r of tickerRows) {
          const entry = tickers.get(r.ticker) ?? { markets: new Set<string>(), name: null, sector: null };
          if (r.market) entry.markets.add(r.market);
          tickers.set(r.ticker, entry);
        }

        // Name match in the universe table the website reads (ASX names).
        const uniRows = await corpusAll<{ ticker: string; company_name: string; sector: string | null; market: string | null }>(
          `/asx_universe?select=ticker,company_name,sector,market&or=(company_name.ilike.%25${encodeURIComponent(q)}%25,ticker.ilike.%25${encodeURIComponent(q)}%25)`,
        );
        for (const r of uniRows) {
          const entry = tickers.get(r.ticker) ?? { markets: new Set<string>(), name: null, sector: null };
          entry.name = r.company_name;
          entry.sector = r.sector;
          if (r.market) entry.markets.add(r.market);
          tickers.set(r.ticker, entry);
        }

        const matches = [];
        for (const [ticker, info] of [...tickers.entries()].slice(0, max)) {
          const records = await corpusCount(`/reconciliation_rows?ticker=eq.${encodeURIComponent(ticker)}`);
          const findings = await corpusCount(
            `/reconciliation_rows?ticker=eq.${encodeURIComponent(ticker)}&finding_severity=neq.none`,
          );
          matches.push({
            ticker,
            company_name: info.name,
            sector: info.sector,
            markets: [...info.markets],
            records_held: records,
            findings_held: findings,
            in_corpus: records > 0,
          });
        }

        return mcpResult({
          success: true,
          query: q,
          corpus: {
            total_rows: stats.total_rows,
            tracked_companies: stats.tracked_companies,
            total_findings: stats.total_findings,
            sealed_through_bitcoin_block: stats.btc_block,
          },
          matches,
          note: "Company names are returned only where the corpus's universe table carries one; a null name means the corpus holds the company under its ticker. Records are what they are: reported figures, recomputations and sources — not verdicts.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_company_findings -------------------------------------------------
  server.registerTool(
    "get_company_findings",
    {
      title: "A company's findings from its own filings",
      description:
        "Audit a company's filings: return a company's findings from the Apex Infrastructure corpus: every record where the recomputation of the company's own published filing arithmetic produced a finding, at severity material, discrepancy or note. Each finding states the figure the company reported, the recomputation from its own published inputs, the variance, the source filing reference, and the record's seal (PSI receipt id and Bitcoin block) so it can be checked with the free verify tool. This is how silent historical restatements and corrections surface: a later filing reporting a different figure for a period an earlier filing already reported. A finding is an arithmetic result, not an allegation. Read-only. Output: JSON findings array. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        ticker: z.string().min(1).describe("Company ticker as held in the corpus (e.g. UBER, SNOW, BHP)"),
        severity: z
          .enum(["material", "discrepancy", "note"])
          .optional()
          .describe("Only findings at this severity (default: all findings)"),
        limit: z.number().int().min(1).max(200).optional().describe("Maximum findings to return (default 50)"),
      },
    },
    async ({ ticker, severity, limit }) => {
      try {
        const t = ticker.trim().toUpperCase();
        const sevFilter = severity ? `&finding_severity=eq.${severity}` : `&finding_severity=neq.none`;
        const rows = await corpusAll<CorpusRow>(
          `/reconciliation_rows?select=${ROW_COLUMNS}&ticker=eq.${encodeURIComponent(t)}${sevFilter}&order=computed_at.desc`,
        );
        const total = rows.length;
        const shown = rows.slice(0, limit ?? 50);
        const counts: Record<string, number> = {};
        for (const r of rows) counts[r.finding_severity || "none"] = (counts[r.finding_severity || "none"] || 0) + 1;
        return mcpResult({
          success: true,
          ticker: t,
          findings_total: total,
          findings_returned: shown.length,
          by_severity: counts,
          findings: shown.map(recordShape),
          note: "Each finding is a recomputation result over the company's own published figures, with its source. It is a record, not a verdict.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_latest_filing ----------------------------------------------------
  server.registerTool(
    "get_latest_filing",
    {
      title: "Latest filing held for a company",
      description:
        "Get the latest sealed filing record: return the most recent filing the Apex Infrastructure corpus holds for a company: the filing's accession number where the record carries one, its source reference, the period it covers, and every recomputed metric the corpus derived from that filing, each with its seal. Use it to see which filing a company's current records rest on before recomputing a metric or comparing periods. Read-only; if the corpus holds nothing for the ticker, the result says so. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        ticker: z.string().min(1).describe("Company ticker as held in the corpus (e.g. CVS, F, CBA)"),
      },
    },
    async ({ ticker }) => {
      try {
        const t = ticker.trim().toUpperCase();
        const rows = await rowsForTicker(t);
        if (rows.length === 0) {
          return mcpResult({
            success: true,
            ticker: t,
            found: false,
            message: "The corpus holds no records for this ticker.",
          });
        }
        const newest = rows[0];
        const group = newest.accession
          ? rows.filter((r) => r.accession === newest.accession)
          : rows.filter((r) => r.computed_at === newest.computed_at);
        return mcpResult({
          success: true,
          ticker: t,
          found: true,
          filing: {
            accession: newest.accession,
            period: newest.as_of,
            computed_at: newest.computed_at,
            source: sourceBlock(newest),
            metrics_from_this_filing: group.map((r) => ({
              record_id: r.id,
              metric: r.metric,
              reported: r.own_claim,
              recomputation: r.apex_recomputation,
              variance: r.variance,
              severity: r.finding_severity,
              seal: sealBlock(r),
            })),
          },
          records_held_for_company: rows.length,
          note: "The latest filing record in the corpus, by the time its recomputation was sealed. Older filings for this company remain in the corpus and are reachable through compare_periods and get_company_findings.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- recompute_metric -----------------------------------------------------
  server.registerTool(
    "recompute_metric",
    {
      title: "Recompute one metric from a filing's own inputs",
      description:
        "Verify a reported number yourself: recompute one named metric for a company from the inputs its own filing published. Returns the figure the company reported, the corpus's sealed recomputation of it, and — for the metric families with a fixed formula (net profit margin, revenue growth, net income growth, revenue per dollar of earnings, the earnings-consistency margin path) — an independent local recomputation performed by this server from the recorded inputs, with the formula used and whether it matches the sealed value. This is the check that catches a printed figure that disagrees with the filing's own XBRL data or with the arithmetic of its own inputs. Where a record's inputs are not machine-readable, the result says so and returns the sealed recomputation as recorded — nothing is estimated. Read-only. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        ticker: z.string().min(1).describe("Company ticker as held in the corpus (e.g. F, UBER)"),
        metric: z
          .string()
          .min(1)
          .describe("Metric name or part of it, e.g. 'Net Profit Margin' or 'Revenue Growth FY2024 → FY2025'"),
      },
    },
    async ({ ticker, metric }) => {
      try {
        const t = ticker.trim().toUpperCase();
        const rows = await rowsForTicker(t);
        const needle = metric.trim().toLowerCase();
        const matched = rows.filter((r) => r.metric.toLowerCase().includes(needle));
        if (matched.length === 0) {
          return mcpResult({
            success: true,
            ticker: t,
            metric_query: metric,
            found: false,
            metrics_held_for_company: [...new Set(rows.map((r) => r.metric))],
            message: "No record for that metric. The metrics the corpus holds for this company are listed.",
          });
        }
        return mcpResult({
          success: true,
          ticker: t,
          metric_query: metric,
          found: true,
          results: matched.map((r) => ({
            ...recordShape(r),
            local_recomputation: recomputeLocally(r),
          })),
          note: "local_recomputation is this server's own arithmetic on the inputs the record carries, shown next to the sealed recomputation so the two can be compared. matches_sealed is null where the record's inputs are not machine-readable.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- compare_periods ------------------------------------------------------
  server.registerTool(
    "compare_periods",
    {
      title: "Compare one metric across periods",
      description:
        "Detect a silent restatement: place one metric for one company side by side across every period the corpus holds: for each period, the figure as reported, the recomputation, the variance, the record's status (including corrected records) and its source. This is the comparison that surfaces silent historical restatements — where a later filing reports a different figure for a period an earlier filing already reported — and where a printed statement figure and the filing's XBRL data disagree. Variants the corpus holds separately (as reported vs the Apex recomputation) are shown as separate rows for the same period, labelled. A difference is an arithmetic result, not an allegation. Read-only. Output: JSON with one entry per period record, oldest first. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        ticker: z.string().min(1).describe("Company ticker as held in the corpus (e.g. CVS, UBER)"),
        metric: z
          .string()
          .min(1)
          .describe("Metric family, e.g. 'Net Profit Margin' or 'Total revenue' — the period is stripped before matching"),
      },
    },
    async ({ ticker, metric }) => {
      try {
        const t = ticker.trim().toUpperCase();
        const rows = await rowsForTicker(t);
        const queryFamily = metricFamily(metric).family;
        const matched = rows
          .map((r) => ({ row: r, fam: metricFamily(r.metric) }))
          .filter(({ fam }) => fam.family === queryFamily || fam.family.includes(queryFamily) || queryFamily.includes(fam.family))
          .sort((a, b) => (a.fam.period || "").localeCompare(b.fam.period || ""));
        if (matched.length === 0) {
          return mcpResult({
            success: true,
            ticker: t,
            metric_query: metric,
            found: false,
            metric_families_held: [...new Set(rows.map((r) => metricFamily(r.metric).family))],
            message: "The corpus holds no records in that metric family for this company. The families it does hold are listed.",
          });
        }
        return mcpResult({
          success: true,
          ticker: t,
          metric_family: queryFamily,
          found: true,
          periods: matched.map(({ row, fam }) => ({
            period: fam.period || row.as_of,
            variant: fam.variant,
            metric: row.metric,
            reported: row.own_claim,
            recomputation: row.apex_recomputation,
            variance: row.variance,
            severity: row.finding_severity,
            status: row.status,
            source: sourceBlock(row),
            seal: sealBlock(row),
          })),
          note: "Rows are the corpus's records for this metric across periods, as recorded. Where two rows share a period, they are distinct records (for example an as-reported figure and a recomputation) — compare their reported and recomputation fields, and follow each row's source to the filing itself.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_source_reference -------------------------------------------------
  server.registerTool(
    "get_source_reference",
    {
      title: "Source reference behind a record",
      description:
        "Trace a number to its source: return the source reference behind a corpus record: the filing it came from (accession number where the record carries one), the page or statement inside the filing, the quoted figures, and the public links the corpus holds for checking it — plus the record's own seal, so the reference itself can be verified with the free verify tool. Give a record_id (returned by the other corpus tools), or a ticker and metric to resolve the record first. Every number in this corpus carries its source; this tool is how a reader walks from a number back to the filing it came from. Read-only. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        record_id: z.string().optional().describe("A corpus record id (UUID) as returned by the other corpus tools"),
        ticker: z.string().optional().describe("Company ticker — used with metric when record_id is not given"),
        metric: z.string().optional().describe("Metric name or part of it — used with ticker when record_id is not given"),
      },
    },
    async ({ record_id, ticker, metric }) => {
      try {
        let row: CorpusRow | undefined;
        if (record_id) {
          const rows = (await corpusGet(
            `/reconciliation_rows?select=${ROW_COLUMNS}&id=eq.${encodeURIComponent(record_id)}`,
          )) as CorpusRow[];
          row = rows[0];
        } else if (ticker) {
          const rows = await rowsForTicker(ticker.trim().toUpperCase());
          const needle = (metric || "").trim().toLowerCase();
          row = needle ? rows.find((r) => r.metric.toLowerCase().includes(needle)) : rows[0];
        } else {
          return mcpError(new Error("Provide a record_id, or a ticker (with an optional metric)."));
        }
        if (!row) {
          return mcpResult({
            success: true,
            found: false,
            message: "No corpus record matches that reference.",
          });
        }
        return mcpResult({
          success: true,
          found: true,
          record_id: row.id,
          ticker: row.ticker,
          market: row.market,
          metric: row.metric,
          period: row.as_of,
          reported: row.own_claim,
          recomputation: row.apex_recomputation,
          source: sourceBlock(row),
          seal: sealBlock(row),
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_standard_report (PAID — US$0.10/call on metered channels) --------
  server.registerTool(
    "get_standard_report",
    {
      title: "Standard report — one metric, fully packaged",
      description:
        "Buy a sealed evidence report (US$0.10 on metered channels): the Standard report: one metric for one company, packaged as a single sealed record — the figure as reported, the recomputation from the company's own published inputs (sealed value plus this server's local recomputation and the formula), the source filing reference, the correction history the corpus holds for that metric, and a fresh APEX PSI receipt sealing the report itself (check it any time with the free verify tool). Priced at US$0.10 per call where a billing channel meters this server; this stdio build carries no payment gate. The charge is for the computation and the packaging — verifying the attached receipt is free forever. A report is a record, not a verdict. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      _meta: { "apex-psi-mcp/price": { amount: 0.1, currency: "USD", unit: "per_call" } },
      inputSchema: {
        ticker: z.string().min(1).describe("Company ticker as held in the corpus (e.g. F, UBER)"),
        metric: z.string().min(1).describe("Metric name or part of it, e.g. 'Net Profit Margin'"),
      },
    },
    async ({ ticker, metric }) => {
      try {
        const t = ticker.trim().toUpperCase();
        const rows = await rowsForTicker(t);
        const needle = metric.trim().toLowerCase();
        const matched = rows.filter((r) => r.metric.toLowerCase().includes(needle));
        if (matched.length === 0) {
          return mcpResult({
            success: true,
            ticker: t,
            metric_query: metric,
            found: false,
            metrics_held_for_company: [...new Set(rows.map((r) => r.metric))],
            message: "No record for that metric, so no report was produced and nothing is charged on a metered channel.",
          });
        }
        const primary = matched[0];
        const family = metricFamily(primary.metric).family;
        const corrections = rows.filter(
          (r) => metricFamily(r.metric).family === family && r.status === "corrected",
        );
        const core = {
          report: "standard",
          ticker: t,
          metric: primary.metric,
          period: primary.as_of,
          reported: primary.own_claim,
          sealed_recomputation: primary.apex_recomputation,
          local_recomputation: recomputeLocally(primary),
          variance: primary.variance,
          finding: primary.finding,
          severity: primary.finding_severity,
          source: sourceBlock(primary),
          record_seal: sealBlock(primary),
          correction_history: corrections.map((r) => ({
            metric: r.metric,
            period: r.as_of,
            status: r.status,
            variance: r.variance,
            record_id: r.id,
          })),
        };
        const seal = await sealReport(core, version);
        return mcpResult({
          success: true,
          found: true,
          billing: {
            price_usd: 0.1,
            unit: "per_call",
            note: "Charged only where a billing channel meters this server. This stdio build has no payment gate. Verifying the report's receipt is free forever.",
          },
          ...core,
          report_seal:
            "error" in seal
              ? { sealed: false, note: seal.error }
              : {
                  sealed: true,
                  seal_mode: seal.mode,
                  package_sha256: seal.package_sha256,
                  receipt_id: seal.receipt_id,
                  verify_hash: seal.verify_hash,
                  receipt: seal.receipt,
                  note: "Check this receipt with the free verify tool in this server. Verification is never charged.",
                },
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_expanded_report (PAID — US$1.00/call on metered channels) -------
  server.registerTool(
    "get_expanded_report",
    {
      title: "Expanded report — a company's full picture",
      description:
        "Buy a company's full sealed evidence package (US$1.00 on metered channels): the Expanded report: one company's full picture from the corpus as a single sealed package — every finding, every metric family compared across the periods the corpus holds (including corrected records and as-reported vs recomputation variants, which is where silent historical restatements surface), sources throughout, and a fresh APEX PSI receipt sealing the package (check it any time with the free verify tool). Priced at US$1.00 per call where a billing channel meters this server; this stdio build carries no payment gate. The charge is for the computation and the packaging — verifying the attached receipt is free forever. A report is a record, not a verdict. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      _meta: { "apex-psi-mcp/price": { amount: 1.0, currency: "USD", unit: "per_call" } },
      inputSchema: {
        ticker: z.string().min(1).describe("Company ticker as held in the corpus (e.g. UBER, CVS)"),
      },
    },
    async ({ ticker }) => {
      try {
        const t = ticker.trim().toUpperCase();
        const rows = await rowsForTicker(t);
        if (rows.length === 0) {
          return mcpResult({
            success: true,
            ticker: t,
            found: false,
            message: "The corpus holds no records for this ticker, so no report was produced and nothing is charged on a metered channel.",
          });
        }
        const stats = await corpusStats();
        const findings = rows.filter((r) => r.finding_severity && r.finding_severity !== "none");
        const byFamily = new Map<string, CorpusRow[]>();
        for (const r of rows) {
          const fam = metricFamily(r.metric).family;
          const list = byFamily.get(fam) ?? [];
          list.push(r);
          byFamily.set(fam, list);
        }
        const core = {
          report: "expanded",
          ticker: t,
          markets: [...new Set(rows.map((r) => r.market).filter(Boolean))],
          records_held: rows.length,
          findings_held: findings.length,
          corpus_context: {
            total_rows: stats.total_rows,
            tracked_companies: stats.tracked_companies,
            sealed_through_bitcoin_block: stats.btc_block,
          },
          findings: findings.map(recordShape),
          metric_families: [...byFamily.entries()].map(([family, famRows]) => ({
            family,
            periods: famRows
              .map((r) => ({ r, fam: metricFamily(r.metric) }))
              .sort((a, b) => (a.fam.period || "").localeCompare(b.fam.period || ""))
              .map(({ r, fam }) => ({
                period: fam.period || r.as_of,
                variant: fam.variant,
                metric: r.metric,
                reported: r.own_claim,
                recomputation: r.apex_recomputation,
                variance: r.variance,
                severity: r.finding_severity,
                status: r.status,
                local_recomputation: recomputeLocally(r),
                source: sourceBlock(r),
                seal: sealBlock(r),
              })),
          })),
          correction_history: rows
            .filter((r) => r.status === "corrected")
            .map((r) => ({ metric: r.metric, period: r.as_of, variance: r.variance, record_id: r.id })),
        };
        const seal = await sealReport(core, version);
        return mcpResult({
          success: true,
          found: true,
          billing: {
            price_usd: 1.0,
            unit: "per_call",
            note: "Charged only where a billing channel meters this server. This stdio build has no payment gate. Verifying the report's receipt is free forever.",
          },
          ...core,
          report_seal:
            "error" in seal
              ? { sealed: false, note: seal.error }
              : {
                  sealed: true,
                  seal_mode: seal.mode,
                  package_sha256: seal.package_sha256,
                  receipt_id: seal.receipt_id,
                  verify_hash: seal.verify_hash,
                  receipt: seal.receipt,
                  note: "Check this receipt with the free verify tool in this server. Verification is never charged.",
                },
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- verify_company_filing (FREE — read/verify class) ---------------------
  server.registerTool(
    "verify_company_filing",
    {
      title: "Verify a company's filings against the sealed corpus",
      description:
        "Verify a company's filings: return every finding the Apex Infrastructure corpus holds for one company — each record where the recomputation of the company's own published filing arithmetic produced a finding — with the figure reported, the recomputation, the variance, the source filing reference, and the record's own seal (PSI receipt id and Bitcoin block) so each one can be checked with the free verify tool. Give a ticker or a company name; the name is resolved against the corpus exactly as search_company resolves it, and an ambiguous name returns its candidate tickers rather than a guess. The findings package itself is also sealed with a fresh APEX PSI receipt; if the notary is unreachable the findings are returned unsealed with the reason stated, and the per-record receipt references still stand. A finding is a recomputation result over the company's own published figures — a record, not a verdict. Read-only and free: verification is never charged. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        company: z.string().min(1).describe("Company ticker (e.g. UBER, BHP) or company name (e.g. Uber, Commonwealth Bank)"),
        severity: z
          .enum(["material", "discrepancy", "note"])
          .optional()
          .describe("Only findings at this severity (default: all findings)"),
        limit: z.number().int().min(1).max(200).optional().describe("Maximum findings to return (default 50)"),
      },
    },
    async ({ company, severity, limit }) => {
      try {
        const resolution = await resolveCompany(company);
        if (resolution.kind === "not_found") {
          return mcpResult({
            success: true,
            found: false,
            company,
            message: "The corpus holds no records for this company.",
          });
        }
        if (resolution.kind === "ambiguous") {
          return mcpResult({
            success: true,
            found: false,
            company,
            reason: "ambiguous",
            candidates: resolution.candidates,
            message: "That name matches more than one company the corpus holds records for. Call again with one of the listed tickers.",
          });
        }
        const t = resolution.ticker;
        const sevFilter = severity ? `&finding_severity=eq.${severity}` : `&finding_severity=neq.none`;
        const rows = await corpusAll<CorpusRow>(
          `/reconciliation_rows?select=${ROW_COLUMNS}&ticker=eq.${encodeURIComponent(t)}${sevFilter}&order=computed_at.desc`,
        );
        const counts: Record<string, number> = {};
        for (const r of rows) counts[r.finding_severity || "none"] = (counts[r.finding_severity || "none"] || 0) + 1;
        const shown = rows.slice(0, limit ?? 50);
        const findings = shown.map(recordShape);
        const recordsHeld = await corpusCount(`/reconciliation_rows?ticker=eq.${encodeURIComponent(t)}`);
        // Corpus totals are context, not the answer: if the stats view does
        // not answer, the findings still stand and the gap is stated, never
        // filled in. (The findings query itself failing is a clean error,
        // as with every tool in this file.)
        let stats: Record<string, unknown> | null = null;
        try {
          stats = await corpusStats();
        } catch {
          stats = null;
        }
        const core = {
          report: "verify_company_filing",
          ticker: t,
          records_held: recordsHeld,
          findings_held: rows.length,
          by_severity: counts,
          findings,
        };
        const seal = await sealReport(core, version);
        return mcpResult({
          success: true,
          found: true,
          company,
          ticker: t,
          findings_total: rows.length,
          findings_returned: shown.length,
          by_severity: counts,
          findings,
          corpus: stats
            ? {
                total_rows: stats.total_rows,
                tracked_companies: stats.tracked_companies,
                total_findings: stats.total_findings,
                sealed_through_bitcoin_block: stats.btc_block,
              }
            : null,
          corpus_note: stats
            ? undefined
            : "Corpus totals are not included in this answer: the corpus's stats view did not answer. The findings above are unaffected — each carries its own source and seal.",
          filing_seal:
            "error" in seal
              ? { sealed: false, note: seal.error }
              : {
                  sealed: true,
                  seal_mode: seal.mode,
                  package_sha256: seal.package_sha256,
                  receipt_id: seal.receipt_id,
                  verify_hash: seal.verify_hash,
                  note: "Check this receipt with the free verify tool in this server. Verification is never charged.",
                },
          note: "A finding is a recomputation result over the company's own published figures — a record, not a verdict. APEX PSI is Proof of Stateful Integrity (commit-and-challenge); verifying any receipt is free forever.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- check_corporate_graph (FREE — read/verify class) ---------------------
  server.registerTool(
    "check_corporate_graph",
    {
      title: "A company's place in the corporate graph, as published",
      description:
        "Check the corporate graph: return one company's place in the Apex Infrastructure Economic Reality Graph exactly as published — the graph's global counters (companies, findings, registry records, with their as-of date and source), the company's own counters (records held, findings held, markets held, periods covered), and its published connections: sector membership, registry membership, and place of incorporation where the corpus carries it. Connections are the ones the filings and registries themselves state; no edge is inferred, and the graph carries no scores, no rankings and no judgments. The company's most recent records' seals are listed so its place in the graph can be checked with the free verify tool, and the summary package itself is sealed with a fresh APEX PSI receipt (returned unsealed with the reason stated if the notary is unreachable). Give a ticker or a company name, resolved exactly as search_company resolves it; an ambiguous name returns its candidate tickers. Read-only and free. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        company: z.string().min(1).describe("Company ticker (e.g. UBER, BHP) or company name (e.g. Uber, Commonwealth Bank)"),
      },
    },
    async ({ company }) => {
      try {
        const resolution = await resolveCompany(company);
        if (resolution.kind === "not_found") {
          return mcpResult({
            success: true,
            found: false,
            company,
            message: "The corpus holds no records for this company.",
          });
        }
        if (resolution.kind === "ambiguous") {
          return mcpResult({
            success: true,
            found: false,
            company,
            reason: "ambiguous",
            candidates: resolution.candidates,
            message: "That name matches more than one company the corpus holds records for. Call again with one of the listed tickers.",
          });
        }
        const t = resolution.ticker;

        // (a) The graph's global counters, as published. If the published
        // summary is unreachable, the corpus's own stats view stands in and
        // the substitution is labelled in the source line.
        let graph: {
          companies: unknown;
          findings: unknown;
          registry_records: unknown;
          as_of: string | null;
          source: string;
          links: unknown;
        };
        try {
          const resp = await fetch("https://apex-infrastructure.com/graph-summary.json");
          if (!resp.ok) throw new Error(`graph-summary.json answered ${resp.status}`);
          const j = (await resp.json()) as {
            asOf?: string;
            source?: string;
            counts?: { companies?: number; findings?: number; registryRecords?: number };
            links?: unknown;
          };
          graph = {
            companies: j.counts?.companies ?? null,
            findings: j.counts?.findings ?? null,
            registry_records: j.counts?.registryRecords ?? null,
            as_of: j.asOf ?? null,
            source: `graph-summary.json — ${j.source ?? "Apex Infrastructure published graph summary"}`,
            links: j.links ?? null,
          };
        } catch {
          const stats = await corpusStats();
          graph = {
            companies: stats.tracked_companies ?? null,
            findings: stats.total_findings ?? null,
            registry_records: stats.total_rows ?? null,
            as_of: null,
            source: "apex_stats (the published graph-summary.json was unreachable; the corpus's own stats view is used and the substitution is stated here)",
            links: null,
          };
        }

        // (b) The company's own counters, from its records.
        const rows = await rowsForTicker(t);
        const findingRows = rows.filter((r) => r.finding_severity && r.finding_severity !== "none");
        const markets = [...new Set(rows.map((r) => r.market).filter(Boolean))];
        const periods = [...new Set(rows.map((r) => r.as_of).filter(Boolean))].sort();

        // (c) Its published connections — stated connections only.
        const uniRows = await corpusAll<{
          ticker: string;
          company_name: string;
          sector: string | null;
          sub_sector: string | null;
          market: string | null;
        }>(`/asx_universe?select=ticker,company_name,sector,sub_sector,market&ticker=eq.${encodeURIComponent(t)}`);
        const uni = uniRows[0];
        const connections = {
          sector_membership: uni
            ? { sector: uni.sector, sub_sector: uni.sub_sector, source: "asx_universe" }
            : null,
          registry_membership: markets,
          place_of_incorporation: null,
          place_of_incorporation_note:
            "The corpus does not carry a place of incorporation for this company. Only connections the filings and registries themselves state are listed; none is inferred.",
        };

        // (d) Seal references from the company's own records, and the
        // summary package sealed through the same notary as the reports.
        const sealReferences = rows.slice(0, 10).map((r) => ({
          record_id: r.id,
          metric: r.metric,
          period: r.as_of,
          seal: sealBlock(r),
        }));
        const core = {
          report: "check_corporate_graph",
          ticker: t,
          records_held: rows.length,
          findings_held: findingRows.length,
          graph,
          connections,
        };
        const seal = await sealReport(core, version);
        return mcpResult({
          success: true,
          found: true,
          company,
          ticker: t,
          company_name: uni?.company_name ?? null,
          graph,
          company_counters: {
            records_held: rows.length,
            findings_held: findingRows.length,
            markets_held: markets,
            periods_covered: periods,
          },
          connections,
          seal_references: sealReferences,
          graph_seal:
            "error" in seal
              ? { sealed: false, note: seal.error }
              : {
                  sealed: true,
                  seal_mode: seal.mode,
                  package_sha256: seal.package_sha256,
                  receipt_id: seal.receipt_id,
                  verify_hash: seal.verify_hash,
                  note: "Check this receipt with the free verify tool in this server. Verification is never charged.",
                },
          note: "The graph publishes records, not verdicts: the connections listed are the ones the filings and registries themselves state, and no edge is inferred. APEX PSI is Proof of Stateful Integrity (commit-and-challenge); verifying any receipt is free forever.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );
}
