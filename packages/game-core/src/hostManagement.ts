export type HostRestartMode = 'redeal' | 'lobby';

export interface PlayerPresenceFields {
  /** 当前 WebSocket 是否在线 */
  connected?: boolean;
  /** 最近一次有效操作的时间戳 (ms) */
  lastActiveAt?: number;
}

export interface HostRestartGameAction {
  type: 'HOST_RESTART_GAME';
  actorId: string;
  /** 'redeal': 直接重新洗牌发牌开新局；'lobby': 结束当前牌局退回准备大厅 */
  mode?: HostRestartMode;
}

export interface HostKickPlayerAction {
  type: 'HOST_KICK_PLAYER';
  actorId: string;
  targetPlayerId: string;
}

export interface SyncPlayerPresenceAction {
  type: 'SYNC_PLAYER_PRESENCE';
  playerId: string;
  connected: boolean;
  timestamp?: number;
}

export type HostManagementAction =
  | HostRestartGameAction
  | HostKickPlayerAction
  | SyncPlayerPresenceAction;

/**
 * 计算移除指定座位玩家后，新的 currentPlayerIndex 应当指向的位置。
 * 调用前假设 players 尚未移除或已知移除前总人数 playersCountBefore >= 3。
 */
export function computeTurnIndexAfterKick(params: {
  playersCountBefore: number;
  kickedIndex: number;
  currentTurnIndex: number;
  direction: 1 | -1;
}): number {
  const { playersCountBefore, kickedIndex, currentTurnIndex, direction } = params;
  const remaining = playersCountBefore - 1;
  if (remaining <= 1) {
    return 0;
  }

  if (kickedIndex < currentTurnIndex) {
    return currentTurnIndex - 1;
  }

  if (kickedIndex > currentTurnIndex) {
    return currentTurnIndex;
  }

  // 被踢出的恰好是当前回合出牌玩家
  if (direction === 1) {
    return kickedIndex % remaining;
  }
  return (kickedIndex - 1 + remaining) % remaining;
}

/**
 * 将被踢玩家的手牌回收进摸牌堆并原地 Fisher-Yates 洗牌，确保牌库总牌数严格守恒。
 */
export function recycleKickedHandIntoDeck<TCard>(
  drawPile: TCard[],
  kickedHand: TCard[],
  rng: () => number = Math.random
): void {
  if (kickedHand.length === 0) return;
  drawPile.push(...kickedHand);
  kickedHand.length = 0;

  for (let i = drawPile.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = drawPile[i]!;
    drawPile[i] = drawPile[j]!;
    drawPile[j] = tmp;
  }
}
