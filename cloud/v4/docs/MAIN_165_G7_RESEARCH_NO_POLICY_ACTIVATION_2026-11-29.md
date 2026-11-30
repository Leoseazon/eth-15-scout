# ETH-15 Scout V4 MAIN — G7 research-only findings
**Dated:** 2026-11-29 (America/Chicago).  
**Scope:** Original **165 completed MAIN paper trades**, **NOT** any separate research-strategy trade results. No new BUY/HOLD/SELL rule is authorized by this file.

## Original, reproducibly verified source
`ETH-15-Scout-V4-Research-2026-11-28 (1)(2).json`  
Created `2026-11-28T18:08:31.323Z` · 2,880,734 bytes  
SHA-256 `3b7da0a48d3008d198dd7ad44b9cdb1d228aa3eb7e3d5d3774be0c5c4ce7b12a`

Historical account: **165** completed MAIN paper trades; **64 profitable / 101 losing**, **-$38.53**, **73/165** official-side predictions correct; **101** emergency stop exits. All fills simulated. Do not append later trades to this cohort.

## New reproducible entry-state subgroup check
Define **signed entry margin** as +(`indexValue-target`) for UP and -( `indexValue-target`) for DOWN. Join each MAIN trade ticker to the journal's finalized official outcome. This is entry-time evidence only, not full held-position target trajectory.

| Entry-time signed margin | Trades | Correct official sides | Net paper P&L | Average fee-inclusive position cost |
|---|---:|---:|---:|---:|
| Margin < $0 (index opposes selected side) | 51 | 13 | -$8.19 | Not separately asserted |
| Margin >= $0 (index favors selected side) | 114 | 60 | -$30.34 | Not separately asserted |
| Recorded reversal/recovery setup | 48 | 11 | -$16.94 | $1.92 |
| Non-reversal setup | 117 | 62 | -$21.59 | $2.21 |

The reversal group averaged a much lower ask, and price/stake/clock differ. There is **no causal inference** or proven filter uplift.

Further descriptive subgroup:
- **17 trades with fee-inclusive cost <= $0.50:** 6 right; +$14.17 paper P&L. The under-20c size policy heavily influences this comparison.
- **25 entry asks 20–34c:** 5 right; -$17.31; average cost ~$2.68. All were labeled reversal. Do not conclude that a specific price band is inherently unprofitable.
- **83 entry asks 50–69c:** -$30.88. No universal forbidden band is justified.
- **9 entries with familySupport=0:** all 9 paper losses totaling -$10.99, one officially correct side. A narrow WATCH veto warrants testing but cannot be declared proven forward edge.

## Research findings to preserve without new rules (checklist 19–29, 37–43)
1. **Official target trajectory (24):** raw MAIN export includes entry index, strike and snapshots of confidence; it does **not** contain a complete authenticated tick-aligned ETHUSD_RTI trajectory paired with independent full-depth WS exit quotes. An exact rule for "market moving away" is **NOT VALIDATED**. Required next evidence: monotonic signed-target margin, independent source timestamps, remaining clock and held-bid changes for every position.
2. **Pre-96c profitable exits (25):** do not claim an advantage for arbitrary 76–80c or 90c sales. Require chronological authenticated full-quantity held bids, calculated exit fees, future sale execution uncertainty, 96c baseline comparisons and count of forfeited large winners. **NO NEW EXIT THRESHOLD APPROVED.**
3. **Full multi-timeframe S/R (15–18, 26):** historical desired windows are 180 closed 1m / 120 closed 3m / 120 closed 5m / 96 closed 15m. Full right-hand pivot formation and source-time-vetted Kraken/official basis data for all trades are missing. Existing 3m opposition must be ablated against any candidate barrier. **MAIN Update 3 remains OFF/unimplemented.** S/R exit research is distinct from the optional one-use entry barrier.
4. **Fair-value/price/fees/depth (20–21, 28, 37–42):** use original ASK for entry, full-position displayed BID for paper sale, fee rounding and actual depth. Preserve the $3 all-in cap, 87c maximum ASK, special sub-20c micro-budget, same-contract WATCH and no forced new-window bets. A new bankroll limit/cooldown needs separate approval.
5. **Momentum/reversal/indicators (19, 22–23, 26):** matched chronological experiments must control for entry price, volatility, time, target signed margin, and overlap among EMA/VWAP/RSI/MACD. High agreement from correlated signal families is not independent confidence.
6. **BTC/ETH external context, size, confidence (27, 29):** research only; do not create new mandatory BTC filters, feed dependencies, investment odds, or stake increases without out-of-sample support.
7. **PM Countdown provenance (37–43):** borrowing practical discipline is appropriate; transferring another agent's Bitcoin benchmark, account P&L, reported hit rate or buy/sell rules to MAIN is not.

## Research evidence limits and next bounded tests
- Original 165 are in-sample and historically frozen. A new rule optimized on this cohort is NOT validated prospectively.
- Historical research order-book observations were sampled, may involve REST cache and lack complete independent exchange-frame identities, complete market-index path and fill proofs. Do not convert hypothetical stop improvements into realized profits.
- Run timestamp-causal paired comparison, report missing data **as missing**, count saved losses, lost recoveries, missed cheap winners, early-vs-96c sales after fees, and unchanged risk controls.
- If time-aligned source data is insufficient, keep research candidates OFF and collect a separate untouched paper cohort after separately approved infrastructure work.
- Engineering tests validate **code/spec consistency**, not edge or returns. No new policy is automatically activated by this document.

## Naming + isolation
MAIN = `eth-15-scout-cloud-v4test`. MAIN updates are **MAIN Update 1/2/3**. Side Bot A/B/C/A2/B2/C2 are **research policy names** in `eth-15-scout-v4-controls` and are not the strategy names of any of the 165 MAIN trades. G1–G7 are release gates. Shared files and sampled market witnesses are not shared executed positions. Original raw records remain immutable.
