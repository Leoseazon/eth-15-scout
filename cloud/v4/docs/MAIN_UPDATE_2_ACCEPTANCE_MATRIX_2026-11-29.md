# ETH-15 Scout V4 MAIN — Update 2 acceptance matrix
**Dated:** November 29, 2026 (research/design checkpoint)  
**Scope:** MAIN paper Worker `eth-15-scout-cloud-v4test` exclusively.  
**Status:** Working engineering specification implemented on an ISOLATED DRAFT branch for review/testing; **not a live-policy approval, merge or deployment**.  
**Source:** Original frozen 165 MAIN paper trades, independent ten-page re-review, corrected MAIN PR #24. G1's stray one-bid 60% test was removed at commit `ad1c510ada863a473497a583ecbf4119ed976977`.

## Selected working behavior (MAIN Update 2 only)
- Begin observing a held MAIN paper position immediately after purchase; **early defensive SELL is eligible only at 12:00 > time remaining > 6:00**.
- The early drawdown trigger is **uniform >=40%** against the **original paid contract ASK**, not 30/35/40 adaptation and not the ETH index's percentage return. Contract-price comparison uses exact **1/10,000-dollar integer ticks**: `5*(entryTicks-bidTicks) >= 2*entryTicks`.
- Require TWO **distinct WS exchange frames** with **subscription ID + increasing sequence number**, a fresh same-contract **held-side bid**, depth >= entire position quantity at each frame, 10–30 seconds between distinct frame receipt times and each receipt <=5 seconds old when assessed. An identical stream sequence cannot count again even if a cached book is reread at a later local time. A subscription reset starts a new pair.
- If the first observation's drawdown becomes <40%, clear the pending candidate. If the second is too late (>30 seconds), restart with that observation as first; if too early (<10 seconds), continue waiting.
- When a qualified second bid confirms >=40% and **no separately enabled recovery grace applies**, perform ONE simulated early paper SELL using the currently displayed held-side bid and existing fee rounding/depth checks. Missing RTI or Kraken candles NEVER independently justify a recovery grace; they do not block the baseline bid-driven emergency protection.
- A separate one-time **20-second recovery grace** is implemented only as a testable **OFF-by-default helper option**. It is not enabled in the running paper decision caller. If separately approved later, require two independently time-advanced fresh official `ETHUSD_RTI` readings showing improving signed margin toward the original target, plus an already-closed 3m trend supporting the held side. No second grace. After expiry, require another fresh qualifying quote; if still >=40%, exit. No guaranteed fills.
- Do not add an immediate **single-bid 60% SELL** exception. A 60% drop in the early window follows the same two-frame requirement.
- Precedence from existing MAIN policy remains: at **<=6:00**, a depth-qualified >=40% drawdown triggers the legacy single-valid-bid emergency SELL. When **>60 seconds remain**, a fresh held-side **>=96c BID** triggers the existing profit SELL. At **<=60 seconds**, the 96c shortcut does not force a sale; settlement/pending behavior stays unchanged. Never sell without a qualifying quote.
- No changes to entry quality, side selection, stake, fees, one-entry-per-market, paper-only execution, official settlement scoring, or other profiles. **MAIN Update 3 remains absent/OFF**, never implicitly activated.

## Deterministic acceptance cases
| Case | Input | Required outcome |
|---|---|---|
| U2-01 | 12:00 remaining | No early-defense exit; no pending confirmation |
| U2-02 | 11:59.999 remaining, first >=40% bid | HOLD pending second |
| U2-03 | exactly 6:00, valid >=40% bid | Existing final-six-minute single-bid emergency sale, not early two-bid path |
| U2-04 | 45c entry ->27c bid | Exactly 40%; trigger eligible (also final-six-minute) |
| U2-05 | 45c->27.01c | Below 40%; HOLD unless separate existing exit |
| U2-06 | 50c->30c, first new authenticated frame | HOLD; no first-quote sale |
| U2-07 | 50c->30c, second fresh increasing seq 15s later, sufficient depth | One paper SELL; journal with fillVerified=false |
| U2-08 | First quote 50c->19c (62% loss) | HOLD; no unapproved 60% one-bid panic exception |
| U2-09 | Same sid+seq repeated with new receipt timestamp | Cannot count as second |
| U2-10 | Changed subscription sid | Reset confirmation; must establish new pair |
| U2-11 | Second receipt 9s or 31s apart | No SELL on unqualified pair; 31s becomes new first |
| U2-12 | Bid recovers to <40% drop | Clear candidate, require new pair |
| U2-13 | Missing seq, stale/crossed/wrong ticker, shallow book | Never fabricate an early paper SELL |
| U2-14 | Missing index or 1m/3m/5m Kraken candles | No automatic recovery grace; verified two bid frames may still protect |
| U2-15 | Verified index progress + closed trend, grace OFF | Two bids confirm SELL; no implicit grace |
| U2-16 | Verified progress + fresh second index timestamp + confirming 3m, separately grace ON | At most one 20s grace; fresh price required after expiry |
| U2-17 | Stale/unchanged official index timestamp or adverse trend | No grace |
| U2-18 | First bid >=96c with >60s remaining | Existing profit sale retains precedence |
| U2-19 | Exactly 60 seconds remaining, >=96c no drop | No automatic 96c sale |
| U2-20 | Later duplicate tick after completed sale | No second paper sell, no second ledger debit |
| U2-21 | Other strategy profile / unsupported open contract | Original behavior; no MAIN Update 2 early exit |
| U2-22 | Restart/persist position with first frame | Preserve candidate and grace-used flag; cannot grant a second grace or count same frame twice |

## Readiness, evidence, and limitations
- The testable code paths are review candidates, **not a trade-logic deployment**. An engineer/owner must review the new source diff and choose whether to approve the exact policy prior to any merge/deployment.
- A reconstructed WS view includes `sid`, `seq`, `receivedAt`, `sendingAt`, `exchangeEventAt`; the underlying stream validates sequence/gaps. This improves evidence over duplicated proxy timestamps but is still a **displayed-price paper simulator**, not guaranteed Kalshi execution.
- Market data archive is sampled (~15s), so the original 165 cannot prove all threshold crossing times, two independent frames or actual fillability. Counting observed quotes is not an out-of-sample after-fee edge.
- **G1:** old test mismatch fixed in PR #24. **G2–G4:** only after candidate CI, branch review and state/restart testing. **G5:** MAIN Update 3 remains OFF. **G6:** active Cloudflare source SHA, DO preservation, dry-run and rollback still needed. **G7:** chronological evidence, missed-winner risk, pricing, fees/depth and rule overlaps must be documented, not optimized on original 165.
- No update is assumed profitable. No running Worker, Durable Object, live market data subscription, or paper bankroll is modified by this branch.
