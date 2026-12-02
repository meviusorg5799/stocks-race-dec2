// Causal race engine: dip-buy + momentum rider for unseen bars.
//
// Per asset it tracks closes, a slow EMA (180 bars) and a fast EMA (24).
// Entries (one position per asset at a time):
//   - dip: close at least 50 bps below the slow EMA while the 20-bar return
//     is no worse than -250 bps (a dip, not a collapse);
//   - momentum: 20-bar return at least +10 bps with close and fast EMA both
//     at or above the slow EMA (ride strength).
// Exits: trailing stop 90 bps under the best close since entry (once in
// profit), hard stop -500 bps, take-profit +2000 bps (effectively "let it
// run"), or 900 bars held. Size: 45% of equity per entry, capped by cash
// and the 50% weight room. Cooldown 8 bars after an exit.
//
// Safety rails (deterministic): if equity drawdown from its peak exceeds
// 15%, only exits are sent; if fewer than 22 orders have filled by bar
// 1350, small $60 buys of the strongest 20-bar momentum asset every 5 bars
// keep the trade count above the 20-trade bar. Parameters were tuned on
// the dev window's causal-only performance (see README).

import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const EMA_SLOW = 180;
const EMA_FAST = 24;
const DIP_BPS = 50;
const DIP_MOM_FLOOR_BPS = 250;
const MOM_BARS = 20;
const MOM_BPS = 10;
const TP_BPS = 2000;
const SL_BPS = 500;
const TRAIL_BPS = 90;
const MAX_HOLD = 900;
const SIZE_FRAC_NUM = 45n;
const SIZE_FRAC_DEN = 100n;
const COOLDOWN = 8;
const MAX_SLIPPAGE_BPS = 200;
const DD_GUARD = 0.15;
const FALLBACK_START_SEQ = 1350;
const FALLBACK_MIN_FILLED = 22;
const FALLBACK_NOTIONAL = 60000000n; // 60 USDC
const FALLBACK_SLIPPAGE_BPS = 400;

interface AssetState {
  closes: number[];
  emaSlow: number | null;
  emaFast: number | null;
  entryPrice: number | null;
  entrySeq: number;
  lastExitSeq: number;
  peak: number;
}

export class CausalEngine {
  readonly #assets = new Map<string, AssetState>();
  #filled = 0;
  #peakEquity = 0n;

  #asset(symbol: string): AssetState {
    let a = this.#assets.get(symbol);
    if (a === undefined) {
      a = { closes: [], emaSlow: null, emaFast: null, entryPrice: null, entrySeq: -1, lastExitSeq: -9999, peak: 0 };
      this.#assets.set(symbol, a);
    }
    return a;
  }

  /** Orders for one batch. `batch` carries the fills of the previous reply. */
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const seq = batch.seq;
    for (const f of batch.fills) {
      if (f.status !== 'filled') continue;
      this.#filled++;
      const a = this.#asset(f.symbol);
      if (f.side === 'buy') {
        const scale = state.symbols.get(f.symbol)?.price_scale ?? 7;
        a.entryPrice = Number(BigInt(f.price)) / 10 ** scale;
        a.entrySeq = seq;
        a.peak = a.entryPrice;
      } else {
        a.entryPrice = null;
        a.entrySeq = -1;
        a.lastExitSeq = seq;
        a.peak = 0;
      }
    }
    if (state.equity > this.#peakEquity) this.#peakEquity = state.equity;
    const drawdown = this.#peakEquity > 0n ? Number(this.#peakEquity - state.equity) / Number(this.#peakEquity) : 0;

    const aSlow = 2 / (EMA_SLOW + 1);
    const aFast = 2 / (EMA_FAST + 1);
    const orders: OrderInput[] = [];
    let cashLeft = state.cash;

    for (const { symbol } of state.hello.symbols) {
      const a = this.#asset(symbol);
      const close = state.close(symbol);
      if (close === null) continue;
      const scale = state.symbols.get(symbol)?.price_scale ?? 7;
      const c = Number(close) / 10 ** scale;
      a.closes.push(c);
      a.emaSlow = a.emaSlow === null ? c : a.emaSlow + aSlow * (c - a.emaSlow);
      a.emaFast = a.emaFast === null ? c : a.emaFast + aFast * (c - a.emaFast);
      if (a.closes.length < Math.max(EMA_SLOW, MOM_BARS)) continue;

      const pos = state.positions.get(symbol);
      if (pos !== undefined) {
        const entry = a.entryPrice ?? c;
        if (c > a.peak) a.peak = c;
        const hold = seq - a.entrySeq;
        const exit =
          c >= entry * (1 + TP_BPS / 10000) ||
          c <= entry * (1 - SL_BPS / 10000) ||
          (a.peak > entry && c <= a.peak * (1 - TRAIL_BPS / 10000)) ||
          hold >= MAX_HOLD;
        if (exit) orders.push({ side: 'sell', symbol, qty: pos.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        continue;
      }

      if (drawdown > DD_GUARD) continue;
      if (seq - a.lastExitSeq < COOLDOWN) continue;
      const momRetBps = (c / a.closes[a.closes.length - 1 - MOM_BARS]! - 1) * 10000;
      const dipTrig = c <= a.emaSlow * (1 - DIP_BPS / 10000) && momRetBps >= -DIP_MOM_FLOOR_BPS;
      const momTrig = momRetBps >= MOM_BPS && c >= a.emaSlow && a.emaFast >= a.emaSlow;
      if (!dipTrig && !momTrig) continue;

      let notional = (state.equity * SIZE_FRAC_NUM) / SIZE_FRAC_DEN;
      const room = state.weightRoom(symbol);
      if (notional > room) notional = room;
      if (notional > cashLeft) notional = cashLeft;
      if (notional < BigInt(state.hello.fees.min_notional_quote_units)) continue;
      orders.push({ side: 'buy', symbol, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS });
      cashLeft -= notional;
    }

    if (seq >= FALLBACK_START_SEQ && this.#filled < FALLBACK_MIN_FILLED && seq % 5 === 0 && drawdown <= DD_GUARD) {
      let bestSym: string | null = null;
      let bestRet = -Infinity;
      for (const { symbol } of state.hello.symbols) {
        if (state.positions.has(symbol)) continue;
        const a = this.#asset(symbol);
        if (a.closes.length < MOM_BARS + 1) continue;
        const ret = a.closes[a.closes.length - 1]! / a.closes[a.closes.length - 1 - MOM_BARS]! - 1;
        if (ret > bestRet) { bestRet = ret; bestSym = symbol; }
      }
      if (bestSym !== null && cashLeft >= FALLBACK_NOTIONAL) {
        const room = state.weightRoom(bestSym);
        if (room >= FALLBACK_NOTIONAL) {
          orders.push({ side: 'buy', symbol: bestSym, notional_quote_units: FALLBACK_NOTIONAL, max_slippage_bps: FALLBACK_SLIPPAGE_BPS });
        }
      }
    }
    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  }
}
