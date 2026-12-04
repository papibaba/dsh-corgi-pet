import { fileURLToPath } from "node:url";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { createServer } from "node:http";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
// src/bridge.ts
/**
* 本地桥：宿主半边在 127.0.0.1 上开一个小 HTTP 服务，浏览器半边轮询它。
*
* 为什么不用 dsh 的 Remote 通道：Remote 端点要写 Host API controller，
* 属于内部装配，跨版本容易碎；桌宠只需要一个单向状态快照和三个动作，
* 用同机回环 HTTP 把耦合降到最低，插件卸载时一并关闭。
*/
const ASSET_WHITELIST = /* @__PURE__ */ new Set([
	"pet-front.webp",
	"pet-side.webp",
	"pet-back.webp",
	"pet-sit.webp",
	"pet-stand.webp",
	"pet-bow.webp",
	"pet-belly.webp",
	"pet-spin.webp",
	"pet-head.webp",
	"pet-body.webp",
	"pet-ear-l.webp",
	"pet-ear-r.webp"
]);
function cors(origin, res) {
	const allowed = !origin || origin === "null" || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin);
	res.setHeader("Access-Control-Allow-Origin", allowed && origin ? origin : "*");
	res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
	res.setHeader("Access-Control-Allow-Headers", "content-type");
	res.setHeader("Cache-Control", "no-store");
	res.setHeader("Vary", "origin");
}
function json(res, status, value) {
	const body = JSON.stringify(value);
	res.statusCode = status;
	res.setHeader("content-type", "application/json; charset=utf-8");
	res.end(body);
}
function readBody(req) {
	return new Promise((resolve) => {
		let raw = "";
		let done = false;
		req.on("data", (chunk) => {
			if (done) return;
			raw += String(chunk);
			if (raw.length > 65536) {
				done = true;
				resolve({});
			}
		});
		req.on("end", () => {
			if (done) return;
			try {
				resolve(raw ? JSON.parse(raw) : {});
			} catch {
				resolve({});
			}
		});
		req.on("error", () => resolve({}));
	});
}
var Bridge = class {
	engine;
	assetsDir;
	server = null;
	constructor(engine, assetsDir) {
		this.engine = engine;
		this.assetsDir = assetsDir;
	}
	start() {
		if (this.server) return;
		const server = createServer((req, res) => {
			this.handle(req, res);
		});
		this.server = server;
		server.on("error", (error) => {
			console.warn(`[dsh-corgi-pet] bridge unavailable on 127.0.0.1:${this.engine.getPort()}:`, error);
		});
		server.listen(this.engine.getPort(), "127.0.0.1");
	}
	stop() {
		this.server?.close();
		this.server = null;
	}
	async handle(req, res) {
		const origin = req.headers.origin;
		cors(origin, res);
		if (req.method === "OPTIONS") {
			res.statusCode = 204;
			res.end();
			return;
		}
		const path = new URL(req.url || "/", `http://127.0.0.1:${this.engine.getPort()}`).pathname;
		if (req.method === "GET" && path === "/health") {
			json(res, 200, {
				ok: true,
				name: "dsh-corgi-pet",
				ts: Date.now(),
				lastPoll: this.engine.getLastPoll()
			});
			return;
		}
		if (req.method === "GET" && path === "/state") {
			this.engine.notePoll();
			json(res, 200, this.engine.snapshot());
			return;
		}
		if (req.method === "POST" && path === "/reload") {
			this.engine.reload();
			json(res, 200, {
				ok: true,
				version: this.engine.snapshot().version
			});
			return;
		}
		if (req.method === "GET" && path === "/settings") {
			json(res, 200, this.engine.snapshot().settings);
			return;
		}
		if (req.method === "POST" && path === "/settings") {
			const body = await readBody(req);
			this.engine.updateSettings(body);
			json(res, 200, {
				ok: true,
				settings: this.engine.snapshot().settings
			});
			return;
		}
		if (req.method === "POST" && path === "/action") {
			const body = await readBody(req);
			if (typeof body.action === "string") this.engine.act(body.bubbleId, body.action, typeof body.value === "string" ? body.value : void 0);
			json(res, 200, { ok: true });
			return;
		}
		if (req.method === "GET" && path === "/anim/manifest.json") {
			const file = join(this.assetsDir, "anim", "manifest.json");
			res.statusCode = 200;
			res.setHeader("content-type", "application/json; charset=utf-8");
			res.end(existsSync(file) ? readFileSync(file) : "{}");
			return;
		}
		if (req.method === "GET" && path.startsWith("/anim/") && path.endsWith(".webm")) {
			const name = path.slice(6);
			if (!/^[a-z0-9-]+\.webm$/.test(name)) {
				json(res, 404, { ok: false });
				return;
			}
			const file = join(this.assetsDir, "anim", name);
			if (!existsSync(file)) {
				json(res, 404, { ok: false });
				return;
			}
			res.statusCode = 200;
			res.setHeader("content-type", "video/webm");
			res.setHeader("Cache-Control", "public, max-age=3600");
			res.end(readFileSync(file));
			return;
		}
		if (req.method === "GET" && path.startsWith("/assets/")) {
			const name = path.slice(8);
			if (!ASSET_WHITELIST.has(name)) {
				json(res, 404, { ok: false });
				return;
			}
			const file = join(this.assetsDir, name);
			if (!existsSync(file)) {
				json(res, 404, { ok: false });
				return;
			}
			res.statusCode = 200;
			res.setHeader("content-type", "image/webp");
			res.setHeader("Cache-Control", "public, max-age=3600");
			res.end(readFileSync(file));
			return;
		}
		json(res, 404, { ok: false });
	}
};
// src/detector.ts
const VAGUE = /(晚点|晚些|有空|找个时间|找时间|尽快|过几天|改天|回头|以后再说|看情况|到时候)/;
const PERIOD_DEFAULT = {
	早上: [9, 0],
	上午: [9, 30],
	中午: [12, 0],
	下午: [14, 0],
	傍晚: [18, 0],
	晚上: [20, 0],
	夜里: [21, 0]
};
/** 全角数字与常见分隔符归一。 */
function normalize(text) {
	return text.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 65248)).replace(/：/g, ":").replace(/[／]/g, "/");
}
/** 解析一至九十九的中文数字，失败返回 NaN。 */
function cnNumber(value) {
	if (/^\d+$/.test(value)) return Number(value);
	const digits = {
		零: 0,
		一: 1,
		二: 2,
		两: 2,
		三: 3,
		四: 4,
		五: 5,
		六: 6,
		七: 7,
		八: 8,
		九: 9
	};
	if (value === "十") return 10;
	if (value.length === 1) return digits[value] ?? NaN;
	const ten = value.indexOf("十");
	if (ten === 0) return 10 + (digits[value.slice(1)] ?? 0);
	if (ten > 0) {
		const head = digits[value.slice(0, ten)] ?? NaN;
		const tail = value.slice(ten + 1);
		return head * 10 + (tail ? digits[tail] ?? 0 : 0);
	}
	return NaN;
}
function pad(value) {
	return String(value).padStart(2, "0");
}
function labelOf(at, base, precision) {
	const sameDay = at.toDateString() === base.toDateString();
	const tomorrow = new Date(base);
	tomorrow.setDate(base.getDate() + 1);
	return `${sameDay ? "今天" : at.toDateString() === tomorrow.toDateString() ? "明天" : `${at.getMonth() + 1}月${at.getDate()}日`} ${pad(at.getHours())}:${pad(at.getMinutes())}${precision === "assumed" ? "（可改）" : ""}`;
}
/** 只认明确的钟点；返回 null 表示原文没有钟点。 */
function parseClock(text) {
	const colon = text.match(/(\d{1,2}):(\d{2})/);
	if (colon) return {
		hour: Number(colon[1]),
		minute: Number(colon[2])
	};
	const period = text.match(/(凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)/);
	const point = text.match(/(?:凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)?\s*([零一二两三四五六七八九十\d]{1,3})\s*点\s*(半|([零一二两三四五六七八九十\d]{1,3})\s*分?)?/);
	if (point) {
		let hour = cnNumber(point[1]);
		if (Number.isNaN(hour)) return null;
		let minute = 0;
		if (point[2] === "半") minute = 30;
		else if (point[3]) {
			const parsed = cnNumber(point[3]);
			if (!Number.isNaN(parsed)) minute = parsed;
		}
		const tag = period?.[1];
		if (tag && (tag === "下午" || tag === "傍晚" || tag === "晚上" || tag === "夜里") && hour < 12) hour += 12;
		if (tag === "中午" && hour < 12) hour += 12;
		return {
			hour,
			minute,
			period: tag
		};
	}
	return null;
}
/**
* 解析一段文字里的时间表达。
* @param text - 待解析的原文片段。
* @param base - 基准时间（消息时间戳）。
* @returns 解析结果；没有可建提醒的时间时返回 null。
*/
function parseWhen(text, base = /* @__PURE__ */ new Date()) {
	const raw = normalize(text);
	if (VAGUE.test(raw) && !/(\d|今天|明天|后天|周|星期|点|:)/.test(raw)) return null;
	const relative = raw.match(/(半|一|两|二|三|四|五|六|七|八|九|十|\d{1,3})\s*个?\s*(小时|分钟)\s*(后|以后|之后)/);
	if (relative) {
		const amount = relative[1] === "半" ? .5 : cnNumber(relative[1]);
		if (!Number.isNaN(amount)) {
			const ms = relative[2] === "小时" ? amount * 36e5 : amount * 6e4;
			const at = new Date(base.getTime() + ms);
			return {
				at: at.getTime(),
				label: labelOf(at, base, "exact"),
				precision: "exact"
			};
		}
	}
	let year = base.getFullYear();
	let month = base.getMonth() + 1;
	let day = base.getDate();
	let hasDate = false;
	let assumed = false;
	const monthDay = raw.match(/(\d{1,2})\s*[月/]\s*(\d{1,2})\s*[日号]?/);
	if (monthDay) {
		month = Number(monthDay[1]);
		day = Number(monthDay[2]);
		hasDate = true;
		if (month < base.getMonth() + 1 || month === base.getMonth() + 1 && day < base.getDate()) year += 1;
	} else {
		const dayOffset = raw.match(/(今天|明天|后天|大后天)/);
		if (dayOffset) {
			const map = {
				今天: 0,
				明天: 1,
				后天: 2,
				大后天: 3
			};
			const at = new Date(base);
			at.setDate(base.getDate() + map[dayOffset[1]]);
			year = at.getFullYear();
			month = at.getMonth() + 1;
			day = at.getDate();
			hasDate = true;
		} else {
			const week = raw.match(/(下)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天])/);
			const bareWeek = raw.match(/(下)?\s*(?:周|星期|礼拜)(?!\s*[一二三四五六日天])/);
			if (week) {
				const target = {
					一: 1,
					二: 2,
					三: 3,
					四: 4,
					五: 5,
					六: 6,
					日: 0,
					天: 0
				}[week[2]];
				const cursor = new Date(base);
				let delta = (target - base.getDay() + 7) % 7;
				if (delta === 0) delta = 7;
				if (week[1]) delta += 7;
				cursor.setDate(base.getDate() + delta);
				year = cursor.getFullYear();
				month = cursor.getMonth() + 1;
				day = cursor.getDate();
				hasDate = true;
			} else if (bareWeek) {
				const cursor = new Date(base);
				const delta = ((8 - base.getDay()) % 7 || 7) + (bareWeek[1] ? 7 : 0);
				cursor.setDate(base.getDate() + delta);
				year = cursor.getFullYear();
				month = cursor.getMonth() + 1;
				day = cursor.getDate();
				hasDate = true;
				assumed = true;
			} else {
				const dayOnly = raw.match(/(\d{1,2})\s*[日号]/);
				if (dayOnly) {
					day = Number(dayOnly[1]);
					hasDate = true;
					if (day < base.getDate()) {
						month += 1;
						if (month > 12) {
							month = 1;
							year += 1;
						}
					}
				} else if (/月底|月末/.test(raw)) {
					const cursor = new Date(base.getFullYear(), base.getMonth() + 1, 0);
					year = cursor.getFullYear();
					month = cursor.getMonth() + 1;
					day = cursor.getDate();
					hasDate = true;
					assumed = true;
				}
			}
		}
	}
	const clock = parseClock(raw);
	if (!clock && !hasDate) return null;
	let hour;
	let minute;
	if (clock) {
		hour = clock.hour;
		minute = clock.minute;
	} else {
		const period = raw.match(/(早上|上午|中午|下午|傍晚|晚上|夜里)/);
		const fallback = period ? PERIOD_DEFAULT[period[1]] : [9, 30];
		hour = fallback[0];
		minute = fallback[1];
		assumed = true;
	}
	if (hour > 23 || minute > 59) return null;
	const at = new Date(year, month - 1, day, hour, minute, 0, 0);
	if (at.getTime() <= base.getTime()) return null;
	if (!hasDate) {
		const today = new Date(base);
		today.setHours(hour, minute, 0, 0);
		if (today.getTime() <= base.getTime()) {
			today.setDate(today.getDate() + 1);
			at.setTime(today.getTime());
		} else at.setTime(today.getTime());
	}
	return {
		at: at.getTime(),
		label: labelOf(at, base, assumed ? "assumed" : "exact"),
		precision: assumed ? "assumed" : "exact"
	};
}
// src/weather.ts
let cachedGeo = null;
/** WMO 天气码 → 中文短描述。 */
function describeWeather(code) {
	if (code === 0) return "晴";
	if (code === 1) return "大致晴朗";
	if (code === 2) return "多云";
	if (code === 3) return "阴天";
	if (code === 45 || code === 48) return "有雾";
	if (code >= 51 && code <= 57) return "毛毛雨";
	if (code >= 61 && code <= 67) return "下雨";
	if (code >= 71 && code <= 77) return "下雪";
	if (code >= 80 && code <= 82) return "阵雨";
	if (code >= 85 && code <= 86) return "阵雪";
	if (code >= 95) return "雷雨";
	return "天气一般";
}
/** vore 直接给中文城市名和经纬度，国内 IP 比通用库准。 */
async function locateVore() {
	try {
		const data = await (await fetch("https://api.vore.top/api/IPdata", { signal: AbortSignal.timeout(5e3) })).json();
		const lat = Number(data.detail?.latitude);
		const lon = Number(data.detail?.longitude);
		const city = data.ipdata?.info2 || data.detail?.city;
		if (data.code === 200 && city && Number.isFinite(lat) && Number.isFinite(lon)) return {
			city,
			lat,
			lon
		};
	} catch {}
	return null;
}
/** pconline 给城市但没有坐标，用 open-meteo 的地理编码补上。 */
async function geocodeCity(name) {
	const query = /[市区县]$/.test(name) ? name : `${name}市`;
	try {
		const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
		url.searchParams.set("name", query);
		url.searchParams.set("count", "1");
		url.searchParams.set("language", "zh");
		url.searchParams.set("format", "json");
		const hit = (await (await fetch(url, { signal: AbortSignal.timeout(5e3) })).json()).results?.[0];
		if (typeof hit?.latitude === "number" && typeof hit?.longitude === "number") return {
			lat: hit.latitude,
			lon: hit.longitude
		};
	} catch {}
	return null;
}
async function locatePconline() {
	try {
		const res = await fetch("https://whois.pconline.com.cn/ipJson.jsp?json=true", { signal: AbortSignal.timeout(5e3) });
		const text = new TextDecoder("gbk").decode(await res.arrayBuffer());
		const data = JSON.parse(text);
		if (!data.city) return null;
		const point = await geocodeCity(data.city);
		if (!point) return null;
		return {
			city: data.city,
			...point
		};
	} catch {
		return null;
	}
}
async function locateIpapi() {
	try {
		const data = await (await fetch("http://ip-api.com/json/?lang=zh-CN&fields=status,city,regionName,lat,lon", { signal: AbortSignal.timeout(5e3) })).json();
		if (data.status === "success" && typeof data.lat === "number" && typeof data.lon === "number") return {
			city: data.city || data.regionName || "",
			lat: data.lat,
			lon: data.lon
		};
	} catch {}
	return null;
}
async function locate() {
	if (cachedGeo) return cachedGeo;
	cachedGeo = await locateVore() || await locatePconline() || await locateIpapi();
	return cachedGeo;
}
async function fetchWeather() {
	const geo = await locate();
	if (!geo) return null;
	const url = new URL("https://api.open-meteo.com/v1/forecast");
	url.searchParams.set("latitude", String(geo.lat));
	url.searchParams.set("longitude", String(geo.lon));
	url.searchParams.set("current", "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code");
	url.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max");
	url.searchParams.set("timezone", "auto");
	url.searchParams.set("forecast_days", "1");
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(6e3) });
		if (!res.ok) return null;
		const data = await res.json();
		const current = data.current;
		const daily = data.daily;
		if (!current || !daily) return null;
		const num = (value, fallback = 0) => {
			const n = Number(value);
			return Number.isFinite(n) ? n : fallback;
		};
		return {
			city: geo.city,
			desc: describeWeather(num(current.weather_code)),
			temp: Math.round(num(current.temperature_2m)),
			feels: Math.round(num(current.apparent_temperature)),
			min: Math.round(num(daily.temperature_2m_min?.[0])),
			max: Math.round(num(daily.temperature_2m_max?.[0])),
			humidity: Math.round(num(current.relative_humidity_2m)),
			rainChance: Math.round(num(daily.precipitation_probability_max?.[0])),
			uv: Math.round(num(daily.uv_index_max?.[0]))
		};
	} catch {
		return null;
	}
}
/** 从天气里压出 1-2 条生活提醒，按轻重排序。 */
function weatherTips(weather) {
	const tips = [];
	if (weather.rainChance >= 50 || /雨|雪|雷/.test(weather.desc)) tips.push("出门记得带伞");
	if (weather.max >= 30) tips.push("天热，水要多喝两口");
	if (weather.min <= 5) tips.push("早晚凉，穿厚一点");
	if (weather.uv >= 6) tips.push("紫外线强，防晒别省");
	if (weather.humidity <= 35) tips.push("空气干，记得补水");
	if (/雾/.test(weather.desc)) tips.push("能见度低，出门慢一点");
	if (!tips.length) tips.push("天气平稳，出门不用多操心");
	return tips;
}
/** 按季节和天气给今天的饮水建议。 */
function drinkSuggestion(date, weather) {
	if (weather) {
		if (weather.max >= 30) return "绿豆汤或淡盐水";
		if (weather.min <= 5) return "姜枣茶或温热的普洱";
		if (weather.humidity <= 35) return "雪梨水或蜂蜜水";
		if (weather.rainChance >= 60) return "温热的红茶";
	}
	const month = date.getMonth() + 1;
	if (month === 12 || month <= 2) return "陈皮普洱";
	if (month <= 5) return "茉莉花茶";
	if (month <= 8) return "淡竹叶茶";
	return "桂花乌龙";
}
// src/engine.ts
/**
* 桌宠状态引擎：把 agent 事件、提醒调度、对话识别收在一处。
*
* 只做三件事：
* 1. 听 session/event，映射成狗的状态；
* 2. 本地调度喝水 / 久坐 / 用户设的提醒；
* 3. 在开关打开时，扫最近几轮对话里的中文时间表达，先问再建。
*/
const DEFAULT_PORT = Number(process.env.DSH_CORGI_PET_PORT || 43110);
const DEFAULT_SETTINGS = {
	detection: false,
	water: true,
	sit: true,
	workStart: "09:00",
	workEnd: "17:00",
	waterIntervalMinutes: 60,
	sitIntervalMinutes: 60,
	actionIntervalMinutes: 5,
	quietUntil: 0,
	port: Number.isFinite(DEFAULT_PORT) && DEFAULT_PORT > 0 ? DEFAULT_PORT : 43110
};
const STATE_LABEL = {
	idle: "待机注视",
	thinking: "生成中",
	tool: "调工具",
	waiting: "等你确认",
	done: "完成",
	error: "出错"
};
const ACTION_WORDS = /(交|提交|发|发布|开|开会|见|见面|对|对接|聊|打|电话|回|回复|买|取|送|写|改|检查|复核|确认|参加|面试|会议|约|还|付|缴|药|预约|报名|签|出发|上线|评审|汇报|排期)/;
const SEEN_LIMIT = 60;
function stamp(date) {
	return `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
function hash(text) {
	let h = 5381;
	for (let i = 0; i < text.length; i += 1) h = h * 33 ^ text.charCodeAt(i);
	return (h >>> 0).toString(36);
}
function minutesOfDay(value) {
	const match = /^(\d{1,2}):(\d{2})$/.exec(value);
	if (!match) return 540;
	return Number(match[1]) * 60 + Number(match[2]);
}
function dayKey(date) {
	return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}
const GREETINGS = [
	"今天也慢慢来，我在。",
	"嗨皮陪着你。",
	"别太赶，慢慢来。"
];
function greetingByHour(hour) {
	if (hour < 5) return "夜深了";
	if (hour < 9) return "早上好";
	if (hour < 12) return "上午好";
	if (hour < 14) return "中午好";
	if (hour < 18) return "下午好";
	return "晚上好";
}
function pick(lines) {
	return lines[Math.floor(Math.random() * lines.length)];
}
/** 拆句：中文标点与换行都切开，太长的句子再按逗号切一次。 */
function sentences(text) {
	return text.split(/[。！？!?\n]/).flatMap((part) => part.length > 48 ? part.split(/[，,；;]/) : [part]).map((part) => part.trim()).filter((part) => part.length >= 4);
}
/** 从命中的句子里压出一句可读的动作短句。 */
function shortAction(sentence) {
	const clean = sentence.replace(/^(好的|好|行|可以|另外|顺便|记得|别忘了|提醒你|建议你?|那么|所以)[，,]?\s*/g, "").replace(/^(我|我们)(会|要|来|再)?\s*/, "").replace(/[，,。；;]+$/, "");
	return clean.length > 26 ? `${clean.slice(0, 26)}…` : clean;
}
var PetEngine = class {
	file;
	settings;
	reminders = [];
	reading = [];
	seen = /* @__PURE__ */ new Set();
	queue = [];
	active = null;
	agent = "idle";
	toolName;
	version = 0;
	seq = 0;
	lastActivity = Date.now();
	sitNextAt = Date.now() + DEFAULT_SETTINGS.sitIntervalMinutes * 6e4;
	doneTimer = null;
	tickTimer = null;
	firedWater = /* @__PURE__ */ new Set();
	rejects = 0;
	lastPoll = 0;
	sessionOff = null;
	weather = null;
	weatherState = "idle";
	weatherTimer = null;
	briefPending = false;
	/** 单实例锁：网页版和桌面端同时开着时，只有抢到锁的实例能写状态、发提醒。 */
	lockFile;
	holdsLock = false;
	passive = false;
	constructor() {
		const home = process.env.DSH_HOME || join(homedir(), ".dsh");
		this.file = join(home, "corgi-pet", "state.json");
		this.lockFile = join(home, "corgi-pet", "instance.lock");
		const loaded = this.load();
		this.settings = loaded.settings;
		this.reminders = loaded.reminders;
		this.seen = new Set(loaded.seen || []);
	}
	load() {
		try {
			if (!existsSync(this.file)) return {
				settings: { ...DEFAULT_SETTINGS },
				reminders: []
			};
			const parsed = JSON.parse(readFileSync(this.file, "utf8"));
			return {
				settings: {
					...DEFAULT_SETTINGS,
					...parsed.settings || {}
				},
				reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
				seen: Array.isArray(parsed.seen) ? parsed.seen.filter((item) => typeof item === "string") : []
			};
		} catch {
			return {
				settings: { ...DEFAULT_SETTINGS },
				reminders: []
			};
		}
	}
	save() {
		if (this.passive) return;
		try {
			mkdirSync(dirname(this.file), { recursive: true });
			const data = {
				settings: this.settings,
				reminders: this.reminders,
				seen: [...this.seen].slice(-60)
			};
			writeFileSync(this.file, JSON.stringify(data, null, 2), "utf8");
		} catch {}
	}
	touch() {
		this.version += 1;
	}
	/**
	* 从磁盘重新载入状态。
	* 外部改过 state.json 后（例如手工清理提醒），进程内存里仍是旧副本，
	* 下一次 save() 会把旧副本写回去；调用 reload() 不用重启桌宠即可对齐。
	*/
	reload() {
		const loaded = this.load();
		this.settings = loaded.settings;
		this.reminders = loaded.reminders;
		this.seen = new Set(loaded.seen || []);
		this.active = null;
		this.touch();
	}
	nextId(prefix) {
		this.seq += 1;
		return `${prefix}_${Date.now().toString(36)}_${this.seq}`;
	}
	quiet() {
		return this.settings.quietUntil > Date.now();
	}
	/** 订阅宿主会话事件。 */
	attach(ctx) {
		const anyCtx = ctx;
		if (!anyCtx.on) return;
		this.passive = !this.acquireLock();
		if (this.passive) console.info("[dsh-corgi-pet] another instance is running; reminders stay read-only here");
		const off = anyCtx.on("session/event", (session, event) => {
			this.onSessionEvent(session, event);
		});
		if (typeof off === "function") this.sessionOff = off;
		this.tickTimer = setInterval(() => this.tick(), 1e4);
		this.refreshWeather();
		this.weatherTimer = setInterval(() => void this.refreshWeather(), 18e5);
		this.tick();
	}
	dispose() {
		if (this.doneTimer) clearTimeout(this.doneTimer);
		if (this.tickTimer) clearInterval(this.tickTimer);
		if (this.weatherTimer) clearInterval(this.weatherTimer);
		this.doneTimer = null;
		this.tickTimer = null;
		this.weatherTimer = null;
		this.sessionOff?.();
		this.sessionOff = null;
		this.releaseLock();
	}
	/**
	* 抢本机实例锁。已有存活实例时返回 false，当前实例降级为只读：
	* 不扫描对话、不发提醒、不写 state.json，但界面仍能通过 43110 读到主实例。
	*/
	acquireLock() {
		try {
			mkdirSync(dirname(this.lockFile), { recursive: true });
		} catch {
			this.holdsLock = true;
			return true;
		}
		for (let attempt = 0; attempt < 2; attempt++) try {
			const fd = openSync(this.lockFile, "wx");
			try {
				writeFileSync(fd, JSON.stringify({
					pid: process.pid,
					at: Date.now()
				}));
			} finally {
				closeSync(fd);
			}
			this.holdsLock = true;
			return true;
		} catch (error) {
			if (error.code !== "EEXIST") {
				this.holdsLock = true;
				return true;
			}
			try {
				const raw = JSON.parse(readFileSync(this.lockFile, "utf8"));
				const pid = typeof raw.pid === "number" ? raw.pid : NaN;
				if (!Number.isFinite(pid)) throw new Error("bad lock");
				process.kill(pid, 0);
				if (pid !== process.pid) return false;
			} catch (probe) {
				if (probe.code === "EPERM") return false;
			}
			try {
				unlinkSync(this.lockFile);
			} catch {
				return false;
			}
		}
		return false;
	}
	releaseLock() {
		if (!this.holdsLock) return;
		try {
			if (JSON.parse(readFileSync(this.lockFile, "utf8")).pid === process.pid) unlinkSync(this.lockFile);
		} catch {}
		this.holdsLock = false;
	}
	/** 取当天天气；失败就把状态标成 failed，让简报退回无天气版本。 */
	async refreshWeather() {
		if (this.weatherState === "loading") return;
		this.weatherState = "loading";
		const weather = await fetchWeather();
		if (weather) {
			this.weather = weather;
			this.weatherState = "ready";
		} else this.weatherState = "failed";
		this.flushBrief();
	}
	onSessionEvent(session, event) {
		if (!event || !event.type) return;
		const now = Date.now();
		switch (event.type) {
			case "turn/start":
				this.setAgent("thinking");
				break;
			case "tool/call":
				this.toolName = typeof event.data?.name === "string" ? event.data.name : void 0;
				this.setAgent("tool");
				break;
			case "tool/result":
				this.setAgent("thinking");
				break;
			case "user/message":
				this.lastActivity = now;
				this.sitNextAt = now + this.settings.sitIntervalMinutes * 6e4;
				break;
			case "turn/end": {
				const kind = event.data?.reason?.kind;
				if (this.doneTimer) clearTimeout(this.doneTimer);
				if (kind === "completed") {
					this.setAgent("done");
					this.scan(session, event);
					this.doneTimer = setTimeout(() => {
						if (this.agent === "done") this.setAgent("idle");
					}, 8e3);
				} else if (kind === "error") {
					this.setAgent("error");
					this.pushBubble("error", "这一下卡住了。要不要换个法子再来一次？", [{
						id: "retry",
						label: "重试",
						primary: true
					}, {
						id: "later",
						label: "先放放"
					}]);
				} else if (kind === "blocked") this.setAgent("waiting");
				else this.setAgent("idle");
				break;
			}
		}
	}
	setAgent(state) {
		if (this.agent === state) return;
		this.agent = state;
		this.touch();
	}
	/** 扫最近几轮里的候选提醒。只在开关打开时执行。 */
	scan(session, endEvent) {
		if (this.passive || !this.settings.detection) return;
		let events = [];
		try {
			events = typeof session?.snapshotEvents === "function" ? session.snapshotEvents() : [];
		} catch {
			events = [];
		}
		if (!events.length) return;
		const messages = events.filter((item) => item.type === "user/message" || item.type === "assistant/message").filter((item) => {
			if (item.type === "user/message") return item.data?.source?.kind === "user";
			return true;
		}).slice(-10);
		const found = [];
		for (const item of messages) {
			const message = item.type === "user/message" ? item.data : item.data?.message;
			const text = (Array.isArray(message?.content) ? message.content : []).filter((block) => block?.type === "text" && typeof block.text === "string").map((block) => block.text).join("\n");
			if (!text) continue;
			const base = new Date(Number(item.time) || Number(endEvent?.time) || Date.now());
			for (const sentence of sentences(text)) {
				if (!ACTION_WORDS.test(sentence) && !/(提醒|记得|别忘了)/.test(sentence)) continue;
				const when = parseWhen(sentence, base);
				if (!when) continue;
				const evidence = sentence.slice(0, 90);
				const fingerprint = hash(`${shortAction(sentence)}|${when.label}`);
				if (this.seen.has(fingerprint)) continue;
				if (this.reading.some((item) => item.evidence === evidence && item.when === when.label)) continue;
				if (this.queue.some((item) => item.fingerprint === fingerprint)) continue;
				if (this.reminders.some((item) => item.status === "pending" && item.fingerprint === fingerprint)) continue;
				this.seen.add(fingerprint);
				if (this.seen.size > SEEN_LIMIT) {
					const first = this.seen.values().next().value;
					if (first) this.seen.delete(first);
				}
				const entry = {
					id: this.nextId("r"),
					at: base.getTime(),
					evidence,
					text: shortAction(sentence),
					when: when.label,
					applied: false
				};
				this.reading.unshift(entry);
				if (this.reading.length > 20) this.reading.length = 20;
				found.push({
					id: entry.id,
					text: entry.text,
					at: when.at,
					atLabel: when.label,
					precision: when.precision,
					evidence,
					confidence: when.precision === "exact" ? .9 : .65,
					fingerprint,
					createdAt: Date.now()
				});
			}
		}
		if (!found.length) return;
		this.save();
		found.sort((a, b) => b.confidence - a.confidence);
		this.queue.push(...found);
		this.askNext();
	}
	askNext() {
		if (this.quiet()) return;
		if (this.active && this.active.kind === "detected") return;
		const candidate = this.queue.shift();
		if (!candidate) return;
		const more = this.queue.length;
		const suffix = more > 0 ? `（还有 ${more} 条候选）` : "";
		this.pushBubble("detected", `刚才那段里有个「${candidate.text}」，时间在${candidate.atLabel}，要记成提醒吗？${suffix}`, [
			{
				id: "save-detected",
				label: "记下来",
				primary: true
			},
			{
				id: "edit-detected",
				label: "改时间"
			},
			{
				id: "discard-detected",
				label: "不用了"
			}
		], { candidate });
	}
	pushBubble(kind, text, actions, extra) {
		if (this.active && this.active.kind === kind && this.active.text === text) {
			this.active.createdAt = Date.now();
			this.touch();
			return;
		}
		this.active = {
			id: this.nextId("b"),
			kind,
			who: "嗨皮",
			text,
			actions,
			createdAt: Date.now(),
			...extra
		};
		this.touch();
	}
	waterText(date = /* @__PURE__ */ new Date()) {
		const drink = drinkSuggestion(date, this.weather);
		return `主人，该喝水啦～${this.weather ? this.weather.max >= 28 ? "天有点热，" : this.weather.min <= 5 ? "天冷，" : this.weather.humidity <= 35 ? "空气干，" : "" : ""}今天建议来点${drink}，${pick([
			"小口慢慢喝，别等口渴才想起。",
			"一口一口来，嗨皮陪你喝。",
			"喝完动一动，别一直坐着。"
		])}`;
	}
	sitText(minutes) {
		return `主人，已经坐了 ${minutes} 分钟啦～${pick([
			"起来走两圈，转转肩颈、伸个懒腰，别让腰先抗议。",
			"站起来活动活动筋骨：扩扩胸、踮踮脚，走几步再回来。",
			"去接杯水，顺便走几圈，把肩背拉开，回来更清醒。"
		])}`;
	}
	/** 简报：问候 + 天气 + 生活提醒。 */
	dailyText(now = /* @__PURE__ */ new Date()) {
		const greet = greetingByHour(now.getHours());
		const weather = this.weather;
		if (!weather) return `主人，${greet}呀～新的一天开始啦。记得喝水、起来活动活动，嗨皮会一直陪着你。`;
		const tips = weatherTips(weather).slice(0, 2).join("，");
		return `主人，${greet}呀～今天${weather.city}${weather.desc}，${weather.min}~${weather.max}℃，${tips}。${pick(GREETINGS)}`;
	}
	briefBubble() {
		this.briefPending = false;
		this.pushBubble("reminder", this.dailyText(), [{
			id: "later",
			label: "知道啦",
			primary: true
		}]);
	}
	/**
	* 简报播报。force 是用户点「简报」的主动触发，立即播；
	* 非 force 是重新进入界面时的自动播报，遇到安静模式或现有气泡就先排队。
	*/
	requestBrief(force) {
		if (force) {
			this.briefBubble();
			return;
		}
		if (this.quiet()) return;
		if (this.active || this.weatherState === "idle" || this.weatherState === "loading") {
			this.briefPending = true;
			return;
		}
		this.briefBubble();
	}
	/** 排队中的简报：等气泡清掉、天气就绪后再播。 */
	flushBrief() {
		if (!this.briefPending) return false;
		if (this.quiet() || this.active) return false;
		if (this.weatherState === "idle" || this.weatherState === "loading") return false;
		this.briefBubble();
		return true;
	}
	createReminder(input) {
		const reminder = {
			id: this.nextId("m"),
			text: input.text,
			at: input.at,
			source: input.source,
			status: "pending",
			evidence: input.evidence,
			fingerprint: input.fingerprint,
			createdAt: Date.now()
		};
		this.reminders.push(reminder);
		if (this.reading.length && input.evidence) {
			const entry = this.reading.find((item) => item.evidence === input.evidence);
			if (entry) entry.applied = true;
		}
		this.save();
		this.touch();
		return reminder;
	}
	/** 外部工具 / 客户端动作的统一入口。 */
	act(bubbleId, action, value) {
		if (action === "clear-reading") {
			this.reading = [];
			this.touch();
			return;
		}
		if (action === "reset-today") {
			this.firedWater.clear();
			this.touch();
			return;
		}
		if (action === "brief") {
			this.requestBrief(value !== "auto");
			return;
		}
		if (action === "quick-water") {
			this.pushBubble("reminder", this.waterText(), [{
				id: "done",
				label: "喝了",
				primary: true
			}, {
				id: "snooze",
				label: "过会儿"
			}]);
			return;
		}
		if (action === "quick-sit") {
			const minutes = Math.max(1, Math.round((Date.now() - this.lastActivity) / 6e4));
			this.pushBubble("reminder", this.sitText(minutes), [{
				id: "done",
				label: "起来了",
				primary: true
			}, {
				id: "snooze",
				label: "再坐会儿"
			}]);
			return;
		}
		if (action === "quick-quiet") {
			this.settings.quietUntil = Date.now() + 36e5;
			this.save();
			this.pushBubble("info", "好，安静一小时。想提前结束就在设置里点一下。", []);
			return;
		}
		const bubble = this.active;
		if (!bubble || bubbleId && bubble.id !== bubbleId) return;
		this.active = null;
		this.touch();
		switch (action) {
			case "save-detected": {
				if (!bubble.candidate) break;
				const candidate = bubble.candidate;
				this.createReminder({
					text: candidate.text,
					at: candidate.at,
					source: "detected",
					evidence: candidate.evidence,
					fingerprint: candidate.fingerprint
				});
				this.rejects = 0;
				this.pushBubble("info", `记下了：${candidate.text}（${candidate.atLabel}）`, []);
				setTimeout(() => this.askNext(), 1200);
				break;
			}
			case "edit-detected":
				if (!bubble.candidate) break;
				this.pushBubble("edit", "想改到什么时候？", [{
					id: "confirm-edit",
					label: "就这个时间",
					primary: true
				}, {
					id: "discard-detected",
					label: "算了"
				}], { candidate: bubble.candidate });
				break;
			case "confirm-edit": {
				if (!bubble.candidate) break;
				const at = value ? Date.parse(value) : bubble.candidate.at;
				const candidate = bubble.candidate;
				this.createReminder({
					text: candidate.text,
					at: Number.isFinite(at) ? at : candidate.at,
					source: "detected",
					evidence: candidate.evidence,
					fingerprint: candidate.fingerprint
				});
				this.pushBubble("info", `记下了：${candidate.text}（${stamp(new Date(Number.isFinite(at) ? at : candidate.at))}）`, []);
				setTimeout(() => this.askNext(), 1200);
				break;
			}
			case "discard-detected":
				this.rejects += 1;
				if (this.rejects >= 3) {
					const tomorrow = /* @__PURE__ */ new Date();
					tomorrow.setHours(24, 0, 0, 0);
					this.settings.quietUntil = tomorrow.getTime();
					this.save();
					this.pushBubble("info", "好，今天不问了。想开的时候在设置里叫我。", []);
				} else setTimeout(() => this.askNext(), 600);
				break;
			case "done": {
				const reminder = this.reminders.find((item) => item.id === bubble.reminderId);
				if (reminder) reminder.status = "done";
				this.save();
				this.pushBubble("info", "好，这条划掉了。", []);
				break;
			}
			case "snooze": {
				const reminder = this.reminders.find((item) => item.id === bubble.reminderId);
				if (reminder) {
					reminder.at = Date.now() + 3e5;
					reminder.firedAt = void 0;
					reminder.status = "pending";
				}
				this.save();
				break;
			}
			case "dismiss": {
				const reminder = this.reminders.find((item) => item.id === bubble.reminderId);
				if (reminder) reminder.status = "dismissed";
				this.save();
				break;
			}
		}
	}
	/** 定时器：到点提醒 + 喝水 / 久坐节律。 */
	tick() {
		if (this.passive) {
			if (!this.acquireLock()) return;
			this.passive = false;
		}
		if (this.quiet()) return;
		const now = Date.now();
		if (this.active && (this.active.kind === "info" || this.active.kind === "done") && now - this.active.createdAt > 5e3) {
			this.active = null;
			this.touch();
		}
		for (const reminder of this.reminders) {
			if (reminder.status !== "pending" || reminder.firedAt) continue;
			if (reminder.at > now) continue;
			if (now - reminder.at > 9e5) {
				reminder.at = now + 3e5;
				this.save();
				continue;
			}
			reminder.firedAt = now;
			this.save();
			this.pushBubble("reminder", `主人，提醒你一下～${reminder.text}`, [
				{
					id: "done",
					label: "做完了",
					primary: true
				},
				{
					id: "snooze",
					label: "5 分钟后再提"
				},
				{
					id: "dismiss",
					label: "今天不再提"
				}
			], { reminderId: reminder.id });
			return;
		}
		if (this.flushBrief()) return;
		if (this.settings.water) {
			const start = minutesOfDay(this.settings.workStart);
			const end = minutesOfDay(this.settings.workEnd);
			const interval = Math.max(15, this.settings.waterIntervalMinutes);
			const date = new Date(now);
			const current = date.getHours() * 60 + date.getMinutes();
			for (let slot = start; slot <= end; slot += interval) {
				if (current < slot || current - slot > 5) continue;
				const key = `${dayKey(date)}-${slot}`;
				if (this.firedWater.has(key)) continue;
				this.firedWater.add(key);
				this.pushBubble("reminder", this.waterText(date), [{
					id: "done",
					label: "喝了",
					primary: true
				}, {
					id: "snooze",
					label: "过会儿"
				}]);
				return;
			}
		}
		if (this.settings.sit && now >= this.sitNextAt) {
			this.sitNextAt = now + this.settings.sitIntervalMinutes * 6e4;
			const minutes = Math.max(1, Math.round((now - this.lastActivity) / 6e4));
			this.pushBubble("reminder", this.sitText(minutes), [{
				id: "done",
				label: "起来了",
				primary: true
			}, {
				id: "snooze",
				label: "再坐会儿"
			}]);
		}
	}
	/** 给 MCP / 工具通道用：宿主要求宠物进入某个状态。 */
	setStateFromTool(state, note) {
		this.setAgent(state);
		if (state === "waiting") this.pushBubble("confirm", note || "哎，这里要你看一眼。", [{
			id: "look",
			label: "去看看",
			primary: true
		}, {
			id: "later",
			label: "等一下"
		}]);
		else if (state === "error") this.pushBubble("error", note || "这一下卡住了。", [{
			id: "retry",
			label: "重试",
			primary: true
		}, {
			id: "later",
			label: "先放放"
		}]);
		else if (state === "done") {
			if (this.doneTimer) clearTimeout(this.doneTimer);
			this.doneTimer = setTimeout(() => {
				if (this.agent === "done") this.setAgent("idle");
			}, 8e3);
		}
	}
	/** 工具通道：按一句中文时间表达建提醒。解析不了就按一小时后处理。 */
	addReminderFromTool(when, text) {
		const at = parseWhen(when, /* @__PURE__ */ new Date())?.at ?? Date.now() + 36e5;
		this.createReminder({
			text: text.slice(0, 60),
			at,
			source: "manual"
		});
	}
	updateSettings(patch) {
		const next = { ...this.settings };
		if (typeof patch.detection === "boolean") next.detection = patch.detection;
		if (typeof patch.water === "boolean") next.water = patch.water;
		if (typeof patch.sit === "boolean") next.sit = patch.sit;
		if (typeof patch.quietUntil === "number") next.quietUntil = patch.quietUntil;
		if (typeof patch.workStart === "string" && /^\d{1,2}:\d{2}$/.test(patch.workStart)) next.workStart = patch.workStart;
		if (typeof patch.workEnd === "string" && /^\d{1,2}:\d{2}$/.test(patch.workEnd)) next.workEnd = patch.workEnd;
		if (typeof patch.waterIntervalMinutes === "number") next.waterIntervalMinutes = Math.min(240, Math.max(15, Math.round(patch.waterIntervalMinutes)));
		if (typeof patch.sitIntervalMinutes === "number") next.sitIntervalMinutes = Math.min(240, Math.max(15, Math.round(patch.sitIntervalMinutes)));
		if (typeof patch.actionIntervalMinutes === "number") next.actionIntervalMinutes = Math.min(120, Math.max(1, Math.round(patch.actionIntervalMinutes)));
		this.settings = next;
		this.save();
		this.touch();
	}
	getPort() {
		return this.settings.port;
	}
	/** 浏览器半边每轮询一次就记一笔，/health 用它判断界面是否真的连上了。 */
	notePoll() {
		this.lastPoll = Date.now();
	}
	getLastPoll() {
		return this.lastPoll;
	}
	snapshot() {
		this.version += 1;
		const upcoming = this.reminders.filter((item) => item.status === "pending").sort((a, b) => a.at - b.at);
		const recent = this.reminders.filter((item) => item.status !== "pending").sort((a, b) => b.at - a.at).slice(0, 5);
		return {
			ok: true,
			version: this.version,
			ts: Date.now(),
			agent: {
				state: this.agent,
				label: STATE_LABEL[this.agent],
				tool: this.toolName
			},
			bubble: this.active,
			reminders: [...upcoming.slice(0, 20), ...recent],
			counts: {
				pending: upcoming.length,
				detected: this.reading.filter((item) => !item.applied).length
			},
			settings: this.settings,
			reading: this.reading.slice(0, 20),
			tea: drinkSuggestion(/* @__PURE__ */ new Date(), this.weather),
			storage: {
				local: true,
				detectionDefaultOff: true
			}
		};
	}
};
// src/index.ts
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
const name = "dsh-corgi-pet";
const inject = ["tools"];
const assetsDir = fileURLToPath(new URL("../assets/", import.meta.url));
function apply(ctx) {
	const engine = new PetEngine();
	const bridge = new Bridge(engine, assetsDir);
	ctx.effect(() => {
		engine.attach(ctx);
		bridge.start();
		return () => {
			bridge.stop();
			engine.dispose();
		};
	});
	const okOutput = {
		schema: {
			type: "object",
			properties: { ok: { type: "boolean" } },
			additionalProperties: false
		},
		render: () => [{
			type: "text",
			text: "ok"
		}]
	};
	ctx.tools.register(defineTool({
		name: "pet_event",
		description: "Tell the desktop corgi what the agent is doing right now. Call it only at meaningful transitions: start thinking, start a tool, need the user, finished, or failed. The pet only listens; it never writes back to the conversation.",
		parameters: {
			state: {
				type: "string",
				required: true,
				enum: [
					"idle",
					"thinking",
					"tool",
					"waiting",
					"done",
					"error"
				],
				description: "Current agent state the pet should show."
			},
			note: {
				type: "string",
				description: "Optional short note for the pet bubble (max 40 chars). Ignored for idle/thinking/tool."
			}
		},
		output: okOutput,
		async execute(args) {
			engine.setStateFromTool(args.state, args.note);
			return { ok: true };
		}
	}));
	ctx.tools.register(defineTool({
		name: "pet_remind",
		description: "Ask the desktop corgi to remember one thing for the user. Pass a Chinese time expression such as 明天下午三点, 下周三, or 半小时后. The pet stores it locally and fires a bubble; it does not create host reminders.",
		parameters: {
			when: {
				type: "string",
				required: true,
				description: "Chinese time expression, e.g. 明天下午三点 / 下周三 / 半小时后 / 3月5日."
			},
			text: {
				type: "string",
				required: true,
				description: "What to remind the user about, one short sentence (max 60 chars)."
			}
		},
		output: okOutput,
		async execute(args) {
			engine.addReminderFromTool(args.when, args.text);
			return { ok: true };
		}
	}));
}
export { apply, inject, name };
