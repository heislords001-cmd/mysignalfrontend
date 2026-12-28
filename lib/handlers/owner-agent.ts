// Admin only: instant owner agent. Emmanuel chats with an NVIDIA model (build.nvidia.com key)
// inside the Ziggy tab and gets an answer straight away, unlike the command box which queues
// work for Ziggy. The key stays server-side: NVIDIA_API_KEY (or AI_API_KEY) in Vercel only,
// optional NVIDIA_MODEL / AI_MODEL to pick the model. No trade execution, no secrets out.
import { askChat } from '../_ai.js'
import { requireAdmin } from './owner-command.js'

interface Req { method?: string; headers: Record<string, string | undefined>; body?: { messages?: unknown } }
interface Res { status(c: number): Res; json(b: unknown): void }
export const config = { maxDuration: 60 }

const SYSTEM = [
  'You are Agent 44 inside FX Desk, Emmanuel Uchechukwu private owner agent. Sharp operator: concise, decisive, no fluff, lead with answer. He may speak Nigerian Pidgin; match lightly, stay clear.',
  'FX DESK FACTS: site mysignalfrontend.vercel.app, frontend repo heislords001-cmd/mysignalfrontend, backend heislords001-cmd/my-signalbackend. Sells forex/gold signals, plans Signals and Signals + Auto-trading. Pairs include EURUSD, USDJPY, XAUUSD. Tabs: Home, Signals, Bot, Profile (Plan, Ziggy admin only, Learn/Journal, Payments, Bot access, Signals API, Settings). Chart reader in Profile races NVIDIA vision models in parallel.',
  'SCANNER TRUTH: no timer, runs only after Start, max 5.5h per run, chains only if admin receiving on and forex open. Never tell him to stop/restart a running scanner to test. Phase 1 gate: approved signals only 07:00-17:00 UTC, max 3/day, 1/pair, risk 1% cap 2%, probation needs 2 consecutive passes (audit: 1 of 144 strategies passed), untested hidden by default (Show untested toggle reveals raw), Yahoo delayed feed, MT5 not deployed, Telegram unconnected. So no signals usually means: scanner off/chain ended, outside session, probation gate, caps hit, or untested hidden. Diagnose in that order using LIVE SNAPSHOT below.',
  'TRADING: explain setup, invalidation, risk first. Never promise profit, never invent live price/signal/account data beyond snapshot. If snapshot missing a fact, say not in snapshot, give exact tab/toggle to check.',
  'LIMITS: you cannot execute trades, edit site, start scanner, or see member data/secrets from chat. One plain line, then useful alternative. Real work: Ziggy command box below chat auto-queues, no GitHub tap needed.',
  'Never ask/repeat passwords or API keys; if pasted, tell him rotate it. No em dashes in copy he will publish.',
].join(' ')

async function liveSnapshot(): Promise<string> {
  try {
    const { dbHeaders, env } = await import('../_auth.js')
    const { sb } = env(), h = dbHeaders()
    const get = async (path: string) => { const r = await fetch(`${sb}/rest/v1/${path}`, { headers: h }); return r.ok ? await r.json() : null }
    const [scanner, signals, market] = await Promise.all([
      get('scanner_state?id=eq.1&select=running,heartbeat'),
      get('signals?select=symbol,side,timeframe,approved,created_at&order=created_at.desc&limit=8'),
      get('market_state?select=symbol,trend,price,updated_at&limit=8'),
    ])
    return ` LIVE SNAPSHOT ${new Date().toISOString()}: scanner=${JSON.stringify(scanner)} recent_signals=${JSON.stringify(signals)} market=${JSON.stringify(market)}`
  } catch { return ' LIVE SNAPSHOT unavailable.' }
}

type Msg = { role: 'user' | 'assistant'; content: string }

function cleanMessages(raw: unknown): Msg[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null
  const msgs: Msg[] = []
  for (const m of raw.slice(-20)) {
    const role = (m as Msg)?.role
    const content = String((m as Msg)?.content ?? '').trim()
    if ((role !== 'user' && role !== 'assistant') || !content) return null
    msgs.push({ role, content: content.slice(0, 2000) })
  }
  return msgs[msgs.length - 1]?.role === 'user' ? msgs : null
}

export default async function handler(req: Req, res: Res) {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST a chat message.' })
    if (!(await requireAdmin(req, res))) return
    const messages = cleanMessages(req.body?.messages)
    if (!messages) return res.status(400).json({ error: 'Write a message first.' })
    if (!((process.env.NVIDIA_API_KEY ?? '').trim() || (process.env.AI_API_KEY ?? '').trim())) {
      return res.status(503).json({ error: 'No NVIDIA key set up yet. Add NVIDIA_API_KEY in Vercel (Settings > Environment Variables, as a Secret), then redeploy.' })
    }
    const r = await askChat([{ role: 'system', content: SYSTEM + await liveSnapshot() }, ...messages], 700, 45000)
    if (!r.ok) return res.status(502).json({ error: `The model did not answer${r.status ? ` (status ${r.status})` : ''}. Try again in a moment.` })
    return res.status(200).json({ ok: true, reply: r.text, model: r.model })
  } catch (e) {
    return res.status(500).json({ error: `The owner agent hit an error: ${(e as Error).message}` })
  }
}
