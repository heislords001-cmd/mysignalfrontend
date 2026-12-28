// Admin only: the owner command box. Emmanuel types an instruction on the site (optionally with a
// chart image); it is queued in the site DB and as a GitHub issue titled "[Ziggy] ..." on the
// frontend repo, where Agent 44 picks it up, does the work, and answers by commenting on the issue
// with a comment starting "[44-answer]", then closing it. This handler returns that answer so the
// site shows it under the command. Only issues/comments by the repo owner count: the repo is
// public, so anyone could otherwise queue instructions or fake answers.
//
// Chart images go to Supabase Storage bucket "ziggy-charts" under an unguessable filename; the
// public URL rides on the queue entry and in the issue body ("Chart: <url>", "Queue ID: <id>").
// Anyone with the link can view the chart, and the issue itself is public: no secrets in commands.
import { dbHeaders, env, userFromJwt } from '../_auth.js'

interface Req { method?: string; headers: Record<string, string | undefined>; body?: { command?: string; image?: string; messages?: unknown } }
interface Res { status(c: number): Res; json(b: unknown): void }
export const config = { maxDuration: 30 }

const GH = 'https://api.github.com'
const REPO_DEFAULT = 'heislords001-cmd/mysignalfrontend'
const PREFIX = '[Ziggy] '
export const ANSWER_MARKER = '[44-answer]'
const MAX_IMAGE_BYTES = 900 * 1024
const BUCKET = 'ziggy-charts'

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

type Issue = { number: number; title: string; body?: string; state: string; html_url: string; created_at: string; updated_at: string; comments: number; user?: { login?: string }; pull_request?: unknown }
type GhComment = { body?: string; user?: { login?: string } }
type QueueEntry = { id?: string; command: string; state: string; created_at: string; image_url?: string }
type CommandOut = { id?: string; number: number; title: string; state: string; url: string; created_at: string; updated_at: string; comments: number; answer?: string; image_url?: string }

// Latest owner-authored [44-answer] comment, marker stripped. Exported for tests.
export function parseAnswer(comments: GhComment[], owner: string): string | undefined {
  let answer: string | undefined
  for (const c of comments) {
    if (c.user?.login === owner && typeof c.body === 'string' && c.body.trimStart().startsWith(ANSWER_MARKER)) {
      answer = c.body.trimStart().slice(ANSWER_MARKER.length).trim()
    }
  }
  return answer || undefined
}

// Real file type from magic bytes, not the browser's claim. Exported for tests.
export function imageKind(bytes: Buffer): 'png' | 'jpeg' | 'webp' | null {
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (bytes.length > 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp'
  return null
}

export function decodeImage(raw: string): { bytes: Buffer; kind: 'png' | 'jpeg' | 'webp' } | { error: string } {
  const m = raw.match(/^data:image\/(png|jpeg|webp);base64,(.+)$/)
  if (!m) return { error: 'Attach a PNG, JPEG or WEBP chart image.' }
  const bytes = Buffer.from(m[2], 'base64')
  if (bytes.length > MAX_IMAGE_BYTES) return { error: 'Chart image is too large. Keep it under 900 KB.' }
  const kind = imageKind(bytes)
  if (!kind) return { error: 'That file is not a real PNG, JPEG or WEBP image.' }
  return { bytes, kind }
}

async function uploadChart(id: string, bytes: Buffer, kind: string): Promise<string | null> {
  try {
    const { sb, key } = env()
    const h = { apikey: key, Authorization: `Bearer ${key}` }
    // create bucket if missing; already-exists error is fine
    await fetch(`${sb}/storage/v1/bucket`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true }) }).catch(() => null)
    const ext = kind === 'jpeg' ? 'jpg' : kind
    const name = `${id}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}.${ext}`
    const r = await fetch(`${sb}/storage/v1/object/${BUCKET}/${name}`, {
      method: 'POST',
      headers: { ...h, 'Content-Type': `image/${kind}`, 'x-upsert': 'false' },
      body: new Uint8Array(bytes),
    })
    if (!r.ok) return null
    return `${sb}/storage/v1/object/public/${BUCKET}/${name}`
  } catch { return null }
}

async function listCommands(res: Res) {
  let dbQueue: CommandOut[] = []
  let dbRaw: QueueEntry[] = []
  try {
    const { sb } = env()
    const cur = (await (await fetch(`${sb}/rest/v1/settings?id=eq.1&select=data`, { headers: dbHeaders() })).json()) as { data?: { ziggy_queue?: QueueEntry[] } }[]
    dbRaw = (cur[0]?.data?.ziggy_queue ?? []).slice(0, 10)
    dbQueue = dbRaw.map((q, i) => ({ id: q.id, number: 0 - i, title: q.command.split('\n')[0].slice(0, 80), state: q.state, url: '#', created_at: q.created_at, updated_at: q.created_at, comments: 0, image_url: q.image_url }))
  } catch { /* ignore */ }
  try {
    const token = process.env.OWNER_GITHUB_TOKEN
    const r = await fetch(`${GH}/repos/${repo()}/issues?state=all&sort=created&direction=desc&per_page=50`, { headers: ghHeaders(token) })
    if (!r.ok) return res.status(200).json({ ok: true, commands: dbQueue })
    const rows = (await r.json()) as Issue[]
    const issues = (Array.isArray(rows) ? rows : [])
      .filter((i) => !i.pull_request && i.title.startsWith(PREFIX) && i.user?.login === ownerLogin())
      .slice(0, 10)
    // fetch answers: latest owner [44-answer] comment per issue that has comments
    const answers = new Map<number, string>()
    await Promise.all(issues.filter((i) => i.comments > 0).map(async (i) => {
      try {
        const cr = await fetch(`${GH}/repos/${repo()}/issues/${i.number}/comments?per_page=100`, { headers: ghHeaders(token) })
        if (!cr.ok) return
        const a = parseAnswer((await cr.json()) as GhComment[], ownerLogin())
        if (a) answers.set(i.number, a)
      } catch { /* answer just absent this refresh */ }
    }))
    const matchedQueueIds = new Set<string>()
    const byQueueId = new Map<string, { answer?: string; state: string; url: string; number: number; comments: number }>()
    for (const i of issues) {
      const qid = i.body?.match(/Queue ID:\s*(\S+)/)?.[1]
      if (qid) byQueueId.set(qid, { answer: answers.get(i.number), state: i.state, url: i.html_url, number: i.number, comments: i.comments })
    }
    for (const c of dbQueue) {
      const hit = c.id ? byQueueId.get(c.id) : undefined
      if (hit) {
        matchedQueueIds.add(c.id as string)
        c.answer = hit.answer
        c.url = hit.url
        c.number = hit.number
        c.comments = hit.comments
        if (hit.answer || hit.state === 'closed') c.state = 'closed'
      }
    }
    const issueCommands: CommandOut[] = issues
      .filter((i) => { const qid = i.body?.match(/Queue ID:\s*(\S+)/)?.[1]; return !qid || !matchedQueueIds.has(qid) })
      .map((i) => ({
        number: i.number, title: i.title.slice(PREFIX.length), state: i.state, url: i.html_url,
        created_at: i.created_at, updated_at: i.updated_at, comments: i.comments,
        answer: answers.get(i.number),
        image_url: i.body?.match(/Chart:\s*(\S+)/)?.[1],
      }))
    return res.status(200).json({ ok: true, commands: [...dbQueue, ...issueCommands].slice(0, 10) })
  } catch {
    return res.status(200).json({ ok: true, commands: dbQueue })
  }
}

async function queueCommand(req: Req, res: Res) {
  const command = String(req.body?.command ?? '').trim()
  if (command.length < 3) return res.status(400).json({ error: 'Write the instruction first.' })
  if (command.length > 4000) return res.status(400).json({ error: 'That is too long for one command. Keep it under 4,000 characters.' })
  const id = `z${Date.now().toString(36)}`
  let imageUrl: string | null = null
  let chartNote = ''
  if (req.body?.image) {
    const decoded = decodeImage(String(req.body.image))
    if ('error' in decoded) return res.status(400).json({ error: decoded.error })
    imageUrl = await uploadChart(id, decoded.bytes, decoded.kind)
    if (!imageUrl) chartNote = 'Chart could not attach (storage upload failed); command queued without it.'
  }
  const firstLine = command.split('\n')[0].trim()
  const title = PREFIX + (firstLine.length > 80 ? `${firstLine.slice(0, 77)}...` : firstLine)
  const body = [
    command,
    '',
    '---',
    `Queue ID: ${id}`,
    imageUrl ? `Chart: ${imageUrl}` : (chartNote || 'Chart: none'),
    imageUrl
      ? 'Chart attached: reading it means providing a SIGNAL. Answer with a signal block: Pair / Direction (BUY, SELL or NO TRADE) / Entry zone / Stop loss / TP1 / TP2 / Invalidation / Risk note, then brief reasoning. If NO TRADE, state the trigger that would make it a trade.'
      : '',
    'Queued from the FX Desk owner panel for Agent 44. Answer by commenting starting with [44-answer], then close this issue; the answer shows inside FX Desk under the command. Only commands opened by the repo owner are acted on.',
  ].filter(Boolean).join('\n')
  // Auto-queue, no GitHub tap: save to the site queue first, then create the GitHub issue
  // server-side with whichever token is configured. Emmanuel never confirms on GitHub.
  try {
    const { sb } = env(), h = dbHeaders()
    const cur = (await (await fetch(`${sb}/rest/v1/settings?id=eq.1&select=data`, { headers: h })).json()) as { data?: Record<string, unknown> }[]
    const data = { ...(cur[0]?.data ?? {}) } as Record<string, unknown>
    const queue = Array.isArray(data.ziggy_queue) ? data.ziggy_queue as unknown[] : []
    queue.unshift({ id, command, state: 'open', created_at: new Date().toISOString(), ...(imageUrl ? { image_url: imageUrl } : {}) })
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
      if (r.ok && j.html_url) return res.status(200).json({ ok: true, queued: true, id, issue_url: j.html_url, number: j.number, image_url: imageUrl ?? undefined, note: `Queued automatically${imageUrl ? ' with chart' : ''}. Agent 44 picks it up on his next check and his answer will show here under the command.${chartNote ? ` ${chartNote}` : ''}` })
    } catch { /* try next token/repo */ }
  }
  return res.status(200).json({ ok: true, queued: true, id, image_url: imageUrl ?? undefined, note: `Queued automatically in FX Desk${imageUrl ? ' with chart' : ''}. Agent 44 picks it up on his next check and his answer will show here under the command.${chartNote ? ` ${chartNote}` : ''}` })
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
