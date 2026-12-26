# AI Coding Agent 部署验收与后续阶段开发指南 (`AGENT_HANDOFF.md`)

你好，Agent！本交付包已完成 **Phase 1（Phase 1A `game-core` + Phase 1B `pc-host` & 双端自适应 `web-client`）** 的全部源码编写。

---

## 一、 当前立即执行的部署与验收步骤（Phase 1B）

请严格按以下顺序在项目根目录执行构建、验证与启动（**注意：严禁在根目录 `package.json` 中添加 `packageManager` 字段，以免触发 Windows 下新版 pnpm 的工作区策略报错**）：

1. **安装依赖**：
   ```bash
   pnpm install
   ```
2. **运行核心状态机与 AI 机器人单元测试（共 6 项核心测试套件）**：
   ```bash
   pnpm test
   ```
3. **全仓编译与严格 TypeScript 类型检查**：
   ```bash
   pnpm build
   pnpm typecheck
   ```
   - 确认 `packages/game-core/dist/game-core.quickjs.global.js`、`packages/web-client/dist/index.html`、`apps/pc-host/dist/index.js` 均成功生成且零报错。
4. **启动本地权威主机供用户真机验收**：
   ```bash
   pnpm --filter @uno-party/pc-host start
   ```
   - 启动后向用户汇报终端打印的 **`http://localhost:8080` 本机房主地址** 与 **`http://192.168.x.x:8080` 手机扫码局域网地址**（若用户电脑未安装 `cloudflared` 且需要测试公网远程穿透，可提示或协助执行 `winget install Cloudflare.cloudflared`）。

---

## 二、 严禁违反的 5 条架构红线（后续阶段开发必须遵守）

1. **`packages/game-core` 必须保持 100% 平台无关（Pure Isomorphic TS）**：严禁引入 `node:*` 或浏览器 `DOM` API，确保 `game-core.quickjs.global.js` 可直接运行在安卓 App 的 QuickJS 引擎中。
2. **权威主机防作弊**：严禁向任何客户端广播 `engine.getAuthoritativeState()`；必须按每个 WebSocket 连接绑定的 `playerId` 单独调用 `engine.getPlayerView(playerId)` 点对点下发，且服务端必须强制覆写 `action.actorId = session.playerId`。
3. **免注册与非 HTTPS 局域网兼容**：前端所有浏览器 API 调用（如 UUID 生成、剪贴板复制、Web Audio 解锁）必须兼容非安全上下文 `http://192.168.x.x:8080`。
4. **Web 端同时深度适配手机竖屏与 PC 宽屏**：所有新增玩法弹窗（如 Flip 选色、No Mercy `7` 换牌选人、颜色轮盘）必须同时适配手机端 Bottom Sheet 底部抽屉与 PC 端中央浮层。
5. **PC 与安卓主机协议同构**：`apps/pc-host` 与后续 `apps/android-app` 的 Ktor 服务必须共用 `packages/game-core/src/protocol.ts` 定义的消息结构。

---

## 三、 待用户验收 Phase 1 后推进的后续阶段

- **Phase 2（复杂官方变体规则包接入）**：
  - `packages/game-core/src/mods/flip.ts`：112 张明暗双面牌、`Flip` 全场翻面、`Draw 5`、`Skip Everyone`、`Wild Draw Color` 及前端明暗主题翻转动画与牌背透视开关。
  - `packages/game-core/src/mods/no-mercy.ts`：168 张毫不留情牌库、`+2/+4/+6/+10` 递增叠牌管线、手牌 ≥ 25 张慈悲爆牌淘汰、`7` 指定换牌、`0` 全员轮换手牌、`Discard All` 同色全弃、`Wild Color Roulette` 颜色轮盘。
- **Phase 3（安卓建房+进房二合一通用 App 与 GitHub Actions 自动打包 APK）**：
  - `apps/android-app`：Kotlin + Ktor + QuickJS + `jniLibs/arm64-v8a/libcloudflared.so` + UDP/mDNS 局域网免扫码搜房 + `/download` 离线热点扫码裂变装包 + 新联名卡面增量热加载。
  - `.github/workflows/build-apk.yml`：云端自动交叉编译 `libcloudflared.so` 并输出通用 `.apk`。
