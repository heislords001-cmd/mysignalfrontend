import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { ago } from './ui'
import OwnerAgent from './OwnerAgent'

// Admin only (rendered only for the admin, and the server checks again): send Agent 44 an
// instruction, optionally with a chart image. It queues in the site DB and as a GitHub issue;
// Agent 44 picks it up, does the work, and his answer shows here under the command.
type Command = { id?: string; number: number; title: string; state: string; url: string; created_at: string; comments: number; answer?: string; image_url?: string }
type Reply = { ok?: boolean; queued?: boolean; issue_url?: string; fallback_url?: string; note?: string; error?: string }

const EXAMPLES = ['Read this chart and give me a signal', 'Check why no gold signal today', 'Fix anything broken on the Bot tab']

async function call(method: 'GET' | 'POST', body?: unknown) {
  const { data } = await supabase.auth.getSession()
  const res = await fetch('/api/system?op=owner-command', {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { res, out: (await res.json().catch(() => ({}))) as Reply & { commands?: Command[] } }
}

// Downscale to max 1280px JPEG so phone screenshots upload fast and stay under the server cap.
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = reject
      i.src = url
    })
    let scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
    for (let attempt = 0; attempt < 4; attempt++) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
      const out = canvas.toDataURL('image/jpeg', attempt === 0 ? 0.85 : 0.7)
      if (out.length < 950_000) return out
      scale *= 0.75
    }
    throw new Error('That chart image is too large even after shrinking. Crop it and try again.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export default function OwnerCommand() {
  const [command, setCommand] = useState('')
  const [chart, setChart] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reply, setReply] = useState<Reply | null>(null)
  const [queue, setQueue] = useState<Command[] | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const { out } = await call('GET')
    setQueue(out.commands ?? [])
  }, [])
  useEffect(() => { load() }, [load])

  const pickChart = async (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { setReply({ error: 'Attach an image file (PNG, JPEG or WEBP).' }); return }
    try {
      setChart(await shrink(file))
      setReply(null)
      if (!command.trim()) setCommand('Read this chart and give me a signal')
    } catch (e) {
      setReply({ error: (e as Error).message })
    }
  }

  const send = async () => {
    if (command.trim().length < 3 || busy) return
    setBusy(true); setReply(null)
    const { res, out } = await call('POST', { command: command.trim(), ...(chart ? { image: chart } : {}) })
    setBusy(false)
    setReply(res.ok ? out : { error: out.error ?? `Could not queue that (status ${res.status}).` })
    if (res.ok && out.queued) { setCommand(''); setChart(null); load() }
  }

  return (
    <div className="fx-stack fx-owner">
      <OwnerAgent />
      <div className="card">
        <h3>Agent 44 owner commands</h3>
        <p className="mu">Tell Agent 44 what to do on FX Desk, or attach a chart and he returns a signal. It queues for him; he picks it up, does the work, and his answer shows here under your command. Only you can see this tab.</p>
        <textarea
          className="owner-input"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder="e.g. Read this chart and give me a signal"
          rows={4}
          maxLength={4000}
        />
        <div className="owner-examples">
          {EXAMPLES.map((x) => <button key={x} type="button" className="btn sm" onClick={() => setCommand(x)}>{x}</button>)}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          style={{ display: 'none' }}
          onChange={(e) => { pickChart(e.target.files?.[0]); e.target.value = '' }}
        />
        {chart ? (
          <div className="owner-chart-pick">
            <img src={chart} alt="Chart to send" className="owner-chart-thumb" />
            <button type="button" className="btn sm" onClick={() => setChart(null)}>Remove chart</button>
          </div>
        ) : (
          <p style={{ marginTop: 12 }}>
            <button type="button" className="btn sm" onClick={() => fileRef.current?.click()}>Attach chart image</button>
          </p>
        )}
        <p className="row" style={{ marginTop: 12 }}>
          <span className="mu">No passwords or keys in a command. The queue is a public GitHub issue and anyone with the chart link can view the chart.</span>
          <button className="btn p" onClick={send} disabled={busy || command.trim().length < 3}>{busy ? 'Queueing...' : 'Send to Agent 44'}</button>
        </p>
        {reply?.error && <p className="err">{reply.error}</p>}
        {reply?.note && <p className={reply.queued ? 'ok' : 'mu'}>{reply.note}</p>}
        {reply?.queued && reply.issue_url && <p><a className="btn sm" href={reply.issue_url} target="_blank" rel="noopener noreferrer">View queued command</a></p>}

      </div>

      <div className="card">
        <div className="row"><h3 style={{ margin: 0 }}>Queue</h3><button className="btn sm" onClick={load}>Refresh</button></div>
        {queue === null && <p className="mu">Loading...</p>}
        {queue !== null && queue.length === 0 && <p className="mu">Nothing queued yet. Your first command will show here.</p>}
        {queue?.map((c) => (
          <div key={c.id ?? c.number} className="owner-row owner-row-block">
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                {c.url && c.url !== '#'
                  ? <a href={c.url} target="_blank" rel="noopener noreferrer">{c.title}</a>
                  : <span style={{ fontWeight: 500 }}>{c.title}</span>}
                <div className="mu">{c.number > 0 ? `#${c.number} · ` : ''}{ago(c.created_at)}{c.comments ? ` · ${c.comments} update${c.comments === 1 ? '' : 's'}` : ''}</div>
              </div>
              <span className={c.state === 'open' && !c.answer ? 'tg' : 'ok'}>{c.state === 'open' && !c.answer ? 'Queued' : 'Done'}</span>
            </div>
            {c.image_url && <img src={c.image_url} alt="Attached chart" className="owner-chart-thumb" loading="lazy" />}
            {c.answer && (
              <div className="owner-answer">
                <div className="mu" style={{ marginBottom: 4 }}>Agent 44</div>
                <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.answer}</div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
