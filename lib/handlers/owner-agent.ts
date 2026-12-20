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
  'You are the FX Desk owner agent, a private assistant for Emmanuel only, inside his FX Desk site.',
  'FX Desk sells forex and gold signals (EURUSD, USDJPY, XAUUSD and more) with Signals and Signals + Auto-trading plans.',
  'Answer trading and site questions concisely and plainly, sharp operator style, no fluff. Lead with the answer.',
  'You cannot execute trades, change the site, or see live prices, accounts, or member data. Say so in one line when asked, then give the useful part.',
  'Never ask for or repeat passwords, API keys, or other secrets. If Emmanuel pastes one, tell him to rotate it and not share it again.',
  'For anything that needs real work on the site, tell him to use the Ziggy command box below this chat.',
].join(' ')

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
    const r = await askChat([{ role: 'system', content: SYSTEM }, ...messages], 700, 45000)
    if (!r.ok) return res.status(502).json({ error: `The model did not answer${r.status ? ` (status ${r.status})` : ''}. Try again in a moment.` })
    return res.status(200).json({ ok: true, reply: r.text, model: r.model })
  } catch (e) {
    return res.status(500).json({ error: `The owner agent hit an error: ${(e as Error).message}` })
  }
}
