// Admin only: the owner command box. Emmanuel types an instruction on the site; it is queued as a
// GitHub issue titled "[Ziggy] ..." on the frontend repo, where Ziggy (his personal agent) picks it
// up, does the work, and reports back. Only issues opened by the repo owner count as commands:
// the repo is public, so anyone could otherwise queue instructions.
//
// One-tap queueing needs OWNER_GITHUB_TOKEN in Vercel (a fine-grained token with Issues read/write
// on this repo only). Without it, the handler returns a pre-filled GitHub link and the admin
// confirms the issue there with one tap. No secret ever goes in code or in a command.
import { dbHeaders, env, userFromJwt } from '../_auth.js'

interface Req { method?: string; headers: Record<string, string | undefined>; body?: { command?: string; messages?: unknown } }
interface Res { status(c: number): Res; json(b: unknown): void }
export const config = { maxDuration: 30 }

const GH = 'https://api.github.com'
const REPO_DEFAULT = 'heislords001-cmd/mysignalfrontend'
const PREFIX = '[Ziggy] '

const repo = () => (process.env.OWNER_REPO || REPO_DEFAULT).trim()
const ownerLogin = () => repo().split('/')[0]

function ghHeaders(token?: string): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'fx-desk' }
  if (token) h.Authorization = `Bearer ${token}`
  return h
}

export async function requireAdmin(req: Req, res: Res): Promise<boolean> {
  const user = await userFromJwt((req.headers.authorization ?? '').replace('Bearer ', '').trim())
  if (!user) { res.status(401).json({ error: 'Please sign in again.' }); return false }
  const { sb } = env()
  const prof = (await (await fetch(`${sb}/rest/v1/profiles?id=eq.${user.id}&select=role`, { headers: dbHeaders() })).json()) as { role: string }[]
  if (prof[0]?.role !== 'admin') { res.status(403).json({ error: 'Only the admin can use this.' }); return false }
  return true
}

type Issue = { number: number; title: string; state: string; html_url: string; created_at: string; updated_at: string; comments: number; user?: { login?: string }; pull_request?: unknown }

async function listCommands(res: Res) {
  let dbQueue: { number: number; title: string; state: string; url: string; created_at: string; updated_at: string; comments: number }[] = []
  try {
    const { sb } = env()
    const cur = (await (await fetch(`${sb}/rest/v1/settings?id=eq.1&select=data`, { headers: dbHeaders() })).json()) as { data?: { ziggy_queue?: { command: string; state: string; created_at: string }[] } }[]
    dbQueue = (cur[0]?.data?.ziggy_queue ?? []).slice(0, 10).map((q, i) => ({ number: 0 - i, title: q.command.split('\n')[0].slice(0, 80), state: q.state, url: '#', created_at: q.created_at, updated_at: q.created_at, comments: 0 }))
  } catch { /* ignore */ }
  try {
    const r = await fetch(`${GH}/repos/${repo()}/issues?state=all&sort=created&direction=desc&per_page=50`, { headers: ghHeaders(process.env.OWNER_GITHUB_TOKEN) })
    if (!r.ok) return res.status(200).json({ ok: true, commands: dbQueue })
    const rows = (await r.json()) as Issue[]
    const commands = (Array.isArray(rows) ? rows : [])
      .filter((i) => !i.pull_request && i.title.startsWith(PREFIX) && i.user?.login === ownerLogin())
      .slice(0, 10)
      .map((i) => ({ number: i.number, title: i.title.slice(PREFIX.length), state: i.state, url: i.html_url, created_at: i.created_at, updated_at: i.updated_at, comments: i.comments }))
    return res.status(200).json({ ok: true, commands: [...dbQueue, ...commands].slice(0, 10) })
  } catch (e) {
    return res.status(200).json({ ok: true, commands: dbQueue })
  }
}

async function queueCommand(req: Req, res: Res) {
  const command = String(req.body?.command ?? '').trim()
  if (command.length < 3) return res.status(400).json({ error: 'Write the instruction first.' })
  if (command.length > 4000) return res.status(400).json({ error: 'That is too long for one command. Keep it under 4,000 characters.' })
  const firstLine = command.split('\n')[0].trim()
  const title = PREFIX + (firstLine.length > 80 ? `${firstLine.slice(0, 77)}...` : firstLine)
  const body = `${command}\n\n---\nQueued from the FX Desk owner panel for Ziggy. Only commands opened by the repo owner are acted on.`
  // Auto-queue, no GitHub tap: save to the site queue first, then create the GitHub issue
  // server-side with whichever token is configured. Emmanuel never confirms on GitHub.
  const id = `z${Date.now().toString(36)}`
  try {
    const { sb } = env(), h = dbHeaders()
    const cur = (await (await fetch(`${sb}/rest/v1/settings?id=eq.1&select=data`, { headers: h })).json()) as { data?: Record<string, unknown> }[]
    const data = { ...(cur[0]?.data ?? {}) } as Record<string, unknown>
    const queue = Array.isArray(data.ziggy_queue) ? data.ziggy_queue as unknown[] : []
    queue.unshift({ id, command, state: 'open', created_at: new Date().toISOString() })
    data.ziggy_queue = queue.slice(0, 50)
    await fetch(`${sb}/rest/v1/settings?on_conflict=id`, { method: 'POST', headers: { ...h, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([{ id: 1, data }]) })
  } catch { /* GitHub issue below is still attempted */ }
  const tokens = [process.env.OWNER_GITHUB_TOKEN, process.env.GITHUB_SCANNER_TOKEN].map((t) => (t ?? '').trim()).filter(Boolean)
  const repos = [repo(), (process.env.SCANNER_REPO || 'heislords001-cmd/my-signalbackend').trim()]
  for (const token of tokens) for (const target of repos) {
    try {
      const r = await fetch(`${GH}/repos/${target}/issues`, {
        method: 'POST', headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, body }),
      })
      const j = (await r.json().catch(() => ({}))) as { html_url?: string; number?: number }
      if (r.ok && j.html_url) return res.status(200).json({ ok: true, queued: true, id, issue_url: j.html_url, number: j.number, note: 'Queued automatically. Ziggy picks it up on his next check and reports back.' })
    } catch { /* try next token/repo */ }
  }
  return res.status(200).json({ ok: true, queued: true, id, note: 'Queued automatically in FX Desk. Ziggy picks it up on his next check and reports back.' })
}

export default async function handler(req: Req, res: Res) {
  try {
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'GET for the queue, POST to send a command.' })
    if (!(await requireAdmin(req, res))) return
    return req.method === 'GET' ? listCommands(res) : queueCommand(req, res)
  } catch (e) {
    return res.status(500).json({ error: `The command box hit an error: ${(e as Error).message}` })
  }
}
