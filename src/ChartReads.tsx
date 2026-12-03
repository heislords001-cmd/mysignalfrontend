import { useEffect, useState } from 'react'

type Read = { pair: string; status: 'READY' | 'WAIT' | 'NO_TRADE'; bias: string; structure_notes: string; poi_zone: string; entry_trigger: string; invalidation_sl: string | null; target_tp: string | null; updated_at: string }

// Admin Home card: the free-tier chart reader's latest reads. Conditional chart analysis, not financial advice.
export default function ChartReads() {
  const [data, setData] = useState<{ disclaimer: string; reads: Read[] } | null>(null)
  useEffect(() => {
    const load = () => fetch('/signals/chart_reads.json', { cache: 'no-store' }).then((r) => r.json()).then(setData).catch(() => setData(null))
    load()
    const t = setInterval(load, 5 * 60000)
    return () => clearInterval(t)
  }, [])
  if (!data) return null
  const tone = (s: string) => (s === 'READY' ? 'ok' : s === 'WAIT' ? 'mu' : 'neg')
  return (
    <div className="card">
      <h3>Chart reads (free-tier reader)</h3>
      <p className="mu" style={{ marginTop: 4 }}>{data.disclaimer}</p>
      {data.reads.length === 0 && <p className="mu" style={{ marginTop: 8 }}>No reads yet.</p>}
      {data.reads.map((r, i) => (
        <div key={i} className="hist" style={{ paddingTop: 10 }}>
          <div className="row"><b>{r.pair.replace('OANDA:', '')}</b><span className={`chip ${tone(r.status)}`}>{r.status}</span><span className="mu">{r.bias.toLowerCase()}</span></div>
          <div className="mu" style={{ marginTop: 4 }}>{r.structure_notes}</div>
          <div className="mu">Watch zone: <b>{r.poi_zone}</b> · Trigger: {r.entry_trigger}</div>
          <div className="mu">Invalidation: <b>{r.invalidation_sl ?? '-'}</b> · Target: <b>{r.target_tp ?? '-'}</b></div>
          <div className="mu" style={{ fontSize: 11 }}>Read {new Date(r.updated_at).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}</div>
        </div>
      ))}
    </div>
  )
}
