import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { todayLagos } from './daily'

type Prop = { currency: string; balance: number; target_pct: number; max_dd_pct: number; daily_dd_pct: number; risk_pct: number; phase: number; per_dollar: number }
const DEFAULT: Prop = { currency: 'NGN', balance: 1500000, target_pct: 10, max_dd_pct: 5, daily_dd_pct: 5, risk_pct: 0.5, phase: 1, per_dollar: 1500 }

// Admin only. The prop account's rules, today's budget, and the risk per trade that keeps the account inside its limits.
export default function PropPanel({ uid }: { uid: string }) {
  const [p, setP] = useState<Prop>(DEFAULT)
  const [todayPnl, setTodayPnl] = useState(0)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle().then(({ data }) => {
      const saved = ((data?.data ?? {}) as Record<string, unknown>).prop as Prop | undefined
      if (saved) setP({ ...DEFAULT, ...saved })
    })
    const loadPnl = async () => {
      const { data } = await supabase.from('mt5_trades').select('profit,closed_at,status').eq('user_id', uid).eq('status', 'closed')
      const today = todayLagos()
      const sum = (data ?? []).filter((r: any) => r.closed_at && new Date(r.closed_at).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }) === today)
        .reduce((a: number, r: any) => a + Number(r.profit ?? 0), 0)
      setTodayPnl(sum)
    }
    loadPnl()
    const t = setInterval(loadPnl, 30000)
    return () => clearInterval(t)
  }, [uid])
  const save = async () => {
    const { data: cur } = await supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle()
    // save in the same shape the Settings prop card reads, so the two cards never overwrite each other
    const prev = ((cur?.data ?? {}) as Record<string, any>).prop ?? {}
    const merged = { ...prev, ...p, account: p.balance, ngn_per_gold_dollar_001: p.per_dollar }
    const { error } = await supabase.from('user_settings').upsert({ user_id: uid, data: { ...((cur?.data ?? {}) as object), prop: merged } }, { onConflict: 'user_id' })
    setMsg(error ? `Not saved: ${error.message}` : 'Saved.')
  }
  const set = (k: keyof Prop, v: string) => setP({ ...p, [k]: k === 'currency' ? v : Number(v) })
  const bal = p.balance
  const target = bal * p.target_pct / 100
  const maxDd = bal * p.max_dd_pct / 100
  const dailyDd = bal * p.daily_dd_pct / 100
  const risk = bal * p.risk_pct / 100
  const dailyLeft = dailyDd + Math.min(0, todayPnl)           // losses today use up the daily limit
  const losersLeft = risk > 0 ? Math.floor(dailyLeft / risk) : 0
  const f = (n: number) => `${p.currency} ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  return (
    <div className="card">
      <h3>Prop account (admin only)</h3>
      <p className="mu">Your prop account's rules and what they allow today. Set the rules from the firm's own rules page.</p>
      <div className="stats-row">
        <div className="stat-box"><div className="mu" style={{ fontSize: 11 }}>Profit target (phase {p.phase})</div><div style={{ fontFamily: 'var(--mono)' }}>{f(target)}</div></div>
        <div className="stat-box"><div className="mu" style={{ fontSize: 11 }}>Max drawdown</div><div style={{ fontFamily: 'var(--mono)' }}>{f(maxDd)}</div></div>
        <div className="stat-box"><div className="mu" style={{ fontSize: 11 }}>Daily limit left today</div><div style={{ fontFamily: 'var(--mono)' }}>{f(dailyLeft)}</div></div>
        <div className="stat-box"><div className="mu" style={{ fontSize: 11 }}>Risk per trade</div><div style={{ fontFamily: 'var(--mono)' }}>{f(risk)}</div></div>
      </div>
      <p className="mu" style={{ marginTop: 8 }}>Today so far: <b>{f(todayPnl)}</b>. Losing trades in a row before the daily limit: <b>{losersLeft}</b>.</p>
      <p className="mu">Gold (XAUUSD): at 0.01 lots, each $1 of gold price move costs {f(p.per_dollar)}. The widest gold stop that fits the risk per trade is <b>${(risk / (p.per_dollar || 1)).toFixed(2)}</b> of gold price.</p>
      <div className="acct-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
        <label className="mu">Currency<input className="input" value={p.currency} onChange={(e) => set('currency', e.target.value)} /></label>
        <label className="mu">Balance<input className="input" type="number" value={p.balance} onChange={(e) => set('balance', e.target.value)} /></label>
        <label className="mu">{p.currency} per $1 gold move (at 0.01 lots)<input className="input" type="number" value={p.per_dollar} onChange={(e) => set('per_dollar', e.target.value)} /></label>
        <label className="mu">Profit target %<input className="input" type="number" value={p.target_pct} onChange={(e) => set('target_pct', e.target.value)} /></label>
        <label className="mu">Max drawdown %<input className="input" type="number" value={p.max_dd_pct} onChange={(e) => set('max_dd_pct', e.target.value)} /></label>
        <label className="mu">Daily drawdown %<input className="input" type="number" value={p.daily_dd_pct} onChange={(e) => set('daily_dd_pct', e.target.value)} /></label>
        <label className="mu">Risk per trade %<input className="input" type="number" step="0.1" value={p.risk_pct} onChange={(e) => set('risk_pct', e.target.value)} /></label>
      </div>
      <button className="btn p" style={{ marginTop: 8 }} onClick={save}>Save prop rules</button>
      {msg && <p className="mu" style={{ marginTop: 6 }}>{msg}</p>}
    </div>
  )
}
