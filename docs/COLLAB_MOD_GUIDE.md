# UNO Party 联名版规则包扩展指南 (5 分钟新增一套联名 UNO)

得益于本项目的**同构插件化引擎 + QuickJS 沙盒 + 旧版安卓 APK 增量热加载**架构，你以后新增任何一套官方或自制联名版 UNO（例如马力欧、宝可梦、哈利波特、星穹铁道、赛博朋克等主题），**完全不需要修改安卓 Kotlin 原生代码，也不需要强制所有朋友重装 APK**。

---

## 一、 新增一套联名版的 3 个标准步骤

### 第 1 步：使用 `defineCollabMod` 定义联名规则包
打开 `packages/game-core/src/mods/collabSdk.ts`（或在 `packages/game-core/src/mods/` 下新建 `myCollab.ts`），复制 `StarlightCollabMod` 模板：

```ts
import { defineCollabMod } from './collabSdk';

export const MyThemeCollabMod = defineCollabMod({
  id: 'collab-my-theme', // 必须以 collab- 开头
  name: '我的主题联名版',
  description: '108 张经典底牌 + 4 张专属反弹护盾万能牌',
  baseDeck: 'classic',
  theme: {
    primaryHex: '#f59e0b',
    accentHex: '#fde047',
    tableGradient: 'radial-gradient(circle at center, #291d09 0%, #0f172a 85%)',
    badgeLabel: 'MY COLLAB',
  },
  specialCards: [
    {
      value: 'wild_collab_my_skill',
      color: 'wild',        // 支持 'wild' | 'each_color' | 'red' | 'yellow' | 'green' | 'blue'
      count: 4,             // 生成 4 张
      score: 50,
      title: '专属技能名',
      badgeIcon: '⚡',      // 无图片时自动渲染高清矢量徽标
      skillDescription: '选定新颜色，并令下家摸 2 张牌且自己再获一回合！',
      assetKey: 'my_skill', // 可选：对应 public/collab/collab-my-theme/my_skill.png
      needsColorChoice: true,
      needsTargetOpponent: false,
    },
  ],
  effects: {
    wild_collab_my_skill: (ctx) => {
      ctx.appendLog('⚡ 触发专属联名技能！');
      return {
        addPendingDraw: 2,
      };
    },
  },
});
```

### 第 2 步：注册进 `COLLAB_MOD_REGISTRY`
在 `packages/game-core/src/mods/collabSdk.ts` 底部的 `COLLAB_MOD_REGISTRY` 数组中加入你的新模组：

```ts
export const COLLAB_MOD_REGISTRY: readonly CollabModSpec[] = [
  StarlightCollabMod,
  MyThemeCollabMod, // <-- 新增这一行即可！大厅、AI 机器人、计分器全部自动适配
];
```

*(可选)* 如果你想为特殊牌配专属插画原画，只需把图片放到 `packages/web-client/public/collab/collab-my-theme/my_skill.png`（或 `.svg` / `.webp`），卡牌渲染层检测到 `assetKey` 后会自动叠加展示插画图层。

### 第 3 步：一键构建同步
在项目根目录终端运行：

```bash
pnpm test
pnpm build
pnpm run sync:android
```

- **电脑开服 (`pc-host`)**：直接启动，无论是浏览器玩家还是手持**旧版 APK** 的安卓朋友进房，都会自动通过 `bundleHash` 触发**增量热加载**，立即看到你的新联名模式与新卡牌！
- **更新你自己的安卓房主 APK**：将代码 `git push` 到 GitHub，等待 GitHub Actions 自动产出包含新联名包的最新 `uno-party-universal-arm64.apk` 覆盖安装到你自己手机即可。
