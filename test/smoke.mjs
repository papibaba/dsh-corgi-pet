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
delete process.env.DEEPSEEK_API_KEY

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
for (const name of ['front', 'side', 'back', 'stand', 'belly', 'head', 'body', 'ear-l', 'ear-r']) {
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

console.log('10. 任务卡片 / Token / 费用')
await post('/action', { bubbleId: brief.bubble.id, action: 'dismiss' })
await new Promise((resolve) => setTimeout(resolve, 80))
const session = { header: { id: 'smoke-session' } }
const fire = (event) => handlers.get('session/event')(session, event)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// 空闲时段：V4 Flash 输入 1 元 / 百万 tokens。
const offpeak = Date.parse('2026-12-07T20:00:00+08:00')
fire({ type: 'turn/start', data: { turn: 10 }, time: offpeak })
fire({ type: 'request/header', data: { header: { config: { model: 'deepseek-v4-flash' } } }, time: offpeak + 1_000 })
fire({
  type: 'user/message',
  data: { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我整理一下周报' }] },
  time: offpeak + 2_000,
})
fire({ type: 'step/start', data: { turn: 10, step: 1 }, time: offpeak + 3_000 })
fire({
  type: 'assistant/message',
  data: {
    turn: 10,
    step: 1,
    usage: { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    message: { content: [{ type: 'text', text: '周报整理好了。' }] },
  },
  time: offpeak + 4_000,
})
fire({ type: 'turn/end', data: { reason: { kind: 'completed' } }, time: offpeak + 5_000 })
await sleep(150)
const task = await state()
assert.equal(task.bubble.kind, 'task')
assert.match(task.bubble.text, /周报/)
assert.match(task.bubble.meta, /1M tokens/)
assert.match(task.bubble.meta, /¥1\.00/)
assert.match(task.bubble.copyText, /DeepSeek Harness/)
assert.equal(task.billing.session.totalTokens, 1_000_000)
assert.equal(Math.round(task.billing.session.costCny * 100) / 100, 1)

// 高峰时段：同一模型、同样输入，价格翻倍。
await post('/action', { bubbleId: task.bubble.id, action: 'dismiss' })
await sleep(80)
const peak = Date.parse('2026-12-07T10:00:00+08:00')
fire({ type: 'turn/start', data: { turn: 11 }, time: peak })
fire({ type: 'step/start', data: { turn: 11, step: 1 }, time: peak + 3_000 })
fire({
  type: 'assistant/message',
  data: {
    turn: 11,
    step: 1,
    usage: { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    message: { content: [{ type: 'text', text: '高峰时段也整理好了。' }] },
  },
  time: peak + 4_000,
})
fire({ type: 'turn/end', data: { reason: { kind: 'completed' } }, time: peak + 5_000 })
await sleep(150)
const peakTask = await state()
assert.match(peakTask.bubble.meta, /¥2\.00/)
assert.equal(Math.round(peakTask.billing.today.costCny * 100) / 100, 3)

console.log('11. 提醒 CRUD')
const added = await post('/reminders', {
  text: '十点站会',
  at: Date.now() + 60 * 60_000,
  repeat: 'daily',
}).then((res) => res.json())
assert.equal(added.ok, true)
const addedId = added.reminder.id
let list = (await state()).reminders
assert.ok(list.some((item) => item.id === addedId && item.repeat === 'daily'))
await post('/reminders/update', { id: addedId, enabled: false })
list = (await state()).reminders
assert.equal(list.find((item) => item.id === addedId).enabled, false)
await post('/reminders/delete', { id: addedId })
list = (await state()).reminders
assert.ok(!list.some((item) => item.id === addedId))

console.log('12. 余额默认未配置 / Key 不进快照')
const billing = (await state()).billing
assert.equal(billing.balance.source, 'none')
assert.equal(billing.today.loading, false)
const defaults = (await state()).settings
assert.equal(defaults.apiKey, '')
assert.equal(defaults.balanceMode, 'auto')
assert.equal(defaults.dshHome, '')
assert.equal(defaults.scanMaxSessions, 200)

console.log('13. Harness 参数切换')
await post('/settings', { balanceMode: 'manual' })
assert.equal((await state()).settings.balanceMode, 'manual')
await post('/settings', { balanceMode: 'auto' })
assert.equal((await state()).settings.balanceMode, 'auto')

rmSync(home, { recursive: true, force: true })
console.log('\n✓ smoke passed')
process.exit(0)
