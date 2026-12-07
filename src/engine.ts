/**
 * 桌宠状态引擎：把 agent 事件、提醒调度、对话识别收在一处。
 *
 * 只做三件事：
 * 1. 听 session/event，映射成狗的状态；
 * 2. 本地调度喝水 / 久坐 / 用户设的提醒；
 * 3. 在开关打开时，扫最近几轮对话里的中文时间表达，先问再建。
 */

import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { emptyBalance, queryBalance } from './balance.ts'
import { parseWhen } from './detector.ts'
import {
  emptySummary,
  formatCny,
  formatDuration,
  formatTokens,
  isPeakAt,
  modelLabel,
  peakMultiplierOf,
  segmentOf,
  summarize,
} from './pricing.ts'
import { scanToday, type ScannedToday } from './usage-scan.ts'
import { drinkSuggestion, fetchWeather, weatherTips, type WeatherBrief } from './weather.ts'
import type {
  AgentState,
  BalanceInfo,
  BillingSnapshot,
  BubbleAction,
  Candidate,
  PetBubble,
  PetSnapshot,
  PriceRule,
  ReadingEntry,
  Reminder,
  RepeatType,
  Settings,
  TaskCard,
  TaskStatus,
  TokenUsage,
  UsageSegment,
} from './types.ts'

const DEFAULT_PORT = Number(process.env.DSH_CORGI_PET_PORT || 43110)

const DEFAULT_SETTINGS: Settings = {
  detection: false,
  water: true,
  sit: true,
  workStart: '09:00',
  workEnd: '17:00',
  waterIntervalMinutes: 60,
  sitIntervalMinutes: 60,
  actionIntervalMinutes: 5,
  quietUntil: 0,
  quietMinutes: 60,
  port: Number.isFinite(DEFAULT_PORT) && DEFAULT_PORT > 0 ? DEFAULT_PORT : 43110,
  lowBalanceThreshold: 10,
  balanceRefreshSeconds: 60,
  balanceMode: 'auto',
  dshHome: '',
  scanMaxSessions: 200,
  peakMultiplier: 2,
  peakWindows: '9-12, 14-18',
  apiKey: '',
  voice: false,
}

const STATE_LABEL: Record<AgentState, string> = {
  idle: '待机注视',
  thinking: '生成中',
  tool: '调工具',
  waiting: '等你确认',
  done: '完成',
  error: '出错',
}

const ACTION_WORDS =
  /(交|提交|发|发布|开|开会|见|见面|对|对接|聊|打|电话|回|回复|买|取|送|写|改|检查|复核|确认|参加|面试|会议|约|还|付|缴|药|预约|报名|签|出发|上线|评审|汇报|排期)/

const SEEN_LIMIT = 60

interface Persisted {
  settings: Settings
  reminders: Reminder[]
  /** 识别过的提醒指纹，只存哈希，不存原文；避免重启后重扫旧消息又建一遍。 */
  seen?: string[]
  /** 余额快照与低余额提醒日期；不存 API Key 明文以外的任何凭据信息。 */
  billing?: {
    balance?: BalanceInfo
    warnedDay?: string
  }
}

function stamp(date: Date): string {
  return `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes(),
  ).padStart(2, '0')}`
}

function hash(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i += 1) h = (h * 33) ^ text.charCodeAt(i)
  return (h >>> 0).toString(36)
}

function minutesOfDay(value: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value)
  if (!match) return 9 * 60
  return Number(match[1]) * 60 + Number(match[2])
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

const GREETINGS = ['今天也慢慢来，我在。', '嗨皮陪着你。', '别太赶，慢慢来。']

function greetingByHour(hour: number): string {
  if (hour < 5) return '夜深了'
  if (hour < 9) return '早上好'
  if (hour < 12) return '上午好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

function pick(lines: string[]): string {
  return lines[Math.floor(Math.random() * lines.length)]
}

/** 拆句：中文标点与换行都切开，太长的句子再按逗号切一次。 */
function sentences(text: string): string[] {
  return text
    .split(/[。！？!?\n]/)
    .flatMap((part) => (part.length > 48 ? part.split(/[，,；;]/) : [part]))
    .map((part) => part.trim())
    .filter((part) => part.length >= 4)
}

/** 从命中的句子里压出一句可读的动作短句。 */
function shortAction(sentence: string): string {
  const clean = sentence
    .replace(/^(好的|好|行|可以|另外|顺便|记得|别忘了|提醒你|建议你?|那么|所以)[，,]?\s*/g, '')
    .replace(/^(我|我们)(会|要|来|再)?\s*/, '')
    .replace(/[，,。；;]+$/, '')
  return clean.length > 26 ? `${clean.slice(0, 26)}…` : clean
}

/** 从消息 content 里抽纯文本。 */
function textOf(content: unknown): string {
  if (!Array.isArray(content)) return ''
  return content
    .filter((block): block is { type: string; text: string } => {
      return Boolean(block && typeof block === 'object' && (block as { type?: unknown }).type === 'text')
    })
    .filter((block) => typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
    .trim()
}

function dayStartOf(now: number): number {
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

function normalizePriceRule(raw: unknown): Partial<PriceRule> | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const record = raw as Record<string, unknown>
  const out: Partial<PriceRule> = {}
  for (const key of [
    'inputCnyPerMillion',
    'cacheReadCnyPerMillion',
    'cacheWriteCnyPerMillion',
    'outputCnyPerMillion',
  ] as const) {
    const value = Number(record[key])
    if (Number.isFinite(value) && value >= 0) out[key] = value
  }
  return Object.keys(out).length ? out : undefined
}

/** 重复提醒的下一次触发时间；once 返回 null。 */
function nextReminderAt(reminder: Reminder, from: number): number | null {
  if (reminder.repeat === 'once') return null
  if (reminder.repeat === 'interval') {
    const minutes = Math.max(1, Math.round(reminder.intervalMinutes || 60))
    return from + minutes * 60_000
  }
  const base = new Date(reminder.at)
  const hour = base.getHours()
  const minute = base.getMinutes()
  for (let offset = 1; offset <= 14; offset += 1) {
    const candidate = new Date(from)
    candidate.setDate(candidate.getDate() + offset)
    candidate.setHours(hour, minute, 0, 0)
    const weekday = candidate.getDay()
    if (reminder.repeat === 'daily') return candidate.getTime()
    if (reminder.repeat === 'weekdays' && weekday >= 1 && weekday <= 5) return candidate.getTime()
    if (reminder.repeat === 'weekly') {
      const weekdays = reminder.weekdays?.length ? reminder.weekdays : [base.getDay()]
      if (weekdays.includes(weekday)) return candidate.getTime()
    }
  }
  return from + 24 * 60 * 60_000
}

export class PetEngine {
  private readonly file: string
  private settings: Settings
  private reminders: Reminder[] = []
  private reading: ReadingEntry[] = []
  private seen = new Set<string>()
  private queue: Candidate[] = []
  private active: PetBubble | null = null
  private agent: AgentState = 'idle'
  private toolName: string | undefined
  private version = 0
  private seq = 0
  private lastActivity = Date.now()
  private sitNextAt = Date.now() + DEFAULT_SETTINGS.sitIntervalMinutes * 60_000
  private doneTimer: NodeJS.Timeout | null = null
  private tickTimer: NodeJS.Timeout | null = null
  private firedWater = new Set<string>()
  private rejects = 0
  private lastPoll = 0
  private sessionOff: (() => void) | null = null
  private weather: WeatherBrief | null = null
  private weatherState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle'
  private weatherTimer: NodeJS.Timeout | null = null
  private briefPending = false
  /** 单实例锁：网页版和桌面端同时开着时，只有抢到锁的实例能写状态、发提醒。 */
  private lockFile: string
  private holdsLock = false
  private passive = false

  /** 任务与用量 */
  private sessionId = ''
  private currentModel = ''
  private sessionModels = new Map<string, string>()
  private currentTask: TaskCard | null = null
  private tasks = new Map<string, TaskCard>()
  private stepStartedAt = new Map<string, number>()
  private sessionSegments: UsageSegment[] = []
  private liveSessions = new Map<string, UsageSegment[]>()
  private todayScanned: ScannedToday | null = null
  private todayLoading = false
  private lastScanAt = 0
  private todayDayStart = dayStartOf(Date.now())

  /** 余额 */
  private ctxRef: unknown = null
  private balance: BalanceInfo = emptyBalance()
  private balanceLoading = false
  private lastBalanceAt = 0
  private warnedDay = ''
  private balanceTimer: NodeJS.Timeout | null = null
  private scanTimer: NodeJS.Timeout | null = null

  /** 任务完成/余额提醒遇到其它气泡时排队。 */
  private noticeQueue: Array<{
    kind: PetBubble['kind']
    text: string
    actions: BubbleAction[]
    extra?: Partial<PetBubble>
  }> = []

  constructor() {
    const home = process.env.DSH_HOME || join(homedir(), '.dsh')
    this.file = join(home, 'corgi-pet', 'state.json')
    this.lockFile = join(home, 'corgi-pet', 'instance.lock')
    const loaded = this.load()
    this.settings = loaded.settings
    this.reminders = loaded.reminders
    this.seen = new Set(loaded.seen || [])
    if (loaded.billing?.balance) this.balance = loaded.billing.balance
    if (loaded.billing?.warnedDay) this.warnedDay = loaded.billing.warnedDay
  }

  private normalizeSettings(raw: Partial<Settings> | undefined): Settings {
    const next: Settings = { ...DEFAULT_SETTINGS, ...(raw || {}) }
    next.lowBalanceThreshold = Math.min(
      1_000_000,
      Math.max(0, Math.round(Number(next.lowBalanceThreshold) || 0)),
    )
    next.balanceRefreshSeconds = Math.min(
      3600,
      Math.max(15, Math.round(Number(next.balanceRefreshSeconds) || 60)),
    )
    next.quietMinutes = Math.min(480, Math.max(1, Math.round(Number(next.quietMinutes) || 60)))
    next.balanceMode = next.balanceMode === 'manual' ? 'manual' : 'auto'
    next.dshHome = typeof next.dshHome === 'string' ? next.dshHome.trim().slice(0, 500) : ''
    next.scanMaxSessions = Math.min(
      500,
      Math.max(20, Math.round(Number(next.scanMaxSessions) || 200)),
    )
    next.peakMultiplier = Math.min(10, Math.max(1, Number(next.peakMultiplier) || 2))
    next.peakWindows =
      typeof next.peakWindows === 'string' && next.peakWindows.trim() !== ''
        ? next.peakWindows.slice(0, 80)
        : DEFAULT_SETTINGS.peakWindows
    next.apiKey = typeof next.apiKey === 'string' ? next.apiKey : ''
    next.priceFlash = normalizePriceRule(next.priceFlash)
    next.pricePro = normalizePriceRule(next.pricePro)
    // 环境变量显式指定的端口优先于上次落盘的值，方便一台机器跑多个 dsh。
    const envPort = Number(process.env.DSH_CORGI_PET_PORT)
    if (Number.isInteger(envPort) && envPort > 0 && envPort <= 65535) next.port = envPort
    return next
  }

  private normalizeReminder(raw: unknown): Reminder | null {
    if (!raw || typeof raw !== 'object') return null
    const item = raw as Partial<Reminder>
    if (typeof item.id !== 'string' || typeof item.text !== 'string') return null
    const at = Number(item.at)
    if (!Number.isFinite(at)) return null
    const repeat: RepeatType =
      item.repeat === 'daily' || item.repeat === 'weekly' || item.repeat === 'weekdays' || item.repeat === 'interval'
        ? item.repeat
        : 'once'
    const status =
      item.status === 'done' || item.status === 'dismissed' || item.status === 'pending' ? item.status : 'pending'
    return {
      id: item.id,
      text: item.text,
      at,
      source: item.source === 'detected' ? 'detected' : 'manual',
      status,
      repeat,
      weekdays: Array.isArray(item.weekdays)
        ? item.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
        : undefined,
      intervalMinutes:
        Number.isFinite(Number(item.intervalMinutes)) && Number(item.intervalMinutes) > 0
          ? Math.round(Number(item.intervalMinutes))
          : undefined,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : status === 'pending',
      evidence: typeof item.evidence === 'string' ? item.evidence : undefined,
      fingerprint: typeof item.fingerprint === 'string' ? item.fingerprint : undefined,
      firedAt: Number.isFinite(Number(item.firedAt)) ? Number(item.firedAt) : undefined,
      createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : Date.now(),
    }
  }

  private load(): Persisted {
    try {
      if (!existsSync(this.file)) return { settings: { ...DEFAULT_SETTINGS }, reminders: [] }
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Persisted>
      const reminders = Array.isArray(parsed.reminders)
        ? parsed.reminders.map((item) => this.normalizeReminder(item)).filter((item): item is Reminder => Boolean(item))
        : []
      return {
        settings: this.normalizeSettings(parsed.settings),
        reminders,
        seen: Array.isArray(parsed.seen) ? parsed.seen.filter((item) => typeof item === 'string') : [],
        billing: parsed.billing && typeof parsed.billing === 'object' ? parsed.billing : undefined,
      }
    } catch {
      return { settings: { ...DEFAULT_SETTINGS }, reminders: [] }
    }
  }

  private save(): void {
    // 备用实例不能覆盖主实例的状态文件。
    if (this.passive) return
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const data: Persisted = {
        settings: this.settings,
        reminders: this.reminders,
        seen: [...this.seen].slice(-SEEN_LIMIT),
        billing: { balance: this.balance, warnedDay: this.warnedDay },
      }
      writeFileSync(this.file, JSON.stringify(data, null, 2), 'utf8')
      try {
        chmodSync(this.file, 0o600)
      } catch {
        // 某些文件系统不支持 chmod；不影响功能。
      }
    } catch {
      // 落盘失败不影响主流程；桌宠是尽力而为的本地能力。
    }
  }

  private touch(): void {
    this.version += 1
  }

  /**
   * 从磁盘重新载入状态。
   * 外部改过 state.json 后（例如手工清理提醒），进程内存里仍是旧副本，
   * 下一次 save() 会把旧副本写回去；调用 reload() 不用重启桌宠即可对齐。
   */
  reload(): void {
    const loaded = this.load()
    this.settings = loaded.settings
    this.reminders = loaded.reminders
    this.seen = new Set(loaded.seen || [])
    if (loaded.billing?.balance) this.balance = loaded.billing.balance
    if (loaded.billing?.warnedDay) this.warnedDay = loaded.billing.warnedDay
    this.active = null
    this.touch()
  }

  private nextId(prefix: string): string {
    this.seq += 1
    return `${prefix}_${Date.now().toString(36)}_${this.seq}`
  }

  private quiet(): boolean {
    return this.settings.quietUntil > Date.now()
  }

  /** 订阅宿主会话事件。 */
  attach(ctx: unknown): void {
    this.ctxRef = ctx
    const anyCtx = ctx as {
      on?: (name: string, listener: (...args: any[]) => void) => (() => void) | void
    }
    if (!anyCtx.on) return
    this.passive = !this.acquireLock()
    if (this.passive) {
      console.info('[dsh-corgi-pet] another instance is running; reminders stay read-only here')
    }
    const off = anyCtx.on('session/event', (session: any, event: any) => {
      this.onSessionEvent(session, event)
    })
    if (typeof off === 'function') this.sessionOff = off
    this.tickTimer = setInterval(() => this.tick(), 10_000)
    this.balanceTimer = setInterval(() => void this.refreshBalance(false), 15_000)
    this.scanTimer = setInterval(() => void this.scanTodayUsage(false), 15_000)
    void this.refreshWeather()
    this.weatherTimer = setInterval(() => void this.refreshWeather(), 30 * 60_000)
    void this.refreshBalance(true)
    void this.scanTodayUsage(true)
    this.tick()
  }

  dispose(): void {
    if (this.doneTimer) clearTimeout(this.doneTimer)
    if (this.tickTimer) clearInterval(this.tickTimer)
    if (this.weatherTimer) clearInterval(this.weatherTimer)
    if (this.balanceTimer) clearInterval(this.balanceTimer)
    if (this.scanTimer) clearInterval(this.scanTimer)
    this.doneTimer = null
    this.tickTimer = null
    this.weatherTimer = null
    this.balanceTimer = null
    this.scanTimer = null
    this.sessionOff?.()
    this.sessionOff = null
    this.releaseLock()
  }

  /**
   * 抢本机实例锁。已有存活实例时返回 false，当前实例降级为只读：
   * 不扫描对话、不发提醒、不写 state.json，但界面仍能通过 43110 读到主实例。
   */
  private acquireLock(): boolean {
    try {
      mkdirSync(dirname(this.lockFile), { recursive: true })
    } catch {
      this.holdsLock = true
      return true
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const fd = openSync(this.lockFile, 'wx')
        try {
          writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }))
        } finally {
          closeSync(fd)
        }
        this.holdsLock = true
        return true
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
          // 锁文件不可写也让它跑，不能因为权限问题把桌宠整个停掉。
          this.holdsLock = true
          return true
        }
        try {
          const raw = JSON.parse(readFileSync(this.lockFile, 'utf8')) as { pid?: unknown }
          const pid = typeof raw.pid === 'number' ? raw.pid : NaN
          if (!Number.isFinite(pid)) throw new Error('bad lock')
          process.kill(pid, 0)
          if (pid !== process.pid) return false
          // 同一个进程里的旧实例（插件热重载）：接管它的锁。
          
        } catch (probe) {
          if ((probe as NodeJS.ErrnoException).code === 'EPERM') return false
        }
        try {
          unlinkSync(this.lockFile)
        } catch {
          return false
        }
      }
    }
    return false
  }

  private releaseLock(): void {
    if (!this.holdsLock) return
    try {
      const raw = JSON.parse(readFileSync(this.lockFile, 'utf8')) as { pid?: unknown }
      if (raw.pid === process.pid) unlinkSync(this.lockFile)
    } catch {
      // 锁文件已被别人清掉，忽略。
    }
    this.holdsLock = false
  }

  /** 取当天天气；失败就把状态标成 failed，让简报退回无天气版本。 */
  private async refreshWeather(): Promise<void> {
    if (this.weatherState === 'loading') return
    this.weatherState = 'loading'
    const weather = await fetchWeather()
    if (weather) {
      this.weather = weather
      this.weatherState = 'ready'
    } else {
      this.weatherState = 'failed'
    }
    this.flushBrief()
  }

  private sessionIdOf(session: any): string {
    const header = session?.header
    const id = header?.id ?? session?.id ?? session?.sessionId
    return typeof id === 'string' ? id : ''
  }

  private createTask(id: string, sessionId: string, turn: number | undefined, startedAt: number): TaskCard {
    const task: TaskCard = {
      id,
      sessionId,
      turn,
      title: '',
      status: 'running',
      startedAt,
      durationMs: 0,
      toolCalls: 0,
      usage: emptySummary(),
      segments: [],
    }
    this.tasks.set(id, task)
    // 任务只在内存里保留最近 50 个，绝不落盘对话内容。
    while (this.tasks.size > 50) {
      let removed = false
      for (const key of this.tasks.keys()) {
        if (key === this.currentTask?.id) continue
        this.tasks.delete(key)
        removed = true
        break
      }
      if (!removed) break
    }
    return task
  }

  private ensureTask(sessionId: string, event: any, time: number): TaskCard {
    if (
      this.currentTask &&
      (!sessionId || !this.currentTask.sessionId || this.currentTask.sessionId === sessionId)
    ) {
      return this.currentTask
    }
    const turn = Number(event.data?.turn)
    const key = `${sessionId || 'session'}:auto:${Number.isFinite(turn) ? turn : event.seq ?? time}`
    const task = this.tasks.get(key) ?? this.createTask(key, sessionId, Number.isFinite(turn) ? turn : undefined, time)
    this.currentTask = task
    return task
  }

  private startTask(sessionId: string, event: any, time: number): void {
    const turn = Number(event.data?.turn)
    const id = `${sessionId || 'session'}:turn:${Number.isFinite(turn) ? turn : time}`
    if (this.currentTask && this.currentTask.id !== id && this.currentTask.status === 'running') {
      const previous = this.currentTask
      previous.status = 'aborted'
      previous.endedAt = time
      previous.durationMs = Math.max(0, time - previous.startedAt)
      previous.usage = summarize(previous.segments, this.settings)
    }
    let task = this.tasks.get(id)
    if (!task) {
      task = this.createTask(id, sessionId, Number.isFinite(turn) ? turn : undefined, time)
    } else {
      task.status = 'running'
      task.startedAt = time
      task.endedAt = undefined
      task.durationMs = 0
    }
    this.currentTask = task
  }

  private addUsage(usage: TokenUsage, event: any, time: number, sessionId: string): void {
    const turn = Number(event.data?.turn)
    const step = Number(event.data?.step)
    const stepKey = Number.isFinite(turn) && Number.isFinite(step) ? `${turn}/${step}` : ''
    const at = (stepKey && this.stepStartedAt.get(stepKey)) || time
    const model = this.sessionModels.get(sessionId) || this.currentModel
    const segment = segmentOf(usage, model, at, this.settings)
    if (segment.at <= 0) return

    if (this.currentTask) {
      this.currentTask.segments.push(segment)
      this.currentTask.usage = summarize(this.currentTask.segments, this.settings)
    }

    if (sessionId) {
      let list = this.liveSessions.get(sessionId)
      if (!list) {
        list = []
        this.liveSessions.set(sessionId, list)
      }
      list.push(segment)
      if (this.sessionId === sessionId) this.sessionSegments = list
      while (this.liveSessions.size > 20) {
        const first = this.liveSessions.keys().next().value
        if (!first || first === sessionId) break
        this.liveSessions.delete(first)
      }
    } else {
      this.sessionSegments.push(segment)
    }
    this.touch()
  }

  private taskMeta(task: TaskCard): string {
    const parts = [
      `用时 ${formatDuration(task.durationMs)}`,
      `${formatTokens(task.usage.totalTokens)} tokens`,
      formatCny(task.usage.costCny),
    ]
    if (task.toolCalls > 0) parts.push(`${task.toolCalls} 次工具`)
    return parts.join(' · ')
  }

  private taskCopyText(task: TaskCard): string {
    const statusLabel =
      task.status === 'done'
        ? '已完成'
        : task.status === 'error'
          ? '失败'
          : task.status === 'blocked'
            ? '等你确认'
            : '已中止'
    const usage = task.usage
    return [
      `【DeepSeek Harness】${task.title || '当前任务'}`,
      `状态：${statusLabel}`,
      `用时：${formatDuration(task.durationMs)}`,
      `Token：${usage.totalTokens}（输入 ${usage.inputTokens} / 缓存读 ${usage.cacheReadTokens} / 缓存写 ${usage.cacheWriteTokens} / 输出 ${usage.outputTokens}）`,
      `费用：${formatCny(usage.costCny)}（估算）`,
      task.summary ? `结果：${task.summary}` : '',
      task.error ? `错误：${task.error}` : '',
    ]
      .filter(Boolean)
      .join('\n')
  }

  private finishTask(session: any, event: any, time: number, sessionId: string): void {
    const kind = event.data?.reason?.kind
    const status: TaskStatus =
      kind === 'completed' || kind === 'max-tokens'
        ? 'done'
        : kind === 'error'
          ? 'error'
          : kind === 'blocked'
            ? 'blocked'
            : 'aborted'
    const task = this.currentTask

    // 其它会话的 turn/end 不能拿来结束当前会话的任务卡片。
    if (task && sessionId && task.sessionId && task.sessionId !== sessionId) {
      if (status === 'done') this.setAgent('done')
      else if (status === 'error') this.setAgent('error')
      else if (status === 'blocked') this.setAgent('waiting')
      else this.setAgent('idle')
      return
    }

    if (!task) {
      if (status === 'done') {
        this.setAgent('done')
        this.scan(session, event)
        this.doneTimer = setTimeout(() => {
          if (this.agent === 'done') this.setAgent('idle')
        }, 8_000)
      } else if (status === 'error') {
        this.setAgent('error')
        this.pushBubble('error', '这一下卡住了。要不要换个法子再来一次？', [
          { id: 'retry', label: '重试', primary: true },
          { id: 'later', label: '先放放' },
        ])
      } else if (status === 'blocked') {
        this.setAgent('waiting')
      } else {
        this.setAgent('idle')
      }
      return
    }

    task.status = status
    task.endedAt = time
    task.durationMs = Math.max(0, time - task.startedAt)
    task.usage = summarize(task.segments, this.settings)
    if (status === 'error') {
      const error = event.data?.reason?.error
      task.error =
        (typeof error?.message === 'string' && error.message) ||
        (typeof error?.reason === 'string' && error.reason) ||
        '这一下卡住了'
    }
    this.currentTask = null

    if (status === 'done') {
      this.setAgent('done')
      this.scan(session, event)
      this.doneTimer = setTimeout(() => {
        if (this.agent === 'done') this.setAgent('idle')
      }, 8_000)
    } else if (status === 'error') {
      this.setAgent('error')
    } else if (status === 'blocked') {
      this.setAgent('waiting')
    } else {
      this.setAgent('idle')
    }

    if (status === 'aborted') return

    const title = task.title || '当前任务'
    const text =
      status === 'done'
        ? `「${title}」完成了。`
        : status === 'error'
          ? `「${title}」失败了。`
          : `「${title}」要你看一眼。`
    const actions: BubbleAction[] = []
    if (status === 'done') actions.push({ id: 'copy', label: '复制摘要' })
    if (status === 'error') actions.push({ id: 'copy-error', label: '复制错误' })
    actions.push({ id: 'dismiss', label: '知道啦', primary: true })
    const bubbleKind: PetBubble['kind'] = status === 'error' ? 'error' : status === 'blocked' ? 'confirm' : 'task'
    const extra = {
      meta: this.taskMeta(task),
      copyText: this.taskCopyText(task),
      taskId: task.id,
    }

    if (this.active && this.active.taskId !== task.id) {
      this.enqueue({ kind: bubbleKind, text, actions, extra })
    } else {
      this.pushBubble(bubbleKind, text, actions, extra)
    }
  }

  private enqueue(entry: {
    kind: PetBubble['kind']
    text: string
    actions: BubbleAction[]
    extra?: Partial<PetBubble>
  }): void {
    this.noticeQueue.push(entry)
    if (this.noticeQueue.length > 10) this.noticeQueue.shift()
  }

  private flushQueue(): boolean {
    if (this.active || !this.noticeQueue.length || this.quiet()) return false
    const next = this.noticeQueue.shift()
    if (!next) return false
    this.pushBubble(next.kind, next.text, next.actions, next.extra)
    return true
  }

  private isLowBalance(): boolean {
    const total = Number(this.balance.total)
    return this.balance.available && Number.isFinite(total) && total < this.settings.lowBalanceThreshold
  }

  private async refreshBalance(force: boolean): Promise<void> {
    if (this.passive || this.balanceLoading) return
    const now = Date.now()
    const interval = Math.max(15, this.settings.balanceRefreshSeconds) * 1000
    if (!force && now - this.lastBalanceAt < interval) return
    this.balanceLoading = true
    this.touch()
    try {
      const result = await queryBalance(
        this.ctxRef as { get?: (name: string) => unknown },
        this.settings.apiKey,
        this.settings.balanceMode,
      )
      this.lastBalanceAt = Date.now()
      if (result.balance.available || result.balance.source !== 'none') {
        this.balance = result.balance
      } else if (!this.balance.available || this.settings.balanceMode === 'manual') {
        this.balance = result.balance
      } else {
        // 自动模式之前拿到过余额，这次失败就保留旧值，只补一条错误说明。
        this.balance = { ...this.balance, error: result.error }
      }
      this.save()
      this.maybeWarnLowBalance()
    } finally {
      this.balanceLoading = false
      this.touch()
    }
  }

  private maybeWarnLowBalance(): void {
    if (!this.isLowBalance()) return
    const today = dayKey(new Date())
    if (this.warnedDay === today) return
    this.warnedDay = today
    this.save()
    const text = `主人，DeepSeek 余额只剩 ¥${this.balance.total} 了，记得充一下。`
    const actions: BubbleAction[] = [{ id: 'dismiss', label: '知道啦', primary: true }]
    if (this.active) this.enqueue({ kind: 'info', text, actions })
    else this.pushBubble('info', text, actions)
  }

  private async scanTodayUsage(force: boolean): Promise<void> {
    if (this.passive || this.todayLoading) return
    if (!force && Date.now() - this.lastScanAt < 60_000) return
    this.todayLoading = true
    this.touch()
    try {
      const home =
        this.settings.dshHome.trim() || process.env.DSH_HOME || join(homedir(), '.dsh')
      const result = await scanToday({
        dshHome: home,
        settings: this.settings,
        excludeSessionIds: [...this.liveSessions.keys()],
        now: Date.now(),
        maxSessions: this.settings.scanMaxSessions,
      })
      if (!this.passive) {
        this.todayScanned = result
        this.lastScanAt = Date.now()
      }
    } catch {
      // 扫描失败只影响「今日」数字，不影响余额和当前会话。
    } finally {
      this.todayLoading = false
      this.touch()
    }
  }

  private billingSnapshot(): BillingSnapshot {
    const settings = this.settings
    const dayStart = dayStartOf(Date.now())
    const live: UsageSegment[] = []
    if (this.liveSessions.size > 0) {
      for (const list of this.liveSessions.values()) {
        for (const segment of list) {
          if (segment.at >= dayStart) live.push(segment)
        }
      }
    } else {
      for (const segment of this.sessionSegments) {
        if (segment.at >= dayStart) live.push(segment)
      }
    }
    const today = summarize([...(this.todayScanned?.segments ?? []), ...live], settings)
    const session = summarize(this.sessionSegments, settings)
    let liveSessions = 0
    for (const list of this.liveSessions.values()) {
      if (list.some((segment) => segment.at >= dayStart)) liveSessions += 1
    }
    return {
      balance: this.balance,
      balanceLoading: this.balanceLoading,
      today: {
        ...today,
        sessions: (this.todayScanned?.sessions ?? 0) + liveSessions,
        partial: this.todayScanned?.partial ?? false,
        loading: this.todayLoading,
        scannedAt: this.todayScanned?.scannedAt ?? 0,
      },
      session: {
        ...session,
        model: modelLabel(this.sessionModels.get(this.sessionId) || this.currentModel),
      },
      priceMode: isPeakAt(Date.now(), settings) && peakMultiplierOf(settings) > 1 ? 'peak' : 'offpeak',
      lowBalance: this.isLowBalance(),
      threshold: settings.lowBalanceThreshold,
    }
  }

  private onSessionEvent(session: any, event: any): void {
    if (!event || !event.type) return
    const now = Date.now()
    const time = Number(event.time) || now
    const sessionId = this.sessionIdOf(session)
    if (sessionId && sessionId !== this.sessionId) {
      this.sessionId = sessionId
      this.sessionSegments = this.liveSessions.get(sessionId) ?? []
    }

    switch (event.type) {
      case 'turn/start':
        this.startTask(sessionId, event, time)
        this.setAgent('thinking')
        break
      case 'request/header': {
        const model = event.data?.header?.config?.model
        if (typeof model === 'string' && model !== '') {
          this.currentModel = model
          if (sessionId) this.sessionModels.set(sessionId, model)
        }
        break
      }
      case 'request/context': {
        const model = event.data?.model
        if (typeof model === 'string' && model !== '') {
          this.currentModel = model
          if (sessionId) this.sessionModels.set(sessionId, model)
        }
        break
      }
      case 'step/start': {
        const turn = Number(event.data?.turn)
        const step = Number(event.data?.step)
        if (Number.isFinite(turn) && Number.isFinite(step)) {
          this.stepStartedAt.set(`${turn}/${step}`, time)
        }
        this.ensureTask(sessionId, event, time)
        this.setAgent('thinking')
        break
      }
      case 'assistant/message': {
        this.ensureTask(sessionId, event, time)
        const text = textOf(event.data?.message?.content)
        if (text && this.currentTask) this.currentTask.summary = text.slice(0, 240)
        if (event.data?.usage) {
          this.addUsage(event.data.usage as TokenUsage, event, time, sessionId)
        }
        break
      }
      case 'tool/call':
        this.toolName = typeof event.data?.name === 'string' ? event.data.name : undefined
        if (this.currentTask && (!sessionId || this.currentTask.sessionId === sessionId)) {
          this.currentTask.toolCalls += 1
          this.currentTask.tool = this.toolName
        }
        this.setAgent('tool')
        break
      case 'tool/result':
        this.setAgent('thinking')
        break
      case 'user/message':
        this.lastActivity = now
        this.sitNextAt = now + this.settings.sitIntervalMinutes * 60_000
        if (event.data?.source?.kind === 'user') {
          this.ensureTask(sessionId, event, time)
          if (this.currentTask && !this.currentTask.title) {
            const text = textOf(event.data?.content)
            this.currentTask.title = text ? text.replace(/\s+/g, ' ').slice(0, 24) : '当前任务'
          }
        }
        break
      case 'turn/end':
        this.finishTask(session, event, time, sessionId)
        break
      default:
        break
    }
  }

  private setAgent(state: AgentState): void {
    if (this.agent === state) return
    this.agent = state
    this.touch()
  }

  /** 扫最近几轮里的候选提醒。只在开关打开时执行。 */
  private scan(session: any, endEvent: any): void {
    if (this.passive || !this.settings.detection) return
    let events: any[] = []
    try {
      events = typeof session?.snapshotEvents === 'function' ? session.snapshotEvents() : []
    } catch {
      events = []
    }
    if (!events.length) return

    const messages = events
      .filter((item) => item.type === 'user/message' || item.type === 'assistant/message')
      .filter((item) => {
        if (item.type === 'user/message') return item.data?.source?.kind === 'user'
        return true
      })
      .slice(-10)

    const found: Candidate[] = []
    for (const item of messages) {
      const message = item.type === 'user/message' ? item.data : item.data?.message
      const blocks = Array.isArray(message?.content) ? message.content : []
      const text = blocks
        .filter((block: any) => block?.type === 'text' && typeof block.text === 'string')
        .map((block: any) => block.text as string)
        .join('\n')
      if (!text) continue

      const base = new Date(Number(item.time) || Number(endEvent?.time) || Date.now())
      for (const sentence of sentences(text)) {
        if (!ACTION_WORDS.test(sentence) && !/(提醒|记得|别忘了)/.test(sentence)) continue
        const when = parseWhen(sentence, base)
        if (!when) continue

        const evidence = sentence.slice(0, 90)
        // 指纹只跟「动作 + 时间标签」有关，跟绝对毫秒无关：
        // 同一句话被流式重发、或重启后重扫旧消息，都不会再算成一条新提醒。
        const fingerprint = hash(`${shortAction(sentence)}|${when.label}`)
        if (this.seen.has(fingerprint)) continue
        if (this.reading.some((item) => item.evidence === evidence && item.when === when.label)) continue
        if (this.queue.some((item) => item.fingerprint === fingerprint)) continue
        if (this.reminders.some((item) => item.status === 'pending' && item.fingerprint === fingerprint)) continue
        this.seen.add(fingerprint)
        if (this.seen.size > SEEN_LIMIT) {
          const first = this.seen.values().next().value
          if (first) this.seen.delete(first)
        }

        const entry: ReadingEntry = {
          id: this.nextId('r'),
          at: base.getTime(),
          evidence,
          text: shortAction(sentence),
          when: when.label,
          applied: false,
        }
        this.reading.unshift(entry)
        if (this.reading.length > 20) this.reading.length = 20

        found.push({
          id: entry.id,
          text: entry.text,
          at: when.at,
          atLabel: when.label,
          precision: when.precision,
          evidence,
          confidence: when.precision === 'exact' ? 0.9 : 0.65,
          fingerprint,
          createdAt: Date.now(),
        })
      }
    }

    if (!found.length) return
    this.save()
    found.sort((a, b) => b.confidence - a.confidence)
    this.queue.push(...found)
    this.askNext()
  }

  private askNext(): void {
    if (this.quiet()) return
    if (this.active && this.active.kind === 'detected') return
    const candidate = this.queue.shift()
    if (!candidate) return
    const more = this.queue.length
    const suffix = more > 0 ? `（还有 ${more} 条候选）` : ''
    this.pushBubble(
      'detected',
      `刚才那段里有个「${candidate.text}」，时间在${candidate.atLabel}，要记成提醒吗？${suffix}`,
      [
        { id: 'save-detected', label: '记下来', primary: true },
        { id: 'edit-detected', label: '改时间' },
        { id: 'discard-detected', label: '不用了' },
      ],
      { candidate },
    )
  }

  private pushBubble(
    kind: PetBubble['kind'],
    text: string,
    actions: BubbleAction[],
    extra?: Partial<PetBubble>,
  ): void {
    // 同一条内容紧接着又推一次时，只续时间，不生成新气泡。
    if (
      this.active &&
      this.active.kind === kind &&
      this.active.text === text &&
      this.active.taskId === extra?.taskId
    ) {
      this.active.createdAt = Date.now()
      this.touch()
      return
    }
    this.active = {
      id: this.nextId('b'),
      kind,
      who: '嗨皮',
      text,
      actions,
      createdAt: Date.now(),
      ...extra,
    }
    this.touch()
  }

  private waterText(date = new Date()): string {
    const drink = drinkSuggestion(date, this.weather)
    const weatherClause = this.weather
      ? this.weather.max >= 28
        ? '天有点热，'
        : this.weather.min <= 5
          ? '天冷，'
          : this.weather.humidity <= 35
            ? '空气干，'
            : ''
      : ''
    const tails = [
      '小口慢慢喝，别等口渴才想起。',
      '一口一口来，嗨皮陪你喝。',
      '喝完动一动，别一直坐着。',
    ]
    return `主人，该喝水啦～${weatherClause}今天建议来点${drink}，${pick(tails)}`
  }

  private sitText(minutes: number): string {
    const tips = [
      '起来走两圈，转转肩颈、伸个懒腰，别让腰先抗议。',
      '站起来活动活动筋骨：扩扩胸、踮踮脚，走几步再回来。',
      '去接杯水，顺便走几圈，把肩背拉开，回来更清醒。',
    ]
    return `主人，已经坐了 ${minutes} 分钟啦～${pick(tips)}`
  }

  /** 简报：问候 + 天气 + 生活提醒。 */
  private dailyText(now = new Date()): string {
    const greet = greetingByHour(now.getHours())
    const weather = this.weather
    if (!weather) {
      return `主人，${greet}呀～新的一天开始啦。记得喝水、起来活动活动，嗨皮会一直陪着你。`
    }
    const tips = weatherTips(weather).slice(0, 2).join('，')
    return `主人，${greet}呀～今天${weather.city}${weather.desc}，${weather.min}~${weather.max}℃，${tips}。${pick(GREETINGS)}`
  }

  private briefBubble(): void {
    this.briefPending = false
    this.pushBubble('reminder', this.dailyText(), [{ id: 'later', label: '知道啦', primary: true }])
  }

  /**
   * 简报播报。force 是用户点「简报」的主动触发，立即播；
   * 非 force 是重新进入界面时的自动播报，遇到安静模式或现有气泡就先排队。
   */
  private requestBrief(force: boolean): void {
    if (force) {
      this.briefBubble()
      return
    }
    if (this.quiet()) return
    if (this.active || this.weatherState === 'idle' || this.weatherState === 'loading') {
      this.briefPending = true
      return
    }
    this.briefBubble()
  }

  /** 排队中的简报：等气泡清掉、天气就绪后再播。 */
  private flushBrief(): boolean {
    if (!this.briefPending) return false
    if (this.quiet() || this.active) return false
    if (this.weatherState === 'idle' || this.weatherState === 'loading') return false
    this.briefBubble()
    return true
  }

  private createReminder(input: {
    text: string
    at: number
    source: Reminder['source']
    evidence?: string
    fingerprint?: string
    repeat?: RepeatType
    weekdays?: number[]
    intervalMinutes?: number
    enabled?: boolean
  }): Reminder {
    const reminder: Reminder = {
      id: this.nextId('m'),
      text: input.text,
      at: input.at,
      source: input.source,
      status: 'pending',
      repeat: input.repeat ?? 'once',
      weekdays: input.weekdays,
      intervalMinutes: input.intervalMinutes,
      enabled: input.enabled ?? true,
      evidence: input.evidence,
      fingerprint: input.fingerprint,
      createdAt: Date.now(),
    }
    this.reminders.push(reminder)
    if (this.reading.length && input.evidence) {
      const entry = this.reading.find((item) => item.evidence === input.evidence)
      if (entry) entry.applied = true
    }
    this.save()
    this.touch()
    return reminder
  }

  /** 外部工具 / 客户端动作的统一入口。 */
  act(bubbleId: string | undefined, action: string, value?: string): void {
    if (action === 'clear-reading') {
      this.reading = []
      this.touch()
      return
    }
    if (action === 'reset-today') {
      this.firedWater.clear()
      this.touch()
      return
    }
    if (action === 'refresh-billing') {
      void this.refreshBalance(true)
      return
    }
    if (action === 'rescan-today') {
      void this.scanTodayUsage(true)
      return
    }
    // 复制由浏览器半边直接写剪贴板，不关闭气泡。
    if (action === 'copy' || action === 'copy-error') return

    // value 为 'auto' 表示重新进入界面自动播报，其余是用户点「简报」。
    if (action === 'brief') {
      this.requestBrief(value !== 'auto')
      return
    }

    // 宠物头顶的快捷指令：用户主动触发，不受安静模式拦截。
    if (action === 'quick-water') {
      this.pushBubble('reminder', this.waterText(), [
        { id: 'done', label: '喝了', primary: true },
        { id: 'snooze', label: '过会儿' },
      ])
      return
    }
    if (action === 'quick-sit') {
      const minutes = Math.max(1, Math.round((Date.now() - this.lastActivity) / 60_000))
      this.pushBubble('reminder', this.sitText(minutes), [
        { id: 'done', label: '起来了', primary: true },
        { id: 'snooze', label: '再坐会儿' },
      ])
      return
    }
    if (action === 'quick-quiet') {
      if (this.quiet()) {
        this.settings.quietUntil = 0
        this.save()
        this.pushBubble('info', '好，不安静了。', [])
      } else {
        const minutes = Math.max(1, this.settings.quietMinutes || 60)
        this.settings.quietUntil = Date.now() + minutes * 60_000
        this.save()
        this.pushBubble('info', `好，安静 ${minutes} 分钟。想提前结束就在设置里关掉。`, [])
      }
      return
    }

    const bubble = this.active
    if (!bubble || (bubbleId && bubble.id !== bubbleId)) return
    this.active = null
    this.touch()

    switch (action) {
      case 'save-detected': {
        if (!bubble.candidate) break
        const candidate = bubble.candidate
        this.createReminder({
          text: candidate.text,
          at: candidate.at,
          source: 'detected',
          evidence: candidate.evidence,
          fingerprint: candidate.fingerprint,
        })
        this.rejects = 0
        this.pushBubble('info', `记下了：${candidate.text}（${candidate.atLabel}）`, [])
        setTimeout(() => this.askNext(), 1_200)
        break
      }
      case 'edit-detected': {
        if (!bubble.candidate) break
        this.pushBubble('edit', '想改到什么时候？', [
          { id: 'confirm-edit', label: '就这个时间', primary: true },
          { id: 'discard-detected', label: '算了' },
        ], { candidate: bubble.candidate })
        break
      }
      case 'confirm-edit': {
        if (!bubble.candidate) break
        const at = value ? Date.parse(value) : bubble.candidate.at
        const candidate = bubble.candidate
        this.createReminder({
          text: candidate.text,
          at: Number.isFinite(at) ? at : candidate.at,
          source: 'detected',
          evidence: candidate.evidence,
          fingerprint: candidate.fingerprint,
        })
        this.pushBubble('info', `记下了：${candidate.text}（${stamp(new Date(Number.isFinite(at) ? at : candidate.at))}）`, [])
        setTimeout(() => this.askNext(), 1_200)
        break
      }
      case 'discard-detected':
        this.rejects += 1
        if (this.rejects >= 3) {
          const tomorrow = new Date()
          tomorrow.setHours(24, 0, 0, 0)
          this.settings.quietUntil = tomorrow.getTime()
          this.save()
          this.pushBubble('info', '好，今天不问了。想开的时候在设置里叫我。', [])
        } else {
          setTimeout(() => this.askNext(), 600)
        }
        break
      case 'done': {
        const reminder = this.reminders.find((item) => item.id === bubble.reminderId)
        if (reminder) {
          const next = nextReminderAt(reminder, Date.now())
          if (next !== null) {
            reminder.at = next
            reminder.firedAt = undefined
            reminder.status = 'pending'
            reminder.enabled = true
          } else {
            reminder.status = 'done'
          }
        }
        this.save()
        this.pushBubble('info', '好，这条划掉了。', [])
        break
      }
      case 'snooze': {
        const reminder = this.reminders.find((item) => item.id === bubble.reminderId)
        if (reminder) {
          reminder.at = Date.now() + 5 * 60_000
          reminder.firedAt = undefined
          reminder.status = 'pending'
          reminder.enabled = true
        }
        this.save()
        this.pushBubble('info', '好，5 分钟后再提。', [])
        break
      }
      case 'dismiss': {
        const reminder = this.reminders.find((item) => item.id === bubble.reminderId)
        if (reminder) {
          reminder.status = 'dismissed'
          reminder.enabled = false
        }
        this.save()
        break
      }
      default:
        break
    }
    this.flushQueue()
  }

  /** 定时器：到点提醒 + 喝水 / 久坐节律。 */
  private tick(): void {
    // 备用实例每秒都在等主实例退出，退出了就自动接管。
    if (this.passive) {
      if (!this.acquireLock()) return
      this.passive = false
    }
    if (this.quiet()) return
    const now = Date.now()

    // 跨天：清掉今日扫描结果和喝水节律，重新扫一遍。
    const dayStart = dayStartOf(now)
    if (dayStart !== this.todayDayStart) {
      this.todayDayStart = dayStart
      this.todayScanned = null
      this.lastScanAt = 0
      this.firedWater.clear()
      void this.scanTodayUsage(true)
    }

    // 无选项的气泡 5 分钟后自行收起；任务卡片停留久一点，好让主人看清费用。
    if (this.active && (this.active.kind === 'info' || this.active.kind === 'done') && now - this.active.createdAt > 5000) {
      this.active = null
      this.touch()
    } else if (this.active?.kind === 'task' && now - this.active.createdAt > 60_000) {
      this.active = null
      this.touch()
    }

    for (const reminder of this.reminders) {
      if (!reminder.enabled || reminder.status !== 'pending' || reminder.firedAt) continue
      if (reminder.at > now) continue
      if (now - reminder.at > 15 * 60_000) {
        const next = nextReminderAt(reminder, now)
        reminder.at = next ?? now + 5 * 60_000
        this.save()
        continue
      }
      reminder.firedAt = now
      this.save()
      this.pushBubble('reminder', `主人，提醒你一下～${reminder.text}`, [
        { id: 'done', label: '做完了', primary: true },
        { id: 'snooze', label: '5 分钟后再提' },
        { id: 'dismiss', label: '今天不再提' },
      ], { reminderId: reminder.id })
      return
    }

    // 任务完成 / 低余额提醒排在用户提醒之后。
    if (this.flushQueue()) return

    // 排队中的简报排在用户提醒之后、喝水/久坐之前播。
    if (this.flushBrief()) return

    if (this.settings.water) {
      const start = minutesOfDay(this.settings.workStart)
      const end = minutesOfDay(this.settings.workEnd)
      const interval = Math.max(15, this.settings.waterIntervalMinutes)
      const date = new Date(now)
      const current = date.getHours() * 60 + date.getMinutes()
      for (let slot = start; slot <= end; slot += interval) {
        if (current < slot || current - slot > 5) continue
        const key = `${dayKey(date)}-${slot}`
        if (this.firedWater.has(key)) continue
        this.firedWater.add(key)
        this.pushBubble('reminder', this.waterText(date), [
          { id: 'done', label: '喝了', primary: true },
          { id: 'snooze', label: '过会儿' },
        ])
        return
      }
    }

    if (this.settings.sit && now >= this.sitNextAt) {
      this.sitNextAt = now + this.settings.sitIntervalMinutes * 60_000
      const minutes = Math.max(1, Math.round((now - this.lastActivity) / 60_000))
      this.pushBubble('reminder', this.sitText(minutes), [
        { id: 'done', label: '起来了', primary: true },
        { id: 'snooze', label: '再坐会儿' },
      ])
    }
  }

  /** 给 MCP / 工具通道用：宿主要求宠物进入某个状态。 */
  setStateFromTool(state: AgentState, note?: string): void {
    this.setAgent(state)
    if (state === 'waiting') {
      this.pushBubble('confirm', note || '哎，这里要你看一眼。', [
        { id: 'look', label: '去看看', primary: true },
        { id: 'later', label: '等一下' },
      ])
    } else if (state === 'error') {
      this.pushBubble('error', note || '这一下卡住了。', [
        { id: 'retry', label: '重试', primary: true },
        { id: 'later', label: '先放放' },
      ])
    } else if (state === 'done') {
      if (this.doneTimer) clearTimeout(this.doneTimer)
      this.doneTimer = setTimeout(() => {
        if (this.agent === 'done') this.setAgent('idle')
      }, 8_000)
    }
  }

  /** 工具通道：按一句中文时间表达建提醒。解析不了就按一小时后处理。 */
  addReminderFromTool(when: string, text: string): void {
    const parsed = parseWhen(when, new Date())
    const at = parsed?.at ?? Date.now() + 60 * 60_000
    this.createReminder({ text: text.slice(0, 60), at, source: 'manual' })
  }

  updateSettings(patch: Partial<Settings>): void {
    const next: Settings = { ...this.settings }
    if (typeof patch.detection === 'boolean') next.detection = patch.detection
    if (typeof patch.water === 'boolean') next.water = patch.water
    if (typeof patch.sit === 'boolean') next.sit = patch.sit
    if (typeof patch.quietUntil === 'number') next.quietUntil = patch.quietUntil
    if (typeof patch.quietMinutes === 'number') {
      next.quietMinutes = Math.min(480, Math.max(1, Math.round(patch.quietMinutes)))
      // 正在安静时改时长，从当前时刻按新时长重新计算，避免改了没反应。
      if (typeof patch.quietUntil !== 'number' && next.quietUntil > Date.now()) {
        next.quietUntil = Date.now() + next.quietMinutes * 60_000
      }
    }
    if (typeof patch.workStart === 'string' && /^\d{1,2}:\d{2}$/.test(patch.workStart)) next.workStart = patch.workStart
    if (typeof patch.workEnd === 'string' && /^\d{1,2}:\d{2}$/.test(patch.workEnd)) next.workEnd = patch.workEnd
    if (typeof patch.waterIntervalMinutes === 'number') {
      next.waterIntervalMinutes = Math.min(240, Math.max(15, Math.round(patch.waterIntervalMinutes)))
    }
    if (typeof patch.sitIntervalMinutes === 'number') {
      next.sitIntervalMinutes = Math.min(240, Math.max(15, Math.round(patch.sitIntervalMinutes)))
    }
    if (typeof patch.actionIntervalMinutes === 'number') {
      next.actionIntervalMinutes = Math.min(120, Math.max(1, Math.round(patch.actionIntervalMinutes)))
    }
    if (typeof patch.lowBalanceThreshold === 'number') {
      next.lowBalanceThreshold = Math.min(1_000_000, Math.max(0, Math.round(patch.lowBalanceThreshold)))
    }
    if (typeof patch.balanceRefreshSeconds === 'number') {
      next.balanceRefreshSeconds = Math.min(3600, Math.max(15, Math.round(patch.balanceRefreshSeconds)))
    }
    if (patch.balanceMode === 'auto' || patch.balanceMode === 'manual') {
      next.balanceMode = patch.balanceMode
    }
    if (typeof patch.dshHome === 'string') {
      next.dshHome = patch.dshHome.trim().slice(0, 500)
    }
    if (typeof patch.scanMaxSessions === 'number') {
      next.scanMaxSessions = Math.min(500, Math.max(20, Math.round(patch.scanMaxSessions)))
    }
    if (typeof patch.peakMultiplier === 'number') {
      next.peakMultiplier = Math.min(10, Math.max(1, patch.peakMultiplier))
    }
    if (typeof patch.peakWindows === 'string') {
      next.peakWindows = patch.peakWindows.slice(0, 80)
    }
    if (patch.priceFlash !== undefined) next.priceFlash = normalizePriceRule(patch.priceFlash)
    if (patch.pricePro !== undefined) next.pricePro = normalizePriceRule(patch.pricePro)
    if (typeof patch.voice === 'boolean') next.voice = patch.voice
    if (typeof patch.apiKey === 'string') {
      if (patch.apiKey === '__clear__') next.apiKey = ''
      else if (patch.apiKey.trim() !== '') next.apiKey = patch.apiKey.trim()
    }
    const windowsChanged = next.peakWindows !== this.settings.peakWindows
    const keyChanged = next.apiKey !== this.settings.apiKey
    const modeChanged = next.balanceMode !== this.settings.balanceMode
    const homeChanged =
      next.dshHome !== this.settings.dshHome || next.scanMaxSessions !== this.settings.scanMaxSessions
    this.settings = next
    if (modeChanged) {
      this.balance = emptyBalance(
        next.balanceMode === 'manual' ? '手动模式未填写 DeepSeek API Key' : '正在自动获取余额…',
      )
    }
    this.save()
    this.touch()
    if (keyChanged || modeChanged) void this.refreshBalance(true)
    if (windowsChanged || homeChanged) void this.scanTodayUsage(true)
  }

  /** 新建一条手动提醒；也供提醒计划 UI 使用。 */
  addReminder(input: {
    text: string
    at: number
    repeat?: RepeatType
    weekdays?: number[]
    intervalMinutes?: number
  }): Reminder | null {
    const text = typeof input.text === 'string' ? input.text.trim().slice(0, 80) : ''
    const at = Number(input.at)
    if (!text || !Number.isFinite(at)) return null
    return this.createReminder({
      text,
      at,
      source: 'manual',
      repeat: input.repeat ?? 'once',
      weekdays: Array.isArray(input.weekdays)
        ? input.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
        : undefined,
      intervalMinutes:
        Number.isFinite(Number(input.intervalMinutes)) && Number(input.intervalMinutes) > 0
          ? Math.round(Number(input.intervalMinutes))
          : undefined,
    })
  }

  /** 修改提醒的文字、时间、重复规则或启停。 */
  updateReminder(id: string, patch: Partial<Reminder>): Reminder | null {
    const reminder = this.reminders.find((item) => item.id === id)
    if (!reminder) return null
    if (typeof patch.text === 'string' && patch.text.trim() !== '') reminder.text = patch.text.trim().slice(0, 80)
    if (Number.isFinite(Number(patch.at))) {
      reminder.at = Number(patch.at)
      reminder.firedAt = undefined
      reminder.status = 'pending'
    }
    if (
      patch.repeat === 'once' ||
      patch.repeat === 'daily' ||
      patch.repeat === 'weekly' ||
      patch.repeat === 'weekdays' ||
      patch.repeat === 'interval'
    ) {
      reminder.repeat = patch.repeat
    }
    if (Array.isArray(patch.weekdays)) {
      reminder.weekdays = patch.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    }
    if (Number.isFinite(Number(patch.intervalMinutes)) && Number(patch.intervalMinutes) > 0) {
      reminder.intervalMinutes = Math.round(Number(patch.intervalMinutes))
    }
    if (typeof patch.enabled === 'boolean') {
      reminder.enabled = patch.enabled
      if (patch.enabled && reminder.status !== 'pending') {
        reminder.status = 'pending'
        reminder.firedAt = undefined
      }
    }
    this.save()
    this.touch()
    return reminder
  }

  removeReminder(id: string): boolean {
    const index = this.reminders.findIndex((item) => item.id === id)
    if (index < 0) return false
    this.reminders.splice(index, 1)
    this.save()
    this.touch()
    return true
  }

  getPort(): number {
    return this.settings.port
  }

  /** 本地桥实际监听端口；首选端口被占自动回退后同步到快照，客户端可直接探测到。 */
  setPort(port: number): void {
    if (!Number.isInteger(port) || port <= 0 || port > 65535 || port === this.settings.port) return
    this.settings.port = port
    this.save()
    this.touch()
  }

  /** 浏览器半边的手动刷新入口。 */
  refreshBillingNow(): void {
    void this.refreshBalance(true)
  }

  /** 手动重扫今日跨会话用量。 */
  rescanTodayNow(): void {
    void this.scanTodayUsage(true)
  }

  /** 浏览器半边每轮询一次就记一笔，/health 用它判断界面是否真的连上了。 */
  notePoll(): void {
    this.lastPoll = Date.now()
  }

  getLastPoll(): number {
    return this.lastPoll
  }

  snapshot(): PetSnapshot {
    this.version += 1
    const sorted = [...this.reminders].sort((a, b) => {
      const active = Number(b.enabled) - Number(a.enabled)
      if (active !== 0) return active
      if (a.status !== b.status) return a.status === 'pending' ? -1 : 1
      return a.at - b.at
    })
    return {
      ok: true,
      version: this.version,
      ts: Date.now(),
      agent: { state: this.agent, label: STATE_LABEL[this.agent], tool: this.toolName },
      bubble: this.active,
      reminders: sorted.slice(0, 100),
      counts: {
        pending: this.reminders.filter((item) => item.status === 'pending' && item.enabled).length,
        detected: this.reading.filter((item) => !item.applied).length,
      },
      // API Key 只在宿主进程里用，快照永远拿空字符串。
      settings: { ...this.settings, apiKey: '' },
      reading: this.reading.slice(0, 20),
      tea: drinkSuggestion(new Date(), this.weather),
      billing: this.billingSnapshot(),
      storage: { local: true, detectionDefaultOff: true },
    }
  }
}
