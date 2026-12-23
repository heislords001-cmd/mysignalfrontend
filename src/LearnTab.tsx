import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import Collapse from './Collapse'

// One strategy for every setup: the trend pullback (the one that has passed the test so far).
const CHECKLIST = [
  'Higher timeframe trend is UP: price above the 50 and 200 EMA, and the 50 above the 200 (for a buy). Reverse it for a sell.',
  'Price has pulled back to the 50 EMA zone, not run away from it.',
  'A confirmation candle closes in the trend direction (bullish candle for a buy).',
  'Stop goes just beyond the pullback low (buy) or high (sell), with a small buffer.',
  'Target is 1.5 times the distance from entry to stop.',
]

const LESSONS = [
  { t: 'Read the structure: swing highs and lows', b: 'Mark each swing high and low on the chart. In an uptrend, each new high is higher than the last and each dip stops higher than the previous one. In a downtrend, it is the reverse.' },
  { t: 'Break of structure (BoS)', b: 'A break of structure happens when price closes beyond the last swing in the trend direction, such as above the previous high in an uptrend. It confirms the trend is continuing.' },
  { t: 'Change of character (CHoCH)', b: 'A change of character is the first break against the trend, such as a close below the last higher low in an uptrend. It is a warning that the trend may be turning, not a signal to trade on its own.' },
  { t: 'Liquidity sweeps', b: 'Price often moves just beyond an obvious high or low, where stops sit, then reverses. A sweep followed by a quick reversal can mark a level worth watching. Wait for the reversal to show before acting.' },
  { t: 'Entry zones, not single prices', b: 'Instead of one price, look at a zone where price previously reacted. Wait for price to return into the zone and show a clear reaction. Place the stop just beyond the zone, so the idea is wrong if the zone fails.' },
  { t: 'Our trend pullback, in these terms', b: 'Trend up = higher highs and higher lows, with price above the 50 and 200 EMA. Pullback = price returns to the 50 EMA zone. Trigger = a bullish confirmation candle. Stop = beyond the pullback low. Target = 1.5 times the stop distance.' },
  { t: 'Costs eat small targets', b: 'Spread and slippage come off every trade. A small target can be wiped out by them, so keep targets large enough.' },
  { t: 'Position size from the risk, not the feeling', b: 'Lot size = the money you can lose ÷ the money lost per 0.01 lot at your stop. Decide the risk first, then size.' },
  { t: 'Drawdown is measured from the peak', b: 'A firm may count drawdown from your highest balance, not your start. Read the rule for how it is measured before you trade.' },
  { t: 'News windows', b: 'Price can jump on high-impact releases. Stay out 20 minutes either side.' },
  { t: 'Untested means unproven', b: 'A signal is only as good as its results across many months. Until a setup passes, treat it as a hypothesis.' },
]

type Entry = { date: string; symbol: string; bias: string; entry: string; stop: string; target: string; note: string }
type BotTrade = { id: string; when: string; label: string; status: string; profit: number | null }

export default function LearnTab({ uid, initialSub }: { uid: string; initialSub?: 'lessons' | 'practice' }) {
  const [sub, setSub] = useState<'lessons' | 'practice'>(initialSub ?? 'lessons')
  const [symbol, setSymbol] = useState('OANDA:XAUUSD')
  const [interval, setIntervalTf] = useState('15')
  const [bias, setBias] = useState<'UP' | 'DOWN' | 'UNCLEAR'>('UNCLEAR')
  const [entry, setEntry] = useState('')
  const [stop, setStop] = useState('')
  const [target, setTarget] = useState('')
  const [note, setNote] = useState('')
  const [ticks, setTicks] = useState<boolean[]>(CHECKLIST.map(() => false))
  const [account, setAccount] = useState('1500000')
  const [riskPct, setRiskPct] = useState('0.5')
  const [perDollar, setPerDollar] = useState('1500')
  const [journal, setJournal] = useState<Entry[]>([])
  const [botTrades, setBotTrades] = useState<BotTrade[]>([])
  const [msg, setMsg] = useState('')

  useEffect(() => {
    supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle().then(({ data }) => {
      const d = (data?.data ?? {}) as Record<string, unknown>
      setJournal((d.learn_journal as Entry[]) ?? [])
    })
    // Auto journal: bot trades already recorded in the database, shown read-only above manual entries.
    Promise.all([
      supabase.from('executions').select('id,symbol,side,kind,status,profit,closed_at,created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(20),
      supabase.from('mt5_trades').select('ticket,symbol,side,status,profit,opened_at,closed_at,created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(20),
    ]).then(([ex, mt]) => {
      const rows: BotTrade[] = [
        ...((ex.data ?? []) as any[]).map((r) => ({ id: `ex${r.id}`, when: r.closed_at ?? r.created_at, label: `${r.symbol ?? 'Trade'} ${r.side ?? ''}${r.kind === 'scalp' ? ' scalp' : ''}`.trim(), status: r.closed_at ? 'closed' : r.status, profit: r.profit != null ? Number(r.profit) : null })),
        ...((mt.data ?? []) as any[]).map((r) => ({ id: `mt${r.ticket}`, when: r.closed_at ?? r.opened_at ?? r.created_at, label: `${r.symbol} ${r.side} MT5`, status: r.status, profit: r.profit != null ? Number(r.profit) : null })),
      ].sort((a, b) => +new Date(b.when) - +new Date(a.when)).slice(0, 20)
      setBotTrades(rows)
    })
  }, [uid])

  const e = Number(entry), s = Number(stop)
  const dist = e && s ? Math.abs(e - s) : 0
  const cap = Number(account) * Number(riskPct) / 100
  const lossPer001 = dist * Number(perDollar)
  const lot = lossPer001 > 0 ? Math.floor(((0.01 * cap) / lossPer001) * 100 + 1e-9) / 100 : 0
  const rr = dist && Number(target) ? (Math.abs(Number(target) - e) / dist).toFixed(2) : null

  const saveEntry = async () => {
    if (!entry || !stop) { setMsg('Enter the entry and the stop first.'); return }
    const rec: Entry = { date: new Date().toISOString(), symbol, bias, entry, stop, target, note }
    const next = [rec, ...journal].slice(0, 50)
    setJournal(next)
    const { data: cur } = await supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle()
    await supabase.from('user_settings').upsert({ user_id: uid, data: { ...((cur?.data ?? {}) as object), learn_journal: next } }, { onConflict: 'user_id' })
    setMsg('Saved to your journal.')
  }

  const tabBtn = (k: 'lessons' | 'practice', label: string) => (
    <button className={`seg ${sub === k ? 'on' : ''}`} onClick={() => setSub(k)}>{label}</button>
  )

  return (
    <div>
      <div className="seg-row">{tabBtn('lessons', 'Lessons')}{tabBtn('practice', 'Journal')}</div>

      {sub === 'lessons' && (
        <div className="card">
          <h3>Start here, in order</h3>
          {LESSONS.map((l, i) => (
            <Collapse key={i} title={`${i + 1}. ${l.t}`}><p className="mu">{l.b}</p></Collapse>
          ))}
        </div>
      )}

      {sub === 'practice' && (
        <>
          <div className="card">
            <div className="row">
              <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="input" style={{ margin: 0, width: 'auto' }}>
                <option value="OANDA:XAUUSD">XAUUSD</option>
                <option value="BINANCE:BTCUSDT">BTCUSD</option>
                <option value="FX:EURUSD">EURUSD</option>
              </select>
              <select value={interval} onChange={(e) => setIntervalTf(e.target.value)} className="input" style={{ margin: 0, width: 'auto' }}>
                <option value="5">M5</option><option value="15">M15</option><option value="60">H1</option><option value="240">H4</option>
              </select>
            </div>
            <iframe title="chart" src={`https://s.tradingview.com/widgetembed/?symbol=${encodeURIComponent(symbol)}&interval=${interval}&theme=dark&style=1&hidesidetoolbar=1`}
              style={{ width: '100%', height: 360, border: 0, borderRadius: 12, marginTop: 10 }} />
          </div>

          <div className="card">
            <h3>Call the chart</h3>
            <div className="seg-row" style={{ marginTop: 8 }}>
              {(['UP', 'DOWN', 'UNCLEAR'] as const).map((b) => (
                <button key={b} className={`seg ${bias === b ? 'on' : ''}`} onClick={() => setBias(b)}>{b === 'UP' ? 'Going up' : b === 'DOWN' ? 'Going down' : 'Unclear'}</button>
              ))}
            </div>
            <input placeholder="Entry price" value={entry} onChange={(e) => setEntry(e.target.value)} className="input" />
            <input placeholder="Stop loss price" value={stop} onChange={(e) => setStop(e.target.value)} className="input" />
            <input placeholder="Target price" value={target} onChange={(e) => setTarget(e.target.value)} className="input" />
            <input placeholder="Why? (one line)" value={note} onChange={(e) => setNote(e.target.value)} className="input" />
            {rr && <p className="mu">Reward to risk: <b>{rr}</b></p>}
          </div>

          <div className="card">
            <h3>Checklist: trend pullback</h3>
            {CHECKLIST.map((c, i) => (
              <label key={i} className="mu" style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'flex-start' }}>
                <input type="checkbox" checked={ticks[i]} onChange={() => setTicks(ticks.map((t, j) => (j === i ? !t : t)))} style={{ marginTop: 3 }} />
                <span>{c}</span>
              </label>
            ))}
            <p className="mu" style={{ marginTop: 10 }}>{ticks.every(Boolean) ? 'All checks met. This is a valid setup under the strategy.' : `${ticks.filter(Boolean).length} of ${CHECKLIST.length} checks met.`}</p>
          </div>

          <div className="card">
            <h3>Lot size for this setup</h3>
            <input type="number" placeholder="Account balance" value={account} onChange={(e) => setAccount(e.target.value)} className="input" />
            <input type="number" placeholder="Risk % per trade" value={riskPct} onChange={(e) => setRiskPct(e.target.value)} className="input" />
            <input type="number" placeholder="Money per $1 gold move at 0.01 lots" value={perDollar} onChange={(e) => setPerDollar(e.target.value)} className="input" />
            {Number(riskPct) > 2 && <p className="warn">Risk above 2% per trade is oversized. The desk caps risk at 2%.</p>}
            <p className="mu">Risk allowed: <b>{cap.toFixed(2)}</b> · Lot: <b>{dist ? lot.toFixed(2) : '-'}</b> {dist && lot < 0.01 ? '(stop too wide for this risk: skip)' : ''}</p>
          </div>

          <div className="card">
            <button className="btn p" onClick={saveEntry}>Save to my journal</button>
            {msg && <p className="mu" style={{ marginTop: 8 }}>{msg}</p>}
            <h3 style={{ marginTop: 14 }}>Bot trades (automatic)</h3>
            {botTrades.length === 0 && <p className="mu">No bot trades recorded yet. They appear here on their own once the bot trades.</p>}
            {botTrades.map((b) => (
              <div key={b.id} className="mu" style={{ marginTop: 8 }}>
                <b>{new Date(b.when).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} WAT</b> {b.label} · {b.status}{b.profit != null && b.status === 'closed' ? ` · ${b.profit >= 0 ? '+' : ''}$${b.profit.toFixed(2)}` : ''}
              </div>
            ))}
            <h3 style={{ marginTop: 14 }}>My journal</h3>
            {journal.length === 0 && <p className="mu">No calls saved yet.</p>}
            {journal.slice(0, 10).map((j, i) => (
              <div key={i} className="mu" style={{ marginTop: 8 }}>
                <b>{new Date(j.date).toLocaleDateString('en-GB', { timeZone: 'Africa/Lagos' })}</b> {j.symbol.split(':')[1]} · {j.bias.toLowerCase()} · entry {j.entry}, stop {j.stop}, target {j.target}{j.note ? ` · ${j.note}` : ''}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
