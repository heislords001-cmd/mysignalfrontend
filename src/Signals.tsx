import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { Locked, SignalCard, STRAT, ago } from './ui'
import type { Signal, StratStat } from './types'

type Tab = 'live' | 'open' | 'closed'
const isLive = (s: Signal) => !s.outcome && !!s.expires_at && new Date(s.expires_at).getTime() > Date.now()
const IN: Record<Tab, (s: Signal) => boolean> = { live: isLive, open: (s) => !s.outcome && !isLive(s), closed: (s) => !!s.outcome }

export default function Signals({ access, goPlan }: { access: boolean; goPlan: () => void }) {
  const [sigs, setSigs] = useState<Signal[]>([])
  const [stats, setStats] = useState<StratStat[]>([])
  const [tab, setTab] = useState<Tab>('live')
  const [tf, setTf] = useState('all')
  const [info, setInfo] = useState(false)
  const [showUntested, setShowUntested] = useState(false)
  const [gate, setGate] = useState<Record<string, { streak?: number; suspended?: boolean }>>({})
  useEffect(() => {
    if (!access) return
    const load = () => supabase.from('signals').select('*').order('created_at', { ascending: false }).limit(200).then(({ data }) => data && setSigs(data as Signal[]))
    load()
    supabase.from('strategy_stats').select('*').order('pf', { ascending: false }).then(({ data }) => data && setStats(data as StratStat[]))
    supabase.from('settings').select('data').eq('id', 1).maybeSingle().then(({ data }) => {
      const g = (data?.data as Record<string, unknown> | undefined)?.signal_gate
      if (g && typeof g === 'object') setGate(g as typeof gate)
    })
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [access])
  if (!access) return <Locked go={goPlan} />

  const byTf = sigs.filter((s) => (tf === 'all' || s.timeframe === tf) && (showUntested || s.approved !== false))
  const list = byTf.filter(IN[tab])
  const live = sigs.filter(isLive).length
  const approved = stats.filter((s) => s.enabled)
  const closedAll = sigs.filter((s) => s.outcome && s.result_r != null)
  const tally = (list: Signal[]) => {
    const wins = list.filter((s) => s.outcome === 'tp').length
    const netR = list.reduce((a, s) => a + (s.result_r ?? 0), 0)
    return { n: list.length, wins, rate: list.length ? Math.round((wins / list.length) * 100) : 0, netR }
  }
  const group = (key: (s: Signal) => string) => {
    const m = new Map<string, Signal[]>()
    for (const s of closedAll) m.set(key(s), [...(m.get(key(s)) ?? []), s])
    return [...m.entries()].map(([k, list]) => ({ k, ...tally(list) })).sort((a, b) => b.n - a.n)
  }
  const byPair = group((s) => s.symbol)
  const byStrat = group((s) => s.strategy ?? 'unknown')
  const testedClosed = tally(closedAll.filter((s) => s.approved === true))
  const untestedClosed = tally(closedAll.filter((s) => s.approved === false))
  const fmtR = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}R`
  const empty = { live: 'No live signals right now. New ones appear when a setup forms.', open: 'Nothing open.', closed: 'No finished signals yet. Results appear once signals hit their target or stop.' }
  const emptyTitle = { live: 'No live signals right now', open: 'Nothing open', closed: 'No finished signals yet' }
  return (
    <div className="fx-stack fx-signals">
      <div className="fx-page-head">
        <h1>Signals</h1>
        <div className="fx-page-head-meta"><b>{live}</b><span>live now</span></div>
      </div>
      <div className="fx-filterbar">
        <div className="seg2">
          {(['live', 'open', 'closed'] as Tab[]).map((k) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{k === 'live' ? 'Live' : k === 'open' ? 'Open/Expired' : 'Closed'} ({byTf.filter(IN[k]).length})</button>)}
        </div>
        <div className="fx-filter-row">
          {['all', 'M5', 'M15', 'H1'].map((k) => <button key={k} className={`fx-chip-btn ${tf === k ? 'on' : ''}`} onClick={() => setTf(k)}>{k === 'all' ? 'All timeframes' : k}</button>)}
        </div>
      </div>
      <button className={`fx-watch-toggle ${showUntested ? 'on' : ''}`} onClick={() => setShowUntested(!showUntested)} aria-pressed={showUntested}>
        <span>{showUntested ? 'Untested watch shown' : 'Show untested watch'}</span>
        <small>{showUntested ? 'Tap to hide. Watch is not approved, do not auto-trade.' : 'Not approved setups, for watching and measuring only.'}</small>
      </button>
      {!showUntested && <p className="mu fx-filter-note">Untested watch signals are hidden. Only approved strategies are shown. Watch means not approved, do not auto-trade.</p>}
      <div className="cards">
        {list.length === 0 && (
          <div className="fx-empty fx-empty-lg">
            <b>{emptyTitle[tab]}</b>
            <p>{empty[tab]}</p>
            {tf !== 'all' && <button className="btn sm" onClick={() => setTf('all')}>Show all timeframes</button>}
          </div>
        )}
        {list.map((s) => <SignalCard key={s.id} s={s} />)}
      </div>
      <section className="fx-module">
        <div className="fx-module-head"><h2>Signal results</h2><span className="fx-module-tag">Closed only</span></div>
        {closedAll.length === 0 ? <p className="mu" style={{ margin: 0 }}>No closed signals with a recorded result yet. Results appear once signals hit take profit, stop loss or expiry and the scanner records the outcome.</p> : <>
          <div className="fx-ledger">
            <div className="fx-ledger-row"><span>Tested signals closed</span><b>{testedClosed.n}{testedClosed.n ? ` · ${testedClosed.rate}% wins · ${fmtR(testedClosed.netR)}` : ''}</b></div>
            <div className="fx-ledger-row"><span>Untested watch closed</span><b>{untestedClosed.n}{untestedClosed.n ? ` · ${untestedClosed.rate}% wins · ${fmtR(untestedClosed.netR)}` : ''}</b></div>
          </div>
          <p className="mu">Net is in R, the risk multiple per signal. Pips are not stored, so they are not shown. Tested and untested are kept apart on purpose.</p>
          {byPair.length > 0 && <><h3 className="ml">By pair</h3><div className="fx-table-wrap"><table><tbody><tr><th>Pair</th><th>Closed</th><th>Wins</th><th>Net</th></tr>
            {byPair.map((g) => <tr key={g.k}><td>{g.k}</td><td>{g.n}</td><td>{g.rate}%</td><td>{fmtR(g.netR)}</td></tr>)}</tbody></table></div></>}
          {byStrat.length > 0 && <><h3 className="ml">By strategy</h3><div className="fx-table-wrap"><table><tbody><tr><th>Strategy</th><th>Closed</th><th>Wins</th><th>Net</th></tr>
            {byStrat.map((g) => <tr key={g.k}><td>{STRAT[g.k] ?? g.k}</td><td>{g.n}</td><td>{g.rate}%</td><td>{fmtR(g.netR)}</td></tr>)}</tbody></table></div></>}
        </>}
      </section>
      <section className="fx-module">
        <div className="row"><h2 style={{ margin: 0 }}>How signals are picked</h2><button className="btn sm" onClick={() => setInfo(!info)}>{info ? 'Hide' : 'Show'}</button></div>
        {info && <>
          <p className="mu">The bot checks every candle close, Monday to Friday, on three timeframes: M5, M15 and H1. Each one has a bigger trend above it (H1, H4 and D1) that must agree.</p>
          <p className="mu"><b>Trend pullback:</b> the bigger trend is up (or down), price dips back to its 50-period average, and a candle closes back in the trend direction.</p>
          <p className="mu"><b>Structure retest:</b> price breaks the last swing high (or low), comes back to retest that level, and holds it.</p>
          <p className="mu">Every day the bot backtests each strategy on each pair and timeframe, on data it was not tuned on. A combination must pass the daily rating test (probation) before it may publish, and it is suspended if its live results turn poor. Approved signals publish 07:00-21:00 UTC, max 10 a day, 1 open per pair. The cap is a discipline ceiling, not a quota: only signals that pass the quality gate drop, even if that is fewer. News never blocks a signal; high-impact events are a warning only. Setups from combinations that have not passed publish in the untested watch lane instead: same hours, deduped, max 10 a day and 1 open per pair, tracked to outcome so their quality can be judged, never auto-traded. Past results do not promise future ones.</p>
          <h3 className="ml">Approved right now</h3>
          {approved.length === 0 ? <p className="mu">No combination has passed yet, so no signals are being sent.</p> :
            <div className="fx-table-wrap"><table><tbody><tr><th>Pair</th><th>Time</th><th>Strategy</th><th>Wins</th><th>PF</th></tr>
              {approved.map((s) => <tr key={`${s.symbol}${s.timeframe}${s.strategy}`}><td>{s.symbol}</td><td>{s.timeframe}</td><td>{STRAT[s.strategy] ?? s.strategy}</td><td>{Math.round(s.win_rate * 100)}%</td><td>{s.pf}</td></tr>)}</tbody></table></div>}
          {stats[0] && <p className="mu">{approved.length} of {stats.length} combinations approved. Last tested {ago(stats.reduce((m, s) => (s.updated_at > m ? s.updated_at : m), stats[0].updated_at))}.</p>}
          {Object.keys(gate).length > 0 && <p className="mu">Probation gate: {Object.values(gate).filter((g) => !g.suspended && (g.streak ?? 0) >= 1).length} cleared, {Object.values(gate).filter((g) => g.suspended).length} suspended.</p>}
        </>}
      </section>
    </div>
  )
}
