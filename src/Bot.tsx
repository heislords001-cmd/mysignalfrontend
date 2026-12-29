import { todayLagos } from './daily'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from './supabase'
import { Locked, ago, usd } from './ui'
import { DEFAULTS } from './types'
import type { BotAccount, BotPos, BotState, BrokerLink, Cfg } from './types'

type Exec = { id: number; status: string; profit?: number | null; closed_at?: string | null; message: string | null; stake: number | null; stop_loss: number | null; take_profit: number | null; created_at: string; kind?: string; symbol?: string | null; side?: string | null; signals: { symbol: string; side: string; timeframe: string | null } | null }

const Bar = ({ label, text, v, max }: { label: string; text: string; v: number; max: number }) => {
  const pct = max > 0 ? Math.min(100, (v / max) * 100) : 0
  return <><div className="row"><span>{label}</span><span className="mu">{text}</span></div><div className={`pg ${pct >= 80 ? 'hot' : ''}`}><span style={{ width: `${pct}%` }} /></div></>
}



export function EquityChart({ uid }: { uid: string }) {
  const [points, setPoints] = useState<{ t: string; v: number }[]>([])

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from('executions')
        .select('profit, closed_at, created_at')
        .eq('user_id', uid).eq('status', 'bought')
        .order('created_at', { ascending: true }).limit(200)
      let running = 0
      setPoints((data ?? []).map((r: any) => {
        running += Number(r.profit ?? 0)
        return { t: r.closed_at ?? r.created_at, v: Math.round(running * 100) / 100 }
      }))
    }
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [uid])

  // with no finished trades yet, the line still draws, flat on zero, so the chart is visible from the moment you start
  const P = points.length ? points : [{ t: '', v: 0 }]
  const W = 300, H = 100, PAD = 8
  const vals = P.map((p) => p.v)
  const min = Math.min(...vals, 0), max = Math.max(...vals, 0.01)
  const range = max - min || 1
  const span = Math.max(1, P.length - 1)
  const toX = (i: number) => PAD + (i / span) * (W - PAD * 2)
  const toY = (v: number) => H - PAD - ((v - min) / range) * (H - PAD * 2)
  const pts = P.map((p, i) => `${toX(i).toFixed(1)},${toY(p.v).toFixed(1)}`).join(' ')
  const last = vals[vals.length - 1]
  const color = last >= 0 ? 'var(--buy)' : 'var(--sell)'
  const zero = toY(0)

  return (
    <div className="card fx-equity">
      <div className="row"><h3 style={{ margin: 0 }}>Live analysis</h3><span className={last >= 0 ? 'ok' : 'neg'}>{usd(last)}</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block', margin: '8px 0' }}>
        <line x1={PAD} y1={zero} x2={W - PAD} y2={zero} stroke="var(--ln)" strokeWidth="0.5" strokeDasharray="3,3" />
        <polygon className="eq-fill" points={`${toX(0)},${zero} ${pts} ${toX(P.length - 1)},${zero}`} fill={color} fillOpacity="0.12" />
        <polyline className="eq-line" pathLength="1" points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle className="eq-dot" cx={toX(P.length - 1)} cy={toY(last)} r="3" fill={color} />
      </svg>
      <div className="stats c3 ml">
        <div className="stat"><span className="mu">Detecting market</span><span className="ok">●</span></div>
        <div className="stat"><span className="mu">Calibrating SL</span><span className="ok">●</span></div>
        <div className="stat"><span className="mu">AI scoring</span><span className="ok">●</span></div>
      </div>
      <p className="mu">{points.length ? 'Running profit from your finished trades.' : 'Your running profit will draw here as trades finish.'}</p>
    </div>
  )
}

export function ExnessLink({ uid, onLink }: { uid: string; onLink?: (linked: boolean) => void }) {
  const [link, setLink] = useState<{ loginid: string; is_virtual: boolean; currency: string } | null | undefined>(undefined)
  const [msg, setMsg] = useState(''); const [bad, setBad] = useState(false); const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    supabase.from('broker_links').select('loginid,is_virtual,currency').eq('user_id', uid).eq('broker', 'exness').maybeSingle()
      .then(({ data }) => { setLink((data as any) ?? null); onLink?.(!!data) })
  }, [uid, onLink])
  useEffect(() => { load() }, [load])
  const call = async (method: 'POST' | 'DELETE') => {
    const { data } = await supabase.auth.getSession()
    const res = await fetch('/api/exness-link', { method, headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } })
    return { ok: res.ok, out: (await res.json().catch(() => ({}))) as { error?: string; loginid?: string; currency?: string; isDemo?: boolean } }
  }
  const connect = async () => {
    setBusy(true); setMsg('')
    const { ok, out } = await call('POST')
    setBusy(false); setBad(!ok)
    if (ok) { setMsg(`Connected: ${out.loginid} ${out.isDemo ? '(Demo)' : '(Live)'}`); load() } else setMsg(out.error ?? 'Could not connect.')
  }
  const remove = async () => { setBusy(true); await call('DELETE'); setBusy(false); setMsg('Disconnected.'); setBad(false); setLink(null); onLink?.(false) }
  if (link === undefined) return null
  if (link) return (
    <div className="card">
      <div className="row"><h3 style={{ margin: 0 }}>Exness MT5 account</h3><span className="ok">Connected</span></div>
      <div className="row ml"><span className="mu">Account</span><b>{link.loginid}<span className="tg">{link.is_virtual ? 'Demo' : 'Live'}</span></b></div>
      <p className="mu">Your Exness API credentials are stored encrypted on the server. Demo accounts only for now.</p>
      {msg && <p className={bad ? 'err' : 'mu'} style={{ wordBreak: 'break-word' }}>{msg}</p>}
      <button className="btn sm" disabled={busy} onClick={remove}>Disconnect</button>
    </div>
  )
  return (
    <div className="card">
      <h3>Connect Exness account</h3>
      <p className="mu">Your Exness API credentials must be added to Vercel as Secrets first. Add these five settings in Vercel, then press Connect:</p>
      <div className="mu" style={{ background: 'var(--rs)', padding: '10px 12px', borderRadius: 8, fontFamily: 'var(--mono)', fontSize: 12, marginBottom: 12 }}>
        EXN_API_KEY<br/>EXN_PRIVATE_KEY<br/>EXN_ACCOUNT_ID<br/>EXN_DISCOVERY_BASE_URL
      </div>
      {msg && <p className={bad ? 'err' : 'mu'} style={{ wordBreak: 'break-word' }}>{msg}</p>}
      <button className="btn brown" disabled={busy} onClick={connect}>{busy ? 'Connecting...' : 'Connect Exness account'}</button>
    </div>
  )
}

export function DerivLink({ uid, onLink }: { uid: string; onLink?: (l: BrokerLink | null) => void }) {
  const [link, setLink] = useState<BrokerLink | null | undefined>(undefined)
  const [key, setKey] = useState('')
  const [msg, setMsg] = useState('')
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState('')
  const load = useCallback(() => { supabase.from('broker_links').select('*').eq('user_id', uid).maybeSingle().then(({ data }) => setLink((data as BrokerLink | null) ?? null)) }, [uid])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (link !== undefined) onLink?.(link) }, [link, onLink])
  const call = async (method: 'POST' | 'DELETE', body?: object) => {
    const { data } = await supabase.auth.getSession()
    const res = await fetch('/api/deriv-link', { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body: body ? JSON.stringify(body) : undefined })
    const out = (await res.json().catch(() => ({}))) as { error?: string; status?: string; note?: string }
    if (!res.ok && !out.error) out.error = res.status === 404 ? 'The server function is not on your site yet. Upload the latest website files and redeploy.' : `The server answered with an error (status ${res.status}). The admin can run Profile, Bot access, System check to see what is missing.`
    return { ok: res.ok, out }
  }
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setMsg('')
    const { ok, out } = await call('POST', { token: key })
    setBusy(false); setBad(!ok)
    if (ok) {
      setKey('')
      setMsg(out.status === 'verified' ? 'Connected. Turning the bot on...' : `Saved, but not checked yet. ${out.note ?? ''}`)
      load()
      if (out.status === 'verified') {
        // auto-start on demo: write bot_on=true for this member
        await supabase.from('bot_state').upsert({ user_id: uid, bot_on: true }, { onConflict: 'user_id' })
        setMsg('Connected. Bot is now on and will trade your Deriv demo account.')
        onLink?.({ loginid: null, is_virtual: true, currency: null, status: 'verified', linked_at: new Date().toISOString() })
      }
    } else setMsg(out.error ?? 'Could not save the key.')
  }
  const sendTest = async () => {
    setBusy(true); setTest('')
    const { data } = await supabase.auth.getSession()
    const res = await fetch('/api/test-trade', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } })
    const out = (await res.json().catch(() => null)) as { ok?: boolean; status?: string; message?: string; error?: string } | null
    setBusy(false)
    if (!out || !res.ok) { setTest(out?.error ?? `The test could not run (status ${res.status}).`); return }
    setTest(`${out.status === 'bought' ? 'Placed' : out.status === 'failed' ? 'Failed' : 'Skipped'}: ${out.message}`)
  }
  const remove = async () => { setBusy(true); await call('DELETE'); setBusy(false); setMsg('Key removed.'); setBad(false); load() }
  if (link === undefined) return null
  if (link) return (
    <div className="card">
      <div className="row"><h3 style={{ margin: 0 }}>Deriv account</h3><span className={link.status === 'verified' ? 'ok' : 'mu'}>{link.status === 'verified' ? 'Connected' : 'Saved, not checked'}</span></div>
      <div className="row ml"><span className="mu">Account</span><b>{link.loginid ?? 'not read yet'}{link.is_virtual != null && <span className="tg">{link.is_virtual ? 'Demo' : 'Real'}</span>}</b></div>
      <p className="mu">Your key is saved encrypted on our server and is never shown again. When the bot is on, it places each approved signal as a trade on this account. Demo accounts only for now.</p>
      {msg && <p className={bad ? 'err' : 'mu'} style={{ wordBreak: 'break-word', overflowWrap: 'anywhere', fontSize: 13 }}>{msg}</p>}
      <p className="row" style={{ justifyContent: 'flex-start', gap: 8, margin: 0 }}>
        <button className="btn sm brown" disabled={busy} onClick={sendTest}>Send a test trade</button>
        <button className="btn sm" disabled={busy} onClick={remove}>Remove key</button>
      </p>
      <p className="mu">The test places one small trade (your stake, 1 USD or more) on your Deriv demo account right now, with the same rules as a real signal. It shows plainly whether it was placed, skipped or failed.</p>
      {test && <p className={test.startsWith('Placed') ? 'ok' : 'err'} style={{ wordBreak: 'break-word', overflowWrap: 'anywhere', fontSize: 13 }}>{test}</p>}
    </div>
  )
  return (
    <form className="card" onSubmit={save}>
      <h3>Connect your Deriv account</h3>
      <p className="mu">Paste your Deriv API key so the bot can trade for you.</p>
      <ol className="mu">
        <li>In Deriv, open Settings, then API token.</li>
        <li>Tick only <b>Read</b> and <b>Trade</b>. Never Payments or Admin.</li>
        <li>Start with a <b>demo</b> account.</li>
        <li>Copy the token and paste it here.</li>
      </ol>
      <label className="f">Deriv API key<input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" required /></label>
      {msg && <p className={bad ? 'err' : 'mu'} style={{ wordBreak: 'break-word', overflowWrap: 'anywhere', fontSize: 13 }}>{msg}</p>}
      <p style={{ marginBottom: 0 }}><button className="btn brown" type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save key'}</button></p>
    </form>
  )
}

type TS = { stake_usd: number; max_open: number; daily_max: number; trade_untested: boolean; scalp_enabled: boolean; scalp_stake_usd: number; scalp_max_per_pair: number; scalp_max_open: number; scalp_daily_max: number }
const TS_DEFAULTS: TS = { stake_usd: 1, max_open: 3, daily_max: 10, trade_untested: false, scalp_enabled: false, scalp_stake_usd: 1, scalp_max_per_pair: 2, scalp_max_open: 6, scalp_daily_max: 20 }

export function TradeSettings({ uid, admin }: { uid: string; admin: boolean }) {
  const [v, setV] = useState<TS>(TS_DEFAULTS)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle().then(({ data }) => {
      const d = (data?.data ?? {}) as Record<string, unknown>
      setV((p) => {
        const n = { ...p }
        for (const k of Object.keys(TS_DEFAULTS) as (keyof TS)[]) {
          if (typeof TS_DEFAULTS[k] === 'boolean') (n[k] as boolean) = d[k] === true
          else if (d[k] !== undefined) (n[k] as number) = Number(d[k])
        }
        return n
      })
    })
  }, [uid])
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const { data } = await supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle()
    const merged = { ...((data?.data ?? {}) as object), ...v, trade_untested: false }
    const { error } = await supabase.from('user_settings').upsert({ user_id: uid, data: merged }, { onConflict: 'user_id' })
    setMsg(error ? error.message : 'Saved. The next trade uses these numbers.')
  }
  const num = (k: keyof TS, label: string, min: number, max: number) => (
    <label className="f">{label}<input type="number" min={min} max={max} step={1} value={Number(v[k])} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} required /></label>
  )
  return (
    <form className="card" onSubmit={save}>
      <h3>Signal trading</h3>
      <p className="mu">The bot follows the scanner's approved signals and holds each trade until its take profit or stop loss.</p>
      <div className="form" style={{ width: "100%" }}>{num('stake_usd', 'Stake per trade (USD, 1 to 10)', 1, 10)}{num('max_open', 'Most signal trades open at once', 1, 10)}{num('daily_max', 'Most signal trades per day', 1, 50)}</div>
      <p className="mu">Untested watch signals are never auto-traded. The bot only trades approved signals.</p>
      <h3 className="ml">Scalp mode</h3>
      <div className="sw"><span>Scalp mode<div className="mu">Small, quick trades the bot finds itself</div></span><input type="checkbox" aria-label="Scalp mode" checked={v.scalp_enabled} onChange={(e) => setV({ ...v, scalp_enabled: e.target.checked })} /></div>
      <p className="mu">The bot reads the market on its own. While the bigger trend is confirmed, it opens small trades with a tiny take profit and a stop loss. Deriv closes each one when it hits its target, and the bot opens another. It checks about every 5 minutes, so this is not high-speed scalping. Deriv charges fees on these trades, which can eat tiny profits, so watch the results on a demo account first.</p>
      {v.scalp_enabled && <div className="form" style={{ width: "100%" }}>{num('scalp_stake_usd', 'Stake per scalp (USD, 1 to 10)', 1, 10)}{num('scalp_max_per_pair', 'Most scalps per pair', 1, 5)}{num('scalp_max_open', 'Most scalps open at once', 1, 20)}{num('scalp_daily_max', 'Most scalps per day', 1, 100)}</div>}
      <p className="mu">Every trade gets a stop loss that can lose at most half of its stake.</p>
      <p className="row"><span className={msg.startsWith('Saved') ? 'mu' : 'err'}>{msg}</span><button className="btn p" type="submit">Save</button></p>
    </form>
  )
}


// Trades placed in the last minute, and trades placed since Start bot was pressed (this run).

// The MetaTrader 5 Expert Advisor: a download and the setup steps. It runs in MT5 on a Windows computer, not on this site.

// Pick the pairs the EA trades on. The VPS reads this choice.
export function EaPairs() {
  const [picked, setPicked] = useState<string[]>([])
  const [all, setAll] = useState<string[]>([])
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession()
      const res = await fetch('/api/system?op=ea-config', { headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } })
      const j = (await res.json().catch(() => ({}))) as { pairs?: string[]; available?: string[] }
      setPicked(j.pairs ?? []); setAll(j.available ?? [])
    })()
  }, [])
  const toggle = (p: string) => setPicked((cur) => cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p])
  const save = async () => {
    setBusy(true); setMsg('')
    const { data } = await supabase.auth.getSession()
    const res = await fetch('/api/system?op=ea-config', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
      body: JSON.stringify({ pairs: picked }),
    })
    const j = (await res.json().catch(() => ({}))) as { note?: string; error?: string }
    setBusy(false)
    setMsg(res.ok ? (j.note ?? 'Saved.') : (j.error ?? 'Could not save.'))
  }
  return (
    <div className="card">
      <h3>Pairs for the EA</h3>
      <p className="mu">Tick the pairs the EA should trade. Each one gets its own chart on your VPS. Start with two or three.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0' }}>
        {all.map((p) => (
          <button key={p} className={`btn sm ${picked.includes(p) ? 'on' : ''}`} onClick={() => toggle(p)}>{picked.includes(p) ? '✓ ' : ''}{p}</button>
        ))}
      </div>
      <button className="btn" onClick={save} disabled={busy}>{busy ? 'Saving...' : 'Save pairs'}</button>
      {msg && <p className="mu" style={{ marginTop: 8 }}>{msg}</p>}
    </div>
  )
}

export function Mt5Ea() {
  return (
    <div className="card">
      <h3>MetaTrader 5 Expert Advisor</h3>
      <p className="mu">The same four strategies, running inside MetaTrader 5 on a Windows computer. It trades your MT5 demo account. It does not run on this site, and its trades do not show in the lists above.</p>
      <p className="mu"><b>Demo only.</b> The EA refuses to run on a real account unless you change a setting yourself.</p>
      <a className="btn" href="/downloads/FXDesk_Strategies.mq5" download>Download the EA (.mq5)</a>
      <h3 style={{ marginTop: 14 }}>Setup</h3>
      <ol className="mu" style={{ paddingLeft: 18, lineHeight: 1.6 }}>
        <li>Install MetaTrader 5 on a Windows computer and log in to a demo account.</li>
        <li>In MT5, open File, then Open Data Folder, then MQL5, then Experts. Copy the downloaded file into that folder.</li>
        <li>Open MetaEditor from the MT5 toolbar, open the file, and press Compile. Fix any errors it reports.</li>
        <li>Back in MT5, open a chart on the pair you want, drag the EA onto it, and allow automated trading.</li>
        <li>Check the inputs. Defaults: clusters of up to 10 positions at 0.01 lots, $0.20 profit to close each one, a basket stop at 10% of balance, a daily cap at 20%, demo only.</li>
        <li>Test it on the demo account for a while before you leave it running.</li>
      </ol>
      <p className="mu">The MT5 terminal has to stay open for the EA to trade. If your computer is off, it stops.</p>
    </div>
  )
}


// MT5 trades the Expert Advisor reported: open and closed, newest first.
export function Mt5Trades({ uid }: { uid: string }) {
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from('mt5_trades').select('ticket,symbol,side,lots,entry,sl,tp,strategy,status,profit,opened_at,closed_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(20)
      setRows(data ?? [])
    }
    load()
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [uid])
  return (
    <div className="card">
      <h3>MT5 trades (from the Expert Advisor)</h3>
      {rows.length === 0 && <p className="mu">No MT5 trades yet. They appear here once the EA is running on your VPS and has opened a trade.</p>}
      {rows.map((r) => (
        <div key={r.ticket} className="mu" style={{ padding: '6px 0', borderTop: '1px solid var(--ln)' }}>
          <b>{r.symbol} {r.side}</b> · {r.lots} lots · {r.status === 'open' ? 'open' : 'closed'}
          {r.profit != null && r.status === 'closed' && <span style={{ color: Number(r.profit) >= 0 ? 'var(--buy)' : 'var(--sell)' }}> · {Number(r.profit) >= 0 ? '+' : ''}${Number(r.profit).toFixed(2)}</span>}
          <div style={{ fontSize: 11 }}>entry {r.entry} · stop {r.sl ?? '-'} · target {r.tp ?? '-'}{r.strategy ? ` · ${r.strategy}` : ''}</div>
        </div>
      ))}
    </div>
  )
}

export function LiveTrades({ uid }: { uid: string }) {
  const [minute, setMinute] = useState<Exec[]>([])
  const [run, setRun] = useState<Exec[]>([])
  const [since, setSince] = useState<string | null>(null)
  useEffect(() => {
    supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle().then(({ data }) => {
      setSince(((data?.data ?? {}) as Record<string, unknown>).scalp_started_at as string ?? null)
    })
  }, [uid])
  useEffect(() => {
    const load = async () => {
      const oneMinute = new Date(Date.now() - 60000).toISOString()
      const m = await supabase.from('executions').select('id,status,message,stake,stop_loss,take_profit,profit,closed_at,created_at,kind,symbol,side').eq('user_id', uid).gte('created_at', oneMinute).order('created_at', { ascending: false })
      setMinute((m.data ?? []) as unknown as Exec[])
      if (since) {
        const r = await supabase.from('executions').select('id,status,message,stake,stop_loss,take_profit,profit,closed_at,created_at,kind,symbol,side').eq('user_id', uid).gte('created_at', since).order('created_at', { ascending: false }).limit(50)
        setRun((r.data ?? []) as unknown as Exec[])
      }
    }
    load()
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [uid, since])
  const line = (r: Exec) => `${new Date(r.created_at).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', second: '2-digit' })} · ${r.symbol ?? ''} ${r.side ?? ''} · ${r.status === 'bought' ? 'placed' : r.status}${r.profit != null ? ` · ${Number(r.profit) >= 0 ? '+' : ''}$${Number(r.profit).toFixed(2)}` : ''}`
  return (
    <div className="card">
      <h3>In the last minute</h3>
      {minute.length === 0 && <p className="mu">No trades in the last minute.</p>}
      {minute.map((r) => <div key={r.id} className="mu" style={{ padding: '4px 0' }}>{line(r)}</div>)}
      <h3 style={{ marginTop: 14 }}>This run</h3>
      {!since && <p className="mu">Press Start bot to begin a run.</p>}
      {since && run.length === 0 && <p className="mu">No trades yet in this run.</p>}
      {run.map((r) => <div key={r.id} className="mu" style={{ padding: '4px 0' }}>{line(r)}</div>)}
    </div>
  )
}

export function ExecList({ uid }: { uid: string }) {
  const [rows, setRows] = useState<Exec[]>([])
  useEffect(() => {
    const load = () => { supabase.from('executions').select('id,status,message,stake,stop_loss,take_profit,profit,closed_at,created_at,kind,symbol,side,signals(symbol,side,timeframe)').eq('user_id', uid).order('created_at', { ascending: false }).limit(10).then(({ data }) => data && setRows(data as unknown as Exec[])) }
    load()
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [uid])
  const title = (r: Exec) => r.signals ? `${r.signals.symbol} ${r.signals.side}${r.signals.timeframe ? ` · ${r.signals.timeframe}` : ''}` : r.symbol ? `${r.symbol} ${r.side ?? ''}`.trim() : 'Trade'
  return (
    <div className="card"><h3>Trades sent</h3>
      {rows.length === 0 && <p className="mu">Nothing yet. A trade appears here each time the bot acts on a signal or opens a scalp. If the bot is on and nothing shows: strategies may not have passed yet (signals are Untested), or the webhook may not be set up. Use Send a test trade to check the connection.</p>}
      {rows.map((r) => (
        <div className="sig" key={r.id}>
          <span className={`badge ${r.status === 'bought' ? 'win' : r.status === 'failed' ? 'loss' : 'open'}`}>{r.status === 'bought' ? 'Placed' : r.status === 'failed' ? 'Failed' : 'Skipped'}</span>
          <b>{title(r)}{r.kind === 'scalp' && <span className="tg">Scalp</span>}</b><span className="mu">{ago(r.created_at)}</span>
          {r.message && <div className="mu" style={{ gridColumn: '1 / -1' }}>{r.message}{r.status === 'bought' && r.stake != null ? ` Stake $${r.stake}, stop loss $${r.stop_loss}, take profit $${r.take_profit}.` : ''}</div>}
          {r.status === 'bought' && <div className={r.closed_at ? ((r.profit ?? 0) >= 0 ? 'ok' : 'neg') : 'mu'} style={{ gridColumn: '1 / -1', fontSize: 13 }}>{r.closed_at ? `Closed ${usd(r.profit ?? 0)}` : 'Still open.'}</div>}
        </div>
      ))}
    </div>
  )
}

type ResRow = { id: number; kind?: string; profit: number | null; closed_at: string | null; created_at: string }
type Open = { count: number; floating: number }
const tally = (list: ResRow[]) => {
  const n = list.length, wins = list.filter((r) => (r.profit ?? 0) > 0).length
  return { n, rate: n ? Math.round((wins / n) * 100) : 0, net: Math.round(list.reduce((a, r) => a + (r.profit ?? 0), 0) * 100) / 100 }
}

export function ResultsCard({ uid }: { uid: string }) {
  const [rows, setRows] = useState<ResRow[]>([])
  const [open, setOpen] = useState<Open | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const load = useCallback(() => {
    supabase.from('executions').select('id,kind,profit,closed_at,created_at').eq('user_id', uid).eq('status', 'bought').order('created_at', { ascending: false }).limit(500).then(({ data }) => data && setRows(data as ResRow[]))
  }, [uid])
  const sync = useCallback(async () => {
    setBusy(true); setMsg('')
    const { data } = await supabase.auth.getSession()
    const res = await fetch('/api/deriv-results', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } })
    const out = (await res.json().catch(() => null)) as { ok?: boolean; open?: Open; note?: string; error?: string } | null
    setBusy(false)
    if (!res.ok || !out?.ok) setMsg(out?.note ?? out?.error ?? `Could not update results (status ${res.status}).`)
    else setOpen(out.open ?? null)
    load()
  }, [load])
  useEffect(() => {
    load(); sync()                                   // brings results up to date whenever the tab opens, then once a minute
    const t = setInterval(sync, 60000)
    return () => clearInterval(t)
  }, [load, sync])
  const closed = rows.filter((r) => r.closed_at && r.profit != null)
  const all = tally(closed), sig = tally(closed.filter((r) => r.kind !== 'scalp')), sc = tally(closed.filter((r) => r.kind === 'scalp'))
  const today = tally(closed.filter((r) => (r.closed_at as string).startsWith(new Date().toISOString().slice(0, 10))))
  const openCount = open ? open.count : rows.filter((r) => !r.closed_at).length
  const line = (label: string, t: { n: number; rate: number; net: number }) => (
    <div className="row" style={{ marginTop: 6 }}><span className="mu">{label}</span><b>{t.n} {t.n === 1 ? 'trade' : 'trades'}{t.n ? ` · ${t.rate}% wins · ` : ' · '}<span className={t.net >= 0 ? 'ok' : 'neg'}>{usd(t.net)}</span></b></div>
  )
  return (
    <div className="card">
      <div className="row"><h3 style={{ margin: 0 }}>Results</h3><button className="btn sm" disabled={busy} onClick={sync}>{busy ? 'Updating...' : 'Update'}</button></div>
      {msg && <p className="err">{msg}</p>}
      {all.n === 0 ? <p className="mu">No finished trades yet. A trade counts once it hits its take profit or its stop loss.</p> : <>
        <div className="stats ml">
          <div className="stat"><span className="mu">Finished</span><b>{all.n}</b></div>
          <div className="stat"><span className="mu">Wins</span><b>{all.rate}%</b></div>
          <div className="stat"><span className="mu">Net</span><b className={all.net >= 0 ? 'ok' : 'neg'}>{usd(all.net)}</b></div>
        </div>
        {line('Today', today)}{line('Signals', sig)}{line('Scalps', sc)}
      </>}
      <div className="row" style={{ marginTop: 6 }}><span className="mu">Open now</span><b>{openCount}{open ? ` · floating ${usd(open.floating)}` : ''}</b></div>
      <p className="mu">Profit is what Deriv paid out minus your stake, after its fees. Demo money only. Past results do not promise future ones.</p>
    </div>
  )
}

export default function Bot({ uid, admin = false, botAccess, goPlan }: { uid: string; admin?: boolean; botAccess: boolean; goPlan: () => void }) {
  const [st, setSt] = useState<BotState | null>(null)
  const [acct, setAcct] = useState<BotAccount | null>(null)
  const [pos, setPos] = useState<BotPos[]>([])
  const [cfg, setCfg] = useState<Cfg>(DEFAULTS)
  const [linked, setLinked] = useState<BrokerLink | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const [sec, setSec] = useState<'control' | 'settings' | 'trades'>('control')

  const load = useCallback(async () => {
    const [s, a, p] = await Promise.all([
      supabase.from('bot_state').select('*').eq('user_id', uid).maybeSingle(),
      supabase.from('bot_account').select('*').eq('user_id', uid).maybeSingle(),
      supabase.from('bot_positions').select('*').eq('user_id', uid).order('opened_at', { ascending: false }).limit(20),
    ])
    if (s.data) setSt(s.data as BotState)
    if (a.data) setAcct(a.data as BotAccount)
    if (p.data) setPos(p.data as BotPos[])
  }, [uid])
  useEffect(() => {
    if (!botAccess) return
    supabase.from('bot_state').upsert({ user_id: uid }, { onConflict: 'user_id', ignoreDuplicates: true }).then(() => load())
    Promise.all([supabase.from('settings').select('data').eq('id', 1).maybeSingle(), supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle()])
      .then(([g, u]) => setCfg({ ...DEFAULTS, ...(g.data?.data as Cfg | undefined), ...(u.data?.data as Cfg | undefined) }))
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [botAccess, uid, load])

  if (!botAccess) return <Locked go={goPlan} title="Auto-trading is on the Signals + Auto-trading plan" text="Let the bot trade your own Deriv account, with loss limits and a kill switch." cta="See plans" />

  const run = async (patch: Partial<BotState>) => {
    const { error } = await supabase.from('bot_state').update(patch).eq('user_id', uid)
    setErr(error ? error.message : '')
    load()
  }
  const kill = async () => {
    setConfirm(false); setInfo('')
    if (linked) {
      const { data } = await supabase.auth.getSession()
      const res = await fetch('/api/deriv-kill', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } })
      const out = (await res.json().catch(() => ({}))) as { closed?: number; note?: string }
      setInfo(out.note ?? `Bot is off. Closed ${out.closed ?? 0} open trades.`)
    }
    run({ kill_requested: true, bot_on: false })
  }
  const n = (k: string) => Number(cfg[k])
  const mt5 = !!acct?.updated_at && Date.now() - new Date(acct.updated_at).getTime() < 30000      // an MT5 bot is reporting in
  // Start bot: one press turns the bot on, turns scalp mode on, and switches this member's signals on.
  // The shared scanner starts on GitHub if it is off. Trades are placed on the Deriv demo account.
  const [botNote, setBotNote] = useState('')
  const setScalp = async (on: boolean, starting = false) => {
    const { data: cur } = await supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle()
    const extra = starting ? { scalp_started_at: new Date().toISOString() } : {}
    await supabase.from('user_settings').upsert({ user_id: uid, data: { ...((cur?.data ?? {}) as object), scalp_enabled: on, ...extra } }, { onConflict: 'user_id' })
  }
  const startBot = async () => {
    const { data: dp } = await supabase.from('daily_plans').select('plan_date').eq('user_id', uid).eq('plan_date', todayLagos()).maybeSingle()
    if (!dp) { setBotNote("Enter today's lot size and risk on the Home tab first."); return }
    setBotNote('Checking the scanner...')
    const { data } = await supabase.auth.getSession()
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` }
    const res = await fetch('/api/scanner-control', { method: 'POST', headers, body: JSON.stringify({ action: 'scalp_start' }) })
    const j = (await res.json().catch(() => ({}))) as { note?: string; error?: string }
    if (!res.ok) {
      setBotNote(j.error ?? 'The bot could not start.')
      return
    }
    await setScalp(true, true)
    await run({ bot_on: true })
    setBotNote(j.note ?? 'The bot is on.')
  }
  const stopBot = async () => {
    setBotNote('Stopping the bot...')
    const { data } = await supabase.auth.getSession()
    await setScalp(false)
    await run({ bot_on: false })
    const res = await fetch('/api/scanner-control', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body: JSON.stringify({ action: 'scalp_stop' }) })
    const j = (await res.json().catch(() => ({}))) as { note?: string; error?: string }
    setBotNote(res.ok ? (j.note ?? 'The bot is off.') : (j.error ?? 'The bot is off, but the scalp run may still be up.'))
  }
  const on = !!st?.bot_on
  // One derived state drives the label and the button, so they cannot contradict each other.
  const botState = !st ? 'loading' : on && st.kill_requested ? 'kill-pending' : on ? 'on' : st.kill_requested ? 'killed' : 'off'
  const botLabel = { loading: 'Bot: checking', on: 'Bot on', 'kill-pending': 'Bot stopping: kill switch requested', killed: 'Bot off, kill switch used', off: 'Bot off' }[botState]
  const floating = acct?.floating ?? 0
  return (
    <div className="fx-stack">
      <div className="fx-page-head">
        <div>
          <h1>Bot</h1>
          <p className="mu fx-page-sub">Auto-trading for approved signals only. Watch signals never auto-trade.</p>
        </div>
        <span className={`fx-module-tag ${on ? 'fx-tag-on' : ''}`}>{on ? 'Bot on' : 'Bot off'}</span>
      </div>
      <div className="seg fx-sticky-seg">
        {[['control', 'Control'], ['settings', 'Settings'], ['trades', 'Trades']].map(([k, l]) => (
          <button key={k} className={sec === k ? 'on' : ''} onClick={() => setSec(k as any)}>{l}</button>
        ))}
      </div>

      {sec === 'control' && <>
      <div className="card fx-bot-hero">
        <div className="row">
          <div>
            <b><span className={`dot ${on ? '' : 'off'}`} />{botLabel}</b>
            <div className="mu">{linked ? 'Trades on your Deriv demo account: approved signals, and small scalps if you switch scalp mode on.' : 'Connect your Deriv account below first.'}</div>
          </div>
          <button className={`btn ${on ? 'stop' : 'p'}`} disabled={!st || (!linked && !mt5)} onClick={on ? stopBot : startBot}>{on ? 'Stop bot' : 'Start bot'}</button>
          {botNote && <p className="mu">{botNote}</p>}
        </div>
        <p className="mu ml">Turning the bot off stops new trades. Trades already open keep their stop loss and take profit.</p>
        {st?.note && (botState === 'off' || botState === 'killed') && <p className="mu">Last note: {st.note}</p>}
        {err && <p className="err">{err}</p>}
        {info && <p className="mu">{info}</p>}
        <button className="btn kill" onClick={() => setConfirm(true)}>Kill switch: close all trades</button>
        {confirm && (
          <div className="card warn ml"><b>Close every open trade and turn the bot off?</b><div className="mu">This cannot be undone.</div>
            <p className="row" style={{ margin: '12px 0 0' }}><button className="btn sm" onClick={() => setConfirm(false)}>Cancel</button>
              <button className="btn sm stop" onClick={kill}>Close everything</button></p></div>
        )}
      </div>
      <h2 className="fx-group-head">Account connections</h2>
        <DerivLink uid={uid} onLink={setLinked} />
        <ExnessLink uid={uid} />
      <h2 className="fx-group-head">MT5 expert advisor</h2>
        <EaPairs />
        <Mt5Ea />
      {linked && <ResultsCard uid={uid} />}
      {mt5 && <>
        <div className="stats c2">
          <div className="stat"><span className="mu">Balance</span><b>${(acct?.balance ?? 0).toFixed(2)}</b></div>
          <div className="stat"><span className="mu">Equity</span><b>${(acct?.equity ?? 0).toFixed(2)}</b></div>
          <div className="stat"><span className="mu">Floating</span><b className={floating >= 0 ? 'ok' : 'neg'}>{usd(floating)}</b></div>
          <div className="stat"><span className="mu">Closed today</span><b className={(acct?.closed_today ?? 0) >= 0 ? 'ok' : 'neg'}>{usd(acct?.closed_today ?? 0)}</b></div>
        </div>
        <div className="card"><h3>MT5 risk limits</h3>
          <Bar label="Basket loss" text={`${(acct?.basket_pct ?? 0).toFixed(1)}% of ${n('basket_stop_pct')}%`} v={acct?.basket_pct ?? 0} max={n('basket_stop_pct')} />
          <Bar label="Daily loss" text={`${(acct?.daily_pct ?? 0).toFixed(1)}% of ${n('daily_loss_pct')}%`} v={acct?.daily_pct ?? 0} max={n('daily_loss_pct')} />
          <Bar label="Exposure" text={`${(acct?.lots ?? 0).toFixed(2)} of ${n('max_total_lots')} lots`} v={acct?.lots ?? 0} max={n('max_total_lots')} />
        </div>
        <div className="card"><h3>MT5 open trades</h3>
          {pos.length === 0 && <p className="mu">No open trades.</p>}
          {pos.map((p) => (
            <div className="sig" key={p.ticket}>
              <span className={`tag ${p.side === 'buy' ? 'b' : 's'}`}>{p.side === 'buy' ? 'Buy' : 'Sell'}</span>
              <b>{p.symbol}<span className="tg">{p.tag === 'runner' ? 'Runner' : 'Scalp'}</span></b>
              <b className={p.profit >= 0 ? 'ok' : 'neg'}>{usd(p.profit)}</b>
              <div className="nums"><span>Lot <b>{p.lot}</b></span><span>Entry <b>{p.entry}</b></span>{p.sl != null && <span>SL <b>{p.sl}</b></span>}{p.tp != null && <span>TP <b>{p.tp}</b></span>}</div>
            </div>
          ))}
        </div>
      </>}
      </>}

      {sec === 'settings' && linked && <>
      <h2 className="fx-group-head">Trade settings</h2>
      {linked && <TradeSettings uid={uid} admin={admin} />}
      </>}
      {sec === 'settings' && !linked && <p className="mu">Connect an account in Control first.</p>}

      {sec === 'trades' && <>
      <h2 className="fx-group-head">MT5 trades</h2>
        <Mt5Trades uid={uid} />
      </>}
      {sec === 'trades' && linked && <>
      <h2 className="fx-group-head">Live and sent trades</h2>
        <LiveTrades uid={uid} />
      {linked && <ExecList uid={uid} />}
      </>}
      {sec === 'trades' && !linked && <p className="mu">Connect an account in Control first.</p>}
    </div>
  )
}
