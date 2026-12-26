# 阶段四（收官阶段）交付任务书：AI 机器人补位/托管、标准化联名版脚手架与合成音效打磨 (Phase 4 Final Pack)

在**阶段一（Classic + PC开服 + 房主控场）**、**阶段二（UNO Flip! + 毫不留情版）**与**阶段三（安卓通用 App + 双模直连 + 云端打包）**全部跑通的基础上，本增量包完成路线图最后一个收官阶段（Phase 4）：
1. **同构启发式 AI 机器人补位 & 断线/超时自动托管代打**（兼容 PC Node.js 与 Android QuickJS 沙盒）。
2. **标准化联名版扩展开发脚手架 (`collabSdk.ts`) + 开箱即玩的《星穹护盾联名版》示范规则包 + 5 分钟扩展指南 (`docs/COLLAB_MOD_GUIDE.md`)**。
3. **零外部音频体积占用的 Web Audio 实时合成音效引擎 (`soundEffects.ts`) 与牌桌操控栏 (`BotAndAudioControls.tsx`)**。

---

## 一、 预置模块清单（无冲突增量结构，已放入对应目录）

1. `packages/game-core/src/ai/botBrain.ts`
   - 纯 ES2020 同构启发式 AI 决策核心（无任何 `setTimeout` 或 Node 专有 API，100% 兼容 QuickJS）。
   - 完整支持 Classic、Flip（含明暗双面选色）、No Mercy（递增叠牌、颜色轮盘盲选、7 指定换手牌最少对手、同色全弃高优评估）与 Collab 联名包，支持自动抢喊 UNO 与抓漏喊 UNO，同时覆盖玩家主动开启的「临时托管」与「断线/30秒回合超时自动代打」。
2. `packages/game-core/src/mods/collabSdk.ts`
   - `defineCollabMod` 声明式联名版脚手架、`buildCollabDeck` 牌库生成器、`COLLAB_MOD_REGISTRY` 注册中心，以及内置完整可玩的示范联名包 `StarlightCollabMod`（《星穹护盾联名版》：108 经典底牌 + 4 张「星穹护盾」免罚护盾万能牌 + 4 张「引力决斗」比点罚摸万能牌 = 116 张）。
3. `packages/web-client/src/utils/soundEffects.ts`
   - 基于 Web Audio API 的实时合成音效引擎 `unoSfx`（包含选牌、出牌、摸牌、轮到你出牌双音提示、Flip 扫频翻面、随罚牌池层数升调的叠牌警报、UNO 三连号角、25 张爆牌淘汰与获胜琶音，自带 `localStorage` 静音记忆）。
4. `packages/web-client/src/components/BotAndAudioControls.tsx`
   - 集成「🔊 音效开关」、「🤖 玩家个人临时托管开关」、房主「断线/30s超时自动代打开关」以及大厅「+ 添加 AI 陪练 / 激进型 AI / 一键移除 AI」的一体化控制栏。
5. `docs/COLLAB_MOD_GUIDE.md`
   - 面向开发者的《5 分钟新增一套联名 UNO 扩展指南》。

---

## 二、 架构红线（继续严格遵守）

1. **QuickJS 纯同步兼容红线**：`packages/game-core`（含 `quickjs-entry.ts`）内部**严禁使用 `setTimeout` / `setInterval`**（Android QuickJS 裸沙盒无事件循环定时器）。AI 步进必须通过纯同步方法（如 `engine.stepAutomatedTurn(now)` / `HOST_STEP_BOT` 动作）触发，由宿主外层驱动节拍！
2. **包管理器兼容**：切勿在根目录 `package.json` 添加 `packageManager` 字段。

---

## 三、 对接实施步骤

### Step 1: 在 `@uno-party/game-core` 接入 AI 机器人、托管与联名版 SDK
1. **接入联名版注册表（`collabSdk.ts`）**：
   - 扩展规则模式 `modId` 支持 `'classic' | 'flip' | 'no-mercy' | `collab-${string}``（从 `COLLAB_MOD_REGISTRY` 动态查找联名模组配置，暴露 `COLLAB_MOD_REGISTRY` 供前端大厅自动渲染所有已注册联名包卡片）。
   - 当 `modId` 命中 `getCollabModById(modId)` 时：
     - 使用 `buildCollabDeck(collabSpec)` 生成牌库，并在牌局状态初始化 `collabState = collabSpec.initCollabState?.() ?? {}`（同步将玩家护盾层数等公开摘要如 `shields` 暴露在 `PlayerView` 中供 UI 展示护盾角标）。
     - 出牌合法性遵循经典颜色/数值/万能匹配；打出 `collabSpec.effects[cardValue]` 中定义的专属特殊牌时（若非尾牌直接获胜），调用对应 `effect(ctx)` 结算；当玩家即将承受罚牌摸牌时，若定义了 `collabSpec.onBeforePenaltyDraw`，先经过该钩子拦截（如消耗 1 层星穹护盾将本次罚抽张数抵消为 0 并清空 `pendingDrawCount`）。

2. **接入 AI 机器人席位管理与托管动作**：
   - 在玩家结构与 `PlayerView` 摘要中增加 `isBot?: boolean`、`botDifficulty?: 'normal' | 'aggressive'`、`isHosted?: boolean`、`shieldCount?: number`。
   - 在房间设置中增加 `autoHostAfk?: boolean`（默认 `true`）。
   - 在 `UnoEngine.dispatch` 中新增以下动作：
     - `ADD_BOT`：`{ type: 'ADD_BOT'; actorId: string; difficulty?: 'normal' | 'aggressive'; nickname?: string }`（仅房主在 `phase === 'lobby'` 可调用，创建 `isBot: true, connected: true` 的机器人座位，昵称自动从 `BOT_PRESET_NAMES` 选取不重复名称）。
     - `REMOVE_BOT`：`{ type: 'REMOVE_BOT'; actorId: string; botPlayerId: string }`（仅房主在大厅可移除机器人，局中也可复用 `HOST_KICK_PLAYER` 踢出机器人）。
     - `TOGGLE_PLAYER_HOSTING`：`{ type: 'TOGGLE_PLAYER_HOSTING'; actorId: string; hosted?: boolean }`（任意在场玩家可切换自己的 `isHosted` 临时托管状态，切换时刷新 `lastActiveAt`）。
     - `HOST_STEP_BOT`：`{ type: 'HOST_STEP_BOT'; actorId?: string; now?: number }`（或调用引擎公开方法 `engine.stepAutomatedTurn(now?: number)`）：
       - 内部增加 `600ms` 最小步进节流保护（测试环境下显式传入递增 `now` 或 `force: true` 时跳过节流），防止服务端定时器与房主前端心跳重复触发。
       - 调用 `computeNextAutomatedAction` 计算当前应执行的机器人/托管/超时动作并执行 `dispatch(chosen.action)`（若存在 `chosen.followUpAction` 如 `CALL_UNO` 则紧随其后一并执行！若 `DRAW_CARD` 后仍需自动结束回合也顺畅衔接，绝不卡回合）。
   - 在 `src/quickjs-entry.ts` 与 `src/index.ts` 中导出 `botBrain.ts`、`collabSdk.ts`，并确保 `UnoHostBridge` 完整支持 `ADD_BOT`、`REMOVE_BOT`、`TOGGLE_PLAYER_HOSTING`、`HOST_STEP_BOT` 及 `collab-starlight` 模式。

3. **新增阶段四单元测试（`packages/game-core/src/__tests__/phase4.test.ts`）**：
   - 测试 `StarlightCollabMod`：牌库严格 `116` 张（108 + 4 护盾 + 4 决斗）；打出 `wild_collab_shield` 获得护盾并在下次遭受 `+2/+4` 罚牌时成功抵消免罚；打出 `wild_collab_duel` 正常结算点数决斗。
   - 测试 AI 机器人与托管闭环：房主创建房间并添加 3 个 AI 机器人，分别在 `'classic'`、`'flip'`、`'no-mercy'`、`'collab-starlight'` 四种模式下循环调用自动步进直至分出胜负（`phase === 'finished'`），断言全程零报错、零死锁完赛！

### Step 2: 在 `apps/pc-host` 增加服务端 AI / 超时托管守护定时器
- 在 `apps/pc-host` 启动后挂载一个轻量 `setInterval(..., 750)`（在关服 `shutdown` 时清理）：当房间处于 `phase === 'playing'` 时调用引擎的自动步进方法；若返回本次确实执行了 AI 或超时托管动作，则立即向所有在线客户端点对点推送最新 `getPlayerView`！

### Step 3: 在 `packages/web-client` 接入联名卡面、AI 陪练面板、安卓房主 AI 心跳与合成音效
1. **大厅规则选择器自动接入联名包**：
   - 除「经典版」「UNO Flip!」「UNO 毫不留情版」外，遍历 `COLLAB_MOD_REGISTRY` 自动渲染联名模式选项（默认展示内置的 **「星穹护盾联名版」**），选中后牌桌应用其 `theme.tableGradient` 主题配色，卡牌组件自动渲染 `badgeIcon` / `title` / `skillDescription`（若存在 `/collab/<modId>/<assetKey>.svg|.png` 插画资源则叠加显示，加载失败优雅回退矢量图标），并在持有护盾的玩家座位旁显示 `🛡️×N` 护盾徽章。
2. **挂载 `BotAndAudioControls.tsx` 与双端兼容 AI 驱动心跳**：
   - 在大厅和牌桌控制区挂载 `BotAndAudioControls`（连接 `ADD_BOT`、`REMOVE_BOT`、`TOGGLE_PLAYER_HOSTING` 与 `autoHostAfk` 房规开关）。
   - **关键（保障安卓 App QuickJS 房主同样拥有丝滑 AI 节奏）**：在前端当 `isHost && phase === 'playing'` 时，启动一个 `850ms` 的 `useEffect` 定时检查——若当前回合玩家或挂起交互目标玩家是 `isBot`、`isHosted` 或已超时超过 30 秒，则自动通过 WebSocket 发送 `{ type: 'HOST_STEP_BOT' }` 动作驱动一步 AI 决策（配合引擎内的 600ms 节流锁，在 PC 端与服务端定时器互不冲突，在安卓 QuickJS 本地主机端无需任何原生定时器即可丝滑驱动机器人出牌！）。
3. **接入 `unoSfx` 视听反馈**：
   - 在玩家点击选牌（`tap`）、出牌（`play`）、摸牌（`draw`）、状态更新轮到自己回合（`turn`）、Flip 翻面（`flip`）、罚牌池增加（`penalty`，传入 `pendingDrawCount`）、有人喊 UNO（`uno`）、有人 25 张爆牌淘汰（`eliminated`）、本局决出胜者（`win`）时调用 `unoSfx.play(...)`（与 `triggerHaptic` 原生振动协同触发）。

### Step 4: 全量测试、构建与同步安卓资源
依次运行以下命令并确保零报错通过：
```bash
pnpm test
pnpm typecheck
pnpm build
pnpm run sync:android
```
