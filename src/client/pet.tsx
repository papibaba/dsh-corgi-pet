/** 悬浮在 dsh Web UI 上的桌宠本体。 */

import React from 'react'
import type { BubbleAction, PetSnapshot } from '../types.ts'
import { assetUrl, getBase, getState, probe, sendAction, sendSettings, setBase } from './api.ts'

type View = 'front' | 'side' | 'back' | 'sit' | 'stand' | 'bow' | 'belly'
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
  sit: 'pet-sit.webp',
  stand: 'pet-stand.webp',
  bow: 'pet-bow.webp',
  belly: 'pet-belly.webp',
}

const GREETINGS = ['嗯？', '在。', '我在这儿呢。', '你摸到我了。']
const BELLY_LINES = ['肚皮只给你看。', '别挠，痒。']
const ACTION_LINES: Record<string, string[]> = {
  butterfly: ['有蝴蝶！', '你看，它飞过来了。'],
  jump: ['嘿！', '跳一下。'],
  lie: ['趴一会儿。', '陪我躺会儿。'],
  roll: ['打个滚。', '肚皮给你看。'],
  sigh: ['唉——', '没什么，就是叹口气。'],
  spin: ['转一圈。', '看好了。'],
}

/** pngseq_clean 里预渲染好的六种动作，循环播放时随机挑一个。 */
const ACTIONS = ['butterfly', 'jump', 'lie', 'roll', 'sigh', 'spin'] as const

const POS_KEY = 'dsh-corgi-pet:pos'
const AUTO_BACK_MS = 30_000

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
  const [scripted, setScripted] = React.useState<{ name: string; seq: number } | null>(null)
  const [videoFailed, setVideoFailed] = React.useState<Record<string, boolean>>({})
  const [manifestBase, setManifestBase] = React.useState(() => getBase())
  const [pos, setPos] = React.useState<{ x: number; y: number } | null>(() => loadPos())
  const [panel, setPanel] = React.useState(false)
  const [greeting, setGreeting] = React.useState<string | null>(null)
  const [dismissed, setDismissed] = React.useState<string | null>(null)
  const [editValue, setEditValue] = React.useState('')
  const [portInput, setPortInput] = React.useState(() => getBase())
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
    (name: string): boolean => {
      if (!clips[name]) return false
      clipSeq.current += 1
      setScripted({ name, seq: clipSeq.current })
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
        setView('stand')
        break
      case 'thinking':
        setView('front')
        playFx('nod', 1200)
        break
      case 'waiting':
        setView('front')
        playFx('paw', 1500)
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
      if (!playClip('butterfly')) playFx('call', 2100)
    } else if (bubble.kind === 'done') {
      if (!playClip('jump')) playFx('hop', 950)
    } else if (bubble.kind === 'error') {
      if (!playClip('sigh')) playFx('sad', 2200)
    } else {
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
    playClip('jump')
    void sendAction(undefined, 'quick-sit')
  }

  const quickQuiet = (): void => {
    touch()
    playClip('lie')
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
  const showSettings = panel && settings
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

  // 随机动作：按设置间隔从六种预渲染动作里挑一个播，不打断气泡和拖拽。
  // 依赖只放布尔量，避免每秒轮询生成的新 bubble 对象把计时器重置掉。
  const hasBubble = Boolean(bubble)
  React.useEffect(() => {
    const minutes = settings?.actionIntervalMinutes ?? 5
    if (!minutes) return
    const timer = window.setInterval(() => {
      if (hasBubble || panel || dragging) return
      const names = ACTIONS.filter((name) => clips[name])
      const pool = names.filter((name) => name !== lastClip.current)
      const name = pool[Math.floor(Math.random() * pool.length)]
      if (!name) return
      lastClip.current = name
      playClip(name)
    }, minutes * 60_000)
    return () => window.clearInterval(timer)
  }, [settings?.actionIntervalMinutes, clips, hasBubble, panel, dragging, playClip])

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
    >
      {text ? (
        <div className={`dshc-bubble${kind === 'greeting' ? '' : ' dshc-fade'}`}>
          <div className="dshc-who">
            嗨皮
            <span>{connected ? agentLabel(agent) : '未连接本地服务'}</span>
          </div>
          <p className="dshc-text">{text}</p>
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
                        loop={false}
                        muted
                        playsInline
                        onEnded={() => setScripted(null)}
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
          <button type="button" className="dshc-quick" onClick={quickPat}>
            摸摸
          </button>
          <button
            type="button"
            className="dshc-quick"
            onClick={() => void sendAction(undefined, 'brief')}
          >
            简报
          </button>
          <button type="button" className="dshc-quick" onClick={quickSpin}>
            转圈
          </button>
          <button type="button" className="dshc-quick" onClick={quickWater}>
            喝水
          </button>
          <button type="button" className="dshc-quick" onClick={quickSit}>
            起身
          </button>
          <button type="button" className="dshc-quick" onClick={quickQuiet}>
            安静
          </button>
          <button
            type="button"
            className="dshc-quick strong"
            onClick={() => {
              showHover()
              setPanel((value) => !value)
            }}
          >
            设置
          </button>
        </div>
      </div>

      {showSettings ? (
        <div className="dshc-panel">
          <h4>
            嗨皮 · 设置
            <button type="button" onClick={() => setPanel(false)}>
              收起
            </button>
          </h4>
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
          <div className="dshc-row">
            <span>安静 1 小时</span>
            <button
              type="button"
              className="dshc-mini"
              onClick={() => void update({ quietUntil: Date.now() + 60 * 60 * 1000 })}
            >
              {settings.quietUntil > Date.now() ? '安静中' : '开始'}
            </button>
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
          <div className="dshc-sep" />
          <div className="dshc-row">
            <span>它读到了什么</span>
            <button type="button" className="dshc-mini" onClick={() => void sendAction(undefined, 'clear-reading')}>
              一键清空
            </button>
          </div>
          {snap.reading.length ? (
            <ul className="dshc-reading">
              {snap.reading.slice(0, 5).map((item) => (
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
          <div className="dshc-row">
            <span>本地服务</span>
            <input type="text" value={portInput} onChange={(event) => setPortInput(event.target.value)} />
          </div>
          <div className="dshc-row">
            <span>{connected ? '已连接' : '未连接'}</span>
            <button type="button" className="dshc-mini" onClick={() => void reconnect()}>
              重新连接
            </button>
          </div>
          <p className="dshc-note">提醒只存在这台机器上。关掉浏览器或退出 dsh，提醒就不会响。</p>
        </div>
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
