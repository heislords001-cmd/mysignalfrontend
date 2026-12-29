import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import NewsPlan from './NewsPlan'

type Ev = { title: string; currency: string; impact: 'High' | 'Medium'; time: string; forecast: string | null; previous: string | null }
type Feed = { events?: Ev[]; note?: string | null; ok?: boolean }
const BLACKOUT_MIN = 20   // no trades within 20 minutes of a high-impact USD release
const WARN_MIN = 15       // alert the member this long before the release

// Live economic calendar card. Refreshes on its own every minute and counts down to the next high-impact USD release.
export default function NewsAlerts() {
  const [events, setEvents] = useState<Ev[]>([])
  const [feedNote, setFeedNote] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [now, setNow] = useState(Date.now())
  const alerted = useRef<Set<string>>(new Set())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.auth.getSession()
      const res = await fetch('/api/news', { headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } })
      const j = (await res.json().catch(() => ({}))) as Feed
      setEvents(j.events ?? [])
      setFeedNote(j.note ?? (res.ok ? null : `The site could not load the calendar (${res.status}). Sign in again.`))
      setLoaded(true)
    }
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [])

  const next = events.find((e) => e.currency === 'USD' && e.impact === 'High' && new Date(e.time).getTime() > now - BLACKOUT_MIN * 60000)
  useEffect(() => {
    if (!next) return
    const mins = (new Date(next.time).getTime() - now) / 60000
    if (mins <= WARN_MIN && mins > -BLACKOUT_MIN && !alerted.current.has(next.time + next.title)) {
      alerted.current.add(next.time + next.title)
      if ('Notification' in window && Notification.permission === 'granted') new Notification(`${next.title} in ${Math.max(0, Math.round(mins))} min`, { body: 'High-impact USD news. No trades in the 20 minutes around it.' })
    }
  }, [now, next])

  if (!next) {
    const upcoming = events.filter((e) => new Date(e.time).getTime() > now).slice(0, 5)
    const recent = events.filter((e) => e.currency === 'USD' && e.impact === 'High' && new Date(e.time).getTime() <= now).slice(-3).reverse()
    return (
      <div className="fx-module news-card fx-newsalerts">
        <h3>Economic calendar</h3>
        {!loaded && <p className="mu" style={{ marginTop: 6 }}>Loading the calendar...</p>}
        {loaded && upcoming.length === 0 && (
          <p className="mu" style={{ marginTop: 6 }}>
            No upcoming releases in the feed. The free feed covers the current week only, and the next week usually appears around Sunday.
          </p>
        )}
        {upcoming.map((e, i) => (
          <div key={i} className="mu" style={{ marginTop: 6 }}>
            <b>{e.currency}</b> {e.title} · {new Date(e.time).toLocaleString('en-US', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })} · {e.impact}
          </div>
        ))}
        {recent.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <div className="mu" style={{ fontWeight: 600 }}>Recent USD releases (move gold)</div>
            {recent.map((e, i) => (
              <div key={i} className="mu" style={{ marginTop: 6 }}>
                <b>{e.title}</b> · {new Date(e.time).toLocaleString('en-US', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}
                <br />Actual <b>{(e as Ev & { actual?: string | null }).actual ?? 'not out yet'}</b> · Forecast <b>{e.forecast ?? '-'}</b> · Previous <b>{e.previous ?? '-'}</b>
              </div>
            ))}
          </div>
        )}
        {feedNote && <p className="neg" style={{ marginTop: 8 }}>{feedNote}</p>}
      </div>
    )
  }

  const target = new Date(next.time).getTime()
  const diff = target - now
  const live = diff <= 0
  const minsAbs = Math.abs(diff) / 60000
  const inBlackout = minsAbs <= BLACKOUT_MIN
  const fmt = (ms: number) => {
    const s = Math.floor(Math.abs(ms) / 1000)
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
    return `${h ? h + 'h ' : ''}${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`
  }
  const askPermission = () => { if ('Notification' in window) Notification.requestPermission() }
  return (
    <div className="fx-module news-card fx-newsalerts">
      <div className="row"><h3 style={{ margin: 0 }}>{next.title}</h3><span className="chip">USD · High</span></div>
      <div className="countdown">{live ? `Released ${fmt(diff)} ago` : `Releases in ${fmt(diff)}`}</div>
      <div className="mu">{new Date(next.time).toLocaleString('en-US', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })} Lagos time</div>
      <div className="mu" style={{ marginTop: 6 }}>Forecast <b>{next.forecast ?? '-'}</b> · Previous <b>{next.previous ?? '-'}</b></div>
      {inBlackout
        ? <p className="neg" style={{ marginTop: 8 }}>No trades now. The 20-minute news window is open.</p>
        : <p className="ok" style={{ marginTop: 8 }}>Clear of the news window for now.</p>}
      <NewsPlan eventTitle={next.title} />
      {'Notification' in window && Notification.permission !== 'granted' && <button className="btn sm" style={{ marginTop: 8 }} onClick={askPermission}>Turn on alerts</button>}
    </div>
  )
}
