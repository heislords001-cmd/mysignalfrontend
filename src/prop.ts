// Shared prop-firm settings for the NairaTrader ₦1.5M account (from the firm's rules page).
import { supabase } from './supabase'
import { todayLagos } from './daily'

export const TARGET = 150000        // profit target, ₦ (10%)
export const MAX_DD = 75000         // max drawdown, ₦ (5%)
export const CAP_PCT = 0.005        // risk per trade: 0.5% of the account
export const COOLDOWN_MIN = 3       // wait 3 minutes after closing a trade before opening another
export const MAX_TRADES_2MIN = 5    // no more than 5 trades opened in any 2 minutes
export const NEWS_MIN = 20          // no trade within 20 minutes of a high-impact USD release

export type Cfg = { account: number; phase: 1 | 2; phase_start: string; ngn_per_gold_dollar_001: number }
export type Trade = { profit: number | null; opened_at: string | null; closed_at: string | null; status: string }

export const DEFAULT_CFG = (): Cfg => ({ account: 1500000, phase: 1, phase_start: todayLagos(), ngn_per_gold_dollar_001: 1500 })

export async function loadCfg(uid: string): Promise<Cfg> {
  const { data } = await supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle()
  const p = (data?.data as Record<string, unknown> | undefined)?.prop as Cfg | undefined
  return p ?? DEFAULT_CFG()
}

export async function saveCfg(uid: string, next: Cfg) {
  const { data: cur } = await supabase.from('user_settings').select('data').eq('user_id', uid).maybeSingle()
  await supabase.from('user_settings').upsert({ user_id: uid, data: { ...((cur?.data ?? {}) as object), prop: next } }, { onConflict: 'user_id' })
}

export const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-US')}`
export const lagosTime = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit' })
export const lagosDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Africa/Lagos', day: '2-digit', month: 'short' })
export const startOfTodayLagos = () => new Date(`${todayLagos()}T00:00:00+01:00`).toISOString()
export const capOf = (cfg: Cfg) => cfg.account * CAP_PCT
