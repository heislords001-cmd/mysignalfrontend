import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { Icon, ago } from './ui'

type Read = {
  visible_trend?: string; candles?: string; swing_points?: string; visible_levels?: string
  possible_setup?: string; setup_condition?: string; not_visible?: string; direction?: string; order_type?: string; waiting?: boolean; entry_zone?: string; invalidation?: string; trigger?: string; risk_note?: string; reasoning?: string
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
    <div className="chart-tab fx-stack">
      <div className="fx-page-head fx-chart-head">
        <div>
          <h1>Chart</h1>
          <p className="mu fx-page-sub">Upload a chart, get a signal back: direction, entry, stop, targets.</p>
        </div>
        <label className="sw fx-chart-sw" aria-label="Chart reading on or off"><input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} /></label>
      </div>
      {!on && (
        <div className="fx-empty fx-empty-lg">
          <b>Chart reading is off</b>
          <p>Switch it on above to start. It stays off until you turn it on, and it never places a trade.</p>
          <button className="btn p" onClick={() => toggle(true)}>Turn chart reading on</button>
        </div>
      )}

      {on && (
        <>
          <section className="fx-workspace" aria-label="Chart workspace">
            {!preview ? (
              <div className="fx-drop">
                <div className="drop-icon fx-drop-icon"><Icon n="camera" /></div>
                <b className="fx-drop-title">Add a chart</b>
                <p className="mu">Screenshot, PNG, JPEG, WEBP or a phone photo. Up to 10 instant reads a day.</p>
                <div className="fx-drop-actions">
                  <button className="btn p fx-btn-lg" onClick={() => gallery.current?.click()}>Choose from gallery</button>
                  <button className="btn fx-btn-lg" onClick={() => camera.current?.click()}>Take photo</button>
                </div>
                <div className="fx-lane-compare">
                  <div className="fx-lane fx-lane-instant"><b>Instant signal</b><span>Reads the chart now, in seconds. Verdict first, levels under it.</span></div>
                  {admin && <div className="fx-lane"><b>Agent 44 deep read</b><span>Queues for him personally. His signal returns below, usually within about 15 minutes.</span></div>}
                </div>
              </div>
            ) : (
              <div className="fx-preview-wrap">
                <img className="preview fx-preview" src={preview} alt="Chart to read" />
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
                <div className="fx-chart-actions">
                  <button className="btn p fx-btn-lg fx-action-main" disabled={busy || sending44} onClick={read}>
                    <span>{busy ? 'Reading chart, seconds...' : 'Get instant signal'}</span>
                    <small>Verdict and levels, right now</small>
                  </button>
                  {admin && (
                    <button className="btn fx-btn-lg fx-action-deep" disabled={busy || sending44} onClick={sendTo44}>
                      <span>{sending44 ? 'Sending to Agent 44...' : 'Send to Agent 44'}</span>
                      <small>Deep read, about 15 minutes</small>
                    </button>
                  )}
                  <button className="fx-remove" disabled={busy || sending44} onClick={() => { setPreview(''); setResult(null); setMsg44(''); setErr44(''); setNote44('') }}>Remove chart</button>
                </div>
                {msg44 && <p className="ok">{msg44}</p>}
                {err44 && <p className="err" style={{ wordBreak: 'break-word' }}>{err44}</p>}
              </div>
            )}
            <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
            <input ref={gallery} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
            {err && <p className="err" style={{ wordBreak: 'break-word' }}>{err}</p>}
            {err && admin && preview && (
              <div className="fx-chart-actions">
                <button className="btn fx-btn-lg fx-action-deep" disabled={sending44} onClick={sendTo44}>
                  <span>{sending44 ? 'Sending to Agent 44...' : 'Send to Agent 44 instead'}</span>
                  <small>Deep read, about 15 minutes</small>
                </button>
              </div>
            )}
          </section>

          {result && <ReadCard read={result.read} symbol={result.symbol} timeframe={result.timeframe} reference={result.reference} setup={result.setup} model={result.model} elapsedMs={result.elapsed_ms} fallbackNote={result.fallback_note} />}

          {admin && (
            <section className="fx-module" aria-label="Agent 44 reads">
              <div className="fx-module-head"><h2>Agent 44 reads</h2><button className="btn sm" onClick={loadQueue44}>Refresh</button></div>
              {queue44 === null && <p className="mu">Loading...</p>}
              {queue44 !== null && queue44.length === 0 && (
                <div className="fx-empty">
                  <b>No charts sent to Agent 44 yet</b>
                  <p>Upload a chart above and tap Send to Agent 44. His signal shows here.</p>
                </div>
              )}
              {queue44 !== null && queue44.length > 0 && (
                <div className="fx-timeline fx-timeline-reads">
                  {queue44.map((c) => {
                    const waiting = c.state === 'open' && !c.answer
                    return (
                      <div key={c.id ?? c.number} className={`fx-tl-row fx-read-row ${waiting ? 'is-waiting' : 'is-done'}`}>
                        <span className="fx-tl-node" aria-hidden="true" />
                        <div className="fx-tl-body">
                          <div className="fx-read-top">
                            <span className="fx-read-title">{c.title}</span>
                            <span className={waiting ? 'tg' : 'ok'}>{waiting ? 'Queued' : 'Done'}</span>
                          </div>
                          <div className="mu">{ago(c.created_at)}</div>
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
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          <section className="fx-module" aria-label="Your reads">
            <div className="fx-module-head"><h2>Your reads</h2><span className="fx-module-tag">Instant lane</span></div>
            {history.length === 0 && (
              <div className="fx-empty">
                <b>No reads yet</b>
                <p>Your instant chart reads are saved here so you can reopen them.</p>
              </div>
            )}
            <div className="fx-history">
              {history.map((h) => (
                <div key={h.id} className={`fx-history-row ${openId === h.id ? 'open' : ''}`}>
                  <button className="fx-history-head" onClick={() => setOpenId(openId === h.id ? null : h.id)} aria-expanded={openId === h.id}>
                    <b>{h.symbol} · {h.timeframe}</b>
                    <span className={`chip ${TREND[h.read.visible_trend ?? ''] ?? 'mu'}`}>{h.read.visible_trend ?? 'unclear'}</span>
                    <span className="mu">{ago(h.created_at)}</span>
                    <span className="fx-chev" aria-hidden="true">{openId === h.id ? '⌄' : '›'}</span>
                  </button>
                  {openId === h.id && (
                    <div className="fx-history-body">
                      <ReadCard read={h.read} symbol={h.symbol} timeframe={h.timeframe} reference={null} setup={null} compact />
                      <button className="btn sm stop" onClick={() => remove(h.id)}>Delete this read</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function signalText(read: Read): string {
  const d = (read.direction ?? read.possible_setup ?? '').toUpperCase()
  if (d !== 'BUY' && d !== 'SELL' && d !== 'BUY LIMIT' && d !== 'SELL LIMIT') return `NO TRADE${read.trigger && read.trigger !== 'none' ? `: ${read.trigger}` : ''}`
  const parts = [d]
  if (read.entry_zone && read.entry_zone !== 'none') parts.push(`entry zone ${read.entry_zone}`)
  if (read.invalidation) parts.push(`invalidation ${read.invalidation}`)
  if (read.risk_note) parts.push(read.risk_note)
  if (read.reasoning) parts.push(read.reasoning)
  return parts.join(' · ')
}

function ReadCard({ read, symbol, timeframe, reference, setup, compact, model, elapsedMs, fallbackNote }: { read: Read; symbol: string; timeframe: string; reference: string | null; setup: Setup | null; compact?: boolean; model?: string; elapsedMs?: number; fallbackNote?: string | null }) {
  const d = (read.direction ?? read.possible_setup ?? '').toUpperCase()
  const verdict = d.startsWith('BUY') ? 'buy' : d.startsWith('SELL') ? 'sell' : 'wait'
  const waiting = d.endsWith('LIMIT') || read.waiting === true
  const dirLabel = verdict === 'wait' ? 'NO TRADE' : waiting && !d.endsWith('LIMIT') ? `${d} LIMIT` : d
  return (
    <div className={`card read-card ${compact ? 'compact' : ''}`}>
      <div className="read-head">
        <span className="sym">{symbol} · {timeframe}</span>
        <span className={`chip ${TREND[read.visible_trend ?? ''] ?? 'mu'}`}>{read.visible_trend ?? 'unclear'}</span>
      </div>
      <div className={`verdict ${verdict}`}>
        <div className="v-dir">{dirLabel}</div>
        {waiting && <div className="v-line"><b>Waiting for retest</b> - conditional limit, do not chase</div>}
        {(verdict === 'wait' || waiting) && read.trigger && read.trigger !== 'none' && <div className="v-line">{read.trigger}</div>}
        {verdict !== 'wait' && read.entry_zone && read.entry_zone !== 'none' && <div className="v-line">Entry zone <b>{read.entry_zone}</b></div>}
        {read.invalidation && <div className="v-line">Invalidation: {read.invalidation}</div>}
        {read.risk_note && <div className="v-line">{read.risk_note}</div>}
        {read.reasoning && <div className="v-line">{read.reasoning}</div>}
        {verdict === 'wait' && !read.trigger && <div className="v-line">{signalText(read)}</div>}
      </div>
      {setup && (
        <div className="block">
          <div className="label">Signal levels from our live data</div>
          <div className="fx-ladder fx-ladder-card">
            <div className="fx-rung fx-rung-entry"><span className="fx-rung-label">Entry</span><span className="fx-rung-leader" aria-hidden="true" /><span className="fx-rung-price">{setup.entry}</span></div>
            <div className="fx-rung fx-rung-sl"><span className="fx-rung-label">Stop loss</span><span className="fx-rung-leader" aria-hidden="true" /><span className="fx-rung-price">{setup.stop_loss}</span></div>
            <div className="fx-rung fx-rung-tp"><span className="fx-rung-label">Take profit 1</span><span className="fx-rung-leader" aria-hidden="true" /><span className="fx-rung-price">{setup.take_profit_1}</span></div>
            <div className="fx-rung fx-rung-tp"><span className="fx-rung-label">Take profit 2</span><span className="fx-rung-leader" aria-hidden="true" /><span className="fx-rung-price">{setup.take_profit_2}</span></div>
          </div>
          <div className="mu" style={{ marginTop: 8 }}>{setup.basis}</div>
        </div>
      )}
      <Block title="Last candles" text={read.candles} />
      <Block title="Swing points" text={read.swing_points} />
      <Block title="Visible levels" text={read.visible_levels} />
      <Block title="Not visible on this chart" text={read.not_visible} />
      {reference && <div className="live-strip">{reference}</div>}
      {model && <div className="mu" style={{ marginTop: 8 }}>Read by {model}{elapsedMs ? ` in ${(elapsedMs / 1000).toFixed(1)}s` : ''}{fallbackNote ? <><br />{fallbackNote}</> : null}</div>}
      <div className="disclaimer">Signal read from your chart, levels from our live data. Untested: risk 1 percent, never above 2 percent.</div>
    </div>
  )
}

function Block({ title, text }: { title: string; text?: string }) {
  if (!text) return null
  return <div className="block"><div className="label">{title}</div><div>{text}</div></div>
}
