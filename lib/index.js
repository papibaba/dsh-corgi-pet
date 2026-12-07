import { fileURLToPath } from "node:url";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { createServer } from "node:http";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { zstdDecompressSync } from "node:zlib";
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
	"pet-stand.webp",
	"pet-belly.webp",
	"pet-head.webp",
	"pet-body.webp",
	"pet-ear-l.webp",
	"pet-ear-r.webp"
]);
/** 首选端口被占时依次尝试的备用端口，和浏览器半边的探测范围保持一致。 */
const FALLBACK_PORTS = Array.from({ length: 10 }, (_, index) => 43110 + index);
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
	port = 0;
	constructor(engine, assetsDir) {
		this.engine = engine;
		this.assetsDir = assetsDir;
	}
	start() {
		if (this.server) return;
		const preferred = this.engine.getPort();
		const candidates = [preferred, ...FALLBACK_PORTS.filter((port) => port !== preferred)];
		this.tryListen(candidates, 0);
	}
	stop() {
		this.server?.close();
		this.server = null;
	}
	/** 依次尝试候选端口；只有端口占用才换下一个，其它错误直接报出来。 */
	tryListen(candidates, index) {
		if (this.server) return;
		if (index >= candidates.length) {
			console.warn(`[dsh-corgi-pet] no free bridge port in ${candidates.join(", ")}`);
			return;
		}
		const port = candidates[index];
		const server = createServer((req, res) => {
			this.handle(req, res);
		});
		const onError = (error) => {
			server.removeListener("listening", onListening);
			if (error.code === "EADDRINUSE" || error.code === "EACCES") {
				this.tryListen(candidates, index + 1);
				return;
			}
			console.warn(`[dsh-corgi-pet] bridge unavailable on 127.0.0.1:${port}:`, error);
		};
		const onListening = () => {
			server.removeListener("error", onError);
			server.on("error", (error) => {
				console.warn(`[dsh-corgi-pet] bridge error on 127.0.0.1:${port}:`, error);
			});
			this.server = server;
			this.port = port;
			this.engine.setPort(port);
		};
		server.once("error", onError);
		server.once("listening", onListening);
		server.listen(port, "127.0.0.1");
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
		if (req.method === "POST" && path === "/billing/refresh") {
			this.engine.refreshBillingNow();
			json(res, 200, { ok: true });
			return;
		}
		if (req.method === "POST" && path === "/billing/rescan") {
			this.engine.rescanTodayNow();
			json(res, 200, { ok: true });
			return;
		}
		if (req.method === "POST" && path === "/reminders") {
			const body = await readBody(req);
			const repeat = body.repeat === "daily" || body.repeat === "weekly" || body.repeat === "weekdays" || body.repeat === "interval" || body.repeat === "once" ? body.repeat : void 0;
			const reminder = this.engine.addReminder({
				text: typeof body.text === "string" ? body.text : "",
				at: Number(body.at),
				repeat,
				weekdays: Array.isArray(body.weekdays) ? body.weekdays.map(Number) : void 0,
				intervalMinutes: Number(body.intervalMinutes)
			});
			json(res, 200, {
				ok: Boolean(reminder),
				reminder
			});
			return;
		}
		if (req.method === "POST" && path === "/reminders/update") {
			const body = await readBody(req);
			const reminder = typeof body.id === "string" ? this.engine.updateReminder(body.id, body) : null;
			json(res, 200, {
				ok: Boolean(reminder),
				reminder
			});
			return;
		}
		if (req.method === "POST" && path === "/reminders/delete") {
			const body = await readBody(req);
			json(res, 200, { ok: typeof body.id === "string" ? this.engine.removeReminder(body.id) : false });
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
// src/balance.ts
const BALANCE_URL = "https://api.deepseek.com/user/balance";
const PLUGIN_VERSION = "0.1.0";
const TIMEOUT_MS = 8e3;
function emptyBalance(error = "未配置 DeepSeek 账号或 API Key") {
	return {
		available: false,
		currency: "",
		total: "0.00",
		toppedUp: "0.00",
		granted: "0.00",
		source: "none",
		updatedAt: 0,
		error
	};
}
/** 从平台钱包数组求和；只统计指定币种。 */
function sumWallets(list, currency) {
	const wallets = Array.isArray(list) ? list : [];
	let sum = 0;
	let found = false;
	for (const wallet of wallets) {
		if (!wallet || typeof wallet !== "object") continue;
		const record = wallet;
		if (String(record.currency || "") !== currency) continue;
		const value = Number(record.balance);
		if (!Number.isFinite(value)) continue;
		sum += value;
		found = true;
	}
	return found ? sum : null;
}
function currencyOf(list) {
	const wallets = Array.isArray(list) ? list : [];
	for (const wallet of wallets) {
		if (!wallet || typeof wallet !== "object") continue;
		const currency = wallet.currency;
		if (typeof currency === "string" && currency !== "") return currency;
	}
	return null;
}
/** 官方账号服务 → 统一余额形状。主数字是充值余额，赠送余额单列。 */
function normalizeAccount(result) {
	if (!result || typeof result !== "object") return null;
	const record = result;
	if (record.status !== "ready") return null;
	const currency = currencyOf(record.value) ?? currencyOf(record.bonusWallets) ?? "CNY";
	const topped = sumWallets(record.value, currency) ?? 0;
	const granted = sumWallets(record.bonusWallets, currency) ?? 0;
	return {
		available: topped + granted > 0,
		currency,
		total: (topped + granted).toFixed(2),
		toppedUp: topped.toFixed(2),
		granted: granted.toFixed(2),
		source: "account",
		updatedAt: Date.now()
	};
}
/** API Key 查询结果 → 统一余额形状。 */
function normalizeApi(data) {
	if (!data || typeof data !== "object") return null;
	const record = data;
	const infos = Array.isArray(record.balance_infos) ? record.balance_infos : [];
	if (infos.length === 0) return null;
	const pick = infos.find((item) => {
		if (!item || typeof item !== "object") return false;
		return String(item.currency || "").toUpperCase() === "CNY";
	}) ?? infos[0];
	const total = Number(pick.total_balance);
	const topped = Number(pick.topped_up_balance);
	const granted = Number(pick.granted_balance);
	return {
		available: record.is_available !== false && (Number.isFinite(total) ? total > 0 : true),
		currency: String(pick.currency || ""),
		total: Number.isFinite(total) ? total.toFixed(2) : "0.00",
		toppedUp: Number.isFinite(topped) ? topped.toFixed(2) : "0.00",
		granted: Number.isFinite(granted) ? granted.toFixed(2) : "0.00",
		source: "apikey",
		updatedAt: Date.now()
	};
}
async function fetchAccount(ctx) {
	let service;
	try {
		const value = ctx.get?.("deepseekAccount");
		if (value && typeof value.getBalance === "function") service = value;
	} catch {
		service = void 0;
	}
	if (!service?.getBalance) return null;
	try {
		return normalizeAccount(await service.getBalance({
			version: PLUGIN_VERSION,
			locale: "zh-CN",
			timezoneOffsetSeconds: -(/* @__PURE__ */ new Date()).getTimezoneOffset() * 60
		}));
	} catch {
		return null;
	}
}
async function resolveAutoKey(ctx) {
	try {
		const credentials = ctx.get?.("credentials");
		if (credentials && typeof credentials.resolve === "function") {
			const value = (await credentials.resolve("DEEPSEEK_API_KEY"))?.value;
			if (typeof value === "string" && value !== "") return value;
		}
	} catch {}
	const env = process.env.DEEPSEEK_API_KEY;
	if (typeof env === "string" && env.trim() !== "") return env.trim();
	return "";
}
async function fetchWithTimeout(url, key) {
	const init = { headers: {
		Authorization: `Bearer ${key}`,
		Accept: "application/json"
	} };
	if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") init.signal = AbortSignal.timeout(TIMEOUT_MS);
	return fetch(url, init);
}
/** 查询余额：自动模式走官方账号 / 凭据 / 环境变量；手动模式只用填写的 Key。 */
async function queryBalance(ctx, manualKey, mode = "auto") {
	if (mode !== "manual") {
		const account = await fetchAccount(ctx);
		if (account) return { balance: account };
	}
	const key = mode === "manual" ? String(manualKey || "").trim() : await resolveAutoKey(ctx);
	if (!key) {
		const message = mode === "manual" ? "手动模式未填写 DeepSeek API Key" : "自动模式未找到 dsh 账号或凭据";
		return {
			balance: emptyBalance(message),
			error: message
		};
	}
	try {
		const response = await fetchWithTimeout(BALANCE_URL, key);
		if (response.status === 401) return {
			balance: emptyBalance("DeepSeek API Key 无效或未授权"),
			error: "DeepSeek API Key 无效或未授权"
		};
		if (response.status === 402) return {
			balance: emptyBalance("账户余额不足或 API 未开通"),
			error: "账户余额不足或 API 未开通"
		};
		if (!response.ok) {
			const message = `余额查询失败：HTTP ${response.status}`;
			return {
				balance: emptyBalance(message),
				error: message
			};
		}
		const balance = normalizeApi(await response.json());
		if (!balance) return {
			balance: emptyBalance("余额查询成功，但没有钱包明细"),
			error: "余额查询成功，但没有钱包明细"
		};
		return { balance };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const text = message.includes("aborted") || message.includes("timeout") ? "余额查询超时" : `余额查询失败：${message}`;
		return {
			balance: emptyBalance(text),
			error: text
		};
	}
}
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
// src/pricing.ts
const FLASH_REPRICED_AT = Date.parse("2026-09-10T12:00:00+08:00");
const CURRENT_PRICES = {
	"deepseek-v4-flash": {
		inputCnyPerMillion: 1,
		cacheReadCnyPerMillion: .02,
		cacheWriteCnyPerMillion: 0,
		outputCnyPerMillion: 4
	},
	"deepseek-v4-pro": {
		inputCnyPerMillion: 4.5,
		cacheReadCnyPerMillion: .15,
		cacheWriteCnyPerMillion: 0,
		outputCnyPerMillion: 13.5
	},
	"deepseek-chat": {
		inputCnyPerMillion: 2,
		cacheReadCnyPerMillion: .5,
		cacheWriteCnyPerMillion: 0,
		outputCnyPerMillion: 3
	},
	"deepseek-reasoner": {
		inputCnyPerMillion: 4,
		cacheReadCnyPerMillion: 1,
		cacheWriteCnyPerMillion: 0,
		outputCnyPerMillion: 16
	}
};
const LEGACY_PRICES = { "deepseek-v4-flash": {
	inputCnyPerMillion: 1.5,
	cacheReadCnyPerMillion: .05,
	cacheWriteCnyPerMillion: 0,
	outputCnyPerMillion: 4.5
} };
const FALLBACK_MODEL = "deepseek-v4-flash";
/** 中国大陆法定节假日（北京时区）。2027 年安排公布后需要补录。 */
const CN_HOLIDAYS = /* @__PURE__ */ new Set([
	"2026-01-01",
	"2026-01-02",
	"2026-01-03",
	"2026-02-15",
	"2026-02-16",
	"2026-02-17",
	"2026-02-18",
	"2026-02-19",
	"2026-02-20",
	"2026-02-21",
	"2026-02-22",
	"2026-02-23",
	"2026-04-04",
	"2026-04-05",
	"2026-04-06",
	"2026-05-01",
	"2026-05-02",
	"2026-05-03",
	"2026-05-04",
	"2026-05-05",
	"2026-06-19",
	"2026-06-20",
	"2026-06-21",
	"2026-09-25",
	"2026-09-26",
	"2026-09-27",
	"2026-10-01",
	"2026-10-02",
	"2026-10-03",
	"2026-10-04",
	"2026-10-05",
	"2026-10-06",
	"2026-10-07"
]);
/** 文本 → 窗口数组；任何一段不合法就整串作废，回退默认窗口。 */
function parsePeakWindows(text) {
	if (typeof text !== "string" || text.trim() === "") return [{
		start: 9,
		end: 12
	}, {
		start: 14,
		end: 18
	}];
	const out = [];
	for (const chunk of text.split(/[,，;；]/)) {
		const part = chunk.trim();
		if (part === "") continue;
		const match = /^(\d{1,2})\s*[-~到至]\s*(\d{1,2})$/.exec(part);
		if (!match) return [{
			start: 9,
			end: 12
		}, {
			start: 14,
			end: 18
		}];
		const start = Number(match[1]);
		const end = Number(match[2]);
		if (!Number.isInteger(start) || !Number.isInteger(end)) return [{
			start: 9,
			end: 12
		}, {
			start: 14,
			end: 18
		}];
		if (start < 0 || end > 24 || start >= end) return [{
			start: 9,
			end: 12
		}, {
			start: 14,
			end: 18
		}];
		out.push({
			start,
			end
		});
	}
	return out.length ? out : [{
		start: 9,
		end: 12
	}, {
		start: 14,
		end: 18
	}];
}
function beijing(ms) {
	const date = new Date(Number(ms) + 288e5);
	const year = date.getUTCFullYear();
	const month = String(date.getUTCMonth() + 1).padStart(2, "0");
	const day = String(date.getUTCDate()).padStart(2, "0");
	return {
		hour: date.getUTCHours(),
		weekday: date.getUTCDay(),
		dateKey: `${year}-${month}-${day}`
	};
}
function peakMultiplierOf(settings) {
	const value = Number(settings?.peakMultiplier);
	if (Number.isFinite(value) && value >= 1) return value;
	return 2;
}
/** 请求发起时刻是否落在高峰窗口。倍率关掉时仍返回窗口结果，由调用方决定是否加价。 */
function isPeakAt(ms, settings) {
	const { hour, weekday, dateKey } = beijing(ms);
	if (weekday === 0 || weekday === 6) return false;
	if (CN_HOLIDAYS.has(dateKey)) return false;
	return parsePeakWindows(settings?.peakWindows ?? "9-12, 14-18").some((window) => hour >= window.start && hour < window.end);
}
function pricingEraAt(ms) {
	return Number(ms) < FLASH_REPRICED_AT ? "legacy" : "current";
}
/** 把模型字符串归到定价表键；未识别返回 flash。 */
function modelKey(model) {
	const value = String(model || "").toLowerCase();
	if (value.includes("v4-pro") || value.includes("v4pro") || value.includes("-pro")) return "deepseek-v4-pro";
	if (value.includes("flash")) return "deepseek-v4-flash";
	if (value.includes("reasoner")) return "deepseek-reasoner";
	if (value.includes("chat")) return "deepseek-chat";
	return FALLBACK_MODEL;
}
function modelLabel(model) {
	const key = modelKey(model);
	if (key === "deepseek-v4-pro") return "V4 Pro";
	if (key === "deepseek-v4-flash") return "V4 Flash";
	if (key === "deepseek-reasoner") return "Reasoner";
	if (key === "deepseek-chat") return "Chat";
	return "未知模型";
}
/** 目录价（不含峰谷倍率）；用户覆盖价优先，且对所有调价时代生效。 */
function catalogRule(model, era, settings) {
	const key = modelKey(model);
	const base = era === "legacy" && LEGACY_PRICES[key] || CURRENT_PRICES[key] || CURRENT_PRICES[FALLBACK_MODEL];
	const override = key === "deepseek-v4-flash" ? settings?.priceFlash : key === "deepseek-v4-pro" ? settings?.pricePro : void 0;
	const pick = (name, fallback) => {
		const value = Number(override?.[name]);
		return Number.isFinite(value) && value >= 0 ? value : fallback;
	};
	return {
		inputCnyPerMillion: pick("inputCnyPerMillion", base.inputCnyPerMillion),
		cacheReadCnyPerMillion: pick("cacheReadCnyPerMillion", base.cacheReadCnyPerMillion),
		cacheWriteCnyPerMillion: pick("cacheWriteCnyPerMillion", base.cacheWriteCnyPerMillion),
		outputCnyPerMillion: pick("outputCnyPerMillion", base.outputCnyPerMillion)
	};
}
function emptyCounts() {
	return {
		inputTokens: 0,
		outputTokens: 0,
		cacheReadTokens: 0,
		cacheWriteTokens: 0,
		reasoningTokens: 0
	};
}
function emptySummary() {
	return {
		...emptyCounts(),
		totalTokens: 0,
		costCny: 0
	};
}
/** 把原始 TokenUsage 归一成计数；缺失字段按 0。 */
function countsOf(usage) {
	return {
		inputTokens: Number(usage?.inputTokens) || 0,
		outputTokens: Number(usage?.outputTokens) || 0,
		cacheReadTokens: Number(usage?.cacheReadTokens) || 0,
		cacheWriteTokens: Number(usage?.cacheWriteTokens) || 0,
		reasoningTokens: Number(usage?.reasoningTokens) || 0
	};
}
function totalOf(counts) {
	return counts.inputTokens + counts.cacheReadTokens + counts.cacheWriteTokens + counts.outputTokens;
}
function addCounts(target, source) {
	target.inputTokens += source.inputTokens;
	target.outputTokens += source.outputTokens;
	target.cacheReadTokens += source.cacheReadTokens;
	target.cacheWriteTokens += source.cacheWriteTokens;
	target.reasoningTokens += source.reasoningTokens;
}
/** 一次模型调用 → 计价段。 */
function segmentOf(usage, model, at, settings) {
	return {
		...countsOf(usage),
		model: modelKey(model),
		peak: isPeakAt(at, settings),
		era: pricingEraAt(at),
		at
	};
}
/** 计价段 → 金额（元）。高峰段乘倍率。 */
function segmentCost(segment, settings) {
	const rule = catalogRule(segment.model, segment.era, settings);
	const multiplier = segment.peak ? peakMultiplierOf(settings) : 1;
	return ((segment.inputTokens * rule.inputCnyPerMillion + segment.cacheReadTokens * rule.cacheReadCnyPerMillion + segment.cacheWriteTokens * rule.cacheWriteCnyPerMillion) / 1e6 + segment.outputTokens * rule.outputCnyPerMillion / 1e6) * multiplier;
}
/** 多段合并成展示用的汇总。价格在每次展示时按当前设置重算。 */
function summarize(segments, settings) {
	const counts = emptyCounts();
	let costCny = 0;
	for (const segment of segments) {
		addCounts(counts, segment);
		costCny += segmentCost(segment, settings);
	}
	return {
		...counts,
		totalTokens: totalOf(counts),
		costCny
	};
}
function formatTokens(value) {
	const n = Math.max(0, Math.round(Number(value) || 0));
	if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
	if (n >= 1e4) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}k`;
	return n.toLocaleString("en-US");
}
function formatCny(value) {
	const n = Number(value);
	if (!Number.isFinite(n) || n <= 0) return "¥0";
	if (n < 1e-4) return "<¥0.0001";
	if (n < 1) return `¥${n.toFixed(4)}`;
	if (n < 100) return `¥${n.toFixed(2)}`;
	return `¥${n.toFixed(2)}`;
}
function formatDuration(ms) {
	const total = Math.max(0, Math.round(Number(ms) || 0));
	if (total < 1e3) return "<1s";
	const seconds = Math.round(total / 1e3);
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.floor(seconds / 60);
	const rest = seconds % 60;
	if (minutes < 60) return rest ? `${minutes}m${rest}s` : `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	const minuteRest = minutes % 60;
	return minuteRest ? `${hours}h${String(minuteRest).padStart(2, "0")}m` : `${hours}h`;
}
// src/usage-scan.ts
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
const SESSION_FILE = "session.v4.jsonl.zstd";
const CACHE_MAX = 400;
const DEFAULT_MAX_SESSIONS = 200;
const cache = /* @__PURE__ */ new Map();
function frameLength(buffer, offset) {
	if (offset + 4 > buffer.length) throw new Error("truncated zstd frame");
	if (buffer.readUInt32LE(offset) !== 4247762216) throw new Error("bad zstd magic");
	let cursor = offset + 4;
	const descriptor = buffer[cursor];
	cursor += 1;
	const fcsFlag = descriptor >> 6;
	const singleSegment = descriptor >> 5 & 1;
	const checksum = descriptor >> 2 & 1;
	const dictFlag = descriptor & 3;
	if (!singleSegment) cursor += 1;
	cursor += [
		0,
		1,
		2,
		4
	][dictFlag];
	const fcsLength = fcsFlag === 0 ? singleSegment ? 1 : 0 : [
		0,
		2,
		4,
		8
	][fcsFlag];
	cursor += fcsLength;
	for (;;) {
		if (cursor + 3 > buffer.length) throw new Error("truncated block header");
		const header = buffer[cursor] | buffer[cursor + 1] << 8 | buffer[cursor + 2] << 16;
		cursor += 3;
		const last = header & 1;
		const type = header >> 1 & 3;
		const size = header >>> 3;
		if (type === 1) cursor += 1;
		else cursor += size;
		if (last) break;
		if (cursor > buffer.length) throw new Error("truncated block");
	}
	if (checksum) cursor += 4;
	if (cursor > buffer.length) throw new Error("truncated checksum");
	return cursor - offset;
}
/** 解压一个由多帧拼接成的 zstd 文件。 */
function decompressZstdFrames(buffer) {
	const parts = [];
	let offset = 0;
	while (offset < buffer.length) {
		if (buffer.readUInt32LE(offset) !== 4247762216) {
			const next = buffer.indexOf(Buffer.from([
				40,
				181,
				47,
				253
			]), offset + 1);
			if (next < 0) break;
			offset = next;
			continue;
		}
		let length = 0;
		try {
			length = frameLength(buffer, offset);
		} catch {
			break;
		}
		try {
			parts.push(zstdDecompressSync(buffer.subarray(offset, offset + length)));
		} catch {}
		offset += length;
	}
	return parts.length ? Buffer.concat(parts) : zstdDecompressSync(buffer);
}
/** 读取一个会话文件里的 usage 事件，按 turn/step 去重并跟踪模型。 */
function readSessionUsage(file) {
	const text = decompressZstdFrames(readFileSync(file)).toString("utf8");
	const entries = /* @__PURE__ */ new Map();
	let model = "";
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		let event;
		try {
			event = JSON.parse(trimmed);
		} catch {
			continue;
		}
		const type = typeof event.type === "string" ? event.type : "";
		const data = event.data && typeof event.data === "object" ? event.data : {};
		if (type === "request/header") {
			const config = data.header?.config;
			if (typeof config?.model === "string" && config.model !== "") model = config.model;
			continue;
		}
		if (type === "request/context") {
			if (typeof data.model === "string" && data.model !== "") model = data.model;
			continue;
		}
		if (type !== "assistant/message") continue;
		const usage = data.usage;
		if (!usage || typeof usage !== "object") continue;
		const turn = Number(data.turn);
		const step = Number(data.step);
		const time = Number(event.time);
		if (!Number.isFinite(time)) continue;
		const key = Number.isFinite(turn) && Number.isFinite(step) ? `${turn}/${step}` : `${time}`;
		entries.set(key, {
			usage,
			model,
			time
		});
	}
	return [...entries.values()];
}
function listSessionFiles(root, dayStart) {
	const out = [];
	const walk = (dir, depth) => {
		if (depth > 4) return;
		let names = [];
		try {
			names = readdirSync(dir);
		} catch {
			return;
		}
		for (const name of names) {
			const full = join(dir, name);
			let stat;
			try {
				stat = statSync(full);
			} catch {
				continue;
			}
			if (stat.isDirectory()) {
				walk(full, depth + 1);
				continue;
			}
			if (name !== SESSION_FILE) continue;
			if (stat.mtimeMs < dayStart) continue;
			out.push({
				file: full,
				mtimeMs: stat.mtimeMs,
				size: stat.size
			});
		}
	};
	walk(root, 0);
	out.sort((a, b) => b.mtimeMs - a.mtimeMs);
	return out;
}
function dayStartOf$1(now) {
	const date = new Date(now);
	date.setHours(0, 0, 0, 0);
	return date.getTime();
}
/**
* 扫描今天写过的会话。`excludeSessionId` 用于排除当前会话：
* 当前会话的用量由宿主内存里的增量负责，避免和磁盘文件重复计算。
*/
async function scanToday(options) {
	const now = options.now ?? Date.now();
	const dayStart = dayStartOf$1(now);
	const root = join(options.dshHome, "sessions");
	const maxSessions = Math.max(1, Math.min(500, options.maxSessions ?? DEFAULT_MAX_SESSIONS));
	if (!existsSync(root)) return {
		segments: [],
		sessions: 0,
		partial: false,
		scannedAt: now
	};
	const files = listSessionFiles(root, dayStart);
	const exclude = (options.excludeSessionIds ?? []).map((item) => item.trim()).filter(Boolean);
	const eligible = exclude.length ? files.filter((item) => {
		const normalized = item.file.split(/[\\/]/).join("/");
		return !exclude.some((id) => normalized.includes(`/${id}/`) || normalized.includes(id));
	}) : files;
	const selected = eligible.slice(0, maxSessions);
	const segments = [];
	let sessions = 0;
	for (const item of selected) {
		let entry = cache.get(item.file);
		if (!entry || entry.mtimeMs !== item.mtimeMs || entry.size !== item.size || entry.dayStart !== dayStart) try {
			entry = {
				mtimeMs: item.mtimeMs,
				size: item.size,
				dayStart,
				entries: readSessionUsage(item.file)
			};
			cache.set(item.file, entry);
		} catch {
			entry = void 0;
		}
		if (entry) {
			let used = false;
			for (const raw of entry.entries) {
				if (raw.time < dayStart || raw.time > now) continue;
				used = true;
				segments.push(segmentOf(raw.usage, raw.model, raw.time, options.settings));
			}
			if (used) sessions += 1;
		}
		await new Promise((resolve) => setImmediate(resolve));
	}
	while (cache.size > CACHE_MAX) {
		const oldest = cache.keys().next();
		if (oldest.done) break;
		cache.delete(oldest.value);
	}
	return {
		segments,
		sessions,
		partial: eligible.length > selected.length,
		scannedAt: Date.now()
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
	quietMinutes: 60,
	port: Number.isFinite(DEFAULT_PORT) && DEFAULT_PORT > 0 ? DEFAULT_PORT : 43110,
	lowBalanceThreshold: 10,
	balanceRefreshSeconds: 60,
	balanceMode: "auto",
	dshHome: "",
	scanMaxSessions: 200,
	peakMultiplier: 2,
	peakWindows: "9-12, 14-18",
	apiKey: "",
	voice: false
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
/** 从消息 content 里抽纯文本。 */
function textOf(content) {
	if (!Array.isArray(content)) return "";
	return content.filter((block) => {
		return Boolean(block && typeof block === "object" && block.type === "text");
	}).filter((block) => typeof block.text === "string").map((block) => block.text).join("\n").trim();
}
function dayStartOf(now) {
	const date = new Date(now);
	date.setHours(0, 0, 0, 0);
	return date.getTime();
}
function normalizePriceRule(raw) {
	if (!raw || typeof raw !== "object") return void 0;
	const record = raw;
	const out = {};
	for (const key of [
		"inputCnyPerMillion",
		"cacheReadCnyPerMillion",
		"cacheWriteCnyPerMillion",
		"outputCnyPerMillion"
	]) {
		const value = Number(record[key]);
		if (Number.isFinite(value) && value >= 0) out[key] = value;
	}
	return Object.keys(out).length ? out : void 0;
}
/** 重复提醒的下一次触发时间；once 返回 null。 */
function nextReminderAt(reminder, from) {
	if (reminder.repeat === "once") return null;
	if (reminder.repeat === "interval") return from + Math.max(1, Math.round(reminder.intervalMinutes || 60)) * 6e4;
	const base = new Date(reminder.at);
	const hour = base.getHours();
	const minute = base.getMinutes();
	for (let offset = 1; offset <= 14; offset += 1) {
		const candidate = new Date(from);
		candidate.setDate(candidate.getDate() + offset);
		candidate.setHours(hour, minute, 0, 0);
		const weekday = candidate.getDay();
		if (reminder.repeat === "daily") return candidate.getTime();
		if (reminder.repeat === "weekdays" && weekday >= 1 && weekday <= 5) return candidate.getTime();
		if (reminder.repeat === "weekly") {
			if ((reminder.weekdays?.length ? reminder.weekdays : [base.getDay()]).includes(weekday)) return candidate.getTime();
		}
	}
	return from + 864e5;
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
	/** 任务与用量 */
	sessionId = "";
	currentModel = "";
	sessionModels = /* @__PURE__ */ new Map();
	currentTask = null;
	tasks = /* @__PURE__ */ new Map();
	stepStartedAt = /* @__PURE__ */ new Map();
	sessionSegments = [];
	liveSessions = /* @__PURE__ */ new Map();
	todayScanned = null;
	todayLoading = false;
	lastScanAt = 0;
	todayDayStart = dayStartOf(Date.now());
	/** 余额 */
	ctxRef = null;
	balance = emptyBalance();
	balanceLoading = false;
	lastBalanceAt = 0;
	warnedDay = "";
	balanceTimer = null;
	scanTimer = null;
	/** 任务完成/余额提醒遇到其它气泡时排队。 */
	noticeQueue = [];
	constructor() {
		const home = process.env.DSH_HOME || join(homedir(), ".dsh");
		this.file = join(home, "corgi-pet", "state.json");
		this.lockFile = join(home, "corgi-pet", "instance.lock");
		const loaded = this.load();
		this.settings = loaded.settings;
		this.reminders = loaded.reminders;
		this.seen = new Set(loaded.seen || []);
		if (loaded.billing?.balance) this.balance = loaded.billing.balance;
		if (loaded.billing?.warnedDay) this.warnedDay = loaded.billing.warnedDay;
	}
	normalizeSettings(raw) {
		const next = {
			...DEFAULT_SETTINGS,
			...raw || {}
		};
		next.lowBalanceThreshold = Math.min(1e6, Math.max(0, Math.round(Number(next.lowBalanceThreshold) || 0)));
		next.balanceRefreshSeconds = Math.min(3600, Math.max(15, Math.round(Number(next.balanceRefreshSeconds) || 60)));
		next.quietMinutes = Math.min(480, Math.max(1, Math.round(Number(next.quietMinutes) || 60)));
		next.balanceMode = next.balanceMode === "manual" ? "manual" : "auto";
		next.dshHome = typeof next.dshHome === "string" ? next.dshHome.trim().slice(0, 500) : "";
		next.scanMaxSessions = Math.min(500, Math.max(20, Math.round(Number(next.scanMaxSessions) || 200)));
		next.peakMultiplier = Math.min(10, Math.max(1, Number(next.peakMultiplier) || 2));
		next.peakWindows = typeof next.peakWindows === "string" && next.peakWindows.trim() !== "" ? next.peakWindows.slice(0, 80) : DEFAULT_SETTINGS.peakWindows;
		next.apiKey = typeof next.apiKey === "string" ? next.apiKey : "";
		next.priceFlash = normalizePriceRule(next.priceFlash);
		next.pricePro = normalizePriceRule(next.pricePro);
		const envPort = Number(process.env.DSH_CORGI_PET_PORT);
		if (Number.isInteger(envPort) && envPort > 0 && envPort <= 65535) next.port = envPort;
		return next;
	}
	normalizeReminder(raw) {
		if (!raw || typeof raw !== "object") return null;
		const item = raw;
		if (typeof item.id !== "string" || typeof item.text !== "string") return null;
		const at = Number(item.at);
		if (!Number.isFinite(at)) return null;
		const repeat = item.repeat === "daily" || item.repeat === "weekly" || item.repeat === "weekdays" || item.repeat === "interval" ? item.repeat : "once";
		const status = item.status === "done" || item.status === "dismissed" || item.status === "pending" ? item.status : "pending";
		return {
			id: item.id,
			text: item.text,
			at,
			source: item.source === "detected" ? "detected" : "manual",
			status,
			repeat,
			weekdays: Array.isArray(item.weekdays) ? item.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6) : void 0,
			intervalMinutes: Number.isFinite(Number(item.intervalMinutes)) && Number(item.intervalMinutes) > 0 ? Math.round(Number(item.intervalMinutes)) : void 0,
			enabled: typeof item.enabled === "boolean" ? item.enabled : status === "pending",
			evidence: typeof item.evidence === "string" ? item.evidence : void 0,
			fingerprint: typeof item.fingerprint === "string" ? item.fingerprint : void 0,
			firedAt: Number.isFinite(Number(item.firedAt)) ? Number(item.firedAt) : void 0,
			createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : Date.now()
		};
	}
	load() {
		try {
			if (!existsSync(this.file)) return {
				settings: { ...DEFAULT_SETTINGS },
				reminders: []
			};
			const parsed = JSON.parse(readFileSync(this.file, "utf8"));
			const reminders = Array.isArray(parsed.reminders) ? parsed.reminders.map((item) => this.normalizeReminder(item)).filter((item) => Boolean(item)) : [];
			return {
				settings: this.normalizeSettings(parsed.settings),
				reminders,
				seen: Array.isArray(parsed.seen) ? parsed.seen.filter((item) => typeof item === "string") : [],
				billing: parsed.billing && typeof parsed.billing === "object" ? parsed.billing : void 0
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
				seen: [...this.seen].slice(-60),
				billing: {
					balance: this.balance,
					warnedDay: this.warnedDay
				}
			};
			writeFileSync(this.file, JSON.stringify(data, null, 2), "utf8");
			try {
				chmodSync(this.file, 384);
			} catch {}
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
		if (loaded.billing?.balance) this.balance = loaded.billing.balance;
		if (loaded.billing?.warnedDay) this.warnedDay = loaded.billing.warnedDay;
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
		this.ctxRef = ctx;
		const anyCtx = ctx;
		if (!anyCtx.on) return;
		this.passive = !this.acquireLock();
		if (this.passive) console.info("[dsh-corgi-pet] another instance is running; reminders stay read-only here");
		const off = anyCtx.on("session/event", (session, event) => {
			this.onSessionEvent(session, event);
		});
		if (typeof off === "function") this.sessionOff = off;
		this.tickTimer = setInterval(() => this.tick(), 1e4);
		this.balanceTimer = setInterval(() => void this.refreshBalance(false), 15e3);
		this.scanTimer = setInterval(() => void this.scanTodayUsage(false), 15e3);
		this.refreshWeather();
		this.weatherTimer = setInterval(() => void this.refreshWeather(), 18e5);
		this.refreshBalance(true);
		this.scanTodayUsage(true);
		this.tick();
	}
	dispose() {
		if (this.doneTimer) clearTimeout(this.doneTimer);
		if (this.tickTimer) clearInterval(this.tickTimer);
		if (this.weatherTimer) clearInterval(this.weatherTimer);
		if (this.balanceTimer) clearInterval(this.balanceTimer);
		if (this.scanTimer) clearInterval(this.scanTimer);
		this.doneTimer = null;
		this.tickTimer = null;
		this.weatherTimer = null;
		this.balanceTimer = null;
		this.scanTimer = null;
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
	sessionIdOf(session) {
		const id = (session?.header)?.id ?? session?.id ?? session?.sessionId;
		return typeof id === "string" ? id : "";
	}
	createTask(id, sessionId, turn, startedAt) {
		const task = {
			id,
			sessionId,
			turn,
			title: "",
			status: "running",
			startedAt,
			durationMs: 0,
			toolCalls: 0,
			usage: emptySummary(),
			segments: []
		};
		this.tasks.set(id, task);
		while (this.tasks.size > 50) {
			let removed = false;
			for (const key of this.tasks.keys()) {
				if (key === this.currentTask?.id) continue;
				this.tasks.delete(key);
				removed = true;
				break;
			}
			if (!removed) break;
		}
		return task;
	}
	ensureTask(sessionId, event, time) {
		if (this.currentTask && (!sessionId || !this.currentTask.sessionId || this.currentTask.sessionId === sessionId)) return this.currentTask;
		const turn = Number(event.data?.turn);
		const key = `${sessionId || "session"}:auto:${Number.isFinite(turn) ? turn : event.seq ?? time}`;
		const task = this.tasks.get(key) ?? this.createTask(key, sessionId, Number.isFinite(turn) ? turn : void 0, time);
		this.currentTask = task;
		return task;
	}
	startTask(sessionId, event, time) {
		const turn = Number(event.data?.turn);
		const id = `${sessionId || "session"}:turn:${Number.isFinite(turn) ? turn : time}`;
		if (this.currentTask && this.currentTask.id !== id && this.currentTask.status === "running") {
			const previous = this.currentTask;
			previous.status = "aborted";
			previous.endedAt = time;
			previous.durationMs = Math.max(0, time - previous.startedAt);
			previous.usage = summarize(previous.segments, this.settings);
		}
		let task = this.tasks.get(id);
		if (!task) task = this.createTask(id, sessionId, Number.isFinite(turn) ? turn : void 0, time);
		else {
			task.status = "running";
			task.startedAt = time;
			task.endedAt = void 0;
			task.durationMs = 0;
		}
		this.currentTask = task;
	}
	addUsage(usage, event, time, sessionId) {
		const turn = Number(event.data?.turn);
		const step = Number(event.data?.step);
		const stepKey = Number.isFinite(turn) && Number.isFinite(step) ? `${turn}/${step}` : "";
		const at = stepKey && this.stepStartedAt.get(stepKey) || time;
		const segment = segmentOf(usage, this.sessionModels.get(sessionId) || this.currentModel, at, this.settings);
		if (segment.at <= 0) return;
		if (this.currentTask) {
			this.currentTask.segments.push(segment);
			this.currentTask.usage = summarize(this.currentTask.segments, this.settings);
		}
		if (sessionId) {
			let list = this.liveSessions.get(sessionId);
			if (!list) {
				list = [];
				this.liveSessions.set(sessionId, list);
			}
			list.push(segment);
			if (this.sessionId === sessionId) this.sessionSegments = list;
			while (this.liveSessions.size > 20) {
				const first = this.liveSessions.keys().next().value;
				if (!first || first === sessionId) break;
				this.liveSessions.delete(first);
			}
		} else this.sessionSegments.push(segment);
		this.touch();
	}
	taskMeta(task) {
		const parts = [
			`用时 ${formatDuration(task.durationMs)}`,
			`${formatTokens(task.usage.totalTokens)} tokens`,
			formatCny(task.usage.costCny)
		];
		if (task.toolCalls > 0) parts.push(`${task.toolCalls} 次工具`);
		return parts.join(" · ");
	}
	taskCopyText(task) {
		const statusLabel = task.status === "done" ? "已完成" : task.status === "error" ? "失败" : task.status === "blocked" ? "等你确认" : "已中止";
		const usage = task.usage;
		return [
			`【DeepSeek Harness】${task.title || "当前任务"}`,
			`状态：${statusLabel}`,
			`用时：${formatDuration(task.durationMs)}`,
			`Token：${usage.totalTokens}（输入 ${usage.inputTokens} / 缓存读 ${usage.cacheReadTokens} / 缓存写 ${usage.cacheWriteTokens} / 输出 ${usage.outputTokens}）`,
			`费用：${formatCny(usage.costCny)}（估算）`,
			task.summary ? `结果：${task.summary}` : "",
			task.error ? `错误：${task.error}` : ""
		].filter(Boolean).join("\n");
	}
	finishTask(session, event, time, sessionId) {
		const kind = event.data?.reason?.kind;
		const status = kind === "completed" || kind === "max-tokens" ? "done" : kind === "error" ? "error" : kind === "blocked" ? "blocked" : "aborted";
		const task = this.currentTask;
		if (task && sessionId && task.sessionId && task.sessionId !== sessionId) {
			if (status === "done") this.setAgent("done");
			else if (status === "error") this.setAgent("error");
			else if (status === "blocked") this.setAgent("waiting");
			else this.setAgent("idle");
			return;
		}
		if (!task) {
			if (status === "done") {
				this.setAgent("done");
				this.scan(session, event);
				this.doneTimer = setTimeout(() => {
					if (this.agent === "done") this.setAgent("idle");
				}, 8e3);
			} else if (status === "error") {
				this.setAgent("error");
				this.pushBubble("error", "这一下卡住了。要不要换个法子再来一次？", [{
					id: "retry",
					label: "重试",
					primary: true
				}, {
					id: "later",
					label: "先放放"
				}]);
			} else if (status === "blocked") this.setAgent("waiting");
			else this.setAgent("idle");
			return;
		}
		task.status = status;
		task.endedAt = time;
		task.durationMs = Math.max(0, time - task.startedAt);
		task.usage = summarize(task.segments, this.settings);
		if (status === "error") {
			const error = event.data?.reason?.error;
			task.error = typeof error?.message === "string" && error.message || typeof error?.reason === "string" && error.reason || "这一下卡住了";
		}
		this.currentTask = null;
		if (status === "done") {
			this.setAgent("done");
			this.scan(session, event);
			this.doneTimer = setTimeout(() => {
				if (this.agent === "done") this.setAgent("idle");
			}, 8e3);
		} else if (status === "error") this.setAgent("error");
		else if (status === "blocked") this.setAgent("waiting");
		else this.setAgent("idle");
		if (status === "aborted") return;
		const title = task.title || "当前任务";
		const text = status === "done" ? `「${title}」完成了。` : status === "error" ? `「${title}」失败了。` : `「${title}」要你看一眼。`;
		const actions = [];
		if (status === "done") actions.push({
			id: "copy",
			label: "复制摘要"
		});
		if (status === "error") actions.push({
			id: "copy-error",
			label: "复制错误"
		});
		actions.push({
			id: "dismiss",
			label: "知道啦",
			primary: true
		});
		const bubbleKind = status === "error" ? "error" : status === "blocked" ? "confirm" : "task";
		const extra = {
			meta: this.taskMeta(task),
			copyText: this.taskCopyText(task),
			taskId: task.id
		};
		if (this.active && this.active.taskId !== task.id) this.enqueue({
			kind: bubbleKind,
			text,
			actions,
			extra
		});
		else this.pushBubble(bubbleKind, text, actions, extra);
	}
	enqueue(entry) {
		this.noticeQueue.push(entry);
		if (this.noticeQueue.length > 10) this.noticeQueue.shift();
	}
	flushQueue() {
		if (this.active || !this.noticeQueue.length || this.quiet()) return false;
		const next = this.noticeQueue.shift();
		if (!next) return false;
		this.pushBubble(next.kind, next.text, next.actions, next.extra);
		return true;
	}
	isLowBalance() {
		const total = Number(this.balance.total);
		return this.balance.available && Number.isFinite(total) && total < this.settings.lowBalanceThreshold;
	}
	async refreshBalance(force) {
		if (this.passive || this.balanceLoading) return;
		const now = Date.now();
		const interval = Math.max(15, this.settings.balanceRefreshSeconds) * 1e3;
		if (!force && now - this.lastBalanceAt < interval) return;
		this.balanceLoading = true;
		this.touch();
		try {
			const result = await queryBalance(this.ctxRef, this.settings.apiKey, this.settings.balanceMode);
			this.lastBalanceAt = Date.now();
			if (result.balance.available || result.balance.source !== "none") this.balance = result.balance;
			else if (!this.balance.available || this.settings.balanceMode === "manual") this.balance = result.balance;
			else this.balance = {
				...this.balance,
				error: result.error
			};
			this.save();
			this.maybeWarnLowBalance();
		} finally {
			this.balanceLoading = false;
			this.touch();
		}
	}
	maybeWarnLowBalance() {
		if (!this.isLowBalance()) return;
		const today = dayKey(/* @__PURE__ */ new Date());
		if (this.warnedDay === today) return;
		this.warnedDay = today;
		this.save();
		const text = `主人，DeepSeek 余额只剩 ¥${this.balance.total} 了，记得充一下。`;
		const actions = [{
			id: "dismiss",
			label: "知道啦",
			primary: true
		}];
		if (this.active) this.enqueue({
			kind: "info",
			text,
			actions
		});
		else this.pushBubble("info", text, actions);
	}
	async scanTodayUsage(force) {
		if (this.passive || this.todayLoading) return;
		if (!force && Date.now() - this.lastScanAt < 6e4) return;
		this.todayLoading = true;
		this.touch();
		try {
			const result = await scanToday({
				dshHome: this.settings.dshHome.trim() || process.env.DSH_HOME || join(homedir(), ".dsh"),
				settings: this.settings,
				excludeSessionIds: [...this.liveSessions.keys()],
				now: Date.now(),
				maxSessions: this.settings.scanMaxSessions
			});
			if (!this.passive) {
				this.todayScanned = result;
				this.lastScanAt = Date.now();
			}
		} catch {} finally {
			this.todayLoading = false;
			this.touch();
		}
	}
	billingSnapshot() {
		const settings = this.settings;
		const dayStart = dayStartOf(Date.now());
		const live = [];
		if (this.liveSessions.size > 0) {
			for (const list of this.liveSessions.values()) for (const segment of list) if (segment.at >= dayStart) live.push(segment);
		} else for (const segment of this.sessionSegments) if (segment.at >= dayStart) live.push(segment);
		const today = summarize([...this.todayScanned?.segments ?? [], ...live], settings);
		const session = summarize(this.sessionSegments, settings);
		let liveSessions = 0;
		for (const list of this.liveSessions.values()) if (list.some((segment) => segment.at >= dayStart)) liveSessions += 1;
		return {
			balance: this.balance,
			balanceLoading: this.balanceLoading,
			today: {
				...today,
				sessions: (this.todayScanned?.sessions ?? 0) + liveSessions,
				partial: this.todayScanned?.partial ?? false,
				loading: this.todayLoading,
				scannedAt: this.todayScanned?.scannedAt ?? 0
			},
			session: {
				...session,
				model: modelLabel(this.sessionModels.get(this.sessionId) || this.currentModel)
			},
			priceMode: isPeakAt(Date.now(), settings) && peakMultiplierOf(settings) > 1 ? "peak" : "offpeak",
			lowBalance: this.isLowBalance(),
			threshold: settings.lowBalanceThreshold
		};
	}
	onSessionEvent(session, event) {
		if (!event || !event.type) return;
		const now = Date.now();
		const time = Number(event.time) || now;
		const sessionId = this.sessionIdOf(session);
		if (sessionId && sessionId !== this.sessionId) {
			this.sessionId = sessionId;
			this.sessionSegments = this.liveSessions.get(sessionId) ?? [];
		}
		switch (event.type) {
			case "turn/start":
				this.startTask(sessionId, event, time);
				this.setAgent("thinking");
				break;
			case "request/header": {
				const model = event.data?.header?.config?.model;
				if (typeof model === "string" && model !== "") {
					this.currentModel = model;
					if (sessionId) this.sessionModels.set(sessionId, model);
				}
				break;
			}
			case "request/context": {
				const model = event.data?.model;
				if (typeof model === "string" && model !== "") {
					this.currentModel = model;
					if (sessionId) this.sessionModels.set(sessionId, model);
				}
				break;
			}
			case "step/start": {
				const turn = Number(event.data?.turn);
				const step = Number(event.data?.step);
				if (Number.isFinite(turn) && Number.isFinite(step)) this.stepStartedAt.set(`${turn}/${step}`, time);
				this.ensureTask(sessionId, event, time);
				this.setAgent("thinking");
				break;
			}
			case "assistant/message": {
				this.ensureTask(sessionId, event, time);
				const text = textOf(event.data?.message?.content);
				if (text && this.currentTask) this.currentTask.summary = text.slice(0, 240);
				if (event.data?.usage) this.addUsage(event.data.usage, event, time, sessionId);
				break;
			}
			case "tool/call":
				this.toolName = typeof event.data?.name === "string" ? event.data.name : void 0;
				if (this.currentTask && (!sessionId || this.currentTask.sessionId === sessionId)) {
					this.currentTask.toolCalls += 1;
					this.currentTask.tool = this.toolName;
				}
				this.setAgent("tool");
				break;
			case "tool/result":
				this.setAgent("thinking");
				break;
			case "user/message":
				this.lastActivity = now;
				this.sitNextAt = now + this.settings.sitIntervalMinutes * 6e4;
				if (event.data?.source?.kind === "user") {
					this.ensureTask(sessionId, event, time);
					if (this.currentTask && !this.currentTask.title) {
						const text = textOf(event.data?.content);
						this.currentTask.title = text ? text.replace(/\s+/g, " ").slice(0, 24) : "当前任务";
					}
				}
				break;
			case "turn/end": this.finishTask(session, event, time, sessionId);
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
		if (this.active && this.active.kind === kind && this.active.text === text && this.active.taskId === extra?.taskId) {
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
			repeat: input.repeat ?? "once",
			weekdays: input.weekdays,
			intervalMinutes: input.intervalMinutes,
			enabled: input.enabled ?? true,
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
		if (action === "refresh-billing") {
			this.refreshBalance(true);
			return;
		}
		if (action === "rescan-today") {
			this.scanTodayUsage(true);
			return;
		}
		if (action === "copy" || action === "copy-error") return;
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
			if (this.quiet()) {
				this.settings.quietUntil = 0;
				this.save();
				this.pushBubble("info", "好，不安静了。", []);
			} else {
				const minutes = Math.max(1, this.settings.quietMinutes || 60);
				this.settings.quietUntil = Date.now() + minutes * 6e4;
				this.save();
				this.pushBubble("info", `好，安静 ${minutes} 分钟。想提前结束就在设置里关掉。`, []);
			}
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
				if (reminder) {
					const next = nextReminderAt(reminder, Date.now());
					if (next !== null) {
						reminder.at = next;
						reminder.firedAt = void 0;
						reminder.status = "pending";
						reminder.enabled = true;
					} else reminder.status = "done";
				}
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
					reminder.enabled = true;
				}
				this.save();
				this.pushBubble("info", "好，5 分钟后再提。", []);
				break;
			}
			case "dismiss": {
				const reminder = this.reminders.find((item) => item.id === bubble.reminderId);
				if (reminder) {
					reminder.status = "dismissed";
					reminder.enabled = false;
				}
				this.save();
				break;
			}
		}
		this.flushQueue();
	}
	/** 定时器：到点提醒 + 喝水 / 久坐节律。 */
	tick() {
		if (this.passive) {
			if (!this.acquireLock()) return;
			this.passive = false;
		}
		if (this.quiet()) return;
		const now = Date.now();
		const dayStart = dayStartOf(now);
		if (dayStart !== this.todayDayStart) {
			this.todayDayStart = dayStart;
			this.todayScanned = null;
			this.lastScanAt = 0;
			this.firedWater.clear();
			this.scanTodayUsage(true);
		}
		if (this.active && (this.active.kind === "info" || this.active.kind === "done") && now - this.active.createdAt > 5e3) {
			this.active = null;
			this.touch();
		} else if (this.active?.kind === "task" && now - this.active.createdAt > 6e4) {
			this.active = null;
			this.touch();
		}
		for (const reminder of this.reminders) {
			if (!reminder.enabled || reminder.status !== "pending" || reminder.firedAt) continue;
			if (reminder.at > now) continue;
			if (now - reminder.at > 9e5) {
				reminder.at = nextReminderAt(reminder, now) ?? now + 3e5;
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
		if (this.flushQueue()) return;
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
		if (typeof patch.quietMinutes === "number") {
			next.quietMinutes = Math.min(480, Math.max(1, Math.round(patch.quietMinutes)));
			if (typeof patch.quietUntil !== "number" && next.quietUntil > Date.now()) next.quietUntil = Date.now() + next.quietMinutes * 6e4;
		}
		if (typeof patch.workStart === "string" && /^\d{1,2}:\d{2}$/.test(patch.workStart)) next.workStart = patch.workStart;
		if (typeof patch.workEnd === "string" && /^\d{1,2}:\d{2}$/.test(patch.workEnd)) next.workEnd = patch.workEnd;
		if (typeof patch.waterIntervalMinutes === "number") next.waterIntervalMinutes = Math.min(240, Math.max(15, Math.round(patch.waterIntervalMinutes)));
		if (typeof patch.sitIntervalMinutes === "number") next.sitIntervalMinutes = Math.min(240, Math.max(15, Math.round(patch.sitIntervalMinutes)));
		if (typeof patch.actionIntervalMinutes === "number") next.actionIntervalMinutes = Math.min(120, Math.max(1, Math.round(patch.actionIntervalMinutes)));
		if (typeof patch.lowBalanceThreshold === "number") next.lowBalanceThreshold = Math.min(1e6, Math.max(0, Math.round(patch.lowBalanceThreshold)));
		if (typeof patch.balanceRefreshSeconds === "number") next.balanceRefreshSeconds = Math.min(3600, Math.max(15, Math.round(patch.balanceRefreshSeconds)));
		if (patch.balanceMode === "auto" || patch.balanceMode === "manual") next.balanceMode = patch.balanceMode;
		if (typeof patch.dshHome === "string") next.dshHome = patch.dshHome.trim().slice(0, 500);
		if (typeof patch.scanMaxSessions === "number") next.scanMaxSessions = Math.min(500, Math.max(20, Math.round(patch.scanMaxSessions)));
		if (typeof patch.peakMultiplier === "number") next.peakMultiplier = Math.min(10, Math.max(1, patch.peakMultiplier));
		if (typeof patch.peakWindows === "string") next.peakWindows = patch.peakWindows.slice(0, 80);
		if (patch.priceFlash !== void 0) next.priceFlash = normalizePriceRule(patch.priceFlash);
		if (patch.pricePro !== void 0) next.pricePro = normalizePriceRule(patch.pricePro);
		if (typeof patch.voice === "boolean") next.voice = patch.voice;
		if (typeof patch.apiKey === "string") {
			if (patch.apiKey === "__clear__") next.apiKey = "";
			else if (patch.apiKey.trim() !== "") next.apiKey = patch.apiKey.trim();
		}
		const windowsChanged = next.peakWindows !== this.settings.peakWindows;
		const keyChanged = next.apiKey !== this.settings.apiKey;
		const modeChanged = next.balanceMode !== this.settings.balanceMode;
		const homeChanged = next.dshHome !== this.settings.dshHome || next.scanMaxSessions !== this.settings.scanMaxSessions;
		this.settings = next;
		if (modeChanged) this.balance = emptyBalance(next.balanceMode === "manual" ? "手动模式未填写 DeepSeek API Key" : "正在自动获取余额…");
		this.save();
		this.touch();
		if (keyChanged || modeChanged) this.refreshBalance(true);
		if (windowsChanged || homeChanged) this.scanTodayUsage(true);
	}
	/** 新建一条手动提醒；也供提醒计划 UI 使用。 */
	addReminder(input) {
		const text = typeof input.text === "string" ? input.text.trim().slice(0, 80) : "";
		const at = Number(input.at);
		if (!text || !Number.isFinite(at)) return null;
		return this.createReminder({
			text,
			at,
			source: "manual",
			repeat: input.repeat ?? "once",
			weekdays: Array.isArray(input.weekdays) ? input.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6) : void 0,
			intervalMinutes: Number.isFinite(Number(input.intervalMinutes)) && Number(input.intervalMinutes) > 0 ? Math.round(Number(input.intervalMinutes)) : void 0
		});
	}
	/** 修改提醒的文字、时间、重复规则或启停。 */
	updateReminder(id, patch) {
		const reminder = this.reminders.find((item) => item.id === id);
		if (!reminder) return null;
		if (typeof patch.text === "string" && patch.text.trim() !== "") reminder.text = patch.text.trim().slice(0, 80);
		if (Number.isFinite(Number(patch.at))) {
			reminder.at = Number(patch.at);
			reminder.firedAt = void 0;
			reminder.status = "pending";
		}
		if (patch.repeat === "once" || patch.repeat === "daily" || patch.repeat === "weekly" || patch.repeat === "weekdays" || patch.repeat === "interval") reminder.repeat = patch.repeat;
		if (Array.isArray(patch.weekdays)) reminder.weekdays = patch.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
		if (Number.isFinite(Number(patch.intervalMinutes)) && Number(patch.intervalMinutes) > 0) reminder.intervalMinutes = Math.round(Number(patch.intervalMinutes));
		if (typeof patch.enabled === "boolean") {
			reminder.enabled = patch.enabled;
			if (patch.enabled && reminder.status !== "pending") {
				reminder.status = "pending";
				reminder.firedAt = void 0;
			}
		}
		this.save();
		this.touch();
		return reminder;
	}
	removeReminder(id) {
		const index = this.reminders.findIndex((item) => item.id === id);
		if (index < 0) return false;
		this.reminders.splice(index, 1);
		this.save();
		this.touch();
		return true;
	}
	getPort() {
		return this.settings.port;
	}
	/** 本地桥实际监听端口；首选端口被占自动回退后同步到快照，客户端可直接探测到。 */
	setPort(port) {
		if (!Number.isInteger(port) || port <= 0 || port > 65535 || port === this.settings.port) return;
		this.settings.port = port;
		this.save();
		this.touch();
	}
	/** 浏览器半边的手动刷新入口。 */
	refreshBillingNow() {
		this.refreshBalance(true);
	}
	/** 手动重扫今日跨会话用量。 */
	rescanTodayNow() {
		this.scanTodayUsage(true);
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
		const sorted = [...this.reminders].sort((a, b) => {
			const active = Number(b.enabled) - Number(a.enabled);
			if (active !== 0) return active;
			if (a.status !== b.status) return a.status === "pending" ? -1 : 1;
			return a.at - b.at;
		});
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
			reminders: sorted.slice(0, 100),
			counts: {
				pending: this.reminders.filter((item) => item.status === "pending" && item.enabled).length,
				detected: this.reading.filter((item) => !item.applied).length
			},
			settings: {
				...this.settings,
				apiKey: ""
			},
			reading: this.reading.slice(0, 20),
			tea: drinkSuggestion(/* @__PURE__ */ new Date(), this.weather),
			billing: this.billingSnapshot(),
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
