import { useEffect, useState } from 'react'

type Row = { pair: string; technical_bias?: string; if_beats_forecast?: string; if_misses_forecast?: string; resistance?: number; support?: number; note?: string }
type Plan = { event?: string; release_time_utc?: string; no_trade_until_utc?: string; pairs?: Row[]; disclaimer?: string }

const tone = (d?: string) => (d === 'UP' ? 'ok' : d === 'DOWN' ? 'neg' : 'mu')

// Pre-release plan for the next USD release: what each pair is likely to do if the figure beats or misses.
export default function NewsPlan({ eventTitle }: { eventTitle: string }) {
  const [plan, setPlan] = useState<Plan | null>(null)
  useEffect(() => {
    fetch('/signals/news_plan.json', { cache: 'no-store' }).then((r) => r.json()).then(setPlan).catch(() => setPlan(null))
  }, [])
  if (!plan || !plan.pairs || plan.event !== eventTitle) return null
  return (
    <div style={{ marginTop: 12 }}>
      <div className="mu" style={{ fontWeight: 600 }}>Pre-release plan (not an entry)</div>
      <div className="mu" style={{ marginTop: 4 }}>
        No trades until {plan.no_trade_until_utc ? new Date(plan.no_trade_until_utc).toLocaleTimeString('en-US', { timeZone: 'Africa/Lagos', hour: 'numeric', minute: '2-digit', hour12: true }) : '-'} Lagos time.
      </div>
      {plan.pairs.map((r, i) => (
        <div key={i} className="mu" style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(124,92,255,0.2)' }}>
          <b>{r.pair}</b>{r.note ? ` · ${r.note}` : ''}
          {!r.note && (
            <>
              {' '}· now <span className={tone(r.technical_bias)}>{r.technical_bias?.toLowerCase()}</span>
              <br />Beats forecast: <span className={tone(r.if_beats_forecast)}>{r.if_beats_forecast?.toLowerCase()}</span> · Misses: <span className={tone(r.if_misses_forecast)}>{r.if_misses_forecast?.toLowerCase()}</span>
              <br />Range: support {r.support} · resistance {r.resistance}
            </>
          )}
        </div>
      ))}
      {plan.disclaimer && <p className="mu" style={{ fontSize: 11, marginTop: 8 }}>{plan.disclaimer}</p>}
    </div>
  )
}
