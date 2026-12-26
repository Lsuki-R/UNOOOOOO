import type { EngineMutator, RuleMod } from '../hooks';
import type {
  ActionTag,
  Card,
  CardFace,
  CardSide,
  DarkColor,
  LightColor,
  SelectableColor,
} from '../types';
import { getActiveFace } from '../types';

export type FlipSide = CardSide;
export type FlipCardColor = LightColor | DarkColor | 'wild';

export type FlipFaceValue =
  | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | 'draw1'
  | 'draw5'
  | 'skip'
  | 'skip_everyone'
  | 'reverse'
  | 'flip'
  | 'wild'
  | 'wild_draw2'
  | 'wild_draw_color';

export interface FlipCardFace {
  color: FlipCardColor;
  value: FlipFaceValue;
  score: number;
}

export interface FlipDualCard {
  id: string;
  lightFace: FlipCardFace;
  darkFace: FlipCardFace;
}

export const LIGHT_COLORS: readonly LightColor[] = ['red', 'yellow', 'green', 'blue'];
export const DARK_COLORS: readonly DarkColor[] = ['pink', 'teal', 'orange', 'purple'];

function shuffleArray<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function buildLightFaces(): FlipCardFace[] {
  const faces: FlipCardFace[] = [];
  const nums: FlipFaceValue[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  for (const color of LIGHT_COLORS) {
    for (const n of nums) {
      const score = Number(n);
      faces.push({ color, value: n, score }, { color, value: n, score });
    }
    for (let i = 0; i < 2; i++) {
      faces.push({ color, value: 'draw1', score: 10 });
      faces.push({ color, value: 'skip', score: 20 });
      faces.push({ color, value: 'reverse', score: 20 });
      faces.push({ color, value: 'flip', score: 20 });
    }
  }

  for (let i = 0; i < 4; i++) {
    faces.push({ color: 'wild', value: 'wild', score: 40 });
    faces.push({ color: 'wild', value: 'wild_draw2', score: 50 });
  }
  return faces; // 104 + 8 = 112 faces
}

function buildDarkFaces(): FlipCardFace[] {
  const faces: FlipCardFace[] = [];
  const nums: FlipFaceValue[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  for (const color of DARK_COLORS) {
    for (const n of nums) {
      const score = Number(n);
      faces.push({ color, value: n, score }, { color, value: n, score });
    }
    for (let i = 0; i < 2; i++) {
      faces.push({ color, value: 'draw5', score: 20 });
      faces.push({ color, value: 'skip_everyone', score: 30 });
      faces.push({ color, value: 'reverse', score: 20 });
      faces.push({ color, value: 'flip', score: 20 });
    }
  }

  for (let i = 0; i < 4; i++) {
    faces.push({ color: 'wild', value: 'wild', score: 40 });
    faces.push({ color: 'wild', value: 'wild_draw_color', score: 60 });
  }
  return faces; // 104 + 8 = 112 faces
}

/**
 * 构建标准 112 张 UNO Flip! 双面牌库。
 * 光明面与黑暗面通过当前对局 RNG 独立洗牌配对，避免背牌固定硬编码泄露。
 */
export function buildFlipDeck(rng: () => number = Math.random): FlipDualCard[] {
  const lights = buildLightFaces();
  const darks = shuffleArray(buildDarkFaces(), rng);

  return lights.map((lightFace, idx) => ({
    id: `flip_${String(idx + 1).padStart(3, '0')}`,
    lightFace,
    darkFace: darks[idx]!,
  }));
}

/**
 * 读取当前激活面的颜色、点数与分值。
 */
export function getActiveFlipFace(card: FlipDualCard, currentSide: FlipSide): FlipCardFace {
  return currentSide === 'dark' ? card.darkFace : card.lightFace;
}

/**
 * 读取卡牌背面的非激活面（仅在房规开启 revealBackFace 拟真模式时用于向对手展示牌背信息）。
 */
export function getInactiveFlipFace(card: FlipDualCard, currentSide: FlipSide): FlipCardFace {
  return currentSide === 'dark' ? card.lightFace : card.darkFace;
}

/**
 * 切换全局光明/黑暗面，并返回翻转后顶牌的新激活颜色（若顶牌翻面后为 wild，回退到该侧默认首色或要求保持合法色）。
 */
export function resolveFlippedSideState(params: {
  previousSide: FlipSide;
  topDiscardCard?: FlipDualCard;
}): { nextSide: FlipSide; nextActiveColor: LightColor | DarkColor } {
  const nextSide: FlipSide = params.previousSide === 'light' ? 'dark' : 'light';
  const fallbackColor: LightColor | DarkColor = nextSide === 'dark' ? 'pink' : 'red';

  if (!params.topDiscardCard) {
    return { nextSide, nextActiveColor: fallbackColor };
  }

  const activeFace = getActiveFlipFace(params.topDiscardCard, nextSide);
  if (activeFace.color === 'wild') {
    return { nextSide, nextActiveColor: fallbackColor };
  }
  return { nextSide, nextActiveColor: activeFace.color };
}

/**
 * 结算黑暗面「Wild Draw Color（抽至指定颜色）」：
 * 从摸牌堆连续抽牌，直到抽到一张在黑暗面下颜色等于 targetColor 的牌为止（万能牌不算匹配，需继续抽）。
 * 若牌堆抽空则由外部重洗弃牌堆补充后再继续，或达到上限安全停止。
 */
export function drawUntilTargetColor(params: {
  drawOneCard: () => FlipDualCard | undefined;
  targetColor: DarkColor;
  currentSide?: FlipSide;
  maxSafetyLimit?: number;
}): FlipDualCard[] {
  const {
    drawOneCard,
    targetColor,
    currentSide = 'dark',
    maxSafetyLimit = 120,
  } = params;

  const drawn: FlipDualCard[] = [];
  for (let step = 0; step < maxSafetyLimit; step++) {
    const card = drawOneCard();
    if (!card) break;
    drawn.push(card);
    const face = getActiveFlipFace(card, currentSide);
    if (face.color === targetColor) {
      break;
    }
  }
  return drawn;
}

/**
 * 防作弊视图裁剪辅助：
 * - 默认模式（revealBackFace = false）：对手完全不可见你的正反两面，仅见手牌张数。
 * - 拟真模式（revealBackFace = true）：还原线下实体双面牌体验，其他人仅能看到你手牌朝外的非激活面（背面），绝不泄露当前激活面与真实卡牌 ID。
 */
export function sanitizeOpponentFlipBackFaces(
  hand: FlipDualCard[],
  currentSide: FlipSide,
  revealBackFace: boolean
): FlipCardFace[] | undefined {
  if (!revealBackFace) return undefined;
  return hand.map((card) => ({ ...getInactiveFlipFace(card, currentSide) }));
}

/** ---------------- UNO Flip! 权威规则模组 ---------------- */

function isDarkFlipColor(color: string): color is DarkColor {
  return (DARK_COLORS as readonly string[]).includes(color);
}

function flipActionTags(value: FlipFaceValue): ActionTag[] {
  if (/^[1-9]$/.test(value)) return ['number'];
  switch (value) {
    case 'draw1':
    case 'draw5':
      return ['action', 'draw'];
    case 'wild_draw2':
      return ['wild', 'draw', 'choose_color'];
    case 'skip':
      return ['action', 'skip'];
    case 'skip_everyone':
      return ['action', 'skip', 'skip_everyone'];
    case 'reverse':
      return ['action', 'reverse'];
    case 'flip':
      return ['action', 'flip'];
    case 'wild':
      return ['wild', 'choose_color'];
    case 'wild_draw_color':
      return ['wild', 'draw', 'choose_color', 'draw_until_color'];
    default:
      return ['action'];
  }
}

function flipDescription(value: FlipFaceValue): string {
  switch (value) {
    case 'draw1':
      return '令下家摸 1 张牌并跳过其回合';
    case 'draw5':
      return '黑暗面专属：令下家摸 5 张牌并跳过其回合';
    case 'flip':
      return 'FLIP 翻面：全场所有手牌与牌堆立即切换到另一面';
    case 'skip_everyone':
      return '跳过其他所有玩家，你立即再获得一个出牌回合';
    case 'wild_draw2':
      return '指定颜色并令下家摸 2 张牌并跳过回合';
    case 'wild_draw_color':
      return '指定黑暗面颜色，下家连续摸牌直到抽到该颜色（万能牌不停）并跳过回合';
    case 'skip':
      return '跳过下家本回合';
    case 'reverse':
      return '反转出牌方向';
    case 'wild':
      return '指定接下来的激活颜色';
    default:
      return '';
  }
}

function toFlipEngineFace(face: FlipCardFace): CardFace {
  return {
    color: face.color,
    value: face.value,
    score: face.score,
    actionTags: flipActionTags(face.value),
    description: flipDescription(face.value),
  };
}

/** 将双面牌库转换为权威引擎统一 Card 结构 */
export function buildFlipEngineDeck(rng: () => number = Math.random): Card[] {
  return buildFlipDeck(rng).map((card) => ({
    id: card.id,
    lightFace: toFlipEngineFace(card.lightFace),
    darkFace: toFlipEngineFace(card.darkFace),
  }));
}

function drawUntilFlipColor(
  state: { table: { activeSide: FlipSide } },
  victimId: string,
  targetColor: DarkColor,
  mutator: EngineMutator
): FlipDualCard[] {
  return drawUntilTargetColor({
    drawOneCard: () => {
      const [drawn] = mutator.drawCards(victimId, 1, 'FLIP_WILD_DRAW_COLOR');
      return drawn as unknown as FlipDualCard | undefined;
    },
    targetColor,
    currentSide: state.table.activeSide,
  });
}

export const FlipMod: RuleMod = {
  modId: 'flip',
  modName: 'UNO Flip! 双面翻转版',
  version: '2.0.0',
  description: '112 张明暗双面牌库，打出 Flip 全场翻面，暗面 +5、跳过全员与抽至指定色',
  defaultHouseRules: {
    allowStacking: false,
    allowWildDraw4OnDraw2: false,
    enableWildDraw4Challenge: false,
    drawUntilPlayable: false,
    allowJumpIn: false,
    revealFlipBackSide: false,
    revealBackFace: false,
  },
  getSelectableColors: (side) =>
    [...(side === 'dark' ? DARK_COLORS : LIGHT_COLORS)] as SelectableColor[],
  buildDeck: (rng) => buildFlipEngineDeck(rng),

  hooks: {
    onOpeningCard({ state, card, face, mutator }) {
      const firstPlayer = state.players[state.table.currentPlayerIndex];
      const previousSide = state.table.activeSide;

      if (face.value === 'flip') {
        const flipped = resolveFlippedSideState({
          previousSide,
          topDiscardCard: card as unknown as FlipDualCard,
        });
        state.table.activeSide = flipped.nextSide;
        state.table.currentSide = flipped.nextSide;
        state.table.activeColor = flipped.nextActiveColor;
        state.table.activeValue = getActiveFace(card, flipped.nextSide).value;
        mutator.emitEvent('MOD_EFFECT', '开局底牌为翻转牌，全场直接切换至黑暗面！');
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 0 };
      }

      if (face.color === 'wild') {
        // 开局万能牌由首位玩家指定颜色；wild_draw2 的颜色结算在交互响应中继续执行
        state.phase = 'AWAITING_INTERACTION';
        state.table.pendingInteraction = {
          type: 'CHOOSE_COLOR',
          actorPlayerId: firstPlayer.id,
          sourceCardId: card.id,
          availableColors: [...LIGHT_COLORS],
          reason: 'OPENING_WILD',
        };
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 0 };
      }

      state.table.activeColor = face.color;

      if (face.value === 'skip') {
        mutator.emitEvent(
          'PLAYER_SKIPPED',
          `开局底牌为跳过，${firstPlayer.nickname} 被跳过首回合`,
          { targetId: firstPlayer.id }
        );
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 1 };
      }

      if (face.value === 'reverse') {
        state.table.direction = (state.table.direction * -1) as 1 | -1;
        mutator.emitEvent('DIRECTION_REVERSED', '开局底牌为反转，出牌方向已调转');
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 1 };
      }

      if (face.value === 'skip_everyone') {
        mutator.emitEvent('MOD_EFFECT', '开局底牌跳过所有人，仍由首位玩家出牌');
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 0 };
      }

      if (face.value === 'draw1') {
        mutator.drawCards(firstPlayer.id, 1, 'OPENING_DRAW1');
        mutator.emitEvent(
          'PLAYER_SKIPPED',
          `开局底牌为 +1，${firstPlayer.nickname} 摸 1 张牌并跳过首回合`,
          { targetId: firstPlayer.id }
        );
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 1 };
      }

      return { action: 'ACCEPT', initialTurnAdvanceSteps: 0 };
    },

    onValidatePlay({ state, card, face, topDiscard, isCurrentTurn }) {
      const { table, houseRules } = state;
      const side = table.activeSide;

      if (!isCurrentTurn) {
        if (houseRules.allowJumpIn && table.pendingDrawStack === 0 && topDiscard) {
          const topFace = getActiveFace(topDiscard, side);
          if (
            face.color !== 'wild' &&
            face.color === topFace.color &&
            face.value === topFace.value
          ) {
            return { decision: 'ALLOW', isJumpIn: true };
          }
        }
        return { decision: 'DENY', reason: '还没轮到你的出牌回合' };
      }

      if (table.hasDrawnThisTurn && table.drawnPlayableCardId !== card.id) {
        return {
          decision: 'DENY',
          reason: '摸牌后仅可打出刚摸到的那张牌，或选择结束回合',
        };
      }

      if (face.actionTags.includes('wild')) {
        return { decision: 'ALLOW' };
      }

      if (face.color === table.activeColor || face.value === table.activeValue) {
        return { decision: 'ALLOW' };
      }

      return { decision: 'DENY', reason: '所选卡牌与当前激活颜色或符号不匹配' };
    },

    onCardEffect({ state, actor, card, face, chosenColor, mutator }) {
      const side = state.table.activeSide;
      const selectableColors = [...FlipMod.getSelectableColors(side)];

      const resolveWildColorAndPenalty = (): { handled: boolean; turnAdvanceSteps: number } => {
        if (!chosenColor || !selectableColors.includes(chosenColor)) {
          state.phase = 'AWAITING_INTERACTION';
          state.table.pendingInteraction = {
            type: 'CHOOSE_COLOR',
            actorPlayerId: actor.id,
            sourceCardId: card.id,
            availableColors: selectableColors,
            reason: 'WILD',
          };
          return { handled: true, turnAdvanceSteps: 0 };
        }

        state.table.activeColor = chosenColor;
        mutator.emitEvent('COLOR_CHOSEN', `${actor.nickname} 将颜色指定为 ${chosenColor}`, {
          actorId: actor.id,
          meta: { color: chosenColor },
        });

        if (face.value === 'wild_draw2') {
          const victim = mutator.getNextActivePlayer(1);
          const drawn = mutator.drawCards(victim.id, 2, 'FLIP_WILD_DRAW2');
          mutator.emitEvent(
            'PLAYER_SKIPPED',
            `${victim.nickname} 被 Wild Draw 2 罚摸 ${drawn.length} 张牌并跳过回合`,
            { actorId: actor.id, targetId: victim.id }
          );
          return { handled: true, turnAdvanceSteps: 2 };
        }

        if (face.value === 'wild_draw_color' && isDarkFlipColor(chosenColor)) {
          const victim = mutator.getNextActivePlayer(1);
          const drawn = drawUntilFlipColor(state, victim.id, chosenColor, mutator);
          mutator.emitEvent(
            'PLAYER_SKIPPED',
            `${victim.nickname} 被 Wild Draw Color 连续翻牌 ${drawn.length} 张（抽至${chosenColor}）并跳过回合`,
            { actorId: actor.id, targetId: victim.id }
          );
          return { handled: true, turnAdvanceSteps: 2 };
        }

        return { handled: true, turnAdvanceSteps: 1 };
      };

      switch (face.value) {
        case 'flip': {
          const topCard = card;
          const flipped = resolveFlippedSideState({
            previousSide: side,
            topDiscardCard: topCard as unknown as FlipDualCard,
          });
          state.table.activeSide = flipped.nextSide;
          state.table.currentSide = flipped.nextSide;
          state.table.activeColor = flipped.nextActiveColor;
          state.table.activeValue = getActiveFace(topCard, flipped.nextSide).value;
          mutator.emitEvent(
            'MOD_EFFECT',
            `${actor.nickname} 打出 FLIP 翻转牌，全场切换至${flipped.nextSide === 'dark' ? '黑暗面' : '光明面'}！`,
            { actorId: actor.id, meta: { side: flipped.nextSide } }
          );
          return { handled: true, turnAdvanceSteps: 1 };
        }

        case 'skip': {
          const skipped = mutator.getNextActivePlayer(1);
          mutator.emitEvent('PLAYER_SKIPPED', `${skipped.nickname} 的回合被跳过`, {
            actorId: actor.id,
            targetId: skipped.id,
          });
          return { handled: true, turnAdvanceSteps: 2 };
        }

        case 'reverse': {
          state.table.direction = (state.table.direction * -1) as 1 | -1;
          const activeCount = mutator.getActivePlayers().length;
          mutator.emitEvent(
            'DIRECTION_REVERSED',
            activeCount === 2
              ? `${actor.nickname} 打出反转牌（双人局等效跳过对手，继续出牌）`
              : `${actor.nickname} 打出反转牌，出牌顺序已调转`,
            { actorId: actor.id }
          );
          return { handled: true, turnAdvanceSteps: activeCount === 2 ? 2 : 1 };
        }

        case 'skip_everyone': {
          const activeCount = mutator.getActivePlayers().length;
          mutator.emitEvent(
            'MOD_EFFECT',
            `${actor.nickname} 打出 Skip Everyone，跳过其他所有玩家继续出牌！`,
            { actorId: actor.id }
          );
          return { handled: true, turnAdvanceSteps: Math.max(1, activeCount) };
        }

        case 'draw1':
        case 'draw5': {
          const count = face.value === 'draw1' ? 1 : 5;
          const victim = mutator.getNextActivePlayer(1);
          mutator.drawCards(victim.id, count, `FLIP_${face.value.toUpperCase()}`);
          mutator.emitEvent(
            'PLAYER_SKIPPED',
            `${victim.nickname} 被罚摸 ${count} 张牌并跳过回合`,
            { actorId: actor.id, targetId: victim.id }
          );
          return { handled: true, turnAdvanceSteps: 2 };
        }

        case 'wild':
        case 'wild_draw2':
        case 'wild_draw_color':
          return resolveWildColorAndPenalty();

        default:
          return { handled: true, turnAdvanceSteps: 1 };
      }
    },

    onResolveInteraction({ state, actor, resolution, mutator }) {
      const interaction = state.table.pendingInteraction;
      if (!interaction) return false;

      if (interaction.type !== 'CHOOSE_COLOR' || resolution.type !== 'CHOOSE_COLOR') {
        return false;
      }
      if (!interaction.availableColors.includes(resolution.color)) {
        return false;
      }

      const sourceCard = state.discardPile.find((c) => c.id === interaction.sourceCardId);
      const sourceValue = sourceCard
        ? getActiveFace(sourceCard, state.table.activeSide).value
        : undefined;

      state.table.pendingInteraction = null;
      state.phase = 'PLAYING';
      state.table.activeColor = resolution.color;
      mutator.emitEvent('COLOR_CHOSEN', `${actor.nickname} 将颜色指定为 ${resolution.color}`, {
        actorId: actor.id,
        meta: { color: resolution.color },
      });

      if (interaction.reason === 'OPENING_WILD') {
        if (sourceValue === 'wild_draw2') {
          const victim = mutator.getNextActivePlayer(1);
          const drawn = mutator.drawCards(victim.id, 2, 'OPENING_WILD_DRAW2');
          mutator.emitEvent(
            'PLAYER_SKIPPED',
            `开局 Wild Draw 2：${victim.nickname} 罚摸 ${drawn.length} 张牌并被跳过`,
            { targetId: victim.id }
          );
        }
        return true;
      }

      if (sourceValue === 'wild_draw2') {
        const victim = mutator.getNextActivePlayer(1);
        const drawn = mutator.drawCards(victim.id, 2, 'FLIP_WILD_DRAW2');
        mutator.emitEvent(
          'PLAYER_SKIPPED',
          `${victim.nickname} 被 Wild Draw 2 罚摸 ${drawn.length} 张牌并跳过回合`,
          { actorId: actor.id, targetId: victim.id }
        );
        mutator.advanceTurn(2);
        return true;
      }

      if (sourceValue === 'wild_draw_color' && isDarkFlipColor(resolution.color)) {
        const victim = mutator.getNextActivePlayer(1);
        const drawn = drawUntilFlipColor(state, victim.id, resolution.color, mutator);
        mutator.emitEvent(
          'PLAYER_SKIPPED',
          `${victim.nickname} 被 Wild Draw Color 连续翻牌 ${drawn.length} 张（抽至${resolution.color}）并跳过回合`,
          { actorId: actor.id, targetId: victim.id }
        );
        mutator.advanceTurn(2);
        return true;
      }

      mutator.advanceTurn(1);
      return true;
    },

    onRoundEnd({ state, winner }) {
      let earnedPoints = 0;
      for (const p of state.players) {
        if (p.id === winner.id) continue;
        for (const c of p.hand) {
          earnedPoints += getActiveFace(c, state.table.activeSide).score;
        }
      }
      winner.score += earnedPoints;
    },
  },
};

/** 兼容命名别名 */
export const UnoFlipMod = FlipMod;
export const UNOFlipMod = FlipMod;
