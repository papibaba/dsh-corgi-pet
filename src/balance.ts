/**
 * DeepSeek 账户余额。
 *
 * 取值顺序：
 * 1. dsh 官方账号服务 `ctx.get('deepseekAccount')`（桌面版登录后直接可读）；
 * 2. dsh 凭据服务里的 `DEEPSEEK_API_KEY`；
 * 3. 环境变量 `DEEPSEEK_API_KEY`；
 * 4. 用户在桌宠设置里手填的 Key。
 *
 * 拿不到就返回「未配置」，绝不把失败当成 0 元。Key 只在本进程内使用，
 * 不打印、不写回快照。
 */

import type { BalanceInfo } from './types.ts'

const BALANCE_URL = 'https://api.deepseek.com/user/balance'
const PLUGIN_VERSION = '0.1.0'
const TIMEOUT_MS = 8000

interface BalanceContext {
  get?: (name: string) => unknown
}

interface AccountService {
  getBalance?: (client: {
    version: string
    locale: string
    timezoneOffsetSeconds: number
  }) => Promise<unknown>
}

interface CredentialsService {
  resolve?: (name: string) => Promise<{ value?: unknown } | null | undefined>
}

export interface BalanceResult {
  balance: BalanceInfo
  /** 查询失败或未配置时的说明；成功时为 undefined。 */
  error?: string
}

export function emptyBalance(error = '未配置 DeepSeek 账号或 API Key'): BalanceInfo {
  return {
    available: false,
    currency: '',
    total: '0.00',
    toppedUp: '0.00',
    granted: '0.00',
    source: 'none',
    updatedAt: 0,
    error,
  }
}

/** 从平台钱包数组求和；只统计指定币种。 */
function sumWallets(list: unknown, currency: string): number | null {
  const wallets = Array.isArray(list) ? list : []
  let sum = 0
  let found = false
  for (const wallet of wallets) {
    if (!wallet || typeof wallet !== 'object') continue
    const record = wallet as { balance?: unknown; currency?: unknown }
    if (String(record.currency || '') !== currency) continue
    const value = Number(record.balance)
    if (!Number.isFinite(value)) continue
    sum += value
    found = true
  }
  return found ? sum : null
}

function currencyOf(list: unknown): string | null {
  const wallets = Array.isArray(list) ? list : []
  for (const wallet of wallets) {
    if (!wallet || typeof wallet !== 'object') continue
    const currency = (wallet as { currency?: unknown }).currency
    if (typeof currency === 'string' && currency !== '') return currency
  }
  return null
}

/** 官方账号服务 → 统一余额形状。主数字是充值余额，赠送余额单列。 */
function normalizeAccount(result: unknown): BalanceInfo | null {
  if (!result || typeof result !== 'object') return null
  const record = result as {
    status?: unknown
    value?: unknown
    bonusWallets?: unknown
  }
  if (record.status !== 'ready') return null
  const currency = currencyOf(record.value) ?? currencyOf(record.bonusWallets) ?? 'CNY'
  const topped = sumWallets(record.value, currency) ?? 0
  const granted = sumWallets(record.bonusWallets, currency) ?? 0
  return {
    available: topped + granted > 0,
    currency,
    total: (topped + granted).toFixed(2),
    toppedUp: topped.toFixed(2),
    granted: granted.toFixed(2),
    source: 'account',
    updatedAt: Date.now(),
  }
}

/** API Key 查询结果 → 统一余额形状。 */
function normalizeApi(data: unknown): BalanceInfo | null {
  if (!data || typeof data !== 'object') return null
  const record = data as { is_available?: unknown; balance_infos?: unknown }
  const infos = Array.isArray(record.balance_infos) ? record.balance_infos : []
  if (infos.length === 0) return null
  const pick =
    (infos.find((item) => {
      if (!item || typeof item !== 'object') return false
      return String((item as { currency?: unknown }).currency || '').toUpperCase() === 'CNY'
    }) as Record<string, unknown> | undefined) ??
    (infos[0] as Record<string, unknown>)
  const total = Number(pick.total_balance)
  const topped = Number(pick.topped_up_balance)
  const granted = Number(pick.granted_balance)
  return {
    available: record.is_available !== false && (Number.isFinite(total) ? total > 0 : true),
    currency: String(pick.currency || ''),
    total: Number.isFinite(total) ? total.toFixed(2) : '0.00',
    toppedUp: Number.isFinite(topped) ? topped.toFixed(2) : '0.00',
    granted: Number.isFinite(granted) ? granted.toFixed(2) : '0.00',
    source: 'apikey',
    updatedAt: Date.now(),
  }
}

async function fetchAccount(ctx: BalanceContext): Promise<BalanceInfo | null> {
  let service: AccountService | undefined
  try {
    const value = ctx.get?.('deepseekAccount') as AccountService | undefined
    if (value && typeof value.getBalance === 'function') service = value
  } catch {
    service = undefined
  }
  if (!service?.getBalance) return null
  try {
    const result = await service.getBalance({
      version: PLUGIN_VERSION,
      locale: 'zh-CN',
      // 平台要求「东为正」；JS 的 getTimezoneOffset() 是西为正，取反。
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    })
    return normalizeAccount(result)
  } catch {
    return null
  }
}

export type BalanceMode = 'auto' | 'manual'

async function resolveAutoKey(ctx: BalanceContext): Promise<string> {
  try {
    const credentials = ctx.get?.('credentials') as CredentialsService | undefined
    if (credentials && typeof credentials.resolve === 'function') {
      const resolved = await credentials.resolve('DEEPSEEK_API_KEY')
      const value = resolved?.value
      if (typeof value === 'string' && value !== '') return value
    }
  } catch {
    // 凭据服务不可用：继续找环境变量。
  }
  const env = process.env.DEEPSEEK_API_KEY
  if (typeof env === 'string' && env.trim() !== '') return env.trim()
  return ''
}

async function fetchWithTimeout(url: string, key: string): Promise<Response> {
  const init: RequestInit = {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
  }
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    init.signal = AbortSignal.timeout(TIMEOUT_MS)
  }
  return fetch(url, init)
}

/** 查询余额：自动模式走官方账号 / 凭据 / 环境变量；手动模式只用填写的 Key。 */
export async function queryBalance(
  ctx: BalanceContext,
  manualKey: string,
  mode: BalanceMode = 'auto',
): Promise<BalanceResult> {
  if (mode !== 'manual') {
    const account = await fetchAccount(ctx)
    if (account) return { balance: account }
  }

  const key = mode === 'manual' ? String(manualKey || '').trim() : await resolveAutoKey(ctx)
  if (!key) {
    const message = mode === 'manual' ? '手动模式未填写 DeepSeek API Key' : '自动模式未找到 dsh 账号或凭据'
    return { balance: emptyBalance(message), error: message }
  }

  try {
    const response = await fetchWithTimeout(BALANCE_URL, key)
    if (response.status === 401) {
      return { balance: emptyBalance('DeepSeek API Key 无效或未授权'), error: 'DeepSeek API Key 无效或未授权' }
    }
    if (response.status === 402) {
      return { balance: emptyBalance('账户余额不足或 API 未开通'), error: '账户余额不足或 API 未开通' }
    }
    if (!response.ok) {
      const message = `余额查询失败：HTTP ${response.status}`
      return { balance: emptyBalance(message), error: message }
    }
    const data = (await response.json()) as unknown
    const balance = normalizeApi(data)
    if (!balance) {
      return { balance: emptyBalance('余额查询成功，但没有钱包明细'), error: '余额查询成功，但没有钱包明细' }
    }
    return { balance }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const text = message.includes('aborted') || message.includes('timeout') ? '余额查询超时' : `余额查询失败：${message}`
    return { balance: emptyBalance(text), error: text }
  }
}
