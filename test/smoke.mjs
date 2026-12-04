/**
 * 宿主半边冒烟测试：不启动 dsh，用一个假 ctx 把插件跑起来。
 *
 * 覆盖：工具注册、状态事件映射、识别 -> 气泡 -> 确认 -> 落盘、
 * 回环桥 /health /state /assets、以及工具的只返回 {ok:true} 约束。
 */

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 43991
const home = mkdtempSync(join(tmpdir(), 'dsh-corgi-test-'))
process.env.DSH_HOME = home
process.env.DSH_CORGI_PET_PORT = String(PORT)

const pluginUrl = new URL('../lib/index.js', import.meta.url)
const mod = await import(pluginUrl.href)

const handlers = new Map()
const tools = new Map()
const ctx = {
  on(name, listener) {
    handlers.set(name, listener)
    return () => handlers.delete(name)
  },
  effect(fn) {
    return fn()
  },
  tools: {
    register(definition) {
      tools.set(definition.name, definition)
    },
  },
}

mod.apply(ctx)
await new Promise((resolve) => setTimeout(resolve, 300))

const base = `http://127.0.0.1:${PORT}`
const state = () => fetch(`${base}/state`).then((res) => res.json())
const post = (path, body) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

console.log('1. 工具注册')
assert.deepEqual([...tools.keys()].sort(), ['pet_event', 'pet_remind'])
assert.equal((await fetch(`${base}/health`).then((res) => res.json())).ok, true)

console.log('2. 默认关闭识别 / 默认状态')
const initial = await state()
assert.equal(initial.settings.detection, false)
assert.equal(initial.agent.state, 'idle')
assert.equal(initial.reminders.length, 0)

console.log('3. 打开识别，模拟一轮对话')
await post('/settings', { detection: true })
const now = Date.now()
const events = [
  {
    type: 'user/message',
    seq: 1,
    time: now - 60_000,
    data: { source: { kind: 'user' }, content: [{ type: 'text', text: '这版先不改' }] },
  },
  {
    type: 'assistant/message',
    seq: 2,
    time: now - 30_000,
    data: {
      message: {
        source: { kind: 'model' },
        content: [{ type: 'text', text: '好，明天下午三点跟客户对一下版本，记得把数据补上。' }],
      },
    },
  },
]
handlers.get('session/event')(
  { snapshotEvents: () => events },
  { type: 'turn/end', data: { reason: { kind: 'completed' } }, time: now },
)
await new Promise((resolve) => setTimeout(resolve, 150))

const asked = await state()
assert.equal(asked.agent.state, 'done')
assert.equal(asked.bubble.kind, 'detected')
assert.match(asked.bubble.text, /明天下午三点|明天 15:00/)
assert.equal(asked.reading.length, 1)
assert.equal(asked.reminders.length, 0, '识别后只能先问，不能自动建提醒')

// 同一轮事件再送一次（时间戳不同），不能重复读、重复弹。
handlers.get('session/event')(
  { snapshotEvents: () => events },
  { type: 'turn/end', data: { reason: { kind: 'completed' } }, time: now + 60_000 },
)
await new Promise((resolve) => setTimeout(resolve, 120))
const again = await state()
assert.equal(again.reading.length, 1, '重复 turn/end 不能重复记录同一条规则')
assert.equal(again.counts.detected, 1, '重复 turn/end 不能多出一个候选')

console.log('4. 确认后落一条 detected 提醒')
await post('/action', { bubbleId: asked.bubble.id, action: 'save-detected' })
await new Promise((resolve) => setTimeout(resolve, 150))
const saved = await state()
assert.equal(saved.reminders.length, 1)
assert.equal(saved.reminders[0].source, 'detected')
assert.equal(saved.counts.pending, 1)

console.log('5. 工具通道只返回 {ok:true}')
const remind = tools.get('pet_remind')
const out = await remind.execute({ when: '半小时后', text: '喝口水' }, { signal: new AbortController().signal })
assert.deepEqual(out, { ok: true })
const warned = await state()
assert.equal(warned.reminders.length, 2)

console.log('6. 静态素材')
const manifest = await fetch(`${base}/anim/manifest.json`)
assert.equal(manifest.status, 200)
assert.equal(typeof (await manifest.json()), 'object')
for (const name of ['front', 'side', 'back', 'sit', 'stand', 'bow', 'belly', 'spin', 'head', 'body', 'ear-l', 'ear-r']) {
  const asset = await fetch(`${base}/assets/pet-${name}.webp`)
  assert.equal(asset.status, 200, `pet-${name}.webp 应该可访问`)
  assert.equal(asset.headers.get('content-type'), 'image/webp')
  assert.ok((await asset.arrayBuffer()).byteLength > 10_000)
}
for (const name of ['butterfly', 'jump', 'lie', 'roll', 'sigh', 'spin']) {
  const clip = await fetch(`${base}/anim/${name}.webm`)
  assert.equal(clip.status, 200, `${name}.webm 应该可访问`)
  assert.equal(clip.headers.get('content-type'), 'video/webm')
  assert.ok((await clip.arrayBuffer()).byteLength > 5_000, `${name}.webm 不能是空文件`)
}

console.log('7. 事件 -> 状态映射')
handlers.get('session/event')({}, { type: 'turn/start', data: { turn: 2 } })
await new Promise((resolve) => setTimeout(resolve, 80))
assert.equal((await state()).agent.state, 'thinking')
handlers.get('session/event')({}, { type: 'tool/call', data: { name: 'read_file' } })
await new Promise((resolve) => setTimeout(resolve, 80))
assert.equal((await state()).agent.state, 'tool')

console.log('8. 头顶快捷指令')
await post('/action', { action: 'quick-water' })
await new Promise((resolve) => setTimeout(resolve, 80))
const quick = await state()
assert.equal(quick.bubble.kind, 'reminder')
assert.match(quick.bubble.text, /喝水/)

console.log('9. 简报快捷指令')
await post('/action', { action: 'brief' })
await new Promise((resolve) => setTimeout(resolve, 80))
const brief = await state()
assert.equal(brief.bubble.kind, 'reminder')
assert.match(brief.bubble.text, /主人/)

rmSync(home, { recursive: true, force: true })
console.log('\n✓ smoke passed')
process.exit(0)
