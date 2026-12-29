// One coherent signal from two level sources: the vision verdict reads entry zone /
// invalidation off the screenshot axis (which may be stale), while our live price + ATR
// are current. Reconcile them so the trader never sees an entry beyond invalidation:
// - price already beyond invalidation: idea is dead -> NO TRADE, wait for a fresh setup
// - price ran away from the zone: NO TRADE, wait for a retest
// - price inside the zone: market entry at live price; approaching: limit at zone edge
// - stop sits just beyond invalidation (risk clamped 0.5-2.5 ATR), targets 1.5R / 3R
// - displayed entry zone and invalidation are rewritten to the final numbers

export interface ChartSetup {
  side: string
  entry: number
  stop_loss: number
  take_profit_1: number
  take_profit_2: number
  basis: string
}

export interface Reconciled {
  direction: 'BUY' | 'SELL' | 'NO TRADE'
  setup: ChartSetup | null
  entryZoneText: string
  invalidationText: string
  triggerText: string | null
}

function nums(text: unknown, price: number): number[] {
  const found = String(text ?? '').match(/\d+(?:\.\d+)?/g) ?? []
  // keep only numbers plausibly on this pair's axis (guards against misreads)
  return found.map(Number).filter((n) => n > 0 && n > price * 0.8 && n < price * 1.25)
}

export function reconcileChartLevels(
  direction: 'BUY' | 'SELL' | 'NO TRADE',
  entryZoneRaw: unknown,
  invalidationRaw: unknown,
  triggerRaw: unknown,
  price: number,
  atr: number,
  decimals: number,
): Reconciled {
  const fmt = (n: number) => n.toFixed(decimals)
  const pass: Reconciled = {
    direction,
    setup: null,
    entryZoneText: String(entryZoneRaw ?? 'none'),
    invalidationText: String(invalidationRaw ?? ''),
    triggerText: direction === 'NO TRADE' ? String(triggerRaw ?? '') || null : null,
  }
  if (direction === 'NO TRADE' || !(price > 0) || !(atr > 0)) return pass

  const d = direction === 'BUY' ? 1 : -1
  const zoneNums = nums(entryZoneRaw, price)
  let lo: number | null = null
  let hi: number | null = null
  if (zoneNums.length >= 1) {
    lo = Math.min(...zoneNums.slice(0, 2))
    hi = Math.max(...zoneNums.slice(0, 2))
    if (hi - lo > 4 * atr) { lo = null; hi = null } // zone too wide to trust
  }
  const invNums = nums(invalidationRaw, price)
  let inv: number | null = invNums.length ? invNums[0] : null
  // invalidation must sit on the loss side of the zone (or of price when no zone)
  const anchor = lo !== null && hi !== null ? (d === 1 ? lo : hi) : price
  if (inv !== null && (inv - anchor) * d >= 0) inv = null

  const zoneText = lo !== null && hi !== null ? (lo === hi ? fmt(lo) : `${fmt(lo)} - ${fmt(hi)}`) : null

  // dead: live price already beyond invalidation
  if (inv !== null && (price - inv) * d <= 0) {
    return {
      direction: 'NO TRADE',
      setup: null,
      entryZoneText: 'none',
      invalidationText: fmt(inv),
      triggerText: `No trade: live price ${fmt(price)} is already beyond the ${direction.toLowerCase()} invalidation ${fmt(inv)}, so that idea is dead. Wait for price to reclaim ${fmt(inv)} and reject it, or for a fresh setup.`,
    }
  }

  // moved away: price ran past the zone on the profit side, or is too far to approach
  if (lo !== null && hi !== null) {
    const pastZone = d === 1 ? price - hi : lo - price
    const approachGap = d === 1 ? lo - price : price - hi
    if (pastZone > atr || approachGap > 2 * atr) {
      return {
        direction: 'NO TRADE',
        setup: null,
        entryZoneText: zoneText ?? 'none',
        invalidationText: inv !== null ? fmt(inv) : pass.invalidationText,
        triggerText: `No trade at ${fmt(price)}: price has moved away from the ${direction.toLowerCase()} zone ${zoneText}. Wait for a retest of ${zoneText} with rejection before entering.`,
      }
    }
  }

  // entry: live price inside the zone, zone edge when approaching, live price with no zone
  let entry = price
  let conditional = false
  if (lo !== null && hi !== null) {
    if (price < lo) { entry = lo; conditional = true }
    else if (price > hi) { entry = hi; conditional = true }
  }

  // stop just beyond invalidation, risk clamped to 0.5-2.5 ATR; else 1.5 ATR
  let risk = 1.5 * atr
  if (inv !== null) {
    const invRisk = Math.abs(entry - (inv - d * 0.1 * atr)) // stop = inv + 0.1 ATR beyond
    if (invRisk <= 2.5 * atr) risk = Math.max(invRisk, 0.5 * atr)
  }
  const stop = entry - d * risk
  const setup: ChartSetup = {
    side: direction.toLowerCase(),
    entry: Number(entry.toFixed(decimals)),
    stop_loss: Number(stop.toFixed(decimals)),
    take_profit_1: Number((entry + d * 1.5 * risk).toFixed(decimals)),
    take_profit_2: Number((entry + d * 3 * risk).toFixed(decimals)),
    basis: conditional
      ? `Conditional limit at the zone edge; wait for price to reach ${fmt(entry)}. Levels reconciled with our live price and ATR. Untested signal.`
      : 'Entry inside the chart zone at our live price; stop beyond invalidation, targets from ATR risk. Untested signal.',
  }
  return {
    direction,
    setup,
    entryZoneText: zoneText ?? fmt(entry),
    invalidationText: `${fmt(stop)} (close beyond the stop kills the idea)`,
    triggerText: null,
  }
}
