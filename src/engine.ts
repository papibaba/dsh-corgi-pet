/**
 * 桌宠状态引擎：把 agent 事件、提醒调度、对话识别收在一处。
 *
 * 只做三件事：
 * 1. 听 session/event，映射成狗的状态；
 * 2. 本地调度喝水 / 久坐 / 用户设的提醒；
 * 3. 在开关打开时，扫最近几轮对话里的中文时间表达，先问再建。
 */

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseWhen } from './detector.ts'
import { drinkSuggestion, fetchWeather, weatherTips, type WeatherBrief } from './weather.ts'
import type {
  AgentState,
  BubbleAction,
  Candidate,
  PetBubble,
  PetSnapshot,
  ReadingEntry,
  Reminder,
  Settings,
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
  port: Number.isFinite(DEFAULT_PORT) && DEFAULT_PORT > 0 ? DEFAULT_PORT : 43110,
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

  constructor() {
    const home = process.env.DSH_HOME || join(homedir(), '.dsh')
    this.file = join(home, 'corgi-pet', 'state.json')
    this.lockFile = join(home, 'corgi-pet', 'instance.lock')
    const loaded = this.load()
    this.settings = loaded.settings
    this.reminders = loaded.reminders
    this.seen = new Set(loaded.seen || [])
  }

  private load(): Persisted {
    try {
      if (!existsSync(this.file)) return { settings: { ...DEFAULT_SETTINGS }, reminders: [] }
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Persisted>
      return {
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
        reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
        seen: Array.isArray(parsed.seen) ? parsed.seen.filter((item) => typeof item === 'string') : [],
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
      }
      writeFileSync(this.file, JSON.stringify(data, null, 2), 'utf8')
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
    void this.refreshWeather()
    this.weatherTimer = setInterval(() => void this.refreshWeather(), 30 * 60_000)
    this.tick()
  }

  dispose(): void {
    if (this.doneTimer) clearTimeout(this.doneTimer)
    if (this.tickTimer) clearInterval(this.tickTimer)
    if (this.weatherTimer) clearInterval(this.weatherTimer)
    this.doneTimer = null
    this.tickTimer = null
    this.weatherTimer = null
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

  private onSessionEvent(session: any, event: any): void {
    if (!event || !event.type) return
    const now = Date.now()
    switch (event.type) {
      case 'turn/start':
        this.setAgent('thinking')
        break
      case 'tool/call':
        this.toolName = typeof event.data?.name === 'string' ? event.data.name : undefined
        this.setAgent('tool')
        break
      case 'tool/result':
        this.setAgent('thinking')
        break
      case 'user/message':
        this.lastActivity = now
        this.sitNextAt = now + this.settings.sitIntervalMinutes * 60_000
        break
      case 'turn/end': {
        const kind = event.data?.reason?.kind
        if (this.doneTimer) clearTimeout(this.doneTimer)
        if (kind === 'completed') {
          this.setAgent('done')
          this.scan(session, event)
          this.doneTimer = setTimeout(() => {
            if (this.agent === 'done') this.setAgent('idle')
          }, 8_000)
        } else if (kind === 'error') {
          this.setAgent('error')
          this.pushBubble('error', '这一下卡住了。要不要换个法子再来一次？', [
            { id: 'retry', label: '重试', primary: true },
            { id: 'later', label: '先放放' },
          ])
        } else if (kind === 'blocked') {
          this.setAgent('waiting')
        } else {
          this.setAgent('idle')
        }
        break
      }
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
    if (this.active && this.active.kind === kind && this.active.text === text) {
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
  }): Reminder {
    const reminder: Reminder = {
      id: this.nextId('m'),
      text: input.text,
      at: input.at,
      source: input.source,
      status: 'pending',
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
      this.settings.quietUntil = Date.now() + 60 * 60_000
      this.save()
      this.pushBubble('info', '好，安静一小时。想提前结束就在设置里点一下。', [])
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
        if (reminder) reminder.status = 'done'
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
        }
        this.save()
        break
      }
      case 'dismiss': {
        const reminder = this.reminders.find((item) => item.id === bubble.reminderId)
        if (reminder) reminder.status = 'dismissed'
        this.save()
        break
      }
      default:
        break
    }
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

    // 无选项的气泡 5 分钟后自行收起。
    if (this.active && (this.active.kind === 'info' || this.active.kind === 'done') && now - this.active.createdAt > 5000) {
      this.active = null
      this.touch()
    }

    for (const reminder of this.reminders) {
      if (reminder.status !== 'pending' || reminder.firedAt) continue
      if (reminder.at > now) continue
      if (now - reminder.at > 15 * 60_000) {
        reminder.at = now + 5 * 60_000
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
    this.settings = next
    this.save()
    this.touch()
  }

  getPort(): number {
    return this.settings.port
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
    const upcoming = this.reminders
      .filter((item) => item.status === 'pending')
      .sort((a, b) => a.at - b.at)
    const recent = this.reminders
      .filter((item) => item.status !== 'pending')
      .sort((a, b) => b.at - a.at)
      .slice(0, 5)
    return {
      ok: true,
      version: this.version,
      ts: Date.now(),
      agent: { state: this.agent, label: STATE_LABEL[this.agent], tool: this.toolName },
      bubble: this.active,
      reminders: [...upcoming.slice(0, 20), ...recent],
      counts: {
        pending: upcoming.length,
        detected: this.reading.filter((item) => !item.applied).length,
      },
      settings: this.settings,
      reading: this.reading.slice(0, 20),
      tea: drinkSuggestion(new Date(), this.weather),
      storage: { local: true, detectionDefaultOff: true },
    }
  }
}
