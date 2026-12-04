/** 宿主与浏览器两边共用的状态形状（纯类型，不产生运行时依赖）。 */

export type AgentState = 'idle' | 'thinking' | 'tool' | 'waiting' | 'done' | 'error'

export type ReminderSource = 'manual' | 'detected'

export type ReminderStatus = 'pending' | 'done' | 'dismissed'

export interface Reminder {
  id: string
  text: string
  /** 绝对触发时间戳。 */
  at: number
  source: ReminderSource
  status: ReminderStatus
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

export type BubbleKind = 'detected' | 'reminder' | 'confirm' | 'done' | 'error' | 'greeting' | 'info' | 'edit'

export interface PetBubble {
  id: string
  kind: BubbleKind
  who: string
  text: string
  actions: BubbleAction[]
  createdAt: number
  reminderId?: string
  candidate?: Candidate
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
  /** 本地桥端口，客户端按这个端口轮询。 */
  port: number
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
  /** 客户端用于显示「它读到了什么」的总开关说明。 */
  storage: {
    local: boolean
    detectionDefaultOff: boolean
  }
}
