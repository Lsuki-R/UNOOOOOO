# UNO Party (`uno-party`) — Phase 1 完整可联机版本

跨平台、免注册、零云服务器成本的多规则 UNO 亲友联机系统。

## 当前已完成模块（Phase 1A + Phase 1B 完整闭环）

1. **`packages/game-core`（同构插件化规则核心）**：
   - 100% 纯净无平台依赖 TypeScript（同时输出 Node/Web 模块与安卓 QuickJS 沙盒单文件包 `game-core.quickjs.global.js`）。
   - 内置 **UNO 经典版（108 张官方牌库 + 完整细项房规）** 与 **UNO 联名扩展示范包 · 无敌星版（112 张，支持反弹累计罚牌池）**。
   - 内置基于防作弊安全视图的 **AI 机器人启发式决策器 (`computeBotAction`)**，支持单人随时拉机器人测试或牌局缺人补位。
2. **`apps/pc-host`（PC 本地权威主机 + 离线二维码 + Cloudflare 公网穿透）**：
   - 单端口同时承载静态前端与 `/ws` 权威 WebSocket 网关，严格按连接点对点下发 `engine.getPlayerView(playerId)` 并强制校验 `actorId`。
   - 自动扫描本机 Wi-Fi / 移动热点网卡生成**离线矢量二维码**（终端与网页同步展示）。
   - 内置 `CloudflareTunnelManager`，支持在大厅网页内**一键开启/关闭 `https://*.trycloudflare.com` 免费公网远程穿透**并一键复制微信群邀请口令。
3. **`packages/web-client`（手机竖屏 + PC 宽屏双态自适应牌桌前端）**：
   - **手机端（`< 960px` / 触屏）**：`100dvh` 安全区三段式牌桌、合法牌自动高亮上浮、**单击抽起预览技能 + 二次点击或向上轻划飞出卡牌（防滑屏误出牌）**、多牌自动双排/横向滑轨切换、一键按色/按数理牌、底部大按钮抽屉（Bottom Sheet）交互弹窗。
   - **PC 端（`>= 960px` / 键鼠）**：椭圆环形围绕座位 + 顺/逆时针动态光轨、鼠标悬停预览 + 单击秒出、右侧实时战况日志侧边栏、键盘快捷键（`Space` 抢喊/抓漏喊 UNO、`D` 摸牌/过牌、`S` 理牌、`1~4` 秒选颜色）。
   - 专门兼容非 HTTPS 局域网/手机热点环境（`http://192.168.x.x:8080`）的本地身份令牌持久化、微信切后台回前台秒级自动重连、以及零外部音频文件的 Web Audio API 合成音效与振动反馈。

## 一键构建与开服指令

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm start
```

启动后：
- **电脑本机游玩 / 房主管理**：浏览器打开 `http://localhost:8080`
- **同 Wi-Fi / 手机热点游玩**：手机系统浏览器直接扫描终端或网页大厅右侧显示的局域网二维码
- **异地公网远程游玩**：在网页大厅右侧点击 **【异地公网远程 -> 一键开启 Cloudflare 公网穿透】**（需本机装有 `cloudflared`，Windows 可运行 `winget install Cloudflare.cloudflared` 免费安装），一键复制生成的 `https://xxx.trycloudflare.com` 邀请口令发到微信群即可开玩！
