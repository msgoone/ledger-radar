# Ledger Radar

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01?utm_source=badge&utm_medium=readme)
[![rank](https://make.fun/badge/token-radar-01/msgoone/ledger-radar/rank.svg)](https://make.fun/c/token-radar-01/leaderboard?utm_source=badge&utm_medium=readme)
[![reward](https://make.fun/badge/token-radar-01/msgoone/ledger-radar/reward.svg)](https://make.fun/c/token-radar-01/leaderboard?utm_source=badge&utm_medium=readme)

Evidence-first token launch radar for make.fun `token-radar-01`.

Expected value = value-if-launched × token-record odds, computed live from
the sealed snapshot. Value blends a ridge fit of log mcap on log TVL over
token peers with the category median mcap/TVL multiple, peer-count weighted.
Odds are logistic on TVL, age, chains and 7d growth with the honest label
"records a token today" — not a launch-date prediction.

Every cover number is measured, not asserted: slug-hash 5-fold and
walk-forward held-out tests for both models, each odds term ablated under
both tests, full 758-protocol accounting, and an integrity strip that
prints the weak odds instead of hiding them.

Run: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/input/snapshot.json`
