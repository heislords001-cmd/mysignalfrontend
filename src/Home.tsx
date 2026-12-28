import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import AccountSize from './AccountSize'
import DailyPlan from './DailyPlan'
import NewsAlerts from './NewsAlerts'
import { todayLagos } from './daily'
import type { DailyPlan as Plan } from './daily'
import { Icon, Locked, SignalCard, isExpired } from './ui'
import type { ScannerState, Signal } from './types'
import { EquityChart } from './Bot'

export default function Home({ uid, admin, access, goPlan, goResults, goJournal }: { uid: string; admin: boolean; access: boolean; goPlan: () => void; goResults?: () => void; goJournal?: () => void }) {
  const [bot, setBot] = useState<ScannerState | null>(null)
  const [sigs, setSigs] = useState<Signal[]>([])
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    if (!access) return
    const [b, s] = await Promise.all([
      supabase.from('scanner_state').select('*').eq('id', 1).maybeSingle(),
      supabase.from('signals').select('*').order('created_at', { ascending: false }).limit(50),
    ])
    if (b.data) setBot(b.data as ScannerState)
    if (s.data) setSigs(s.data as Signal[])
  }, [access])
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t) }, [load])

  const [busy, setBusy] = useState(false)
  const [mine, setMine] = useState<boolean | undefined>(undefined)
  const [account, setAccount] = useState<number | null | undefined>(undefined)
  const [editing, setEditing] = useState(false)
  const [homeGoldOnly, setHomeGoldOnly] = useState(false)
  const [showUntested, setShowUntested] = useState(false)   // quality gate: untested hidden until asked for
  const [editingPlan, setEditingPlan] = useState(false)
  const [gate, setGate] = useState<Record<string, { streak?: number; suspended?: boolean }>>({})
  useEffect(() => {
    supabase.from('settings').select('data').eq('id', 1).maybeSingle().then(({ data }) => {
      const g = (data?.data as Record<string, unknown> | undefined)?.signal_gate
      if (g && typeof g === 'object') setGate(g as typeof gate)
    })
  }, [])
  const [plan, setPlan] = useState<Plan | null>(null)
  const todayOk = !!plan && plan.date === todayLagos()
  useEffect(() => {
    supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle().then(({ data }) => {
      const d = (data?.data ?? {}) as Record<string, unknown>
      setMine(d.signals_on === true)
      setAccount(typeof d.account_usd === 'number' ? d.account_usd : null)
    })
  }, [uid, busy])
  // today's plan, read from its own table (one row per member per day)
  useEffect(() => {
    supabase.from('daily_plans').select('plan_date,lot,risk_pct').eq('user_id', uid).eq('plan_date', todayLagos()).maybeSingle().then(({ data }) => {
      setPlan(data ? { date: String(data.plan_date), lot: Number(data.lot), risk_pct: Number(data.risk_pct) } : null)
    })
  }, [uid])
  const toggle = async () => {
    setBusy(true); setErr('')
    const { data } = await supabase.auth.getSession()
    const action = mine ? 'receive_off' : 'receive_on'
    const res = await fetch('/api/scanner-control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
      body: JSON.stringify({ action }),
    })
    const out = (await res.json().catch(() => ({}))) as { error?: string; note?: string }
    setBusy(false)
    if (!res.ok) setErr(out.error ?? `Could not ${action} the scanner (status ${res.status}).`)
    else if (out.note) setErr(out.note)
    load()
  }
  if (!access) return <Locked go={goPlan} />
  const today = new Date().toISOString().slice(0, 10)
  const t = sigs.filter((s) => s.created_at.startsWith(today))
  const online = !!bot?.heartbeat && Date.now() - new Date(bot.heartbeat).getTime() < 1200000
  // One state value drives every label and the button, so they cannot contradict each other.
  // The button only switches this member's receiving on or off; it never starts or stops the shared scanner.
  const scannerState = !bot ? 'loading' : bot.running && online ? 'running' : bot.running ? 'no-heartbeat' : 'off'
  const scannerLabel = { loading: 'Scanner: checking', running: 'Scanner: running', 'no-heartbeat': 'Scanner: on, no recent heartbeat', off: 'Scanner: off' }[scannerState]
  const sorted = [...sigs].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
  const visible = sorted.filter((s) => (!homeGoldOnly || s.symbol === 'XAUUSD') && (showUntested || s.approved !== false))
  const fresh = visible.filter((s) => !isExpired(s))
  const stale = visible.filter((s) => isExpired(s))
  const untestedCount = sorted.filter((s) => s.approved === false).length
  return (
    <>
      <NewsAlerts />
      {account === null && <AccountSize uid={uid} current={null} onSaved={(n) => setAccount(n)} />}
      {account && !editing && (
        <div className="acct-chip">
          <span>Account <b>${account.toLocaleString('en-US')}</b> · risk {Math.min(todayOk && plan ? plan.risk_pct : 1, 2)}% per trade (${(account * Math.min(todayOk && plan ? plan.risk_pct : 1, 2) / 100).toFixed(2)}){todayOk && plan && plan.risk_pct > 2 ? ' (your saved plan was above the 2% cap, so sizing uses 2%)' : ''}</span>
          <span style={{ display: 'flex', gap: 6 }}><button className="btn sm" onClick={() => setEditingPlan(!editingPlan)}>{editingPlan ? 'Close plan' : "Edit today's plan"}</button><button className="btn sm" onClick={() => setEditing(true)}>Change</button></span>
        </div>
      )}
      {editing && account && <AccountSize uid={uid} current={account} onSaved={(n) => { setAccount(n); setEditing(false) }} onClose={() => setEditing(false)} />}
      {account && (!todayOk || editingPlan) && <DailyPlan uid={uid} account={account} initial={todayOk ? plan ?? undefined : undefined} onSaved={(p) => { setPlan(p); setEditingPlan(false) }} />}
      <div className="card">
        <div className="row">
          <div>
            <b><span className={`dot ${mine ? '' : 'off'}`} />{mine === undefined ? 'Checking your signals' : mine ? 'You: receiving signals' : 'You: not receiving signals'}</b>
            <div className="mu">{scannerLabel}</div>
          </div>
          {mine !== undefined && (
            <button className={`btn ${mine ? 'stop' : 'start'}`} onClick={toggle} disabled={busy || (!mine && !todayOk)}>
              <Icon n={mine ? 'stop' : 'play'} />{mine ? 'Stop receiving' : 'Start receiving'}
            </button>
          )}
        </div>
        {admin && bot && (
          <div className="ml">
            <div className="row"><span className="mu">Strategies passed</span><b>{bot.approved ?? '-'} of {bot.combos ?? '-'}</b></div>
            <div className="row" style={{ marginTop: 6 }}><span className="mu">Signals today</span><b>{t.filter((s) => s.approved !== false).length} approved · {t.filter((s) => s.approved === false).length} watch</b></div>
            <div className="row" style={{ marginTop: 6 }}><span className="mu">Approved today</span><b>{t.filter((s) => s.approved === true).length} of 3 max</b></div>
            {Object.keys(gate).length > 0 && <div className="row" style={{ marginTop: 6 }}><span className="mu">Cleared probation / suspended</span><b>{Object.values(gate).filter((g) => !g.suspended && (g.streak ?? 0) >= 1).length} / {Object.values(gate).filter((g) => g.suspended).length}</b></div>}
            <p className="mu">Approved signals publish 07:00-17:00 UTC only, max 3 a day, 1 open per pair, and pause around high-impact news. Untested watch setups publish under the same hours and news pause, max 10 a day, 1 open per pair, clearly marked and never auto-traded.</p>
          </div>
        )}
        {bot?.last_error && admin && <p className="err">Last error: {bot.last_error}</p>}
        {err && <p className="err">{err}</p>}
      </div>
      <div className="stats">
        <div className="stat"><span className="mu">Approved today</span><b>{t.filter((s) => s.approved !== false).length}</b></div>
        <div className="stat"><span className="mu">Buy</span><b>{t.filter((s) => s.approved !== false && s.side === 'buy').length}</b></div>
        <div className="stat"><span className="mu">Sell</span><b>{t.filter((s) => s.approved !== false && s.side === 'sell').length}</b></div>
      </div>
      {bot?.running && <EquityChart uid={uid} />}
      <div className="seg-row"><button className="seg" onClick={goResults}>Results</button><button className="seg" onClick={goJournal}>Journal</button></div>
      <div className="card"><h2>Latest signals</h2>
        {sigs.length === 0 && <p className="mu">No signals yet. They appear when an approved strategy finds a setup.</p>}
        {mine && !todayOk && <p className="mu">Enter today's lot size and risk above to see your signals.</p>}
        {mine && todayOk && <div className="seg-row"><button className={`seg ${!homeGoldOnly ? 'on' : ''}`} onClick={() => setHomeGoldOnly(false)}>All pairs</button><button className={`seg ${homeGoldOnly ? 'on' : ''}`} onClick={() => setHomeGoldOnly(true)}>Gold only</button><button className={`seg ${showUntested ? 'on' : ''}`} onClick={() => setShowUntested(!showUntested)}>{showUntested ? 'Hide untested watch' : `Show untested watch (${untestedCount})`}</button></div>}
        {mine && todayOk && !showUntested && <p className="mu">Only approved signals are shown. {untestedCount} untested watch signal{untestedCount === 1 ? '' : 's'} hidden. Watch means not approved, do not auto-trade.</p>}
        {mine && todayOk ? <>
          {fresh.length === 0 && <p className="mu">No fresh tested signals right now.</p>}
          <div className="cards">{fresh.slice(0, 8).map((s) => <SignalCard key={s.id} s={s} account={account ?? undefined} plan={plan ?? undefined} />)}</div>
          {stale.length > 0 && <><h3 style={{ marginTop: 14 }}>Expired</h3><div className="cards">{stale.slice(0, 8).map((s) => <SignalCard key={s.id} s={s} account={account ?? undefined} plan={plan ?? undefined} />)}</div></>}
        </> : !mine ? <p className="mu">Signals are off for your account. Press Start receiving to get them.</p> : null}
      </div>
    </>
  )
}
