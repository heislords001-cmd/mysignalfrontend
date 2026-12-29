import { useState } from 'react'
import { supabase } from './supabase'
import { todayLagos } from './daily'
import type { DailyPlan as Plan } from './daily'

export const RISK_OPTIONS = [0.5, 1, 2]   // hard cap: 2% per trade

// The daily discipline step: every day the member states the lot size and the risk they will use. Signals wait for it.
export default function DailyPlan({ uid, account, onSaved, initial }: { uid: string; account: number; onSaved: (p: Plan) => void; initial?: Plan }) {
  const [lot, setLot] = useState(initial ? String(initial.lot) : '0.01')
  const [risk, setRisk] = useState(initial && RISK_OPTIONS.includes(initial.risk_pct) ? initial.risk_pct : 1)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const l = Number(lot)
    if (!Number.isFinite(l) || l < 0.01 || l > 1) { setMsg('Lot size must be between 0.01 and 1.00.'); return }
    if (!RISK_OPTIONS.includes(risk)) { setMsg('Pick a risk from the list.'); return }
    const day = todayLagos()
    const row = { user_id: uid, plan_date: day, lot: Math.round(l * 100) / 100, risk_pct: risk }
    setBusy(true); setMsg(`Saving for account ${uid.slice(0, 8)}...`)
    const { data, error, status } = await supabase.from('daily_plans').upsert(row, { onConflict: 'user_id,plan_date' }).select()
    setBusy(false)
    if (error) { setMsg(`Not saved (account ${uid.slice(0, 8)}, status ${status}): ${error.message}`); return }
    if (!data || data.length === 0) { setMsg(`Not saved: the database returned no row (account ${uid.slice(0, 8)}, status ${status}).`); return }
    setMsg(`Saved for account ${uid.slice(0, 8)}.`)
    onSaved({ date: day, lot: row.lot, risk_pct: risk })
  }
  return (
    <div className="fx-submodule">
      <h3>Today's plan</h3>
      <p className="mu">Before you receive signals today, state the lot size you will use and the risk per trade. This is set again every day.</p>
      <label className="mu" style={{ display: 'block', marginTop: 10 }}>Lot size</label>
      <input type="number" step="0.01" min="0.01" max="1" value={lot} onChange={(e) => setLot(e.target.value)} className="input" />
      <label className="mu" style={{ display: 'block', marginTop: 6 }}>Risk per trade</label>
      <div className="acct-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0,1fr))' }}>
        {RISK_OPTIONS.map((r) => <button key={r} className={`acct-opt ${risk === r ? 'on' : ''}`} onClick={() => setRisk(r)}>{r}%</button>)}
      </div>
      <p className="mu" style={{ marginTop: 8 }}>Risk budget today: <b>${(account * risk / 100).toFixed(2)}</b> on a ${account.toLocaleString('en-US')} account. Risk is capped at 2% per trade.</p>
      {Number(lot) > 0.01 && Number(lot) * 100000 > account * 50 && <p className="warn">That lot size is oversized for a ${account.toLocaleString('en-US')} account. Use 0.01 lots until the account grows.</p>}
      <button className="btn p" style={{ marginTop: 8 }} onClick={save} disabled={busy}>{busy ? 'Saving...' : "Save today's plan"}</button>
      {msg && <p className="mu" style={{ marginTop: 8, color: 'var(--sell)' }}>{msg}</p>}
    </div>
  )
}
