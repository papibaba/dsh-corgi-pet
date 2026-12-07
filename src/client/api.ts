/** 浏览器半边与宿主桥的通信。只依赖 fetch，不 import 任何 dsh 客户端包。 */

import type { PetSnapshot, Settings } from '../types.ts'

const BASE_KEY = 'dsh-corgi-pet:base'
const PORT_RANGE = [43110, 43111, 43112, 43113, 43114, 43115, 43116, 43117, 43118, 43119]

function normalize(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '')
  if (!trimmed) return 'http://127.0.0.1:43110'
  return /^https?:\/\//.test(trimmed) ? trimmed : `http://127.0.0.1:${trimmed}`
}

let base = normalize((typeof localStorage !== 'undefined' && localStorage.getItem(BASE_KEY)) || 'http://127.0.0.1:43110')

export function getBase(): string {
  return base
}

export function setBase(input: string): string {
  base = normalize(input)
  try {
    localStorage.setItem(BASE_KEY, base)
  } catch {
    // 隐私模式下 localStorage 可能不可用，忽略即可。
  }
  return base
}

async function request(path: string, init?: RequestInit): Promise<Response | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), 1600) : null
  try {
    return await fetch(`${base}${path}`, {
      ...init,
      signal: controller?.signal,
      headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
    })
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** 探测可用的本地桥；成功就把 base 固定下来。 */
export async function probe(): Promise<boolean> {
  const candidates = [base, ...PORT_RANGE.map((port) => `http://127.0.0.1:${port}`)]
  for (const candidate of candidates) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), 900) : null
    try {
      const res = await fetch(`${candidate}/health`, { signal: controller?.signal })
      if (res.ok) {
        base = candidate
        try {
          localStorage.setItem(BASE_KEY, base)
        } catch {
          // ignore
        }
        return true
      }
    } catch {
      // 试下一个
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  return false
}

export async function getState(): Promise<PetSnapshot | null> {
  const res = await request('/state')
  if (!res?.ok) return null
  try {
    return (await res.json()) as PetSnapshot
  } catch {
    return null
  }
}

export async function sendAction(bubbleId: string | undefined, action: string, value?: string): Promise<void> {
  await request('/action', {
    method: 'POST',
    body: JSON.stringify({ bubbleId, action, value }),
  })
}

export async function sendSettings(patch: Partial<Settings>): Promise<Settings | null> {
  const res = await request('/settings', {
    method: 'POST',
    body: JSON.stringify(patch),
  })
  if (!res?.ok) return null
  try {
    const data = (await res.json()) as { settings: Settings }
    return data.settings
  } catch {
    return null
  }
}

export async function refreshBilling(): Promise<void> {
  await request('/billing/refresh', { method: 'POST', body: '{}' })
}

export async function rescanToday(): Promise<void> {
  await request('/billing/rescan', { method: 'POST', body: '{}' })
}

export async function addReminder(input: {
  text: string
  at: number
  repeat?: string
  weekdays?: number[]
  intervalMinutes?: number
}): Promise<boolean> {
  const res = await request('/reminders', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  if (!res?.ok) return false
  try {
    return Boolean(((await res.json()) as { ok?: boolean }).ok)
  } catch {
    return false
  }
}

export async function updateReminder(id: string, patch: Record<string, unknown>): Promise<boolean> {
  const res = await request('/reminders/update', {
    method: 'POST',
    body: JSON.stringify({ id, ...patch }),
  })
  if (!res?.ok) return false
  try {
    return Boolean(((await res.json()) as { ok?: boolean }).ok)
  } catch {
    return false
  }
}

export async function deleteReminder(id: string): Promise<boolean> {
  const res = await request('/reminders/delete', {
    method: 'POST',
    body: JSON.stringify({ id }),
  })
  if (!res?.ok) return false
  try {
    return Boolean(((await res.json()) as { ok?: boolean }).ok)
  } catch {
    return false
  }
}

export function assetUrl(name: string): string {
  return `${base}/assets/${name}`
}
