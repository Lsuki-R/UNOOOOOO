// packages/game-core/src/mods/classic.ts

import { EngineMutator, RuleMod } from '../hooks';
import {
  Card,
  DEFAULT_CLASSIC_HOUSE_RULES,
  GameState,
  getActiveFace,
  LightColor,
  NumberValue,
  PlayerState,
  SelectableColor,
} from '../types';

const CLASSIC_COLORS: LightColor[] = ['red', 'yellow', 'green', 'blue'];
const NON_ZERO_NUMBERS: NumberValue[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** 构建 108 张官方标准经典牌库 */
export function buildClassicDeck(): Card[] {
  const deck: Card[] = [];
  let seq = 1;
  const nextId = () => `classic_${String(seq++).padStart(3, '0')}`;

  for (const color of CLASSIC_COLORS) {
    deck.push({
      id: nextId(),
      lightFace: {
        color,
        value: '0',
        score: 0,
        actionTags: ['number'],
      },
    });

    for (const num of NON_ZERO_NUMBERS) {
      for (let copy = 0; copy < 2; copy++) {
        deck.push({
          id: nextId(),
          lightFace: {
            color,
            value: num,
            score: Number(num),
            actionTags: ['number'],
          },
        });
      }
    }

    for (let copy = 0; copy < 2; copy++) {
      deck.push({
        id: nextId(),
        lightFace: {
          color,
          value: 'skip',
          score: 20,
          actionTags: ['action', 'skip'],
          description: '跳过下家本回合',
        },
      });
      deck.push({
        id: nextId(),
        lightFace: {
          color,
          value: 'reverse',
          score: 20,
          actionTags: ['action', 'reverse'],
          description: '反转出牌方向（双人局等效于跳过）',
        },
      });
      deck.push({
        id: nextId(),
        lightFace: {
          color,
          value: 'draw2',
          score: 20,
          actionTags: ['action', 'draw', 'stackable'],
          description: '令下家摸 2 张牌并跳过（可按房规叠加）',
        },
      });
    }
  }

  for (let i = 0; i < 4; i++) {
    deck.push({
      id: nextId(),
      lightFace: {
        color: 'wild',
        value: 'wild',
        score: 50,
        actionTags: ['wild', 'choose_color'],
        description: '指定桌面接下来的激活颜色',
      },
    });
    deck.push({
      id: nextId(),
      lightFace: {
        color: 'wild',
        value: 'wild_draw4',
        score: 50,
        actionTags: ['wild', 'draw', 'stackable', 'choose_color', 'challengeable'],
        description: '指定颜色并令下家摸 4 张牌（可被质疑合法性）',
      },
    });
  }

  return deck;
}

function applyWildDraw4Effect(params: {
  state: GameState;
  actor: PlayerState;
  sourceCardId: string;
  priorColor: SelectableColor;
  declaredColor: SelectableColor;
  wasBluffing: boolean;
  mutator: EngineMutator;
}): number {
  const { state, actor, sourceCardId, priorColor, declaredColor, wasBluffing, mutator } = params;
  state.table.activeColor = declaredColor;

  if (state.houseRules.enableWildDraw4Challenge && state.table.pendingDrawStack === 0) {
    const nextPlayer = mutator.getNextActivePlayer(1);
    state.table.pendingDrawStack = 4;
    state.table.pendingDrawCount = 4;
    state.table.activePenaltyTier = 4;
    state.table.pendingDrawSourceValue = 'wild_draw4';
    mutator.advanceTurn(1);

    state.phase = 'AWAITING_INTERACTION';
    state.table.pendingInteraction = {
      type: 'CHALLENGE_WILD_DRAW4',
      actorPlayerId: nextPlayer.id,
      offenderPlayerId: actor.id,
      sourceCardId,
      priorColor,
      declaredColor,
      wasBluffing,
    };
    return 0;
  }

  if (state.houseRules.allowStacking) {
    state.table.pendingDrawStack += 4;
    state.table.pendingDrawCount = state.table.pendingDrawStack;
    state.table.activePenaltyTier = 4;
    state.table.pendingDrawSourceValue = 'wild_draw4';
    return 1;
  }

  const victim = mutator.getNextActivePlayer(1);
  mutator.drawCards(victim.id, 4, 'WILD_DRAW4');
  mutator.emitEvent('PLAYER_SKIPPED', `${victim.nickname} 摸了 4 张牌并被跳过回合`, {
    actorId: actor.id,
    targetId: victim.id,
  });
  return 2;
}

export const ClassicMod: RuleMod = {
  modId: 'classic',
  modName: 'UNO 经典版',
  version: '1.0.0',
  description: '108 张官方标准牌库，支持 +2/+4 叠牌、+4 质疑、摸到能出与同牌抢出',
  defaultHouseRules: DEFAULT_CLASSIC_HOUSE_RULES,
  getSelectableColors: () => [...CLASSIC_COLORS],
  buildDeck: buildClassicDeck,

  hooks: {
    onOpeningCard({ state, card, face, mutator }) {
      if (face.value === 'wild_draw4') {
        return { action: 'REDRAW' };
      }

      if (face.value === 'wild') {
        state.table.activeColor = 'red';
        const firstPlayer = state.players[state.table.currentPlayerIndex];
        state.phase = 'AWAITING_INTERACTION';
        state.table.pendingInteraction = {
          type: 'CHOOSE_COLOR',
          actorPlayerId: firstPlayer.id,
          sourceCardId: card.id,
          availableColors: [...CLASSIC_COLORS],
          reason: 'OPENING_WILD',
        };
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 0 };
      }

      if (face.color !== 'wild') {
        state.table.activeColor = face.color;
      }

      if (face.value === 'skip') {
        const skipped = state.players[state.table.currentPlayerIndex];
        mutator.emitEvent('PLAYER_SKIPPED', `开局底牌为跳过，${skipped.nickname} 被跳过首回合`, {
          targetId: skipped.id,
        });
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 1 };
      }

      if (face.value === 'reverse') {
        state.table.direction = -1;
        mutator.emitEvent('DIRECTION_REVERSED', '开局底牌为反转，出牌方向变为逆时针');
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 1 };
      }

      if (face.value === 'draw2') {
        const firstPlayer = state.players[state.table.currentPlayerIndex];
        mutator.drawCards(firstPlayer.id, 2, 'OPENING_DRAW2');
        mutator.emitEvent(
          'PLAYER_SKIPPED',
          `开局底牌为 +2，${firstPlayer.nickname} 摸 2 张牌并跳过首回合`,
          { targetId: firstPlayer.id }
        );
        return { action: 'ACCEPT', initialTurnAdvanceSteps: 1 };
      }

      return { action: 'ACCEPT', initialTurnAdvanceSteps: 0 };
    },

    onValidatePlay({ state, card, face, topDiscard, isCurrentTurn }) {
      const { table, houseRules } = state;

      if (!isCurrentTurn) {
        if (!houseRules.allowJumpIn) {
          return { decision: 'DENY', reason: '还没轮到你的出牌回合' };
        }
        if (table.pendingDrawStack > 0 || state.phase !== 'PLAYING') {
          return { decision: 'DENY', reason: '当前桌面正在结算罚牌或弹窗，无法抢出' };
        }
        if (!topDiscard) {
          return { decision: 'DENY', reason: '桌面尚无底牌' };
        }
        const topFace = getActiveFace(topDiscard, table.activeSide);
        if (
          face.color !== 'wild' &&
          face.color === topFace.color &&
          face.value === topFace.value
        ) {
          return { decision: 'ALLOW', isJumpIn: true };
        }
        return { decision: 'DENY', reason: '抢出需要与弃牌堆顶牌的颜色和符号完全一致' };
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
        if (table.pendingDrawSourceValue === 'draw2') {
          if (face.value === 'draw2') return { decision: 'ALLOW' };
          if (houseRules.allowWildDraw4OnDraw2 && face.value === 'wild_draw4') {
            return { decision: 'ALLOW' };
          }
          return {
            decision: 'DENY',
            reason: houseRules.allowWildDraw4OnDraw2
              ? '当前罚牌链仅可用 +2 或 +4 叠加'
              : '当前房规仅允许用 +2 叠加 +2',
          };
        }
        if (table.pendingDrawSourceValue === 'wild_draw4') {
          if (face.value === 'wild_draw4') return { decision: 'ALLOW' };
          return { decision: 'DENY', reason: '+4 罚牌链仅可用另一张 +4 叠加' };
        }
      }

      if (face.actionTags.includes('wild')) {
        return { decision: 'ALLOW' };
      }

      if (face.color === table.activeColor || face.value === table.activeValue) {
        return { decision: 'ALLOW' };
      }

      return { decision: 'DENY', reason: '所选卡牌与当前激活颜色或符号不匹配' };
    },

    onCardEffect({ state, actor, card, face, priorColor, chosenColor, wasBluffing, mutator }) {
      const selectableColors = ClassicMod.getSelectableColors(state.table.activeSide);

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

        case 'draw2': {
          if (state.houseRules.allowStacking) {
            state.table.pendingDrawStack += 2;
            state.table.pendingDrawCount = state.table.pendingDrawStack;
            state.table.activePenaltyTier = 2;
            state.table.pendingDrawSourceValue = 'draw2';
            return { handled: true, turnAdvanceSteps: 1 };
          }
          const victim = mutator.getNextActivePlayer(1);
          mutator.drawCards(victim.id, 2, 'DRAW2');
          mutator.emitEvent('PLAYER_SKIPPED', `${victim.nickname} 摸了 2 张牌并跳过回合`, {
            actorId: actor.id,
            targetId: victim.id,
          });
          return { handled: true, turnAdvanceSteps: 2 };
        }

        case 'wild': {
          if (chosenColor && selectableColors.includes(chosenColor)) {
            state.table.activeColor = chosenColor;
            mutator.emitEvent('COLOR_CHOSEN', `${actor.nickname} 将颜色指定为 ${chosenColor}`, {
              actorId: actor.id,
              meta: { color: chosenColor },
            });
            return { handled: true, turnAdvanceSteps: 1 };
          }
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

        case 'wild_draw4': {
          if (chosenColor && selectableColors.includes(chosenColor)) {
            mutator.emitEvent('COLOR_CHOSEN', `${actor.nickname} 将颜色指定为 ${chosenColor}`, {
              actorId: actor.id,
              meta: { color: chosenColor },
            });
            const steps = applyWildDraw4Effect({
              state,
              actor,
              sourceCardId: card.id,
              priorColor,
              declaredColor: chosenColor,
              wasBluffing,
              mutator,
            });
            return { handled: true, turnAdvanceSteps: steps };
          }
          state.phase = 'AWAITING_INTERACTION';
          state.table.pendingInteraction = {
            type: 'CHOOSE_COLOR',
            actorPlayerId: actor.id,
            sourceCardId: card.id,
            availableColors: selectableColors,
            reason: 'WILD_DRAW4',
            secretMeta: { priorColor, wasBluffing },
          };
          return { handled: true, turnAdvanceSteps: 0 };
        }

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
        state.table.pendingInteraction = null;
        state.phase = 'PLAYING';
        state.table.activeColor = resolution.color;

        mutator.emitEvent('COLOR_CHOSEN', `${actor.nickname} 将颜色指定为 ${resolution.color}`, {
          actorId: actor.id,
          meta: { color: resolution.color },
        });

        if (interaction.reason === 'OPENING_WILD') {
          return true;
        }

        if (interaction.reason === 'WILD_DRAW4' && interaction.secretMeta) {
          const steps = applyWildDraw4Effect({
            state,
            actor,
            sourceCardId: interaction.sourceCardId,
            priorColor: interaction.secretMeta.priorColor,
            declaredColor: resolution.color,
            wasBluffing: interaction.secretMeta.wasBluffing,
            mutator,
          });
          if (steps > 0) mutator.advanceTurn(steps);
          return true;
        }

        mutator.advanceTurn(1);
        return true;
      }

      if (
        interaction.type === 'CHALLENGE_WILD_DRAW4' &&
        resolution.type === 'CHALLENGE_WILD_DRAW4'
      ) {
        const offender = state.players.find((p) => p.id === interaction.offenderPlayerId);
        const penaltyStack = state.table.pendingDrawStack || 4;
        state.table.pendingInteraction = null;
        state.table.pendingDrawStack = 0;
        state.table.pendingDrawCount = 0;
        state.table.activePenaltyTier = 0;
        state.table.pendingDrawSourceValue = null;
        state.phase = 'PLAYING';

        if (resolution.decision === 'ACCEPT') {
          mutator.drawCards(actor.id, penaltyStack, 'ACCEPT_WILD_DRAW4');
          mutator.emitEvent(
            'PLAYER_SKIPPED',
            `${actor.nickname} 接受了 +${penaltyStack} 罚牌并跳过回合`,
            { actorId: actor.id }
          );
          mutator.advanceTurn(1);
          return true;
        }

        if (interaction.wasBluffing && offender) {
          mutator.drawCards(offender.id, 4, 'BLUFF_CAUGHT');
          mutator.emitEvent(
            'WILD_DRAW4_CHALLENGED',
            `${actor.nickname} 质疑成功！${offender.nickname} 手持同色牌违规打 +4，被罚摸 4 张牌`,
            {
              actorId: actor.id,
              targetId: offender.id,
              meta: { challengeSuccess: true },
            }
          );
        } else {
          mutator.drawCards(actor.id, 6, 'CHALLENGE_FAILED');
          mutator.emitEvent(
            'WILD_DRAW4_CHALLENGED',
            `${actor.nickname} 质疑失败！${offender?.nickname ?? '上家'} 并无同色牌，${actor.nickname} 罚摸 6 张并跳过回合`,
            {
              actorId: actor.id,
              targetId: offender?.id,
              meta: { challengeSuccess: false },
            }
          );
          mutator.advanceTurn(1);
        }
        return true;
      }

      return false;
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
