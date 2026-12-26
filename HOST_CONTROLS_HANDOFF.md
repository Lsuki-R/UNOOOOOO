# 增量交付任务书：房主控场与安全关服模块 (Host Controls Add-on)

本增量包在**阶段一（Phase 1B 可玩版）**基础上，为 `uno-party` 新增两项核心房主管理能力：
1. **一键关闭房间并安全退出本地服务进程**（`POST /api/host/shutdown` + 清理 Windows `cloudflared` 穿透进程树 + 全员断连防死循环重连）。
2. **房主局内控场管理**（**强制重开当前牌局 / 退回准备大厅** + **在线/离线/30秒回合挂机监控与安全踢人**）。

---

## 一、 预置模块清单（已放入对应目录，可直接引用或按项目现有类型微调）

1. `packages/game-core/src/hostManagement.ts`
   - 定义 `PlayerPresenceFields`、`HOST_RESTART_GAME`、`HOST_KICK_PLAYER`、`SYNC_PLAYER_PRESENCE` 动作类型。
   - 提供经过边界验证的纯函数：`computeTurnIndexAfterKick`（顺/逆时针踢出当前或任意位置玩家后的回合指针修正）与 `recycleKickedHandIntoDeck`（回收被踢玩家手牌并原地洗牌，保证总牌数守恒）。
2. `apps/pc-host/src/shutdown.ts`
   - 提供 `createShutdownHandler`：校验房主 `playerToken`（或空房状态下的本机回环请求），广播 `ROOM_CLOSED` 并以 `1000` (`HOST_SHUTDOWN`) 关闭所有客户端连接，在 Windows 下通过 `taskkill /PID <pid> /T /F` 彻底清理 `cloudflared.exe` 子进程树后延迟退出 Node 进程。
3. `apps/pc-host/src/kickDisconnect.ts`
   - 提供 `disconnectKickedPlayer`：清理被踢玩家服务端令牌映射，发送 `PLAYER_KICKED` 通知并以 `1000` (`KICKED_BY_HOST`) 主动断开其连接。
4. `packages/web-client/src/components/ShutdownRoomButton.tsx`
   - 带 3.5 秒自动复位二次确认的「关闭房间并退出服务」按钮，成功后展示全屏静态关服完成遮罩。
5. `packages/web-client/src/components/HostControlPanel.tsx`
   - 统一房主管理面板：集成「强制重开本局 / 退回准备大厅」、玩家在线/离线/回合超时挂机（>=30s）实时标签、带二次确认的「踢出」按钮，以及底部的关服按钮插槽。
6. `packages/web-client/src/components/RoomTerminatedOverlay.tsx`
   - 客户端终止遮罩：当普通玩家收到 `ROOM_CLOSED` 或 `PLAYER_KICKED` 时展示友好提示（被踢玩家支持一键刷新本地 `playerToken` 重新入房）。

---

## 二、 架构红线（必须严格遵守）

1. **权威主机防伪造**：`apps/pc-host` 接收客户端 WebSocket `ACTION` 时，必须用服务端当前连接认证绑定的 `playerId` 强制覆写 `action.actorId`，严禁信任前端传来的 `actorId`。
2. **点对点防作弊视图**：状态变更后必须对每个在线玩家单独调用 `engine.getPlayerView(playerId)` 点对点发送，禁止广播全量内部状态。
3. **牌库守恒与防卡死**：局中踢出玩家时，其手牌必须洗回摸牌堆；若涉及该玩家的挂起交互锁（如 `+4` 质疑窗口、漏喊 UNO 举报窗口等）必须同步解除；若踢人后在座玩家 `< 2` 人，自动结束本局退回 `lobby` 阶段。
4. **保持包管理器兼容**：**切勿**在根目录 `package.json` 中添加 `packageManager` 字段，确保当前环境的 `pnpm` 正常运行。

---

## 三、 对接实施步骤

### Step 1: 对接 `@uno-party/game-core`
1. 在 `packages/game-core/src/types.ts`（及公开的 `PlayerView` 玩家摘要结构）中补充 `connected?: boolean` 与 `lastActiveAt?: number`，并将 `HostManagementAction` 并入 `GameAction` 联合类型（从 `./hostManagement.js` 导出并在 `src/index.ts` 暴露）。
2. 在 `packages/game-core/src/engine.ts` 中：
   - 玩家入房（`JOIN_ROOM`）及每次执行合法牌局动作（出牌、摸牌、选色、喊 UNO、质疑等）时更新该玩家的 `connected = true` 与 `lastActiveAt = Date.now()`。
   - 接入 `SYNC_PLAYER_PRESENCE`：更新目标玩家的 `connected` 状态（重连上线时刷新 `lastActiveAt`）。
   - 接入 `HOST_RESTART_GAME`：校验 `action.actorId === state.hostId`；清理所有挂起状态/罚牌叠加栈/质疑锁；若 `mode === 'lobby'` 或玩家数 `< 2` 则重置回准备大厅，否则直接按当前房规重新洗牌发牌开新局。
   - 接入 `HOST_KICK_PLAYER`：校验房主身份且不可踢自己；移除目标玩家并清理引擎内的 `playerToken -> playerId` 绑定；若处于牌局进行中，调用 `recycleKickedHandIntoDeck` 回收手牌洗入摸牌堆，若剩余人数 `< 2` 退回大厅，否则调用 `computeTurnIndexAfterKick` 修正当前回合指针并清理关联挂起锁。
3. 在 `packages/game-core/src/__tests__/classic.test.ts`（或新建 `host-controls.test.ts`）新增单元测试：
   - 非房主调用重开/踢人被拒绝；
   - 局中踢出当前出牌玩家后回合指针按顺/逆时针正确顺延，且全场总牌数（摸牌堆+弃牌堆+所有玩家手牌）保持 108 张不变；
   - 双人局踢出对手后自动退回 `lobby`；
   - 房主执行 `HOST_RESTART_GAME` (`redeal` 与 `lobby`) 正常重置牌局。

### Step 2: 对接 `apps/pc-host`
1. 在 HTTP 服务路由中挂载 `POST /api/host/shutdown` 到 `createShutdownHandler`（传入 `httpServer`、`wss`、`getTunnelProcess`、`isHostToken`、`isRoomEmpty`）。
2. 在 WebSocket `connection` / `close` 生命周期中派发 `SYNC_PLAYER_PRESENCE` 并向全员推送最新视图。
3. 当客户端派发 `HOST_KICK_PLAYER` 成功时，调用 `disconnectKickedPlayer` 吊销被踢玩家的 token 映射，发送 `PLAYER_KICKED` 并以 `1000` (`KICKED_BY_HOST`) 关闭其 WebSocket，再向剩余玩家广播视图。

### Step 3: 对接 `packages/web-client`
1. 在 WebSocket 客户端通信层监听 `ROOM_CLOSED` 与 `PLAYER_KICKED` 消息（以及 `close` 事件 `reason === 'HOST_SHUTDOWN' | 'KICKED_BY_HOST'`）：一旦触发，立即关闭自动重连标志位，并渲染 `RoomTerminatedOverlay`。
2. 在房主可见的管理区域（准备大厅房主控制区、PC 宽屏右侧侧边栏、手机竖屏顶部菜单/底部管理抽屉）挂载 `HostControlPanel`（传入 `playerToken`、`isHost`、`phase`、`currentTurnPlayerId`、`players` 及动作派发回调）。

### Step 4: 全量校验
依次运行以下命令并确保零报错通过：
```bash
pnpm test
pnpm typecheck
pnpm build
```
