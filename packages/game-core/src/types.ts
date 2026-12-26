// packages/game-core/src/types.ts

import type { HostManagementAction, PlayerPresenceFields } from './hostManagement';
import type { FlipCardFace } from './mods/flip';

/** 三种官方规则模式标识 */
export type OfficialModId = 'classic' | 'flip' | 'no-mercy';
/** 通过标准 SDK 注册的联名版标识 */
export type CollabModId = `collab-${string}`;
export type RuleModId = OfficialModId | CollabModId;
/** AI 机器人难度 */
export type BotDifficulty = 'normal' | 'aggressive';

/** 经典/明面四色 */
export type LightColor = 'red' | 'yellow' | 'green' | 'blue';
/** UNO Flip 暗面四色 */
export type DarkColor = 'pink' | 'teal' | 'orange' | 'purple';
/** 联名版自定义扩展色（使用前缀确保与 'wild' 在类型层面严格互斥） */
export type CustomColor = `custom_${string}`;

/** 玩家可选的激活颜色（不含未定色的 'wild'） */
export type SelectableColor = LightColor | DarkColor | CustomColor;
/** 卡面颜色定义 */
export type CardColor = SelectableColor | 'wild';

/** 当前激活牌面（经典与毫不留情固定为 light，Flip 可全局翻转） */
export type CardSide = 'light' | 'dark';

export type NumberValue = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type ClassicActionValue = 'skip' | 'reverse' | 'draw2' | 'wild' | 'wild_draw4';
export type FlipActionValue =
  | 'draw1'
  | 'draw5'
  | 'flip'
  | 'skip_everyone'
  | 'wild_draw2'
  | 'wild_draw_color';
export type NoMercyActionValue =
  | 'draw4'
  | 'draw6'
  | 'draw10'
  | 'wild_draw6'
  | 'wild_draw10'
  | 'discard_all'
  | 'wild_reverse_draw4'
  | 'wild_color_roulette';
export type CustomCardValue = `collab_${string}` | `wild_collab_${string}`;

export type CardValue =
  | NumberValue
  | ClassicActionValue
  | FlipActionValue
  | NoMercyActionValue
  | CustomCardValue;

export type ActionTag =
  | 'number'
  | 'action'
  | 'wild'
  | 'draw'
  | 'stackable'
  | 'skip'
  | 'reverse'
  | 'choose_color'
  | 'challengeable'
  | 'flip'
  | 'discard_all'
  | 'swap'
  | 'roulette'
  | 'draw_until_color'
  | 'skip_everyone'
  | `tag_${string}`;

/** 单面牌面元数据 */
export interface CardFace {
  color: CardColor;
  value: CardValue;
  /** 局末手牌结算分值 */
  score: number;
  /** 能力标签，供钩子管线做通用识别 */
  actionTags: ActionTag[];
  /** 联名版专属插画资源键（用于安卓旧版 App 增量热加载校验） */
  assetKey?: string;
  /** 联名特殊牌标题（如：星穹护盾） */
  title?: string;
  /** 联名特殊牌矢量徽标字符 / Emoji（无外部插画时直接渲染） */
  badgeIcon?: string;
  /** 联名特殊牌技能说明 */
  skillDescription?: string;
  /** 特殊牌一句话技能提示（供手机首次点击抽起 / PC 鼠标悬停时浮层显示） */
  description?: string;
}

/** 统一卡牌结构：支持单面牌与 UNO Flip 双面牌 */
export interface Card {
  id: string;
  lightFace: CardFace;
  darkFace?: CardFace;
}

/** 获取当前激活面属性 */
export function getActiveFace(card: Card, side: CardSide): CardFace {
  return side === 'dark' && card.darkFace ? card.darkFace : card.lightFace;
}

/** 获取背对面属性（用于 UNO Flip 拟真模式展示对手牌背） */
export function getOppositeFace(card: Card, side: CardSide): CardFace | undefined {
  if (!card.darkFace) return undefined;
  return side === 'light' ? card.darkFace : card.lightFace;
}

/** 可选细项房规配置 */
export interface HouseRules {
  /** 是否允许罚牌叠加（+2 叠 +2，+4 叠 +4） */
  allowStacking: boolean;
  /** 开启叠牌时，是否允许将 +4 叠在 +2 之上 */
  allowWildDraw4OnDraw2: boolean;
  /** 是否启用 +4 合法性质疑机制（仅在上家无当前激活色牌时打 +4 才算合法） */
  enableWildDraw4Challenge: boolean;
  /** 无牌可出摸牌时，是否强制“摸到能出为止” */
  drawUntilPlayable: boolean;
  /** 是否允许同色同点数/符号跨回合抢出（Jump-in） */
  allowJumpIn: boolean;
  /** UNO Flip 专属：是否向其他玩家公开手牌另一面的牌面信息 */
  revealFlipBackSide: boolean;
  /** UNO Flip! 拟真牌背开关：仅开启时才向对手下发非激活面（不含当前激活面与卡牌 ID） */
  revealBackFace: boolean;
  /** UNO Show 'Em No Mercy 慈悲淘汰上限（默认 25 张） */
  mercyLimit: number;
  /** 断线 / 30 秒回合超时后，房主自动托管代打 */
  autoHostAfk: boolean;
  /** 起始发牌张数（默认 7） */
  initialHandSize: number;
  /** 胜利目标分（0 表示单局决胜负；>0 如 500 表示多局累计积分制） */
  targetScore: number;
}

export const DEFAULT_CLASSIC_HOUSE_RULES: HouseRules = {
  allowStacking: true,
  allowWildDraw4OnDraw2: true,
  enableWildDraw4Challenge: true,
  drawUntilPlayable: false,
  allowJumpIn: false,
  revealFlipBackSide: false,
  revealBackFace: false,
  mercyLimit: 25,
  autoHostAfk: true,
  initialHandSize: 7,
  targetScore: 0,
};

/** 权威主机维护的完整玩家对象 */
export interface PlayerState extends PlayerPresenceFields {
  id: string;
  /** 免注册本地身份令牌（仅主机保存，用于切后台断线重连认领手牌，绝不下发给其他客户端） */
  playerToken: string;
  nickname: string;
  avatar: string;
  isHost: boolean;
  isBot: boolean;
  /** AI 机器人难度（仅机器人座位） */
  botDifficulty?: BotDifficulty;
  /** 玩家主动开启的临时托管代打 */
  isHosted?: boolean;
  /** 联名版护盾层数快照（由 collabState 同步） */
  shieldCount?: number;
  isConnected: boolean;
  /** 是否已在当前局淘汰（为 UNO No Mercy 25 张爆牌出局预留） */
  isEliminated: boolean;
  /** 与 isEliminated 同步的兼容别名 */
  eliminated?: boolean;
  /** Flip 拟真模式下可公开的牌背（仅客户端安全视图填充） */
  visibleBackFaces?: FlipCardFace[];
  hand: Card[];
  score: number;
}

/** 剩 1 张牌时的抢喊 UNO 与举报窗口 */
export interface UnoWindowState {
  targetPlayerId: string;
  calledBySelf: boolean;
}

/** 需要暂停回合等待玩家弹窗/底部抽屉确认的交互状态 */
export type PendingInteraction =
  | {
      type: 'CHOOSE_COLOR';
      actorPlayerId: string;
      sourceCardId: string;
      availableColors: SelectableColor[];
      reason: 'WILD' | 'WILD_DRAW4' | 'OPENING_WILD' | 'COLOR_ROULETTE';
      /** 主机私有上下文（如两步法打出 +4 选色前记录的虚张声势判定），裁剪视图时自动剥离 */
      secretMeta?: {
        priorColor: SelectableColor;
        wasBluffing: boolean;
      };
    }
  | {
      type: 'CHALLENGE_WILD_DRAW4';
      /** 被 +4 指定、需决定“接受罚牌 / 发起质疑 / 继续叠牌”的下家 */
      actorPlayerId: string;
      /** 打出 +4 的玩家 */
      offenderPlayerId: string;
      sourceCardId: string;
      priorColor: SelectableColor;
      declaredColor: SelectableColor;
      /** 【机密】上家出 +4 时手里是否藏有 priorColor 同色牌，下发客户端前剥离 */
      wasBluffing: boolean;
    }
  | {
      type: 'CHOOSE_TARGET_PLAYER';
      actorPlayerId: string;
      sourceCardId: string;
      candidatePlayerIds: string[];
      reason: string;
    }
  | {
      /** No Mercy Wild Color Roulette：由受罚下家盲选颜色 */
      type: 'CHOOSE_ROULETTE_COLOR';
      actorId: string;
      actorPlayerId: string;
      sourceCardId: string;
      availableColors: LightColor[];
    }
  | {
      /** No Mercy 打出 7：等待出牌者指定换牌对手 */
      type: 'CHOOSE_SWAP_TARGET';
      actorId: string;
      actorPlayerId: string;
      sourceCardId: string;
      candidatePlayerIds: string[];
    }
  | {
      type: 'CUSTOM_MOD';
      modId: string;
      interactionKey: string;
      actorPlayerId: string;
      payload: Record<string, unknown>;
      secretPayload?: Record<string, unknown>;
    };

/** 全局牌桌动态上下文 */
export interface TableContext {
  activeSide: CardSide;
  /** 与 activeSide 同步的兼容别名（Flip 当前明/暗面） */
  currentSide: CardSide;
  activeColor: SelectableColor;
  activeValue: CardValue;
  /** 出牌方向：1 顺时针，-1 逆时针 */
  direction: 1 | -1;
  currentPlayerIndex: number;
  /** 当前累计待结算罚牌数（如连续叠了三个 +2 则为 6） */
  pendingDrawStack: number;
  /** 与 pendingDrawStack 同步的公开累计罚牌数 */
  pendingDrawCount: number;
  /** No Mercy 最低叠牌门槛等级（2 / 4 / 6 / 10，无罚牌为 0） */
  activePenaltyTier: number;
  /** 当前罚牌链的源牌值（用于判定下一张叠牌门槛） */
  pendingDrawSourceValue: CardValue | null;
  /** 当前回合玩家是否已执行过常规摸牌 */
  hasDrawnThisTurn: boolean;
  /** 摸牌后若该牌可立即打出，锁定该牌 ID（玩家只能选择打出它或点“过牌”） */
  drawnPlayableCardId: string | null;
  unoWindow: UnoWindowState | null;
  pendingInteraction: PendingInteraction | null;
  roundWinnerId: string | null;
  gameWinnerId: string | null;
  /** 供联名版自由存取护盾、全局环境等扩展状态的键值槽 */
  customSlots: Record<string, unknown>;
}

export type GamePhase =
  | 'LOBBY'
  | 'PLAYING'
  | 'AWAITING_INTERACTION'
  | 'ROUND_END'
  | 'GAME_OVER';

export interface GameEvent {
  id: number;
  timestamp: number;
  type:
    | 'PLAYER_JOINED'
    | 'PLAYER_RECONNECTED'
    | 'PLAYER_LEFT'
    | 'ROUND_STARTED'
    | 'CARD_PLAYED'
    | 'JUMP_IN_PLAYED'
    | 'CARDS_DRAWN'
    | 'TURN_PASSED'
    | 'PLAYER_SKIPPED'
    | 'DIRECTION_REVERSED'
    | 'COLOR_CHOSEN'
    | 'WILD_DRAW4_CHALLENGED'
    | 'UNO_CALLED'
    | 'UNO_CAUGHT'
    | 'DECK_RESHUFFLED'
    | 'PLAYER_ELIMINATED'
    | 'ROUND_ENDED'
    | 'MOD_EFFECT';
  actorId?: string;
  targetId?: string;
  message: string;
  meta?: Record<string, unknown>;
}

/** 权威主机完整游戏状态 */
export interface GameState {
  roomId: string;
  modId: string;
  modName: string;
  modVersion: string;
  /** 当前规则包依赖的静态资源清单（供旧版安卓 App 比对并向房主热拉取缺失卡面） */
  requiredAssets: string[];
  /** 当前房主玩家 ID（房主管理指令的唯一权威校验依据） */
  hostId: string | null;
  phase: GamePhase;
  roundNumber: number;
  houseRules: HouseRules;
  players: PlayerState[];
  drawPile: Card[];
  discardPile: Card[];
  table: TableContext;
  /** 联名版专属动态状态槽（如星穹护盾层数 shields） */
  collabState: Record<string, unknown>;
  eventLog: GameEvent[];
}

/** 客户端发送给主机的标准动作指令 */
export type InteractionResolution =
  | { type: 'CHOOSE_COLOR'; color: SelectableColor }
  | { type: 'CHALLENGE_WILD_DRAW4'; decision: 'CHALLENGE' | 'ACCEPT' }
  | { type: 'CHOOSE_TARGET_PLAYER'; targetPlayerId: string }
  | { type: 'CUSTOM_MOD'; interactionKey: string; payload: Record<string, unknown> };

export type GameAction =
  | {
      type: 'JOIN_ROOM';
      playerToken: string;
      nickname: string;
      avatar?: string;
      isBot?: boolean;
    }
  | { type: 'RECONNECT_PLAYER'; playerToken: string }
  | { type: 'SET_PLAYER_CONNECTED'; actorId: string; isConnected: boolean }
  | { type: 'LEAVE_ROOM'; actorId: string }
  | { type: 'KICK_PLAYER'; actorId: string; targetPlayerId: string }
  | { type: 'RETURN_TO_LOBBY'; actorId: string }
  | { type: 'UPDATE_HOUSE_RULES'; actorId: string; rules: Partial<HouseRules> }
  | {
      type: 'SELECT_MOD';
      actorId: string;
      modId: string;
      rules?: Partial<HouseRules>;
    }
  | {
      type: 'UPDATE_ROOM_RULES';
      actorId: string;
      modId?: string;
      rules?: Partial<HouseRules>;
    }
  | { type: 'START_GAME'; actorId: string }
  | { type: 'START_NEXT_ROUND'; actorId: string }
  | {
      type: 'PLAY_CARD';
      actorId: string;
      cardId: string;
      chosenColor?: SelectableColor;
      /** No Mercy 打出 7 时可直接指定换牌目标 */
      targetPlayerId?: string;
      /** 出倒数第二张牌时可同步预喊 UNO */
      sayUno?: boolean;
    }
  | { type: 'DRAW_CARD'; actorId: string }
  | { type: 'PASS_AFTER_DRAW'; actorId: string }
  | { type: 'CALL_UNO'; actorId: string }
  | { type: 'CATCH_UNO'; actorId: string; targetPlayerId?: string }
  | {
      type: 'RESOLVE_INTERACTION';
      actorId: string;
      resolution: InteractionResolution;
    }
  | {
      type: 'RESOLVE_COLOR_ROULETTE';
      actorId: string;
      chosenColor: LightColor;
    }
  | {
      type: 'CHOOSE_SWAP_TARGET';
      actorId: string;
      targetPlayerId: string;
    }
  | {
      type: 'ADD_BOT';
      actorId: string;
      difficulty?: BotDifficulty;
      nickname?: string;
    }
  | {
      type: 'REMOVE_BOT';
      actorId: string;
      botPlayerId: string;
    }
  | {
      type: 'TOGGLE_PLAYER_HOSTING';
      actorId: string;
      hosted?: boolean;
    }
  | {
      type: 'HOST_STEP_BOT';
      actorId?: string;
      now?: number;
      force?: boolean;
    }
  | HostManagementAction;

export interface ActionDispatchResult {
  ok: boolean;
  error?: string;
  playerId?: string;
}

/** ---------------- 防作弊裁剪后的客户端安全视图 ---------------- */

export type PublicPendingInteraction =
  | Omit<Extract<PendingInteraction, { type: 'CHOOSE_COLOR' }>, 'secretMeta'>
  | Omit<Extract<PendingInteraction, { type: 'CHALLENGE_WILD_DRAW4' }>, 'wasBluffing'>
  | Extract<PendingInteraction, { type: 'CHOOSE_TARGET_PLAYER' }>
  | Extract<PendingInteraction, { type: 'CHOOSE_ROULETTE_COLOR' }>
  | Extract<PendingInteraction, { type: 'CHOOSE_SWAP_TARGET' }>
  | Omit<Extract<PendingInteraction, { type: 'CUSTOM_MOD' }>, 'secretPayload'>;

export interface PublicPlayerView extends PlayerPresenceFields {
  id: string;
  nickname: string;
  avatar: string;
  isHost: boolean;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  isHosted?: boolean;
  /** UNO 联名版护盾层数（UI 显示 🛡️×N） */
  shieldCount?: number;
  isConnected: boolean;
  isEliminated: boolean;
  /** 与 isEliminated 同步的兼容别名 */
  eliminated?: boolean;
  handCount: number;
  score: number;
  /** 仅本人座位携带完整手牌；其他玩家恒为 undefined */
  hand?: Card[];
  /** UNO Flip 开启 revealBackFace 时，展示对手手牌背面的非激活面（不含卡牌 ID） */
  visibleBackFaces?: FlipCardFace[];
  /** 旧字段兼容：与 visibleBackFaces 同源的非激活面信息 */
  revealedOppositeFaces?: CardFace[];
}

export interface ClientGameView {
  roomId: string;
  modId: string;
  modName: string;
  modVersion: string;
  requiredAssets: string[];
  phase: GamePhase;
  roundNumber: number;
  houseRules: HouseRules;
  viewerId: string;
  players: PublicPlayerView[];
  drawPileCount: number;
  discardPileCount: number;
  topDiscard: Card | null;
  table: Omit<TableContext, 'pendingInteraction'> & {
    pendingInteraction: PublicPendingInteraction | null;
  };
  /** 供手机端（上浮 6px 高亮）与 PC 端直接渲染的当前玩家合法可出卡牌 ID 集合 */
  legalCardIds: string[];
  canDraw: boolean;
  canPass: boolean;
  canCallUno: boolean;
  /** 当前可被举报漏喊 UNO 的玩家 ID 列表 */
  catchablePlayerIds: string[];
  eventLog: GameEvent[];
}
