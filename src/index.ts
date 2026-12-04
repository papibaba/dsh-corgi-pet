/**
 * dsh-corgi-pet · 宿主半边
 *
 * 桌宠是一个独立的外部界面（浏览器里的 shell.overlay），宿主这边只负责：
 * - 用 session/event 感知 agent 状态；
 * - 本地调度提醒；
 * - 在开关打开时做对话识别；
 * - 通过 127.0.0.1 回环桥把状态给界面。
 *
 * 工具通道（pet_event / pet_remind）也注册在这里。返回值只有 `{ok:true}`，
 * 不返回可朗读的文案——这是 v0.4 定下的「只进不出」硬约束。
 */

import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { Bridge } from './bridge.ts'
import { PetEngine } from './engine.ts'

export const name = 'dsh-corgi-pet'
export const inject = ['tools']

const assetsDir = fileURLToPath(new URL('../assets/', import.meta.url))

export function apply(ctx: Context): void {
  const engine = new PetEngine()
  const bridge = new Bridge(engine, assetsDir)

  ctx.effect(() => {
    engine.attach(ctx)
    bridge.start()
    return () => {
      bridge.stop()
      engine.dispose()
    }
  })

  const okOutput = {
    schema: {
      type: 'object' as const,
      properties: { ok: { type: 'boolean' as const } },
      additionalProperties: false,
    },
    render: () => [{ type: 'text' as const, text: 'ok' }],
  }

  ctx.tools.register(
    defineTool({
      name: 'pet_event',
      description:
        'Tell the desktop corgi what the agent is doing right now. Call it only at meaningful transitions: start thinking, start a tool, need the user, finished, or failed. The pet only listens; it never writes back to the conversation.',
      parameters: {
        state: {
          type: 'string',
          required: true,
          enum: ['idle', 'thinking', 'tool', 'waiting', 'done', 'error'],
          description: 'Current agent state the pet should show.',
        },
        note: {
          type: 'string',
          description: 'Optional short note for the pet bubble (max 40 chars). Ignored for idle/thinking/tool.',
        },
      },
      output: okOutput,
      async execute(args) {
        engine.setStateFromTool(args.state, args.note)
        return { ok: true }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'pet_remind',
      description:
        'Ask the desktop corgi to remember one thing for the user. Pass a Chinese time expression such as 明天下午三点, 下周三, or 半小时后. The pet stores it locally and fires a bubble; it does not create host reminders.',
      parameters: {
        when: {
          type: 'string',
          required: true,
          description: 'Chinese time expression, e.g. 明天下午三点 / 下周三 / 半小时后 / 3月5日.',
        },
        text: {
          type: 'string',
          required: true,
          description: 'What to remind the user about, one short sentence (max 60 chars).',
        },
      },
      output: okOutput,
      async execute(args) {
        engine.addReminderFromTool(args.when, args.text)
        return { ok: true }
      },
    }),
  )
}
