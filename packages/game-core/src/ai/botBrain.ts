/**
 * 同构启发式 AI 机器人与断线/超时托管决策器 (Bot & Auto-Host Brain)
 *
 * 设计约束：
 * - 纯 TypeScript / ES2020 标准库实现，零 Node.js 专有 API（无 setTimeout），
 *   100% 兼容 PC Node.js 服务端与 Android QuickJS 嵌入式沙盒。
 * - 同时支持：经典版 (Classic)、双面版 (UNO Flip!)、毫不留情版 (No Mercy) 及自定义联名版 (Collab Mods)。
 */

export interface BotCardFaceLike {
  color: string;
  value: string;
  score?: number;
}

export interface BotCardLike {
  id: string;
  color?: string;
  value?: string;
  score?: number;
  lightFace?: BotCardFaceLike;
  darkFace?: BotCardFaceLike;
}

export interface BotPlayerSnapshot {
  id: string;
  nickname: string;
  hand: BotCardLike[];
  isBot?: boolean;
  botDifficulty?: 'normal' | 'aggressive';
  isHosted?: boolean;
  connected?: boolean;
  lastActiveAt?: number;
  eliminated?: boolean;
  unoCalled?: boolean;
  unoVulnerable?: boolean;
}

export interface BotPendingInteraction {
  type: string;
  actorId?: string;
  targetPlayerId?: string;
}

export interface BotDecisionContext {
  phase: string;
  modId: string;
  currentSide?: 'light' | 'dark';
  activeColor: string;
  activeValue?: string;
  direction: 1 | -1;
  pendingDrawCount: number;
  activePenaltyTier?: number;
  currentTurnPlayerId: string;
  players: BotPlayerSnapshot[];
  pendingInteraction?: BotPendingInteraction | null;
  /** 判断指定玩家打出某张牌在当前状态下是否合法 */
  canPlayCard: (playerId: string, card: BotCardLike) => boolean;
  rng?: () => number;
}

export interface BotChosenAction {
  actorId: string;
  action: Record<string, unknown>;
  /** 建议紧随出牌动作追加的次级动作（例如打到剩 1 张牌时立即自动喊 UNO） */
  followUpAction?: Record<string, unknown>;
}

const LIGHT_PALETTE = ['red', 'yellow', 'green', 'blue'] as const;
const DARK_PALETTE = ['pink', 'teal', 'orange', 'purple'] as const;

export const BOT_PRESET_NAMES = [
  'AI·阿尔法',
  'AI·小诺',
  'AI·闪电',
  'AI·无情号',
  'AI·星穹',
  'AI·幻影',
  'AI·奇点',
] as const;

export function readActiveFace(
  card: BotCardLike,
  currentSide: 'light' | 'dark' = 'light'
): BotCardFaceLike {
  if (currentSide === 'dark' && card.darkFace) {
    return card.darkFace;
  }
  if (card.lightFace) {
    return card.lightFace;
  }
  return {
    color: card.color ?? 'wild',
    value: card.value ?? '0',
    score: card.score ?? 0,
  };
}

/**
 * 统计手牌中最占优势的合法颜色（排除即将打出的那张牌），供万能牌选色或颜色轮盘决策。
 */
export function pickBestColorForHand(
  hand: BotCardLike[],
  currentSide: 'light' | 'dark' = 'light',
  excludeCardId?: string,
  preferLeast: boolean = false,
  rng: () => number = Math.random
): string {
  const palette = currentSide === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
  const counts = new Map<string, number>();
  for (const c of palette) counts.set(c, 0);

  for (const card of hand) {
    if (excludeCardId && card.id === excludeCardId) continue;
    const face = readActiveFace(card, currentSide);
    if (counts.has(face.color)) {
      counts.set(face.color, (counts.get(face.color) ?? 0) + 1);
    }
  }

  const entries = [...counts.entries()];
  // 打乱同分顺序增加自然感
  entries.sort((a, b) => {
    if (a[1] === b[1]) return rng() - 0.5;
    return preferLeast ? a[1] - b[1] : b[1] - a[1];
  });

  return entries[0]?.[0] ?? palette[0];
}

export function doesCardNeedColorChoice(value: string, color: string): boolean {
  if (value === 'wild_color_roulette') {
    // 毫不留情版颜色轮盘由受罚下家盲选颜色，出牌者不选色
    return false;
  }
  return color === 'wild' || value.startsWith('wild');
}

/**
 * 选择最佳指定目标对手（用于 No Mercy 的 7 换牌，或联名版的决斗/定向牌）：
 * 默认优先挑选在场未淘汰且手牌数最少的对手。
 */
export function pickBestTargetOpponent(
  players: BotPlayerSnapshot[],
  selfId: string
): string | undefined {
  const candidates = players.filter((p) => p.id !== selfId && !p.eliminated);
  if (candidates.length === 0) return undefined;
  candidates.sort((a, b) => a.hand.length - b.hand.length);
  return candidates[0]?.id;
}

function getNextActiveOpponent(
  players: BotPlayerSnapshot[],
  selfId: string,
  direction: 1 | -1
): BotPlayerSnapshot | undefined {
  const active = players.filter((p) => !p.eliminated);
  if (active.length <= 1) return undefined;
  const idx = active.findIndex((p) => p.id === selfId);
  if (idx === -1) return active[0];
  const nextIdx =
    direction === 1
      ? (idx + 1) % active.length
      : (idx - 1 + active.length) % active.length;
  return active[nextIdx];
}

/**
 * 对候选合法手牌进行启发式打分，分高者优先打出。
 */
function scoreCandidateCard(params: {
  card: BotCardLike;
  hand: BotCardLike[];
  currentSide: 'light' | 'dark';
  nextOpponentCardCount: number;
  selfCardCount: number;
  difficulty: 'normal' | 'aggressive';
}): number {
  const {
    card,
    hand,
    currentSide,
    nextOpponentCardCount,
    selfCardCount,
    difficulty,
  } = params;
  const face = readActiveFace(card, currentSide);
  const val = face.value;
  const col = face.color;
  let score = face.score ?? 5;

  // 1. 同色全弃（Discard All）：手中同色牌越多收益越高
  if (val === 'discard_all') {
    const sameColorCount = hand.filter(
      (c) => readActiveFace(c, currentSide).color === col
    ).length;
    score += sameColorCount * 28;
  }

  // 2. 下家快赢了（<= 2 张牌）：大幅提升进攻/控场功能牌优先级
  const opponentCloseToWin = nextOpponentCardCount <= 2;
  const isAttackOrSkip =
    val.startsWith('draw') ||
    val.includes('draw') ||
    val === 'skip' ||
    val === 'skip_everyone' ||
    val === 'wild_color_roulette' ||
    val === 'reverse';

  if (isAttackOrSkip) {
    score += opponentCloseToWin || difficulty === 'aggressive' ? 45 : 15;
  }

  if (val === 'skip_everyone') {
    // 可直接连出两回合，优先级高
    score += 32;
  }

  // 3. No Mercy 的 7（换牌）：如果自己牌很多而场上有对手牌很少，极高优先换牌；反之若自己只剩 2 张牌则尽量别把好局换走
  if (val === '7') {
    if (selfCardCount >= 6 && nextOpponentCardCount <= 3) {
      score += 60;
    } else if (selfCardCount <= 2) {
      score -= 35;
    }
  }

  // 4. 普通万能牌留作救急，除非手里牌很少或下家濒临获胜
  if (col === 'wild' && !opponentCloseToWin && selfCardCount > 3) {
    score -= 22;
  }

  return score;
}

/**
 * 判断某位玩家当前是否应当由系统代为决策（AI 机器人、主动开启托管、或离线/回合超时）。
 */
export function shouldAutomatePlayer(params: {
  player: BotPlayerSnapshot;
  now: number;
  autoHostAfkEnabled?: boolean;
  afkTimeoutMs?: number;
}): boolean {
  const {
    player,
    now,
    autoHostAfkEnabled = true,
    afkTimeoutMs = 30_000,
  } = params;

  if (player.eliminated) return false;
  if (player.isBot || player.isHosted) return true;

  if (!autoHostAfkEnabled) return false;

  const lastActive = player.lastActiveAt ?? now;
  const idleMs = Math.max(0, now - lastActive);

  // 断线超过 8 秒或在线回合挂机超过阈值（默认 30 秒）自动接管一步，防止全桌卡死
  if (player.connected === false && idleMs >= 8_000) {
    return true;
  }
  return idleMs >= afkTimeoutMs;
}

/**
 * 计算当前牌桌下一步可执行的自动化动作（若当前无需 AI 介入则返回 null）。
 */
export function computeNextAutomatedAction(
  ctx: BotDecisionContext,
  options?: {
    now?: number;
    autoHostAfkEnabled?: boolean;
    afkTimeoutMs?: number;
  }
): BotChosenAction | null {
  if (ctx.phase !== 'playing') return null;

  const now = options?.now ?? Date.now();
  const rng = ctx.rng ?? Math.random;
  const side = ctx.currentSide ?? 'light';

  // 0. 顺手检查场上是否有漏喊 UNO 的玩家可被在场 AI 机器人举报
  const activeBots = ctx.players.filter((p) => p.isBot && !p.eliminated);
  const vulnerableTarget = ctx.players.find(
    (p) => !p.eliminated && p.hand.length === 1 && p.unoVulnerable && !p.unoCalled
  );
  if (activeBots.length > 0 && vulnerableTarget) {
    const catcher = activeBots.find((b) => b.id !== vulnerableTarget.id);
    if (catcher) {
      return {
        actorId: catcher.id,
        action: {
          type: 'CATCH_UNO',
          actorId: catcher.id,
          targetPlayerId: vulnerableTarget.id,
        },
      };
    }
  }

  // 1. 优先处理挂起定向交互（颜色轮盘盲选、7 指定换牌目标、+4 质疑窗口）
  if (ctx.pendingInteraction) {
    const pendingActorId =
      ctx.pendingInteraction.actorId ?? ctx.pendingInteraction.targetPlayerId;
    const pendingPlayer = ctx.players.find((p) => p.id === pendingActorId);
    if (
      pendingPlayer &&
      shouldAutomatePlayer({
        player: pendingPlayer,
        now,
        autoHostAfkEnabled: options?.autoHostAfkEnabled,
        afkTimeoutMs: options?.afkTimeoutMs,
      })
    ) {
      const pType = ctx.pendingInteraction.type;
      if (pType === 'CHOOSE_ROULETTE_COLOR' || pType === 'COLOR_ROULETTE') {
        const chosenColor = pickBestColorForHand(
          pendingPlayer.hand,
          'light',
          undefined,
          false,
          rng
        );
        return {
          actorId: pendingPlayer.id,
          action: {
            type: 'RESOLVE_COLOR_ROULETTE',
            actorId: pendingPlayer.id,
            chosenColor,
          },
        };
      }

      if (pType === 'CHOOSE_SWAP_TARGET' || pType === 'SWAP_HAND') {
        const targetId = pickBestTargetOpponent(ctx.players, pendingPlayer.id);
        if (targetId) {
          return {
            actorId: pendingPlayer.id,
            action: {
              type: 'CHOOSE_SWAP_TARGET',
              actorId: pendingPlayer.id,
              targetPlayerId: targetId,
            },
          };
        }
      }

      if (pType.includes('CHALLENGE')) {
        // 默认稳健策略：只有自己手牌已经 >= 10 张或 25% 概率时发起质疑，否则接受罚牌
        const doChallenge = pendingPlayer.hand.length >= 10 || rng() < 0.22;
        return {
          actorId: pendingPlayer.id,
          action: {
            type: 'CHALLENGE_WILD_DRAW4',
            actorId: pendingPlayer.id,
            challenge: doChallenge,
          },
        };
      }
    }
    return null;
  }

  // 2. 常规出牌回合决策
  const turnPlayer = ctx.players.find((p) => p.id === ctx.currentTurnPlayerId);
  if (!turnPlayer) return null;

  if (
    !shouldAutomatePlayer({
      player: turnPlayer,
      now,
      autoHostAfkEnabled: options?.autoHostAfkEnabled,
      afkTimeoutMs: options?.afkTimeoutMs,
    })
  ) {
    return null;
  }

  const playable = turnPlayer.hand.filter((card) =>
    ctx.canPlayCard(turnPlayer.id, card)
  );

  // 无牌可出（或处于罚牌池且无可叠加罚牌）-> 摸牌 / 领罚
  if (playable.length === 0) {
    return {
      actorId: turnPlayer.id,
      action: {
        type: 'DRAW_CARD',
        actorId: turnPlayer.id,
      },
    };
  }

  const nextOpp = getNextActiveOpponent(ctx.players, turnPlayer.id, ctx.direction);
  const nextOppCount = nextOpp?.hand.length ?? 7;
  const difficulty = turnPlayer.botDifficulty ?? 'normal';

  const ranked = [...playable].sort((a, b) => {
    const scoreB = scoreCandidateCard({
      card: b,
      hand: turnPlayer.hand,
      currentSide: side,
      nextOpponentCardCount: nextOppCount,
      selfCardCount: turnPlayer.hand.length,
      difficulty,
    });
    const scoreA = scoreCandidateCard({
      card: a,
      hand: turnPlayer.hand,
      currentSide: side,
      nextOpponentCardCount: nextOppCount,
      selfCardCount: turnPlayer.hand.length,
      difficulty,
    });
    return scoreB - scoreA;
  });

  const chosenCard = ranked[0]!;
  const face = readActiveFace(chosenCard, side);
  const playAction: Record<string, unknown> = {
    type: 'PLAY_CARD',
    actorId: turnPlayer.id,
    cardId: chosenCard.id,
  };

  if (doesCardNeedColorChoice(face.value, face.color)) {
    playAction.chosenColor = pickBestColorForHand(
      turnPlayer.hand,
      side,
      chosenCard.id,
      false,
      rng
    );
  }

  // 若是 No Mercy 的 7 换牌（或需要目标对手的联名牌），直接附带最佳目标玩家 ID
  if (
    (ctx.modId === 'no-mercy' && face.value === '7') ||
    face.value.includes('duel') ||
    face.value.includes('swap')
  ) {
    const targetId = pickBestTargetOpponent(ctx.players, turnPlayer.id);
    if (targetId) {
      playAction.targetPlayerId = targetId;
    }
  }

  // 预判打完后是否只剩 1 张手牌，若是则自动连带喊 UNO
  let remainingAfterPlay = turnPlayer.hand.length - 1;
  if (face.value === 'discard_all') {
    const sameColorCount = turnPlayer.hand.filter(
      (c) => readActiveFace(c, side).color === face.color
    ).length;
    remainingAfterPlay = turnPlayer.hand.length - sameColorCount;
  }

  const followUpAction =
    remainingAfterPlay === 1
      ? { type: 'CALL_UNO', actorId: turnPlayer.id }
      : undefined;

  return {
    actorId: turnPlayer.id,
    action: playAction,
    followUpAction,
  };
}
