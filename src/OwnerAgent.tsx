import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

// Admin only (rendered only for the admin, and the server checks again): instant chat with the
// NVIDIA-powered owner agent. Answers straight away; real site work still goes to the command box.
type Msg = { role: 'user' | 'assistant'; content: string }

const STARTERS = ['Why might there be no gold signal today?', 'Explain EMA 50/200 scalping simply', 'Ideas to get more Signals members']

export default function OwnerAgent() {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }) }, [msgs, busy])

  const send = async (text: string) => {
    const content = text.trim()
    if (!content || busy) return
    const next: Msg[] = [...msgs, { role: 'user', content }]
    setMsgs(next); setInput(''); setBusy(true); setError('')
    try {
      const { data } = await supabase.auth.getSession()
      const res = await fetch('/api/system?op=owner-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
        body: JSON.stringify({ messages: next.slice(-20) }),
      })
      const out = (await res.json().catch(() => ({}))) as { reply?: string; error?: string }
      if (res.ok && out.reply) setMsgs([...next, { role: 'assistant', content: out.reply }])
      else setError(out.error ?? `The agent did not answer (status ${res.status}).`)
    } catch {
      setError('Could not reach the agent. Check your connection and try again.')
    }
    setBusy(false)
  }

  return (
    <div className="card">
      <div className="row">
        <h3 style={{ margin: 0 }}>Owner agent — instant</h3>
        {msgs.length > 0 && <button className="btn sm" onClick={() => { setMsgs([]); setError('') }} disabled={busy}>Clear</button>}
      </div>
      <p className="mu">Ask anything trading or FX Desk, answer comes now. It cannot trade or change the site; for real work use the command box below. Only you can see this.</p>
      {msgs.length === 0 && (
        <div className="owner-examples">
          {STARTERS.map((x) => <button key={x} type="button" className="btn sm" onClick={() => send(x)}>{x}</button>)}
        </div>
      )}
      {msgs.length > 0 && (
        <div className="agent-log" ref={logRef} aria-live="polite">
          {msgs.map((m, i) => <div key={i} className={`agent-msg ${m.role}`}>{m.content}</div>)}
          {busy && <div className="agent-msg assistant mu">Thinking...</div>}
        </div>
      )}
      {error && <p className="err">{error}</p>}
      <div className="agent-compose">
        <textarea
          className="owner-input agent-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) } }}
          placeholder="Ask the agent..."
          rows={2}
          maxLength={2000}
          aria-label="Message the owner agent"
        />
        <button className="btn p" onClick={() => send(input)} disabled={busy || !input.trim()}>{busy ? '...' : 'Ask'}</button>
      </div>
    </div>
  )
}
