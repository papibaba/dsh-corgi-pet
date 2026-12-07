/** 宿主与浏览器两边共用的状态形状（纯类型，不产生运行时依赖）。 */

export type AgentState = 'idle' | 'thinking' | 'tool' | 'waiting' | 'done' | 'error'

export type ReminderSource = 'manual' | 'detected'

export type ReminderStatus = 'pending' | 'done' | 'dismissed'

/** 提醒重复方式：仅一次 / 每天 / 每周选星期 / 工作日 / 按间隔。 */
export type RepeatType = 'once' | 'daily' | 'weekly' | 'weekdays' | 'interval'

export interface Reminder {
  id: string
  text: string
  /** 绝对触发时间戳。 */
  at: number
  source: ReminderSource
  status: ReminderStatus
  repeat: RepeatType
  /** weekly 用；0=周日 … 6=周六。 */
  weekdays?: number[]
  /** interval 用，单位分钟。 */
  intervalMinutes?: number
  enabled: boolean
  /** 触发它的原文片段（仅本地，可一键清空）。 */
  evidence?: string
  fingerprint?: string
  firedAt?: number
  createdAt: number
}

export interface Candidate {
  id: string
  text: string
  at: number
  atLabel: string
  precision: 'exact' | 'assumed'
  evidence: string
  confidence: number
  fingerprint: string
  createdAt: number
}

export interface BubbleAction {
  id: string
  label: string
  primary?: boolean
}

export type BubbleKind =
  | 'detected'
  | 'reminder'
  | 'confirm'
  | 'done'
  | 'error'
  | 'greeting'
  | 'info'
  | 'edit'
  | 'task'

export interface PetBubble {
  id: string
  kind: BubbleKind
  who: string
  text: string
  actions: BubbleAction[]
  createdAt: number
  reminderId?: string
  candidate?: Candidate
  /** 任务卡片的一行附加信息：用时 · Token · 费用。 */
  meta?: string
  /** 「复制摘要 / 复制错误」直接复制的内容。 */
  copyText?: string
  taskId?: string
}

export interface PriceRule {
  inputCnyPerMillion: number
  cacheReadCnyPerMillion: number
  cacheWriteCnyPerMillion: number
  outputCnyPerMillion: number
}

export interface Settings {
  /** 对话里的提醒识别，默认关闭。 */
  detection: boolean
  water: boolean
  sit: boolean
  workStart: string
  workEnd: string
  waterIntervalMinutes: number
  sitIntervalMinutes: number
  /** 随机动作的间隔分钟数；0 表示不自动播。 */
  actionIntervalMinutes: number
  /** 安静模式截止时间戳；0 表示不安静。 */
  quietUntil: number
  /** 安静模式时长（分钟），下次开启时按这个时长计算。 */
  quietMinutes: number
  /** 本地桥端口，客户端按这个端口轮询。 */
  port: number
  /** 余额低于该值（元）时提示一次。 */
  lowBalanceThreshold: number
  /** 余额刷新间隔（秒）。 */
  balanceRefreshSeconds: number
  /** 余额获取方式：auto = 官方账号 / dsh 凭据 / 环境变量；manual = 只用下面手填的 Key。 */
  balanceMode: 'auto' | 'manual'
  /** dsh 会话目录；留空自动用 $DSH_HOME 或 ~/.dsh。 */
  dshHome: string
  /** 今日跨会话扫描最多看多少个会话文件。 */
  scanMaxSessions: number
  /** 高峰时段价格倍率；1 表示关闭峰谷。 */
  peakMultiplier: number
  /** 高峰时段窗口，默认 "9-12, 14-18"；解析失败回退默认。 */
  peakWindows: string
  /** 覆盖 Flash 目录价，不填用内置价。 */
  priceFlash?: Partial<PriceRule>
  /** 覆盖 Pro 目录价，不填用内置价。 */
  pricePro?: Partial<PriceRule>
  /** 官方账号/凭据都不可用时手填的 API Key；只存本机，快照里会被清空。 */
  apiKey: string
  /** 语音播报，默认关闭。 */
  voice: boolean
}

export interface ReadingEntry {
  id: string
  at: number
  /** 命中的原文片段。 */
  evidence: string
  /** 抽出来的一句话。 */
  text: string
  /** 推算出的时间，没算出来就是空。 */
  when: string
  applied: boolean
}

/** 一次模型调用上报的原始用量。 */
export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  reasoningTokens?: number
  totalTokens?: number
}

export interface TokenCounts {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  reasoningTokens: number
}

export type PricingEra = 'current' | 'legacy'

/** 按「模型 + 峰谷 + 调价时代」拆开的用量段，费用在展示时按当前设置重算。 */
export interface UsageSegment extends TokenCounts {
  model: string
  peak: boolean
  era: PricingEra
  /** 请求发起时刻，用于按天归属。 */
  at: number
}

export interface UsageSummary extends TokenCounts {
  totalTokens: number
  costCny: number
}

export type TaskStatus = 'running' | 'done' | 'error' | 'blocked' | 'aborted'

/** dsh 的一轮 turn 对应一张任务卡片。 */
export interface TaskCard {
  id: string
  sessionId: string
  turn?: number
  title: string
  status: TaskStatus
  startedAt: number
  endedAt?: number
  durationMs: number
  toolCalls: number
  tool?: string
  usage: UsageSummary
  segments: UsageSegment[]
  summary?: string
  error?: string
}

export type BalanceSource = 'account' | 'apikey' | 'none'

export interface BalanceInfo {
  available: boolean
  currency: string
  /** 总可用余额（充值 + 赠送）。 */
  total: string
  /** 充值余额，主数字。 */
  toppedUp: string
  /** 赠送余额，单列。 */
  granted: string
  source: BalanceSource
  updatedAt: number
  error?: string
}

export interface BillingSnapshot {
  balance: BalanceInfo
  balanceLoading: boolean
  today: UsageSummary & {
    sessions: number
    partial: boolean
    loading: boolean
    scannedAt: number
  }
  session: UsageSummary & { model: string }
  priceMode: 'peak' | 'offpeak'
  lowBalance: boolean
  threshold: number
}

export interface PetSnapshot {
  ok: true
  version: number
  ts: number
  agent: {
    state: AgentState
    label: string
    /** 最近一次工具名，可选。 */
    tool?: string
  }
  bubble: PetBubble | null
  /** 待触发与最近触发过的提醒。 */
  reminders: Reminder[]
  counts: {
    pending: number
    detected: number
  }
  settings: Settings
  reading: ReadingEntry[]
  tea: string
  billing: BillingSnapshot
  /** 客户端用于显示「它读到了什么」的总开关说明。 */
  storage: {
    local: boolean
    detectionDefaultOff: boolean
  }
}
