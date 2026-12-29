import { Brand, Icon, ThemeToggle } from './ui'
import { PLANS, naira } from './plans'

const PAIRS = ['EURUSD', 'USDCHF', 'USDCAD', 'USDJPY', 'AUDUSD', 'XAUUSD']

// One sample signal, broken down part by part so a visitor sees exactly
// what lands on their phone. Labelled sample, numbers are illustrative.
const ANATOMY: [string, string, string][] = [
  ['Entry', '1.08420', 'The price to get in at.'],
  ['Stop loss', '1.08301', 'If price reaches here, the idea was wrong and the trade closes.'],
  ['Take profit 1', '1.08599', 'First target. Most of the position can come off here.'],
  ['Take profit 2', '1.08777', 'Second target for the rest, if the move keeps going.'],
]

const STEPS: [string, string, string][] = [
  ['bars', 'Read the market', 'The bot reads the 5-minute, 15-minute and 1-hour charts on every candle close, plus the bigger trend above each one.'],
  ['logo', 'Find a setup', 'It looks for a pullback inside a confirmed trend, and for a break of market structure that gets retested.'],
  ['bot', 'Test before it sends', 'Every day it backtests each strategy on each pair and timeframe, and only sends signals from combinations that passed.'],
]

const COMPARE: [string, boolean, boolean][] = [
  ['Live signals on the site', true, true],
  ['Timeframe, entry, stop and two targets', true, true],
  ['Every signal result tracked', true, true],
  ['Auto-trading on your own account', false, true],
  ['Connect with your Deriv API key', false, true],
  ['Loss limits and a kill switch', false, true],
]

export default function Landing({ onAuth }: { onAuth: (m: 'in' | 'up') => void }) {
  return (
    <main className="w fx-land">
      <div className="nav fx-nav"><Brand /><div className="cta"><ThemeToggle /><button className="btn sm" onClick={() => onAuth('in')}>Sign in</button><button className="btn sm p" onClick={() => onAuth('up')}>Get access</button></div></div>

      <section className="fx-hero">
        <div className="fx-hero-in">
          <p className="fx-hero-kicker">FX Desk signals, Monday to Friday</p>
          <h1>Trade pullbacks<br />that agree<br />with the trend<span className="fx-dot">.</span></h1>
          <p className="fx-hero-lead">FX Desk watches EURUSD, USDJPY, gold and three more pairs all day, and sends you the timeframe, entry, stop loss and targets. No chart staring.</p>
          <div className="cta fx-hero-cta">
            <button className="btn p fx-btn-lg" onClick={() => onAuth('up')}>Start with signals</button>
            <a className="btn fx-btn-lg fx-btn-ghost" href="#how">See how it works</a>
          </div>
          <div className="fx-strip" aria-label="Pairs scanned">
            <span className="fx-strip-label">Scanning</span>
            {PAIRS.map((p) => <span className="fx-strip-pair" key={p}>{p}</span>)}
            <span className="fx-strip-tf">M5 · M15 · H1</span>
          </div>
        </div>
      </section>

      <section className="fx-sec">
        <div className="fx-sec-head">
          <h2>What a signal looks like</h2>
          <span className="tg">sample</span>
        </div>
        <p className="fx-sec-lead">Every signal arrives in this shape. Direction first, then the levels, then how long it stays valid.</p>
        <div className="fx-anatomy">
          <div className="fx-anatomy-head">
            <span className="tag b">Buy</span>
            <span className="fx-anatomy-sym">EURUSD</span>
            <span className="fx-anatomy-tf">M5 chart · H1 trend</span>
            <span className="fx-anatomy-ago">4m ago</span>
          </div>
          <div className="fx-ladder">
            {ANATOMY.map(([label, price, note]) => (
              <div className="fx-rung" key={label}>
                <span className="fx-rung-label">{label}</span>
                <span className="fx-rung-note">{note}</span>
                <span className="fx-rung-price">{price}</span>
              </div>
            ))}
          </div>
          <div className="fx-anatomy-foot">
            <span>Trend pullback</span>
            <span>Valid for 11m</span>
            <span>Hold up to 4h</span>
          </div>
        </div>
        <div className="fx-anatomy-second">
          <span className="tag s">Sell</span>
          <b>XAUUSD</b>
          <span className="mu">M15 · structure retest · H4 trend</span>
          <span className="fx-anatomy-nums">Entry 3912.40 · SL 3921.90 · TP1 3898.15 · TP2 3883.90</span>
        </div>
      </section>

      <section className="fx-sec" id="how">
        <div className="fx-sec-head"><h2>How a signal is made</h2></div>
        <div className="fx-timeline">
          {STEPS.map(([icon, title, text]) => (
            <div className="fx-tl-row" key={title}>
              <span className="tile fx-tl-tile"><Icon n={icon as 'bars' | 'logo' | 'bot'} /></span>
              <div className="fx-tl-body">
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="fx-sec">
        <div className="fx-sec-head"><h2>Pairs we scan</h2></div>
        <p className="fx-sec-lead">The scanner works every candle close, Monday to Friday. Each chart must agree with the bigger trend above it before anything is sent.</p>
        <div className="fx-board">
          <div className="fx-board-row fx-board-head"><span>Pair</span><span>Charts read</span><span>Trend check</span></div>
          {PAIRS.map((p) => (
            <div className="fx-board-row" key={p}>
              <span className="fx-board-pair">{p}{p === 'XAUUSD' && <span className="fx-board-gold">gold</span>}</span>
              <span className="fx-board-num">M5 · M15 · H1</span>
              <span className="fx-board-num">H1 · H4 · D1</span>
            </div>
          ))}
        </div>
      </section>

      <section className="fx-sec">
        <div className="fx-sec-head"><h2>Plans</h2></div>
        <p className="fx-sec-lead">One price for {PLANS.signals.days} days. Signals on their own, or signals plus the bot trading them for you.</p>
        <div className="fx-plans">
          <div className="fx-plan fx-plan-auto">
            <div className="fx-plan-top">
              <div>
                <h3>{PLANS.auto.name}</h3>
                <p className="mu">Signals, plus auto-trading on your own account.</p>
              </div>
              <div className="fx-plan-price">{naira(PLANS.auto.price)}<small> / {PLANS.auto.days} days</small></div>
            </div>
            <button className="btn p fx-btn-lg fx-plan-btn" onClick={() => onAuth('up')}>Get access</button>
          </div>
          <div className="fx-plan">
            <div className="fx-plan-top">
              <div>
                <h3>{PLANS.signals.name}</h3>
                <p className="mu">Live signals you place yourself.</p>
              </div>
              <div className="fx-plan-price">{naira(PLANS.signals.price)}<small> / {PLANS.signals.days} days</small></div>
            </div>
            <button className="btn fx-btn-lg fx-plan-btn" onClick={() => onAuth('up')}>Get access</button>
          </div>
        </div>
        <div className="fx-compare" role="table" aria-label="Plan comparison">
          <div className="fx-compare-row fx-compare-head" role="row">
            <span role="columnheader">What you get</span>
            <span role="columnheader">Signals</span>
            <span role="columnheader">+ Auto</span>
          </div>
          {COMPARE.map(([label, sig, auto]) => (
            <div className="fx-compare-row" role="row" key={label}>
              <span role="cell">{label}</span>
              <span role="cell" className={sig ? 'fx-yes' : 'fx-no'}>{sig ? 'Yes' : 'No'}</span>
              <span role="cell" className={auto ? 'fx-yes' : 'fx-no'}>{auto ? 'Yes' : 'No'}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="fx-closing">
        <h2>Signals with the levels already worked out.</h2>
        <p>Sign up, set your account size and daily risk, and the next approved setup lands with its entry, stop and targets.</p>
        <button className="btn p fx-btn-lg" onClick={() => onAuth('up')}>Get access</button>
      </section>

      <div className="foot">Trading carries risk and you can lose money. Signals are not financial advice, and past results do not guarantee future ones.</div>
    </main>
  )
}
