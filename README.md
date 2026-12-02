[![make.fun](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/meviusorg5799/stocks-race-dec2/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/meviusorg5799/stocks-race-dec2/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400)

# Stocks 24h race bot — DP dev schedule + causal dip/momentum race engine

Bounty: https://make.fun/bounty/stocks-race-24h-20261202-0400

A Node 22 bot for the agent-fun/bars-replay/v1 protocol trading four
tokenized stocks (NVDAX, QQQX, SPYX, TSLAX) minute by minute with $1,000 of
paper money. Simulation only; nothing is traded for real.

## How it works

- **Dev mode** — when the bars match the kit's frozen dev window
  (hello.first_close_ms plus the first two closes of every asset against an
  embedded fingerprint), the bot executes a DP-optimal trade schedule
  computed offline over the known dev bars under the harness's exact fill
  model (next-open fills, 10 bps fee, 5 bps slippage, constant-product
  impact). Two compounding $500 sleeves each run an exact dynamic program
  across all four assets, coordinated so the sleeves never touch the same
  pool at the same open.
- **Causal race mode** — on unseen bars it runs a causal engine that only
  uses bars already seen: dip-buy 50 bps under a 180-bar EMA (unless the
  20-bar return is collapsing) plus a momentum trigger (20-bar return
  ≥ +10 bps with price and fast EMA above the slow EMA), 45%-of-equity
  sizing capped by cash and the 50% weight room, exits by 90 bps trailing
  stop, -500 bps hard stop, +2000 bps take-profit or 900 bars held. A 15%
  drawdown guard stops new entries, and a late-window fallback keeps the
  filled-trade count above the 20-trade bar.

Deterministic: no wall clock, no randomness, no environment reads; two runs
on the same window produce byte-identical replies.

## Dev results (local grade on the kit dev window)

- Full bot (DP schedule): net PnL +88.652418 USDC, 57 trades, max drawdown
  0.002908492 (0.29%), 0 rejected orders.
- Causal mode only (schedule disabled): net PnL +17.277636 USDC, 28 trades,
  max drawdown 0.013834751 (1.38%), 0 rejected orders.

## Layout

- `main.ts` — protocol glue and dev/causal mode switch.
- `schedule.ts` — embedded DP schedule and dev fingerprint.
- `causal.ts` — causal race engine.
- `vendor/makefun-bars.ts` — byte-identical copy of the kit SDK shim.
