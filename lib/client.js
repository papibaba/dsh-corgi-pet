window.__ModuleLoader__.load({
	id: "dsh-corgi-pet",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		// \0rolldown/runtime.js
		var __create = Object.create;
		var __defProp = Object.defineProperty;
		var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
		var __getOwnPropNames = Object.getOwnPropertyNames;
		var __getProtoOf = Object.getPrototypeOf;
		var __hasOwnProp = Object.prototype.hasOwnProperty;
		var __copyProps = (to, from, except, desc) => {
			if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
				key = keys[i];
				if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
					get: ((k) => from[k]).bind(null, key),
					enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
				});
			}
			return to;
		};
		var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", {
			value: mod,
			enumerable: true
		}) : target, mod));
		let react = require("react");
		react = __toESM(react, 1);
		let react_jsx_runtime = require("react/jsx-runtime");
		// src/pricing.ts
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
		// src/client/api.ts
		const BASE_KEY = "dsh-corgi-pet:base";
		const PORT_RANGE = [
			43110,
			43111,
			43112,
			43113,
			43114,
			43115,
			43116,
			43117,
			43118,
			43119
		];
		function normalize(input) {
			const trimmed = input.trim().replace(/\/+$/, "");
			if (!trimmed) return "http://127.0.0.1:43110";
			return /^https?:\/\//.test(trimmed) ? trimmed : `http://127.0.0.1:${trimmed}`;
		}
		let base = normalize(typeof localStorage !== "undefined" && localStorage.getItem(BASE_KEY) || "http://127.0.0.1:43110");
		function getBase() {
			return base;
		}
		function setBase(input) {
			base = normalize(input);
			try {
				localStorage.setItem(BASE_KEY, base);
			} catch {}
			return base;
		}
		async function request(path, init) {
			const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
			const timer = controller ? setTimeout(() => controller.abort(), 1600) : null;
			try {
				return await fetch(`${base}${path}`, {
					...init,
					signal: controller?.signal,
					headers: {
						"content-type": "application/json",
						...init?.headers || {}
					}
				});
			} catch {
				return null;
			} finally {
				if (timer) clearTimeout(timer);
			}
		}
		/** 探测可用的本地桥；成功就把 base 固定下来。 */
		async function probe() {
			const candidates = [base, ...PORT_RANGE.map((port) => `http://127.0.0.1:${port}`)];
			for (const candidate of candidates) {
				const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
				const timer = controller ? setTimeout(() => controller.abort(), 900) : null;
				try {
					if ((await fetch(`${candidate}/health`, { signal: controller?.signal })).ok) {
						base = candidate;
						try {
							localStorage.setItem(BASE_KEY, base);
						} catch {}
						return true;
					}
				} catch {} finally {
					if (timer) clearTimeout(timer);
				}
			}
			return false;
		}
		async function getState() {
			const res = await request("/state");
			if (!res?.ok) return null;
			try {
				return await res.json();
			} catch {
				return null;
			}
		}
		async function sendAction(bubbleId, action, value) {
			await request("/action", {
				method: "POST",
				body: JSON.stringify({
					bubbleId,
					action,
					value
				})
			});
		}
		async function sendSettings(patch) {
			const res = await request("/settings", {
				method: "POST",
				body: JSON.stringify(patch)
			});
			if (!res?.ok) return null;
			try {
				return (await res.json()).settings;
			} catch {
				return null;
			}
		}
		async function refreshBilling() {
			await request("/billing/refresh", {
				method: "POST",
				body: "{}"
			});
		}
		async function rescanToday() {
			await request("/billing/rescan", {
				method: "POST",
				body: "{}"
			});
		}
		async function addReminder(input) {
			const res = await request("/reminders", {
				method: "POST",
				body: JSON.stringify(input)
			});
			if (!res?.ok) return false;
			try {
				return Boolean((await res.json()).ok);
			} catch {
				return false;
			}
		}
		async function updateReminder(id, patch) {
			const res = await request("/reminders/update", {
				method: "POST",
				body: JSON.stringify({
					id,
					...patch
				})
			});
			if (!res?.ok) return false;
			try {
				return Boolean((await res.json()).ok);
			} catch {
				return false;
			}
		}
		async function deleteReminder(id) {
			const res = await request("/reminders/delete", {
				method: "POST",
				body: JSON.stringify({ id })
			});
			if (!res?.ok) return false;
			try {
				return Boolean((await res.json()).ok);
			} catch {
				return false;
			}
		}
		function assetUrl(name) {
			return `${base}/assets/${name}`;
		}
		// src/client/pet.tsx
		/** 悬浮在 dsh Web UI 上的桌宠本体。 */
		const VIEW_FILE = {
			front: "pet-front.webp",
			side: "pet-side.webp",
			back: "pet-back.webp",
			stand: "pet-stand.webp",
			belly: "pet-belly.webp"
		};
		const GREETINGS = [
			"嗯？",
			"在。",
			"我在这儿呢。",
			"你摸到我了。"
		];
		const BELLY_LINES = ["肚皮只给你看。", "别挠，痒。"];
		const ACTION_LINES = {
			butterfly: ["有蝴蝶！", "你看，它飞过来了。"],
			chase: ["追一下。", "跑起来！"],
			drink: ["去喝口水。", "水杯呢？"],
			jump: ["嘿！", "跳一下。"],
			lie: ["趴一会儿。", "陪我躺会儿。"],
			roll: ["打个滚。", "肚皮给你看。"],
			sigh: ["唉——", "没什么，就是叹口气。"],
			sleep: ["眯一会儿。", "有点困了。"],
			spin: ["转一圈。", "看好了。"]
		};
		/** 和独立版对齐：随机动作池包含九个片段；enter 只在入场时播。 */
		const ACTIONS = [
			"butterfly",
			"chase",
			"drink",
			"jump",
			"lie",
			"roll",
			"sigh",
			"sleep",
			"spin"
		];
		/** 独立版 engine.js 里的文本 → 动作规则，提醒和识别气泡共用。 */
		const ANIM_RULES = [
			{
				re: /(睡|休息|躺|累|困|放松|摸鱼|午休)/,
				anim: "sleep"
			},
			{
				re: /(喝水|喝点水|接水|接杯水|倒水|水杯|茶水|咖啡|牛奶)/,
				anim: "drink"
			},
			{
				re: /(久坐|坐了|坐久|坐着|追球)/,
				anim: "chase"
			},
			{
				re: /(运动|起来|站|走|活动|伸展|肩颈|眼睛|起身)/,
				anim: "jump"
			},
			{
				re: /(吃|饭|水果|零食)/,
				anim: "spin"
			},
			{
				re: /(开心|好耶|棒|顺利|完成|成功|厉害|恭喜)/,
				anim: "spin"
			},
			{
				re: /(别忘|注意|小心|尽快|马上|截止|重要|记得)/,
				anim: "sigh"
			},
			{
				re: /(摸摸|抱抱|可爱|喜欢|亲亲)/,
				anim: "roll"
			}
		];
		function animForText(text) {
			const value = String(text || "");
			for (const rule of ANIM_RULES) if (rule.re.test(value)) return rule.anim;
			return "butterfly";
		}
		function animForBubble(bubble) {
			if (bubble.kind === "reminder" || bubble.kind === "detected") return animForText(bubble.text);
			if (bubble.kind === "confirm") return "butterfly";
			return "butterfly";
		}
		const POS_KEY = "dsh-corgi-pet:pos";
		const AUTO_BACK_MS = 3e4;
		const WEEKDAYS = [
			"日",
			"一",
			"二",
			"三",
			"四",
			"五",
			"六"
		];
		/** 设置弹窗的四个 tab；数据与隐私单独一页，改设置时不用一直往下滚。 */
		const SETTINGS_TABS = [
			{
				id: "general",
				label: "通用"
			},
			{
				id: "harness",
				label: "Harness"
			},
			{
				id: "reminders",
				label: "提醒"
			},
			{
				id: "data",
				label: "数据与隐私"
			}
		];
		function pick(lines) {
			return lines[Math.floor(Math.random() * lines.length)];
		}
		function clampPos(pos) {
			const maxX = Math.max(0, window.innerWidth - 160);
			const maxY = Math.max(0, window.innerHeight - 220);
			return {
				x: Math.min(Math.max(0, pos.x), maxX),
				y: Math.min(Math.max(0, pos.y), maxY)
			};
		}
		function loadPos() {
			try {
				const raw = localStorage.getItem(POS_KEY);
				if (!raw) return null;
				const parsed = JSON.parse(raw);
				if (typeof parsed.x === "number" && typeof parsed.y === "number") {
					if (parsed.x < 240 || parsed.x > window.innerWidth - 190 || parsed.y > window.innerHeight - 200) return null;
					return clampPos({
						x: parsed.x,
						y: parsed.y
					});
				}
			} catch {}
			return null;
		}
		function toLocalInput(ms) {
			const date = new Date(ms);
			const pad = (value) => String(value).padStart(2, "0");
			return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
		}
		function formatReminder(item) {
			return `${new Date(item.at).toLocaleString("zh-CN", {
				month: "2-digit",
				day: "2-digit",
				hour: "2-digit",
				minute: "2-digit"
			})} · ${item.repeat === "daily" ? "每天" : item.repeat === "weekdays" ? "工作日" : item.repeat === "weekly" ? `每周${(item.weekdays?.length ? item.weekdays : [new Date(item.at).getDay()]).slice().sort((a, b) => a - b).map((day) => WEEKDAYS[day]).join("、")}` : item.repeat === "interval" ? `每 ${item.intervalMinutes || 60} 分钟` : "一次"}${item.enabled ? "" : " · 已停用"}`;
		}
		/** 复制失败时的兜底：老浏览器没有 clipboard API 也能用。 */
		function copyToClipboard(text) {
			try {
				if (navigator.clipboard?.writeText) {
					navigator.clipboard.writeText(text);
					return;
				}
			} catch {}
			try {
				const area = document.createElement("textarea");
				area.value = text;
				area.style.position = "fixed";
				area.style.opacity = "0";
				document.body.appendChild(area);
				area.select();
				document.execCommand("copy");
				document.body.removeChild(area);
			} catch {}
		}
		function PetOverlay() {
			const [snap, setSnap] = react.default.useState(null);
			const [connected, setConnected] = react.default.useState(false);
			const [view, setView] = react.default.useState("front");
			const [tilt, setTilt] = react.default.useState("");
			const [fx, setFx] = react.default.useState(null);
			const [blinking, setBlinking] = react.default.useState(false);
			const [dragging, setDragging] = react.default.useState(false);
			const [hover, setHover] = react.default.useState(false);
			const [turnPose, setTurnPose] = react.default.useState(null);
			const [clips, setClips] = react.default.useState({});
			const [scripted, setScripted] = react.default.useState(null);
			const [videoFailed, setVideoFailed] = react.default.useState({});
			const [manifestBase, setManifestBase] = react.default.useState(() => getBase());
			const [pos, setPos] = react.default.useState(() => loadPos());
			const [panel, setPanel] = react.default.useState(false);
			const [settingsTab, setSettingsTab] = react.default.useState("general");
			const [greeting, setGreeting] = react.default.useState(null);
			const [dismissed, setDismissed] = react.default.useState(null);
			const [editValue, setEditValue] = react.default.useState("");
			const [portInput, setPortInput] = react.default.useState(() => getBase());
			const [apiKeyInput, setApiKeyInput] = react.default.useState("");
			const [reminderText, setReminderText] = react.default.useState("");
			const [reminderAt, setReminderAt] = react.default.useState(() => toLocalInput(Date.now() + 36e5));
			const [reminderRepeat, setReminderRepeat] = react.default.useState("once");
			const [reminderWeekdays, setReminderWeekdays] = react.default.useState(() => [(/* @__PURE__ */ new Date()).getDay()]);
			const [reminderInterval, setReminderInterval] = react.default.useState(60);
			const [editingReminder, setEditingReminder] = react.default.useState(null);
			const prevAgent = react.default.useRef("idle");
			const rootRef = react.default.useRef(null);
			const petRef = react.default.useRef(null);
			const lastActive = react.default.useRef(Date.now());
			const dragRef = react.default.useRef({
				active: false,
				moved: false,
				sx: 0,
				sy: 0,
				ox: 0,
				oy: 0,
				x: 0,
				y: 0
			});
			const pressRef = react.default.useRef({
				long: false,
				count: 0,
				timer: null,
				longTimer: null
			});
			const fxRef = react.default.useRef(null);
			const fxSeq = react.default.useRef(0);
			const blinkRef = react.default.useRef(null);
			const greetRef = react.default.useRef(null);
			const hoverRef = react.default.useRef(null);
			const turning = react.default.useRef(false);
			const turnTimers = react.default.useRef([]);
			const clipSeq = react.default.useRef(0);
			const lastClip = react.default.useRef("");
			const quietRef = react.default.useRef(false);
			const enteredRef = react.default.useRef(false);
			const wasQuietRef = react.default.useRef(false);
			const scriptedRef = react.default.useRef(null);
			react.default.useEffect(() => {
				scriptedRef.current = scripted;
			}, [scripted]);
			const playFx = react.default.useCallback((name, ms) => {
				if (fxRef.current) clearTimeout(fxRef.current);
				const token = ++fxSeq.current;
				setFx(null);
				requestAnimationFrame(() => {
					if (token !== fxSeq.current) return;
					setFx({
						name,
						key: token
					});
					fxRef.current = setTimeout(() => setFx(null), ms);
				});
			}, []);
			const touch = react.default.useCallback(() => {
				lastActive.current = Date.now();
				setView((value) => value === "back" ? "front" : value);
			}, []);
			/**
			* 原地转圈：不是把整张图转 360°，而是让狗按正面→侧面→背面→另一侧→正面
			* 依次换姿势，同时沿一个小圆走位并轻微缩小，读起来才是身体在转。
			*/
			const spinInPlace = react.default.useCallback((stepMs = 260, after) => {
				if (turning.current) return;
				turning.current = true;
				for (const timer of turnTimers.current) clearTimeout(timer);
				turnTimers.current = [];
				const dir = Math.random() > .5 ? 1 : -1;
				setView("front");
				setTurnPose({
					dx: 0,
					mirror: false,
					scale: .96
				});
				const steps = [
					{
						view: "side",
						dx: dir * 5,
						mirror: dir < 0,
						scale: .97
					},
					{
						view: "back",
						dx: dir * 2,
						mirror: false,
						scale: .95
					},
					{
						view: "side",
						dx: -dir * 5,
						mirror: dir > 0,
						scale: .97
					},
					{
						view: "front",
						dx: 0,
						mirror: false,
						scale: 1
					}
				];
				steps.forEach((step, index) => {
					turnTimers.current.push(setTimeout(() => {
						setView(step.view);
						setTurnPose({
							dx: step.dx,
							mirror: step.mirror,
							scale: step.scale
						});
					}, stepMs * (index + 1)));
				});
				turnTimers.current.push(setTimeout(() => {
					turning.current = false;
					setTurnPose(null);
					setView("front");
					if (after) after();
					else playFx("land", 700);
				}, stepMs * steps.length + 140));
			}, [playFx]);
			/** 播放 pngseq_clean 的动作片段；没有素材时返回 false，回退到旧的 CSS 动作。 */
			const playClip = react.default.useCallback((name, loop = false) => {
				if (!clips[name]) return false;
				clipSeq.current += 1;
				setScripted({
					name,
					seq: clipSeq.current,
					loop
				});
				return true;
			}, [clips]);
			react.default.useEffect(() => {
				let alive = true;
				const pull = async () => {
					const next = await getState();
					if (!alive) return;
					if (next) {
						setConnected(true);
						setSnap(next);
					} else setConnected(false);
				};
				probe().then((ok) => {
					if (!alive || !ok) return;
					sendAction(void 0, "brief", "auto");
					pull();
				});
				const timer = setInterval(() => {
					pull();
				}, 1e3);
				return () => {
					alive = false;
					clearInterval(timer);
				};
			}, []);
			react.default.useEffect(() => {
				for (const file of Object.values(VIEW_FILE)) {
					const image = new Image();
					image.src = assetUrl(file);
				}
			}, []);
			react.default.useEffect(() => {
				const onResize = () => setPos((value) => value ? clampPos(value) : value);
				window.addEventListener("resize", onResize);
				return () => window.removeEventListener("resize", onResize);
			}, []);
			const agent = snap?.agent.state ?? "idle";
			const bubble = snap?.bubble && snap.bubble.id !== dismissed ? snap.bubble : null;
			const bubbleId = bubble?.id;
			react.default.useEffect(() => {
				if (agent === prevAgent.current) return;
				prevAgent.current = agent;
				touch();
				switch (agent) {
					case "tool":
						if (!playClip("spin")) setView("stand");
						break;
					case "thinking":
						setView("front");
						if (!playClip("sigh")) playFx("nod", 1200);
						break;
					case "waiting":
						setView("front");
						if (!playClip("butterfly")) playFx("paw", 1500);
						break;
					case "done":
						setView("front");
						if (!playClip("jump")) {
							playFx("hop", 950);
							window.setTimeout(() => playFx("wag", 1200), 900);
						}
						break;
					case "error":
						setView("front");
						if (!playClip("sigh")) playFx("sad", 2200);
						break;
					default: setView("front");
				}
			}, [
				agent,
				playClip,
				playFx,
				touch
			]);
			react.default.useEffect(() => {
				if (!bubble) return;
				touch();
				setView("front");
				setGreeting(null);
				if (bubble.kind === "reminder" || bubble.kind === "detected" || bubble.kind === "confirm") {
					const anim = animForBubble(bubble);
					if (!playClip(anim)) playFx("call", 2100);
				} else if (bubble.kind === "done") {
					if (!playClip("jump")) playFx("hop", 950);
				} else if (bubble.kind === "task") {
					if (!playClip("jump")) playFx("hop", 950);
				} else if (bubble.kind === "error") {
					if (!playClip("sigh")) playFx("sad", 2200);
				} else if (!quietRef.current) playFx("nod", 1e3);
			}, [
				bubbleId,
				bubble?.kind,
				playClip,
				playFx,
				touch
			]);
			react.default.useEffect(() => {
				let alive = true;
				let timer = null;
				const loop = () => {
					timer = setTimeout(() => {
						if (!alive) return;
						if (view === "front" && !bubble && !panel) {
							setBlinking(true);
							if (blinkRef.current) clearTimeout(blinkRef.current);
							blinkRef.current = setTimeout(() => setBlinking(false), 150);
						}
						loop();
					}, 3e3 + Math.random() * 3500);
				};
				loop();
				return () => {
					alive = false;
					if (timer) clearTimeout(timer);
				};
			}, [
				view,
				bubbleId,
				panel
			]);
			react.default.useEffect(() => {
				if (agent !== "idle" || bubble || panel || view === "back") return void 0;
				const timer = setInterval(() => {
					setTilt(Math.random() > .5 ? "l" : "r");
					window.setTimeout(() => setTilt(""), 1800);
				}, 9e3);
				return () => clearInterval(timer);
			}, [
				agent,
				bubbleId,
				panel,
				view
			]);
			react.default.useEffect(() => {
				const timer = setInterval(() => {
					if (agent !== "idle" || bubble || panel || dragging) return;
					if (view === "back") return;
					if (Date.now() - lastActive.current > AUTO_BACK_MS) setView("back");
				}, 4e3);
				return () => clearInterval(timer);
			}, [
				agent,
				bubbleId,
				panel,
				dragging,
				view
			]);
			react.default.useEffect(() => {
				if (agent !== "tool") return void 0;
				const timer = setInterval(() => {
					if (fx || dragging) return;
					spinInPlace(200, () => setView("stand"));
				}, 7e3);
				return () => clearInterval(timer);
			}, [
				agent,
				fx,
				dragging,
				spinInPlace
			]);
			react.default.useEffect(() => {
				let raf = 0;
				const onMove = (event) => {
					const node = rootRef.current;
					const pet = petRef.current;
					if (!node || !pet) return;
					const rect = pet.getBoundingClientRect();
					const cx = rect.left + rect.width / 2;
					const cy = rect.top + rect.height / 2;
					const nx = Math.max(-1, Math.min(1, (event.clientX - cx) / 240));
					const ny = Math.max(-1, Math.min(1, (event.clientY - cy) / 240));
					cancelAnimationFrame(raf);
					raf = requestAnimationFrame(() => {
						node.style.setProperty("--look-x", `${(nx * 5).toFixed(2)}px`);
						node.style.setProperty("--look-y", `${(ny * 3).toFixed(2)}px`);
						node.dataset.near = Math.hypot(event.clientX - cx, event.clientY - cy) < 130 ? "1" : "0";
					});
				};
				const reset = () => {
					const node = rootRef.current;
					if (!node) return;
					node.style.setProperty("--look-x", "0px");
					node.style.setProperty("--look-y", "0px");
					node.dataset.near = "0";
				};
				window.addEventListener("pointermove", onMove, { passive: true });
				window.addEventListener("blur", reset);
				return () => {
					cancelAnimationFrame(raf);
					window.removeEventListener("pointermove", onMove);
					window.removeEventListener("blur", reset);
				};
			}, []);
			react.default.useEffect(() => {
				if (bubble?.kind === "edit" && bubble.candidate) setEditValue(toLocalInput(bubble.candidate.at));
			}, [bubble?.id, bubble?.kind]);
			const showGreeting = (line) => {
				if (greetRef.current) clearTimeout(greetRef.current);
				setGreeting(line);
				greetRef.current = setTimeout(() => setGreeting(null), 2400);
			};
			/** 单击 / 回车：随机播一个动作片段，配一句对应台词。 */
			const randomAction = () => {
				touch();
				setView("front");
				if (quietRef.current) return;
				const names = ACTIONS.filter((name) => clips[name] && name !== lastClip.current);
				const name = names[Math.floor(Math.random() * names.length)] ?? ACTIONS[0];
				lastClip.current = name;
				playClip(name);
				if (!bubble) showGreeting(pick(ACTION_LINES[name] || GREETINGS));
			};
			const greet = () => {
				randomAction();
			};
			const showHover = () => {
				if (hoverRef.current) clearTimeout(hoverRef.current);
				setHover(true);
			};
			const hideHover = () => {
				if (hoverRef.current) clearTimeout(hoverRef.current);
				hoverRef.current = setTimeout(() => setHover(false), 180);
			};
			const quickPat = () => {
				touch();
				setView("front");
				if (!playClip("roll")) {
					playFx("pat", 950);
					window.setTimeout(() => playFx("wag", 1200), 850);
				}
				if (!bubble) showGreeting(pick(ACTION_LINES.roll || GREETINGS));
			};
			const quickSpin = () => {
				touch();
				if (!playClip("spin")) spinInPlace();
			};
			const quickWater = () => {
				touch();
				sendAction(void 0, "quick-water");
			};
			const quickSit = () => {
				touch();
				sendAction(void 0, "quick-sit");
			};
			const quickQuiet = () => {
				touch();
				if (!playClip("sleep", true)) playClip("lie");
				sendAction(void 0, "quick-quiet");
			};
			const onPointerDown = (event) => {
				const rect = rootRef.current?.getBoundingClientRect();
				if (!rect) return;
				event.stopPropagation();
				dragRef.current = {
					active: true,
					moved: false,
					sx: event.clientX,
					sy: event.clientY,
					ox: rect.left,
					oy: rect.top,
					x: rect.left,
					y: rect.top
				};
				const press = pressRef.current;
				press.long = false;
				if (press.longTimer) clearTimeout(press.longTimer);
				press.longTimer = setTimeout(() => {
					press.long = true;
					touch();
					if (!playClip("lie")) {
						setView("belly");
						playFx("wag", 1200);
						window.setTimeout(() => setView((value) => value === "belly" ? "front" : value), 1800);
					}
					if (!bubble) showGreeting(pick(BELLY_LINES));
				}, 650);
				event.currentTarget.setPointerCapture?.(event.pointerId);
			};
			const onPointerMove = (event) => {
				const drag = dragRef.current;
				if (!drag.active) return;
				const dx = event.clientX - drag.sx;
				const dy = event.clientY - drag.sy;
				if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
				if (!drag.moved) {
					drag.moved = true;
					setDragging(true);
					setFx(null);
					if (pressRef.current.longTimer) clearTimeout(pressRef.current.longTimer);
					pressRef.current.long = false;
				}
				const width = rootRef.current?.offsetWidth ?? 300;
				const height = rootRef.current?.offsetHeight ?? 320;
				const x = Math.min(Math.max(0, drag.ox + dx), Math.max(0, window.innerWidth - width * .65));
				const y = Math.min(Math.max(0, drag.oy + dy), Math.max(0, window.innerHeight - height * .95));
				drag.x = x;
				drag.y = y;
				setPos({
					x,
					y
				});
			};
			const onPointerUp = () => {
				const drag = dragRef.current;
				if (!drag.active) return;
				drag.active = false;
				const press = pressRef.current;
				if (press.longTimer) clearTimeout(press.longTimer);
				setDragging(false);
				if (drag.moved) {
					playFx("land", 700);
					try {
						localStorage.setItem(POS_KEY, JSON.stringify({
							x: drag.x,
							y: drag.y
						}));
					} catch {}
					touch();
					return;
				}
				if (press.long) return;
				handleClick();
			};
			const onPointerCancel = () => {
				const drag = dragRef.current;
				drag.active = false;
				setDragging(false);
				if (pressRef.current.longTimer) clearTimeout(pressRef.current.longTimer);
				pressRef.current.long = false;
			};
			const handleClick = () => {
				touch();
				const press = pressRef.current;
				press.count += 1;
				if (press.timer) clearTimeout(press.timer);
				if (press.count >= 3) {
					press.count = 0;
					press.timer = null;
					setView("back");
					playFx("angry", 1150);
					if (!bubble) showGreeting("哼。");
					window.setTimeout(() => setView((value) => value === "back" ? "front" : value), 2200);
					return;
				}
				if (press.count === 2) {
					press.timer = setTimeout(() => {
						press.count = 0;
						press.timer = null;
					}, 700);
					if (!playClip("spin")) spinInPlace();
					return;
				}
				press.timer = setTimeout(() => {
					press.count = 0;
					press.timer = null;
					randomAction();
				}, 260);
			};
			const runAction = async (action) => {
				if (!bubble) return;
				if (action.id === "copy" || action.id === "copy-error") {
					copyToClipboard(bubble.copyText || bubble.text);
					showGreeting("复制好了。");
					return;
				}
				if (action.id === "confirm-edit") {
					const parsed = editValue ? new Date(editValue).getTime() : bubble.candidate?.at;
					await sendAction(bubble.id, "confirm-edit", Number.isFinite(parsed) ? new Date(parsed).toISOString() : void 0);
				} else await sendAction(bubble.id, action.id);
				setDismissed(bubble.id);
			};
			const update = async (patch) => {
				const next = await sendSettings(patch);
				if (next && snap) setSnap({
					...snap,
					settings: next
				});
			};
			const reload = async () => {
				const next = await getState();
				if (next) {
					setConnected(true);
					setSnap(next);
				}
			};
			const resetReminderForm = () => {
				setEditingReminder(null);
				setReminderText("");
				setReminderAt(toLocalInput(Date.now() + 36e5));
				setReminderRepeat("once");
				setReminderWeekdays([(/* @__PURE__ */ new Date()).getDay()]);
				setReminderInterval(60);
			};
			const startEditReminder = (item) => {
				setEditingReminder(item.id);
				setReminderText(item.text);
				setReminderAt(toLocalInput(item.at));
				setReminderRepeat(item.repeat);
				setReminderWeekdays(item.weekdays?.length ? item.weekdays : [new Date(item.at).getDay()]);
				setReminderInterval(item.intervalMinutes || 60);
			};
			const toggleWeekday = (day) => {
				setReminderWeekdays((prev) => prev.includes(day) ? prev.filter((value) => value !== day) : [...prev, day].sort((a, b) => a - b));
			};
			const submitReminder = async () => {
				const text = reminderText.trim();
				const at = new Date(reminderAt).getTime();
				if (!text || !Number.isFinite(at)) return;
				const payload = {
					text,
					at,
					repeat: reminderRepeat,
					weekdays: reminderRepeat === "weekly" ? reminderWeekdays.length ? reminderWeekdays : [new Date(at).getDay()] : void 0,
					intervalMinutes: reminderRepeat === "interval" ? reminderInterval : void 0
				};
				if (editingReminder) await updateReminder(editingReminder, payload);
				else await addReminder(payload);
				resetReminderForm();
				await reload();
			};
			const toggleReminder = async (item) => {
				await updateReminder(item.id, { enabled: !item.enabled });
				await reload();
			};
			const removeReminderById = async (id) => {
				await deleteReminder(id);
				if (editingReminder === id) resetReminderForm();
				await reload();
			};
			const saveApiKey = async () => {
				const key = apiKeyInput.trim();
				if (!key) return;
				await update({ apiKey: key });
				setApiKeyInput("");
			};
			const clearApiKey = async () => {
				await update({ apiKey: "__clear__" });
				setApiKeyInput("");
			};
			const changePrice = (kind, key, raw) => {
				const next = {
					...(kind === "flash" ? settings?.priceFlash : settings?.pricePro) || {},
					[key]: raw === "" ? void 0 : Number(raw)
				};
				update(kind === "flash" ? { priceFlash: next } : { pricePro: next });
			};
			const reconnect = async () => {
				setBase(portInput);
				setManifestBase(portInput);
				await probe();
				const next = await getState();
				if (next) {
					setConnected(true);
					setSnap(next);
				}
			};
			const settings = snap?.settings;
			const billing = snap?.billing;
			const showSettings = panel === "settings" && settings;
			const showBilling = panel === "billing" && billing;
			const quiet = Boolean(settings && settings.quietUntil > Date.now());
			const quietMinutes = Math.max(1, Math.round(settings?.quietMinutes || 60));
			quietRef.current = quiet;
			react.default.useEffect(() => {
				let alive = true;
				fetch(`${manifestBase}/anim/manifest.json`).then((response) => response.ok ? response.json() : {}).then((data) => {
					if (alive && data && typeof data === "object") setClips(data);
				}).catch(() => void 0);
				return () => {
					alive = false;
				};
			}, [manifestBase]);
			react.default.useEffect(() => {
				if (!clips.enter || enteredRef.current) return;
				enteredRef.current = true;
				if (quietRef.current) playClip("sleep", true);
				else playClip("enter");
			}, [clips.enter, playClip]);
			react.default.useEffect(() => {
				if (quiet) {
					wasQuietRef.current = true;
					playClip("sleep", true);
					return;
				}
				if (!wasQuietRef.current) return;
				wasQuietRef.current = false;
				if (scriptedRef.current?.name === "sleep" && scriptedRef.current.loop) setScripted(null);
				randomAction();
			}, [quiet, playClip]);
			const onClipEnded = react.default.useCallback(() => {
				setScripted(null);
				if (quietRef.current) playClip("sleep", true);
			}, [playClip]);
			const hasBubble = Boolean(bubble);
			react.default.useEffect(() => {
				const minutes = settings?.actionIntervalMinutes ?? 5;
				if (!minutes) return;
				const timer = window.setInterval(() => {
					if (hasBubble || panel || dragging || quiet) return;
					const pool = ACTIONS.filter((name) => clips[name]).filter((name) => name !== lastClip.current);
					const name = pool[Math.floor(Math.random() * pool.length)];
					if (!name) return;
					lastClip.current = name;
					playClip(name);
				}, minutes * 6e4);
				return () => window.clearInterval(timer);
			}, [
				settings?.actionIntervalMinutes,
				clips,
				hasBubble,
				panel,
				dragging,
				quiet,
				playClip
			]);
			const clipName = scripted && clips[scripted.name] && !videoFailed[scripted.name] ? scripted.name : null;
			const clip = clipName && view === "front" && !turnPose ? clips[clipName] : null;
			const style = pos ? {
				left: `${pos.x}px`,
				top: `${pos.y}px`
			} : {
				left: `${Math.max(260, window.innerWidth - 330)}px`,
				bottom: "190px"
			};
			const text = greeting || bubble?.text;
			const actions = greeting ? [] : bubble?.actions ?? [];
			const kind = greeting ? "greeting" : bubble?.kind;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				ref: rootRef,
				className: "dshc-root",
				style,
				"data-connected": connected ? "1" : "0",
				"data-view": view,
				"data-tilt": tilt,
				"data-alert": agent === "thinking" || agent === "waiting" ? "1" : "0",
				"data-sad": agent === "error" ? "1" : "0",
				"data-fx": fx?.name ?? "",
				"data-dragging": dragging ? "1" : "0",
				"data-walk": agent === "tool" && !fx && !dragging && view === "stand" ? "1" : "0",
				"data-breathe": agent === "idle" && !greeting && !scripted ? "1" : "0",
				"data-panel": panel || "",
				children: [
					text ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: `dshc-bubble${kind === "greeting" ? "" : " dshc-fade"}`,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-who",
								children: ["嗨皮", /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: connected ? agentLabel(agent) : "未连接本地服务" })]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "dshc-text",
								children: text
							}),
							!greeting && bubble?.meta ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dshc-meta",
								children: bubble.meta
							}) : null,
							bubble?.kind === "edit" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dshc-edit",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									type: "datetime-local",
									value: editValue,
									onChange: (event) => setEditValue(event.target.value)
								})
							}) : null,
							actions.length ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dshc-acts",
								children: actions.map((action) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: `dshc-btn${action.primary ? " primary" : ""}`,
									onClick: () => void runAction(action),
									children: action.label
								}, action.id))
							}) : null,
							!greeting ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "dshc-close",
								"aria-label": "收起",
								onClick: () => {
									if (bubble) {
										setDismissed(bubble.id);
										sendAction(bubble.id, "later");
									}
								},
								children: "×"
							}) : null
						]
					}) : null,
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dshc-stage",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "dshc-ground" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								ref: petRef,
								className: "dshc-pet",
								onPointerDown,
								onPointerMove,
								onPointerUp,
								onPointerCancel,
								onPointerEnter: showHover,
								onPointerLeave: hideHover,
								onFocus: showHover,
								onBlur: hideHover,
								role: "button",
								tabIndex: 0,
								"aria-label": "嗨皮",
								onKeyDown: (event) => {
									if (event.key === "Enter" || event.key === " ") greet();
								},
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dshc-idle",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dshc-tilt",
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-look",
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dshc-turn",
												style: turnPose ? { transform: `translateX(${turnPose.dx}px) scaleX(${turnPose.mirror ? -1 : 1}) scale(${turnPose.scale})` } : void 0,
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dshc-imgwrap",
													"data-puppet": !clip && view === "front" ? "1" : void 0,
													children: clip && clipName && scripted ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("video", {
														className: "dshc-video",
														src: `${manifestBase}/anim/${clip.file}`,
														autoPlay: true,
														loop: Boolean(scripted.loop),
														muted: true,
														playsInline: true,
														onEnded: onClipEnded,
														onError: () => {
															setVideoFailed((prev) => ({
																...prev,
																[clipName]: true
															}));
															setScripted(null);
														}
													}, `${clipName}-${scripted.seq}`) : view === "front" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
														className: "dshc-puppet",
														children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
															className: "dshc-body",
															src: assetUrl("pet-body.webp"),
															alt: "",
															draggable: false
														}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
															className: "dshc-head",
															children: [
																/* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
																	src: assetUrl("pet-head.webp"),
																	alt: "嗨皮",
																	draggable: false
																}),
																/* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
																	className: "dshc-ear dshc-ear-l",
																	src: assetUrl("pet-ear-l.webp"),
																	alt: "",
																	draggable: false
																}),
																/* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
																	className: "dshc-ear dshc-ear-r",
																	src: assetUrl("pet-ear-r.webp"),
																	alt: "",
																	draggable: false
																}),
																/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
																	className: `dshc-lids${blinking ? " on" : ""}`,
																	"aria-hidden": "true",
																	children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("i", {}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("i", {})]
																})
															]
														})]
													}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
														src: assetUrl(VIEW_FILE[view]),
														alt: "嗨皮",
														draggable: false
													}, view)
												})
											})
										})
									})
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-quickbar",
								"data-show": hover && !bubble ? "1" : "0",
								role: "toolbar",
								"aria-label": "快捷指令",
								onPointerEnter: showHover,
								onPointerLeave: hideHover,
								onFocus: showHover,
								onBlur: hideHover,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										disabled: quiet,
										onClick: quickPat,
										children: "摸摸"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										disabled: quiet,
										onClick: () => void sendAction(void 0, "brief"),
										children: "简报"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										disabled: quiet,
										onClick: quickSpin,
										children: "转圈"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										disabled: quiet,
										onClick: quickWater,
										children: "喝水"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										disabled: quiet,
										onClick: quickSit,
										children: "起身"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										disabled: quiet,
										onClick: quickQuiet,
										children: "安静"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
										type: "button",
										className: "dshc-quick",
										onClick: () => {
											showHover();
											setPanel((value) => value === "billing" ? false : "billing");
										},
										children: ["账单", snap?.billing.lowBalance ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("i", {
											className: "dshc-dot",
											"aria-label": "余额偏低"
										}) : null]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick strong",
										onClick: () => {
											showHover();
											setPanel((value) => value === "settings" ? false : "settings");
										},
										children: "设置"
									})
								]
							})
						]
					}),
					showBilling ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dshc-panel dshc-billing",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h4", { children: ["嗨皮 · 账单", /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "dshc-panel-close",
								onClick: () => setPanel(false),
								children: "收起"
							})] }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-balance",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "DeepSeek 余额" }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: billing.balance.source === "none" ? "未配置" : `¥${billing.balance.total}` }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("em", { children: billing.balance.source === "none" ? billing.balance.error || "登录 dsh 账号或填 API Key 后可查" : `${billing.balance.source === "account" ? "官方账号" : "API Key"} · ${billing.balance.updatedAt ? new Date(billing.balance.updatedAt).toLocaleTimeString("zh-CN", {
										hour: "2-digit",
										minute: "2-digit"
									}) : "—"}` })
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-bill-grid",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "充值余额" }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("b", { children: ["¥", billing.balance.toppedUp] })] }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "赠送余额" }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("b", { children: ["¥", billing.balance.granted] })] }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "今日消耗" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("b", { children: formatCny(billing.today.costCny) })] }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "今日 Token" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("b", { children: formatTokens(billing.today.totalTokens) })] }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "当前会话" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("b", { children: formatCny(billing.session.costCny) })] }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "会话 Token" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("b", { children: formatTokens(billing.session.totalTokens) })] })
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-bill-foot",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
									billing.session.model,
									" · ",
									billing.priceMode === "peak" ? "高峰计价" : "空闲计价"
								] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: billing.today.loading ? "今日统计中…" : `今日 ${billing.today.sessions} 个会话${billing.today.partial ? "（部分）" : ""}` })]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-row",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "手动刷新" }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "dshc-mini",
									onClick: () => void refreshBilling(),
									children: "余额"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "dshc-mini",
									onClick: () => void rescanToday(),
									children: "重算今日"
								})] })]
							}),
							billing.lowBalance ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-warn",
								children: [
									"余额低于 ¥",
									billing.threshold,
									"，记得充一下。"
								]
							}) : null,
							billing.balance.error && billing.balance.source !== "none" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dshc-note",
								children: billing.balance.error
							}) : null,
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "dshc-note",
								children: "费用按 DeepSeek 官方目录价估算，最终以官方账单为准。余额需要 dsh 账号登录或 API Key，Key 只留在本机。"
							})
						]
					}) : null,
					showSettings ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dshc-scrim",
						onClick: () => setPanel(false)
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dshc-panel dshc-settings",
						role: "dialog",
						"aria-label": "嗨皮设置",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-panel-head",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", { children: "嗨皮 · 设置" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "dshc-panel-close",
									onClick: () => setPanel(false),
									children: "收起"
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dshc-tabs",
								role: "tablist",
								children: SETTINGS_TABS.map((tab) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									role: "tab",
									className: "dshc-tab",
									"data-on": settingsTab === tab.id ? "1" : "0",
									"aria-selected": settingsTab === tab.id,
									onClick: () => setSettingsTab(tab.id),
									children: tab.label
								}, tab.id))
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-tab-body",
								children: [
									settingsTab === "general" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "对话里的提醒识别" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: "dshc-switch",
												"data-on": settings.detection ? "1" : "0",
												"aria-label": "对话里的提醒识别",
												onClick: () => void update({ detection: !settings.detection })
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "喝水提醒" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: "dshc-switch",
												"data-on": settings.water ? "1" : "0",
												"aria-label": "喝水提醒",
												onClick: () => void update({ water: !settings.water })
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "久坐提醒" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: "dshc-switch",
												"data-on": settings.sit ? "1" : "0",
												"aria-label": "久坐提醒",
												onClick: () => void update({ sit: !settings.sit })
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "工作时段" }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
												type: "time",
												value: settings.workStart,
												onChange: (event) => void update({ workStart: event.target.value })
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
												type: "time",
												value: settings.workEnd,
												onChange: (event) => void update({ workEnd: event.target.value })
											})] })]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "久坐间隔（分钟）" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
												type: "number",
												min: 15,
												max: 240,
												value: settings.sitIntervalMinutes,
												onChange: (event) => void update({ sitIntervalMinutes: Number(event.target.value) })
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "随机动作间隔（分钟）" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
												type: "number",
												min: 1,
												max: 120,
												value: settings.actionIntervalMinutes,
												onChange: (event) => void update({ actionIntervalMinutes: Number(event.target.value) })
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "dshc-sep" }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "安静模式" }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
													type: "number",
													min: 1,
													max: 480,
													value: quietMinutes,
													"aria-label": "安静时长（分钟）",
													onChange: (event) => {
														const minutes = Math.round(Number(event.target.value));
														if (!Number.isFinite(minutes) || minutes < 1) return;
														update({
															quietMinutes: minutes,
															...quiet ? { quietUntil: Date.now() + minutes * 6e4 } : {}
														});
													}
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("em", {
													className: "dshc-unit",
													children: "分钟"
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													className: "dshc-switch",
													"data-on": quiet ? "1" : "0",
													"aria-label": "安静模式",
													onClick: () => void update({ quietUntil: quiet ? 0 : Date.now() + quietMinutes * 6e4 })
												})
											] })]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-hint dshc-row-hint",
											children: quiet ? `安静中，约 ${Math.max(1, Math.ceil((settings.quietUntil - Date.now()) / 6e4))} 分钟后自动恢复。` : `开启后 ${quietMinutes} 分钟内不提醒、不随机动作。`
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "宠物位置" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: "dshc-mini",
												onClick: () => {
													try {
														localStorage.removeItem(POS_KEY);
													} catch {}
													setPos(null);
												},
												children: "回到默认位置"
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
											className: "dshc-note",
											children: "识别开启后每轮只读最近几轮对话，原文不落盘；提醒和设置都只存在这台机器上。"
										})
									] }) : null,
									settingsTab === "harness" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-note dshc-note-top",
											children: "本插件只对接 DeepSeek Harness，不需要配置其它 Agent 接入。"
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-field",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", { children: "Harness 目录" }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
													type: "text",
													placeholder: "留空 = $DSH_HOME 或 ~/.dsh",
													value: settings.dshHome,
													onChange: (event) => void update({ dshHome: event.target.value })
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dshc-hint",
													children: "会话日志所在目录；留空自动读取环境变量。"
												})
											]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "今日扫描上限" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
												type: "number",
												min: 20,
												max: 500,
												value: settings.scanMaxSessions,
												onChange: (event) => void update({ scanMaxSessions: Number(event.target.value) })
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-field",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", { children: "余额来源" }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
												value: settings.balanceMode,
												onChange: (event) => void update({ balanceMode: event.target.value }),
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
													value: "auto",
													children: "自动获取（官方账号 / dsh 凭据 / 环境变量）"
												}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
													value: "manual",
													children: "手动填 API Key"
												})]
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "dshc-sep" }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "低余额提醒（元）" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
												type: "number",
												min: 0,
												max: 1e5,
												value: settings.lowBalanceThreshold,
												onChange: (event) => void update({ lowBalanceThreshold: Number(event.target.value) })
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "余额刷新（秒）" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
												type: "number",
												min: 15,
												max: 3600,
												value: settings.balanceRefreshSeconds,
												onChange: (event) => void update({ balanceRefreshSeconds: Number(event.target.value) })
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "峰谷计价" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: "dshc-switch",
												"data-on": settings.peakMultiplier > 1 ? "1" : "0",
												"aria-label": "峰谷计价",
												onClick: () => void update({ peakMultiplier: settings.peakMultiplier > 1 ? 1 : 2 })
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-field",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", { children: "高峰窗口" }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
													type: "text",
													placeholder: "9-12, 14-18",
													value: settings.peakWindows,
													onChange: (event) => void update({ peakWindows: event.target.value })
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dshc-hint",
													children: "格式如 9-12, 14-18；只在工作日生效，倍率 ×2。"
												})
											]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", {
											className: "dshc-prices",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("summary", { children: "价格覆盖（元 / 百万 tokens）" }),
												["flash", "pro"].map((kind) => {
													const rule = kind === "flash" ? settings.priceFlash : settings.pricePro;
													const fallback = kind === "flash" ? {
														input: 1,
														cache: .02,
														output: 4
													} : {
														input: 4.5,
														cache: .15,
														output: 13.5
													};
													return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
														className: "dshc-price-row",
														children: [
															/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: kind === "flash" ? "Flash" : "Pro" }),
															/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
																type: "number",
																step: "0.01",
																min: 0,
																placeholder: `输入 ${fallback.input}`,
																value: rule?.inputCnyPerMillion ?? "",
																onChange: (event) => changePrice(kind, "inputCnyPerMillion", event.target.value)
															}),
															/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
																type: "number",
																step: "0.01",
																min: 0,
																placeholder: `缓存 ${fallback.cache}`,
																value: rule?.cacheReadCnyPerMillion ?? "",
																onChange: (event) => changePrice(kind, "cacheReadCnyPerMillion", event.target.value)
															}),
															/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
																type: "number",
																step: "0.01",
																min: 0,
																placeholder: `输出 ${fallback.output}`,
																value: rule?.outputCnyPerMillion ?? "",
																onChange: (event) => changePrice(kind, "outputCnyPerMillion", event.target.value)
															})
														]
													}, kind);
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
													className: "dshc-note",
													children: "留空用内置价；缓存写入默认 0。"
												})
											]
										}),
										settings.balanceMode === "manual" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-field",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", { children: "API Key" }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: "dshc-inline",
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
														type: "password",
														placeholder: billing?.balance.source === "apikey" ? "已配置，留空不改" : "填 DeepSeek API Key",
														value: apiKeyInput,
														onChange: (event) => setApiKeyInput(event.target.value)
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														className: "dshc-mini",
														onClick: () => void saveApiKey(),
														children: "保存"
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														className: "dshc-mini",
														onClick: () => void clearApiKey(),
														children: "清除"
													})
												]
											})]
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-warn",
											children: "手填 Key 只写在本机 state.json（权限 0600），不会出现在 /state 快照里。"
										})] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-note",
											children: "自动模式按「官方账号 → dsh 凭据 → 环境变量 DEEPSEEK_API_KEY」顺序取，不读手填 Key。"
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "dshc-sep" }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", {
											className: "dshc-advanced",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("summary", { children: "高级 · 本地服务地址" }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: "dshc-field",
													children: [
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", { children: "本地服务" }),
														/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
															className: "dshc-inline",
															children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
																type: "text",
																value: portInput,
																onChange: (event) => setPortInput(event.target.value)
															}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																type: "button",
																className: "dshc-mini",
																onClick: () => void reconnect(),
																children: "重新连接"
															})]
														}),
														/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
															className: "dshc-hint",
															children: [connected ? "已连接本地桥" : "未连接本地桥", " · 默认 127.0.0.1:43110；端口被占用时插件会自动改用 43110–43119 里的空闲端口。"]
														})
													]
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
													className: "dshc-note",
													children: "一般不用改：这是插件自己做同机通信用的地址，不是需要手动启动的服务。同一台机器跑多个 dsh 时，给另一个实例设置环境变量 DSH_CORGI_PET_PORT，再在这里填对应端口。"
												})
											]
										})
									] }) : null,
									settingsTab === "reminders" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "提醒计划" }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [snap.counts.pending, " 条待触发"] })]
										}),
										snap.reminders.length ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
											className: "dshc-reminders",
											children: snap.reminders.slice(0, 20).map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("b", { children: item.text }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("em", { children: formatReminder(item) })] }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: "dshc-reminder-ops",
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														className: "dshc-switch",
														"data-on": item.enabled ? "1" : "0",
														"aria-label": `${item.text}启停`,
														onClick: () => void toggleReminder(item)
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														className: "dshc-mini",
														onClick: () => startEditReminder(item),
														children: "编辑"
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														className: "dshc-mini",
														onClick: () => void removeReminderById(item.id),
														children: "删除"
													})
												]
											})] }, item.id))
										}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-empty",
											children: "还没有提醒。填好下面的内容和时间，点「添加提醒」。"
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "dshc-sep" }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-form-title",
											children: editingReminder ? "编辑提醒" : "新建提醒"
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-reminder-form",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
													className: "dshc-span2",
													type: "text",
													placeholder: "提醒我…（例如：开会、喝水、收快递）",
													value: reminderText,
													onChange: (event) => setReminderText(event.target.value)
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
													type: "datetime-local",
													className: "dshc-span2",
													value: reminderAt,
													onChange: (event) => setReminderAt(event.target.value)
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
													className: "dshc-span2",
													value: reminderRepeat,
													onChange: (event) => setReminderRepeat(event.target.value),
													children: [
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "once",
															children: "一次"
														}),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "daily",
															children: "每天"
														}),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "weekdays",
															children: "工作日"
														}),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "weekly",
															children: "每周"
														}),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "interval",
															children: "按间隔"
														})
													]
												}),
												reminderRepeat === "weekly" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: "dshc-weekdays dshc-span2",
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dshc-hint",
														children: "重复星期"
													}), WEEKDAYS.map((label, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
														type: "button",
														className: "dshc-weekday",
														"data-on": reminderWeekdays.includes(index) ? "1" : "0",
														onClick: () => toggleWeekday(index),
														children: ["周", label]
													}, label))]
												}) : null,
												reminderRepeat === "interval" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
													className: "dshc-span2 dshc-inline",
													children: [
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "每" }),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
															type: "number",
															min: 1,
															max: 1440,
															value: reminderInterval,
															onChange: (event) => setReminderInterval(Number(event.target.value))
														}),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "分钟提醒一次" })
													]
												}) : null,
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: "dshc-form-actions dshc-span2",
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														className: "dshc-btn primary",
														onClick: () => void submitReminder(),
														children: editingReminder ? "保存修改" : "添加提醒"
													}), editingReminder ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														className: "dshc-mini",
														onClick: resetReminderForm,
														children: "取消"
													}) : null]
												})
											]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-note",
											children: "重复提醒按触发时间的时分计算；错过超过 15 分钟会顺延到下一次。"
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-note",
											children: "提醒只存在这台机器上。关掉浏览器或退出 dsh，提醒就不会响。"
										})
									] }) : null,
									settingsTab === "data" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-row",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "它读到了什么" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: "dshc-mini",
												onClick: () => void sendAction(void 0, "clear-reading"),
												children: "一键清空"
											})]
										}),
										snap.reading.length ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
											className: "dshc-reading",
											children: snap.reading.slice(0, 8).map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("b", { children: [item.text, item.when ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("em", { children: [" · ", item.when] }) : null] }), item.evidence] }, item.id))
										}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-empty",
											children: "还没有读过对话。识别默认关闭，打开后只读最近几轮。"
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dshc-warn",
											children: "原文只在内存里，不落盘、不上传；只存动作短句、绝对时间和指纹。"
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "dshc-sep" }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshc-note",
											children: [
												"落盘内容只有设置、提醒、按天聚合的用量和余额快照，位置在",
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: " $DSH_HOME/corgi-pet/" }),
												"。"
											]
										})
									] }) : null
								]
							})
						]
					})] }) : null
				]
			});
		}
		function agentLabel(state) {
			switch (state) {
				case "thinking": return "生成中";
				case "tool": return "调工具";
				case "waiting": return "等你确认";
				case "done": return "完成";
				case "error": return "出错";
				default: return "待机注视";
			}
		}
		// src/client/styles.ts
		/** 桌宠自己的样式。全部使用独有的 dshc- 前缀，避免和宿主/其它插件互相污染。 */
		const STYLE_ID = "dsh-corgi-pet-style";
		const CSS = `
.dshc-root{
  --dshc-tan:#E3A155; --dshc-tan-d:#C9823A; --dshc-ink:#3B3230; --dshc-muted:#8C8073;
  --dshc-line:#E8E0D5; --dshc-cream:#FFF6E9;
  --look-x:0px; --look-y:0px;
  position:fixed; z-index:2147483000; width:240px; height:220px;
  pointer-events:none; font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;
  color:var(--dshc-ink); line-height:1.6; user-select:none;
}
.dshc-root *{box-sizing:border-box}
.dshc-stage{position:absolute; inset:0; pointer-events:none}
.dshc-ground{
  position:absolute; left:50%; bottom:11px; transform:translateX(-50%);
  width:80px; height:12px; border-radius:50%;
  background:radial-gradient(ellipse at 50% 45%, rgba(104,74,44,.32), rgba(104,74,44,.11) 52%, rgba(104,74,44,0) 72%);
  filter:blur(2px); opacity:0; transition:opacity .25s;
}
.dshc-root[data-connected="1"] .dshc-ground{opacity:1}

/* ---------- 立绘与姿势 ---------- */
.dshc-pet{
  position:absolute; left:50%; bottom:6px; transform:translateX(-50%);
  transform-origin:bottom center; cursor:grab; pointer-events:auto;
  transition:opacity .25s, filter .25s, bottom .3s;
}
.dshc-pet:active{cursor:grabbing}
.dshc-idle{transform-origin:bottom center}
.dshc-turn{transform-origin:bottom center; transition:transform .26s cubic-bezier(.22,.9,.3,1)}
.dshc-tilt{transform-origin:bottom center; transition:transform .7s cubic-bezier(.22,.9,.3,1)}
.dshc-look{transform:translate3d(var(--look-x),var(--look-y),0); transition:transform .28s ease-out}
.dshc-root[data-near="1"] .dshc-look{transform:translate3d(var(--look-x),calc(var(--look-y) - 4px),0)}
.dshc-imgwrap{position:relative; display:block; transform-origin:bottom center}
.dshc-imgwrap img{
  display:block; height:88px; width:auto;
  filter:drop-shadow(0 5px 8px rgba(90,65,40,.18));
  -webkit-user-drag:none;
  animation:dshc-swap .22s ease both;
}
.dshc-puppet{position:relative; width:60.6px; height:88px}
.dshc-puppet img{
  position:absolute; left:0; top:0; height:88px; width:auto;
  filter:drop-shadow(0 5px 8px rgba(90,65,40,.18));
  animation:none;
}
.dshc-puppet .dshc-body{
  z-index:0;
  transform-origin:50% 97%;
  animation:dshc-body-breath 4.6s ease-in-out infinite;
}
.dshc-puppet .dshc-head{
  position:absolute; inset:0; z-index:1;
  transform-origin:50% 63%;
  animation:dshc-head-idle 7.6s ease-in-out infinite;
}
/* 耳朵单独一层：绝大部分时间与底图完全重合，只在固定节拍抖一下 */
.dshc-puppet .dshc-ear{
  position:absolute; inset:0; z-index:2;
  transform-origin:50% 27.6%;
  will-change:transform;
}
.dshc-puppet .dshc-ear-l{transform-origin:30.6% 27.6%; animation:dshc-ear-l 7.2s ease-in-out infinite}
.dshc-puppet .dshc-ear-r{transform-origin:69.4% 27.6%; animation:dshc-ear-r 8.6s ease-in-out infinite; animation-delay:-3.3s}
@keyframes dshc-body-breath{
  0%,100%{transform:scale(1,1) translateY(0)}
  50%{transform:scale(1.008,1.02) translateY(-.35px)}
}
@keyframes dshc-head-idle{
  0%,100%{transform:rotate(-2.6deg) translate(-.7px,.4px)}
  14%{transform:rotate(-.4deg) translate(.4px,-1.1px)}
  30%{transform:rotate(2.4deg) translate(.7px,-.7px)}
  40%{transform:rotate(3.2deg) translate(.8px,-.5px)}
  52%{transform:rotate(1.1deg) translate(.3px,-1px)}
  70%{transform:rotate(-1.9deg) translate(-.5px,-.8px)}
  86%{transform:rotate(-3.1deg) translate(-.8px,-.2px)}
}
@keyframes dshc-ear-l{
  0%,56%,64%,100%{transform:rotate(0deg)}
  58%{transform:rotate(-8deg)}
  60%{transform:rotate(3.5deg)}
  62%{transform:rotate(-2deg)}
}
@keyframes dshc-ear-r{
  0%,50%,58%,100%{transform:rotate(0deg)}
  52%{transform:rotate(8deg)}
  54%{transform:rotate(-3.5deg)}
  56%{transform:rotate(2deg)}
}
.dshc-video{
  display:block; height:88px; width:auto;
  filter:drop-shadow(0 5px 8px rgba(90,65,40,.18));
  pointer-events:none;
  animation:dshc-swap .22s ease both;
}
@keyframes dshc-swap{from{opacity:.55;transform:scale(.985)}to{opacity:1;transform:scale(1)}}
.dshc-root[data-view="side"] .dshc-imgwrap img,
.dshc-root[data-view="stand"] .dshc-imgwrap img{height:92px}
.dshc-root[data-view="belly"] .dshc-imgwrap img{height:84px}

/* 眨眼：正视时在眼睛位置盖一条毛色眼睑 */
.dshc-lids{position:absolute; inset:0; pointer-events:none}
.dshc-lids i{
  position:absolute; top:37.2%; left:34.5%; width:10.5%; height:3.4%;
  background:#4B352C; border-radius:50%; opacity:0; transform:scaleY(.1);
  transition:opacity .05s linear, transform .05s linear;
}
.dshc-lids i + i{left:59%}
.dshc-lids.on i{opacity:.92; transform:scaleY(1)}

.dshc-root[data-tilt="l"] .dshc-tilt{transform:rotate(-2deg) translateY(-2px)}
.dshc-root[data-tilt="r"] .dshc-tilt{transform:rotate(2deg) translateY(-2px)}
.dshc-root[data-alert="1"] .dshc-pet{bottom:15px}
.dshc-root[data-sad="1"] .dshc-pet{filter:grayscale(.3) brightness(.94)}
.dshc-root[data-breathe="1"] .dshc-imgwrap{animation:dshc-breathe 5.2s ease-in-out infinite}
/* 分层 puppet 自己呼吸，外层不再整体缩放，避免头跟着身体一起变形 */
.dshc-root[data-breathe="1"] .dshc-imgwrap[data-puppet="1"]{animation:none}
.dshc-root[data-breathe="1"] .dshc-idle{animation:dshc-sway 8s ease-in-out infinite}
@keyframes dshc-breathe{
  0%,100%{transform:scaleY(1) scaleX(1)}
  50%{transform:scaleY(1.012) scaleX(.996)}
}
@keyframes dshc-sway{
  0%,100%{transform:rotate(-.5deg) translateY(0)}
  50%{transform:rotate(.5deg) translateY(-1px)}
}

/* ---------- 状态与动作 ---------- */
.dshc-root[data-walk="1"] .dshc-pet{animation:dshc-walk 1.5s ease-in-out infinite}
@keyframes dshc-walk{
  0%,100%{transform:translateX(-50%) translateY(0) rotate(0)}
  25%{transform:translateX(-50%) translateY(-2px) rotate(-.7deg)}
  50%{transform:translateX(-50%) translateY(0) rotate(0)}
  75%{transform:translateX(-50%) translateY(-2px) rotate(.7deg)}
}
.dshc-root[data-fx="hop"] .dshc-pet{animation:dshc-hop .9s cubic-bezier(.22,.9,.3,1)}
@keyframes dshc-hop{
  0%{transform:translateX(-50%) translateY(0) scale(1)}
  18%{transform:translateX(-50%) translateY(2px) scale(1.03,.94)}
  45%{transform:translateX(-50%) translateY(-17px) scale(.985,1.02)}
  66%{transform:translateX(-50%) translateY(0) scale(1.045,.955)}
  80%{transform:translateX(-50%) translateY(-4px) scale(.995,1.005)}
  100%{transform:translateX(-50%) translateY(0) scale(1)}
}
.dshc-root[data-fx="wag"] .dshc-pet{animation:dshc-wag 1.2s ease-in-out}
@keyframes dshc-wag{
  0%,100%{transform:translateX(-50%) rotate(0)}
  12%{transform:translateX(-50%) rotate(-3deg)}
  24%{transform:translateX(-50%) rotate(3deg)}
  36%{transform:translateX(-50%) rotate(-3deg)}
  48%{transform:translateX(-50%) rotate(3deg)}
  62%{transform:translateX(-50%) rotate(-2deg)}
  76%{transform:translateX(-50%) rotate(1.5deg)}
  90%{transform:translateX(-50%) rotate(-.5deg)}
}
.dshc-root[data-fx="shake"] .dshc-pet{animation:dshc-shake .8s ease-in-out}
@keyframes dshc-shake{
  0%,100%{transform:translateX(-50%) rotate(0)}
  12%{transform:translateX(calc(-50% - 3px)) rotate(-1.5deg)}
  24%{transform:translateX(calc(-50% + 3px)) rotate(1.5deg)}
  36%{transform:translateX(calc(-50% - 3px)) rotate(-1.5deg)}
  48%{transform:translateX(calc(-50% + 3px)) rotate(1.5deg)}
  64%{transform:translateX(calc(-50% - 1.5px)) rotate(-.8deg)}
  80%{transform:translateX(calc(-50% + 1.5px)) rotate(.8deg)}
}
.dshc-root[data-fx="nod"] .dshc-pet{animation:dshc-nod 1.1s ease-in-out}
@keyframes dshc-nod{
  0%,100%{transform:translateX(-50%) translateY(0) rotate(0) scale(1)}
  20%{transform:translateX(-50%) translateY(2.5px) rotate(1.2deg) scale(1.005,.995)}
  40%{transform:translateX(-50%) translateY(-1px) rotate(-.5deg)}
  58%{transform:translateX(-50%) translateY(2px) rotate(.8deg)}
  74%{transform:translateX(-50%) translateY(0) rotate(-.3deg)}
  88%{transform:translateX(-50%) translateY(.8px) rotate(0)}
}
.dshc-root[data-fx="paw"] .dshc-pet{animation:dshc-paw 1.4s ease-in-out}
@keyframes dshc-paw{
  0%,100%{transform:translateX(-50%) translate(0,0) rotate(0) scale(1)}
  22%{transform:translateX(-50%) translate(4px,-4px) rotate(1.5deg) scale(1.01)}
  40%{transform:translateX(-50%) translate(0,0) rotate(-.6deg)}
  58%{transform:translateX(-50%) translate(3px,-3px) rotate(1deg)}
  74%{transform:translateX(-50%) translate(0,0) rotate(0)}
  86%{transform:translateX(-50%) translate(1px,-1px) rotate(.4deg)}
}
.dshc-root[data-fx="call"] .dshc-pet{animation:dshc-call 2s cubic-bezier(.22,.9,.3,1)}
@keyframes dshc-call{
  0%{transform:translateX(-50%) translateY(0) rotate(0) scale(1)}
  12%{transform:translateX(-50%) translateY(-7px) rotate(-2deg) scale(1.02,.985)}
  26%{transform:translateX(-50%) translateY(0) rotate(1.5deg)}
  40%{transform:translateX(-50%) translateY(-5px) rotate(-1deg)}
  54%{transform:translateX(-50%) translateY(0) rotate(1deg)}
  66%{transform:translateX(-50%) translateY(-3px) rotate(0)}
  78%{transform:translateX(-50%) translateY(0) scale(1.015,.99)}
  90%{transform:translateX(-50%) translateY(-1px)}
  100%{transform:translateX(-50%) translateY(0) scale(1)}
}
.dshc-root[data-fx="stretch"] .dshc-pet{animation:dshc-stretch 1.6s ease-in-out}
@keyframes dshc-stretch{
  0%,100%{transform:translateX(-50%) translateY(0) scale(1) rotate(0)}
  30%{transform:translateX(-50%) translateY(-3px) scale(.98,1.04) rotate(1deg)}
  55%{transform:translateX(-50%) translateY(0) scale(1.015,.985) rotate(-.7deg)}
  75%{transform:translateX(-50%) translateY(-1px) scale(.995,1.005) rotate(.3deg)}
}
.dshc-root[data-fx="yawn"] .dshc-pet{animation:dshc-yawn 1.9s ease-in-out}
@keyframes dshc-yawn{
  0%,100%{transform:translateX(-50%) rotate(0) scale(1)}
  25%{transform:translateX(-50%) rotate(-2deg) scale(.99,1.02)}
  55%{transform:translateX(-50%) rotate(-3deg) scale(1.02,.985)}
  78%{transform:translateX(-50%) rotate(-1deg) scale(1.005,.997)}
}
.dshc-root[data-fx="sad"] .dshc-pet{animation:dshc-sad 2.1s ease-in-out}
@keyframes dshc-sad{
  0%,100%{transform:translateX(-50%) translateY(0) scale(1)}
  18%{transform:translateX(-50%) translateY(5px) scale(1.005,.965)}
  55%{transform:translateX(-50%) translateY(5px) scale(1.005,.965)}
  72%{transform:translateX(-50%) translateY(4px) scale(1,.975)}
  88%{transform:translateX(-50%) translateY(2px) scale(1,.99)}
}
.dshc-root[data-fx="angry"] .dshc-pet{animation:dshc-angry 1.1s ease-in-out}
@keyframes dshc-angry{
  0%,100%{transform:translateX(-50%) rotate(0)}
  12%{transform:translateX(calc(-50% - 3px)) rotate(-1.8deg)}
  26%{transform:translateX(calc(-50% + 3px)) rotate(1.8deg)}
  40%{transform:translateX(calc(-50% - 2.5px)) rotate(-1.3deg)}
  54%{transform:translateX(calc(-50% + 2.5px)) rotate(1.3deg)}
  70%{transform:translateX(calc(-50% - 1px)) rotate(-.5deg)}
  84%{transform:translateX(-50%) rotate(0) scale(.99)}
}
.dshc-root[data-fx="pat"] .dshc-pet{animation:dshc-pat .9s ease-in-out}
@keyframes dshc-pat{
  0%,100%{transform:translateX(-50%) translateY(0) scale(1) rotate(0)}
  22%{transform:translateX(-50%) translateY(2px) scale(1.015,.965) rotate(-.6deg)}
  50%{transform:translateX(-50%) translateY(-1px) scale(.995,1.01) rotate(.6deg)}
  72%{transform:translateX(-50%) translateY(1px) scale(1.005,.997) rotate(-.2deg)}
}
.dshc-root[data-fx="nuzzle"] .dshc-pet{animation:dshc-nuzzle 1.1s ease-in-out}
@keyframes dshc-nuzzle{
  0%,100%{transform:translateX(-50%) translateX(0) rotate(0)}
  28%{transform:translateX(calc(-50% + 5px)) rotate(1.5deg)}
  55%{transform:translateX(calc(-50% - 3px)) rotate(-1deg)}
  78%{transform:translateX(calc(-50% + 1.5px)) rotate(.5deg)}
}
.dshc-root[data-dragging="1"] .dshc-pet{
  transform-origin:top center; animation:dshc-dangle 1.2s ease-in-out infinite;
}
@keyframes dshc-dangle{
  0%,100%{transform:translateX(-50%) rotate(-4deg) translateY(2px)}
  50%{transform:translateX(-50%) rotate(4deg) translateY(2px)}
}
.dshc-root[data-fx="land"] .dshc-pet{animation:dshc-land .65s cubic-bezier(.22,1.1,.36,1)}
@keyframes dshc-land{
  0%{transform:translateX(-50%) scale(1.03,.92)}
  45%{transform:translateX(-50%) scale(.99,1.02)}
  70%{transform:translateX(-50%) scale(1.005,.998)}
  100%{transform:translateX(-50%) scale(1)}
}
.dshc-root[data-connected="0"] .dshc-pet{filter:grayscale(.55) opacity(.65)}
.dshc-fade{animation:dshc-fadein .26s ease both}
@keyframes dshc-fadein{from{opacity:.25;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}

/* ---------- 气泡 ---------- */
.dshc-bubble{
  position:absolute; left:50%; top:2px; width:250px; transform:translateX(-50%);
  background:#fff; border-radius:13px; padding:10px 12px;
  box-shadow:0 6px 20px rgba(80,60,40,.16); pointer-events:auto;
  animation:dshc-bubblein .26s cubic-bezier(.22,.9,.3,1) both;
}
@keyframes dshc-bubblein{from{opacity:0;transform:translateX(-50%) translateY(8px) scale(.97)}to{opacity:1;transform:translateX(-50%) translateY(0) scale(1)}}
.dshc-bubble:after{
  content:""; position:absolute; bottom:-6px; left:50%; margin-left:-7px;
  width:14px; height:14px; background:#fff; transform:rotate(45deg); border-radius:2px;
}
.dshc-who{font-size:10.5px; color:var(--dshc-tan-d); font-weight:600; letter-spacing:.3px; margin-bottom:3px; display:flex; align-items:center; gap:6px}
.dshc-who span{font-weight:400; color:var(--dshc-muted); font-size:10px}
.dshc-text{margin:0; font-size:12.5px; line-height:1.55; word-break:break-word}
.dshc-acts{display:flex; gap:6px; flex-wrap:wrap; margin-top:8px}
.dshc-btn{
  font:inherit; font-size:11.5px; padding:4px 11px; border-radius:999px; cursor:pointer;
  border:1px solid var(--dshc-line); background:#FCF8F2; color:var(--dshc-ink); transition:.15s;
}
.dshc-btn:hover{background:#F4EDE2}
.dshc-btn.primary{background:var(--dshc-tan); border-color:var(--dshc-tan); color:#fff}
.dshc-btn.primary:hover{background:var(--dshc-tan-d); border-color:var(--dshc-tan-d)}
.dshc-close{
  position:absolute; top:5px; right:6px; width:20px; height:20px; border:0; border-radius:50%;
  background:transparent; color:var(--dshc-muted); cursor:pointer; font-size:14px; line-height:1;
}
.dshc-close:hover{background:#F4EDE2}
.dshc-edit{display:flex; gap:6px; margin-top:8px; align-items:center; flex-wrap:wrap}
.dshc-edit input{
  font:inherit; font-size:11.5px; padding:4px 6px; border:1px solid var(--dshc-line);
  border-radius:7px; color:var(--dshc-ink); background:#fff;
}

.dshc-badge{display:none}

/* 快捷键：悬停/聚焦宠物时从头顶浮出，失焦隐藏 */
.dshc-quickbar{
  position:absolute; left:50%; bottom:102px; transform:translateX(-50%) translateY(6px);
  display:flex; align-items:center; gap:0; padding:2px 3px;
  background:rgba(255,255,255,.94); border:1px solid var(--dshc-line); border-radius:999px;
  box-shadow:0 4px 16px rgba(80,60,40,.14); backdrop-filter:blur(6px);
  opacity:0; pointer-events:none; transition:opacity .16s ease, transform .16s ease;
  white-space:nowrap; z-index:4;
}
.dshc-quickbar[data-show="1"]{opacity:1; pointer-events:auto; transform:translateX(-50%) translateY(0)}
.dshc-quick{
  font:inherit; font-size:9px; line-height:1; padding:3px 5px; border-radius:999px;
  border:1px solid transparent; background:transparent; color:var(--dshc-muted); cursor:pointer;
}
.dshc-quick:hover,.dshc-quick:focus-visible{background:#F6EFE4; color:var(--dshc-ink); outline:none}
.dshc-quick:disabled{opacity:.35; cursor:not-allowed}
.dshc-quick:disabled:hover,.dshc-quick:disabled:focus-visible{background:transparent; color:var(--dshc-muted)}
.dshc-quick.strong{color:var(--dshc-tan-d); font-weight:600}

.dshc-panel{
  position:absolute; right:0; bottom:78px; width:266px; pointer-events:auto;
  background:#fff; border:1px solid var(--dshc-line); border-radius:14px;
  box-shadow:0 10px 30px rgba(80,60,40,.18); padding:12px; max-height:330px; overflow:auto;
}
.dshc-panel h4{margin:0 0 10px; font-size:12.5px; display:flex; justify-content:space-between; align-items:center}
.dshc-panel h4 button{border:0; background:none; color:var(--dshc-muted); cursor:pointer; font:inherit; font-size:11px}
.dshc-row{display:flex; justify-content:space-between; align-items:center; gap:10px; padding:5px 0; font-size:11.5px}
.dshc-row input[type="time"],.dshc-row input[type="number"],.dshc-row input[type="text"]{
  font:inherit; font-size:11px; width:74px; padding:2px 5px; border:1px solid var(--dshc-line);
  border-radius:6px; color:var(--dshc-ink); background:#fff;
}
.dshc-switch{
  width:34px; height:19px; border-radius:999px; border:1px solid var(--dshc-line);
  background:#EDE6DB; position:relative; cursor:pointer; transition:.18s; flex:none;
}
.dshc-switch:after{content:""; position:absolute; top:2px; left:2px; width:13px; height:13px; border-radius:50%; background:#fff; transition:.18s; box-shadow:0 1px 2px rgba(0,0,0,.15)}
.dshc-switch[data-on="1"]{background:var(--dshc-tan); border-color:var(--dshc-tan)}
.dshc-switch[data-on="1"]:after{left:17px}
.dshc-note{font-size:10.5px; color:var(--dshc-muted); margin:8px 0 0; line-height:1.6}
.dshc-sep{height:1px; background:#F3EDE3; margin:10px 0}
.dshc-reading{list-style:none; margin:6px 0 0; padding:0; display:flex; flex-direction:column; gap:6px}
.dshc-reading li{font-size:10.5px; background:#FBF7F0; border:1px solid #F1E9DC; border-radius:8px; padding:6px 8px; color:#5E544A; word-break:break-word}
.dshc-reading li b{display:block; color:var(--dshc-ink); font-weight:600; margin-bottom:2px; font-size:11px}
.dshc-reading li em{font-style:normal; color:var(--dshc-tan-d)}
.dshc-mini{font:inherit; font-size:10.5px; padding:3px 8px; border-radius:999px; border:1px solid var(--dshc-line); background:#fff; cursor:pointer; color:var(--dshc-muted)}
.dshc-mini:hover{color:var(--dshc-ink)}
.dshc-warn{background:#FFF8EC; border:1px solid #F0DFC0; border-radius:8px; padding:7px 9px; font-size:10.5px; color:#7A6344; margin-top:8px}
.dshc-empty{font-size:10.5px; color:var(--dshc-muted); padding:6px 0}
.dshc-meta{
  margin-top:6px; padding-top:6px; border-top:1px dashed #F0E7D9;
  font-size:10.5px; color:#8A7763; word-break:break-word;
}
.dshc-quick{position:relative}
.dshc-dot{
  position:absolute; top:1px; right:1px; width:5px; height:5px; border-radius:50%;
  background:#E05A47; display:block;
}
.dshc-panel.dshc-billing{width:280px}
.dshc-balance{
  background:linear-gradient(135deg,#FFF8EC,#FFFDF8); border:1px solid #F1E4CF;
  border-radius:10px; padding:9px 11px; display:flex; flex-direction:column; gap:1px;
}
.dshc-balance span{font-size:10.5px; color:var(--dshc-muted)}
.dshc-balance strong{font-size:20px; line-height:1.2; color:var(--dshc-tan-d); font-weight:700}
.dshc-balance em{font-style:normal; font-size:10px; color:var(--dshc-muted)}
.dshc-bill-grid{display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-top:8px}
.dshc-bill-grid div{
  background:#FBF7F0; border:1px solid #F1E9DC; border-radius:8px;
  padding:5px 7px; display:flex; flex-direction:column; gap:1px;
}
.dshc-bill-grid span{font-size:9.5px; color:var(--dshc-muted)}
.dshc-bill-grid b{font-size:11.5px; color:var(--dshc-ink); font-weight:600}
.dshc-bill-foot{
  display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;
  font-size:10px; color:var(--dshc-muted); margin-top:7px;
}
.dshc-row input[type="password"]{
  font:inherit; font-size:11px; width:94px; padding:2px 5px; border:1px solid var(--dshc-line);
  border-radius:6px; color:var(--dshc-ink); background:#fff;
}
.dshc-row select{
  font:inherit; font-size:10.5px; max-width:132px; padding:2px 4px; border:1px solid var(--dshc-line);
  border-radius:6px; color:var(--dshc-ink); background:#fff;
}
.dshc-row span{display:flex; align-items:center; gap:4px; min-width:0}
.dshc-prices{margin:4px 0 8px; font-size:11px}
.dshc-prices summary{cursor:pointer; color:var(--dshc-muted); font-size:10.5px; padding:3px 0}
.dshc-price-row{display:flex; align-items:center; gap:4px; margin-top:4px}
.dshc-price-row span{width:36px; font-size:10.5px; color:var(--dshc-ink)}
.dshc-price-row input{
  flex:1; min-width:0; font:inherit; font-size:10.5px; padding:2px 4px;
  border:1px solid var(--dshc-line); border-radius:6px; color:var(--dshc-ink); background:#fff;
}
.dshc-reminders{list-style:none; margin:4px 0 8px; padding:0; display:flex; flex-direction:column; gap:6px}
.dshc-reminders li{
  display:flex; justify-content:space-between; gap:8px;
  background:#FBF7F0; border:1px solid #F1E9DC; border-radius:8px;
  padding:6px 8px; font-size:10.5px;
}
.dshc-reminders li b{display:block; font-size:11px; font-weight:600; color:var(--dshc-ink); word-break:break-word}
.dshc-reminders li em{font-style:normal; color:var(--dshc-muted); font-size:9.5px}
.dshc-reminder-ops{display:flex; align-items:center; gap:4px; flex:none}
.dshc-reminder-form{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:6px}
.dshc-reminder-form input,.dshc-reminder-form select{
  font:inherit; font-size:12px; height:32px; padding:5px 9px; border:1px solid var(--dshc-line);
  border-radius:8px; background:#fff; color:var(--dshc-ink); min-width:0; width:100%;
}
.dshc-span2{grid-column:1 / -1}

/* ---------- 设置弹窗：大面板 + tab ---------- */
.dshc-scrim{
  position:fixed; inset:0; pointer-events:auto; z-index:5;
  background:rgba(44,33,22,.22); backdrop-filter:blur(2px);
}
.dshc-panel.dshc-settings{
  position:fixed; left:50%; top:50%; right:auto; bottom:auto;
  transform:translate(-50%,-50%); z-index:6;
  width:min(580px, calc(100vw - 32px));
  max-height:min(680px, calc(100vh - 64px));
  padding:0; display:flex; flex-direction:column; overflow:hidden;
  border-radius:16px; box-shadow:0 24px 64px rgba(60,45,30,.28);
}
.dshc-panel-head{
  display:flex; justify-content:space-between; align-items:center;
  padding:14px 18px 6px; flex:none;
}
.dshc-panel-head h4{margin:0; font-size:14px; color:var(--dshc-ink)}
.dshc-panel-head button{
  font:inherit; font-size:12px; border:0; background:none; color:var(--dshc-muted);
  cursor:pointer; padding:4px 6px; border-radius:6px;
}
.dshc-panel-head button:hover{background:#F4EDE2; color:var(--dshc-ink)}
/* 收起按钮：给足命中区域，并补上键盘焦点环 */
.dshc-panel .dshc-panel-close{
  font:inherit; font-size:12px; min-height:30px; padding:5px 12px; border-radius:8px;
  border:1px solid transparent; background:none; color:var(--dshc-muted); cursor:pointer;
}
.dshc-panel .dshc-panel-close:hover{background:#F4EDE2; color:var(--dshc-ink)}
.dshc-panel .dshc-panel-close:focus-visible{
  outline:2px solid var(--dshc-tan); outline-offset:2px;
}
.dshc-tabs{display:flex; gap:4px; padding:4px 14px 0; flex:none; border-bottom:1px solid #F3EDE3}
.dshc-tab{
  font:inherit; font-size:12.5px; padding:8px 16px; cursor:pointer; margin-bottom:-1px;
  border:1px solid transparent; border-bottom:0; border-radius:9px 9px 0 0;
  background:none; color:var(--dshc-muted);
}
.dshc-tab:hover{color:var(--dshc-ink); background:#FBF7F0}
.dshc-tab[data-on="1"]{
  color:var(--dshc-tan-d); font-weight:600; background:#FFF8EC;
  border-color:#F1E4CF; border-bottom-color:#FFF8EC;
}
.dshc-tab-body{padding:14px 20px 20px; overflow:auto; flex:1; min-height:0; overscroll-behavior:contain}
.dshc-panel.dshc-settings .dshc-row{padding:8px 0; font-size:12.5px; gap:14px}
.dshc-panel.dshc-settings .dshc-row input[type="time"],
.dshc-panel.dshc-settings .dshc-row input[type="number"],
.dshc-panel.dshc-settings .dshc-row input[type="text"],
.dshc-panel.dshc-settings .dshc-row input[type="password"],
.dshc-panel.dshc-settings .dshc-row select{
  font:inherit; font-size:12px; height:32px; padding:5px 9px; border-radius:8px;
  border:1px solid var(--dshc-line); background:#fff; color:var(--dshc-ink);
}
.dshc-panel.dshc-settings .dshc-row input[type="number"]{width:110px}
.dshc-panel.dshc-settings .dshc-row input[type="time"]{width:120px}
.dshc-panel.dshc-settings .dshc-row select{max-width:none; flex:1; min-width:0}
.dshc-field{display:flex; flex-direction:column; gap:6px; padding:8px 0}
.dshc-field > label{font-size:12.5px; color:var(--dshc-ink)}
.dshc-field > input,.dshc-field > select{
  width:100%; height:34px; font:inherit; font-size:12px; padding:6px 10px;
  border:1px solid var(--dshc-line); border-radius:8px; background:#fff; color:var(--dshc-ink);
}
.dshc-hint{font-size:10.5px; color:var(--dshc-muted); line-height:1.5}
.dshc-unit{font-style:normal; font-size:11px; color:var(--dshc-muted); margin-right:2px}
.dshc-row-hint{margin:-2px 0 8px}
.dshc-inline{display:flex; align-items:center; gap:8px}
.dshc-inline > input{
  flex:1; min-width:0; height:34px; font:inherit; font-size:12px; padding:6px 10px;
  border:1px solid var(--dshc-line); border-radius:8px; background:#fff; color:var(--dshc-ink);
}
.dshc-inline > input[type="number"]{flex:none; width:90px}
.dshc-note-top{margin:0 0 6px}
.dshc-form-title{font-size:12.5px; font-weight:600; color:var(--dshc-ink); margin:2px 0 4px}
.dshc-weekdays{display:flex; flex-wrap:wrap; align-items:center; gap:6px}
.dshc-weekday{
  font:inherit; font-size:11px; padding:5px 9px; border-radius:999px; cursor:pointer;
  border:1px solid var(--dshc-line); background:#fff; color:var(--dshc-muted);
}
.dshc-weekday[data-on="1"]{background:var(--dshc-tan); border-color:var(--dshc-tan); color:#fff}
.dshc-form-actions{display:flex; justify-content:flex-end; gap:8px; margin-top:2px}
.dshc-panel.dshc-settings .dshc-switch{width:40px; height:22px}
.dshc-panel.dshc-settings .dshc-switch:after{width:16px; height:16px}
.dshc-panel.dshc-settings .dshc-switch[data-on="1"]:after{left:20px}
.dshc-panel.dshc-settings .dshc-mini{font-size:11.5px; padding:5px 12px}
.dshc-panel.dshc-settings .dshc-reminders li{padding:8px 10px; font-size:11.5px}
.dshc-panel.dshc-settings .dshc-reminders li b{font-size:12px}
.dshc-panel.dshc-settings .dshc-reminders li em{font-size:10.5px}
.dshc-panel.dshc-settings .dshc-reading li{font-size:11.5px}
.dshc-panel.dshc-settings .dshc-reading li b{font-size:11.5px}
.dshc-panel.dshc-settings .dshc-price-row input{height:32px; font-size:12px}
.dshc-panel.dshc-settings .dshc-prices{margin:8px 0 4px; font-size:12px}
.dshc-panel.dshc-settings .dshc-prices summary{font-size:11.5px}
.dshc-panel.dshc-settings .dshc-price-row span{width:44px; font-size:11.5px}
.dshc-advanced{margin-top:8px; border-top:1px solid #F3EDE3; padding-top:10px}
.dshc-advanced summary{cursor:pointer; color:var(--dshc-muted); font-size:11.5px; padding:2px 0}
.dshc-advanced[open] summary{color:var(--dshc-ink); margin-bottom:4px}
.dshc-advanced .dshc-field{padding-top:4px}
.dshc-panel.dshc-settings .dshc-note{font-size:11px; margin-top:10px}
.dshc-panel.dshc-settings .dshc-warn{font-size:11px; margin-top:10px}
@media (max-width:760px){
  .dshc-root{transform:scale(.85); transform-origin:bottom left}
  .dshc-root[data-panel="settings"]{transform:none}
  .dshc-panel.dshc-settings{width:calc(100vw - 20px); max-height:calc(100vh - 24px)}
}
`;
		// src/client/index.ts
		/**
		* dsh-corgi-pet · 浏览器半边
		*
		* 只做两件事：注入自己的样式，然后往 frame 级浮层 `shell.overlay` 里
		* 注册一只狗。浮层本身是点击穿透的，狗和气泡自己打开 pointer-events。
		*
		* 这里不 import 任何 @deepseek-ai 客户端包：`react` 由浏览器模块表提供，
		* 其余 API 都是运行时稳定的小面（slots.inject / slots.register）。
		*/
		const inject = ["slots"];
		function apply(ctx) {
			ctx.effect(() => {
				const style = document.createElement("style");
				style.id = STYLE_ID;
				style.textContent = CSS;
				document.head.appendChild(style);
				return () => {
					style.remove();
				};
			});
			ctx.slots.inject("shell.overlay", () => ctx.slots.register({
				name: "shell.overlay",
				id: "dsh-corgi-pet",
				order: 40,
				label: "嗨皮"
			}, PetOverlay));
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map