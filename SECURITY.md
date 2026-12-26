# Security policy — APEX PSI MCP server

This repository is the APEX PSI MCP server (npm: `apex-psi-mcp`). It seals
records into the APEX PSI append-only ledger and verifies them again. A
verification tool is only worth as much as the honesty of what it claims, so
a gap between what this package says and what it does is treated as a
security defect, not marketing.

## Reporting a vulnerability

Use **private vulnerability reporting** on this repository:
Security → "Report a vulnerability". That form reaches the owner directly
and keeps the issue private until a fix exists. Do not open a public issue
for a live flaw.

Please include, in any order that is convenient:

1. The package version, and the tool you called.
2. The exact input — a record, a hash, a receipt — that behaves wrongly.
3. What you expected, and what happened instead.
4. Whether the flaw lets a bad seal verify, or makes a good seal fail.

A reproduction we can run is worth more than a description.

## What counts as a finding here

- A seal that verifies when it should not (signature, digest,
  canonicalisation, Merkle path, or sequence/ordering).
- A seal that fails when it should verify.
- Any statement in this repository's code or documentation that the code
  does not actually implement.
- Key-handling weaknesses, including a published key that does not
  correspond to what the notary signs.

Out of scope: volumetric testing of the hosted service, and requests to
alter what a specific verification says about a specific record. A finding
is credited and fixed on its technical merit; no payment changes a verdict.

## Response expectations

We aim to acknowledge within 7 days. We will tell you what we are doing and
when it ships. We will not promise a fix date before we have reproduced the
problem.
