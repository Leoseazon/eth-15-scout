# MAIN funding-only correction — 2026-12-02
Draft only. Parent f62443ffaa8c0429d3332eeeacce6a4e4c9936b7; verified production source-module checkpoint 138def6bef877e1fa27fcea605c48bcbb7ab8f12.
Preserve the original November 29 handoff as historical evidence.
- Require explicit flat open=null, paused/armed=false, pending=[], exact cash/realized/trade count.
- First deposit only. Independently sum every completed trade P&L in integer cents and require cash=original seed+realized P&L before any deposit. Malformed/missing P&L blocks action. No silent repair.
- Receipt includes purpose and operator-supplied approvedReleaseId (40 lowercase hex Git commit SHA); replay must match it. This syntax check records the claimed approval; it is NOT proof of owner approval. Operator must verify the exact approved release independently.
- Preserve initial seed, daily risk, historical trades and official settlement accuracy. No actual funding, admin credential provisioning, merge or deployment authorized by this file.
- Funding remains default OFF. MAIN's current live admin binding is absent; private invocation and recovery must be established before any production action. Cloudflare export feature access was denied; do not treat SQL-only exports or version rollback as full state recovery.
- Existing tests use a simulated storage implementation; isolated real-runtime transaction/restart proof and exact CI/dry-run still required.
