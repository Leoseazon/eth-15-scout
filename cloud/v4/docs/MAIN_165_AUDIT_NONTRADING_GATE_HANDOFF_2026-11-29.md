# ETH-15 Scout V4 MAIN — engineering-only audit handoff
**Research date:** 2026-11-29 (America/Chicago)  
**Audited MAIN:** `eth-15-scout-cloud-v4test`  
**Original frozen cohort:** E1, 165 completed MAIN paper trades, exported 2026-11-28T18:08:31.323Z  
**Reviewed PR #24 head:** `adeae85a70ca37702e0b2123d869bbd9a8a5a721`  
**Source:** 10-page independent MAIN re-review dated November 29, 2026; original signed eight-page audit and preserved E1/E2/E3.  

## Scope and authorization boundary
This branch adds only static configuration/source guard tests and this documentary handoff. There are **no edits** to the paper-trading decision engine, strategy thresholds, position sizing, BUY/HOLD/SELL policy, Durable Object schema, deployment scripts, or Cloudflare configuration. This branch does not merge or deploy anything.

Original audit purpose: evaluate whether the selected decisions are coherent, implemented faithfully, based on valid as-of inputs, protected against errors, and operationally safe. Neither a profitable backtest nor a return forecast is a condition for sound engineering; no future profitability is claimed.

## Mandatory names / avoid research-to-MAIN attribution errors
- **MAIN** is `eth-15-scout-cloud-v4test`, configured by `cloud/wrangler.v4paper.toml`, entrypoint `cloud/v4/src/main-only-worker.js`, Durable Object binding `SCOUT_V4` / class `ScoutEngineV4`.
- **MAIN Update 1**: Entry Quality (zero-family candidate to WATCH).
- **MAIN Update 2**: Intelligent HOLD/SELL Protection, including any recovery-grace refinement; one update, not separate independent systems.
- **MAIN Update 3**: Support/Resistance Entry Protection; proposed OFF/shadow until separately validated.
- **Side Bot A**, **Side Bot B**, **Side Bot C**, **Side Bot A2**, **Side Bot B2**, and **Side Bot C2** are *research policy names* inside the independent `eth-15-scout-v4-controls` Worker, not MAIN features or six independently verified Workers.
- Research Worker config: `cloud/wrangler.v4controls.toml`; entrypoint `cloud/v4/src/controls-only-worker.js`; DO `SCOUT_CONTROLS` / `ScoutControlResearchV4`. Research policy modules: `shadow-opportunity-policies.js`, `candidate-c-observer.js`, `shadow-quality-revisions.js`; observer: `shadow-research-observer.js`.
- Use **G1–G7** for release gates. Preserve literal legacy identifiers in raw code and signed historical documents.

## Verified historical facts, not new live performance
- Frozen MAIN journal: **165 trades, 64 profitable, 101 losing, net −$38.53**, 73/165 correct official settlement-side predictions (44.2%), 101 emergency stops. All recorded fills were paper simulated.
- 9 zero-family purchases lost −$10.99 in-sample; not a validated forward BUY veto.
- 48 recorded reversal/recovery entries: 11 correct official sides, −$16.94 recorded paper P&L; price and entry pattern are confounded.
- The sampled research archive can witness historical bid conditions in MAIN's markets, but cannot establish exchange-event-distinct quotes, actual executions, causal strategy improvements or Side Bot P&L inside MAIN.

## Prioritized open MAIN gates — **do not silently change policy**
1. **G1: Written severe-loss specification.** PR #24 test expects a one-bid 60% PAPER_SELL; current helper requires a second confirmation. The owner must decide intended behavior before anyone edits either assertion or decision logic.
2. **G2: MAIN Update 2 exact design.** PR helper currently uses 30/35/40% adaptive thresholds, lacks the selected 12:00-to-6:00 time gate and one-use grace. The previously proposed uniform ≥40%, two independently fresh 10–30s spaced full-depth bids and possible bounded grace remain **proposals**, not approved live code.
3. **G3: Fast-path and source safety.** Check optional-candle dependency, authentication, actual independent bid identity, age/depth and failure handling without creating a phantom exit.
4. **G4: Numerical/time/restart correctness.** Exact 45¢ to 27¢ = 40% must trigger if policy calls for ≥40%; check threshold equality, exact clock boundaries, duplicate events, persistence and restart.
5. **G5: MAIN Update 3.** Not yet implemented in PR #24; separate, OFF/shadow, causal no-lookahead tests and nonredundancy required before activation.
6. **G6: Safe release identity.** Complete CI, pinned tested SHA, Wrangler dry-run, verified Cloudflare version/source identity, paper-only state, original DO/ledger preservation and rollback.
7. **G7: Reasoning/non-regression.** Ensure context-aware trade logic, 96¢ profit-exit priority, final-six-minute emergency stop, original risk/fee limits, same-contract WATCH, missed low-price winners and recovery cases are covered. **No required forecast of positive P&L.**

## What this branch fixes (engineering-only)
A new automated `main-worker-identity-guard.test.mjs` checks **static** MAIN/research Worker identifiers, Wrangler entrypoints, distinct DO class/binding names, disarmed research mode, and that MAIN's orchestration/position state machine do not directly reference research-only policy modules or research DO. It uses Node's built-in test runner; it makes no network or Cloudflare calls.

These checks reduce the risk of inadvertently mixing systems when editing future MAIN releases. They **do not prove** complete runtime isolation, source-to-deployed-build attestation, independent rate limits, feed freshness, quote execution or policy profitability.

## Current verified GitHub finding / stop rule
At the audited head above, PR #24 is **open, draft and unmerged**; the recorded Windows and Linux CI jobs both fail at the unresolved single-bid 60% test. Creating or passing the static isolation tests must **not** be misrepresented as resolving G1–G7 or clearing PR #24.

**Next action:** review this branch's small nontrading diff and independently test its new guard; separately settle G1 in a written owner-approved acceptance matrix before touching trade-decision code. Keep existing MAIN and research Workers running without modification until a separately authorized release.
