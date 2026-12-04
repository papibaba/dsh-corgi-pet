<p align="center"><img src="assets/icon-180.png" width="96" height="96" alt="嗨皮"></p>

# 嗨皮 · 桌面柯基（dsh 插件）

在 DeepSeek Harness（dsh）Web UI 里养一只柯基：它感知 agent 在做什么，按点提醒你喝水和起身，还能从最近几轮对话里认出「该提醒你的事」，先问一句再记。

它不写会话、不建宿主提醒、不改配置；提醒和设置只存在本机的 `$DSH_HOME/corgi-pet/` 下。

## 它做了什么

| v0.4 里的要求 | 这里的实现 |
| --- | --- |
| 插件为壳，工具是通道 | 一个 dsh bundle，注册 `pet_event` / `pet_remind` 两个工具，再加一个 browser 半边 |
| 只进不出 | 工具只返回 `{ok:true}`；宠物不写会话、不建宿主提醒、不改配置 |
| 从对话里识别提醒 | 打开开关后，每轮结束扫最近 10 条消息；本地解析中文时间；先气泡问，不自动建 |
| 提醒只在宠物本地 | 存 `$DSH_HOME/corgi-pet/state.json`，来源标 `manual` / `detected` |
| 三段式提醒 | 狗先动（蹦/抬头）→ 气泡 → 做完了 / 5 分钟后再提 / 今天不再提 |
| 每次进入的简报 | 每次打开、重进界面都主动播报当天天气和生活提醒；头顶快捷指令里也有「简报」可以随时重播 |
| 提醒口吻 | 统一「主人，」开头；喝水给的是今天的饮水建议，久坐给的是起身走动、活动筋骨的具体做法 |
| 随机动作 | 六种预渲染动作（蝴蝶/跳/趴/打滚/叹气/转圈）默认每 5 分钟随机播一个，间隔可在设置里改 |
| 点击交互 | 单击随机播一个动作并配台词，双击转圈，连点三下生气转身，长按趴下露肚皮 |
| 隐私边界 | 独立开关、默认关闭、只读最近几轮、原文只在内存、可一键清空、提供「它读到了什么」面板 |
| 常驻与可靠性 | 浮层挂在 `shell.overlay`，重载插件自动清理；dsh 关掉就收不到提醒，这一点在设置里写明了 |

状态映射：

| agent 状态 | 狗的表现 |
| --- | --- |
| idle | 面向你、呼吸、偶尔歪头；30 秒无交互转背对 |
| thinking | 抬头、轻微前倾 |
| tool | 侧身（切侧视立绘） |
| waiting / confirm | 抬头 + 气泡「要你看一眼」 |
| done | 蹦一下，8 秒后回待机 |
| error | 去饱和、压低，气泡给重试选项 |

## 安装

前置：Node 24+、pnpm（dsh 的 `plugin` 命令是转发给 pnpm 的）、能跑的 dsh `0.2.2-rc.5` 或同代版本。

不想自己构建的话，直接装 Release 里的预构建包（网页版）：

```bash
dsh plugin --profile web add https://github.com/papibaba/dsh-corgi-pet/releases/download/v0.1.0/dsh-corgi-pet-0.1.0.tgz
```

桌面端：**设置 → 插件 → 市场**，收录后直接搜 `dsh-corgi-pet`；收录前可以在插件页用同一个 `.tgz` 地址安装。

从源码安装、改代码：

```bash
# 1. 构建（仓库里已带 lib/，改代码才需要）
cd dsh-corgi-pet
npm install
npm run build

# 2. 装进 web profile
dsh plugin --profile web add /绝对路径/dsh-corgi-pet

# 3. 起 Web UI
dsh web
```

在 `http://127.0.0.1:3080` 里应该能看到对话区右下、输入框上方站着一只柯基。设置 → 插件里会出现「嗨皮 · 桌面柯基」条目。

本地开发时也可以不安装，用 overlay 只加载宿主半边：

```bash
pnpm dsh web --patch ./dev/cordis.yml
```

（`dev/cordis.yml` 里的路径要改成你机器上的绝对路径；overlay 不会加载浏览器半边。）

## 测试

一条命令跑完类型检查、构建和宿主冒烟测试：

```bash
npm test
```

也可以分步跑：

```bash
npm run typecheck   # tsc --noEmit
npm run build       # tsdown
npm run test:smoke  # node test/smoke.mjs
```

`test/smoke.mjs` 用假 `ctx` 启动插件，不依赖 dsh 和 API key，覆盖：

1. `pet_event` / `pet_remind` 注册；
2. 默认关闭识别、默认 idle；
3. 打开识别后模拟一轮对话，必须只出 `detected` 气泡、不能自动建提醒；
4. 确认后落一条 `source: detected` 的提醒；
5. 工具只返回 `{ok:true}`；
6. `/assets/pet-front.webp` 正常返回；
7. `turn/start` → thinking、`tool/call` → tool。

测试使用独立的临时 `DSH_HOME` 和端口 `43991`，不会动你真实的提醒数据。

浏览器半边需要真机看，步骤：

```bash
npm run build
DSH_HOME=/tmp/dsh-corgi-ui dsh plugin --profile web add /绝对路径/dsh-corgi-pet
DSH_HOME=/tmp/dsh-corgi-ui dsh web
```

打开 `http://127.0.0.1:3080`，检查：立绘、悬停快捷栏、点狗有反应、拖拽后刷新位置还在、「设置」面板三个开关可用。

## 端口与配置

浏览器半边通过 `127.0.0.1:43110` 轮询宿主。端口被占时可用环境变量改：

```bash
DSH_CORGI_PET_PORT=43120 dsh web
```

然后在宠物「设置 → 本地服务」里把地址改成 `43120`。设置项都存在插件自己的 `state.json`，不经过 dsh 的配置系统：

- 对话里的提醒识别（默认关）
- 喝水提醒 / 久坐提醒
- 工作时段、久坐间隔
- 安静 1 小时
- 它读到了什么 + 一键清空

## 工具

| 工具 | 参数 | 用途 |
| --- | --- | --- |
| `pet_event` | `state`, 可选 `note` | agent 主动告诉宠物当前状态（thinking / tool / waiting / done / error / idle） |
| `pet_remind` | `when`, `text` | 让宠物记一件事；`when` 接受「明天下午三点」「下周三」「半小时后」这类中文表达 |

两个工具都只返回 `{ok:true}`。这是故意的：返回值一旦带文案，模型就可能把它念进对话，等于绕了一圈做反向投递。

## 目录

```
dsh-corgi-pet/
├── package.json          # dsh.bundle + dsh.client 声明
├── cordis.patch.yml      # bundle 配置层，插入 dsh-corgi-pet 一行
├── assets/               # 三视角立绘（来自 ../assets/character/web）
├── locale/               # 插件页标题与描述
├── src/
│   ├── index.ts          # 宿主入口：工具注册、生命周期
│   ├── engine.ts         # 状态机、提醒调度、对话识别
│   ├── detector.ts       # 中文时间解析
│   ├── bridge.ts         # 127.0.0.1 回环 HTTP 桥
│   ├── types.ts          # 两边共用的状态形状
│   └── client/
│       ├── index.ts      # shell.overlay 注册 + 样式注入
│       ├── pet.tsx       # 狗、气泡、拖拽、设置面板
│       ├── api.ts        # 轮询与动作
│       └── styles.ts     # dshc- 前缀样式
├── test/smoke.mjs        # 宿主冒烟测试（npm test）
└── lib/                  # 构建产物（安装时直接加载）
```

## 为什么用回环 HTTP，不用 dsh Remote

dsh 的 Remote 端点要写 Host API controller，属于内部装配，跨版本容易碎；桌宠只需要「一份状态快照 + 三个动作」，在 `127.0.0.1` 上开一个小服务把耦合降到最低。服务只绑定回环地址，允许 `localhost` / `127.0.0.1` 来源的 CORS 请求，插件卸载时随 `ctx.effect` 关闭。

## 中文时间解析

分三档，和 v0.4 一致：

- 可解析：明天 / 后天 / 下周三 / 3月5日 / 15号 / 下午三点半 / 晚上八点 / 半小时后 / 两小时后
- 需确认：明天上午 / 下周 / 月底 → 给默认锚点，标签后加「（可改）」，气泡里让用户改
- 直接丢弃：晚点 / 有空 / 找个时间 / 尽快 / 过几天

四条硬规则也照做：基准时间取消息时间戳、过去时间直接丢、相对时间在建议那一刻换算成绝对时间、默认锚点必须显式写出来。

## 预渲染动画接入

动作动画来自 `pngseq_clean/` 的六组 PNG 序列（butterfly / jump / lie / roll / sigh / spin），每组 17 帧，按 9fps 编码成带 alpha 的 WebM。播放完回到正面立绘；默认每 5 分钟随机挑一个动作播一次，间隔可在设置里改。

目录结构：

```
pngseq_clean/          # 源序列，不随包发布
  jump/000.png ...
assets/anim/
  manifest.json
  jump.webm
  ...
```

`manifest.json` 的格式：

```json
{
  "butterfly": { "file": "butterfly.webm", "loop": false },
  "jump": { "file": "jump.webm", "loop": false },
  "lie": { "file": "lie.webm", "loop": false },
  "roll": { "file": "roll.webm", "loop": false },
  "sigh": { "file": "sigh.webm", "loop": false },
  "spin": { "file": "spin.webm", "loop": false }
}
```

动作与交互的对应：`spin` → 转圈快捷指令，`roll` → 摸摸，`jump` → 起身 / 完成，`sigh` → 出错，`lie` → 安静，`butterfly` → 提醒气泡。没有素材时按旧逻辑回退。

视频要求：

- VP9 编码、带 alpha 通道的 WebM，无音轨
- 17 帧按 9fps 编码（约 1.9 秒），播完停在最后一帧，由播放器切回立绘
- 透明背景、高度 176px（显示时统一缩到 88px），保证 Retina 清晰

由 PNG 序列编码：

```bash
ffmpeg -framerate 9 -i pngseq_clean/jump/%03d.png \
  -vf "scale=-1:176:flags=lanczos" \
  -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 30 -auto-alt-ref 0 \
  assets/anim/jump.webm
```

注意：预渲染素材只在正面、且没有转身/拖拽动作时接管；其余姿势仍走静态图，避免两套画风互相打架。

## 已知限制

1. **不是一个独立的桌面进程。** 它是 dsh Web UI 里的浮层：浏览器关掉、dsh 退出，狗和提醒都不在了。方案 v0.3 里的「开机自启 / 托盘常驻 / 崩溃自愈」在浏览器插件形态下做不到，需要独立的 Electron 壳才能兑现。
2. **默认位置在对话区右下、输入框上方**，避开左侧栏和发送按钮；位置可以拖，会记住，设置里也能一键复位。
3. **动作动画是 PNG 序列预渲染的**。六种动作各 17 帧、9fps，播完回到正面立绘；正面待机仍保留单张立绘切的 2.5D 微动（呼吸、歪头、耳抖、眨眼），转身是姿势图切换，达不到 Live2D 的关节质量。
4. **立绘和动作序列是 AI 生成的**，用于桌宠展示；如果要商用，请自行确认素材授权。
5. **识别是规则式的**，不是模型判断。误报靠置信度阈值（可解析 0.9 / 需确认 0.65）、同一指纹去重，以及连续拒绝 3 次后当天不再问来收敛。
6. **网页版和桌面端同时开着**时，只有先启动的实例持有实例锁、会发提醒和写状态；后启动的界面仍能显示，但不会重复提醒。桥接端口被占用时，后启动的界面会连到已有实例。
7. **天气需要联网**：IP 定位优先用国内接口（vore → pconline，拿不到再退回 ip-api），再取 open-meteo 的当天天气，只读、不做画像；断网或接口失败时，简报会退回不带天气的版本，不影响喝水 / 久坐提醒。

## 验证记录

- 宿主半边：用假 `ctx` 跑通工具注册、`session/event` → 状态映射、识别 → 气泡 → 确认 → 落盘，`/health`、`/state`、`/assets/*` 均正常。
- 浏览器半边：独立预览页确认立绘、气泡、设置面板、改时间输入框都正常。
- 真机：在隔离的 `DSH_HOME` 里装进 web profile，`dsh web` 启动后浮层出现在真实界面上，控制台无报错。

## 素材来源

`assets/pet-front.webp`、`pet-side.webp`、`pet-back.webp` 复制自 [`../assets/character/web/`](../assets/character/web/)，三张高度统一 688px，侧视在原型里额外放大了 8% 补偿头身比，这里沿用同一处理。
