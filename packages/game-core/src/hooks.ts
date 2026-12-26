// packages/game-core/src/hooks.ts

import {
  Card,
  CardFace,
  CardSide,
  GameEvent,
  GameState,
  HouseRules,
  InteractionResolution,
  PlayerState,
  SelectableColor,
} from './types';

/** 主机暴露给规则模组的安全操作助手，避免模组重复编写洗牌/抽牌底层代码 */
export interface EngineMutator {
  drawCards(playerId: string, count: number, reason?: string): Card[];
  advanceTurn(steps?: number): void;
  getNextActivePlayer(steps?: number, fromIndex?: number): PlayerState;
  getActivePlayers(): PlayerState[];
  /** 慈悲规则等通用淘汰入口：移出本轮并回收手牌，牌局仅剩 1 人时直接判胜 */
  eliminatePlayer(playerId: string, reason?: string): void;
  emitEvent(
    type: GameEvent['type'],
    message: string,
    extra?: { actorId?: string; targetId?: string; meta?: Record<string, unknown> }
  ): void;
}

/** 0. 开局首张翻牌校验钩子（如经典版翻到 +4 需塞回重洗） */
export interface OpeningCardHookContext {
  state: GameState;
  card: Card;
  face: CardFace;
  mutator: EngineMutator;
}

export type OpeningCardResult =
  | { action: 'REDRAW' }
  | { action: 'ACCEPT'; initialTurnAdvanceSteps?: number };

/** 1. OnTurnStart：回合前置判定钩子 */
export interface TurnStartHookContext {
  state: GameState;
  currentPlayer: PlayerState;
  mutator: EngineMutator;
}

/** 2. OnValidatePlay：出牌合法性与叠牌/抢出拦截校验钩子 */
export interface ValidatePlayHookContext {
  state: GameState;
  player: PlayerState;
  card: Card;
  face: CardFace;
  topDiscard: Card | null;
  isCurrentTurn: boolean;
}

export type PlayValidationResult =
  | { decision: 'ALLOW'; isJumpIn?: boolean }
  | { decision: 'DENY'; reason: string }
  | { decision: 'PASS' };

/** 3. OnCardEffect：卡牌技能连锁结算与弹窗暂停钩子 */
export interface CardEffectHookContext {
  state: GameState;
  actor: PlayerState;
  card: Card;
  face: CardFace;
  priorColor: SelectableColor;
  chosenColor?: SelectableColor;
  /** No Mercy 打出 7 时客户端直接指定的换牌目标 */
  targetPlayerId?: string;
  wasBluffing: boolean;
  mutator: EngineMutator;
}

export interface CardEffectResult {
  handled: boolean;
  turnAdvanceSteps?: number;
}

/** 4. OnHandChange：手牌数量变动钩子（用于 0 张获胜、1 张 UNO 窗口、No Mercy 25 张淘汰） */
export interface HandChangeHookContext {
  state: GameState;
  player: PlayerState;
  reason: 'PLAY' | 'DRAW' | 'PENALTY' | 'SWAP';
  mutator: EngineMutator;
}

/** 5. OnRoundEnd：单局结束计分钩子 */
export interface RoundEndHookContext {
  state: GameState;
  winner: PlayerState;
  mutator: EngineMutator;
}

/** 弹窗/底部抽屉交互响应钩子 */
export interface ResolveInteractionHookContext {
  state: GameState;
  actor: PlayerState;
  resolution: InteractionResolution;
  mutator: EngineMutator;
}

export interface ModHooks {
  onOpeningCard?: (ctx: OpeningCardHookContext) => OpeningCardResult;
  onTurnStart?: (ctx: TurnStartHookContext) => void;
  onValidatePlay?: (ctx: ValidatePlayHookContext) => PlayValidationResult;
  onCardEffect?: (ctx: CardEffectHookContext) => CardEffectResult;
  onHandChange?: (ctx: HandChangeHookContext) => void;
  onRoundEnd?: (ctx: RoundEndHookContext) => void;
  onResolveInteraction?: (ctx: ResolveInteractionHookContext) => boolean;
}

/** 标准规则包（Mod Pack）定义接口 */
export interface RuleMod {
  modId: string;
  modName: string;
  version: string;
  description?: string;
  requiredAssets?: string[];
  defaultHouseRules?: Partial<HouseRules>;
  getSelectableColors(side: CardSide): SelectableColor[];
  buildDeck(rng?: () => number): Card[];
  hooks: ModHooks;
}

/**
 * 联名版快速扩展组合器：
 * 在基础规则包（如 ClassicMod）之上追加联名专属牌与增量钩子，无需复制基础逻辑
 */
export interface CollabModExtension {
  modId: string;
  modName: string;
  version: string;
  description?: string;
  requiredAssets?: string[];
  defaultHouseRules?: Partial<HouseRules>;
  extraCards: () => Card[];
  hooks?: ModHooks;
}

export function composeMod(base: RuleMod, ext: CollabModExtension): RuleMod {
  return {
    modId: ext.modId,
    modName: ext.modName,
    version: ext.version,
    description: ext.description ?? base.description,
    requiredAssets: [...(base.requiredAssets ?? []), ...(ext.requiredAssets ?? [])],
    defaultHouseRules: {
      ...base.defaultHouseRules,
      ...ext.defaultHouseRules,
    },
    getSelectableColors: (side) => base.getSelectableColors(side),
    buildDeck: (rng) => [...base.buildDeck(rng), ...ext.extraCards()],
    hooks: {
      onOpeningCard: (ctx) =>
        ext.hooks?.onOpeningCard?.(ctx) ??
        base.hooks.onOpeningCard?.(ctx) ?? { action: 'ACCEPT' },
      onTurnStart: (ctx) => {
        base.hooks.onTurnStart?.(ctx);
        ext.hooks?.onTurnStart?.(ctx);
      },
      onValidatePlay: (ctx) => {
        if (ext.hooks?.onValidatePlay) {
          const res = ext.hooks.onValidatePlay(ctx);
          if (res.decision !== 'PASS') return res;
        }
        return (
          base.hooks.onValidatePlay?.(ctx) ?? {
            decision: 'DENY',
            reason: '未匹配任何出牌规则',
          }
        );
      },
      onCardEffect: (ctx) => {
        if (ext.hooks?.onCardEffect) {
          const res = ext.hooks.onCardEffect(ctx);
          if (res.handled) return res;
        }
        return (
          base.hooks.onCardEffect?.(ctx) ?? {
            handled: true,
            turnAdvanceSteps: 1,
          }
        );
      },
      onHandChange: (ctx) => {
        base.hooks.onHandChange?.(ctx);
        ext.hooks?.onHandChange?.(ctx);
      },
      onRoundEnd: (ctx) => {
        if (ext.hooks?.onRoundEnd) {
          ext.hooks.onRoundEnd(ctx);
        } else {
          base.hooks.onRoundEnd?.(ctx);
        }
      },
      onResolveInteraction: (ctx) => {
        if (ext.hooks?.onResolveInteraction?.(ctx)) return true;
        return base.hooks.onResolveInteraction?.(ctx) ?? false;
      },
    },
  };
}
