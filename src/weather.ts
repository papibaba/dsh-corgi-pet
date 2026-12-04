/**
 * 天气简报：先用 IP 定位，再取当天天气。
 *
 * 只读外部接口，拿不到就返回 null，提醒回退成不带天气的版本；
 * 定位结果在进程内缓存，天气最多每 30 分钟刷新一次，别把接口当心跳打。
 */

export interface WeatherBrief {
  city: string
  desc: string
  temp: number
  feels: number
  min: number
  max: number
  humidity: number
  rainChance: number
  uv: number
}

interface Geo {
  city: string
  lat: number
  lon: number
}

let cachedGeo: Geo | null = null

/** WMO 天气码 → 中文短描述。 */
function describeWeather(code: number): string {
  if (code === 0) return '晴'
  if (code === 1) return '大致晴朗'
  if (code === 2) return '多云'
  if (code === 3) return '阴天'
  if (code === 45 || code === 48) return '有雾'
  if (code >= 51 && code <= 57) return '毛毛雨'
  if (code >= 61 && code <= 67) return '下雨'
  if (code >= 71 && code <= 77) return '下雪'
  if (code >= 80 && code <= 82) return '阵雨'
  if (code >= 85 && code <= 86) return '阵雪'
  if (code >= 95) return '雷雨'
  return '天气一般'
}

/** vore 直接给中文城市名和经纬度，国内 IP 比通用库准。 */
async function locateVore(): Promise<Geo | null> {
  try {
    const res = await fetch('https://api.vore.top/api/IPdata', { signal: AbortSignal.timeout(5_000) })
    const data = (await res.json()) as {
      code?: number
      ipdata?: { info2?: string }
      detail?: { city?: string; latitude?: string; longitude?: string }
    }
    const lat = Number(data.detail?.latitude)
    const lon = Number(data.detail?.longitude)
    const city = data.ipdata?.info2 || data.detail?.city
    if (data.code === 200 && city && Number.isFinite(lat) && Number.isFinite(lon)) {
      return { city, lat, lon }
    }
  } catch {
    // 换下一个来源
  }
  return null
}

/** pconline 给城市但没有坐标，用 open-meteo 的地理编码补上。 */
async function geocodeCity(name: string): Promise<{ lat: number; lon: number } | null> {
  const query = /[市区县]$/.test(name) ? name : `${name}市`
  try {
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
    url.searchParams.set('name', query)
    url.searchParams.set('count', '1')
    url.searchParams.set('language', 'zh')
    url.searchParams.set('format', 'json')
    const res = await fetch(url, { signal: AbortSignal.timeout(5_000) })
    const data = (await res.json()) as { results?: Array<{ latitude?: number; longitude?: number }> }
    const hit = data.results?.[0]
    if (typeof hit?.latitude === 'number' && typeof hit?.longitude === 'number') {
      return { lat: hit.latitude, lon: hit.longitude }
    }
  } catch {
    // 忽略
  }
  return null
}

async function locatePconline(): Promise<Geo | null> {
  try {
    const res = await fetch('https://whois.pconline.com.cn/ipJson.jsp?json=true', {
      signal: AbortSignal.timeout(5_000),
    })
    const text = new TextDecoder('gbk').decode(await res.arrayBuffer())
    const data = JSON.parse(text) as { city?: string }
    if (!data.city) return null
    const point = await geocodeCity(data.city)
    if (!point) return null
    return { city: data.city, ...point }
  } catch {
    return null
  }
}

async function locateIpapi(): Promise<Geo | null> {
  try {
    const res = await fetch('http://ip-api.com/json/?lang=zh-CN&fields=status,city,regionName,lat,lon', {
      signal: AbortSignal.timeout(5_000),
    })
    const data = (await res.json()) as {
      status?: string
      city?: string
      regionName?: string
      lat?: number
      lon?: number
    }
    if (data.status === 'success' && typeof data.lat === 'number' && typeof data.lon === 'number') {
      return { city: data.city || data.regionName || '', lat: data.lat, lon: data.lon }
    }
  } catch {
    // 定位失败就当没有天气，不阻塞桌宠。
  }
  return null
}

async function locate(): Promise<Geo | null> {
  if (cachedGeo) return cachedGeo
  cachedGeo = (await locateVore()) || (await locatePconline()) || (await locateIpapi())
  return cachedGeo
}

export async function fetchWeather(): Promise<WeatherBrief | null> {
  const geo = await locate()
  if (!geo) return null

  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', String(geo.lat))
  url.searchParams.set('longitude', String(geo.lon))
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code',
  )
  url.searchParams.set(
    'daily',
    'temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max',
  )
  url.searchParams.set('timezone', 'auto')
  url.searchParams.set('forecast_days', '1')

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6_000) })
    if (!res.ok) return null
    const data = (await res.json()) as {
      current?: Record<string, number>
      daily?: Record<string, number[]>
    }
    const current = data.current
    const daily = data.daily
    if (!current || !daily) return null

    const num = (value: unknown, fallback = 0): number => {
      const n = Number(value)
      return Number.isFinite(n) ? n : fallback
    }

    return {
      city: geo.city,
      desc: describeWeather(num(current.weather_code)),
      temp: Math.round(num(current.temperature_2m)),
      feels: Math.round(num(current.apparent_temperature)),
      min: Math.round(num(daily.temperature_2m_min?.[0])),
      max: Math.round(num(daily.temperature_2m_max?.[0])),
      humidity: Math.round(num(current.relative_humidity_2m)),
      rainChance: Math.round(num(daily.precipitation_probability_max?.[0])),
      uv: Math.round(num(daily.uv_index_max?.[0])),
    }
  } catch {
    return null
  }
}

/** 从天气里压出 1-2 条生活提醒，按轻重排序。 */
export function weatherTips(weather: WeatherBrief): string[] {
  const tips: string[] = []
  if (weather.rainChance >= 50 || /雨|雪|雷/.test(weather.desc)) tips.push('出门记得带伞')
  if (weather.max >= 30) tips.push('天热，水要多喝两口')
  if (weather.min <= 5) tips.push('早晚凉，穿厚一点')
  if (weather.uv >= 6) tips.push('紫外线强，防晒别省')
  if (weather.humidity <= 35) tips.push('空气干，记得补水')
  if (/雾/.test(weather.desc)) tips.push('能见度低，出门慢一点')
  if (!tips.length) tips.push('天气平稳，出门不用多操心')
  return tips
}

/** 按季节和天气给今天的饮水建议。 */
export function drinkSuggestion(date: Date, weather: WeatherBrief | null): string {
  if (weather) {
    if (weather.max >= 30) return '绿豆汤或淡盐水'
    if (weather.min <= 5) return '姜枣茶或温热的普洱'
    if (weather.humidity <= 35) return '雪梨水或蜂蜜水'
    if (weather.rainChance >= 60) return '温热的红茶'
  }
  const month = date.getMonth() + 1
  if (month === 12 || month <= 2) return '陈皮普洱'
  if (month <= 5) return '茉莉花茶'
  if (month <= 8) return '淡竹叶茶'
  return '桂花乌龙'
}
