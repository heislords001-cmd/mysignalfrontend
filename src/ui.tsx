import { useState, type ReactNode } from 'react'
import type { Signal } from './types'
import { useTheme } from './theme'

export type IconName = 'logo' | 'home' | 'bars' | 'bot' | 'user' | 'play' | 'stop' | 'out' | 'lock' | 'sun' | 'moon' | 'camera' | 'news'
const P: Record<IconName, ReactNode> = {
  news: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M8 9h8M8 13h8M8 17h5" /></>,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  logo: <path d="M3 17l5-6 4 3 8-9M15 5h5v5" />, home: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />, bars: <path d="M5 20V10M12 20V4M19 20v-7" />,
  bot: <path d="M12 3v3M5 7h14v11H5zM9.5 12h.01M14.5 12h.01" />, user: <path d="M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6" />,
  play: <path d="M7 5l12 7-12 7z" />, stop: <rect x="6" y="6" width="12" height="12" rx="1" />, out: <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></>,
}
export const Icon = ({ n }: { n: IconName }) => <i><svg viewBox="0 0 24 24">{P[n]}</svg></i>
export function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
  return <button className="btn sm theme-btn" onClick={toggle} aria-label={label} title={label}><Icon n={theme === 'dark' ? 'sun' : 'moon'} />{theme === 'dark' ? 'Light' : 'Dark'}</button>
}
export const Brand = () => <div className="brand"><span className="mk"><Icon n="logo" /></span>FX Desk</div>

export const ago = (iso: string | null) => {
  if (!iso) return 'never'
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`
}
export const usd = (n: number) => `${n < 0 ? '-' : '+'}$${Math.abs(n).toFixed(2)}`
export const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export const STRAT: Record<string, string> = { trend_pullback: 'Trend pullback', structure_retest: 'Structure retest', ema_cross_scalp: 'EMA cross scalp', fvg_retrace: 'Fair value gap', confluence: 'Confluence', momentum_breakout: 'Momentum breakout' }
const left = (iso: string) => {
  const m = Math.round((new Date(iso).getTime() - Date.now()) / 60000)
  return m <= 0 ? null : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}
export function Locked({ go, title = 'Signals need an active plan', text = 'Get access to see live signals as they appear.', cta = 'Get access' }: { go: () => void; title?: string; text?: string; cta?: string }) {
  return (
    <div className="card lock fx-lock"><span className="fx-lock-icon"><Icon n="lock" /></span><h3>{title}</h3>
      <p className="mu">{text}</p><button className="btn p" onClick={go}>{cta}</button></div>
  )
}


// The text that gets copied: plain lines that paste cleanly anywhere.
export function signalText(s: Signal): string {
  const hm = s.max_hold_min ? Math.floor(s.max_hold_min / 60) : 0, hmin = s.max_hold_min ? s.max_hold_min % 60 : 0
  const hold = s.max_hold_min ? ` · hold up to ${hm}h${hmin ? ` ${hmin}m` : ''}` : ''
  const lines = [
    `${String(s.side).toUpperCase()} ${s.symbol}${s.timeframe ? ` · ${s.timeframe}` : ''}${hold}`,
    `ENTRY: ${s.entry}`,
    `STOP LOSS: ${s.sl ?? '-'}`,
    `TAKE PROFIT 1: ${s.tp1 ?? '-'}`,
  ]
  if (s.tp2 != null) lines.push(`TAKE PROFIT 2: ${s.tp2}`)
  const d = s.delivery
  if (d?.pullback) lines.push(`Expected pullback: ${d.pullback.zone[0]}-${d.pullback.zone[1]} (winning trades typically pull back ${d.pullback.mae_med_r}R, 1 in 4 go ${d.pullback.mae_p75_r}R; ${d.pullback.source})`)
  if (d) lines.push(`Invalidation: ${d.invalidation} · Breakeven: ${d.breakeven.action} (${d.breakeven.price}) · Partials: half at TP1, half at TP2`)
  if (d?.hold.median_min) lines.push(`Typical hold about ${d.hold.median_min}m (3 in 4 done by ${d.hold.p75_min}m, max ${d.hold.max_min}m) · valid ${d.validity_min}m`)
  if (d && d.confluence > 1) lines.push(`Confluence: ${d.confluence} strategies agree`)
  if (d?.news_nearby) lines.push(`News nearby (info only): ${d.news_nearby}`)
  if (s.agreement) lines.push(`Timeframes: ${s.agreement}`)
  if (s.risk_warning) lines.push(`Warning: ${s.risk_warning}`)
  if (s.approved === false) lines.push('Status: untested watch - not approved, do not auto-trade')
  return lines.join('\n')
}

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  const copy = async () => {
    let ok = false
    try {
      await navigator.clipboard.writeText(text)
      ok = true
    } catch {
      // older browsers and some phones block the clipboard API: fall back to a hidden text box
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'; ta.style.opacity = '0'
      document.body.appendChild(ta); ta.select()
      ok = document.execCommand('copy')
      document.body.removeChild(ta)
    }
    if (ok) { setDone(true); setTimeout(() => setDone(false), 1800) }
  }
  return <button className="btn sm copy-btn" onClick={copy} aria-label="Copy signal">{done ? 'Copied' : 'Copy'}</button>
}

export const watTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' WAT'
export const isExpired = (s: Signal) => !s.outcome && !!s.expires_at && new Date(s.expires_at).getTime() <= Date.now()

export function SignalCard({ s, account, plan }: { s: Signal; account?: number; plan?: { lot: number; risk_pct: number } }) {
  const sl = s.sl ?? s.runner_sl, tp1 = s.tp1 ?? s.scalp_tp
  const live = !s.outcome && !!s.expires_at && new Date(s.expires_at).getTime() > Date.now()
  const expired = isExpired(s)
  const r = s.result_r ?? 0
  // One status, derived once: an expired signal never reads OPEN.
  const status = s.outcome === 'tp' ? { c: 'win', t: 'Win' } : s.outcome === 'sl' ? { c: 'loss', t: 'Loss' }
    : s.outcome === 'expired' || expired ? { c: 'open', t: 'Expired' } : live ? { c: 'live', t: 'Live' } : { c: 'open', t: 'Open' }
  const riskDist = sl != null ? Math.abs(s.entry - sl) : 0
  const rr = (tp: number | null | undefined) => tp != null && riskDist > 0 ? Math.abs(tp - s.entry) / riskDist : null
  const rr1 = rr(tp1), rr2 = rr(s.tp2)
  const hold = s.max_hold_min ? `hold ${Math.round(s.max_hold_min / 60)}h` : ''
  const strat = s.strategy ? (STRAT[s.strategy] ?? s.strategy) : ''
  const fmt = (ms: number) => { const m = Math.round(ms / 60000); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` }
  const winMs = s.expires_at && s.created_at ? new Date(s.expires_at).getTime() - new Date(s.created_at).getTime() : 0
  const winTxt = winMs > 0 ? `valid ${fmt(winMs)}` : ''
  const leftTxt = s.expires_at ? (live ? `valid for ${left(s.expires_at)} more` : 'validity ended') : ''
  const meta = [strat, hold, winTxt].filter(Boolean).join(' · ')
  const backtest = s.win_rate != null && s.pf != null ? `${Math.round(s.win_rate * 100)}% wins · PF ${s.pf} · ${s.bt_trades} trades` : ''
  const levels: { k: string; label: string; price: number | string; rr: number | null }[] = [
    { k: 'entry', label: 'Entry', price: s.entry, rr: null },
    { k: 'sl', label: 'Stop loss', price: sl ?? '-', rr: null },
    ...(tp1 != null ? [{ k: 'tp', label: 'Take profit 1', price: tp1, rr: rr1 }] : []),
    ...(s.tp2 != null ? [{ k: 'tp', label: 'Take profit 2', price: s.tp2, rr: rr2 }] : []),
  ]
  const statusText = s.outcome === 'tp' ? 'TP HIT' : s.outcome === 'sl' ? 'STOPPED' : status.t.toUpperCase()
  return (
    <article className={`scard fx-scard fx-proof ${s.side}${s.approved === false ? ' fx-watch' : ''}`} style={expired ? { opacity: 0.55 } : undefined}>
      <div className="fx-proof-top">
        <div><div className="fx-proof-brand">FX DESK</div>
        <div className="fx-proof-sub">Signal delivery{s.timeframe ? ` · ${s.timeframe}` : ''} · {day(s.created_at)}</div></div>
        <CopyButton text={signalText(s)} />
      </div>
      <div className="fx-proof-headrow">
        <div className="fx-proof-sym">{s.symbol}</div>
        <div className="fx-proof-dir">
          <span className={`fx-proof-pill ${s.side}`}>{String(s.side).toUpperCase()}</span>
          <span className="fx-proof-status">{status.c === 'live' && <span className="dot2" />}{statusText}</span>
          {s.outcome && <span className={`fx-proof-result ${r >= 0 ? 'ok' : 'neg'}`}>{r >= 0 ? '+' : ''}{r.toFixed(1)}R</span>}
        </div>
      </div>
      {(meta || s.approved != null) && <div className="fx-proof-meta">{[s.approved === false ? 'Untested watch' : s.approved === true ? 'Passed test' : '', meta].filter(Boolean).join(' · ')}</div>}
      <div className="fx-proof-ledger">
        {levels.map((l) => (
          <div className={`fx-proof-row fx-proof-${l.k}`} key={l.label}>
            <span>{l.label}{l.rr != null && <small>{l.rr.toFixed(2)}R</small>}</span>
            <b>{l.price}</b>
          </div>
        ))}
        {s.outcome && <div className="fx-proof-row"><span>Result</span><b>{r >= 0 ? '+' : ''}{r.toFixed(1)}R</b></div>}
      </div>
      {s.approved === false && <div className="fx-watch-note">Untested watch: not approved, do not auto-trade. For watching and measuring only.</div>}
      {account != null && !s.outcome && <SizeLine s={s} account={account} riskPct={plan ? plan.risk_pct / 100 : undefined} capLot={plan?.lot} />}
      {s.delivery && <DeliveryPlan s={s} />}
      {s.risk_warning && <div className="warn">Warning: {s.risk_warning}</div>}
      {s.agreement && <div className="fx-proof-meta">Timeframes: {s.agreement}</div>}
      {s.ai_note && <div className="note">{s.ai_note}</div>}
      <div className="fx-proof-foot">
        <span>{[leftTxt, backtest].filter(Boolean).join(' · ') || 'Validity not set'}</span>
        <span>{watTime(s.created_at)} · {ago(s.created_at)}</span>
      </div>
    </article>
  )
}

// The lot size and risk for one signal on one account. Mirrors the scanner's dollar maths (account_risk.py).
export function sizing(s: Signal, account: number, riskPct = 0.01, capLot?: number) {
  if (s.sl == null) return null
  const budget = account * riskPct
  const dist = Math.abs(s.entry - s.sl)
  const contract = s.symbol === 'XAUUSD' ? 100 : 100000
  const usdPerUnit = s.symbol.endsWith('USD') ? 1 : s.symbol.startsWith('USD') ? 1 / s.entry : 1
  const perLot = dist * contract * usdPerUnit
  if (!(perLot > 0)) return null
  let lot = Math.floor((budget / perLot) * 100 + 1e-9) / 100   // tiny tolerance so exact sizes are not cut short by rounding
  if (lot < 0.01) return { ok: false as const, minRisk: 0.01 * perLot, budget }
  if (capLot != null && lot > capLot) lot = capLot             // never more than the lot size the member stated today
  return { ok: true as const, lot, risk: lot * perLot, budget }
}

export function SizeLine({ s, account, riskPct, capLot }: { s: Signal; account: number; riskPct?: number; capLot?: number }) {
  const z = sizing(s, account, Math.min(riskPct ?? 0.01, 0.02), capLot)   // risk lock: never size above 2%
  if (!z) return null
  if (!z.ok) return <div className="warn">Too wide for ${account} at the smallest lot: 0.01 lots would risk ${z.minRisk.toFixed(2)} (budget ${z.budget.toFixed(2)}). Skip this one.</div>
  return <div className="sizeline">Your size: <b>{z.lot.toFixed(2)} lots</b> · risks ${z.risk.toFixed(2)} of ${z.budget.toFixed(2)}</div>
}

// Delivery plan (Emmanuel, 2026-12-29): what to expect after entry on THIS trade.
// Pullback zone is measured winning-trade MAE from the combo backtest, not a guess.
export function DeliveryPlan({ s }: { s: Signal }) {
  const d = s.delivery
  if (!d) return null
  const pb = d.pullback
  const rows: { k: string; v: string }[] = []
  if (pb) rows.push({ k: 'Expected pullback', v: `${pb.zone[0]} - ${pb.zone[1]}` })
  rows.push({ k: 'Invalidation', v: String(d.invalidation) })
  rows.push({ k: 'Breakeven', v: `${d.breakeven.price} at +${d.breakeven.trigger_r}R` })
  rows.push({ k: 'Partials', v: 'half TP1 · half TP2' })
  if (d.hold.median_min) rows.push({ k: 'Typical hold', v: `about ${d.hold.median_min}m · 3 in 4 by ${d.hold.p75_min}m` })
  if (d.confluence > 1) rows.push({ k: 'Confluence', v: `${d.confluence} strategies agree` })
  if (d.news_nearby) rows.push({ k: 'News nearby', v: `${d.news_nearby} (info only)` })
  return (
    <details className="fx-delivery">
      <summary className="fx-delivery-head"><span>Delivery plan</span><small>{d.entry_type} entry · valid {d.validity_min}m</small></summary>
      {rows.map((r) => (
        <div className="fx-delivery-row" key={r.k}><span>{r.k}</span><span>{r.v}</span></div>
      ))}
      {pb && <div className="fx-delivery-note">Winning trades typically pull back {pb.mae_med_r}R first, 1 in 4 go {pb.mae_p75_r}R. {pb.source}. Pullback into the zone is normal, invalidation is the stop.</div>}
    </details>
  )
}
