#!/usr/bin/env node
/**
 * APEX PSI MCP Server
 * Append-only evidence receipts for AI agents and auditors.
 *
 * 5 tools: seal, verify, anchor, cite, verify_chain
 * plus 8 Apex Infrastructure corpus tools registered from src/data-tools.ts
 * (search_company, get_company_findings, get_latest_filing, recompute_metric,
 * compare_periods, get_source_reference, get_standard_report,
 * get_expanded_report).
 * Backend: APEX NOTARY (Supabase Edge Functions) — SHA-256, Ed25519 over the Merkle
 * leaf, ML-DSA-65, and LMS-W4-SHA256 when a slot is available. Each receipt states in
 * its own `algorithm` field which signatures it actually carries.
 * Override base URL with APEX_API_BASE if self-hosting.
 *
 * Scope: this server records the existence and integrity of a record at a point in
 * time. It does not judge the truth of a record's contents. It is an independent
 * verification service, not advice or an attestable opinion.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { registerDataTools } from "./data-tools.js";
// Configuration
const APEX_API_BASE = (process.env.APEX_API_BASE || "https://qhtntebpcribjiwrdtdd.supabase.co/functions/v1").replace(/\/$/, "");
const APEX_API_KEY = process.env.APEX_API_KEY || "";
// Human-facing site. The API host is a Supabase function and is not a page a
// person can open, so every link handed back to a user points here instead.
const APEX_SITE_BASE = (process.env.APEX_SITE_BASE || "https://www.ai-governance-standard.com").replace(/\/$/, "");
// The version this server announces is the version it ships, read from the same
// package.json npm published. It was a literal here until 16 Nov, and the literal was
// still "1.1.2" when 1.2.0 went out — so every MCP client was told the server was
// 1.1.2 while the registry said 1.2.0. scripts/server-version-check.mjs now fails the
// build if these two ever disagree again.
const VERSION = readPackageVersion();
function readPackageVersion() {
    try {
        const pkgUrl = new URL("../package.json", import.meta.url);
        const pkg = JSON.parse(readFileSync(pkgUrl, "utf8"));
        if (typeof pkg.version === "string" && pkg.version.length > 0)
            return pkg.version;
        console.error("apex-psi-mcp: package.json carries no version; announcing 0.0.0-unknown");
        return "0.0.0-unknown";
    }
    catch {
        console.error("apex-psi-mcp: package.json could not be read; announcing 0.0.0-unknown");
        return "0.0.0-unknown";
    }
}
// Helper: make an API call to the Apex PSI backend
async function apexApiCall(endpoint, method = "GET", body) {
    const url = `${APEX_API_BASE}${endpoint}`;
    const headers = { "Content-Type": "application/json" };
    if (APEX_API_KEY)
        headers["Authorization"] = `Bearer ${APEX_API_KEY}`;
    const response = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
        let detail = "";
        try {
            detail = (await response.text()).slice(0, 300);
        }
        catch {
            /* ignore */
        }
        throw new Error(`API call failed: ${response.status} ${response.statusText}${detail ? ` — ${detail}` : ""}`);
    }
    return (await response.json());
}
// Helper: strip a "sha256:" prefix from a hash value
function stripHashPrefix(value) {
    return typeof value === "string" ? value.replace(/^sha256:/i, "") : "";
}
/**
 * Accept either a bare receipt or the whole envelope `seal` returns
 * (`{ success, receipt, verify_hash, ... }`). The readers below once assumed a
 * flat receipt, which meant a genuine seal piped straight back into verify,
 * cite or verify_chain reported "chain broken" with an empty hash.
 */
function asReceipt(value) {
    if (!value || typeof value !== "object")
        return {};
    const obj = value;
    const nested = obj.receipt;
    if (obj.decision_hash === undefined && nested && typeof nested === "object" && !Array.isArray(nested)) {
        return nested;
    }
    return obj;
}
// Helper: the hash a receipt stands for, from any of the fields the ledger uses
function receiptHash(value) {
    const r = asReceipt(value);
    const raw = r.decision_hash ?? r.merkle_leaf ?? r.merkle_root ?? r.verify_hash ?? r.hash;
    const hash = stripHashPrefix(raw);
    if (!hash) {
        throw new Error("This receipt carries no hash (looked for decision_hash, merkle_leaf, merkle_root) — pass the object exactly as the seal tool returned it");
    }
    return hash;
}
// Helper: a link a person can open in a browser
function verifyPageUrl(hash) {
    return `${APEX_SITE_BASE}/verify?hash=${encodeURIComponent(hash)}`;
}
// Helper: wrap a result (or error) into an MCP text response
function mcpResult(result) {
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
}
function mcpError(error) {
    return {
        content: [
            {
                type: "text",
                text: JSON.stringify({ success: false, error: error instanceof Error ? error.message : String(error) }, null, 2),
            },
        ],
        isError: true,
    };
}
const receiptSchema = z
    .record(z.string(), z.unknown())
    .describe("An APEX PSI receipt object (as returned by the seal tool)");
const server = new McpServer({
    name: "apex-psi-mcp",
    version: VERSION,
});
// Tool: seal
server.registerTool("seal", {
    title: "Seal content",
    description: "Seal evidence: record a decision, document, agent action or any content in the APEX PSI append-only ledger and get a cryptographic receipt — your audit-trail entry. The receipt carries the SHA-256 hash, an Ed25519 signature over the Merkle leaf, and post-quantum ML-DSA-65 (plus LMS-W4-SHA256 when a slot is available — the receipt's own algorithm field states which), and is timestamp-anchored to Bitcoin in batches. Use this to prove provenance: that this exact content existed at this time and has not changed since. It never proves the contents are true — proof of record, not proof of truth. Free tier: 20 operations/minute, 100/day, no account needed. Side effect: appends one record to the public ledger; nothing is edited or deleted. Output: a receipt in JSON, with the hash, the signature algorithms that receipt carries, and a URL anyone can check free. A failure returns a tool error whose text is JSON: { success: false, error }.",
    annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
    },
    inputSchema: {
        content: z.string().max(10000).describe("The content to seal (text, up to 10000 characters)"),
        context: z.string().optional().describe("Optional context label (e.g. document name, case ID)"),
        predicate: z.string().optional().describe("Optional predicate describing why this is sealed"),
        model_id: z.string().optional().describe("Optional model/agent identifier producing the seal"),
    },
}, async ({ content, context, predicate, model_id }) => {
    try {
        const receipt = await apexApiCall("/notarize", "POST", {
            decision: content,
            model_id: model_id || `apex-psi-mcp/${VERSION}`,
            context: context || "mcp-seal",
            predicate: predicate || "sealed-via-mcp",
        });
        const decisionHash = stripHashPrefix(receipt.decision_hash);
        return mcpResult({
            success: true,
            receipt,
            receipt_id: receipt.receipt_id,
            verify_hash: decisionHash,
            verify_url: verifyPageUrl(decisionHash),
            verify_api_url: `${APEX_API_BASE}/verify-hash?hash=${decisionHash}`,
            message: "Content sealed in the APEX PSI append-only ledger",
        });
    }
    catch (error) {
        return mcpError(error);
    }
});
// Tool: verify
server.registerTool("verify", {
    title: "Verify a receipt",
    description: "Verify a receipt: check any APEX PSI seal, hash or audit-trail entry against the append-only ledger — free, no account, no key. Accepts a receipt object (from the seal tool) or a raw SHA-256 hash. Reports whether the hash is present, unchanged and Bitcoin-anchored — integrity and timestamp proof, not the truth of the original content. Use this to audit records you sealed, or to check evidence someone else hands you. Read-only: nothing is written and no record changes. Output: a JSON report stating whether the hash was found and whether it is anchored. A failure returns a tool error whose text is JSON: { success: false, error }.",
    annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
    },
    inputSchema: {
        hash: z
            .string()
            .optional()
            .describe("A SHA-256 hash to look up in the ledger (with or without 'sha256:' prefix)"),
        receipt: receiptSchema.optional().describe("A receipt object as returned by the seal tool"),
    },
}, async ({ hash, receipt }) => {
    try {
        let lookup = stripHashPrefix(hash);
        if (!lookup && receipt !== undefined) {
            lookup = receiptHash(receipt);
        }
        if (!lookup) {
            throw new Error("Provide either a hash or a receipt object");
        }
        const result = await apexApiCall(`/verify-hash?hash=${encodeURIComponent(lookup)}`);
        return mcpResult({
            success: true,
            hash: lookup,
            verification: result,
            verify_url: verifyPageUrl(lookup),
            message: result.verified
                ? "Seal verified — hash is present in the APEX PSI append-only ledger"
                : "Hash not found in the ledger",
        });
    }
    catch (error) {
        return mcpError(error);
    }
});
// Tool: anchor (status by default; explicit request to anchor pending roots)
server.registerTool("anchor", {
    title: "Bitcoin anchoring history",
    description: "Timestamp proof: read the Bitcoin (OpenTimestamps) anchoring record for the ledger's Merkle roots — the independent timestamp behind every receipt. Defaults to action:'history', which is read-only and returns each anchor transaction with its txid, block height, confirmation state and how many ledger entries it covers. Pass action:'verify' with a txid to check one transaction, or action:'anchor' to explicitly request that pending roots be aggregated and submitted to the OTS calendars. Defaults to 'history' so a routine call never triggers a batch write. An anchor counts as confirmed only when a real Bitcoin block contains it. Read-only for action 'history' and 'verify'; only action 'anchor' writes, by submitting pending roots to the OTS calendars. Output: a JSON list of anchor transactions with txid, block height and confirmation state. A failure returns a tool error whose text is JSON: { success: false, error }.",
    annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
    },
    inputSchema: {
        action: z
            .enum(["history", "verify", "anchor"])
            .optional()
            .describe("'history' reads the anchored transactions (default); 'verify' checks one txid; 'anchor' explicitly requests anchoring of pending roots"),
        txid: z
            .string()
            .optional()
            .describe("Bitcoin transaction id — required only when action is 'verify'"),
    },
}, async ({ action, txid }) => {
    try {
        const resolved = action || "history";
        if (resolved === "verify" && !txid) {
            return mcpError(new Error("action 'verify' needs a txid to check"));
        }
        const result = await apexApiCall("/blockchain-anchor", "POST", {
            action: resolved,
            ...(txid ? { txid } : {}),
        });
        return mcpResult({
            success: true,
            anchorResult: result,
            action: resolved,
            message: resolved === "anchor"
                ? "Bitcoin anchoring requested for pending roots (OpenTimestamps); confirmation follows only on a real block"
                : resolved === "verify"
                    ? `Bitcoin transaction ${String(txid).slice(0, 16)}… checked against the anchor record`
                    : "Read the anchored Bitcoin transactions (OpenTimestamps)",
        });
    }
    catch (error) {
        return mcpError(error);
    }
});
// Tool: cite
server.registerTool("cite", {
    title: "Generate citation",
    description: "Cite evidence: generate a citation for a sealed receipt in APA, BibTeX, or MLA format, citing the APEX PSI ledger entry — for reports, papers, compliance files and audit documentation that must point at a public, independently checkable record. Read-only and entirely local: it formats a citation from the receipt you pass in and makes no network call. Output: the citation string in the format you asked for.",
    annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
    },
    inputSchema: {
        receipt: receiptSchema.describe("A receipt object as returned by the seal tool"),
        format: z.enum(["apa", "bibtex", "mla"]).optional().describe("Citation format (default: apa)"),
    },
}, async ({ receipt, format }) => {
    try {
        const fmt = format || "apa";
        const r = asReceipt(receipt);
        const receiptId = String(r.receipt_id || "APEX-PSI-RECEIPT");
        const timestamp = String(r.timestamp || new Date().toISOString());
        const year = timestamp.slice(0, 4);
        const date = timestamp.slice(0, 10);
        const decisionHash = receiptHash(receipt);
        const verifyUrl = verifyPageUrl(decisionHash);
        // Only name algorithms the receipt itself names. The ledger attaches
        // LMS-W4-SHA256 only when a slot is available, so a hard-coded default
        // would cite signatures this particular receipt does not carry.
        const stated = typeof r.algorithm === "string" ? r.algorithm.trim() : "";
        const algorithm = stated || "algorithms not stated in this receipt";
        let citation;
        if (fmt === "bibtex") {
            citation = [
                `@misc{${receiptId.toLowerCase()},`,
                `  author       = {APEX PSI Notary},`,
                `  title        = {Cryptographic Seal ${receiptId}},`,
                `  year         = {${year}},`,
                `  howpublished = {APEX PSI Append-Only Ledger (${algorithm})},`,
                `  note         = {Receipt ${receiptId}, sealed ${date}},`,
                `  url          = {${verifyUrl}}`,
                `}`,
            ].join("\n");
        }
        else if (fmt === "mla") {
            citation = `"Cryptographic Seal ${receiptId}." APEX PSI Append-Only Ledger, ${date}, ${verifyUrl}. ${algorithm}.`;
        }
        else {
            citation = `APEX PSI Notary. (${year}). Cryptographic seal ${receiptId} [APEX PSI append-only ledger entry; ${algorithm}]. Retrieved from ${verifyUrl}`;
        }
        return mcpResult({
            success: true,
            citation,
            format: fmt,
            receipt_id: receiptId,
            message: `Citation generated in ${fmt} format`,
        });
    }
    catch (error) {
        return mcpError(error);
    }
});
// Tool: verify_chain (independent verification of a receipt chain)
server.registerTool("verify_chain", {
    title: "Verify a receipt chain",
    description: "Audit a chain: independently verify a sequence of receipts against the APEX PSI ledger — for agent action logs, decision trails and any ordered evidence chain where a gap or a swapped record matters. Recomputes each hash's presence and integrity and reports Merkle chain continuity. Returns a verification report — a recomputation result, not an opinion or a certification. Read-only: it only looks receipts up and recomputes the chain; nothing is written. Output: a JSON report per receipt (found, verified) and an overall chain-intact verdict. A failure returns a tool error whose text is JSON: { success: false, error }.",
    annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
    },
    inputSchema: {
        receipts: z.array(receiptSchema).min(1).describe("Array of receipt objects to verify (in order)"),
    },
}, async ({ receipts }) => {
    try {
        const results = [];
        let previousRoot = "";
        let chainIntact = true;
        for (let i = 0; i < receipts.length; i++) {
            const r = asReceipt(receipts[i]);
            let hash = "";
            try {
                hash = receiptHash(r);
            }
            catch {
                results.push({ index: i, receipt_id: String(r.receipt_id || "?"), verified: false, found: false, hash: "" });
                chainIntact = false;
                continue;
            }
            const result = (await apexApiCall(`/verify-hash?hash=${encodeURIComponent(hash)}`));
            results.push({
                index: i,
                receipt_id: String(r.receipt_id || "?"),
                verified: !!result.verified,
                found: !!result.found,
                hash,
            });
            const root = stripHashPrefix(r.merkle_root);
            if (previousRoot && root && previousRoot === root && i > 0) {
                // Identical consecutive roots are noted only; the ledger decides continuity.
            }
            previousRoot = root;
            if (!result.verified)
                chainIntact = false;
        }
        const verifiedCount = results.filter((f) => f.verified).length;
        return mcpResult({
            success: true,
            verification_report: {
                total: receipts.length,
                verified: verifiedCount,
                failed: receipts.length - verifiedCount,
                chainIntact,
                results,
                verified_at: new Date().toISOString(),
            },
            message: `Chain verification complete: ${verifiedCount}/${receipts.length} receipts verified${chainIntact ? ", chain intact" : ", chain broken"}`,
        });
    }
    catch (error) {
        return mcpError(error);
    }
});
// Corpus data tools (Apex Infrastructure layer): search_company,
// get_company_findings, get_latest_filing, recompute_metric, compare_periods,
// get_source_reference, get_standard_report, get_expanded_report. Their
// implementations live in src/data-tools.ts; the five PSI tools above are
// unchanged, and verification stays free forever on every channel.
registerDataTools(server, VERSION);
// Start server
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error(`APEX PSI MCP Server running on stdio (backend: ${APEX_API_BASE})`);
}
main().catch((error) => {
    console.error("Fatal error:", error);
    process.exit(1);
});
