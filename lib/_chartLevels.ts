// One coherent signal from two level sources: the vision verdict reads entry zone /
// invalidation off the screenshot axis (which may be stale), while our live price + ATR
// are current. Reconcile them so the trader never sees an entry beyond invalidation:
// - price already beyond invalidation: idea is dead -> NO TRADE, wait for a fresh setup
// - price extended away from the zone: CONDITIONAL LIMIT at the zone, wait for retest
//   (never a market chase, never a bare NO TRADE when a clear zone exists)
// - price inside the zone: market entry at live price; approaching: limit at zone edge
// - stop sits just beyond invalidation (risk clamped 0.2-2.5 ATR), targets 1.5R / 3R
// - displayed entry zone and invalidation are rewritten to the final numbers

export interface ChartSetup {
  side: string
  entry: number
  stop_loss: number
  take_profit_1: number
  take_profit_2: number
  basis: string
}

export type ChartDirection = 'BUY' | 'SELL' | 'BUY LIMIT' | 'SELL LIMIT' | 'NO TRADE'
export interface Reconciled {
  direction: ChartDirection
  orderType: 'market' | 'limit' | 'none'
  waiting: boolean
  setup: ChartSetup | null
  entryZoneText: string
  invalidationText: string
  triggerText: string | null
}

// Direction guard: a verdict that fights the most recent momentum is how a SELL got
// dropped into a vertical bounce (AUDUSD 2026-12-29). Convert to a CONDITIONAL LIMIT
// at the opposing level with a rejection trigger (full levels, waiting state) when:
// - recent-candle momentum (model-reported, structured) runs against the verdict, or
// - verdict is countertrend vs the visible trend with no rejection confirmation, or
// - live price sits far on the wrong side of EMA50 for the verdict (SELL well above
//   the average / BUY well below it) without aligned momentum, or the scanner trend
//   label directly opposes the verdict while price is on the trend's side of EMA50.
export interface GuardResult {
  direction: ChartDirection
  triggerText: string | null
  guardNote: string | null
  entryZoneText: string | null
}

export function guardChartDirection(
  direction: 'BUY' | 'SELL' | 'NO TRADE',
  read: Record<string, unknown>,
  price: number,
  ema50: number,
  atr: number,
  trendLabel: string,
  decimals: number,
): GuardResult {
  const keep: GuardResult = { direction, triggerText: null, guardNote: null, entryZoneText: null }
  if (direction === 'NO TRADE' || !(price > 0)) return keep
  const fmt = (n: number) => n.toFixed(decimals)
  const d = direction === 'BUY' ? 1 : -1
  const momentum = String(read.recent_momentum ?? '').toLowerCase()
  const visibleTrend = String(read.visible_trend ?? '').toLowerCase()
  const confirmation = String(read.confirmation ?? '').trim().toLowerCase()
  const hasConfirmation = confirmation !== '' && confirmation !== 'none'
  const momentumAgainst = d === 1 ? momentum === 'strong_down' : momentum === 'strong_up'
  const momentumAligned = d === 1 ? momentum === 'strong_up' : momentum === 'strong_down'
  const countertrend = (d === 1 && visibleTrend === 'down') || (d === -1 && visibleTrend === 'up')
  const extension = ema50 > 0 && atr > 0 ? ((price - ema50) / atr) * d : 0 // >0: price on verdict side of EMA50
  const trendAgainst = (d === 1 && trendLabel === 'sell') || (d === -1 && trendLabel === 'buy')

  let reason: string | null = null
  if (momentumAgainst) {
    reason = `the most recent candles are moving strongly ${d === 1 ? 'down' : 'up'}, against this ${direction.toLowerCase()}`
  } else if (countertrend && !hasConfirmation) {
    reason = `this ${direction.toLowerCase()} is countertrend against the visible ${visibleTrend} trend with no rejection confirmation candle`
  } else if (extension < -1 && !momentumAligned && !hasConfirmation) {
    reason = `live price ${fmt(price)} sits over 1 ATR on the wrong side of EMA50 ${fmt(ema50)} for a ${direction.toLowerCase()}`
  } else if (trendAgainst && extension < 0 && !momentumAligned && !hasConfirmation) {
    reason = `our live trend reads ${trendLabel} with price ${fmt(price)} on that side of EMA50 ${fmt(ema50)}, against this ${direction.toLowerCase()}`
  }
  if (!reason) return keep

  // conditional trigger: only reconsider at the opposing level with a rejection close
  const levelRaw = d === -1 ? read.nearest_resistance : read.nearest_support
  const levelNums = nums(levelRaw, price)
  const levelText = levelNums.length >= 2
    ? `${fmt(Math.min(levelNums[0], levelNums[1]))} - ${fmt(Math.max(levelNums[0], levelNums[1]))}`
    : levelNums.length === 1 ? fmt(levelNums[0]) : null
  const rejection = d === -1 ? 'a bearish rejection candle closing back below it' : 'a bullish rejection candle closing back above it'
  // level already broken by vertical momentum: conditional idea is dead, true NO TRADE
  const levelBroken = levelNums.length > 0 && (d === -1 ? price > Math.max(...levelNums) : price < Math.min(...levelNums))
  if (!levelText || levelBroken) {
    return {
      direction: 'NO TRADE', entryZoneText: null,
      triggerText: levelBroken
        ? `No trade: ${reason}, and price ${fmt(price)} has already pushed through the ${d === -1 ? 'resistance' : 'support'} ${levelText}. Wait for a fresh level and rejection.`
        : `No trade: ${reason}, and no clear ${d === -1 ? 'resistance' : 'support'} level is visible for a conditional entry. Only reconsider after momentum stalls at a clear level and prints ${rejection}.`,
      guardNote: `Guard kept NO TRADE: ${reason}${levelBroken ? ', level already broken' : ', no clear level'}.`,
    }
  }
  return {
    direction: d === 1 ? 'BUY LIMIT' : 'SELL LIMIT',
    entryZoneText: levelText,
    triggerText: `Waiting: do not enter at ${fmt(price)} because ${reason}. ${direction} limit only if price reaches ${levelText} and prints ${rejection}.`,
    guardNote: `Guard converted ${direction} to ${direction} LIMIT at ${levelText}: ${reason}.`,
  }
}

function nums(text: unknown, price: number): number[] {
  const found = String(text ?? '').match(/\d+(?:\.\d+)?/g) ?? []
  // keep only numbers plausibly on this pair's axis (guards against misreads)
  return found.map(Number).filter((n) => n > 0 && n > price * 0.8 && n < price * 1.25)
}

export function reconcileChartLevels(
  direction: ChartDirection,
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
    orderType: direction === 'NO TRADE' ? 'none' : direction.endsWith('LIMIT') ? 'limit' : 'market',
    waiting: direction.endsWith('LIMIT'),
    setup: null,
    entryZoneText: String(entryZoneRaw ?? 'none'),
    invalidationText: String(invalidationRaw ?? ''),
    triggerText: direction === 'NO TRADE' || direction.endsWith('LIMIT') ? String(triggerRaw ?? '') || null : null,
  }
  if (direction === 'NO TRADE' || !(price > 0) || !(atr > 0)) return pass

  const d = direction.startsWith('BUY') ? 1 : -1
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
      direction: 'NO TRADE', orderType: 'none', waiting: false,
      setup: null,
      entryZoneText: 'none',
      invalidationText: fmt(inv),
      triggerText: `No trade: live price ${fmt(price)} is already beyond the ${direction.toLowerCase()} invalidation ${fmt(inv)}, so that idea is dead. Wait for price to reclaim ${fmt(inv)} and reject it, or for a fresh setup.`,
    }
  }

  // extended: price ran past the zone or is far from it -> conditional limit at the
  // zone edge nearest price, waiting for retest. Never chase, never bare NO TRADE.
  let extended = false
  if (lo !== null && hi !== null) {
    const pastZone = d === 1 ? price - hi : lo - price
    const approachGap = d === 1 ? lo - price : price - hi
    extended = pastZone > atr || approachGap > 2 * atr
  }

  // entry: live price inside the zone, zone edge when approaching, live price with no zone
  let entry = price
  let conditional = direction.endsWith('LIMIT')
  if (lo !== null && hi !== null) {
    if (price < lo) { entry = d === 1 ? lo : lo; conditional = true }
    else if (price > hi) { entry = hi; conditional = true }
    else if (conditional) { entry = d === 1 ? lo : hi } // guard limit: wait at far edge of level
  }

  // stop just beyond invalidation, risk clamped to 0.5-2.5 ATR; else 1.5 ATR
  let risk = 1.5 * atr
  if (inv !== null) {
    const invRisk = Math.abs(entry - (inv - d * 0.05 * atr)) // stop just beyond invalidation
    if (invRisk <= 2.5 * atr) risk = Math.max(invRisk, 0.2 * atr)
  }
  const stop = entry - d * risk
  const setup: ChartSetup = {
    side: d === 1 ? 'buy' : 'sell',
    entry: Number(entry.toFixed(decimals)),
    stop_loss: Number(stop.toFixed(decimals)),
    take_profit_1: Number((entry + d * 1.5 * risk).toFixed(decimals)),
    take_profit_2: Number((entry + d * 3 * risk).toFixed(decimals)),
    basis: conditional
      ? `${direction.startsWith('BUY') ? 'Buy' : 'Sell'} limit, waiting for retest of ${zoneText ?? fmt(entry)}; do not chase at ${fmt(price)}. Levels reconciled with our live price and ATR. Untested signal.`
      : 'Entry inside the chart zone at our live price; stop beyond invalidation, targets from ATR risk. Untested signal.',
  }
  const finalDirection: ChartDirection = conditional ? (d === 1 ? 'BUY LIMIT' : 'SELL LIMIT') : direction
  return {
    direction: finalDirection,
    orderType: conditional ? 'limit' : 'market',
    waiting: conditional,
    setup,
    entryZoneText: zoneText ?? fmt(entry),
    invalidationText: `${fmt(stop)} (close beyond the stop kills the idea)`,
    triggerText: conditional
      ? (extended
        ? `Waiting for retest: price ${fmt(price)} is extended away from the zone ${zoneText}. ${finalDirection} at ${fmt(entry)} only on retest with rejection; do not chase.`
        : String(triggerRaw ?? '') && String(triggerRaw) !== 'none'
          ? String(triggerRaw)
          : `Waiting: ${finalDirection} at ${fmt(entry)} only when price reaches the zone and rejects it; do not enter at ${fmt(price)}.`)
      : null,
  }
}
