/**
 * 中文时间表达解析。
 *
 * 设计口径来自 v0.4：
 * - 基准时间是消息时间戳，不是「现在」；
 * - 算出来是过去时间的直接丢弃；
 * - 只给日期不给钟点的，给一个默认锚点并标记为「可改」；
 * - 「晚点 / 有空 / 尽快」这类词一律不建。
 */

export type TimePrecision = 'exact' | 'assumed'

export interface ParsedWhen {
  /** 绝对时间戳（毫秒）。 */
  at: number
  /** 给人看的时间标签，如「明天 15:30」。 */
  label: string
  /** exact = 原文说清了；assumed = 用了默认锚点，需要用户确认。 */
  precision: TimePrecision
}

const VAGUE = /(晚点|晚些|有空|找个时间|找时间|尽快|过几天|改天|回头|以后再说|看情况|到时候)/
const PERIOD_DEFAULT: Record<string, [number, number]> = {
  早上: [9, 0],
  上午: [9, 30],
  中午: [12, 0],
  下午: [14, 0],
  傍晚: [18, 0],
  晚上: [20, 0],
  夜里: [21, 0],
}

/** 全角数字与常见分隔符归一。 */
function normalize(text: string): string {
  return text
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/：/g, ':')
    .replace(/[／]/g, '/')
}

/** 解析一至九十九的中文数字，失败返回 NaN。 */
function cnNumber(value: string): number {
  if (/^\d+$/.test(value)) return Number(value)
  const digits: Record<string, number> = {
    零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  }
  if (value === '十') return 10
  if (value.length === 1) return digits[value] ?? NaN
  const ten = value.indexOf('十')
  if (ten === 0) return 10 + (digits[value.slice(1)] ?? 0)
  if (ten > 0) {
    const head = digits[value.slice(0, ten)] ?? NaN
    const tail = value.slice(ten + 1)
    return head * 10 + (tail ? digits[tail] ?? 0 : 0)
  }
  return NaN
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function labelOf(at: Date, base: Date, precision: TimePrecision): string {
  const sameDay = at.toDateString() === base.toDateString()
  const tomorrow = new Date(base)
  tomorrow.setDate(base.getDate() + 1)
  const prefix = sameDay
    ? '今天'
    : at.toDateString() === tomorrow.toDateString()
      ? '明天'
      : `${at.getMonth() + 1}月${at.getDate()}日`
  return `${prefix} ${pad(at.getHours())}:${pad(at.getMinutes())}${precision === 'assumed' ? '（可改）' : ''}`
}

/** 只认明确的钟点；返回 null 表示原文没有钟点。 */
function parseClock(text: string): { hour: number; minute: number; period?: string } | null {
  const colon = text.match(/(\d{1,2}):(\d{2})/)
  if (colon) {
    return { hour: Number(colon[1]), minute: Number(colon[2]) }
  }
  const period = text.match(/(凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)/)
  const point = text.match(/(?:凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)?\s*([零一二两三四五六七八九十\d]{1,3})\s*点\s*(半|([零一二两三四五六七八九十\d]{1,3})\s*分?)?/)
  if (point) {
    let hour = cnNumber(point[1])
    if (Number.isNaN(hour)) return null
    let minute = 0
    if (point[2] === '半') minute = 30
    else if (point[3]) {
      const parsed = cnNumber(point[3])
      if (!Number.isNaN(parsed)) minute = parsed
    }
    const tag = period?.[1]
    if (tag && (tag === '下午' || tag === '傍晚' || tag === '晚上' || tag === '夜里') && hour < 12) {
      hour += 12
    }
    if (tag === '中午' && hour < 12) hour += 12
    return { hour, minute, period: tag }
  }
  return null
}

/**
 * 解析一段文字里的时间表达。
 * @param text - 待解析的原文片段。
 * @param base - 基准时间（消息时间戳）。
 * @returns 解析结果；没有可建提醒的时间时返回 null。
 */
export function parseWhen(text: string, base: Date = new Date()): ParsedWhen | null {
  const raw = normalize(text)
  if (VAGUE.test(raw) && !/(\d|今天|明天|后天|周|星期|点|:)/.test(raw)) return null

  // 相对时长：半小时后 / 两小时后 / 30 分钟后
  const relative = raw.match(/(半|一|两|二|三|四|五|六|七|八|九|十|\d{1,3})\s*个?\s*(小时|分钟)\s*(后|以后|之后)/)
  if (relative) {
    const amount = relative[1] === '半' ? 0.5 : cnNumber(relative[1])
    if (!Number.isNaN(amount)) {
      const ms = relative[2] === '小时' ? amount * 3600_000 : amount * 60_000
      const at = new Date(base.getTime() + ms)
      return { at: at.getTime(), label: labelOf(at, base, 'exact'), precision: 'exact' }
    }
  }

  let year = base.getFullYear()
  let month = base.getMonth() + 1
  let day = base.getDate()
  let hasDate = false
  let assumed = false

  // 月日：3月5日 / 3/5
  const monthDay = raw.match(/(\d{1,2})\s*[月/]\s*(\d{1,2})\s*[日号]?/)
  if (monthDay) {
    month = Number(monthDay[1])
    day = Number(monthDay[2])
    hasDate = true
    if (month < base.getMonth() + 1 || (month === base.getMonth() + 1 && day < base.getDate())) {
      year += 1
    }
  } else {
    const dayOffset = raw.match(/(今天|明天|后天|大后天)/)
    if (dayOffset) {
      const map: Record<string, number> = { 今天: 0, 明天: 1, 后天: 2, 大后天: 3 }
      const at = new Date(base)
      at.setDate(base.getDate() + map[dayOffset[1]])
      year = at.getFullYear()
      month = at.getMonth() + 1
      day = at.getDate()
      hasDate = true
    } else {
      const week = raw.match(/(下)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天])/)
      const bareWeek = raw.match(/(下)?\s*(?:周|星期|礼拜)(?!\s*[一二三四五六日天])/)
      if (week) {
        const targetMap: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 }
        const target = targetMap[week[2]]
        const cursor = new Date(base)
        let delta = (target - base.getDay() + 7) % 7
        if (delta === 0) delta = 7
        if (week[1]) delta += 7
        cursor.setDate(base.getDate() + delta)
        year = cursor.getFullYear()
        month = cursor.getMonth() + 1
        day = cursor.getDate()
        hasDate = true
      } else if (bareWeek) {
        const cursor = new Date(base)
        const delta = ((8 - base.getDay()) % 7 || 7) + (bareWeek[1] ? 7 : 0)
        cursor.setDate(base.getDate() + delta)
        year = cursor.getFullYear()
        month = cursor.getMonth() + 1
        day = cursor.getDate()
        hasDate = true
        assumed = true
      } else {
        const dayOnly = raw.match(/(\d{1,2})\s*[日号]/)
        if (dayOnly) {
          day = Number(dayOnly[1])
          hasDate = true
          if (day < base.getDate()) {
            month += 1
            if (month > 12) {
              month = 1
              year += 1
            }
          }
        } else if (/月底|月末/.test(raw)) {
          const cursor = new Date(base.getFullYear(), base.getMonth() + 1, 0)
          year = cursor.getFullYear()
          month = cursor.getMonth() + 1
          day = cursor.getDate()
          hasDate = true
          assumed = true
        }
      }
    }
  }

  const clock = parseClock(raw)
  if (!clock && !hasDate) return null

  let hour: number
  let minute: number
  if (clock) {
    hour = clock.hour
    minute = clock.minute
  } else {
    const period = raw.match(/(早上|上午|中午|下午|傍晚|晚上|夜里)/)
    const fallback = period ? PERIOD_DEFAULT[period[1]] : [9, 30]
    hour = fallback[0]
    minute = fallback[1]
    assumed = true
  }

  if (hour > 23 || minute > 59) return null

  const at = new Date(year, month - 1, day, hour, minute, 0, 0)
  if (at.getTime() <= base.getTime()) return null

  // 只说了钟点没说日期，且今天已过：顺延到明天。
  if (!hasDate) {
    const today = new Date(base)
    today.setHours(hour, minute, 0, 0)
    if (today.getTime() <= base.getTime()) {
      today.setDate(today.getDate() + 1)
      at.setTime(today.getTime())
    } else {
      at.setTime(today.getTime())
    }
  }

  return { at: at.getTime(), label: labelOf(at, base, assumed ? 'assumed' : 'exact'), precision: assumed ? 'assumed' : 'exact' }
}
