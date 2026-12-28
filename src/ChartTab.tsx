import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { Icon, ago } from './ui'

type Read = {
  visible_trend?: string; candles?: string; swing_points?: string; visible_levels?: string
  possible_setup?: string; setup_condition?: string; not_visible?: string; direction?: string; entry_zone?: string; invalidation?: string; trigger?: string; risk_note?: string; reasoning?: string
}
type Setup = { side: string; entry: number; stop_loss: number; take_profit_1: number; take_profit_2: number; basis: string }
type Saved = { id: number; symbol: string; timeframe: string; read: Read; created_at: string }
// Owner-only Agent 44 queue entry (same owner-command endpoint as Profile > Ziggy).
type Command44 = { id?: string; number: number; title: string; state: string; url: string; created_at: string; comments: number; answer?: string; image_url?: string }

const TREND: Record<string, string> = { up: 'ok', down: 'neg', sideways: 'mu', unclear: 'mu' }

// Any photo (iPhone HEIC, camera JPEG, screenshot PNG) becomes a small JPEG on the phone first.
async function toJpeg(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error('This photo format is not supported on this device. Take a new photo or pick a screenshot.'))
      i.src = url
    })
    const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * scale)
    c.height = Math.round(img.naturalHeight * scale)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.8)
  } finally {
    URL.revokeObjectURL(url)
  }
}

// The preview is 1600px for the vision model; Agent 44's queue caps images at 900 KB,
// so shrink a copy to max 1280px before queueing (same approach as the owner command box).
async function shrinkFor44(dataUrl: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = reject
    i.src = dataUrl
  })
  let scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
  for (let attempt = 0; attempt < 4; attempt++) {
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * scale))
    c.height = Math.max(1, Math.round(img.naturalHeight * scale))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const out = c.toDataURL('image/jpeg', attempt === 0 ? 0.85 : 0.7)
    if (out.length < 950_000) return out
    scale *= 0.75
  }
  throw new Error('That chart image is too large even after shrinking. Crop it and try again.')
}

async function call44(method: 'GET' | 'POST', body?: unknown) {
  const { data } = await supabase.auth.getSession()
  const res = await fetch('/api/system?op=owner-command', {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { res, out: (await res.json().catch(() => ({}))) as { queued?: boolean; note?: string; error?: string; commands?: Command44[] } }
}

export default function ChartTab({ uid, admin = false }: { uid: string; admin?: boolean }) {
  const [on, setOn] = useState<boolean | undefined>(undefined)
  const [preview, setPreview] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [result, setResult] = useState<any>(null)
  const [history, setHistory] = useState<Saved[]>([])
  const [openId, setOpenId] = useState<number | null>(null)
  const [note44, setNote44] = useState('')
  const [sending44, setSending44] = useState(false)
  const [msg44, setMsg44] = useState('')
  const [err44, setErr44] = useState('')
  const [queue44, setQueue44] = useState<Command44[] | null>(null)
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)

  const loadHistory = useCallback(() => {
    supabase.from('chart_reads').select('id,symbol,timeframe,read,created_at').eq('user_id', uid)
      .order('created_at', { ascending: false }).limit(10)
      .then(({ data }) => setHistory((data ?? []) as Saved[]))
  }, [uid])

  useEffect(() => {
    supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle().then(({ data }) => {
      setOn(((data?.data ?? {}) as Record<string, unknown>).chart_read_on === true)
    })
    loadHistory()
  }, [uid, loadHistory])

  // Agent 44 chart reads: same queue as Profile > Ziggy, filtered to chart commands.
  const loadQueue44 = useCallback(async () => {
    if (!admin) return
    const { out } = await call44('GET')
    setQueue44((out.commands ?? []).filter((c) => c.image_url || /chart/i.test(c.title)))
  }, [admin])

  useEffect(() => { loadQueue44() }, [loadQueue44])

  // Light polling only while a chart is waiting on Agent 44.
  const waiting44 = (queue44 ?? []).some((c) => c.state === 'open' && !c.answer)
  useEffect(() => {
    if (!admin || !waiting44) return
    const t = setInterval(loadQueue44, 30000)
    return () => clearInterval(t)
  }, [admin, waiting44, loadQueue44])

  const sendTo44 = async () => {
    if (!preview || sending44) return
    setSending44(true); setErr44(''); setMsg44('')
    try {
      const image = await shrinkFor44(preview)
      const command = 'Read this chart and give me a signal' + (note44.trim() ? `\nNote: ${note44.trim()}` : '')
      const { res, out } = await call44('POST', { command, image })
      if (!res.ok || !out.queued) { setErr44(out.error ?? `Could not queue that for Agent 44 (status ${res.status}).`); return }
      setMsg44('Queued for Agent 44. He picks it up within about 15 minutes and his signal shows below in Agent 44 reads.')
      setNote44('')
      loadQueue44()
    } catch (e) {
      setErr44((e as Error).message || 'Could not send that chart to Agent 44. Check your connection and try again.')
    } finally {
      setSending44(false)
    }
  }

  const toggle = async (v: boolean) => {
    setOn(v); setErr('')
    const { data } = await supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle()
    await supabase.from('user_settings').upsert({ user_id: uid, data: { ...((data?.data ?? {}) as object), chart_read_on: v } }, { onConflict: 'user_id' })
  }

  const pick = async (file?: File) => {
    if (!file) return
    setErr(''); setResult(null); setMsg44(''); setErr44('')
    try { setPreview(await toJpeg(file)) } catch (e) { setPreview(''); setErr((e as Error).message) }
  }

  const read = async () => {
    if (!preview) return
    setBusy(true); setErr(''); setResult(null)
    const { data } = await supabase.auth.getSession()
    // never wait forever: stop after 55 seconds and say so
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 30000)
    try {
      const res = await fetch('/api/chart-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
        body: JSON.stringify({ image: preview }),
        signal: ctrl.signal,
      })
      const j = (await res.json().catch(() => ({}))) as any
      if (!res.ok) return setErr(j.error ?? `The chart read failed (status ${res.status}).`)
      setResult(j); loadHistory()
    } catch (e) {
      setErr((e as Error).name === 'AbortError'
        ? 'The chart reader took too long and was stopped. Try again. If it keeps happening, the model is too slow: set AI_VISION_MODEL in Vercel to a faster vision model.'
        : 'The chart could not be read. Check your connection and try again.')
    } finally {
      clearTimeout(timer)
      setBusy(false)
    }
  }

  const remove = async (id: number) => {
    await supabase.from('chart_reads').delete().eq('id', id)
    setOpenId(null); loadHistory()
  }

  if (on === undefined) return null

  return (
    <div className="chart-tab">
      <div className="card">
        <div className="row">
          <div>
            <h2 style={{ margin: 0 }}>Chart reading</h2>
            <div className="mu">Upload a chart and get a written read of it.</div>
          </div>
          <label className="sw" style={{ margin: 0 }}><input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} /></label>
        </div>
        {!on && <p className="mu">Switch on to start. It is off until you turn it on, and it never places a trade.</p>}
      </div>

      {on && (
        <>
          <div className="card drop-card">
            {!preview ? (
              <div className="drop-empty">
                <div className="drop-icon"><Icon n="camera" /></div>
                <b>Add a chart</b>
                <div className="mu">PNG, JPEG, WEBP or a phone photo. Up to 10 reads a day.</div>
                <div className="drop-actions">
                  <button className="btn brown" onClick={() => camera.current?.click()}>Take photo</button>
                  <button className="btn" onClick={() => gallery.current?.click()}>Choose from gallery</button>
                </div>
              </div>
            ) : (
              <div>
                <img className="preview" src={preview} alt="Chart to read" />
                {admin && (
                  <input
                    className="owner-input"
                    style={{ minHeight: 0 }}
                    value={note44}
                    onChange={(e) => setNote44(e.target.value)}
                    placeholder="Optional note for Agent 44 (e.g. XAUUSD M5, sell or wait?)"
                    maxLength={500}
                  />
                )}
                <div className="drop-actions">
                  <button className="btn brown" disabled={busy || sending44} onClick={read}>{busy ? 'Reading chart, seconds...' : 'Get instant signal'}</button>
                  {admin && <button className="btn p" disabled={busy || sending44} onClick={sendTo44}>{sending44 ? 'Sending to Agent 44...' : 'Send to Agent 44 (deep read)'}</button>}
                  <button className="btn" disabled={busy || sending44} onClick={() => { setPreview(''); setResult(null); setMsg44(''); setErr44(''); setNote44('') }}>Remove</button>
                </div>
                {admin && <p className="mu">Get instant signal reads the chart now, in seconds. Send to Agent 44 is the deep owner read: it queues for him personally and his signal returns below in Agent 44 reads, usually within about 15 minutes.</p>}
                {msg44 && <p className="ok">{msg44}</p>}
                {err44 && <p className="err" style={{ wordBreak: 'break-word' }}>{err44}</p>}
              </div>
            )}
            <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
            <input ref={gallery} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
            {err && <p className="err" style={{ wordBreak: 'break-word' }}>{err}</p>}
            {err && admin && preview && (
              <div className="drop-actions">
                <button className="btn p" disabled={sending44} onClick={sendTo44}>{sending44 ? 'Sending to Agent 44...' : 'Send to Agent 44 instead'}</button>
              </div>
            )}
          </div>

          {result && <ReadCard read={result.read} symbol={result.symbol} timeframe={result.timeframe} reference={result.reference} setup={result.setup} />}

          {admin && (
            <div className="card">
              <div className="row"><h3 style={{ margin: 0 }}>Agent 44 reads</h3><button className="btn sm" onClick={loadQueue44}>Refresh</button></div>
              {queue44 === null && <p className="mu">Loading...</p>}
              {queue44 !== null && queue44.length === 0 && <p className="mu">No charts sent to Agent 44 yet. Upload a chart above and tap Send to Agent 44.</p>}
              {queue44?.map((c) => (
                <div key={c.id ?? c.number} className="owner-row owner-row-block">
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <div style={{ minWidth: 0 }}>
                      <span style={{ fontWeight: 500 }}>{c.title}</span>
                      <div className="mu">{ago(c.created_at)}</div>
                    </div>
                    <span className={c.state === 'open' && !c.answer ? 'tg' : 'ok'}>{c.state === 'open' && !c.answer ? 'Queued' : 'Done'}</span>
                  </div>
                  {c.image_url && <img src={c.image_url} alt="Chart sent to Agent 44" className="owner-chart-thumb" loading="lazy" />}
                  {c.answer ? (
                    <div className="owner-answer">
                      <div className="mu" style={{ marginBottom: 4 }}>Agent 44 signal</div>
                      <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.answer}</div>
                    </div>
                  ) : (
                    <p className="mu">Waiting for Agent 44. His signal will show here.</p>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="card">
            <h3>Your reads</h3>
            {history.length === 0 && <p className="mu">No reads yet.</p>}
            {history.map((h) => (
              <div key={h.id} className="hist" onClick={() => setOpenId(openId === h.id ? null : h.id)}>
                <div className="row">
                  <b>{h.symbol} · {h.timeframe}</b>
                  <span className={`chip ${TREND[h.read.visible_trend ?? ''] ?? 'mu'}`}>{h.read.visible_trend ?? 'unclear'}</span>
                  <span className="mu">{ago(h.created_at)}</span>
                </div>
                {openId === h.id && (
                  <div className="ml">
                    <ReadCard read={h.read} symbol={h.symbol} timeframe={h.timeframe} reference={null} setup={null} compact />
                    <button className="btn sm stop" onClick={(e) => { e.stopPropagation(); remove(h.id) }}>Delete this read</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function signalText(read: Read): string {
  const d = (read.direction ?? read.possible_setup ?? '').toUpperCase()
  if (d !== 'BUY' && d !== 'SELL') return `NO TRADE${read.trigger && read.trigger !== 'none' ? `: wait for ${read.trigger}` : ''}`
  const parts = [d]
  if (read.entry_zone && read.entry_zone !== 'none') parts.push(`entry zone ${read.entry_zone}`)
  if (read.invalidation) parts.push(`invalidation ${read.invalidation}`)
  if (read.risk_note) parts.push(read.risk_note)
  if (read.reasoning) parts.push(read.reasoning)
  return parts.join(' · ')
}

function ReadCard({ read, symbol, timeframe, reference, setup, compact }: { read: Read; symbol: string; timeframe: string; reference: string | null; setup: Setup | null; compact?: boolean }) {
  const d = (read.direction ?? read.possible_setup ?? '').toUpperCase()
  const verdict = d === 'BUY' ? 'buy' : d === 'SELL' ? 'sell' : 'wait'
  const dirLabel = verdict === 'wait' ? 'NO TRADE' : d
  return (
    <div className={`card read-card ${compact ? 'compact' : ''}`}>
      <div className="read-head">
        <span className="sym">{symbol} · {timeframe}</span>
        <span className={`chip ${TREND[read.visible_trend ?? ''] ?? 'mu'}`}>{read.visible_trend ?? 'unclear'}</span>
      </div>
      <div className={`verdict ${verdict}`}>
        <div className="v-dir">{dirLabel}</div>
        {verdict === 'wait' && read.trigger && read.trigger !== 'none' && <div className="v-line">Wait for {read.trigger}</div>}
        {verdict !== 'wait' && read.entry_zone && read.entry_zone !== 'none' && <div className="v-line">Entry zone <b>{read.entry_zone}</b></div>}
        {read.invalidation && <div className="v-line">Invalidation: {read.invalidation}</div>}
        {read.risk_note && <div className="v-line">{read.risk_note}</div>}
        {read.reasoning && <div className="v-line">{read.reasoning}</div>}
        {verdict === 'wait' && !read.trigger && <div className="v-line">{signalText(read)}</div>}
      </div>
      {setup && (
        <div className="block">
          <div className="label">Signal levels from our live data</div>
          <div className="pills">
            <div className="pill entry"><span className="pl">ENTRY</span><span className="pv">{setup.entry}</span></div>
            <div className="pill sl"><span className="pl">STOP LOSS</span><span className="pv">{setup.stop_loss}</span></div>
            <div className="pill tp"><span className="pl">TAKE PROFIT 1</span><span className="pv">{setup.take_profit_1}</span></div>
            <div className="pill tp"><span className="pl">TAKE PROFIT 2</span><span className="pv">{setup.take_profit_2}</span></div>
          </div>
          <div className="mu" style={{ marginTop: 8 }}>{setup.basis}</div>
        </div>
      )}
      <Block title="Last candles" text={read.candles} />
      <Block title="Swing points" text={read.swing_points} />
      <Block title="Visible levels" text={read.visible_levels} />
      <Block title="Not visible on this chart" text={read.not_visible} />
      {reference && <div className="live-strip">{reference}</div>}
      <div className="disclaimer">Signal read from your chart, levels from our live data. Untested: risk 1 percent, never above 2 percent.</div>
    </div>
  )
}

function Block({ title, text }: { title: string; text?: string }) {
  if (!text) return null
  return <div className="block"><div className="label">{title}</div><div>{text}</div></div>
}
