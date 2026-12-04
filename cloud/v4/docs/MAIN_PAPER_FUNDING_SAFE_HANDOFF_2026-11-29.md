# MAIN V4 — paper funding-only handoff
Dated November 29, 2026 (America/Chicago). **DRAFT ONLY — no deployment, deposit, Worker state mutation, or bankroll reset.**

## Observed historical/production facts, not source attestation
- Cloudflare screenshots show MAIN Worker eth-15-scout-cloud-v4test, active deployment e416f286-93db-4554-b53d-7d0633f3d9c7 at 100%, binding SCOUT_V4 / ScoutEngineV4, and named DO instance v4-single-paper-scout. The deployed code's matching GitHub commit SHA remains unknown.
- Data Studio SELECT returned 223 completed paper trades, 89 profitable, 134 losing, trading P&L -$45.81. MAIN dashboard showed $54.19 available paper cash, 0 open positions and 0 unsettled positions. These values are time-specific and can change.
- The original frozen 165 MAIN trades and their original audit remain separately immutable. The 223-trade export was preserved separately but does not constitute a complete backup of Durable Object KV and SQL state.

## Why funding-only
The current MAIN code does not have a paper deposit ledger. Implementing the one-time transaction in an isolated draft from the older two-Worker isolation branch avoids bundling funding with unmerged MAIN trading-update PRs #24/#26/#27. Source branch ancestry does NOT establish a match with the current deployed Cloudflare version. Do not deploy until verified.

## Implemented candidate (not live)
- Add table main_paper_funding: unique fixed funding ID, timestamp, amount, cash before/after, preserved trade count and unchanged realized P&L, immutable JSON receipt.
- Add separate PAPER FUNDING entry to existing events table, never to trades, prediction results, or settlement P&L.
- Inside one Cloudflare Durable Object transactionSync, insert funding record, insert event, update only persisted runtime KV cash to exactly 100.00 using cents.
- Keep original starting bankroll/initial=100, realized trading P&L, trades, position history, risk parameters and all journal entries unchanged.
- Duplicate/retry requests with the same fixed ID return original receipt without a second deposit. Changed preconditions or any prior funding record are refused.
- Outer Worker already requires SCOUT_ADMIN_TOKEN. Funding action additionally needs MAIN_PAPER_FUNDING_ENABLED = "true" (absent from the checked config; default denied). Merely deploying a source candidate never triggers funding.
- Admin-only GET /v1/main-funding/preview is read-only; explicit POST /v1/main-funding/commit requires exact confirmation, expected cash, realized trading P&L and completed trade count.
- Commit refuses if monitoring active, armed, open position, pending settlement, missing runtime, changed initial, nonpositive amount, or any balance/count drift. A write attempt needs an independently approved pause and exact approval snapshot.
- The funding function is NEVER called by the paper trading engine, 15-second scheduler, support/resistance, AI research or website viewing.

## Tests / evidence
Offline mock Durable Object tests cover preview, math, one atomic deposit, retry, mismatched replay, stale P&L/count/cash, paused/flat requirements, rejected extra fields, rollback on failed event insert, and unchanged trade P&L/starting bankroll. GitHub CI is required for reviewed code; passing tests do not verify production Durable Object durability.

Cloudflare's SQLite-backed DO Storage docs explain KV and SQL storage semantics and transactionSync:
https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/

## G6 pre-release sequence — still pending
1. Attest active production Cloudflare UUID to actual matching GitHub source SHA; verify DO binding and no cross-Worker state reference.
2. Preserve full MAIN runtime KV, complete relevant SQL ledgers (not just the 223-trade CSV), and confirm a safe recovery/rollback strategy before any deploy.
3. Review funding-only source diff and CI; obtain separate owner permission for a funding-only deploy. No trading-rule changes in that release.
4. At a chosen between-round window, obtain separate permission to pause MAIN; wait for monitoring=false, armed=false, open=null, pending=[].
5. Verify fresh live cash/realized/trade count and obtain read-only funding preview; never assume the historical $54.19 remains current. Amount is exactly 100.00 minus confirmed available cash at that moment.
6. Obtain EXPLICIT separate GO for enabling MAIN_PAPER_FUNDING_ENABLED and applying the exact preview-approved one-time deposit. Do not issue any POST now.
7. Verify one deposit and one event, cash=100.00, unchanged initial=100, unchanged realized P&L and trade count; then disable funding action and resume monitoring only with separate permission.
8. Review the separate trading draft changes and G1–G7 independently. Funded cash is NOT trading profit, and the frozen 165-trade historical audit does not change.

No production action is authorized by this document.
