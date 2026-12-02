import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { Cfg, Trade, TARGET, MAX_DD, COOLDOWN_MIN, MAX_TRADES_2MIN, NEWS_MIN, DEFAULT_CFG, loadCfg, saveCfg, naira, lagosTime, capOf } from './prop'

// Admin Home card: the prop account, its drawdown, and whether trading is clear right now.
export default function PropAccount({ uid }: { uid: string }) {
  const [cfg, setCfg] = useState<Cfg | null>(null)
  const [trades, setTrades] = useState<Trade[]>([])
  const [news, setNews] = useState<{ currency: string; impact: string; time: string }[]>([])
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t) }, [])
  useEffect(() => {
    const load = async () => {
      setCfg(await loadCfg(uid))
      const { data: tr } = await supabase.from('mt5_trades').select('profit,opened_at,closed_at,status').eq('user_id', uid).order('created_at', { ascending: false }).limit(200)
      setTrades((tr ?? []) as Trade[])
      const { data: sess } = await supabase.auth.getSession()
      const res = await fetch('/api/news', { headers: { Authorization: `Bearer ${sess.session?.access_token ?? ''}` } })
      const j = (await res.json().catch(() => ({}))) as { events?: { currency: string; impact: string; time: string }[] }
      setNews(j.events ?? [])
    }
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [uid])
  if (!cfg) return null
  const cap = capOf(cfg)
  const since = new Date(cfg.phase_start).getTime()
  const pnl = trades.filter((t) => t.status === 'closed' && t.closed_at && new Date(t.closed_at).getTime() >= since).reduce((a, t) => a + (t.profit ?? 0), 0)
  const ddLeft = MAX_DD - Math.max(0, -pnl)
  const lastClose = trades.filter((t) => t.closed_at).map((t) => new Date(t.closed_at as string).getTime()).sort((a, b) => b - a)[0]
  const cooldownUntil = lastClose ? lastClose + COOLDOWN_MIN * 60000 : 0
  const opened2 = trades.filter((t) => t.opened_at && now - new Date(t.opened_at).getTime() < 2 * 60000).length
  const newsSoon = news.some((e) => e.currency === 'USD' && e.impact === 'High' && Math.abs(new Date(e.time).getTime() - now) < NEWS_MIN * 60000)
  const blocks: string[] = []
  if (ddLeft < cap) blocks.push(`Drawdown room is ${naira(ddLeft)}, below one trade's risk of ${naira(cap)}. Stop trading.`)
  if (now < cooldownUntil) blocks.push(`Wait until ${lagosTime(new Date(cooldownUntil).toISOString())} (3 minutes after your last close).`)
  if (opened2 >= MAX_TRADES_2MIN) blocks.push('5 trades already opened in the last 2 minutes. Wait.')
  if (newsSoon) blocks.push('High-impact USD news within 20 minutes. No trades now.')
  const field = (label: string, value: string | number, onChange: (v: string) => void, type = 'text') => (
    <label className="mu" style={{ display: 'block', marginTop: 6 }}>{label}
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} className="input" style={{ margin: '4px 0 0' }} />
    </label>
  )
  const save = (next: Cfg) => { setCfg(next); saveCfg(uid, next) }
  return (
    <div className="card">
      <div className="row"><h3 style={{ margin: 0 }}>Prop account · Phase {cfg.phase}</h3>
        <button className="btn sm" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Settings'}</button></div>
      <p className="mu" style={{ marginTop: 6 }}>Balance {naira(cfg.account)} · Profit {naira(pnl)} of {naira(TARGET)} · Drawdown left {naira(Math.max(0, ddLeft))} · Risk per trade {naira(cap)}</p>
      {blocks.length === 0
        ? <p className="ok" style={{ margin: '6px 0 0' }}>Clear to trade. Use only signals that fit (see Settings, Prop signals).</p>
        : blocks.map((b, i) => <p key={i} className="neg" style={{ margin: '6px 0 0' }}>{b}</p>)}
      {open && (
        <div style={{ marginTop: 10 }}>
          {field('Account size (₦)', cfg.account, (v) => save({ ...cfg, account: Number(v) || cfg.account }), 'number')}
          {field('Phase (1 or 2)', cfg.phase, (v) => save({ ...cfg, phase: Number(v) === 2 ? 2 : 1 }), 'number')}
          {field('Phase started on', cfg.phase_start, (v) => save({ ...cfg, phase_start: v }), 'date')}
          {field('₦ per $1 gold move at 0.01 lots (check in MT5)', cfg.ngn_per_gold_dollar_001, (v) => save({ ...cfg, ngn_per_gold_dollar_001: Number(v) || cfg.ngn_per_gold_dollar_001 }), 'number')}
          <p className="mu" style={{ marginTop: 8 }}>Rules: 3 minutes between trades · max 5 trades in 2 minutes · no trades within 20 minutes of high-impact USD news · no hedging · XAUUSD only.</p>
          <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setCfg(DEFAULT_CFG())}>Reset to defaults</button>
        </div>
      )}
    </div>
  )
}
