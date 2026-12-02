import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { Cfg, Trade, COOLDOWN_MIN, DEFAULT_CFG, loadCfg, naira, lagosTime, lagosDate, startOfTodayLagos, capOf } from './prop'

type Sig = { id: number; side: string; entry: number; sl: number; tp1: number | null; approved: boolean | null; timeframe: string | null; strategy: string | null; created_at: string; bar_time: string | null; expires_at: string | null; max_hold_min: number | null }

// Admin Settings page: today's gold signals, each with when it fired, when it's valid until, when the hold ends, and whether it fits the account.
export default function PropSignals({ uid }: { uid: string }) {
  const [cfg, setCfg] = useState<Cfg>(DEFAULT_CFG())
  const [sigs, setSigs] = useState<Sig[]>([])
  const [trades, setTrades] = useState<Trade[]>([])
  const [approvedOnly, setApprovedOnly] = useState(true)
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t) }, [])
  useEffect(() => {
    const load = async () => {
      setCfg(await loadCfg(uid))
      const { data: sg } = await supabase.from('signals').select('id,side,entry,sl,tp1,approved,timeframe,strategy,created_at,bar_time,expires_at,max_hold_min').eq('symbol', 'XAUUSD').gte('created_at', startOfTodayLagos()).order('created_at', { ascending: false }).limit(60)
      setSigs((sg ?? []) as Sig[])
      const { data: tr } = await supabase.from('mt5_trades').select('profit,opened_at,closed_at,status').eq('user_id', uid).order('created_at', { ascending: false }).limit(50)
      setTrades((tr ?? []) as Trade[])
    }
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [uid])
  const cap = capOf(cfg)
  const cooldownOn = (() => {
    const last = trades.filter((t) => t.closed_at).map((t) => new Date(t.closed_at as string).getTime()).sort((a, b) => b - a)[0]
    return last ? last + COOLDOWN_MIN * 60000 > now : false
  })()
  const fit = (s: Sig) => {
    const loss001 = Math.abs(s.entry - s.sl) * cfg.ngn_per_gold_dollar_001
    if (!(loss001 > 0)) return null
    const lot = Math.floor(((0.01 * cap) / loss001) * 100 + 1e-9) / 100
    if (lot < 0.01) return { ok: false as const, minRisk: loss001 }
    return { ok: true as const, lot, risk: (lot / 0.01) * loss001 }
  }
  const shown = sigs.filter((s) => !approvedOnly || s.approved === true)
  return (
    <div className="card">
      <div className="row"><h3 style={{ margin: 0 }}>Prop signals · gold today</h3>
        <button className="btn sm" onClick={() => setApprovedOnly(!approvedOnly)}>{approvedOnly ? 'Approved only' : 'All signals'}</button></div>
      <p className="mu" style={{ marginTop: 6 }}>Times are Lagos time. Each signal shows when it fired, how long it stays valid, and when its hold ends.{cooldownOn ? ' You are in the 3-minute cooldown now.' : ''}</p>
      {shown.length === 0 && <p className="mu" style={{ marginTop: 10 }}>No gold signals today{approvedOnly ? ' that passed the test' : ''}.</p>}
      {shown.map((s) => {
        const f = fit(s)
        const fired = s.bar_time ?? s.created_at
        const holdEnd = s.max_hold_min ? new Date(new Date(s.created_at).getTime() + s.max_hold_min * 60000).toISOString() : null
        const ended = s.expires_at ? new Date(s.expires_at).getTime() < now : false
        return (
          <div key={s.id} className="hist" style={{ paddingTop: 12 }}>
            <div className="row">
              <b>{s.side.toUpperCase()} XAUUSD</b>
              <span className="mu">{s.timeframe ?? ''}{s.strategy ? ` · ${s.strategy.replace(/_/g, ' ')}` : ''}</span>
              <span className={`chip ${s.approved ? 'ok' : 'mu'}`}>{s.approved ? 'approved' : 'untested'}</span>
            </div>
            <div className="mu" style={{ marginTop: 4 }}>
              Fired {lagosDate(fired)} {lagosTime(fired)}
              {s.expires_at && <> · Valid until {lagosTime(s.expires_at)}{ended ? ' (ended)' : ''}</>}
              {holdEnd && <> · Hold until {lagosTime(holdEnd)}</>}
            </div>
            <div className="mu">Entry <b>{s.entry}</b> · Stop <b>{s.sl}</b> · Target <b>{s.tp1 ?? '-'}</b></div>
            {f && f.ok && <div className="sizeline">Trade <b>{f.lot.toFixed(2)} lots</b> · risks {naira(f.risk)} of {naira(cap)} cap</div>}
            {f && !f.ok && <div className="warn">Skip: the stop costs {naira(f.minRisk)} at 0.01 lots, above the {naira(cap)} cap.</div>}
          </div>
        )
      })}
    </div>
  )
}
