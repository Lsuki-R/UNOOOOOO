# 阶段二交付任务书：高复杂度官方变体规则接入 (Phase 2: UNO Flip! & Show 'Em No Mercy)

本增量包在**阶段一（Classic + PC开服 + 自适应网页 + 房主控场）**验收通过的基础上，正式接入两套高复杂度官方变体规则包：
1. **`UNO Flip!`（双面翻转版，112 张双面牌库）**
2. **`UNO Show 'Em No Mercy`（毫不留情版，168 张扩充牌库 + 递增叠牌 + 25张爆牌淘汰 + 7/0换牌 + 颜色轮盘）**

---

## 一、 预置模块清单（已放置在对应目录）

1. `packages/game-core/src/mods/flip.ts`
   - 完整 112 张双面牌库构建器 `buildFlipDeck`（光明面红/黄/绿/蓝 + `draw1`/`skip`/`reverse`/`flip`/`wild`/`wild_draw2`；黑暗面粉/青/橙/紫 + `draw5`/`skip_everyone`/`reverse`/`flip`/`wild`/`wild_draw_color`）。
   - 双面激活面读取、全局 `Flip` 翻转结算 `resolveFlippedSideState`、暗面「抽至指定颜色」循环结算 `drawUntilTargetColor`、以及防作弊牌背裁剪 `sanitizeOpponentFlipBackFaces`（支持可选 `revealBackFace` 拟真房规开关）。
2. `packages/game-core/src/mods/noMercy.ts`
   - 完整 168 张官方毫不留情版牌库构建器 `buildNoMercyDeck`。
   - 递增罚牌叠加校验 `canStackNoMercyPenalty`（`+2` / `+4` / `+6` / `+10` 仅允许同级或更高等级罚牌拦截叠加）。
   - `Discard All` 同色全弃提取器、`0` 全员按方向轮换手牌 `rotateActiveHands`、`Wild Color Roulette` 颜色轮盘翻牌结算 `resolveColorRouletteDraw`、以及 `>= 25` 张慈悲淘汰判定 `shouldEliminateByMercyRule`。
3. `packages/web-client/src/components/VariantOverlays.tsx`
   - `SideAwareColorPicker`：支持光明面四色与黑暗面四色（粉/青/橙/紫）的自适应底部选色抽屉，同时复用于颜色轮盘盲选。
   - `TargetPlayerPickerModal`：打出 `7` 时指定在场对手交换手牌的目标选择抽屉。
   - `VariantStatusBanner`：牌桌实时状态横幅（显示 Flip 当前明/暗面、No Mercy 累计罚牌池如 `累计罚牌 +16`、以及手牌逼近 25 张淘汰线的红色警报）。

---

## 二、 架构红线（继续严格遵守）

1. **防作弊信息隔离**：
   - `UNO Flip!` 默认（`revealBackFace: false`）绝不向对手下发任何正反面手牌详情；仅当房主显式开启 `revealBackFace: true` 拟真开关时，才在对手摘要中下发朝外的**非激活面（背面）**，严禁下发当前激活面与真实卡牌 `id`。
   - 摸牌堆顺序在任何规则模式下均不得泄露给客户端。
2. **钩子化与规则解耦**：
   - 大厅支持房主在开局前随时切换规则模式（`classic` | `flip` | `no-mercy`）与细项房规开关（如 Flip 的「拟真牌背可见」、No Mercy 的淘汰上限默认 25 张、经典版叠牌开关），且在 `HOST_RESTART_GAME` (`lobby`) 退回大厅后可重新切换模式开新局。
3. **包管理器兼容**：切勿在根目录 `package.json` 添加 `packageManager` 字段。

---

## 三、 对接实施步骤

### Step 1: 升级 `@uno-party/game-core` 支持三套官方规则模组
1. **扩展状态与动作定义（`types.ts`）**：
   - 支持规则标识 `modId: 'classic' | 'flip' | 'no-mercy'`（保留对 `composeMod` 自定义联名包的扩展支持）。
   - 在桌面状态（Table State / PlayerView）中暴露：
     - `currentSide?: 'light' | 'dark'`（Flip 模式专用，默认 `'light'`）
     - `pendingDrawCount: number` 与 `activePenaltyTier: number`（当前累计待罚抽牌数与最低叠牌门槛等级）
     - `pendingInteraction?: { type: 'CHOOSE_ROULETTE_COLOR'; actorId: string } | { type: 'CHOOSE_SWAP_TARGET'; actorId: string } | ...`
   - 在玩家状态中暴露 `eliminated?: boolean`（No Mercy 爆牌淘汰标记）与可选的 `visibleBackFaces?: FlipCardFace[]`（Flip 拟真模式牌背）。
   - 新增或扩展大厅切换规则动作（如 `UPDATE_ROOM_RULES` / `SELECT_MOD`）以及局内交互动作：
     - `PLAY_CARD` 支持附加可选 `targetPlayerId?: string`（用于 No Mercy 打出 `7` 直接指定换牌对象，或分步选择目标）与 `chosenColor?: string`（支持 `red|yellow|green|blue` 及 Flip 暗面 `pink|teal|orange|purple`）。
     - `RESOLVE_COLOR_ROULETTE`：`{ type: 'RESOLVE_COLOR_ROULETTE'; actorId: string; chosenColor: 'red' | 'yellow' | 'green' | 'blue' }`（由被打出 `wild_color_roulette` 的受罚下家选择颜色，随即执行 `resolveColorRouletteDraw` 翻牌入其手牌并跳过其出牌回合，同时触发 25 张爆牌淘汰检查）。

2. **接入 `UNO Flip!` 状态流转（结合 `src/mods/flip.ts`）**：
   - 开局处于 `'light'` 光明面；若首张翻开的起始牌为 `flip`，立即触发一次翻面进入 `'dark'`。
   - 打出 `flip` 牌：调用 `resolveFlippedSideState` 切换 `currentSide`，全场手牌、摸牌堆与弃牌堆同步切换激活面，桌面 `activeColor` 更新为弃牌堆顶牌在新激活面下的颜色（若新面为 `wild`，按规则顺延或置为新面默认合法色）。
   - 打出 `skip_everyone`（暗面跳过所有人）：出牌权直接回到当前出牌玩家自己继续出牌（若该牌是玩家最后一张手牌则直接获胜）。
   - 打出 `draw1` / `draw5` / `wild_draw2`：按房规结算罚抽并跳过受罚者（若开启 `wild_draw_color` 质疑或直接结算：暗面 `wild_draw_color` 指定暗面四色之一后，受罚下家调用 `drawUntilTargetColor` 一直摸到该颜色牌为止并跳过回合）。

3. **接入 `UNO Show 'Em No Mercy` 状态流转（结合 `src/mods/noMercy.ts`）**：
   - **递增叠牌管线**：打出 `draw2`、`draw4`（有色）、`wild_reverse_draw4`、`wild_draw6`、`wild_draw10` 时，累加 `pendingDrawCount` 并更新 `activePenaltyTier = cardTier`；其中 `wild_reverse_draw4` 先翻转方向再将罚牌传给新方向的下家（双人局中翻转等效于把罚牌反弹或保持规则自洽：双人局 Reverse 等效 Skip，因此在双人局打出 `wild_reverse_draw4` 时受罚对象为对手或按官方双人规则处理，推荐在双人局中令方向反转后受罚目标指向**另一名对手**，避免自己罚自己！）。下家若无 `>= activePenaltyTier` 的罚牌或不愿叠加，执行摸牌动作一次性领走全部 `pendingDrawCount` 张牌并结束回合。
   - **特殊数字与功能牌**：
     - `discard_all`：调用 `extractDiscardAllMatches` 将手中所有同色牌一次性弃入弃牌堆（若一次性把手里剩余牌全弃光，直接获胜！若剩 1 张需正常进入喊 UNO 判定）。
     - `skip_everyone`：跳过所有其他在场玩家，当前玩家立即再获一个出牌回合。
     - `7`（指定换牌）：若在场未淘汰对手仅 1 人，可直接自动与该唯一对手交换手牌；若在场对手 `>= 2` 人，使用 `action.targetPlayerId`（或挂起 `CHOOSE_SWAP_TARGET` 交互）与目标未淘汰玩家完整互换手牌。
     - `0`（全员轮换）：调用 `rotateActiveHands` 在所有**未淘汰**玩家之间按当前 `direction` 同步轮换手牌。（注：换牌后若某玩家手牌变为 1 张，按宽容原则自动标记安全或给喊 UNO 窗口）。
     - `wild_color_roulette`：打出者不选色，直接挂起 `CHOOSE_ROULETTE_COLOR` 指向下一个未淘汰玩家；该受罚玩家提交 `RESOLVE_COLOR_ROULETTE` 选择四色之一后，调用 `resolveColorRouletteDraw` 连续翻牌入其手牌直至出现所选颜色的有色牌（Wild 不停），更新桌面 `activeColor = chosenColor`，并跳过该受罚玩家回合。
   - **25 张慈悲淘汰钩子（Mercy Rule）**：任何摸牌/受罚动作结束后，检查玩家手牌数是否 `>= 25`（或房规配置的 `mercyLimit`）。一旦达到：
     - 标记该玩家 `eliminated = true`，将其全部手牌洗回摸牌堆底部（保持牌库充裕），写入战况日志 `「XXX 手牌达到 N 张，触发慈悲规则爆牌淘汰！」`。
     - 后续回合流转自动跳过所有 `eliminated === true` 的座位（在场人数 `< 2` 时，唯一幸存的未淘汰玩家直接获胜结束本局！）；同样，房主踢人后若在场未淘汰玩家仅剩 1 人也直接判胜或回大厅。

4. **导出与单元测试（`src/index.ts` & `src/__tests__/variants.test.ts`）**：
   - 在 `src/index.ts` 导出 `flip.ts` 与 `noMercy.ts` 的全部公开类型和模组。
   - 新建 `packages/game-core/src/__tests__/variants.test.ts`，覆盖：
     1. `UNO Flip!` 牌库严格 112 张；打出 `flip` 后全场切换至 `dark` 面且颜色变为粉/青/橙/紫体系；`skip_everyone` 连出；`wild_draw_color` 抽至目标色停止；防作弊视图在 `revealBackFace` 开关下的裁剪正确性。
     2. `UNO No Mercy` 牌库严格 168 张；递增叠牌校验（`+2` 不可叠在 `+4` 上，`+6` 可叠在 `+4` 上累计 `+10`）；`discard_all` 一次性清空同色牌；`7` 指定换牌与 `0` 全员轮换；`wild_color_roulette` 遇到 Wild 不停直至指定有色牌停止；满 25 张牌立即淘汰且仅剩 1 名幸存者时直接获胜。

### Step 2: 检查 `apps/pc-host` 转发兼容性
- 确保服务端透传新增的大厅选模式指令、`RESOLVE_COLOR_ROULETTE`、`CHOOSE_SWAP_TARGET` 等动作（依然强制覆写 `action.actorId = authenticatedPlayerId`），并按每个玩家点对点推送 `getPlayerView(playerId)`。

### Step 3: 升级 `packages/web-client` 视觉与交互体验
1. **准备大厅模式选择器**：
   - 房主可在大厅一键切换 **「UNO 经典版 (Classic)」**、**「UNO Flip!（双面翻转）」**、**「UNO 毫不留情版 (No Mercy)」**，并展示当前模式的特色说明与专属房规开关（如 Flip 的「公开手牌背面（拟真模式）」开关、No Mercy 的「25张爆牌线」开关）。
2. **双面主题与矢量卡面扩展**：
   - 牌桌背景与矢量卡牌组件支持 Flip 黑暗面配色（`pink: #ec4899`、`teal: #14b8a6`、`orange: #f97316`、`purple: #a855f7` 及深紫暗夜牌桌底色切换过渡动画）。
   - 为新增特殊牌提供清晰图标/角标与中文悬停/抽起技能提示（`FLIP 翻面`、`+5`、`跳过全员`、`抽至指定色`、`同色全弃`、`+6`、`+10`、`反转+4`、`颜色轮盘`、`7 换牌`、`0 轮换`）。
3. **挂载 `VariantOverlays.tsx` 交互组件**：
   - 牌桌中部挂载 `VariantStatusBanner`（实时显示光明/黑暗面、累计罚牌池、爆牌警戒线）。
   - 万能选色与颜色轮盘受罚盲选统一接入 `SideAwareColorPicker`（键盘快捷键 `1~4` 同步兼容暗面四色）。
   - 在多人局打出 No Mercy 的 `7` 时弹出 `TargetPlayerPickerModal` 选择换牌对手。
   - 在手机竖屏手牌超过 12 张时，自动紧凑折叠/双排显示并保持「按颜色/点数一键理牌」顺畅可用，应对 No Mercy 接近 20+ 张手牌的高压场景；已淘汰玩家座位显示灰色「已爆牌淘汰」角标。

### Step 4: 全量测试与编译验证
依次执行并确保全部零报错通过：
```bash
pnpm test
pnpm typecheck
pnpm build
```
