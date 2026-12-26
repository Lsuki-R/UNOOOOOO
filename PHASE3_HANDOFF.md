# 阶段三交付任务书：安卓通用 App 封装、双模直连与云端自动打包 (Phase 3: Universal Android APK & Dual-Mode Networking)

在**阶段一（核心引擎 + PC 开服 + 自适应网页 + 房主控场）**与**阶段二（UNO Flip! + 毫不留情版）**完成后，本增量包正式交付**阶段三：「建房 + 进房二合一」的安卓通用 App (`apps/android-app`) 与 GitHub Actions 云端自动打包流水线 (`.github/workflows/build-apk.yml`)**。

---

## 一、 预置模块清单（无冲突增量结构，已放入对应目录）

1. **`packages/game-core/src/quickjs-entry.ts`**
   - 安卓 QuickJS 嵌入式沙盒桥接入口，向 `globalThis.UnoHostBridge` 暴露纯 JSON 字符串调用接口（`initRoom` / `handleClientPayload` / `getPlayerViewJson` / `getRoomSummaryJson` / `isHostToken`），严格执行 `actorId` 权威覆写与防作弊视图裁剪。**后续阶段四新增任何联名规则包均无需改动 Kotlin 代码。**
2. **`apps/pc-host/src/lanDiscovery.ts`**
   - 电脑端 UDP 局域网房间广播器（端口 `41234`，`UNO_PARTY_V1` 信令协议），与安卓 App 的 `LanRoomDiscovery.kt` 完全互通：电脑开服时，连入同一 Wi-Fi 的安卓 App 无需扫码即可自动发现房间卡片并一键入座。
3. **`packages/web-client/src/utils/nativeBridge.ts`**
   - 前端 `window.UnoNativeBridge` 原生桥接封装：支持原生触觉振动反馈 `triggerHaptic`、跨随机 `trycloudflare.com` 穿透域名的持久化 `playerToken` 与昵称读写、以及呼出房主迷你悬浮控制台。
4. **`scripts/sync-android-assets.mjs`**
   - 一键将 `game-core` 的 QuickJS 全局产物 (`game-core.quickjs.global.js`) 和 `web-client/dist` 同步进 `apps/android-app/app/src/main/assets/`，并自动计算 SHA-256 `bundleHash` 生成 `manifest.json`。
5. **`apps/android-app/`（完整 Kotlin 原生工程）**
   - **`NetworkUtils.kt`**：直接遍历底层 `NetworkInterface` 识别 `ap0` / `wlan` / `swlan` / `rndis` 等网卡 IPv4 与广播地址，彻底解决手机开启无网个人热点时 `WifiManager` 返回 `0.0.0.0` 的痛点。
   - **`LanRoomDiscovery.kt`**：集成房主端 UDP 广播器与玩家端 `MulticastLock` 自动搜房扫描器。
   - **`QuickJsEngineSandbox.kt` + `LocalUnoServer.kt`**：基于 Cash App QuickJS + Kotlin Ktor CIO 引擎的本地权威 HTTP/WebSocket 服务器，内置 `/api/manifest`（热加载指纹）、`/api/host-info`、`/api/host/shutdown`（联动停止安卓前台服务）以及 **`/download`（离线热点扫码裂变传包接口：直接流式输出本机已安装的 APK 供无网朋友浏览器下载安装）**。
   - **`CloudflaredTunnelManager.kt`**：从 `nativeLibraryDir` 直接拉起 `libcloudflared.so`（配合 `extractNativeLibs="true"` 绕过 Android 10+ SELinux 私有目录执行限制），注入 `GODEBUG=netdns=cgo` 与 `--protocol http2` 解决 5G 流量无 `/etc/resolv.conf` 的 DNS 解析痛点。
   - **`UnoHostService.kt`**：带 `PARTIAL_WAKE_LOCK` + 低延迟 `WifiLock` 的前台通知栏服务，切微信发链接或息屏不断连，点击关房立即彻底销毁进程零耗电。
   - **`MainActivity.kt` + `GameWebViewActivity.kt`**：建房/进房二合一控制台、全屏沉浸式 WebView、防全面屏侧滑误触退房、房主局内迷你悬浮球，以及**旧版 APK 增量热加载拦截器**（对比 `/api/manifest` 的 `bundleHash`：版本一致时从本地 APK `assets` 零延迟秒开省带宽；房主更新了新规则/联名包时自动直连热加载房主端最新前端与卡面，免重装 APK 即可同桌开玩）。
6. **`.github/workflows/build-apk.yml`**
   - 云端自动化流水线：无需在本地 Windows 安装十几 GB 的 Android Studio / SDK / NDK，推送到 GitHub 后自动执行 TypeScript 测试构建、资源同步、Android NDK 交叉编译 `libcloudflared.so`（带缓存加速），并打包输出可直接安装的签名通用安装包 `uno-party-universal-arm64.apk`。

---

## 二、 架构红线（继续严格遵守）

1. **包管理器兼容**：切勿在根目录 `package.json` 添加 `packageManager` 字段；注意 `apps/android-app` 是 Gradle 原生工程（不含 `package.json`），不会干扰 `pnpm` workspace。
2. **双端协议严格一致**：确保 `apps/pc-host` 与 `apps/android-app` (`LocalUnoServer.kt` + `quickjs-entry.ts`) 的 WebSocket 消息信封（`JOIN_ROOM`、`ACTION`、`STATE_UPDATE`、`PLAYER_KICKED`、`ROOM_CLOSED`）及 HTTP 接口（`/api/host-info`、`/api/manifest`、`/api/host/shutdown`）100% 对齐。

---

## 三、 对接实施步骤

### Step 1: 确认 `@uno-party/game-core` 的 QuickJS 全局 Bundle 构建配置
1. 检查 `packages/game-core/tsup.config.ts`（或构建脚本）与 `packages/game-core/src/quickjs-entry.ts`：
   - 确保 `quickjs-entry.ts` 与当前 `UnoEngine`（含阶段二的 `'classic' | 'flip' | 'no-mercy'` 规则切换机制、房主踢人/重开逻辑）完全对齐。若当前 `UnoEngine` 切换规则是通过特定构造函数参数或 `UPDATE_ROOM_RULES` / `SELECT_MOD` 动作实现的，在 `quickjs-entry.ts` 中确保完全一致且无任何 Node.js 专有依赖（纯 ES2020 标准库，QuickJS 100% 原生支持）。
   - 确保执行 `pnpm --filter @uno-party/game-core build` 时，除常规 ESM/CJS 产物外，还会使用 `tsup`（`format: ['iife']`, `platform: 'neutral'` 或 `'browser'`, `noExternal: [/.*/]`）将 `src/quickjs-entry.ts` 独立打包输出为 **`packages/game-core/dist/game-core.quickjs.global.js`**。
2. 在 `packages/game-core/src/__tests__/quickjs-bridge.test.ts` 中新增单元测试：
   - 验证 `UnoHostBridge.initRoom`、`handleClientPayload`（JOIN / ACTION `actorId` 强制覆写拦截 / PRESENCE / HOST_KICK_PLAYER）、`getPlayerViewJson` 与 `isHostToken` 在经典版、Flip、No Mercy 下均返回预期 JSON。

### Step 2: 在 `apps/pc-host` 接入局域网 UDP 广播与 `/api/manifest` 热加载清单
1. 在 `apps/pc-host` 服务启动时：
   - 读取 `packages/web-client/dist/manifest.json`（若不存在则回退默认清单），挂载 `GET /api/manifest` 返回该 JSON（带 `Access-Control-Allow-Origin: *`），使安卓 App 连入 PC 房间时同样支持本地静态加速与增量热加载判断。
   - 调用 `apps/pc-host/src/lanDiscovery.ts` 中的 `startLanRoomBroadcaster`，广播当前 PC 房间状态，并在 `shutdown.ts` 关服退出时顺手调用 `broadcaster.stop()`。

### Step 3: 在 `packages/web-client` 接入 `nativeBridge.ts` 与 WebSocket 消息对齐
1. 在 `packages/web-client` 中：
   - 使用 `src/utils/nativeBridge.ts` 中的 `getOrInitPlayerToken` 与 `getSavedNickname` / `saveNickname` 管理本地身份，确保安卓 App 玩家每次进不同随机穿透域名的房间都能自动保持昵称与重连令牌。
   - 在出牌、轮到自己回合、被罚牌、抢喊/被抓 UNO 等关键交互节点调用 `triggerHaptic('play' | 'turn' | 'penalty' | 'uno')` 提供清脆触感振动。
   - 检查前端 WebSocket 收发格式与安卓 `LocalUnoServer.kt` 对齐（核对 `STATE_UPDATE` / `JOINED` / `PLAYER_KICKED` / `ROOM_CLOSED` 字段名，若现有 `pc-host` 使用了特定字段名如 `state` 或 `view`，请将 `LocalUnoServer.kt` 第 `broadcastPlayerViews` / `handleIncomingWsFrame` 中的 JSON 字段名调整至与 `pc-host` 100% 相同！）。

### Step 4: 在根目录 `package.json` 补充安卓资源同步脚本并全量验证
1. 在根目录 `package.json` 的 `scripts` 中添加：
   ```json
   "sync:android": "node scripts/sync-android-assets.mjs",
   "build:android-assets": "pnpm build && node scripts/sync-android-assets.mjs"
   ```
2. 依次运行以下命令并确保零报错通过：
   ```bash
   pnpm test
   pnpm typecheck
   pnpm build
   pnpm sync:android
   ```
3. 确认 `apps/android-app/app/src/main/assets/engine/game-core.quickjs.global.js`、`apps/android-app/app/src/main/assets/web-client/index.html` 与 `apps/android-app/app/src/main/assets/manifest.json` 均已成功生成且非空（可在 `.gitignore` 中忽略自动同步生成的 `apps/android-app/app/src/main/assets/engine`、`assets/web-client`、`assets/manifest.json` 以及 `jniLibs/` 二进制产物，因为 GitHub Actions 每次打包都会自动执行最新构建与同步）。
