/**
 * 本地桥：宿主半边在 127.0.0.1 上开一个小 HTTP 服务，浏览器半边轮询它。
 *
 * 为什么不用 dsh 的 Remote 通道：Remote 端点要写 Host API controller，
 * 属于内部装配，跨版本容易碎；桌宠只需要一个单向状态快照和三个动作，
 * 用同机回环 HTTP 把耦合降到最低，插件卸载时一并关闭。
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PetEngine } from './engine.ts'

const ASSET_WHITELIST = new Set([
  'pet-front.webp',
  'pet-side.webp',
  'pet-back.webp',
  'pet-sit.webp',
  'pet-stand.webp',
  'pet-bow.webp',
  'pet-belly.webp',
  'pet-spin.webp',
  'pet-head.webp',
  'pet-body.webp',
  'pet-ear-l.webp',
  'pet-ear-r.webp',
])

function cors(origin: string | undefined, res: ServerResponse): void {
  const allowed =
    !origin ||
    origin === 'null' ||
    /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin)
  res.setHeader('Access-Control-Allow-Origin', allowed && origin ? origin : '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Vary', 'origin')
}

function json(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.end(body)
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    let raw = ''
    let done = false
    req.on('data', (chunk) => {
      if (done) return
      raw += String(chunk)
      if (raw.length > 64 * 1024) {
        done = true
        resolve({})
      }
    })
    req.on('end', () => {
      if (done) return
      try {
        resolve(raw ? JSON.parse(raw) : {})
      } catch {
        resolve({})
      }
    })
    req.on('error', () => resolve({}))
  })
}

export class Bridge {
  private server: Server | null = null

  constructor(
    private readonly engine: PetEngine,
    private readonly assetsDir: string,
  ) {}

  start(): void {
    if (this.server) return
    const server = createServer((req, res) => {
      void this.handle(req, res)
    })
    this.server = server
    server.on('error', (error) => {
      // 端口被占时不阻塞 dsh 启动，客户端会显示「未连接」。
      console.warn(`[dsh-corgi-pet] bridge unavailable on 127.0.0.1:${this.engine.getPort()}:`, error)
    })
    server.listen(this.engine.getPort(), '127.0.0.1')
  }

  stop(): void {
    this.server?.close()
    this.server = null
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin
    cors(origin, res)
    if (req.method === 'OPTIONS') {
      res.statusCode = 204
      res.end()
      return
    }

    const url = new URL(req.url || '/', `http://127.0.0.1:${this.engine.getPort()}`)
    const path = url.pathname

    if (req.method === 'GET' && path === '/health') {
      json(res, 200, {
        ok: true,
        name: 'dsh-corgi-pet',
        ts: Date.now(),
        lastPoll: this.engine.getLastPoll(),
      })
      return
    }

    if (req.method === 'GET' && path === '/state') {
      this.engine.notePoll()
      json(res, 200, this.engine.snapshot())
      return
    }

    if (req.method === 'POST' && path === '/reload') {
      this.engine.reload()
      json(res, 200, { ok: true, version: this.engine.snapshot().version })
      return
    }

    if (req.method === 'GET' && path === '/settings') {
      json(res, 200, this.engine.snapshot().settings)
      return
    }

    if (req.method === 'POST' && path === '/settings') {
      const body = (await readBody(req)) as Record<string, unknown>
      this.engine.updateSettings(body)
      json(res, 200, { ok: true, settings: this.engine.snapshot().settings })
      return
    }

    if (req.method === 'POST' && path === '/action') {
      const body = (await readBody(req)) as { bubbleId?: string; action?: string; value?: string }
      if (typeof body.action === 'string') {
        this.engine.act(body.bubbleId, body.action, typeof body.value === 'string' ? body.value : undefined)
      }
      json(res, 200, { ok: true })
      return
    }

    if (req.method === 'GET' && path === '/anim/manifest.json') {
      const file = join(this.assetsDir, 'anim', 'manifest.json')
      res.statusCode = 200
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(existsSync(file) ? readFileSync(file) : '{}')
      return
    }

    if (req.method === 'GET' && path.startsWith('/anim/') && path.endsWith('.webm')) {
      const name = path.slice('/anim/'.length)
      if (!/^[a-z0-9-]+\.webm$/.test(name)) {
        json(res, 404, { ok: false })
        return
      }
      const file = join(this.assetsDir, 'anim', name)
      if (!existsSync(file)) {
        json(res, 404, { ok: false })
        return
      }
      res.statusCode = 200
      res.setHeader('content-type', 'video/webm')
      res.setHeader('Cache-Control', 'public, max-age=3600')
      res.end(readFileSync(file))
      return
    }

    if (req.method === 'GET' && path.startsWith('/assets/')) {
      const name = path.slice('/assets/'.length)
      if (!ASSET_WHITELIST.has(name)) {
        json(res, 404, { ok: false })
        return
      }
      const file = join(this.assetsDir, name)
      if (!existsSync(file)) {
        json(res, 404, { ok: false })
        return
      }
      res.statusCode = 200
      res.setHeader('content-type', 'image/webp')
      res.setHeader('Cache-Control', 'public, max-age=3600')
      res.end(readFileSync(file))
      return
    }

    json(res, 404, { ok: false })
  }
}
