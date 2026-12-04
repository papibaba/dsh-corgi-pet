/**
 * dsh-corgi-pet · 浏览器半边
 *
 * 只做两件事：注入自己的样式，然后往 frame 级浮层 `shell.overlay` 里
 * 注册一只狗。浮层本身是点击穿透的，狗和气泡自己打开 pointer-events。
 *
 * 这里不 import 任何 @deepseek-ai 客户端包：`react` 由浏览器模块表提供，
 * 其余 API 都是运行时稳定的小面（slots.inject / slots.register）。
 */

import { PetOverlay } from './pet.tsx'
import { CSS, STYLE_ID } from './styles.ts'

interface ClientContext {
  effect: (fn: () => (() => void) | void) => void
  slots: {
    inject: (name: string, callback: () => unknown) => void
    register: (options: Record<string, unknown>, component: unknown) => unknown
  }
}

export const inject = ['slots']

export function apply(ctx: ClientContext): void {
  ctx.effect(() => {
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = CSS
    document.head.appendChild(style)
    return () => {
      style.remove()
    }
  })

  ctx.slots.inject('shell.overlay', () =>
    ctx.slots.register(
      {
        name: 'shell.overlay',
        id: 'dsh-corgi-pet',
        order: 40,
        label: '嗨皮',
      },
      PetOverlay,
    ),
  )
}
