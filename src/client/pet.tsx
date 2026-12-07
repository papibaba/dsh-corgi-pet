/** 悬浮在 dsh Web UI 上的桌宠本体。 */

import React from 'react'
import type { BubbleAction, PetBubble, PetSnapshot, PriceRule, Reminder, RepeatType } from '../types.ts'
import { formatCny, formatTokens } from '../pricing.ts'
import {
  addReminder,
  assetUrl,
  deleteReminder,
  getBase,
  getState,
  probe,
  refreshBilling,
  rescanToday,
  sendAction,
  sendSettings,
  setBase,
  updateReminder,
} from './api.ts'

type View = 'front' | 'side' | 'back' | 'stand' | 'belly'
type FxName =
  | 'hop'
  | 'wag'
  | 'shake'
  | 'nod'
  | 'paw'
  | 'call'
  | 'stretch'
  | 'yawn'
  | 'sad'
  | 'angry'
  | 'pat'
  | 'nuzzle'
  | 'land'

const VIEW_FILE: Record<View, string> = {
  front: 'pet-front.webp',
  side: 'pet-side.webp',
  back: 'pet-back.webp',
  stand: 'pet-stand.webp',
  belly: 'pet-belly.webp',
}

const GREETINGS = ['嗯？', '在。', '我在这儿呢。', '你摸到我了。']
const BELLY_LINES = ['肚皮只给你看。', '别挠，痒。']
const ACTION_LINES: Record<string, string[]> = {
  butterfly: ['有蝴蝶！', '你看，它飞过来了。'],
  chase: ['追一下。', '跑起来！'],
  drink: ['去喝口水。', '水杯呢？'],
  jump: ['嘿！', '跳一下。'],
  lie: ['趴一会儿。', '陪我躺会儿。'],
  roll: ['打个滚。', '肚皮给你看。'],
  sigh: ['唉——', '没什么，就是叹口气。'],
  sleep: ['眯一会儿。', '有点困了。'],
  spin: ['转一圈。', '看好了。'],
}

/** 和独立版对齐：随机动作池包含九个片段；enter 只在入场时播。 */
const ACTIONS = ['butterfly', 'chase', 'drink', 'jump', 'lie', 'roll', 'sigh', 'sleep', 'spin'] as const

/** 独立版 engine.js 里的文本 → 动作规则，提醒和识别气泡共用。 */
const ANIM_RULES: Array<{ re: RegExp; anim: string }> = [
  { re: /(睡|休息|躺|累|困|放松|摸鱼|午休)/, anim: 'sleep' },
  { re: /(喝水|喝点水|接水|接杯水|倒水|水杯|茶水|咖啡|牛奶)/, anim: 'drink' },
  { re: /(久坐|坐了|坐久|坐着|追球)/, anim: 'chase' },
  { re: /(运动|起来|站|走|活动|伸展|肩颈|眼睛|起身)/, anim: 'jump' },
  { re: /(吃|饭|水果|零食)/, anim: 'spin' },
  { re: /(开心|好耶|棒|顺利|完成|成功|厉害|恭喜)/, anim: 'spin' },
  { re: /(别忘|注意|小心|尽快|马上|截止|重要|记得)/, anim: 'sigh' },
  { re: /(摸摸|抱抱|可爱|喜欢|亲亲)/, anim: 'roll' },
]

function animForText(text: string): string {
  const value = String(text || '')
  for (const rule of ANIM_RULES) {
    if (rule.re.test(value)) return rule.anim
  }
  return 'butterfly'
}

function animForBubble(bubble: PetBubble): string {
  if (bubble.kind === 'reminder' || bubble.kind === 'detected') return animForText(bubble.text)
  if (bubble.kind === 'confirm') return 'butterfly'
  return 'butterfly'
}

const POS_KEY = 'dsh-corgi-pet:pos'
const AUTO_BACK_MS = 30_000
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

/** 设置弹窗的四个 tab；数据与隐私单独一页，改设置时不用一直往下滚。 */
const SETTINGS_TABS = [
  { id: 'general', label: '通用' },
  { id: 'harness', label: 'Harness' },
  { id: 'reminders', label: '提醒' },
  { id: 'data', label: '数据与隐私' },
] as const
type SettingsTab = (typeof SETTINGS_TABS)[number]['id']

function pick(lines: string[]): string {
  return lines[Math.floor(Math.random() * lines.length)]
}

function clampPos(pos: { x: number; y: number }): { x: number; y: number } {
  // 立绘在 300×320 的根节点里居中，狗本体约 120×176。
  // 保证整只狗留在视口内，避免上次拖到边缘后下次启动直接看不见。
  const maxX = Math.max(0, window.innerWidth - 160)
  const maxY = Math.max(0, window.innerHeight - 220)
  return {
    x: Math.min(Math.max(0, pos.x), maxX),
    y: Math.min(Math.max(0, pos.y), maxY),
  }
}

function loadPos(): { x: number; y: number } | null {
  try {
    const raw = localStorage.getItem(POS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { x?: number; y?: number }
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      // 上次拖到侧边栏、屏幕外或输入框里，直接回默认位置，避免启动后看不见。
      if (
        parsed.x < 240 ||
        parsed.x > window.innerWidth - 190 ||
        parsed.y > window.innerHeight - 200
      ) {
        return null
      }
      return clampPos({ x: parsed.x, y: parsed.y })
    }
  } catch {
    // ignore
  }
  return null
}

function toLocalInput(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`
}

function formatReminder(item: Reminder): string {
  const time = new Date(item.at).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  const repeat =
    item.repeat === 'daily'
      ? '每天'
      : item.repeat === 'weekdays'
        ? '工作日'
        : item.repeat === 'weekly'
          ? `每周${(item.weekdays?.length ? item.weekdays : [new Date(item.at).getDay()])
              .slice()
              .sort((a, b) => a - b)
              .map((day) => WEEKDAYS[day])
              .join('、')}`
          : item.repeat === 'interval'
            ? `每 ${item.intervalMinutes || 60} 分钟`
            : '一次'
  return `${time} · ${repeat}${item.enabled ? '' : ' · 已停用'}`
}

/** 复制失败时的兜底：老浏览器没有 clipboard API 也能用。 */
function copyToClipboard(text: string): void {
  try {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text)
      return
    }
  } catch {
    // 走下面的兜底。
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    document.body.removeChild(area)
  } catch {
    // 复制失败就算了，别打断桌宠。
  }
}

export function PetOverlay(): React.ReactElement {
  const [snap, setSnap] = React.useState<PetSnapshot | null>(null)
  const [connected, setConnected] = React.useState(false)
  const [view, setView] = React.useState<View>('front')
  const [tilt, setTilt] = React.useState<'' | 'l' | 'r'>('')

  const [fx, setFx] = React.useState<{ name: FxName; key: number } | null>(null)
  const [blinking, setBlinking] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [hover, setHover] = React.useState(false)
  const [turnPose, setTurnPose] = React.useState<{ dx: number; mirror: boolean; scale: number } | null>(null)
  const [clips, setClips] = React.useState<Record<string, { file: string; loop?: boolean }>>({})
  const [scripted, setScripted] = React.useState<{ name: string; seq: number; loop?: boolean } | null>(null)
  const [videoFailed, setVideoFailed] = React.useState<Record<string, boolean>>({})
  const [manifestBase, setManifestBase] = React.useState(() => getBase())
  const [pos, setPos] = React.useState<{ x: number; y: number } | null>(() => loadPos())
  const [panel, setPanel] = React.useState<false | 'settings' | 'billing'>(false)
  const [settingsTab, setSettingsTab] = React.useState<SettingsTab>('general')
  const [greeting, setGreeting] = React.useState<string | null>(null)
  const [dismissed, setDismissed] = React.useState<string | null>(null)
  const [editValue, setEditValue] = React.useState('')
  const [portInput, setPortInput] = React.useState(() => getBase())
  const [apiKeyInput, setApiKeyInput] = React.useState('')
  const [reminderText, setReminderText] = React.useState('')
  const [reminderAt, setReminderAt] = React.useState(() => toLocalInput(Date.now() + 60 * 60_000))
  const [reminderRepeat, setReminderRepeat] = React.useState<RepeatType>('once')
  const [reminderWeekdays, setReminderWeekdays] = React.useState<number[]>(() => [new Date().getDay()])
  const [reminderInterval, setReminderInterval] = React.useState(60)
  const [editingReminder, setEditingReminder] = React.useState<string | null>(null)
  const prevAgent = React.useRef<string>('idle')
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const petRef = React.useRef<HTMLDivElement | null>(null)
  const lastActive = React.useRef(Date.now())
  const dragRef = React.useRef({ active: false, moved: false, sx: 0, sy: 0, ox: 0, oy: 0, x: 0, y: 0 })
  const pressRef = React.useRef<{
    long: boolean
    count: number
    timer: ReturnType<typeof setTimeout> | null
    longTimer: ReturnType<typeof setTimeout> | null
  }>({ long: false, count: 0, timer: null, longTimer: null })
  const fxRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const fxSeq = React.useRef(0)
  const blinkRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const greetRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const hoverRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const turning = React.useRef(false)
  const turnTimers = React.useRef<ReturnType<typeof setTimeout>[]>([])
  const clipSeq = React.useRef(0)
  const lastClip = React.useRef<string>('')
  const quietRef = React.useRef(false)
  const enteredRef = React.useRef(false)
  const wasQuietRef = React.useRef(false)
  const scriptedRef = React.useRef<{ name: string; seq: number; loop?: boolean } | null>(null)
  React.useEffect(() => {
    scriptedRef.current = scripted
  }, [scripted])

  const playFx = React.useCallback((name: FxName, ms: number): void => {
    if (fxRef.current) clearTimeout(fxRef.current)
    const token = ++fxSeq.current
    setFx(null)
    requestAnimationFrame(() => {
      if (token !== fxSeq.current) return
      setFx({ name, key: token })
      fxRef.current = setTimeout(() => setFx(null), ms)
    })
  }, [])

  const touch = React.useCallback((): void => {
    lastActive.current = Date.now()
    setView((value) => (value === 'back' ? 'front' : value))
  }, [])

  /**
   * 原地转圈：不是把整张图转 360°，而是让狗按正面→侧面→背面→另一侧→正面
   * 依次换姿势，同时沿一个小圆走位并轻微缩小，读起来才是身体在转。
   */
  const spinInPlace = React.useCallback(
    (stepMs = 260, after?: () => void): void => {
      if (turning.current) return
      turning.current = true
      for (const timer of turnTimers.current) clearTimeout(timer)
      turnTimers.current = []
      const dir = Math.random() > 0.5 ? 1 : -1
      setView('front')
      setTurnPose({ dx: 0, mirror: false, scale: 0.96 })
      const steps: Array<{ view: View; dx: number; mirror: boolean; scale: number }> = [
        { view: 'side', dx: dir * 5, mirror: dir < 0, scale: 0.97 },
        { view: 'back', dx: dir * 2, mirror: false, scale: 0.95 },
        { view: 'side', dx: -dir * 5, mirror: dir > 0, scale: 0.97 },
        { view: 'front', dx: 0, mirror: false, scale: 1 },
      ]
      steps.forEach((step, index) => {
        turnTimers.current.push(
          setTimeout(() => {
            setView(step.view)
            setTurnPose({ dx: step.dx, mirror: step.mirror, scale: step.scale })
          }, stepMs * (index + 1)),
        )
      })
      turnTimers.current.push(
        setTimeout(() => {
          turning.current = false
          setTurnPose(null)
          setView('front')
          if (after) after()
          else playFx('land', 700)
        }, stepMs * steps.length + 140),
      )
    },
    [playFx],
  )

  /** 播放 pngseq_clean 的动作片段；没有素材时返回 false，回退到旧的 CSS 动作。 */
  const playClip = React.useCallback(
    (name: string, loop = false): boolean => {
      if (!clips[name]) return false
      clipSeq.current += 1
      setScripted({ name, seq: clipSeq.current, loop })
      return true
    },
    [clips],
  )

  // 轮询宿主桥。失败就标成未连接，但保留最后一次快照，界面不闪空。
  React.useEffect(() => {
    let alive = true
    const pull = async (): Promise<void> => {
      const next = await getState()
      if (!alive) return
      if (next) {
        setConnected(true)
        setSnap(next)
      } else {
        setConnected(false)
      }
    }
    void probe().then((ok) => {
      if (!alive || !ok) return
      // 每次重新进入界面（挂载）都让狗播一次天气简报。
      void sendAction(undefined, 'brief', 'auto')
      void pull()
    })
    const timer = setInterval(() => {
      void pull()
    }, 1000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  // 预载所有姿势，切换时不闪白。
  React.useEffect(() => {
    for (const file of Object.values(VIEW_FILE)) {
      const image = new Image()
      image.src = assetUrl(file)
    }
  }, [])

  // 窗口变小时把宠物拉回可视区。
  React.useEffect(() => {
    const onResize = (): void => setPos((value) => (value ? clampPos(value) : value))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const agent = snap?.agent.state ?? 'idle'
  const bubble = snap?.bubble && snap.bubble.id !== dismissed ? snap.bubble : null
  const bubbleId = bubble?.id

  // agent 状态映射成姿势与动作。
  React.useEffect(() => {
    if (agent === prevAgent.current) return
    prevAgent.current = agent
    touch()
    switch (agent) {
      case 'tool':
        if (!playClip('spin')) setView('stand')
        break
      case 'thinking':
        setView('front')
        if (!playClip('sigh')) playFx('nod', 1200)
        break
      case 'waiting':
        setView('front')
        if (!playClip('butterfly')) playFx('paw', 1500)
        break
      case 'done':
        setView('front')
        if (!playClip('jump')) {
          playFx('hop', 950)
          window.setTimeout(() => playFx('wag', 1200), 900)
        }
        break
      case 'error':
        setView('front')
        if (!playClip('sigh')) playFx('sad', 2200)
        break
      default:
        setView('front')
    }
  }, [agent, playClip, playFx, touch])

  // 有气泡（尤其是提醒）时一律正面，先动再说话。
  React.useEffect(() => {
    if (!bubble) return
    touch()
    setView('front')
    setGreeting(null)
    if (bubble.kind === 'reminder' || bubble.kind === 'detected' || bubble.kind === 'confirm') {
      const anim = animForBubble(bubble)
      if (!playClip(anim)) playFx('call', 2100)
    } else if (bubble.kind === 'done') {
      if (!playClip('jump')) playFx('hop', 950)
    } else if (bubble.kind === 'task') {
      if (!playClip('jump')) playFx('hop', 950)
    } else if (bubble.kind === 'error') {
      if (!playClip('sigh')) playFx('sad', 2200)
    } else if (!quietRef.current) {
      playFx('nod', 1000)
    }
  }, [bubbleId, bubble?.kind, playClip, playFx, touch])

  // 眨眼：正视时每 3–6 秒一次。
  React.useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const loop = (): void => {
      timer = setTimeout(() => {
        if (!alive) return
        if (view === 'front' && !bubble && !panel) {
          setBlinking(true)
          if (blinkRef.current) clearTimeout(blinkRef.current)
          blinkRef.current = setTimeout(() => setBlinking(false), 150)
        }
        loop()
      }, 3000 + Math.random() * 3500)
    }
    loop()
    return () => {
      alive = false
      if (timer) clearTimeout(timer)
    }
  }, [view, bubbleId, panel])

  // 待机只留轻微的歪头，伸懒腰 / 打哈欠 / 坐下这些大动作交给预渲染片段。
  React.useEffect(() => {
    if (agent !== 'idle' || bubble || panel || view === 'back') return undefined
    const timer = setInterval(() => {
      setTilt(Math.random() > 0.5 ? 'l' : 'r')
      window.setTimeout(() => setTilt(''), 1800)
    }, 9000)
    return () => clearInterval(timer)
  }, [agent, bubbleId, panel, view])

  // 长时间没人理，转身坐着；有任何气泡或交互都会重置。
  React.useEffect(() => {
    const timer = setInterval(() => {
      if (agent !== 'idle' || bubble || panel || dragging) return
      if (view === 'back') return
      if (Date.now() - lastActive.current > AUTO_BACK_MS) setView('back')
    }, 4000)
    return () => clearInterval(timer)
  }, [agent, bubbleId, panel, dragging, view])

  // 调工具时偶尔原地转一圈。
  React.useEffect(() => {
    if (agent !== 'tool') return undefined
    const timer = setInterval(() => {
      if (fx || dragging) return
      spinInPlace(200, () => setView('stand'))
    }, 7000)
    return () => clearInterval(timer)
  }, [agent, fx, dragging, spinInPlace])

  // 鼠标靠近时抬头、轻微跟随。
  React.useEffect(() => {
    let raf = 0
    const onMove = (event: PointerEvent): void => {
      const node = rootRef.current
      const pet = petRef.current
      if (!node || !pet) return
      const rect = pet.getBoundingClientRect()
      const cx = rect.left + rect.width / 2
      const cy = rect.top + rect.height / 2
      const nx = Math.max(-1, Math.min(1, (event.clientX - cx) / 240))
      const ny = Math.max(-1, Math.min(1, (event.clientY - cy) / 240))
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        node.style.setProperty('--look-x', `${(nx * 5).toFixed(2)}px`)
        node.style.setProperty('--look-y', `${(ny * 3).toFixed(2)}px`)
        node.dataset.near = Math.hypot(event.clientX - cx, event.clientY - cy) < 130 ? '1' : '0'
      })
    }
    const reset = (): void => {
      const node = rootRef.current
      if (!node) return
      node.style.setProperty('--look-x', '0px')
      node.style.setProperty('--look-y', '0px')
      node.dataset.near = '0'
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('blur', reset)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('blur', reset)
    }
  }, [])

  // 气泡出现时，编辑态的初始时间取候选时间。
  React.useEffect(() => {
    if (bubble?.kind === 'edit' && bubble.candidate) setEditValue(toLocalInput(bubble.candidate.at))
  }, [bubble?.id, bubble?.kind])

  const showGreeting = (line: string): void => {
    if (greetRef.current) clearTimeout(greetRef.current)
    setGreeting(line)
    greetRef.current = setTimeout(() => setGreeting(null), 2400)
  }

  /** 单击 / 回车：随机播一个动作片段，配一句对应台词。 */
  const randomAction = (): void => {
    touch()
    setView('front')
    if (quietRef.current) return
    const names = ACTIONS.filter((name) => clips[name] && name !== lastClip.current)
    const name = names[Math.floor(Math.random() * names.length)] ?? ACTIONS[0]
    lastClip.current = name
    playClip(name)
    if (!bubble) showGreeting(pick(ACTION_LINES[name] || GREETINGS))
  }

  const greet = (): void => {
    randomAction()
  }

  const showHover = (): void => {
    if (hoverRef.current) clearTimeout(hoverRef.current)
    setHover(true)
  }

  const hideHover = (): void => {
    if (hoverRef.current) clearTimeout(hoverRef.current)
    hoverRef.current = setTimeout(() => setHover(false), 180)
  }

  const quickPat = (): void => {
    touch()
    setView('front')
    if (!playClip('roll')) {
      playFx('pat', 950)
      window.setTimeout(() => playFx('wag', 1200), 850)
    }
    if (!bubble) showGreeting(pick(ACTION_LINES.roll || GREETINGS))
  }

  const quickSpin = (): void => {
    touch()
    if (!playClip('spin')) spinInPlace()
  }

  const quickWater = (): void => {
    touch()
    void sendAction(undefined, 'quick-water')
  }

  const quickSit = (): void => {
    touch()
    void sendAction(undefined, 'quick-sit')
  }

  const quickQuiet = (): void => {
    touch()
    if (!playClip('sleep', true)) playClip('lie')
    void sendAction(undefined, 'quick-quiet')
  }

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    const rect = rootRef.current?.getBoundingClientRect()
    if (!rect) return
    event.stopPropagation()
    dragRef.current = {
      active: true,
      moved: false,
      sx: event.clientX,
      sy: event.clientY,
      ox: rect.left,
      oy: rect.top,
      x: rect.left,
      y: rect.top,
    }
    const press = pressRef.current
    press.long = false
    if (press.longTimer) clearTimeout(press.longTimer)
    // 长按：趴下露肚皮，不再要求正好按在肚子那一条。
    press.longTimer = setTimeout(() => {
      press.long = true
      touch()
      if (!playClip('lie')) {
        setView('belly')
        playFx('wag', 1200)
        window.setTimeout(() => setView((value) => (value === 'belly' ? 'front' : value)), 1800)
      }
      if (!bubble) showGreeting(pick(BELLY_LINES))
    }, 650)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag.active) return
    const dx = event.clientX - drag.sx
    const dy = event.clientY - drag.sy
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return
    if (!drag.moved) {
      drag.moved = true
      setDragging(true)
      setFx(null)
      if (pressRef.current.longTimer) clearTimeout(pressRef.current.longTimer)
      pressRef.current.long = false
    }
    const width = rootRef.current?.offsetWidth ?? 300
    const height = rootRef.current?.offsetHeight ?? 320
    const x = Math.min(Math.max(0, drag.ox + dx), Math.max(0, window.innerWidth - width * 0.65))
    const y = Math.min(Math.max(0, drag.oy + dy), Math.max(0, window.innerHeight - height * 0.95))
    drag.x = x
    drag.y = y
    setPos({ x, y })
  }

  const onPointerUp = (): void => {
    const drag = dragRef.current
    if (!drag.active) return
    drag.active = false
    const press = pressRef.current
    if (press.longTimer) clearTimeout(press.longTimer)
    setDragging(false)
    if (drag.moved) {
      playFx('land', 700)
      try {
        localStorage.setItem(POS_KEY, JSON.stringify({ x: drag.x, y: drag.y }))
      } catch {
        // ignore
      }
      touch()
      return
    }
    if (press.long) return
    handleClick()
  }

  const onPointerCancel = (): void => {
    const drag = dragRef.current
    drag.active = false
    setDragging(false)
    if (pressRef.current.longTimer) clearTimeout(pressRef.current.longTimer)
    pressRef.current.long = false
  }

  const handleClick = (): void => {
    touch()
    const press = pressRef.current
    press.count += 1
    if (press.timer) clearTimeout(press.timer)

    if (press.count >= 3) {
      press.count = 0
      press.timer = null
      setView('back')
      playFx('angry', 1150)
      if (!bubble) showGreeting('哼。')
      window.setTimeout(() => setView((value) => (value === 'back' ? 'front' : value)), 2200)
      return
    }

    if (press.count === 2) {
      // 双击：转圈。第一次单击挂起的动作还没播，直接取消，不会先动一下再转。
      press.timer = setTimeout(() => {
        press.count = 0
        press.timer = null
      }, 700)
      if (!playClip('spin')) spinInPlace()
      return
    }

    // 单击延迟 260ms，给双击留判定窗口；到点随机播一个动作。
    press.timer = setTimeout(() => {
      press.count = 0
      press.timer = null
      randomAction()
    }, 260)
  }

  const runAction = async (action: BubbleAction): Promise<void> => {
    if (!bubble) return
    if (action.id === 'copy' || action.id === 'copy-error') {
      copyToClipboard(bubble.copyText || bubble.text)
      showGreeting('复制好了。')
      return
    }
    if (action.id === 'confirm-edit') {
      const parsed = editValue ? new Date(editValue).getTime() : bubble.candidate?.at
      await sendAction(bubble.id, 'confirm-edit', Number.isFinite(parsed) ? new Date(parsed as number).toISOString() : undefined)
    } else {
      await sendAction(bubble.id, action.id)
    }
    setDismissed(bubble.id)
  }

  const update = async (patch: Parameters<typeof sendSettings>[0]): Promise<void> => {
    const next = await sendSettings(patch)
    if (next && snap) setSnap({ ...snap, settings: next })
  }

  const reload = async (): Promise<void> => {
    const next = await getState()
    if (next) {
      setConnected(true)
      setSnap(next)
    }
  }

  const resetReminderForm = (): void => {
    setEditingReminder(null)
    setReminderText('')
    setReminderAt(toLocalInput(Date.now() + 60 * 60_000))
    setReminderRepeat('once')
    setReminderWeekdays([new Date().getDay()])
    setReminderInterval(60)
  }

  const startEditReminder = (item: Reminder): void => {
    setEditingReminder(item.id)
    setReminderText(item.text)
    setReminderAt(toLocalInput(item.at))
    setReminderRepeat(item.repeat)
    setReminderWeekdays(item.weekdays?.length ? item.weekdays : [new Date(item.at).getDay()])
    setReminderInterval(item.intervalMinutes || 60)
  }

  const toggleWeekday = (day: number): void => {
    setReminderWeekdays((prev) =>
      prev.includes(day) ? prev.filter((value) => value !== day) : [...prev, day].sort((a, b) => a - b),
    )
  }

  const submitReminder = async (): Promise<void> => {
    const text = reminderText.trim()
    const at = new Date(reminderAt).getTime()
    if (!text || !Number.isFinite(at)) return
    const payload = {
      text,
      at,
      repeat: reminderRepeat,
      weekdays: reminderRepeat === 'weekly' ? (reminderWeekdays.length ? reminderWeekdays : [new Date(at).getDay()]) : undefined,
      intervalMinutes: reminderRepeat === 'interval' ? reminderInterval : undefined,
    }
    if (editingReminder) await updateReminder(editingReminder, payload)
    else await addReminder(payload)
    resetReminderForm()
    await reload()
  }

  const toggleReminder = async (item: Reminder): Promise<void> => {
    await updateReminder(item.id, { enabled: !item.enabled })
    await reload()
  }

  const removeReminderById = async (id: string): Promise<void> => {
    await deleteReminder(id)
    if (editingReminder === id) resetReminderForm()
    await reload()
  }

  const saveApiKey = async (): Promise<void> => {
    const key = apiKeyInput.trim()
    if (!key) return
    await update({ apiKey: key })
    setApiKeyInput('')
  }

  const clearApiKey = async (): Promise<void> => {
    await update({ apiKey: '__clear__' })
    setApiKeyInput('')
  }

  const changePrice = (kind: 'flash' | 'pro', key: keyof PriceRule, raw: string): void => {
    const current = (kind === 'flash' ? settings?.priceFlash : settings?.pricePro) || {}
    const next: Partial<PriceRule> = { ...current, [key]: raw === '' ? undefined : Number(raw) }
    void update(kind === 'flash' ? { priceFlash: next } : { pricePro: next })
  }

  const reconnect = async (): Promise<void> => {
    setBase(portInput)
    setManifestBase(portInput)
    await probe()
    const next = await getState()
    if (next) {
      setConnected(true)
      setSnap(next)
    }
  }

  const settings = snap?.settings
  const billing = snap?.billing
  const showSettings = panel === 'settings' && settings
  const showBilling = panel === 'billing' && billing
  const quiet = Boolean(settings && settings.quietUntil > Date.now())
  // 老宿主没有 quietMinutes 字段时回退默认 60 分钟，输入框不会是空的。
  const quietMinutes = Math.max(1, Math.round(settings?.quietMinutes || 60))
  // 在渲染期同步给 ref，保证先声明的气泡 effect 也能读到最新的安静状态。
  quietRef.current = quiet
  // 预渲染动画清单：有对应状态的 WebM 就用视频，没有就回退静态立绘。
  React.useEffect(() => {
    let alive = true
    fetch(`${manifestBase}/anim/manifest.json`)
      .then((response) => (response.ok ? response.json() : {}))
      .then((data) => {
        if (alive && data && typeof data === 'object') setClips(data as Record<string, { file: string; loop?: boolean }>)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [manifestBase])

  // 入场：素材就绪后先播 enter；安静模式直接睡。
  React.useEffect(() => {
    if (!clips.enter || enteredRef.current) return
    enteredRef.current = true
    if (quietRef.current) {
      playClip('sleep', true)
    } else {
      playClip('enter')
    }
  }, [clips.enter, playClip])

  // 安静模式：锁定 sleep 循环；解除后随机换一个动作。
  React.useEffect(() => {
    if (quiet) {
      wasQuietRef.current = true
      playClip('sleep', true)
      return
    }
    if (!wasQuietRef.current) return
    wasQuietRef.current = false
    if (scriptedRef.current?.name === 'sleep' && scriptedRef.current.loop) setScripted(null)
    randomAction()
  }, [quiet, playClip])

  // 动作片段播完：安静模式下自动回到睡觉循环。
  const onClipEnded = React.useCallback((): void => {
    setScripted(null)
    if (quietRef.current) playClip('sleep', true)
  }, [playClip])

  // 随机动作：按设置间隔从九个预渲染动作里挑一个播，不打断气泡和拖拽。
  // 依赖只放布尔量，避免每秒轮询生成的新 bubble 对象把计时器重置掉。
  const hasBubble = Boolean(bubble)
  React.useEffect(() => {
    const minutes = settings?.actionIntervalMinutes ?? 5
    if (!minutes) return
    const timer = window.setInterval(() => {
      if (hasBubble || panel || dragging || quiet) return
      const names = ACTIONS.filter((name) => clips[name])
      const pool = names.filter((name) => name !== lastClip.current)
      const name = pool[Math.floor(Math.random() * pool.length)]
      if (!name) return
      lastClip.current = name
      playClip(name)
    }, minutes * 60_000)
    return () => window.clearInterval(timer)
  }, [settings?.actionIntervalMinutes, clips, hasBubble, panel, dragging, quiet, playClip])

  const clipName =
    scripted && clips[scripted.name] && !videoFailed[scripted.name] ? scripted.name : null
  const clip = clipName && view === 'front' && !turnPose ? clips[clipName] : null

  const style: React.CSSProperties = pos
    ? { left: `${pos.x}px`, top: `${pos.y}px` }
    : {
        left: `${Math.max(260, window.innerWidth - 330)}px`,
        bottom: '190px',
      }

  const text = greeting || bubble?.text
  const actions = greeting ? [] : bubble?.actions ?? []
  const kind = greeting ? 'greeting' : bubble?.kind

  return (
    <div
      ref={rootRef}
      className="dshc-root"
      style={style}
      data-connected={connected ? '1' : '0'}
      data-view={view}
      data-tilt={tilt}
      data-alert={agent === 'thinking' || agent === 'waiting' ? '1' : '0'}
      data-sad={agent === 'error' ? '1' : '0'}
      data-fx={fx?.name ?? ''}
      data-dragging={dragging ? '1' : '0'}
      data-walk={agent === 'tool' && !fx && !dragging && view === 'stand' ? '1' : '0'}
      data-breathe={agent === 'idle' && !greeting && !scripted ? '1' : '0'}
      data-panel={panel || ''}
    >
      {text ? (
        <div className={`dshc-bubble${kind === 'greeting' ? '' : ' dshc-fade'}`}>
          <div className="dshc-who">
            嗨皮
            <span>{connected ? agentLabel(agent) : '未连接本地服务'}</span>
          </div>
          <p className="dshc-text">{text}</p>
          {!greeting && bubble?.meta ? <div className="dshc-meta">{bubble.meta}</div> : null}
          {bubble?.kind === 'edit' ? (
            <div className="dshc-edit">
              <input type="datetime-local" value={editValue} onChange={(event) => setEditValue(event.target.value)} />
            </div>
          ) : null}
          {actions.length ? (
            <div className="dshc-acts">
              {actions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  className={`dshc-btn${action.primary ? ' primary' : ''}`}
                  onClick={() => void runAction(action)}
                >
                  {action.label}
                </button>
              ))}
            </div>
          ) : null}
          {!greeting ? (
            <button
              type="button"
              className="dshc-close"
              aria-label="收起"
              onClick={() => {
                if (bubble) {
                  setDismissed(bubble.id)
                  void sendAction(bubble.id, 'later')
                }
              }}
            >
              ×
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="dshc-stage">
        <div className="dshc-ground" />
        <div
          ref={petRef}
          className="dshc-pet"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerEnter={showHover}
          onPointerLeave={hideHover}
          onFocus={showHover}
          onBlur={hideHover}
          role="button"
          tabIndex={0}
          aria-label="嗨皮"
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') greet()
          }}
        >
          <div className="dshc-idle">
            <div className="dshc-tilt">
              <div className="dshc-look">
                <div
                  className="dshc-turn"
                  style={
                    turnPose
                      ? {
                          transform: `translateX(${turnPose.dx}px) scaleX(${turnPose.mirror ? -1 : 1}) scale(${turnPose.scale})`,
                        }
                      : undefined
                  }
                >
                  <div
                    className="dshc-imgwrap"
                    data-puppet={!clip && view === 'front' ? '1' : undefined}
                  >
                    {clip && clipName && scripted ? (
                      <video
                        key={`${clipName}-${scripted.seq}`}
                        className="dshc-video"
                        src={`${manifestBase}/anim/${clip.file}`}
                        autoPlay
                        loop={Boolean(scripted.loop)}
                        muted
                        playsInline
                        onEnded={onClipEnded}
                        onError={() => {
                          setVideoFailed((prev) => ({ ...prev, [clipName]: true }))
                          setScripted(null)
                        }}
                      />
                    ) : view === 'front' ? (
                      <div className="dshc-puppet">
                        <img
                          className="dshc-body"
                          src={assetUrl('pet-body.webp')}
                          alt=""
                          draggable={false}
                        />
                        <div className="dshc-head">
                          <img
                            src={assetUrl('pet-head.webp')}
                            alt="嗨皮"
                            draggable={false}
                          />
                          <img className="dshc-ear dshc-ear-l" src={assetUrl('pet-ear-l.webp')} alt="" draggable={false} />
                          <img className="dshc-ear dshc-ear-r" src={assetUrl('pet-ear-r.webp')} alt="" draggable={false} />
                          <span className={`dshc-lids${blinking ? ' on' : ''}`} aria-hidden="true">
                            <i />
                            <i />
                          </span>
                        </div>
                      </div>
                    ) : (
                      <img key={view} src={assetUrl(VIEW_FILE[view])} alt="嗨皮" draggable={false} />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div
          className="dshc-quickbar"
          data-show={hover && !bubble ? '1' : '0'}
          role="toolbar"
          aria-label="快捷指令"
          onPointerEnter={showHover}
          onPointerLeave={hideHover}
          onFocus={showHover}
          onBlur={hideHover}
        >
          <button type="button" className="dshc-quick" disabled={quiet} onClick={quickPat}>
            摸摸
          </button>
          <button
            type="button"
            className="dshc-quick"
            disabled={quiet}
            onClick={() => void sendAction(undefined, 'brief')}
          >
            简报
          </button>
          <button type="button" className="dshc-quick" disabled={quiet} onClick={quickSpin}>
            转圈
          </button>
          <button type="button" className="dshc-quick" disabled={quiet} onClick={quickWater}>
            喝水
          </button>
          <button type="button" className="dshc-quick" disabled={quiet} onClick={quickSit}>
            起身
          </button>
          <button type="button" className="dshc-quick" disabled={quiet} onClick={quickQuiet}>
            安静
          </button>
          <button
            type="button"
            className="dshc-quick"
            onClick={() => {
              showHover()
              setPanel((value) => (value === 'billing' ? false : 'billing'))
            }}
          >
            账单
            {snap?.billing.lowBalance ? <i className="dshc-dot" aria-label="余额偏低" /> : null}
          </button>
          <button
            type="button"
            className="dshc-quick strong"
            onClick={() => {
              showHover()
              setPanel((value) => (value === 'settings' ? false : 'settings'))
            }}
          >
            设置
          </button>
        </div>
      </div>

      {showBilling ? (
        <div className="dshc-panel dshc-billing">
          <h4>
            嗨皮 · 账单
            <button type="button" className="dshc-panel-close" onClick={() => setPanel(false)}>
              收起
            </button>
          </h4>
          <div className="dshc-balance">
            <span>DeepSeek 余额</span>
            <strong>
              {billing.balance.source === 'none' ? '未配置' : `¥${billing.balance.total}`}
            </strong>
            <em>
              {billing.balance.source === 'none'
                ? billing.balance.error || '登录 dsh 账号或填 API Key 后可查'
                : `${billing.balance.source === 'account' ? '官方账号' : 'API Key'} · ${
                    billing.balance.updatedAt
                      ? new Date(billing.balance.updatedAt).toLocaleTimeString('zh-CN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '—'
                  }`}
            </em>
          </div>
          <div className="dshc-bill-grid">
            <div>
              <span>充值余额</span>
              <b>¥{billing.balance.toppedUp}</b>
            </div>
            <div>
              <span>赠送余额</span>
              <b>¥{billing.balance.granted}</b>
            </div>
            <div>
              <span>今日消耗</span>
              <b>{formatCny(billing.today.costCny)}</b>
            </div>
            <div>
              <span>今日 Token</span>
              <b>{formatTokens(billing.today.totalTokens)}</b>
            </div>
            <div>
              <span>当前会话</span>
              <b>{formatCny(billing.session.costCny)}</b>
            </div>
            <div>
              <span>会话 Token</span>
              <b>{formatTokens(billing.session.totalTokens)}</b>
            </div>
          </div>
          <div className="dshc-bill-foot">
            <span>
              {billing.session.model} · {billing.priceMode === 'peak' ? '高峰计价' : '空闲计价'}
            </span>
            <span>
              {billing.today.loading
                ? '今日统计中…'
                : `今日 ${billing.today.sessions} 个会话${billing.today.partial ? '（部分）' : ''}`}
            </span>
          </div>
          <div className="dshc-row">
            <span>手动刷新</span>
            <span>
              <button type="button" className="dshc-mini" onClick={() => void refreshBilling()}>
                余额
              </button>
              <button type="button" className="dshc-mini" onClick={() => void rescanToday()}>
                重算今日
              </button>
            </span>
          </div>
          {billing.lowBalance ? (
            <div className="dshc-warn">余额低于 ¥{billing.threshold}，记得充一下。</div>
          ) : null}
          {billing.balance.error && billing.balance.source !== 'none' ? (
            <div className="dshc-note">{billing.balance.error}</div>
          ) : null}
          <p className="dshc-note">
            费用按 DeepSeek 官方目录价估算，最终以官方账单为准。余额需要 dsh 账号登录或 API Key，Key 只留在本机。
          </p>
        </div>
      ) : null}

      {showSettings ? (
        <>
          <div className="dshc-scrim" onClick={() => setPanel(false)} />
          <div className="dshc-panel dshc-settings" role="dialog" aria-label="嗨皮设置">
            <div className="dshc-panel-head">
              <h4>嗨皮 · 设置</h4>
              <button type="button" className="dshc-panel-close" onClick={() => setPanel(false)}>
                收起
              </button>
            </div>
            <div className="dshc-tabs" role="tablist">
              {SETTINGS_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  className="dshc-tab"
                  data-on={settingsTab === tab.id ? '1' : '0'}
                  aria-selected={settingsTab === tab.id}
                  onClick={() => setSettingsTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="dshc-tab-body">
              {settingsTab === 'general' ? (
                <>
                  <div className="dshc-row">
                    <span>对话里的提醒识别</span>
                    <button
                      type="button"
                      className="dshc-switch"
                      data-on={settings.detection ? '1' : '0'}
                      aria-label="对话里的提醒识别"
                      onClick={() => void update({ detection: !settings.detection })}
                    />
                  </div>
                  <div className="dshc-row">
                    <span>喝水提醒</span>
                    <button
                      type="button"
                      className="dshc-switch"
                      data-on={settings.water ? '1' : '0'}
                      aria-label="喝水提醒"
                      onClick={() => void update({ water: !settings.water })}
                    />
                  </div>
                  <div className="dshc-row">
                    <span>久坐提醒</span>
                    <button
                      type="button"
                      className="dshc-switch"
                      data-on={settings.sit ? '1' : '0'}
                      aria-label="久坐提醒"
                      onClick={() => void update({ sit: !settings.sit })}
                    />
                  </div>
                  <div className="dshc-row">
                    <span>工作时段</span>
                    <span>
                      <input type="time" value={settings.workStart} onChange={(event) => void update({ workStart: event.target.value })} />
                      <input type="time" value={settings.workEnd} onChange={(event) => void update({ workEnd: event.target.value })} />
                    </span>
                  </div>
                  <div className="dshc-row">
                    <span>久坐间隔（分钟）</span>
                    <input
                      type="number"
                      min={15}
                      max={240}
                      value={settings.sitIntervalMinutes}
                      onChange={(event) => void update({ sitIntervalMinutes: Number(event.target.value) })}
                    />
                  </div>
                  <div className="dshc-row">
                    <span>随机动作间隔（分钟）</span>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={settings.actionIntervalMinutes}
                      onChange={(event) => void update({ actionIntervalMinutes: Number(event.target.value) })}
                    />
                  </div>
                  <div className="dshc-sep" />
                  <div className="dshc-row">
                    <span>安静模式</span>
                    <span>
                      <input
                        type="number"
                        min={1}
                        max={480}
                        value={quietMinutes}
                        aria-label="安静时长（分钟）"
                        onChange={(event) => {
                          const minutes = Math.round(Number(event.target.value))
                          if (!Number.isFinite(minutes) || minutes < 1) return
                          void update({
                            quietMinutes: minutes,
                            ...(quiet ? { quietUntil: Date.now() + minutes * 60_000 } : {}),
                          })
                        }}
                      />
                      <em className="dshc-unit">分钟</em>
                      <button
                        type="button"
                        className="dshc-switch"
                        data-on={quiet ? '1' : '0'}
                        aria-label="安静模式"
                        onClick={() =>
                          void update({
                            quietUntil: quiet
                              ? 0
                              : Date.now() + quietMinutes * 60_000,
                          })
                        }
                      />
                    </span>
                  </div>
                  <div className="dshc-hint dshc-row-hint">
                    {quiet
                      ? `安静中，约 ${Math.max(1, Math.ceil((settings.quietUntil - Date.now()) / 60_000))} 分钟后自动恢复。`
                      : `开启后 ${quietMinutes} 分钟内不提醒、不随机动作。`}
                  </div>
                  <div className="dshc-row">
                    <span>宠物位置</span>
                    <button
                      type="button"
                      className="dshc-mini"
                      onClick={() => {
                        try {
                          localStorage.removeItem(POS_KEY)
                        } catch {
                          // ignore
                        }
                        setPos(null)
                      }}
                    >
                      回到默认位置
                    </button>
                  </div>
                  <p className="dshc-note">
                    识别开启后每轮只读最近几轮对话，原文不落盘；提醒和设置都只存在这台机器上。
                  </p>
                </>
              ) : null}

              {settingsTab === 'harness' ? (
                <>
                  <div className="dshc-note dshc-note-top">
                    本插件只对接 DeepSeek Harness，不需要配置其它 Agent 接入。
                  </div>
                  <div className="dshc-field">
                    <label>Harness 目录</label>
                    <input
                      type="text"
                      placeholder="留空 = $DSH_HOME 或 ~/.dsh"
                      value={settings.dshHome}
                      onChange={(event) => void update({ dshHome: event.target.value })}
                    />
                    <span className="dshc-hint">会话日志所在目录；留空自动读取环境变量。</span>
                  </div>
                  <div className="dshc-row">
                    <span>今日扫描上限</span>
                    <input
                      type="number"
                      min={20}
                      max={500}
                      value={settings.scanMaxSessions}
                      onChange={(event) => void update({ scanMaxSessions: Number(event.target.value) })}
                    />
                  </div>
                  <div className="dshc-field">
                    <label>余额来源</label>
                    <select
                      value={settings.balanceMode}
                      onChange={(event) => void update({ balanceMode: event.target.value as 'auto' | 'manual' })}
                    >
                      <option value="auto">自动获取（官方账号 / dsh 凭据 / 环境变量）</option>
                      <option value="manual">手动填 API Key</option>
                    </select>
                  </div>
                  <div className="dshc-sep" />
                  <div className="dshc-row">
                    <span>低余额提醒（元）</span>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={settings.lowBalanceThreshold}
                      onChange={(event) => void update({ lowBalanceThreshold: Number(event.target.value) })}
                    />
                  </div>
                  <div className="dshc-row">
                    <span>余额刷新（秒）</span>
                    <input
                      type="number"
                      min={15}
                      max={3600}
                      value={settings.balanceRefreshSeconds}
                      onChange={(event) => void update({ balanceRefreshSeconds: Number(event.target.value) })}
                    />
                  </div>
                  <div className="dshc-row">
                    <span>峰谷计价</span>
                    <button
                      type="button"
                      className="dshc-switch"
                      data-on={settings.peakMultiplier > 1 ? '1' : '0'}
                      aria-label="峰谷计价"
                      onClick={() => void update({ peakMultiplier: settings.peakMultiplier > 1 ? 1 : 2 })}
                    />
                  </div>
                  <div className="dshc-field">
                    <label>高峰窗口</label>
                    <input
                      type="text"
                      placeholder="9-12, 14-18"
                      value={settings.peakWindows}
                      onChange={(event) => void update({ peakWindows: event.target.value })}
                    />
                    <span className="dshc-hint">格式如 9-12, 14-18；只在工作日生效，倍率 ×2。</span>
                  </div>
                  <details className="dshc-prices">
                    <summary>价格覆盖（元 / 百万 tokens）</summary>
                    {(['flash', 'pro'] as const).map((kind) => {
                      const rule = kind === 'flash' ? settings.priceFlash : settings.pricePro
                      const fallback = kind === 'flash' ? { input: 1, cache: 0.02, output: 4 } : { input: 4.5, cache: 0.15, output: 13.5 }
                      return (
                        <div className="dshc-price-row" key={kind}>
                          <span>{kind === 'flash' ? 'Flash' : 'Pro'}</span>
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            placeholder={`输入 ${fallback.input}`}
                            value={rule?.inputCnyPerMillion ?? ''}
                            onChange={(event) => changePrice(kind, 'inputCnyPerMillion', event.target.value)}
                          />
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            placeholder={`缓存 ${fallback.cache}`}
                            value={rule?.cacheReadCnyPerMillion ?? ''}
                            onChange={(event) => changePrice(kind, 'cacheReadCnyPerMillion', event.target.value)}
                          />
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            placeholder={`输出 ${fallback.output}`}
                            value={rule?.outputCnyPerMillion ?? ''}
                            onChange={(event) => changePrice(kind, 'outputCnyPerMillion', event.target.value)}
                          />
                        </div>
                      )
                    })}
                    <p className="dshc-note">留空用内置价；缓存写入默认 0。</p>
                  </details>
                  {settings.balanceMode === 'manual' ? (
                    <>
                      <div className="dshc-field">
                        <label>API Key</label>
                        <div className="dshc-inline">
                          <input
                            type="password"
                            placeholder={billing?.balance.source === 'apikey' ? '已配置，留空不改' : '填 DeepSeek API Key'}
                            value={apiKeyInput}
                            onChange={(event) => setApiKeyInput(event.target.value)}
                          />
                          <button type="button" className="dshc-mini" onClick={() => void saveApiKey()}>
                            保存
                          </button>
                          <button type="button" className="dshc-mini" onClick={() => void clearApiKey()}>
                            清除
                          </button>
                        </div>
                      </div>
                      <div className="dshc-warn">
                        手填 Key 只写在本机 state.json（权限 0600），不会出现在 /state 快照里。
                      </div>
                    </>
                  ) : (
                    <div className="dshc-note">
                      自动模式按「官方账号 → dsh 凭据 → 环境变量 DEEPSEEK_API_KEY」顺序取，不读手填 Key。
                    </div>
                  )}
                  <div className="dshc-sep" />
                  <details className="dshc-advanced">
                    <summary>高级 · 本地服务地址</summary>
                    <div className="dshc-field">
                      <label>本地服务</label>
                      <div className="dshc-inline">
                        <input type="text" value={portInput} onChange={(event) => setPortInput(event.target.value)} />
                        <button type="button" className="dshc-mini" onClick={() => void reconnect()}>
                          重新连接
                        </button>
                      </div>
                      <span className="dshc-hint">
                        {connected ? '已连接本地桥' : '未连接本地桥'} · 默认 127.0.0.1:43110；端口被占用时插件会自动改用
                        43110–43119 里的空闲端口。
                      </span>
                    </div>
                    <p className="dshc-note">
                      一般不用改：这是插件自己做同机通信用的地址，不是需要手动启动的服务。同一台机器跑多个 dsh
                      时，给另一个实例设置环境变量 DSH_CORGI_PET_PORT，再在这里填对应端口。
                    </p>
                  </details>
                </>
              ) : null}

              {settingsTab === 'reminders' ? (
                <>
                  <div className="dshc-row">
                    <span>提醒计划</span>
                    <span>{snap.counts.pending} 条待触发</span>
                  </div>
                  {snap.reminders.length ? (
                    <ul className="dshc-reminders">
                      {snap.reminders.slice(0, 20).map((item) => (
                        <li key={item.id}>
                          <div>
                            <b>{item.text}</b>
                            <em>{formatReminder(item)}</em>
                          </div>
                          <div className="dshc-reminder-ops">
                            <button
                              type="button"
                              className="dshc-switch"
                              data-on={item.enabled ? '1' : '0'}
                              aria-label={`${item.text}启停`}
                              onClick={() => void toggleReminder(item)}
                            />
                            <button type="button" className="dshc-mini" onClick={() => startEditReminder(item)}>
                              编辑
                            </button>
                            <button type="button" className="dshc-mini" onClick={() => void removeReminderById(item.id)}>
                              删除
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="dshc-empty">还没有提醒。填好下面的内容和时间，点「添加提醒」。</div>
                  )}
                  <div className="dshc-sep" />
                  <div className="dshc-form-title">{editingReminder ? '编辑提醒' : '新建提醒'}</div>
                  <div className="dshc-reminder-form">
                    <input
                      className="dshc-span2"
                      type="text"
                      placeholder="提醒我…（例如：开会、喝水、收快递）"
                      value={reminderText}
                      onChange={(event) => setReminderText(event.target.value)}
                    />
                    <input
                      type="datetime-local"
                      className="dshc-span2"
                      value={reminderAt}
                      onChange={(event) => setReminderAt(event.target.value)}
                    />
                    <select
                      className="dshc-span2"
                      value={reminderRepeat}
                      onChange={(event) => setReminderRepeat(event.target.value as RepeatType)}
                    >
                      <option value="once">一次</option>
                      <option value="daily">每天</option>
                      <option value="weekdays">工作日</option>
                      <option value="weekly">每周</option>
                      <option value="interval">按间隔</option>
                    </select>
                    {reminderRepeat === 'weekly' ? (
                      <div className="dshc-weekdays dshc-span2">
                        <span className="dshc-hint">重复星期</span>
                        {WEEKDAYS.map((label, index) => (
                          <button
                            key={label}
                            type="button"
                            className="dshc-weekday"
                            data-on={reminderWeekdays.includes(index) ? '1' : '0'}
                            onClick={() => toggleWeekday(index)}
                          >
                            周{label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {reminderRepeat === 'interval' ? (
                      <label className="dshc-span2 dshc-inline">
                        <span>每</span>
                        <input
                          type="number"
                          min={1}
                          max={1440}
                          value={reminderInterval}
                          onChange={(event) => setReminderInterval(Number(event.target.value))}
                        />
                        <span>分钟提醒一次</span>
                      </label>
                    ) : null}
                    <div className="dshc-form-actions dshc-span2">
                      <button type="button" className="dshc-btn primary" onClick={() => void submitReminder()}>
                        {editingReminder ? '保存修改' : '添加提醒'}
                      </button>
                      {editingReminder ? (
                        <button type="button" className="dshc-mini" onClick={resetReminderForm}>
                          取消
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="dshc-note">重复提醒按触发时间的时分计算；错过超过 15 分钟会顺延到下一次。</div>
                  <div className="dshc-note">提醒只存在这台机器上。关掉浏览器或退出 dsh，提醒就不会响。</div>
                </>
              ) : null}

              {settingsTab === 'data' ? (
                <>
                  <div className="dshc-row">
                    <span>它读到了什么</span>
                    <button type="button" className="dshc-mini" onClick={() => void sendAction(undefined, 'clear-reading')}>
                      一键清空
                    </button>
                  </div>
                  {snap.reading.length ? (
                    <ul className="dshc-reading">
                      {snap.reading.slice(0, 8).map((item) => (
                        <li key={item.id}>
                          <b>
                            {item.text}
                            {item.when ? <em> · {item.when}</em> : null}
                          </b>
                          {item.evidence}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="dshc-empty">还没有读过对话。识别默认关闭，打开后只读最近几轮。</div>
                  )}
                  <div className="dshc-warn">原文只在内存里，不落盘、不上传；只存动作短句、绝对时间和指纹。</div>
                  <div className="dshc-sep" />
                  <div className="dshc-note">
                    落盘内容只有设置、提醒、按天聚合的用量和余额快照，位置在
                    <code> $DSH_HOME/corgi-pet/</code>。
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}

function agentLabel(state: string): string {
  switch (state) {
    case 'thinking':
      return '生成中'
    case 'tool':
      return '调工具'
    case 'waiting':
      return '等你确认'
    case 'done':
      return '完成'
    case 'error':
      return '出错'
    default:
      return '待机注视'
  }
}
