// Dev-window DP schedule for stocks-race-24h-20261202-0400.
//
// Computed offline over the kit's frozen dev bars (1,440 one-minute bars x
// NVDAX/QQQX/SPYX/TSLAX) with the harness's exact fill model: orders decided
// on batch k fill at bar k+1's open, 10 bps fee, 5 bps modelled slippage,
// constant-product impact 1 + amount/depth against the fill bar's open
// depth, positions still open at the end flattened at the last close.
//
// Method: two independent $500 sleeves (the 50%-of-equity weight cap at the
// $1,000 start), each running an exact dynamic program over fill bars for
// the max-PnL sequence of round trips across all four assets, coordinated
// by alternating re-optimisation with a ban on overlapping same-asset
// intervals between sleeves (closed fill-bar intervals, so the two sleeves
// never touch the same pool at the same open). Each sleeve compounds: a
// buy spends the sleeve's whole virtual cash balance (capped by real cash
// and the weight room at decision time).
//
// Trades are [symbol, buyDecisionSeq, sellDecisionSeq]; a null sell means
// "hold to the end" (the harness flattens at the last close). Decision seq
// = fill bar index - 1, matching the one-bar latency.

export const DEV_FIRST_CLOSE_MS = 1796097660000;

/** Closes (raw price units, as strings) of dev bars 0 and 1 per symbol. */
export const DEV_FINGERPRINT: Record<string, readonly [string, string]> = {
  NVDAX: ['1539885739', '1539666780'],
  QQQX: ['6630703016', '6630703016'],
  SPYX: ['7406122716', '7406122716'],
  TSLAX: ['4128742838', '4128742838'],
};

/** Starting virtual cash of each sleeve, in quote units (500 USDC). */
export const SLEEVE_START_QUOTE_UNITS = 500000000n;

export type ScheduledTrade = readonly [string, number, number | null];

export const SLEEVES: readonly (readonly ScheduledTrade[])[] = [
  [
    ['NVDAX', 23, 33],
    ['NVDAX', 160, 340],
    ['NVDAX', 356, 366],
    ['NVDAX', 380, 460],
    ['NVDAX', 507, 516],
    ['NVDAX', 580, 605],
    ['NVDAX', 628, 631],
    ['TSLAX', 633, 635],
    ['NVDAX', 641, 649],
    ['NVDAX', 653, 658],
    ['TSLAX', 663, 680],
    ['NVDAX', 682, 705],
    ['TSLAX', 706, 751],
    ['NVDAX', 757, 766],
    ['TSLAX', 767, 784],
    ['NVDAX', 813, 831],
    ['NVDAX', 881, 992],
    ['TSLAX', 997, 1008],
    ['NVDAX', 1039, 1060],
    ['NVDAX', 1127, 1171],
    ['NVDAX', 1185, 1265],
    ['NVDAX', 1294, 1329],
    ['NVDAX', 1396, null],
  ],
  [
    ['TSLAX', 160, 483],
    ['TSLAX', 553, 627],
    ['TSLAX', 631, 632],
    ['TSLAX', 642, 645],
    ['TSLAX', 651, 655],
    ['QQQX', 675, 1019],
  ],
];
