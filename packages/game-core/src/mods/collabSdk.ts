import type { EngineMutator, RuleMod } from '../hooks';
import type {
  ActionTag,
  Card,
  CardFace,
  CardSide,
  CardValue,
  GameState,
  PlayerState,
  SelectableColor,
} from '../types';
import { getActiveFace } from '../types';
import { ClassicMod } from './classic';

/**
 * UNO 标准化联名版扩展开发脚手架 (Collab Mod Pack SDK)
 *
 * 设计目标：
 * 绝大多数官方联名版 UNO 均为「经典 108 张底牌 + 4~8 张主题专属特殊牌 + 1~2 条全局护盾/决斗规则 + 主题配色与卡面插画」。
 * 通过 defineCollabMod()，开发者只需填写一份声明式配置与单个卡牌效果函数，即可零侵入热接入引擎、Web 前端与安卓热加载。
 */

export type BaseDeckPreset = 'classic';
export type StandardFourColor = 'red' | 'yellow' | 'green' | 'blue';

export interface CollabSpecialCardTemplate {
  /** 唯一牌面值标识，建议以 collab_ 开头，例如 'collab_star_shield' */
  value: string;
  /** 'wild' 表示四色万能特殊牌；也可指定固定颜色或 'each_color'（四色各生成 count 张） */
  color: 'wild' | 'each_color' | StandardFourColor;
  /** 生成张数（当 color === 'each_color' 时表示每种颜色生成的张数；否则为总张数，通常为 4 张） */
  count: number;
  /** 计分分值（官方联名特殊牌通常为 50 分） */
  score: number;
  /** 卡面短标题（如「星穹护盾」） */
  title: string;
  /** 卡面矢量徽标字符或 Emoji（无外部插画时直接高清渲染） */
  badgeIcon: string;
  /** 手机端抽起卡牌 / PC 端悬停时展示的一句话技能说明 */
  skillDescription: string;
  /** 可选联名插画资源键名（对应 web-client/public/collab/<modId>/<assetKey>.svg 或 .png） */
  assetKey?: string;
  /** 打出时是否需要选择颜色（color === 'wild' 时默认 true） */
  needsColorChoice?: boolean;
  /** 打出时是否需要指定一名在场对手作为目标 */
  needsTargetOpponent?: boolean;
}

export interface CollabThemeConfig {
  /** 牌桌主色调 Hex */
  primaryHex: string;
  /** 强调光环色 Hex */
  accentHex: string;
  /** 牌桌背景 CSS 渐变 */
  tableGradient: string;
  /** 牌背与大厅角标文案 */
  badgeLabel: string;
}

export interface CollabCardRenderCard {
  id: string;
  color: StandardFourColor | 'wild';
  value: string;
  score: number;
  assetKey?: string;
  title?: string;
  skillDescription?: string;
  badgeIcon?: string;
  lightFace: {
    color: StandardFourColor | 'wild';
    value: string;
    score: number;
    assetKey?: string;
  };
}

export interface CollabEffectContext<TCard = CollabCardRenderCard> {
  actorId: string;
  targetPlayerId?: string;
  chosenColor?: StandardFourColor;
  players: Array<{
    id: string;
    nickname: string;
    hand: TCard[];
    eliminated?: boolean;
  }>;
  /** 联名模组专属动态键值状态槽（例如护盾计数 { shields: { p1: 1 } }） */
  collabState: Record<string, unknown>;
  /** 给指定玩家从摸牌堆抽 N 张牌 */
  drawCardsForPlayer: (playerId: string, count: number) => TCard[];
  /** 写入一条牌桌战况日志 */
  appendLog: (message: string) => void;
}

export interface CollabEffectResult {
  /** 是否跳过下家回合 */
  skipNextPlayer?: boolean;
  /** 是否令当前出牌者立即再出一回合 */
  extraTurnForActor?: boolean;
  /** 是否翻转出牌方向 */
  reverseDirection?: boolean;
  /** 向罚牌叠加池注入罚抽张数 */
  addPendingDraw?: number;
}

export interface CollabPenaltyInterceptContext {
  victimPlayerId: string;
  victimNickname: string;
  incomingDrawCount: number;
  collabState: Record<string, unknown>;
  appendLog: (message: string) => void;
}

export interface CollabModSpec {
  /** 模组唯一 ID，必须以 'collab-' 开头，例如 'collab-starlight' */
  id: `collab-${string}`;
  /** 大厅展示名称 */
  name: string;
  /** 大厅模式简介 */
  description: string;
  /** 基础底牌模板（默认标准 108 张经典底牌） */
  baseDeck?: BaseDeckPreset;
  /** 注入的联名专属特殊牌清单 */
  specialCards: CollabSpecialCardTemplate[];
  /** 主题皮肤配色 */
  theme: CollabThemeConfig;
  /** 开局初始化联名专属状态槽 */
  initCollabState?: () => Record<string, unknown>;
  /** 专属特殊牌结算钩子表：key 为 specialCard.value */
  effects: Record<
    string,
    (ctx: CollabEffectContext) => CollabEffectResult | void
  >;
  /** 可选：受罚摸牌前的护盾/反弹拦截钩子（返回修正后的实际摸牌张数，返回 0 表示完全免疫该次罚牌） */
  onBeforePenaltyDraw?: (ctx: CollabPenaltyInterceptContext) => number;
}

const FOUR_COLORS: readonly StandardFourColor[] = ['red', 'yellow', 'green', 'blue'];

/**
 * 构建经典 108 张基础底牌 + 联名专属扩充特殊牌的完整牌库。
 */
export function buildCollabDeck(spec: CollabModSpec): CollabCardRenderCard[] {
  const deck: CollabCardRenderCard[] = [];
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}_${String(seq++).padStart(3, '0')}`;
  const prefix = spec.id.replace(/[^a-z0-9]/gi, '_');

  // 1. 标准 108 张经典底牌
  const nums = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  for (const color of FOUR_COLORS) {
    deck.push({
      id: nextId(prefix),
      color,
      value: '0',
      score: 0,
      lightFace: { color, value: '0', score: 0 },
    });
    for (const n of nums) {
      const score = Number(n);
      for (let i = 0; i < 2; i++) {
        deck.push({
          id: nextId(prefix),
          color,
          value: n,
          score,
          lightFace: { color, value: n, score },
        });
      }
    }
    for (let i = 0; i < 2; i++) {
      for (const actionVal of ['skip', 'reverse', 'draw2'] as const) {
        deck.push({
          id: nextId(prefix),
          color,
          value: actionVal,
          score: 20,
          lightFace: { color, value: actionVal, score: 20 },
        });
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({
      id: nextId(prefix),
      color: 'wild',
      value: 'wild',
      score: 50,
      lightFace: { color: 'wild', value: 'wild', score: 50 },
    });
    deck.push({
      id: nextId(prefix),
      color: 'wild',
      value: 'wild_draw4',
      score: 50,
      lightFace: { color: 'wild', value: 'wild_draw4', score: 50 },
    });
  }

  // 2. 注入联名版专属特殊卡牌
  for (const tmpl of spec.specialCards) {
    const targetColors: Array<StandardFourColor | 'wild'> =
      tmpl.color === 'each_color' ? [...FOUR_COLORS] : [tmpl.color];

    for (const col of targetColors) {
      for (let i = 0; i < tmpl.count; i++) {
        deck.push({
          id: nextId(prefix),
          color: col,
          value: tmpl.value,
          score: tmpl.score,
          assetKey: tmpl.assetKey,
          title: tmpl.title,
          skillDescription: tmpl.skillDescription,
          badgeIcon: tmpl.badgeIcon,
          lightFace: {
            color: col,
            value: tmpl.value,
            score: tmpl.score,
            assetKey: tmpl.assetKey,
          },
        });
      }
    }
  }

  return deck;
}

/**
 * 声明并冻结校验一个标准化联名规则包。
 */
export function defineCollabMod(spec: CollabModSpec): CollabModSpec {
  if (!spec.id.startsWith('collab-')) {
    throw new Error(`联名包 ID 必须以 "collab-" 开头，当前为: ${spec.id}`);
  }
  return spec;
}

// ============================================================================
// 内置开箱即玩示范联名包：《星穹幻影联名版》(108 底牌 + 8 张专属技能万能牌 = 116 张)
// 后续添加新联名版时，复制此对象到新文件并注册进 COLLAB_MOD_REGISTRY 即可！
// ============================================================================

export const StarlightCollabMod = defineCollabMod({
  id: 'collab-starlight',
  name: '星穹护盾联名版',
  description:
    '官方联名框架示范包（116张）：新增 4 张「星穹护盾」万能牌（获得 1 层免罚护盾，自动抵消下一次 +2/+4 罚抽）与 4 张「引力决斗」万能牌（指定对手比拼最小手牌点数，败者摸 3 张）。',
  baseDeck: 'classic',
  theme: {
    primaryHex: '#0ea5e9',
    accentHex: '#38bdf8',
    tableGradient: 'radial-gradient(circle at center, #0f172a 0%, #082f49 55%, #020617 100%)',
    badgeLabel: 'STARLIGHT COLLAB',
  },
  specialCards: [
    {
      value: 'wild_collab_shield',
      color: 'wild',
      count: 4,
      score: 50,
      title: '星穹护盾',
      badgeIcon: '🛡️',
      skillDescription: '选定新颜色，并为自己充能 1 层「星穹护盾」（自动免疫抵消下一次遭受的罚牌）',
      assetKey: 'starlight_shield',
      needsColorChoice: true,
    },
    {
      value: 'wild_collab_duel',
      color: 'wild',
      count: 4,
      score: 50,
      title: '引力决斗',
      badgeIcon: '⚔️',
      skillDescription: '选定新颜色并与手牌最少的对手展开点数决斗，手中最小点数较低的一方罚摸 3 张牌',
      assetKey: 'starlight_duel',
      needsColorChoice: true,
      needsTargetOpponent: true,
    },
  ],
  initCollabState: () => ({
    shields: {} as Record<string, number>,
  }),
  effects: {
    wild_collab_shield: (ctx) => {
      const shields = (ctx.collabState.shields ?? {}) as Record<string, number>;
      shields[ctx.actorId] = (shields[ctx.actorId] ?? 0) + 1;
      ctx.collabState.shields = shields;
      const actor = ctx.players.find((p) => p.id === ctx.actorId);
      ctx.appendLog(
        `🛡️「${actor?.nickname ?? '玩家'}」展开了星穹护盾（当前护盾 ${shields[ctx.actorId]} 层）！`
      );
    },
    wild_collab_duel: (ctx) => {
      const actor = ctx.players.find((p) => p.id === ctx.actorId);
      const opponents = ctx.players.filter(
        (p) => p.id !== ctx.actorId && !p.eliminated
      );
      if (!actor || opponents.length === 0) return;

      const target =
        opponents.find((p) => p.id === ctx.targetPlayerId) ??
        [...opponents].sort((a, b) => a.hand.length - b.hand.length)[0]!;

      const minScoreOf = (hand: CollabCardRenderCard[]) => {
        if (hand.length === 0) return 99;
        return Math.min(...hand.map((c) => c.score ?? 0));
      };

      const actorPower = minScoreOf(actor.hand);
      const targetPower = minScoreOf(target.hand);
      // 平局或发起者点数更大则目标受罚，否则发起者反噬受罚
      const loser = actorPower >= targetPower ? target : actor;

      // 检查败者是否持有星穹护盾
      const shields = (ctx.collabState.shields ?? {}) as Record<string, number>;
      if ((shields[loser.id] ?? 0) > 0) {
        shields[loser.id] = Math.max(0, (shields[loser.id] ?? 1) - 1);
        ctx.collabState.shields = shields;
        ctx.appendLog(
          `⚔️ 引力决斗：「${actor.nickname}」vs「${target.nickname}」，「${loser.nickname}」触发星穹护盾抵消了 3 张决斗罚牌！`
        );
        return;
      }

      ctx.drawCardsForPlayer(loser.id, 3);
      ctx.appendLog(
        `⚔️ 引力决斗：「${actor.nickname}」(${actorPower}) vs「${target.nickname}」(${targetPower})，「${loser.nickname}」落败罚摸 3 张牌！`
      );
    },
  },
  onBeforePenaltyDraw: ({ victimPlayerId, victimNickname, incomingDrawCount, collabState, appendLog }) => {
    const shields = (collabState.shields ?? {}) as Record<string, number>;
    if ((shields[victimPlayerId] ?? 0) > 0 && incomingDrawCount > 0) {
      shields[victimPlayerId] = Math.max(0, (shields[victimPlayerId] ?? 1) - 1);
      collabState.shields = shields;
      appendLog(
        `🛡️「${victimNickname}」的星穹护盾破碎，完全抵消了 +${incomingDrawCount} 罚牌！`
      );
      return 0;
    }
    return incomingDrawCount;
  },
});

/**
 * 全局已注册联名包表：以后新增联名版只需在此数组追加一项即可自动出现在大厅与引擎中！
 */
export const COLLAB_MOD_REGISTRY: readonly CollabModSpec[] = [
  StarlightCollabMod,
];

export function getCollabModById(modId: string): CollabModSpec | undefined {
  return COLLAB_MOD_REGISTRY.find((m) => m.id === modId);
}

/** ---------------- 联名版 SDK -> 权威引擎 RuleMod 适配层 ---------------- */

const COLLAB_BASE_COLORS: StandardFourColor[] = ['red', 'yellow', 'green', 'blue'];

function isStandardFourColor(color: unknown): color is StandardFourColor {
  return (
    color === 'red' ||
    color === 'yellow' ||
    color === 'green' ||
    color === 'blue'
  );
}

function collabActionTags(value: string, color: StandardFourColor | 'wild'): ActionTag[] {
  if (/^[0-9]$/.test(value)) return ['number'];
  switch (value) {
    case 'skip':
      return ['action', 'skip'];
    case 'reverse':
      return ['action', 'reverse'];
    case 'draw2':
      return ['action', 'draw', 'stackable'];
    case 'wild':
      return ['wild', 'choose_color'];
    case 'wild_draw4':
      return ['wild', 'draw', 'stackable', 'choose_color', 'challengeable'];
    case 'wild_collab_shield':
    case 'wild_collab_duel':
      return ['wild', 'choose_color'];
    default:
      return color === 'wild' || value.startsWith('wild')
        ? ['wild', 'choose_color']
        : ['action', 'tag_collab'];
  }
}

function toCollabEngineCard(render: CollabCardRenderCard): Card {
  const face: CardFace = {
    color: render.color,
    value: render.value as CardValue,
    score: render.score,
    actionTags: collabActionTags(render.value, render.color),
    assetKey: render.assetKey,
    title: render.title,
    badgeIcon: render.badgeIcon,
    skillDescription: render.skillDescription,
    description: render.skillDescription,
  };
  return { id: render.id, lightFace: face };
}

function toCollabRenderCard(card: Card, side: CardSide): CollabCardRenderCard {
  const face = getActiveFace(card, side);
  const light = getActiveFace(card, 'light');
  return {
    id: card.id,
    color: face.color as StandardFourColor | 'wild',
    value: String(face.value),
    score: face.score,
    assetKey: face.assetKey,
    title: face.title,
    skillDescription: face.skillDescription,
    badgeIcon: face.badgeIcon,
    lightFace: {
      color: light.color as StandardFourColor | 'wild',
      value: String(light.value),
      score: light.score,
      assetKey: light.assetKey,
    },
  };
}

/**
 * 将 COLLAB_MOD_REGISTRY 中任意声明式联名包适配为引擎原生 RuleMod。
 * 牌库、特殊牌效果、护盾拦截与 UI 渲染元数据全部由 spec 驱动。
 */
export function createCollabRuleMod(spec: CollabModSpec): RuleMod {
  const standardColors: SelectableColor[] = [...COLLAB_BASE_COLORS];
  const requiredAssets = Array.from(
    new Set(
      spec.specialCards
        .map((card) => card.assetKey)
        .filter((key): key is string => Boolean(key))
    )
  );

  const applyEffect = (params: {
    state: GameState;
    actor: PlayerState;
    card: Card;
    value: string;
    chosenColor?: StandardFourColor;
    targetPlayerId?: string;
    mutator: EngineMutator;
  }): number => {
    const { state, actor, value, chosenColor, targetPlayerId, mutator } = params;
    const effect = spec.effects[value];
    if (!effect) return 1;

    const collabState = state.collabState;
    const result = effect({
      actorId: actor.id,
      targetPlayerId,
      chosenColor,
      players: state.players.map((p) => ({
        id: p.id,
        nickname: p.nickname,
        hand: p.hand.map((card) => toCollabRenderCard(card, state.table.activeSide)),
        eliminated: p.isEliminated,
      })),
      collabState,
      drawCardsForPlayer: (playerId, count) =>
        mutator
          .drawCards(playerId, count, 'COLLAB_EFFECT')
          .map((card) => toCollabRenderCard(card, state.table.activeSide)),
      appendLog: (message) => mutator.emitEvent('MOD_EFFECT', message, { actorId: actor.id }),
    });

    // 技能可能异步修改状态槽，确保引用回写
    state.collabState = collabState;

    let steps = 1;
    if (result?.reverseDirection) {
      state.table.direction = (state.table.direction * -1) as 1 | -1;
      mutator.emitEvent(
        'DIRECTION_REVERSED',
        `${actor.nickname} 的联名技能反转了出牌方向`,
        { actorId: actor.id }
      );
    }
    if (result?.skipNextPlayer) {
      steps = 2;
    }
    if (result?.extraTurnForActor) {
      steps = Math.max(1, mutator.getActivePlayers().length);
    }
    if (result?.addPendingDraw && result.addPendingDraw > 0) {
      state.table.pendingDrawStack += result.addPendingDraw;
      state.table.pendingDrawCount = state.table.pendingDrawStack;
      state.table.pendingDrawSourceValue = String(value) as CardValue;
    }
    return steps;
  };

  return {
    modId: spec.id,
    modName: spec.name,
    version: '1.0.0',
    description: spec.description,
    requiredAssets,
    defaultHouseRules: { ...ClassicMod.defaultHouseRules },
    getSelectableColors: () => [...standardColors],
    buildDeck: () => buildCollabDeck(spec).map(toCollabEngineCard),

    hooks: {
      onOpeningCard(ctx) {
        if (spec.effects[String(ctx.face.value)]) {
          return { action: 'REDRAW' };
        }
        return ClassicMod.hooks.onOpeningCard?.(ctx) ?? { action: 'ACCEPT' };
      },

      onValidatePlay(ctx) {
        return (
          ClassicMod.hooks.onValidatePlay?.(ctx) ?? {
            decision: 'DENY',
            reason: '未匹配任何联名版出牌规则',
          }
        );
      },

      onCardEffect(ctx) {
        const { state, actor, card, face, chosenColor, targetPlayerId, mutator } = ctx;
        const value = String(face.value);
        if (!spec.effects[value]) {
          return (
            ClassicMod.hooks.onCardEffect?.(ctx) ?? {
              handled: true,
              turnAdvanceSteps: 1,
            }
          );
        }

        const template = spec.specialCards.find((item) => item.value === value);
        const needsColor = template?.needsColorChoice ?? face.color === 'wild';
        if (needsColor) {
          if (!isStandardFourColor(chosenColor)) {
            state.phase = 'AWAITING_INTERACTION';
            state.table.pendingInteraction = {
              type: 'CHOOSE_COLOR',
              actorPlayerId: actor.id,
              sourceCardId: card.id,
              availableColors: [...standardColors],
              reason: 'WILD',
            };
            return { handled: true, turnAdvanceSteps: 0 };
          }
          state.table.activeColor = chosenColor;
          mutator.emitEvent(
            'COLOR_CHOSEN',
            `${actor.nickname} 将颜色指定为 ${chosenColor}`,
            { actorId: actor.id, meta: { color: chosenColor } }
          );
        }

        const steps = applyEffect({
          state,
          actor,
          card,
          value,
          chosenColor: isStandardFourColor(chosenColor) ? chosenColor : undefined,
          targetPlayerId,
          mutator,
        });
        return { handled: true, turnAdvanceSteps: steps };
      },

      onResolveInteraction(ctx) {
        const { state, actor, resolution, mutator } = ctx;
        const pending = state.table.pendingInteraction;
        if (
          pending?.type === 'CHOOSE_COLOR' &&
          resolution.type === 'CHOOSE_COLOR' &&
          pending.availableColors.includes(resolution.color) &&
          isStandardFourColor(resolution.color)
        ) {
          const sourceCard = state.discardPile.find(
            (card) => card.id === pending.sourceCardId
          );
          if (sourceCard) {
            const value = String(
              getActiveFace(sourceCard, state.table.activeSide).value
            );
            if (spec.effects[value]) {
              state.table.pendingInteraction = null;
              state.phase = 'PLAYING';
              state.table.activeColor = resolution.color;
              mutator.emitEvent(
                'COLOR_CHOSEN',
                `${actor.nickname} 将颜色指定为 ${resolution.color}`,
                { actorId: actor.id, meta: { color: resolution.color } }
              );
              const steps = applyEffect({
                state,
                actor,
                card: sourceCard,
                value,
                chosenColor: resolution.color,
                mutator,
              });
              mutator.advanceTurn(steps);
              return true;
            }
          }
        }

        return ClassicMod.hooks.onResolveInteraction?.(ctx) ?? false;
      },

      onRoundEnd(ctx) {
        ClassicMod.hooks.onRoundEnd?.(ctx);
      },
    },
  };
}
