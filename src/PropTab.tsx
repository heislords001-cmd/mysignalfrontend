import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { todayLagos } from './daily'

// Prop firm rules for the NairaTrader ₦1.5M account (from the firm's rules page).
const TARGET = 150000        // profit target, ₦ (10%)
const MAX_DD = 75000         // max drawdown, ₦ (5%)
const CAP_PCT = 0.005        // risk per trade: 0.5% of the account, so a run of losers can't breach the drawdown quickly
const COOLDOWN_MIN = 3       // wait 3 minutes after closing a trade before opening another
const MAX_TRADES_2MIN = 5    // no more than 5 trades opened in any 2 minutes
const NEWS_MIN = 20          // no trade opened or closed within 20 minutes of a high-impact USD release

type Cfg = { account: number; phase: 1 | 2; phase_start: string; ngn_per_gold_dollar_001: number }
type Sig = { id: number; side: string; entry: number; sl: number; tp1: number | null; approved: boolean | null; timeframe: string | null; created_at: string; strategy: string | null }
type Trade = { profit: number | null; opened_at: string | null; closed_at: string | null; status: string }

export default function PropTab({ uid }: { uid: string }) {
  const [cfg, setCfg] = useState<Cfg | null>(null)
  const [sigs, setSigs] = useState<Sig[]>([])
  const [trades, setTrades] = useState<Trade[]>([])
  const [news, setNews] = useState<{ currency: string; impact: string; time: string; title: string }[]>([])
  const [approvedOnly, setApprovedOnly] = useState(true)
  const [now, setNow] = useState(Date.now())

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t) }, [])

  useEffect(() => {
    const load = async () => {
      const { data: s } = await supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle()
      const p = (s?.data as Record<string, unknown> | undefined)?.prop as Cfg | undefined
      setCfg(p ?? { account: 1500000, phase: 1, phase_start: todayLagos(), ngn_per_gold_dollar_001: 1500 })
      const startToday = new Date(`${todayLagos()}T00:00:00+01:00`).toISOString()
      const { data: sg } = await supabase.from('signals').select('id,side,entry,sl,tp1,approved,timeframe,created_at,strategy').eq('symbol', 'XAUUSD').gte('created_at', startToday).order('created_at', { ascending: false }).limit(50)
      setSigs((sg ?? []) as Sig[])
      const { data: tr } = await supabase.from('mt5_trades').select('profit,opened_at,closed_at,status').eq('user_id', uid).order('created_at', { ascending: false }).limit(200)
      setTrades((tr ?? []) as Trade[])
      const { data: sess } = await supabase.auth.getSession()
      const res = await fetch('/api/news', { headers: { Authorization: `Bearer ${sess.session?.access_token ?? ''}` } })
      const j = (await res.json().catch(() => ({}))) as { events?: { currency: string; impact: string; time: string; title: string }[] }
      setNews(j.events ?? [])
    }
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [uid])

  const save = async (next: Cfg) => {
    setCfg(next)
    const { data: cur } = await supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle()
    await supabase.from('user_settings').upsert({ user_id: uid, data: { ...((cur?.data ?? {}) as object), prop: next } }, { onConflict: 'user_id' })
  }

  if (!cfg) return <div className="card"><p className="mu">Loading...</p></div>

  const cap = cfg.account * CAP_PCT
  const closed = trades.filter((t) => t.status === 'closed' && t.closed_at && new Date(t.closed_at).getTime() >= new Date(cfg.phase_start).getTime())
  const pnl = closed.reduce((a, t) => a + (t.profit ?? 0), 0)
  const ddUsed = Math.max(0, -pnl)
  const ddLeft = MAX_DD - ddUsed
  const lastClose = trades.filter((t) => t.closed_at).map((t) => new Date(t.closed_at as string).getTime()).sort((a, b) => b - a)[0]
  const cooldownUntil = lastClose ? lastClose + COOLDOWN_MIN * 60000 : 0
  const opened2 = trades.filter((t) => t.opened_at && now - new Date(t.opened_at).getTime() < 2 * 60000).length
  const newsSoon = news.some((e) => e.currency === 'USD' && e.impact === 'High' && Math.abs(new Date(e.time).getTime() - now) < NEWS_MIN * 60000)

  const blocks: string[] = []
  if (ddLeft < cap) blocks.push(`Drawdown: only ₦${Math.max(0, Math.round(ddLeft)).toLocaleString('en-US')} of room left. One trade can risk ₦${Math.round(cap).toLocaleString('en-US')}. Stop trading.`)
  if (now < cooldownUntil) blocks.push(`Cooldown: wait until ${new Date(cooldownUntil).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit' })} (3 minutes after your last close).`)
  if (opened2 >= MAX_TRADES_2MIN) blocks.push('Already 5 trades opened in the last 2 minutes. Wait.')
  if (newsSoon) blocks.push('High-impact USD news within 20 minutes. Do not open or close trades now.')

  const fit = (s: Sig) => {
    const dist = Math.abs(s.entry - s.sl)
    const loss001 = dist * cfg.ngn_per_gold_dollar_001       // ₦ lost at 0.01 lots if the stop is hit
    if (!(loss001 > 0)) return null
    const lot = Math.floor(((0.01 * cap) / loss001) * 100 + 1e-9) / 100
    if (lot < 0.01) return { ok: false as const, minRisk: loss001 }
    return { ok: true as const, lot, risk: (lot / 0.01) * loss001 }
  }
  const shown = sigs.filter((s) => !approvedOnly || s.approved === true)

  const inp = (label: string, value: string | number, onChange: (v: string) => void, type = 'text') => (
    <label className="mu" style={{ display: 'block', marginTop: 6 }}>{label}
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} className="input" style={{ margin: '4px 0 0' }} />
    </label>
  )

  return (
    <div>
      <div className="card">
        <h3>Prop firm account</h3>
        {inp('Account size (₦)', cfg.account, (v) => save({ ...cfg, account: Number(v) || cfg.account }), 'number')}
        {inp('Phase (1 or 2)', cfg.phase, (v) => save({ ...cfg, phase: Number(v) === 2 ? 2 : 1 }), 'number')}
        {inp('Phase started on', cfg.phase_start, (v) => save({ ...cfg, phase_start: v }), 'date')}
        {inp('₦ per $1 gold move at 0.01 lots (check in MT5)', cfg.ngn_per_gold_dollar_001, (v) => save({ ...cfg, ngn_per_gold_dollar_001: Number(v) || cfg.ngn_per_gold_dollar_001 }), 'number')}
        <p className="mu" style={{ marginTop: 8 }}>Profit target ₦{TARGET.toLocaleString('en-US')} · Max drawdown ₦{MAX_DD.toLocaleString('en-US')} · Risk per trade ₦{Math.round(cap).toLocaleString('en-US')} (0.5%).</p>
        <p className="mu">Profit so far this phase: <b>₦{Math.round(pnl).toLocaleString('en-US')}</b> of ₦{TARGET.toLocaleString('en-US')} · Drawdown left: <b>₦{Math.max(0, Math.round(ddLeft)).toLocaleString('en-US')}</b></p>
      </div>

      <div className="card">
        <h3>Rule check now</h3>
        {blocks.length === 0 ? <p className="ok">Clear to trade. Use only the signals below that fit.</p> : blocks.map((b, i) => <p key={i} className="neg" style={{ margin: '4px 0' }}>{b}</p>)}
        <p className="mu" style={{ marginTop: 8 }}>Rules: wait 3 minutes after a close · no more than 5 trades in 2 minutes · no trades within 20 minutes of a high-impact USD news release · no hedging on the same pair · XAUUSD only.</p>
      </div>

      <div className="card">
        <div className="row"><h3 style={{ margin: 0 }}>Gold signals today</h3>
          <button className="btn sm" onClick={() => setApprovedOnly(!approvedOnly)}>{approvedOnly ? 'Showing approved' : 'Showing all'}</button></div>
        {shown.length === 0 && <p className="mu">No XAUUSD signals today{approvedOnly ? ' that passed the test' : ''}.</p>}
        {shown.map((s) => {
          const f = fit(s)
          return (
            <div key={s.id} className="hist">
              <div className="row"><b>{s.side.toUpperCase()} XAUUSD</b><span className="mu">{s.timeframe ?? ''} · {s.strategy ?? ''}</span>
                <span className={`chip ${s.approved ? 'ok' : 'mu'}`}>{s.approved ? 'approved' : 'untested'}</span></div>
              <div className="mu">Entry {s.entry} · Stop {s.sl} · Target {s.tp1 ?? '-'}</div>
              {f && f.ok && <div className="sizeline">Lot <b>{f.lot.toFixed(2)}</b> · risks ₦{Math.round(f.risk).toLocaleString('en-US')} of ₦{Math.round(cap).toLocaleString('en-US')}</div>}
              {f && !f.ok && <div className="warn">Skip: stop costs ₦{Math.round(f.minRisk).toLocaleString('en-US')} at 0.01 lots, above the ₦{Math.round(cap).toLocaleString('en-US')} cap.</div>}
              {!f && <div className="warn">Skip: stop distance is zero.</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
