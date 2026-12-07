/**
 * DeepSeek 官方目录价与峰谷计费。
 *
 * 价格口径参考官方定价页（人民币 / 百万 tokens），默认取空闲时段价：
 * - 工作日高峰 09:00–12:00、14:00–18:00 为 2 倍；
 * - 周末与法定节假日全天空闲；
 * - Flash 系列在 2026-09-10 12:00（北京时间）调过价，之前的消耗按旧价。
 *
 * 这里只做估算，最终以 DeepSeek 官方账单为准。
 */

import type {
  PriceRule,
  PricingEra,
  Settings,
  TokenCounts,
  TokenUsage,
  UsageSegment,
  UsageSummary,
} from './types.ts'

const FLASH_REPRICED_AT = Date.parse('2026-09-10T12:00:00+08:00')

const CURRENT_PRICES: Record<string, PriceRule> = {
  'deepseek-v4-flash': {
    inputCnyPerMillion: 1,
    cacheReadCnyPerMillion: 0.02,
    cacheWriteCnyPerMillion: 0,
    outputCnyPerMillion: 4,
  },
  'deepseek-v4-pro': {
    inputCnyPerMillion: 4.5,
    cacheReadCnyPerMillion: 0.15,
    cacheWriteCnyPerMillion: 0,
    outputCnyPerMillion: 13.5,
  },
  'deepseek-chat': {
    inputCnyPerMillion: 2,
    cacheReadCnyPerMillion: 0.5,
    cacheWriteCnyPerMillion: 0,
    outputCnyPerMillion: 3,
  },
  'deepseek-reasoner': {
    inputCnyPerMillion: 4,
    cacheReadCnyPerMillion: 1,
    cacheWriteCnyPerMillion: 0,
    outputCnyPerMillion: 16,
  },
}

const LEGACY_PRICES: Record<string, PriceRule> = {
  'deepseek-v4-flash': {
    inputCnyPerMillion: 1.5,
    cacheReadCnyPerMillion: 0.05,
    cacheWriteCnyPerMillion: 0,
    outputCnyPerMillion: 4.5,
  },
}

const FALLBACK_MODEL = 'deepseek-v4-flash'

export const DEFAULT_PEAK_WINDOWS = '9-12, 14-18'
export const DEFAULT_PEAK_MULTIPLIER = 2

/** 中国大陆法定节假日（北京时区）。2027 年安排公布后需要补录。 */
const CN_HOLIDAYS = new Set([
  // 元旦
  '2026-01-01',
  '2026-01-02',
  '2026-01-03',
  // 春节
  '2026-02-15',
  '2026-02-16',
  '2026-02-17',
  '2026-02-18',
  '2026-02-19',
  '2026-02-20',
  '2026-02-21',
  '2026-02-22',
  '2026-02-23',
  // 清明节
  '2026-04-04',
  '2026-04-05',
  '2026-04-06',
  // 劳动节
  '2026-05-01',
  '2026-05-02',
  '2026-05-03',
  '2026-05-04',
  '2026-05-05',
  // 端午节
  '2026-06-19',
  '2026-06-20',
  '2026-06-21',
  // 中秋节
  '2026-09-25',
  '2026-09-26',
  '2026-09-27',
  // 国庆节
  '2026-10-01',
  '2026-10-02',
  '2026-10-03',
  '2026-10-04',
  '2026-10-05',
  '2026-10-06',
  '2026-10-07',
])

export interface PeakWindow {
  start: number
  end: number
}

/** 文本 → 窗口数组；任何一段不合法就整串作废，回退默认窗口。 */
export function parsePeakWindows(text: string | undefined): PeakWindow[] {
  if (typeof text !== 'string' || text.trim() === '') {
    return [{ start: 9, end: 12 }, { start: 14, end: 18 }]
  }
  const out: PeakWindow[] = []
  for (const chunk of text.split(/[,，;；]/)) {
    const part = chunk.trim()
    if (part === '') continue
    const match = /^(\d{1,2})\s*[-~到至]\s*(\d{1,2})$/.exec(part)
    if (!match) return [{ start: 9, end: 12 }, { start: 14, end: 18 }]
    const start = Number(match[1])
    const end = Number(match[2])
    if (!Number.isInteger(start) || !Number.isInteger(end)) return [{ start: 9, end: 12 }, { start: 14, end: 18 }]
    if (start < 0 || end > 24 || start >= end) return [{ start: 9, end: 12 }, { start: 14, end: 18 }]
    out.push({ start, end })
  }
  return out.length ? out : [{ start: 9, end: 12 }, { start: 14, end: 18 }]
}

function beijing(ms: number): { hour: number; weekday: number; dateKey: string } {
  const date = new Date(Number(ms) + 8 * 60 * 60 * 1000)
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return {
    hour: date.getUTCHours(),
    weekday: date.getUTCDay(),
    dateKey: `${year}-${month}-${day}`,
  }
}

export function peakMultiplierOf(settings?: Partial<Settings>): number {
  const value = Number(settings?.peakMultiplier)
  if (Number.isFinite(value) && value >= 1) return value
  return DEFAULT_PEAK_MULTIPLIER
}

/** 请求发起时刻是否落在高峰窗口。倍率关掉时仍返回窗口结果，由调用方决定是否加价。 */
export function isPeakAt(ms: number, settings?: Partial<Settings>): boolean {
  const { hour, weekday, dateKey } = beijing(ms)
  if (weekday === 0 || weekday === 6) return false
  if (CN_HOLIDAYS.has(dateKey)) return false
  const windows = parsePeakWindows(settings?.peakWindows ?? DEFAULT_PEAK_WINDOWS)
  return windows.some((window) => hour >= window.start && hour < window.end)
}

export function pricingEraAt(ms: number): PricingEra {
  return Number(ms) < FLASH_REPRICED_AT ? 'legacy' : 'current'
}

/** 把模型字符串归到定价表键；未识别返回 flash。 */
export function modelKey(model: string | undefined): string {
  const value = String(model || '').toLowerCase()
  if (value.includes('v4-pro') || value.includes('v4pro') || value.includes('-pro')) return 'deepseek-v4-pro'
  if (value.includes('flash')) return 'deepseek-v4-flash'
  if (value.includes('reasoner')) return 'deepseek-reasoner'
  if (value.includes('chat')) return 'deepseek-chat'
  return FALLBACK_MODEL
}

export function modelLabel(model: string | undefined): string {
  const key = modelKey(model)
  if (key === 'deepseek-v4-pro') return 'V4 Pro'
  if (key === 'deepseek-v4-flash') return 'V4 Flash'
  if (key === 'deepseek-reasoner') return 'Reasoner'
  if (key === 'deepseek-chat') return 'Chat'
  return '未知模型'
}

/** 目录价（不含峰谷倍率）；用户覆盖价优先，且对所有调价时代生效。 */
export function catalogRule(model: string | undefined, era: PricingEra, settings?: Partial<Settings>): PriceRule {
  const key = modelKey(model)
  const base = (era === 'legacy' && LEGACY_PRICES[key]) || CURRENT_PRICES[key] || CURRENT_PRICES[FALLBACK_MODEL]
  const override =
    key === 'deepseek-v4-flash'
      ? settings?.priceFlash
      : key === 'deepseek-v4-pro'
        ? settings?.pricePro
        : undefined
  const pick = (name: keyof PriceRule, fallback: number): number => {
    const value = Number(override?.[name])
    return Number.isFinite(value) && value >= 0 ? value : fallback
  }
  return {
    inputCnyPerMillion: pick('inputCnyPerMillion', base.inputCnyPerMillion),
    cacheReadCnyPerMillion: pick('cacheReadCnyPerMillion', base.cacheReadCnyPerMillion),
    cacheWriteCnyPerMillion: pick('cacheWriteCnyPerMillion', base.cacheWriteCnyPerMillion),
    outputCnyPerMillion: pick('outputCnyPerMillion', base.outputCnyPerMillion),
  }
}

export function emptyCounts(): TokenCounts {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
  }
}

export function emptySummary(): UsageSummary {
  return { ...emptyCounts(), totalTokens: 0, costCny: 0 }
}

/** 把原始 TokenUsage 归一成计数；缺失字段按 0。 */
export function countsOf(usage: TokenUsage | null | undefined): TokenCounts {
  return {
    inputTokens: Number(usage?.inputTokens) || 0,
    outputTokens: Number(usage?.outputTokens) || 0,
    cacheReadTokens: Number(usage?.cacheReadTokens) || 0,
    cacheWriteTokens: Number(usage?.cacheWriteTokens) || 0,
    reasoningTokens: Number(usage?.reasoningTokens) || 0,
  }
}

export function totalOf(counts: TokenCounts): number {
  return (
    counts.inputTokens +
    counts.cacheReadTokens +
    counts.cacheWriteTokens +
    counts.outputTokens
  )
}

export function addCounts(target: TokenCounts, source: TokenCounts): void {
  target.inputTokens += source.inputTokens
  target.outputTokens += source.outputTokens
  target.cacheReadTokens += source.cacheReadTokens
  target.cacheWriteTokens += source.cacheWriteTokens
  target.reasoningTokens += source.reasoningTokens
}

/** 一次模型调用 → 计价段。 */
export function segmentOf(
  usage: TokenUsage | null | undefined,
  model: string | undefined,
  at: number,
  settings?: Partial<Settings>,
): UsageSegment {
  const counts = countsOf(usage)
  return {
    ...counts,
    model: modelKey(model),
    peak: isPeakAt(at, settings),
    era: pricingEraAt(at),
    at,
  }
}

/** 计价段 → 金额（元）。高峰段乘倍率。 */
export function segmentCost(segment: UsageSegment, settings?: Partial<Settings>): number {
  const rule = catalogRule(segment.model, segment.era, settings)
  const multiplier = segment.peak ? peakMultiplierOf(settings) : 1
  const input =
    (segment.inputTokens * rule.inputCnyPerMillion +
      segment.cacheReadTokens * rule.cacheReadCnyPerMillion +
      segment.cacheWriteTokens * rule.cacheWriteCnyPerMillion) /
    1_000_000
  const output = (segment.outputTokens * rule.outputCnyPerMillion) / 1_000_000
  return (input + output) * multiplier
}

/** 多段合并成展示用的汇总。价格在每次展示时按当前设置重算。 */
export function summarize(segments: UsageSegment[], settings?: Partial<Settings>): UsageSummary {
  const counts = emptyCounts()
  let costCny = 0
  for (const segment of segments) {
    addCounts(counts, segment)
    costCny += segmentCost(segment, settings)
  }
  return { ...counts, totalTokens: totalOf(counts), costCny }
}

export function mergeSummaries(list: UsageSummary[]): UsageSummary {
  const counts = emptyCounts()
  let costCny = 0
  for (const item of list) {
    addCounts(counts, item)
    costCny += item.costCny
  }
  return { ...counts, totalTokens: totalOf(counts), costCny }
}

export function formatTokens(value: number): string {
  const n = Math.max(0, Math.round(Number(value) || 0))
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`
  return n.toLocaleString('en-US')
}

export function formatCny(value: number): string {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return '¥0'
  if (n < 0.0001) return '<¥0.0001'
  if (n < 1) return `¥${n.toFixed(4)}`
  if (n < 100) return `¥${n.toFixed(2)}`
  return `¥${n.toFixed(2)}`
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(Number(ms) || 0))
  if (total < 1000) return '<1s'
  const seconds = Math.round(total / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  if (minutes < 60) return rest ? `${minutes}m${rest}s` : `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const minuteRest = minutes % 60
  return minuteRest ? `${hours}h${String(minuteRest).padStart(2, '0')}m` : `${hours}h`
}

/** 展示用单价（元/百万 tokens），客户端可以显示当前时段价格。 */
export function currentRule(model: string | undefined, at: number, settings?: Partial<Settings>): PriceRule & { peak: boolean } {
  const era = pricingEraAt(at)
  const rule = catalogRule(model, era, settings)
  const peak = isPeakAt(at, settings) && peakMultiplierOf(settings) > 1
  const multiplier = peak ? peakMultiplierOf(settings) : 1
  return {
    inputCnyPerMillion: rule.inputCnyPerMillion * multiplier,
    cacheReadCnyPerMillion: rule.cacheReadCnyPerMillion * multiplier,
    cacheWriteCnyPerMillion: rule.cacheWriteCnyPerMillion * multiplier,
    outputCnyPerMillion: rule.outputCnyPerMillion * multiplier,
    peak,
  }
}
