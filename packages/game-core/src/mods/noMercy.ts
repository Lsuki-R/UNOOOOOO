import type { EngineMutator, RuleMod } from '../hooks';
import type {
  ActionTag,
  Card,
  CardFace,
  CardValue,
  GameState,
  PlayerState,
  SelectableColor,
} from '../types';
import { getActiveFace } from '../types';

export type NoMercyColor = 'red' | 'yellow' | 'green' | 'blue' | 'wild';

export type NoMercyValue =
  | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | 'skip'
  | 'reverse'
  | 'draw2'
  | 'draw4'
  | 'discard_all'
  | 'skip_everyone'
  | 'wild_color_roulette'
  | 'wild_reverse_draw4'
  | 'wild_draw6'
  | 'wild_draw10';

export interface NoMercyCard {
  id: string;
  color: NoMercyColor;
  value: NoMercyValue;
  score: number;
  /** 若为可叠加罚牌，标记罚抽张数等级（2 / 4 / 6 / 10） */
  penaltyTier?: 2 | 4 | 6 | 10;
}

export const NO_MERCY_COLORS = ['red', 'yellow', 'green', 'blue'] as const;
export const DEFAULT_MERCY_ELIMINATION_LIMIT = 25;

/**
 * 构建官方 UNO Show 'Em No Mercy（毫不留情版）168 张标准牌库：
 * - 数字牌 0~9：四色各 2 张 = 80 张（其中 0 触发全员按方向轮换手牌，7 触发指定目标交换手牌）
 * - 有色功能牌：
 *   - Skip: 每色 3 张 (12)
 *   - Reverse: 每色 3 张 (12)
 *   - Draw 2 (+2): 每色 2 张 (8)
 *   - Draw 4 (有色 +4): 每色 2 张 (8)
 *   - Discard All (同色全弃): 每色 3 张 (12)
 *   - Skip Everyone (跳过所有人): 每色 2 张 (8)
 *   小计有色牌 = 80 + 60 = 140 张
 * - 万能无情牌（全无普通温和 Wild，张张致命）：
 *   - Wild Color Roulette (颜色轮盘): 8 张
 *   - Wild Reverse Draw 4 (反转 +4): 8 张
 *   - Wild Draw 6 (+6): 6 张
 *   - Wild Draw 10 (+10): 6 张
 *   小计万能牌 = 28 张
 * 合计 = 168 张
 */
export function buildNoMercyDeck(): NoMercyCard[] {
  const deck: NoMercyCard[] = [];
  let seq = 1;
  const nextId = () => `nomercy_${String(seq++).padStart(3, '0')}`;

  const nums: NoMercyValue[] = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

  for (const color of NO_MERCY_COLORS) {
    for (const n of nums) {
      const score = Number(n);
      deck.push(
        { id: nextId(), color, value: n, score },
        { id: nextId(), color, value: n, score }
      );
    }

    for (let i = 0; i < 3; i++) {
      deck.push({ id: nextId(), color, value: 'skip', score: 20 });
      deck.push({ id: nextId(), color, value: 'reverse', score: 20 });
      deck.push({ id: nextId(), color, value: 'discard_all', score: 30 });
    }

    for (let i = 0; i < 2; i++) {
      deck.push({ id: nextId(), color, value: 'draw2', score: 20, penaltyTier: 2 });
      deck.push({ id: nextId(), color, value: 'draw4', score: 40, penaltyTier: 4 });
      deck.push({ id: nextId(), color, value: 'skip_everyone', score: 30 });
    }
  }

  for (let i = 0; i < 8; i++) {
    deck.push({ id: nextId(), color: 'wild', value: 'wild_color_roulette', score: 50 });
    deck.push({
      id: nextId(),
      color: 'wild',
      value: 'wild_reverse_draw4',
      score: 50,
      penaltyTier: 4,
    });
  }

  for (let i = 0; i < 6; i++) {
    deck.push({ id: nextId(), color: 'wild', value: 'wild_draw6', score: 60, penaltyTier: 6 });
    deck.push({ id: nextId(), color: 'wild', value: 'wild_draw10', score: 80, penaltyTier: 10 });
  }

  return deck;
}

/**
 * 提取卡牌的罚牌叠加等级（非叠加罚牌返回 0）。
 */
export function getCardPenaltyTier(value: string): 0 | 2 | 4 | 6 | 10 {
  switch (value) {
    case 'draw2':
      return 2;
    case 'draw4':
    case 'wild_reverse_draw4':
    case 'wild_draw4':
      return 4;
    case 'wild_draw6':
      return 6;
    case 'wild_draw10':
      return 10;
    default:
      return 0;
  }
}

/**
 * 毫不留情版递增叠牌校验：
 * 当桌面存在未结算的罚牌栈（activePenaltyTier > 0）时，下家只能打出罚牌等级 >= activePenaltyTier 的罚牌继续叠加
 * （例如面对有色 +4，无论颜色是否匹配，均可叠加任意色的有色 +4、Wild Reverse +4、+6 或 +10，但不能用 +2 拦截）。
 */
export function canStackNoMercyPenalty(params: {
  activePenaltyTier: number;
  candidateValue: string;
}): boolean {
  const { activePenaltyTier, candidateValue } = params;
  if (activePenaltyTier <= 0) return false;
  const candidateTier = getCardPenaltyTier(candidateValue);
  return candidateTier >= activePenaltyTier;
}

/**
 * 同色全弃（Discard All）：
 * 将手牌中所有与指定颜色相同的其它牌一并抽离弃置（原打出的那张 Discard All 置于最顶层）。
 */
export function extractDiscardAllMatches<T extends { id: string; color: string }>(
  hand: T[],
  playedCardId: string,
  targetColor: string
): { remainingHand: T[]; extraDiscarded: T[] } {
  const remainingHand: T[] = [];
  const extraDiscarded: T[] = [];

  for (const card of hand) {
    if (card.id === playedCardId) continue;
    if (card.color === targetColor) {
      extraDiscarded.push(card);
    } else {
      remainingHand.push(card);
    }
  }
  return { remainingHand, extraDiscarded };
}

/**
 * 0 牌全员轮换手牌（仅在未淘汰的在场玩家之间按当前出牌方向传递）：
 * direction === 1 时：索引 i 的手牌传给 (i + 1) % N；
 * direction === -1 时：索引 i 的手牌传给 (i - 1 + N) % N。
 */
export function rotateActiveHands<THand>(
  activePlayers: Array<{ id: string; hand: THand[] }>,
  direction: 1 | -1
): void {
  const count = activePlayers.length;
  if (count <= 1) return;

  const snapshot = activePlayers.map((p) => p.hand);
  for (let i = 0; i < count; i++) {
    const receiverIdx =
      direction === 1 ? (i + 1) % count : (i - 1 + count) % count;
    activePlayers[receiverIdx]!.hand = snapshot[i]!;
  }
}

/**
 * 颜色轮盘（Wild Color Roulette）结算：
 * 受罚目标玩家指定一种颜色 chosenColor 后，从牌堆连续翻牌收入手牌，
 * 直到翻出一张颜色等于 chosenColor 的有色牌为止（翻出任何 Wild 万能牌均不停止，一并收入手牌）。
 */
export function resolveColorRouletteDraw<T extends { color: string }>(params: {
  drawOneCard: () => T | undefined;
  chosenColor: 'red' | 'yellow' | 'green' | 'blue';
  maxSafetyLimit?: number;
}): T[] {
  const { drawOneCard, chosenColor, maxSafetyLimit = 170 } = params;
  const revealedAndTaken: T[] = [];

  for (let step = 0; step < maxSafetyLimit; step++) {
    const card = drawOneCard();
    if (!card) break;
    revealedAndTaken.push(card);
    if (card.color === chosenColor) {
      break;
    }
  }
  return revealedAndTaken;
}

/**
 * 慈悲淘汰判定（Mercy Rule）：
 * 检查手牌数是否达到淘汰上限（默认 25 张）。
 */
export function shouldEliminateByMercyRule(
  handCount: number,
  limit: number = DEFAULT_MERCY_ELIMINATION_LIMIT
): boolean {
  return handCount >= limit;
}

/** ---------------- UNO Show 'Em No Mercy 权威规则模组 ---------------- */

function noMercyActionTags(value: NoMercyValue): ActionTag[] {
  if (/^[0-9]$/.test(value)) {
    return value === '0' || value === '7' ? ['number', 'swap'] : ['number'];
  }
  switch (value) {
    case 'skip':
      return ['action', 'skip'];
    case 'reverse':
      return ['action', 'reverse'];
    case 'draw2':
    case 'draw4':
      return ['action', 'draw', 'stackable'];
    case 'discard_all':
      return ['action', 'discard_all'];
    case 'skip_everyone':
      return ['action', 'skip', 'skip_everyone'];
    case 'wild_color_roulette':
      return ['wild', 'roulette'];
    case 'wild_reverse_draw4':
      return ['wild', 'draw', 'stackable', 'reverse', 'choose_color'];
    case 'wild_draw6':
    case 'wild_draw10':
      return ['wild', 'draw', 'stackable', 'choose_color'];
    default:
      return ['action'];
  }
}

function noMercyDescription(value: NoMercyValue): string {
  switch (value) {
    case '0':
      return '0 轮换：所有未淘汰玩家按当前方向同时轮换全部手牌';
    case '7':
      return '7 换牌：指定一名未淘汰对手，与其完整交换全部手牌';
    case 'skip':
      return '跳过下家本回合';
    case 'reverse':
      return '反转出牌方向';
    case 'draw2':
      return '+2：累计罚抽 2 张，下家可用同级或更高罚牌叠加';
    case 'draw4':
      return '有色 +4：累计罚抽 4 张，任意同级或更高罚牌均可叠加';
    case 'discard_all':
      return '同色全弃：将手中所有与当前颜色相同的牌一次性弃置';
    case 'skip_everyone':
      return '跳过所有其他未淘汰玩家，你立即再获得一个出牌回合';
    case 'wild_color_roulette':
      return '颜色轮盘：由受罚下家盲选颜色，连续翻牌直到出现该颜色（万能牌不停），随后跳过其回合';
    case 'wild_reverse_draw4':
      return '反转 +4：先反转出牌方向，再将 +4 罚牌传给新方向的下家';
    case 'wild_draw6':
      return '万能 +6：指定颜色并累计罚抽 6 张';
    case 'wild_draw10':
      return '万能 +10：指定颜色并累计罚抽 10 张';
    default:
      return '';
  }
}

function toNoMercyEngineFace(card: NoMercyCard): CardFace {
  return {
    color: card.color,
    value: card.value,
    score: card.score,
    actionTags: noMercyActionTags(card.value),
    description: noMercyDescription(card.value),
  };
}

/** 将毫不留情牌库转换为权威引擎统一 Card 结构 */
export function buildNoMercyEngineDeck(): Card[] {
  return buildNoMercyDeck().map((card) => ({
    id: card.id,
    lightFace: toNoMercyEngineFace(card),
  }));
}

function applyNoMercyPenalty(
  state: GameState,
  actor: PlayerState,
  mutator: EngineMutator,
  tier: number,
  amount: number,
  sourceValue: CardValue,
  reason: string
): number {
  if (state.houseRules.allowStacking) {
    state.table.pendingDrawStack += amount;
    state.table.pendingDrawCount = state.table.pendingDrawStack;
    state.table.pendingDrawSourceValue = sourceValue;
    state.table.activePenaltyTier = tier;
    mutator.emitEvent(
      'MOD_EFFECT',
      `${actor.nickname} 打出 +${amount} 罚牌，累计罚牌池 +${state.table.pendingDrawStack}（需 ≥+${tier} 才能继续叠加）`,
      {
        actorId: actor.id,
        meta: { pendingDrawCount: state.table.pendingDrawStack, activePenaltyTier: tier },
      }
    );
    return 1;
  }

  const victim = mutator.getNextActivePlayer(1);
  const drawn = mutator.drawCards(victim.id, amount, reason);
  state.table.pendingDrawStack = 0;
  state.table.pendingDrawCount = 0;
  state.table.pendingDrawSourceValue = null;
  state.table.activePenaltyTier = 0;
  mutator.emitEvent(
    'PLAYER_SKIPPED',
    `${victim.nickname} 领走 ${drawn.length} 张罚牌并跳过回合`,
    { actorId: actor.id, targetId: victim.id }
  );
  return 2;
}

function applyNoMercyWildPenalty(
  state: GameState,
  actor: PlayerState,
  value: string,
  mutator: EngineMutator
): number {
  if (value === 'wild_reverse_draw4') {
    state.table.direction = (state.table.direction * -1) as 1 | -1;
    mutator.emitEvent(
      'DIRECTION_REVERSED',
      `${actor.nickname} 打出 Wild Reverse +4，出牌方向已反转！`,
      { actorId: actor.id }
    );
    return applyNoMercyPenalty(
      state,
      actor,
      mutator,
      4,
      4,
      'wild_reverse_draw4',
      'WILD_REVERSE_DRAW4'
    );
  }
  if (value === 'wild_draw6') {
    return applyNoMercyPenalty(state, actor, mutator, 6, 6, 'wild_draw6', 'WILD_DRAW6');
  }
  if (value === 'wild_draw10') {
    return applyNoMercyPenalty(state, actor, mutator, 10, 10, 'wild_draw10', 'WILD_DRAW10');
  }
  return 1;
}

function swapPlayerHands(a: PlayerState, b: PlayerState): void {
  const tmp = a.hand;
  a.hand = b.hand;
  b.hand = tmp;
}

export const NoMercyMod: RuleMod = {
  modId: 'no-mercy',
  modName: "UNO Show 'Em No Mercy 毫不留情版",
  version: '2.0.0',
  description:
    '168 张牌库，+2/+4/+6/+10 递增叠牌、25 张慈悲爆牌出局、7/0 换牌与颜色轮盘',
  defaultHouseRules: {
    allowStacking: true,
    allowWildDraw4OnDraw2: false,
    enableWildDraw4Challenge: false,
    drawUntilPlayable: false,
    allowJumpIn: false,
    revealFlipBackSide: false,
    revealBackFace: false,
    mercyLimit: DEFAULT_MERCY_ELIMINATION_LIMIT,
  },
  getSelectableColors: () => [...NO_MERCY_COLORS] as SelectableColor[],
  buildDeck: () => buildNoMercyEngineDeck(),

  hooks: {
    onOpeningCard({ state, face, mutator }) {
      const firstPlayer = state.players[state.table.currentPlayerIndex];

      // 开局万能牌（轮盘/反转+4/+6/+10）直接重洗底牌，避免无出牌者无法响应
      if (face.color === 'wild') {
        return { action: 'REDRAW' };
      }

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
        mutator.emitEvent('MOD_EFFECT', '开局底牌为 Skip Everyone，仍由首位玩家出牌');
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 0 };
      }

      if (face.value === 'draw2' || face.value === 'draw4') {
        const count = face.value === 'draw2' ? 2 : 4;
        mutator.drawCards(firstPlayer.id, count, `OPENING_${face.value.toUpperCase()}`);
        mutator.emitEvent(
          'PLAYER_SKIPPED',
          `开局底牌为 +${count}，${firstPlayer.nickname} 摸 ${count} 张牌并跳过首回合`,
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

      if (table.pendingDrawStack > 0) {
        if (!houseRules.allowStacking) {
          return { decision: 'DENY', reason: '当前房规不允许叠牌，请摸牌承受惩罚' };
        }
        const requiredTier =
          table.activePenaltyTier > 0
            ? table.activePenaltyTier
            : getCardPenaltyTier(String(table.pendingDrawSourceValue ?? ''));
        if (
          canStackNoMercyPenalty({
            activePenaltyTier: requiredTier,
            candidateValue: face.value,
          })
        ) {
          return { decision: 'ALLOW' };
        }
        return {
          decision: 'DENY',
          reason: `当前罚牌链要求打出 ≥ +${requiredTier} 的罚牌才能继续叠加，请摸牌承受 +${table.pendingDrawStack}`,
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

    onCardEffect({ state, actor, card, face, chosenColor, targetPlayerId, mutator }) {
      const selectableColors = [...NoMercyMod.getSelectableColors(state.table.activeSide)];

      const resolveWildCard = (): { handled: boolean; turnAdvanceSteps: number } => {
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
        const steps = applyNoMercyWildPenalty(state, actor, face.value, mutator);
        return { handled: true, turnAdvanceSteps: steps };
      };

      switch (face.value) {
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

        case 'draw2':
          return {
            handled: true,
            turnAdvanceSteps: applyNoMercyPenalty(
              state,
              actor,
              mutator,
              2,
              2,
              'draw2',
              'NO_MERCY_DRAW2'
            ),
          };

        case 'draw4':
          return {
            handled: true,
            turnAdvanceSteps: applyNoMercyPenalty(
              state,
              actor,
              mutator,
              4,
              4,
              'draw4',
              'NO_MERCY_DRAW4'
            ),
          };

        case 'discard_all': {
          const handWithColors = actor.hand.map((c) => ({
            id: c.id,
            color: getActiveFace(c, state.table.activeSide).color as string,
            card: c,
          }));
          const { remainingHand, extraDiscarded } = extractDiscardAllMatches(
            handWithColors,
            card.id,
            face.color
          );
          actor.hand = remainingHand.map((item) => item.card);

          // 保持刚打出的 Discard All 位于弃牌堆最顶层
          const playedIndex = state.discardPile.findIndex((c) => c.id === card.id);
          if (playedIndex !== -1) {
            state.discardPile.splice(playedIndex, 1);
          }
          for (const item of extraDiscarded) {
            state.discardPile.push(item.card);
          }
          state.discardPile.push(card);

          mutator.emitEvent(
            'MOD_EFFECT',
            `${actor.nickname} 发动同色全弃，一次性弃掉 ${extraDiscarded.length} 张同色牌！`,
            {
              actorId: actor.id,
              meta: { discardedCount: extraDiscarded.length, color: face.color },
            }
          );
          return { handled: true, turnAdvanceSteps: 1 };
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

        case '7': {
          const candidates = mutator
            .getActivePlayers()
            .filter((p) => p.id !== actor.id);
          if (candidates.length === 0) {
            return { handled: true, turnAdvanceSteps: 1 };
          }

          if (candidates.length === 1) {
            const target = candidates[0];
            swapPlayerHands(actor, target);
            state.table.unoWindow = null;
            mutator.emitEvent(
              'MOD_EFFECT',
              `${actor.nickname} 打出 7，与唯一对手 ${target.nickname} 交换了全部手牌！`,
              { actorId: actor.id, targetId: target.id }
            );
            return { handled: true, turnAdvanceSteps: 1 };
          }

          const requestedTarget = targetPlayerId
            ? state.players.find((p) => p.id === targetPlayerId)
            : undefined;
          if (
            requestedTarget &&
            requestedTarget.id !== actor.id &&
            !requestedTarget.isEliminated
          ) {
            swapPlayerHands(actor, requestedTarget);
            state.table.unoWindow = null;
            mutator.emitEvent(
              'MOD_EFFECT',
              `${actor.nickname} 打出 7，指定与 ${requestedTarget.nickname} 交换了全部手牌！`,
              { actorId: actor.id, targetId: requestedTarget.id }
            );
            return { handled: true, turnAdvanceSteps: 1 };
          }

          state.phase = 'AWAITING_INTERACTION';
          state.table.pendingInteraction = {
            type: 'CHOOSE_SWAP_TARGET',
            actorId: actor.id,
            actorPlayerId: actor.id,
            sourceCardId: card.id,
            candidatePlayerIds: candidates.map((p) => p.id),
          };
          mutator.emitEvent('MOD_EFFECT', `${actor.nickname} 打出 7，请选择一名玩家交换手牌`, {
            actorId: actor.id,
          });
          return { handled: true, turnAdvanceSteps: 0 };
        }

        case '0': {
          const activePlayers = mutator.getActivePlayers();
          rotateActiveHands(activePlayers, state.table.direction);
          state.table.unoWindow = null;
          mutator.emitEvent(
            'MOD_EFFECT',
            `${actor.nickname} 打出 0，所有未淘汰玩家按${state.table.direction === 1 ? '顺时针' : '逆时针'}轮换手牌！`,
            { actorId: actor.id }
          );
          return { handled: true, turnAdvanceSteps: 1 };
        }

        case 'wild_color_roulette': {
          const victim = mutator.getNextActivePlayer(1);
          const victimIndex = state.players.findIndex((p) => p.id === victim.id);
          if (victimIndex !== -1) {
            state.table.currentPlayerIndex = victimIndex;
          }
          state.phase = 'AWAITING_INTERACTION';
          state.table.pendingInteraction = {
            type: 'CHOOSE_ROULETTE_COLOR',
            actorId: victim.id,
            actorPlayerId: victim.id,
            sourceCardId: card.id,
            availableColors: [...NO_MERCY_COLORS],
          };
          mutator.emitEvent(
            'MOD_EFFECT',
            `${actor.nickname} 打出颜色轮盘，轮到 ${victim.nickname} 盲选颜色！`,
            { actorId: actor.id, targetId: victim.id }
          );
          return { handled: true, turnAdvanceSteps: 0 };
        }

        case 'wild_reverse_draw4':
        case 'wild_draw6':
        case 'wild_draw10':
          return resolveWildCard();

        default:
          return { handled: true, turnAdvanceSteps: 1 };
      }
    },

    onResolveInteraction({ state, actor, resolution, mutator }) {
      const interaction = state.table.pendingInteraction;
      if (!interaction) return false;

      if (interaction.type === 'CHOOSE_COLOR' && resolution.type === 'CHOOSE_COLOR') {
        if (!interaction.availableColors.includes(resolution.color)) {
          return false;
        }
        const sourceCard = state.discardPile.find((c) => c.id === interaction.sourceCardId);
        const sourceFace = sourceCard
          ? getActiveFace(sourceCard, state.table.activeSide)
          : undefined;

        state.table.pendingInteraction = null;
        state.phase = 'PLAYING';
        state.table.activeColor = resolution.color;
        mutator.emitEvent('COLOR_CHOSEN', `${actor.nickname} 将颜色指定为 ${resolution.color}`, {
          actorId: actor.id,
          meta: { color: resolution.color },
        });

        const steps = applyNoMercyWildPenalty(
          state,
          actor,
          String(sourceFace?.value ?? 'wild'),
          mutator
        );
        mutator.advanceTurn(steps);
        return true;
      }

      if (
        interaction.type === 'CHOOSE_ROULETTE_COLOR' &&
        resolution.type === 'CHOOSE_COLOR'
      ) {
        const chosenColor = resolution.color;
        if (!(NO_MERCY_COLORS as readonly string[]).includes(chosenColor)) {
          return false;
        }
        state.table.pendingInteraction = null;
        state.table.activeColor = chosenColor;
        state.phase = 'PLAYING';

        const revealed = resolveColorRouletteDraw({
          chosenColor: chosenColor as (typeof NO_MERCY_COLORS)[number],
          drawOneCard: () => {
            const [drawn] = mutator.drawCards(actor.id, 1, 'COLOR_ROULETTE');
            if (!drawn) return undefined;
            return {
              color: getActiveFace(drawn, state.table.activeSide).color as string,
              card: drawn,
            };
          },
        });

        mutator.emitEvent(
          'MOD_EFFECT',
          `${actor.nickname} 完成颜色轮盘：连续翻牌 ${revealed.length} 张直至出现 ${chosenColor}，随后跳过回合`,
          { actorId: actor.id, meta: { color: chosenColor, drawnCount: revealed.length } }
        );
        mutator.advanceTurn(1);
        return true;
      }

      if (
        interaction.type === 'CHOOSE_SWAP_TARGET' &&
        resolution.type === 'CHOOSE_TARGET_PLAYER'
      ) {
        const targetId = resolution.targetPlayerId;
        if (
          targetId === actor.id ||
          !interaction.candidatePlayerIds.includes(targetId)
        ) {
          return false;
        }
        const target = state.players.find((p) => p.id === targetId);
        if (!target || target.isEliminated || actor.isEliminated) {
          return false;
        }

        swapPlayerHands(actor, target);
        state.table.pendingInteraction = null;
        state.table.unoWindow = null;
        state.phase = 'PLAYING';
        mutator.emitEvent(
          'MOD_EFFECT',
          `${actor.nickname} 指定与 ${target.nickname} 交换了全部手牌！`,
          { actorId: actor.id, targetId: target.id }
        );
        mutator.advanceTurn(1);
        return true;
      }

      return false;
    },

    onHandChange({ state, player, mutator }) {
      if (player.isEliminated) return;
      const configuredLimit = state.houseRules.mercyLimit;
      if (configuredLimit === 0) return;
      const limit =
        configuredLimit > 0 ? configuredLimit : DEFAULT_MERCY_ELIMINATION_LIMIT;
      if (!shouldEliminateByMercyRule(player.hand.length, limit)) return;

      mutator.eliminatePlayer(
        player.id,
        `${player.nickname} 手牌达到 ${player.hand.length} 张，触发慈悲规则爆牌淘汰！`
      );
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
export const UnoNoMercyMod = NoMercyMod;
export const UNONoMercyMod = NoMercyMod;
