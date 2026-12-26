// packages/game-core/src/bot.ts
// 纯客户端安全视图驱动的启发式 AI 决策器（绝不读取未公开牌堆，PC 与安卓 QuickJS 通用）

import {
  Card,
  ClientGameView,
  GameAction,
  getActiveFace,
  SelectableColor,
} from './types';

function pickDominantColor(
  hand: Card[],
  side: ClientGameView['table']['activeSide'],
  availableColors: SelectableColor[]
): SelectableColor {
  const counts = new Map<SelectableColor, number>();
  for (const c of availableColors) {
    counts.set(c, 0);
  }
  for (const card of hand) {
    const face = getActiveFace(card, side);
    if (face.color !== 'wild' && counts.has(face.color)) {
      counts.set(face.color, (counts.get(face.color) ?? 0) + 1);
    }
  }

  let bestColor = availableColors[0] ?? 'red';
  let bestScore = -1;
  for (const [color, count] of counts.entries()) {
    if (count > bestScore) {
      bestScore = count;
      bestColor = color;
    }
  }
  return bestColor;
}

/**
 * 根据单个机器人的合法可见视图计算下一步动作；若当前无需该机器人操作则返回 null
 */
export function computeBotAction(
  view: ClientGameView,
  rng: () => number = Math.random
): GameAction | null {
  const botId = view.viewerId;
  const self = view.players.find((p) => p.id === botId);
  if (!self || self.isEliminated) return null;
  const hand = self.hand ?? [];
  const side = view.table.activeSide;

  // 1. 剩 1 张牌未喊 UNO 时，优先补喊（留 15% 概率偶尔漏喊增加人类抓漏乐趣）
  if (view.canCallUno) {
    if (rng() < 0.85) {
      return { type: 'CALL_UNO', actorId: botId };
    }
  }

  // 2. 处理等待本机器人确认的弹窗交互
  if (view.phase === 'AWAITING_INTERACTION' && view.table.pendingInteraction) {
    const pending = view.table.pendingInteraction;
    if (pending.actorPlayerId !== botId) return null;

    if (pending.type === 'CHOOSE_COLOR') {
      const color = pickDominantColor(hand, side, pending.availableColors);
      return {
        type: 'RESOLVE_INTERACTION',
        actorId: botId,
        resolution: { type: 'CHOOSE_COLOR', color },
      };
    }

    if (pending.type === 'CHALLENGE_WILD_DRAW4') {
      // 如果开启了叠牌且机器人手里有可叠的牌，优先叠上去转嫁危机
      if (view.legalCardIds.length > 0 && rng() < 0.8) {
        const stackCard = hand.find((c) => view.legalCardIds.includes(c.id));
        if (stackCard) {
          const face = getActiveFace(stackCard, side);
          const remaining = hand.filter((c) => c.id !== stackCard.id);
          const chosenColor = face.actionTags.includes('choose_color')
            ? pickDominantColor(remaining, side, ['red', 'yellow', 'green', 'blue'])
            : undefined;
          return {
            type: 'PLAY_CARD',
            actorId: botId,
            cardId: stackCard.id,
            chosenColor,
            sayUno: remaining.length === 1 ? rng() < 0.88 : undefined,
          };
        }
      }

      const decision = rng() < 0.3 ? 'CHALLENGE' : 'ACCEPT';
      return {
        type: 'RESOLVE_INTERACTION',
        actorId: botId,
        resolution: { type: 'CHALLENGE_WILD_DRAW4', decision },
      };
    }

    if (pending.type === 'CHOOSE_ROULETTE_COLOR') {
      const color =
        pending.availableColors[Math.floor(rng() * pending.availableColors.length)] ??
        pending.availableColors[0];
      if (color) {
        return {
          type: 'RESOLVE_COLOR_ROULETTE',
          actorId: botId,
          chosenColor: color,
        };
      }
    }

    if (pending.type === 'CHOOSE_SWAP_TARGET') {
      const candidates = view.players
        .filter((p) => pending.candidatePlayerIds.includes(p.id))
        .sort((a, b) => a.handCount - b.handCount);
      const target = candidates[0]?.id ?? pending.candidatePlayerIds[0];
      if (target) {
        return {
          type: 'CHOOSE_SWAP_TARGET',
          actorId: botId,
          targetPlayerId: target,
        };
      }
    }

    if (pending.type === 'CHOOSE_TARGET_PLAYER') {
      const candidates = view.players
        .filter((p) => pending.candidatePlayerIds.includes(p.id))
        .sort((a, b) => a.handCount - b.handCount);
      const target = candidates[0]?.id ?? pending.candidatePlayerIds[0];
      if (target) {
        return {
          type: 'RESOLVE_INTERACTION',
          actorId: botId,
          resolution: { type: 'CHOOSE_TARGET_PLAYER', targetPlayerId: target },
        };
      }
    }
    return null;
  }

  // 3. 抓场上漏喊 UNO 的玩家（由主机延迟触发，给人类留足反应窗口）
  if (view.catchablePlayerIds.length > 0) {
    return {
      type: 'CATCH_UNO',
      actorId: botId,
      targetPlayerId: view.catchablePlayerIds[0],
    };
  }

  // 4. 常规出牌回合
  const currentPlayer = view.players[view.table.currentPlayerIndex];
  if (view.phase !== 'PLAYING' || currentPlayer?.id !== botId) {
    return null;
  }

  if (view.legalCardIds.length > 0) {
    const legalCards = hand.filter((c) => view.legalCardIds.includes(c.id));
    // 启发式优先级：优先出普通色功能牌/高分数字牌，把万能牌与 +4 留到最后救急
    legalCards.sort((a, b) => {
      const fa = getActiveFace(a, side);
      const fb = getActiveFace(b, side);
      const wildWeightA = fa.color === 'wild' ? 100 : 0;
      const wildWeightB = fb.color === 'wild' ? 100 : 0;
      if (wildWeightA !== wildWeightB) return wildWeightA - wildWeightB;
      return fb.score - fa.score;
    });

    const chosen = legalCards[0];
    if (chosen) {
      const face = getActiveFace(chosen, side);
      const remaining = hand.filter((c) => c.id !== chosen.id);
      const palette: SelectableColor[] =
        side === 'dark'
          ? ['pink', 'teal', 'orange', 'purple']
          : ['red', 'yellow', 'green', 'blue'];
      const chosenColor = face.actionTags.includes('choose_color')
        ? pickDominantColor(remaining, side, palette)
        : undefined;

      return {
        type: 'PLAY_CARD',
        actorId: botId,
        cardId: chosen.id,
        chosenColor,
        sayUno: remaining.length === 1 ? rng() < 0.88 : undefined,
      };
    }
  }

  if (view.canDraw) {
    return { type: 'DRAW_CARD', actorId: botId };
  }

  if (view.canPass) {
    return { type: 'PASS_AFTER_DRAW', actorId: botId };
  }

  return null;
}
