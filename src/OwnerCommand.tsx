import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { ago } from './ui'
import OwnerAgent from './OwnerAgent'

// Admin only (rendered only for the admin, and the server checks again): send Ziggy an instruction.
// It is queued as a GitHub issue on the frontend repo; Ziggy picks it up, does the work, and reports back.
type Command = { number: number; title: string; state: string; url: string; created_at: string; comments: number }
type Reply = { ok?: boolean; queued?: boolean; issue_url?: string; fallback_url?: string; note?: string; error?: string }

const EXAMPLES = ['Check why no gold signal today', 'Change the Signals plan price', 'Fix anything broken on the Bot tab']

async function call(method: 'GET' | 'POST', body?: unknown) {
  const { data } = await supabase.auth.getSession()
  const res = await fetch('/api/system?op=owner-command', {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { res, out: (await res.json().catch(() => ({}))) as Reply & { commands?: Command[] } }
}

export default function OwnerCommand() {
  const [command, setCommand] = useState('')
  const [busy, setBusy] = useState(false)
  const [reply, setReply] = useState<Reply | null>(null)
  const [queue, setQueue] = useState<Command[] | null>(null)

  const load = useCallback(async () => {
    const { out } = await call('GET')
    setQueue(out.commands ?? [])
  }, [])
  useEffect(() => { load() }, [load])

  const send = async () => {
    if (command.trim().length < 3 || busy) return
    setBusy(true); setReply(null)
    const { res, out } = await call('POST', { command: command.trim() })
    setBusy(false)
    setReply(res.ok ? out : { error: out.error ?? `Could not queue that (status ${res.status}).` })
    if (res.ok && out.queued) { setCommand(''); load() }
  }

  return (
    <>
      <OwnerAgent />
      <div className="card">
        <h3>Ziggy — owner commands</h3>
        <p className="mu">Tell Ziggy what to do on FX Desk. It queues for him; he picks it up, does the work, and reports back. Only you can see this tab.</p>
        <textarea
          className="owner-input"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder="e.g. Check why the scanner missed the EURUSD move this morning, then fix it"
          rows={4}
          maxLength={4000}
        />
        <div className="owner-examples">
          {EXAMPLES.map((x) => <button key={x} type="button" className="btn sm" onClick={() => setCommand(x)}>{x}</button>)}
        </div>
        <p className="row" style={{ marginTop: 12 }}>
          <span className="mu">No passwords or keys in a command — the queue is a public GitHub issue.</span>
          <button className="btn p" onClick={send} disabled={busy || command.trim().length < 3}>{busy ? 'Queueing...' : 'Send to Ziggy'}</button>
        </p>
        {reply?.error && <p className="err">{reply.error}</p>}
        {reply?.note && <p className={reply.queued ? 'ok' : 'mu'}>{reply.note}</p>}
        {reply?.queued && reply.issue_url && <p><a className="btn sm" href={reply.issue_url} target="_blank" rel="noopener noreferrer">View queued command</a></p>}
        {!reply?.queued && reply?.fallback_url && (
          <p><a className="btn p" href={reply.fallback_url} target="_blank" rel="noopener noreferrer">Confirm on GitHub</a></p>
        )}
      </div>

      <div className="card">
        <div className="row"><h3 style={{ margin: 0 }}>Queue</h3><button className="btn sm" onClick={load}>Refresh</button></div>
        {queue === null && <p className="mu">Loading...</p>}
        {queue !== null && queue.length === 0 && <p className="mu">Nothing queued yet. Your first command will show here.</p>}
        {queue?.map((c) => (
          <div key={c.number} className="owner-row">
            <div style={{ minWidth: 0 }}>
              <a href={c.url} target="_blank" rel="noopener noreferrer">{c.title}</a>
              <div className="mu">#{c.number} · {ago(c.created_at)}{c.comments ? ` · ${c.comments} update${c.comments === 1 ? '' : 's'}` : ''}</div>
            </div>
            <span className={c.state === 'open' ? 'tg' : 'ok'}>{c.state === 'open' ? 'Queued' : 'Done'}</span>
          </div>
        ))}
      </div>
    </>
  )
}
