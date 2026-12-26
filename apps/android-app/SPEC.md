# `android-app`（阶段三实施目录）

本目录预留用于放置阶段三（Phase 3）的安卓建房 + 进房通用二合一原生工程（Kotlin + Ktor + QuickJS + `libcloudflared.so` + UDP 局域网自动搜房 + WebView 全屏牌桌）。
它将直接复用 `packages/game-core/dist/game-core.quickjs.global.js`、`packages/game-core/src/protocol.ts` 通信协议以及 `packages/web-client/dist/` 前端产物。
