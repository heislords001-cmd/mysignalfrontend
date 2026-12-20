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
  try {
    const r = await fetch(`${GH}/repos/${repo()}/issues?state=all&sort=created&direction=desc&per_page=50`, { headers: ghHeaders(process.env.OWNER_GITHUB_TOKEN) })
    if (!r.ok) return res.status(200).json({ ok: true, commands: [], note: `GitHub did not list the queue (status ${r.status}).` })
    const rows = (await r.json()) as Issue[]
    const commands = (Array.isArray(rows) ? rows : [])
      .filter((i) => !i.pull_request && i.title.startsWith(PREFIX) && i.user?.login === ownerLogin())
      .slice(0, 10)
      .map((i) => ({ number: i.number, title: i.title.slice(PREFIX.length), state: i.state, url: i.html_url, created_at: i.created_at, updated_at: i.updated_at, comments: i.comments }))
    return res.status(200).json({ ok: true, commands })
  } catch (e) {
    return res.status(200).json({ ok: true, commands: [], note: `Could not reach GitHub: ${(e as Error).message}` })
  }
}

async function queueCommand(req: Req, res: Res) {
  const command = String(req.body?.command ?? '').trim()
  if (command.length < 3) return res.status(400).json({ error: 'Write the instruction first.' })
  if (command.length > 4000) return res.status(400).json({ error: 'That is too long for one command. Keep it under 4,000 characters.' })
  const firstLine = command.split('\n')[0].trim()
  const title = PREFIX + (firstLine.length > 80 ? `${firstLine.slice(0, 77)}...` : firstLine)
  const body = `${command}\n\n---\nQueued from the FX Desk owner panel for Ziggy. Only commands opened by the repo owner are acted on.`
  const fallback = `https://github.com/${repo()}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
  const token = (process.env.OWNER_GITHUB_TOKEN ?? '').trim()
  if (!token) {
    return res.status(200).json({ ok: true, queued: false, fallback_url: fallback, note: 'One more tap: confirm it on GitHub and it is queued for Ziggy.' })
  }
  try {
    const r = await fetch(`${GH}/repos/${repo()}/issues`, {
      method: 'POST', headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, body }),
    })
    const j = (await r.json().catch(() => ({}))) as { html_url?: string; number?: number; message?: string }
    if (!r.ok || !j.html_url) {
      return res.status(200).json({ ok: true, queued: false, fallback_url: fallback, note: `GitHub refused the direct queue (${r.status}). Confirm it on GitHub instead.` })
    }
    return res.status(200).json({ ok: true, queued: true, issue_url: j.html_url, number: j.number, note: 'Queued. Ziggy picks it up on his next check and reports back.' })
  } catch (e) {
    return res.status(200).json({ ok: true, queued: false, fallback_url: fallback, note: `Could not reach GitHub (${(e as Error).message}). Confirm it on GitHub instead.` })
  }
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
