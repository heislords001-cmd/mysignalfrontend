import { freeAccess } from '../_free.js'
// Chart reading means providing a signal. A member uploads a chart screenshot; a vision model
// reads it and the answer is a signal block: pair, direction, entry zone, stop, targets,
// invalidation, risk note. Entry/stop/target numbers come only from our own market data
// (market_state, ATR based), never invented from the picture. It creates no executions or trades.
// The image is used for the one request and is NOT stored. Only the text read is saved.
import { dbHeaders, env, userFromJwt } from '../_auth.js'
import { askVision, aiEndpoint } from '../_ai.js'
import { reconcileChartLevels, guardChartDirection } from '../_chartLevels.js'

interface Req { method?: string; headers: Record<string, string | undefined>; body?: { image?: string } }
interface Res { status(c: number): Res; json(b: unknown): void }
export const config = { maxDuration: 60 }

const PAIRS = ['EURUSD', 'USDJPY', 'USDCAD', 'USDCHF', 'AUDUSD', 'XAUUSD']
const TIMEFRAMES = ['M5', 'M15', 'H1', 'H4', 'D1']
const MAX_BYTES = 2 * 1024 * 1024
const DAILY_LIMIT = 10

// Checks the real file type from its first bytes, not just the text the browser sends
function imageKind(bytes: Buffer): 'png' | 'jpeg' | 'webp' | null {
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (bytes.length > 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp'
  return null
}

const PROMPT = () => `Read this trading chart screenshot and give a signal. Report only what is visible on it; do not invent prices you cannot see on the axis.
Read the pair and timeframe from the chart labels. Use "unknown" if they are not shown.

IGNORE all platform chrome and trade annotations: open position lines, TP/SL lines, order labels like "BUY 0.2" or "-1.20 USD", profit/loss figures, buttons, menus, and the current-price tag. Those lines are NOT support, resistance, or structure. Read the candles and the price axis only.

Weight the MOST RECENT candles highest. The last few candles decide momentum now: a large engulfing candle, a long rejection wick, or a vertical bounce/drop off a swing point is a momentum shift even if the older structure pointed the other way. If recent price broke the last lower high (for a downtrend) or the last higher low (for an uptrend), that is a structure shift; the old trend idea is broken until price proves otherwise. NEVER sell into a strong upward bounce or buy into a strong downward drop just because the older swing points lean that way.

A BUY or SELL needs trend, location, and confirmation aligned: direction with the visible trend (or a confirmed structure shift), entry at a sensible level (support for BUY, resistance for SELL, not mid-range chasing), and a confirmation candle (rejection wick, engulfing, or break-and-retest). A countertrend idea still names the level: give the direction and the resistance/support zone where a conditional limit would sit, with the rejection trigger; the server converts it to a waiting limit. NEVER sell into a vertical bounce at market or buy into a vertical drop at market.

Direction is BUY or SELL for the best setup bias, ALWAYS with an entry_zone, even when price is extended away from the zone or has not reached it yet: name the pullback/retest zone where entry makes sense, never a chase entry at current price. Reserve NO TRADE only for: invalidation already broken, chart unreadable, no clear level/zone visible, or direction truly mixed with no zone. NO TRADE is the exception, not the default; a conditional setup at a clear level beats bare NO TRADE. If NO TRADE, state the trigger that would make it a trade.

Return ONLY this JSON object, no other text:
{"symbol":"pair shown, like EURUSD, or unknown","timeframe":"like H1, or unknown","visible_trend":"up" or "down" or "sideways" or "unclear","candles":"what the last visible candles do, in plain words, most recent first in importance","recent_momentum":"strong_up" if the last candles push up hard (engulfing/bounce), "strong_down" if they push down hard, else "mixed","structure_shift":"yes if recent price broke the last lower high or higher low against the older trend, else no","confirmation":"the confirmation candle visible for your direction, in plain words, or 'none'","swing_points":"the visible highs and lows and where they are, in plain words","visible_levels":"horizontal price areas visible on the chart from candle structure only, in plain words","nearest_resistance":"nearest resistance above price as numbers only, like 0.65182 - 0.65197, or 'none'","nearest_support":"nearest support below price as numbers only, or 'none'","direction":"BUY" or "SELL" or "NO TRADE","entry_zone":"visible price area where entry makes sense as numbers only, like 0.65152 - 0.65157, or 'none'","invalidation":"visible price level that kills the idea as a number only, like 0.65162","trigger":"what must happen before entry (retest/rejection), or if NO TRADE what would make it a trade, else 'none'","risk_note":"one plain risk line for this setup","reasoning":"brief reasoning from the visible structure, naming the recent momentum"}` + ""

function sideOf(read: Record<string, unknown>): 'BUY' | 'SELL' | 'BUY LIMIT' | 'SELL LIMIT' | 'NO TRADE' {
  const d = String(read.direction ?? read.possible_setup ?? '').toUpperCase()
  return d === 'BUY' || d === 'SELL' || d === 'BUY LIMIT' || d === 'SELL LIMIT' ? d : 'NO TRADE'
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' })
  try {
    const user = await userFromJwt((req.headers.authorization ?? '').replace('Bearer ', ''))
    if (!user) return res.status(401).json({ error: 'Please sign in again.' })
    const { sb } = env(), h = dbHeaders()
    if (!aiEndpoint('vision') && !process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY) return res.status(500).json({ error: 'No AI model is set up for chart reading. In Vercel add GROQ_API_KEY, GEMINI_API_KEY or NVIDIA_API_KEY, then redeploy.' })

    // who may use it: admin, or a member with an active plan
    const prof = (await (await fetch(`${sb}/rest/v1/profiles?id=eq.${user.id}&select=role`, { headers: h })).json()) as { role: string }[]
    const sub = (await (await fetch(`${sb}/rest/v1/subscriptions?user_id=eq.${user.id}&select=plan,expires_at`, { headers: h })).json()) as { plan: string; expires_at: string }[]
    const allowed = (await freeAccess()) || prof[0]?.role === 'admin' || (sub[0] && new Date(sub[0].expires_at).getTime() > Date.now())
    if (!allowed) return res.status(403).json({ error: 'Chart reading needs an active plan.' })

    // the member must have switched the tool on
    const us = (await (await fetch(`${sb}/rest/v1/user_settings?user_id=eq.${user.id}&select=data`, { headers: h })).json()) as { data: Record<string, unknown> }[]
    if (us[0]?.data?.chart_read_on !== true) return res.status(403).json({ error: 'Switch on Chart reading in the Bot tab first.' })

    // image checks
    const raw = String(req.body?.image ?? '')
    const m = raw.match(/^data:image\/(png|jpeg|webp);base64,(.+)$/)
    if (!m) return res.status(400).json({ error: 'Upload a PNG, JPEG or WEBP screenshot.' })
    const bytes = Buffer.from(m[2], 'base64')
    if (bytes.length > MAX_BYTES) return res.status(413).json({ error: 'Screenshot is over 2 MB. Crop it or take a smaller one.' })
    const kind = imageKind(bytes)
    if (!kind) return res.status(400).json({ error: 'That file is not a real PNG, JPEG or WEBP image.' })

    // daily limit, counted from saved reads
    const midnight = new Date(); midnight.setUTCHours(0, 0, 0, 0)
    const today = (await (await fetch(`${sb}/rest/v1/chart_reads?user_id=eq.${user.id}&created_at=gte.${midnight.toISOString()}&select=id`, { headers: h })).json()) as unknown[]
    if (Array.isArray(today) && today.length >= DAILY_LIMIT) return res.status(429).json({ error: `Daily limit of ${DAILY_LIMIT} chart reads reached. It resets at midnight UTC.` })

    const started = Date.now()
    const ai = await askVision(PROMPT(), `data:image/${kind};base64,${m[2]}`)
    const elapsed_ms = Date.now() - started
    if (!ai.ok) return res.status(502).json({ error: `The chart reader could not answer (status ${ai.status ?? 'none'}, model ${ai.model || 'not set'}). ${ai.detail}`.trim() })
    const text = ai.text
    const start = text.indexOf('{'), end = text.lastIndexOf('}') + 1
    let read: Record<string, unknown>
    try { read = JSON.parse(text.slice(start, end)) } catch { return res.status(502).json({ error: 'The chart reader answered in an unexpected format. Nothing was saved. Try again.' }) }
    const symbol = PAIRS.includes(String(read.symbol ?? '').toUpperCase()) ? String(read.symbol).toUpperCase() : 'unknown'
    const timeframe = TIMEFRAMES.includes(String(read.timeframe ?? '').toUpperCase()) ? String(read.timeframe).toUpperCase() : null

    // our own numbers for the pair the model read off the chart, for reference only
    let ref = 'Pair not recognised on the chart, so no live data is shown.'
    let setup: Record<string, unknown> | null = null
    if (symbol !== 'unknown') {
      const mk = (await (await fetch(`${sb}/rest/v1/market_state?symbol=eq.${symbol}&select=trend,price,ema50,atr,updated_at`, { headers: h })).json()) as Record<string, unknown>[]
      const row = mk[0]
      ref = row ? `${symbol} last price ${row.price}, EMA50 ${row.ema50}, ATR ${row.atr} (as of ${row.updated_at}).` : `No live market data for ${symbol} is available right now.`
      const p = Number(row?.price), a = Number(row?.atr)
      if (row && p > 0 && a > 0) {
        const decimals = symbol === 'XAUUSD' ? 2 : symbol === 'USDJPY' ? 3 : 5
        // direction guard first: a verdict fighting recent momentum, countertrend
        // without confirmation, or far on the wrong side of EMA50 becomes NO TRADE
        const guard = guardChartDirection(sideOf(read), read, p, Number(row.ema50), a, String(row.trend ?? ''), decimals)
        if (guard.direction !== sideOf(read)) {
          read.direction = guard.direction
          read.trigger = guard.triggerText
          if (guard.entryZoneText) read.entry_zone = guard.entryZoneText
          else if (guard.direction === 'NO TRADE') read.entry_zone = 'none'
          read.guard_note = guard.guardNote
          read.reasoning = `${String(read.reasoning ?? '')} ${guard.guardNote}`.trim()
        }
        // reconcile verdict zone/invalidation (screenshot axis, may be stale) with live
        // price + ATR into one coherent signal; dead/missed ideas become NO TRADE
        const rec = reconcileChartLevels(sideOf(read), read.entry_zone, read.invalidation, read.trigger, p, a, decimals)
        read.direction = rec.direction
        read.order_type = rec.orderType
        read.waiting = rec.waiting
        read.entry_zone = rec.entryZoneText
        read.invalidation = rec.invalidationText
        read.trigger = rec.triggerText ?? 'none'
        setup = rec.setup as unknown as Record<string, unknown> | null
      }
    }

    const direction = sideOf(read)
    const signal = {
      pair: symbol, timeframe: timeframe ?? '?', direction,
      entry_zone: String(read.entry_zone ?? 'none'),
      entry: setup ? setup.entry : null,
      stop_loss: setup ? setup.stop_loss : null,
      tp1: setup ? setup.take_profit_1 : null,
      tp2: setup ? setup.take_profit_2 : null,
      invalidation: String(read.invalidation ?? ''),
      order_type: String(read.order_type ?? (direction.endsWith('LIMIT') ? 'limit' : direction === 'NO TRADE' ? 'none' : 'market')),
      waiting: direction.endsWith('LIMIT'),
      trigger: direction === 'NO TRADE' || direction.endsWith('LIMIT') ? String(read.trigger ?? '') : null,
      risk_note: String(read.risk_note ?? 'Risk 1 percent, never above 2 percent.'),
      reasoning: String(read.reasoning ?? ''),
    }

    // save the text read only, never the image
    await fetch(`${sb}/rest/v1/chart_reads`, { method: 'POST', headers: h, body: JSON.stringify({ user_id: user.id, symbol, timeframe: timeframe ?? '?', read }) })
    return res.status(200).json({ ok: true, symbol, timeframe: timeframe ?? '?', reference: ref, read, setup, signal, model: ai.model, fallback_note: ai.note ?? null, elapsed_ms, disclaimer: 'Signal read from your chart with levels from our live data. Untested: risk 1 percent, never above 2 percent.' })
  } catch (e) {
    return res.status(500).json({ error: `The server hit an error: ${(e as Error).message}` })
  }
}
