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
		function assetUrl(name) {
			return `${base}/assets/${name}`;
		}
		// src/client/pet.tsx
		/** 悬浮在 dsh Web UI 上的桌宠本体。 */
		const VIEW_FILE = {
			front: "pet-front.webp",
			side: "pet-side.webp",
			back: "pet-back.webp",
			sit: "pet-sit.webp",
			stand: "pet-stand.webp",
			bow: "pet-bow.webp",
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
			jump: ["嘿！", "跳一下。"],
			lie: ["趴一会儿。", "陪我躺会儿。"],
			roll: ["打个滚。", "肚皮给你看。"],
			sigh: ["唉——", "没什么，就是叹口气。"],
			spin: ["转一圈。", "看好了。"]
		};
		/** pngseq_clean 里预渲染好的六种动作，循环播放时随机挑一个。 */
		const ACTIONS = [
			"butterfly",
			"jump",
			"lie",
			"roll",
			"sigh",
			"spin"
		];
		const POS_KEY = "dsh-corgi-pet:pos";
		const AUTO_BACK_MS = 3e4;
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
			const [greeting, setGreeting] = react.default.useState(null);
			const [dismissed, setDismissed] = react.default.useState(null);
			const [editValue, setEditValue] = react.default.useState("");
			const [portInput, setPortInput] = react.default.useState(() => getBase());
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
			const playClip = react.default.useCallback((name) => {
				if (!clips[name]) return false;
				clipSeq.current += 1;
				setScripted({
					name,
					seq: clipSeq.current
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
						setView("stand");
						break;
					case "thinking":
						setView("front");
						playFx("nod", 1200);
						break;
					case "waiting":
						setView("front");
						playFx("paw", 1500);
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
					if (!playClip("butterfly")) playFx("call", 2100);
				} else if (bubble.kind === "done") {
					if (!playClip("jump")) playFx("hop", 950);
				} else if (bubble.kind === "error") {
					if (!playClip("sigh")) playFx("sad", 2200);
				} else playFx("nod", 1e3);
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
				playClip("jump");
				sendAction(void 0, "quick-sit");
			};
			const quickQuiet = () => {
				touch();
				playClip("lie");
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
			const showSettings = panel && settings;
			react.default.useEffect(() => {
				let alive = true;
				fetch(`${manifestBase}/anim/manifest.json`).then((response) => response.ok ? response.json() : {}).then((data) => {
					if (alive && data && typeof data === "object") setClips(data);
				}).catch(() => void 0);
				return () => {
					alive = false;
				};
			}, [manifestBase]);
			const hasBubble = Boolean(bubble);
			react.default.useEffect(() => {
				const minutes = settings?.actionIntervalMinutes ?? 5;
				if (!minutes) return;
				const timer = window.setInterval(() => {
					if (hasBubble || panel || dragging) return;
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
														loop: false,
														muted: true,
														playsInline: true,
														onEnded: () => setScripted(null),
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
										onClick: quickPat,
										children: "摸摸"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										onClick: () => void sendAction(void 0, "brief"),
										children: "简报"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										onClick: quickSpin,
										children: "转圈"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										onClick: quickWater,
										children: "喝水"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										onClick: quickSit,
										children: "起身"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick",
										onClick: quickQuiet,
										children: "安静"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshc-quick strong",
										onClick: () => {
											showHover();
											setPanel((value) => !value);
										},
										children: "设置"
									})
								]
							})
						]
					}),
					showSettings ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dshc-panel",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h4", { children: ["嗨皮 · 设置", /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								onClick: () => setPanel(false),
								children: "收起"
							})] }),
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
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-row",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "安静 1 小时" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "dshc-mini",
									onClick: () => void update({ quietUntil: Date.now() + 36e5 }),
									children: settings.quietUntil > Date.now() ? "安静中" : "开始"
								})]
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
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "dshc-sep" }),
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
								children: snap.reading.slice(0, 5).map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("b", { children: [item.text, item.when ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("em", { children: [" · ", item.when] }) : null] }), item.evidence] }, item.id))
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
								className: "dshc-row",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "本地服务" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									type: "text",
									value: portInput,
									onChange: (event) => setPortInput(event.target.value)
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshc-row",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: connected ? "已连接" : "未连接" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "dshc-mini",
									onClick: () => void reconnect(),
									children: "重新连接"
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "dshc-note",
								children: "提醒只存在这台机器上。关掉浏览器或退出 dsh，提醒就不会响。"
							})
						]
					}) : null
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
.dshc-root[data-view="sit"] .dshc-imgwrap img{height:85px}
.dshc-root[data-view="bow"] .dshc-imgwrap img{height:76px}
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
@media (max-width:760px){
  .dshc-root{transform:scale(.85); transform-origin:bottom left}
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