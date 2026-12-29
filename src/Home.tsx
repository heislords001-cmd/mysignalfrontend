import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import AccountSize from './AccountSize'
import DailyPlan from './DailyPlan'
import NewsAlerts from './NewsAlerts'
import { todayLagos } from './daily'
import type { DailyPlan as Plan } from './daily'
import { Icon, Locked, SignalCard, ago, isExpired } from './ui'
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
  const approvedToday = t.filter((s) => s.approved !== false).length
  const watchToday = t.filter((s) => s.approved === false).length
  const buyToday = t.filter((s) => s.approved !== false && s.side === 'buy').length
  const sellToday = t.filter((s) => s.approved !== false && s.side === 'sell').length
  const receivingWord = mine === undefined ? 'Checking' : mine ? 'Receiving' : 'Not receiving'
  return (
    <div className="fx-stack">
      <section className={`fx-scanner fx-scanner-${scannerState}`} aria-label="Scanner status">
        <div className="fx-scanner-top">
          <span className={`fx-live-dot ${mine && scannerState === 'running' ? 'on' : ''}`} aria-hidden="true" />
          <span className="fx-scanner-state">{receivingWord}</span>
          <span className="fx-scanner-session">07:00-21:00 UTC</span>
        </div>
        <p className="fx-scanner-sub">
          {mine === undefined ? 'Checking your signals.' : mine ? 'You are receiving signals.' : 'You are not receiving signals.'}
          {' '}{scannerLabel.replace('Scanner: ', 'Scanner ')}.
          {bot?.heartbeat ? ` Last heartbeat ${ago(bot.heartbeat)}.` : ''}
        </p>
        <div className="fx-scanner-meta">
          <span>Approved signals publish Monday to Friday, max 10 a day</span>
          <span>Watch lane max 10 a day, never auto-traded</span>
        </div>
        {mine !== undefined && (
          <button className={`btn fx-btn-lg fx-scanner-btn ${mine ? 'stop' : 'start'}`} onClick={toggle} disabled={busy || (!mine && !todayOk)}>
            <Icon n={mine ? 'stop' : 'play'} />{mine ? 'Stop receiving' : 'Start receiving'}
          </button>
        )}
        {!mine && mine !== undefined && !todayOk && <p className="fx-scanner-hint">Set today&apos;s plan below first, then start receiving.</p>}
        {err && <p className="err">{err}</p>}
      </section>

      <section className="fx-today" aria-label="Today">
        <div className="fx-today-head"><h2>Today</h2><span className="mu">approved lane counts first</span></div>
        <div className="fx-today-strip">
          <div className="fx-today-cell"><span>Approved</span><b>{approvedToday}</b></div>
          <div className="fx-today-cell fx-today-watch"><span>Watch</span><b>{watchToday}</b></div>
          <div className="fx-today-cell fx-today-buy"><span>Buy</span><b>{buyToday}</b></div>
          <div className="fx-today-cell fx-today-sell"><span>Sell</span><b>{sellToday}</b></div>
        </div>
      </section>

      <NewsAlerts />

      <section className="fx-module" aria-label="Account and risk">
        <div className="fx-module-head"><h2>Account and risk</h2>{todayOk && plan && <span className="fx-module-tag">Plan set for today</span>}</div>
        {account === null && <AccountSize uid={uid} current={null} onSaved={(n) => setAccount(n)} />}
        {account && !editing && (
          <div className="fx-account">
            <div className="fx-account-main">
              <span className="fx-account-label">Account</span>
              <b className="fx-account-amount">${account.toLocaleString('en-US')}</b>
              <span className="fx-account-risk">Risk {Math.min(todayOk && plan ? plan.risk_pct : 1, 2)}% per trade, ${(account * Math.min(todayOk && plan ? plan.risk_pct : 1, 2) / 100).toFixed(2)} a trade{todayOk && plan && plan.risk_pct > 2 ? ' (your saved plan was above the 2% cap, so sizing uses 2%)' : ''}</span>
              {todayOk && plan && <span className="fx-account-risk">Lot cap today: {plan.lot} lots</span>}
            </div>
            <div className="fx-account-actions">
              <button className="btn sm" onClick={() => setEditingPlan(!editingPlan)}>{editingPlan ? 'Close plan' : "Edit today's plan"}</button>
              <button className="btn sm" onClick={() => setEditing(true)}>Change account</button>
            </div>
          </div>
        )}
        {editing && account && <AccountSize uid={uid} current={account} onSaved={(n) => { setAccount(n); setEditing(false) }} onClose={() => setEditing(false)} />}
        {account && (!todayOk || editingPlan) && <DailyPlan uid={uid} account={account} initial={todayOk ? plan ?? undefined : undefined} onSaved={(p) => { setPlan(p); setEditingPlan(false) }} />}
        {account === undefined && <p className="mu">Loading your account.</p>}
      </section>

      {admin && bot && (
        <section className="fx-module fx-gate" aria-label="Signal gate">
          <div className="fx-module-head"><h2>Signal gate</h2><span className="fx-module-tag">Admin</span></div>
          <div className="fx-ledger">
            <div className="fx-ledger-row"><span>Strategies passed</span><b>{bot.approved ?? '-'} of {bot.combos ?? '-'}</b></div>
            <div className="fx-ledger-row"><span>Signals today</span><b>{approvedToday} approved · {watchToday} watch</b></div>
            <div className="fx-ledger-row"><span>Approved today</span><b>{t.filter((s) => s.approved === true).length} of 10 max</b></div>
            {Object.keys(gate).length > 0 && <div className="fx-ledger-row"><span>Cleared probation / suspended</span><b>{Object.values(gate).filter((g) => !g.suspended && (g.streak ?? 0) >= 1).length} / {Object.values(gate).filter((g) => g.suspended).length}</b></div>}
          </div>
          <p className="mu">Approved signals publish 07:00-21:00 UTC only, max 10 a day, 1 open per pair. The cap is a discipline ceiling, not a quota: only quality signals drop. News does not block signals: high-impact events show as a warning only. Untested watch setups publish under the same hours, max 10 a day, 1 open per pair, clearly marked and never auto-traded.</p>
          {bot.last_error && <p className="err">Last error: {bot.last_error}</p>}
        </section>
      )}

      {bot?.running && <EquityChart uid={uid} />}

      <nav className="fx-quick" aria-label="Quick actions">
        <button className="fx-quick-row" onClick={goResults}><span><b>Results</b><small>Live, open and closed signals with outcomes</small></span><span className="fx-chev" aria-hidden="true">›</span></button>
        <button className="fx-quick-row" onClick={goJournal}><span><b>Journal</b><small>Lessons and practice in Profile</small></span><span className="fx-chev" aria-hidden="true">›</span></button>
      </nav>

      <section className="fx-feed" aria-label="Latest signals">
        <div className="fx-feed-head">
          <h2>Latest signals</h2>
          <span className="mu">{fresh.length} fresh</span>
        </div>
        {sigs.length === 0 && (
          <div className="fx-empty">
            <b>No signals yet</b>
            <p>They appear here when an approved strategy finds a setup in session hours.</p>
          </div>
        )}
        {mine && !todayOk && sigs.length > 0 && <p className="mu">Enter today&apos;s lot size and risk above to see your signals.</p>}
        {mine && todayOk && <div className="seg-row fx-feed-filters"><button className={`seg ${!homeGoldOnly ? 'on' : ''}`} onClick={() => setHomeGoldOnly(false)}>All pairs</button><button className={`seg ${homeGoldOnly ? 'on' : ''}`} onClick={() => setHomeGoldOnly(true)}>Gold only</button><button className={`seg ${showUntested ? 'on' : ''}`} onClick={() => setShowUntested(!showUntested)}>{showUntested ? 'Hide untested watch' : `Show untested watch (${untestedCount})`}</button></div>}
        {mine && todayOk && !showUntested && <p className="mu">Only approved signals are shown. {untestedCount} untested watch signal{untestedCount === 1 ? '' : 's'} hidden. Watch means not approved, do not auto-trade.</p>}
        {mine && todayOk ? <>
          {fresh.length === 0 && sigs.length > 0 && (
            <div className="fx-empty">
              <b>No fresh tested signals right now</b>
              <p>The scanner is watching. The next approved setup in session hours lands here first.</p>
            </div>
          )}
          <div className="cards">{fresh.slice(0, 8).map((s) => <SignalCard key={s.id} s={s} account={account ?? undefined} plan={plan ?? undefined} />)}</div>
          {stale.length > 0 && <><h3 className="fx-feed-sub">Expired</h3><div className="cards">{stale.slice(0, 8).map((s) => <SignalCard key={s.id} s={s} account={account ?? undefined} plan={plan ?? undefined} />)}</div></>}
        </> : !mine && sigs.length > 0 ? (
          <div className="fx-empty">
            <b>Signals are off for your account</b>
            <p>Press Start receiving at the top to get them.</p>
          </div>
        ) : null}
      </section>
    </div>
  )
}
