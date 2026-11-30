# MAIN Update 3 — lightweight 5m support/resistance observer
**Research/design date:** November 29, 2026 (America/Chicago).  
**MAIN Worker:** `eth-15-scout-cloud-v4test`; currently deployed Cloudflare version visually verified as prefix `e416f286` at 100% production traffic on Nov 29. Actual source Git SHA for that deployment is **not authenticated**.  
**Status:** **DRAFT / SHADOW ONLY**. No merge, Cloudflare deployment or new trade decision approved here. Distinct from MAIN Updates 1 (Entry Quality) and 2 (Intelligent HOLD/SELL).

## Provenance and scope
- Original master blueprint dated Nov 29, support/resistance / PM Countdown re-review: the old `structure.js` `findZones` already inspected last 85 completed 5m candles with 2-left/2-right pivot confirmation and >=2 grouped touches. Its `structuralEntry` veto is not enabled in the Opportunistic settlement-first MAIN entry path.
- Nov 29 independent Rev4 audit: conditional active one-time entry WAIT requires **its own** causal evidence/redundancy and negative-case tests. No automatic switch of MAIN's paper decisions from simply installing a module.
- This observer is an **independent non-decision layer**, invoked **after** the `settlementFirstPaperStep()` result is chosen; it does not feed `evaluateSettlementFirst()` or `advanceMainPositionDefense()` and cannot change BUY/WATCH/HOLD/SELL, stake size, or the paper ledger.

## Research-backed method (and limitations)
1. **Source:** existing Kraken **ETH/USD** completed 5-minute OHLC candles already fetched on MAIN's normal tick. **No** third-party scraping, Binance API, extra Worker, external service, AI dependency or new market requests.
2. **Validation:** require 30+ strictly chronological, UTC-aligned, contiguous completed 5m bars; reject open/future bars, duplicate/gapped timestamps, malformed OHLC/volume and stale last close (>10m). Evaluate **at most 85** recent bars to limit CPU (do **not** claim the unreleased 120x5m lookback is live).
3. **Confirmed pivots:** pivot high must exceed the prior 2 highs and be at least as high as the following 2 highs; pivot low mirrors. Two **RIGHT-hand completed 5m bars** must exist, so a pivot is only available 15 minutes after its own start. No hindsight reconstruction of an unconfirmed peak.
4. **ATR14:** Wilder-smoothed True Range from the **completed 5m rows**; volatility-based zone half-width `max($0.40, min(max(0.35*ATR14,0.02%*spot),0.14%*spot))`. Coefficients are transparent engineering initial hypotheses, **not** source-endorsed optimum or validated trading parameters.
5. **Zones:** group only swing extremes of **same type** within tolerance, with >=2 independent pivot events separated >=3 5m bars. Report zone lower/center/upper, touches, source last-confirmed time, ATR and as-of. If insufficient evidence, report UNAVAILABLE or NO_CONFIRMED_ZONES instead of invented levels.
6. **Target-aware hypothetical entry caution:** compare the original Kalshi opening target with the *fresh* official `ETHUSD_RTI` only after checking index identity/age, matching Kraken spot and `abs(officialIndex-spot) <= max($3, 4 * oneMinuteSD)`. For an **out-of-money UP** hypothesis, look for a confirmed resistance zone in the index-to-target corridor; for **out-of-money DOWN**, confirmed support. A zone does not count if already beyond target or if a **completed** 3m two-close breakout is validated after its formation. This is a **hypothetical caution output**, never an active BUY veto.
7. **Exchange basis:** Kraken technical zones are not the authenticated Kalshi settlement benchmark; no automatic conversion of $spot to $index. An index/spot mismatch outside the bound, absent official reading or absent volatility data yields **LEVELS_ONLY** with no target-dependent claim.
8. **Read-only exposure:** `s.mainSupportResistanceShadow` and `/v1/status.mainSupportResistanceShadow`; mirrored into `marketSnapshot.supportResistanceShadow` when chart data exists. No additional journal row per tick, no extra fetch, no historical trade rewrite.

## Strong independent educational references (retrieved 2026-11-29)
- CME Group, [Support and Resistance](https://www.cmegroup.com/education/courses/technical-analysis/support-and-resistance): treat reactions as **zones**, not a perfect penny-exact price.
- Fidelity, [Pivot Points High/Low](https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/pivot-points-high-low): confirms swings using **bars to the left AND right**; our 2/2 count is an initial short-horizon parameter, not Fidelity's recommendation.
- Fidelity, [Average True Range](https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/atr): volatility proxy for adaptive band width.
- StockCharts, [Support and Resistance](https://chartschool.stockcharts.com/table-of-contents/chart-analysis/support-and-resistance): price reactions, multiple highs/lows and zones, imperfect break/retest behavior.
- The old `sr_levels.na.to` webpage describes **Binance ETHUSDT** / 15-minute pivots. It has **no confirmed licensed real-time API contract for MAIN**; do not scrape or label its levels as official ETHUSD_RTI.

## Deterministic verification matrix for this shadow release
- 2 confirmed highs create resistance; 2 confirmed lows create support; latest confirmation timestamp <= now.
- Single high and a would-be second high only **1 right-hand closed bar old**: no two-touch resistance.
- Reject unfinished bar, future bar, stale rows, data gaps, duplicates and impossible OHLC.
- UP resistance / DOWN support symmetry; reject unrelated barrier outside original target corridor.
- If the hypothesized side is already on the favorable side of the opening target, no out-of-money caution.
- Two completed 3m closes beyond the applicable zone after confirmation suppress stale barrier caution.
- Missing RTI, stale RTI, missing volatility, and wide exchange basis: no target-dependent S/R opinion.
- Check time/price source fields and make sure output is deterministic, no mutation of candles and zero operational permission.
- Static integration guard: new helper invoked **after** `settlementFirstPaperStep`, and never imported by paper decision engine.

## Mandatory G5 activation gate before *any* one-time active WAIT
No active entry-veto mode is coded or enabled. Before changing MAIN decisions: collect independent chronological matched decision traces, measure missed affordable winners, cases already vetoed by existing 3m trend or other safeguards, the exact effect of each hypothetical 15–45s one-use WATCH, stale/cross-venue mismatches, timing/price/depth consequences, and prospective out-of-sample behavior. A one-use flag and explicit separate owner approval are required; do not imply 100% accuracy or profitability.

**Safety:** This code is on an isolated GitHub review branch only. No Cloudflare deployment, Durable Object migration, journal rewrite, bankroll reset, Side Bot changes or order API.
