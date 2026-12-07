/**
 * 今日跨会话用量扫描。
 *
 * dsh 的会话日志是 `session.v4.jsonl.zstd`：一个文件里按事件逐帧追加 zstd，
 * 每帧通常就是一行 JSON。Node 的 `zstdDecompressSync` 只解第一帧，所以这里
 * 先按 zstd 帧头算出每帧边界，再逐帧解压。
 *
 * 只扫今天写过（mtime 在今天）的会话，默认最多 200 个；结果按文件指纹缓存，
 * 会话没变就不重复解压。扫描是异步的，每处理一个文件让出一次事件循环，
 * 避免和 dsh 的界面抢同一根线程。
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { segmentOf } from './pricing.ts'
import type { Settings, TokenUsage, UsageSegment } from './types.ts'

const SESSION_FILE = 'session.v4.jsonl.zstd'
const CACHE_MAX = 400
const DEFAULT_MAX_SESSIONS = 200

export interface ScannedToday {
  segments: UsageSegment[]
  sessions: number
  partial: boolean
  scannedAt: number
}

interface RawEntry {
  usage: TokenUsage
  model: string
  time: number
}

interface CacheEntry {
  mtimeMs: number
  size: number
  dayStart: number
  entries: RawEntry[]
}

const cache = new Map<string, CacheEntry>()

function frameLength(buffer: Buffer, offset: number): number {
  if (offset + 4 > buffer.length) throw new Error('truncated zstd frame')
  if (buffer.readUInt32LE(offset) !== 0xfd2fb528) throw new Error('bad zstd magic')
  let cursor = offset + 4
  const descriptor = buffer[cursor]
  cursor += 1
  const fcsFlag = descriptor >> 6
  const singleSegment = (descriptor >> 5) & 1
  const checksum = (descriptor >> 2) & 1
  const dictFlag = descriptor & 3
  if (!singleSegment) cursor += 1 // window descriptor
  cursor += [0, 1, 2, 4][dictFlag] // dictionary id
  const fcsLength = fcsFlag === 0 ? (singleSegment ? 1 : 0) : [0, 2, 4, 8][fcsFlag]
  cursor += fcsLength

  for (;;) {
    if (cursor + 3 > buffer.length) throw new Error('truncated block header')
    const header = buffer[cursor] | (buffer[cursor + 1] << 8) | (buffer[cursor + 2] << 16)
    cursor += 3
    const last = header & 1
    const type = (header >> 1) & 3
    const size = header >>> 3
    if (type === 1) cursor += 1
    else cursor += size
    if (last) break
    if (cursor > buffer.length) throw new Error('truncated block')
  }
  if (checksum) cursor += 4
  if (cursor > buffer.length) throw new Error('truncated checksum')
  return cursor - offset
}

/** 解压一个由多帧拼接成的 zstd 文件。 */
export function decompressZstdFrames(buffer: Buffer): Buffer {
  const parts: Buffer[] = []
  let offset = 0
  while (offset < buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0xfd2fb528) {
      const next = buffer.indexOf(Buffer.from([0x28, 0xb5, 0x2f, 0xfd]), offset + 1)
      if (next < 0) break
      offset = next
      continue
    }
    let length = 0
    try {
      length = frameLength(buffer, offset)
    } catch {
      break
    }
    try {
      parts.push(zstdDecompressSync(buffer.subarray(offset, offset + length)))
    } catch {
      // 单帧损坏：跳过这一帧，继续找下一帧。
    }
    offset += length
  }
  return parts.length ? Buffer.concat(parts) : zstdDecompressSync(buffer)
}

/** 读取一个会话文件里的 usage 事件，按 turn/step 去重并跟踪模型。 */
export function readSessionUsage(file: string): RawEntry[] {
  const buffer = readFileSync(file)
  const text = decompressZstdFrames(buffer).toString('utf8')
  const entries = new Map<string, RawEntry>()
  let model = ''

  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let event: {
      type?: unknown
      time?: unknown
      data?: Record<string, unknown>
    }
    try {
      event = JSON.parse(trimmed) as typeof event
    } catch {
      continue
    }
    const type = typeof event.type === 'string' ? event.type : ''
    const data = event.data && typeof event.data === 'object' ? event.data : {}
    if (type === 'request/header') {
      const config = (data.header as { config?: { model?: unknown } } | undefined)?.config
      if (typeof config?.model === 'string' && config.model !== '') model = config.model
      continue
    }
    if (type === 'request/context') {
      if (typeof data.model === 'string' && data.model !== '') model = data.model
      continue
    }
    if (type !== 'assistant/message') continue
    const usage = data.usage as TokenUsage | undefined
    if (!usage || typeof usage !== 'object') continue
    const turn = Number(data.turn)
    const step = Number(data.step)
    const time = Number(event.time)
    if (!Number.isFinite(time)) continue
    const key = Number.isFinite(turn) && Number.isFinite(step) ? `${turn}/${step}` : `${time}`
    entries.set(key, { usage, model, time })
  }

  return [...entries.values()]
}

function listSessionFiles(root: string, dayStart: number): Array<{ file: string; mtimeMs: number; size: number }> {
  const out: Array<{ file: string; mtimeMs: number; size: number }> = []
  const walk = (dir: string, depth: number): void => {
    if (depth > 4) return
    let names: string[] = []
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      const full = join(dir, name)
      let stat
      try {
        stat = statSync(full)
      } catch {
        continue
      }
      if (stat.isDirectory()) {
        walk(full, depth + 1)
        continue
      }
      if (name !== SESSION_FILE) continue
      if (stat.mtimeMs < dayStart) continue
      out.push({ file: full, mtimeMs: stat.mtimeMs, size: stat.size })
    }
  }
  walk(root, 0)
  out.sort((a, b) => b.mtimeMs - a.mtimeMs)
  return out
}

function dayStartOf(now: number): number {
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

/**
 * 扫描今天写过的会话。`excludeSessionId` 用于排除当前会话：
 * 当前会话的用量由宿主内存里的增量负责，避免和磁盘文件重复计算。
 */
export async function scanToday(options: {
  dshHome: string
  settings: Partial<Settings>
  excludeSessionIds?: string[]
  now?: number
  maxSessions?: number
}): Promise<ScannedToday> {
  const now = options.now ?? Date.now()
  const dayStart = dayStartOf(now)
  const root = join(options.dshHome, 'sessions')
  const maxSessions = Math.max(1, Math.min(500, options.maxSessions ?? DEFAULT_MAX_SESSIONS))
  if (!existsSync(root)) {
    return { segments: [], sessions: 0, partial: false, scannedAt: now }
  }

  const files = listSessionFiles(root, dayStart)
  const exclude = (options.excludeSessionIds ?? []).map((item) => item.trim()).filter(Boolean)
  const eligible = exclude.length
    ? files.filter((item) => {
        const normalized = item.file.split(/[\\/]/).join('/')
        return !exclude.some(
          (id) => normalized.includes(`/${id}/`) || normalized.includes(id),
        )
      })
    : files
  const selected = eligible.slice(0, maxSessions)
  const segments: UsageSegment[] = []
  let sessions = 0

  for (const item of selected) {
    let entry = cache.get(item.file)
    if (!entry || entry.mtimeMs !== item.mtimeMs || entry.size !== item.size || entry.dayStart !== dayStart) {
      try {
        entry = {
          mtimeMs: item.mtimeMs,
          size: item.size,
          dayStart,
          entries: readSessionUsage(item.file),
        }
        cache.set(item.file, entry)
      } catch {
        entry = undefined
      }
    }
    if (entry) {
      let used = false
      for (const raw of entry.entries) {
        if (raw.time < dayStart || raw.time > now) continue
        used = true
        segments.push(segmentOf(raw.usage, raw.model, raw.time, options.settings))
      }
      if (used) sessions += 1
    }
    // 让出事件循环，别和 dsh 抢同一根线程。
    await new Promise((resolve) => setImmediate(resolve))
  }

  // 缓存按插入序淘汰最旧的条目。
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next()
    if (oldest.done) break
    cache.delete(oldest.value)
  }

  return {
    segments,
    sessions,
    partial: eligible.length > selected.length,
    scannedAt: Date.now(),
  }
}
