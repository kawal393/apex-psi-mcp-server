/**
 * APEX Infrastructure data tools — the corpus layer of the apex-psi-mcp server.
 *
 * Eight tools that read the Apex Infrastructure public corpus: the same live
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
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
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
export declare function registerDataTools(server: McpServer, version: string): void;
