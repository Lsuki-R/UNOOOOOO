// packages/game-core/src/__tests__/host-controls.test.ts

import { describe, expect, it } from 'vitest';
import { ClassicMod, UnoEngine } from '../index';

/** rng 恒定为接近 1 时 Fisher-Yates 近似不交换，便于稳定验证牌库守恒 */
const NO_SHUFFLE_RNG = () => 0.999999;

function joinPlayers(engine: UnoEngine, count: number): string[] {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const res = engine.dispatch({
      type: 'JOIN_ROOM',
      playerToken: `host_controls_token_${i}`,
      nickname: `玩家${i + 1}`,
    });
    expect(res.ok).toBe(true);
    ids.push(res.playerId!);
  }
  return ids;
}

function countAllCards(engine: UnoEngine): number {
  const state = engine.getAuthoritativeState();
  return (
    state.drawPile.length +
    state.discardPile.length +
    state.players.reduce((total, p) => total + p.hand.length, 0)
  );
}

describe('房主控场管理（重开 / 踢人 / 在线状态）', () => {
  it('非房主调用强制重开与踢人指令应被拒绝', () => {
    const engine = new UnoEngine(ClassicMod, { rng: NO_SHUFFLE_RNG });
    const [hostId, guestId] = joinPlayers(engine, 2);
    engine.dispatch({ type: 'START_GAME', actorId: hostId });

    expect(
      engine.dispatch({
        type: 'HOST_RESTART_GAME',
        actorId: guestId,
        mode: 'redeal',
      }).ok
    ).toBe(false);
    expect(
      engine.dispatch({
        type: 'HOST_RESTART_GAME',
        actorId: guestId,
        mode: 'lobby',
      }).ok
    ).toBe(false);
    expect(
      engine.dispatch({
        type: 'HOST_KICK_PLAYER',
        actorId: guestId,
        targetPlayerId: hostId,
      }).ok
    ).toBe(false);

    // 房主也不能踢出自己
    expect(
      engine.dispatch({
        type: 'HOST_KICK_PLAYER',
        actorId: hostId,
        targetPlayerId: hostId,
      }).ok
    ).toBe(false);

    const state = engine.getAuthoritativeState();
    expect(state.players).toHaveLength(2);
    expect(state.phase).toBe('PLAYING');
  });

  it.each([
    { direction: 1 as const, expectedTurnIndex: 1 },
    { direction: -1 as const, expectedTurnIndex: 0 },
  ])(
    '三人局中踢出当前出牌玩家（方向 $direction）后回合指针正确顺延且总牌数守恒为 108 张',
    ({ direction, expectedTurnIndex }) => {
      const engine = new UnoEngine(ClassicMod, { rng: NO_SHUFFLE_RNG });
      const [hostId, targetId, otherId] = joinPlayers(engine, 3);
      engine.dispatch({ type: 'START_GAME', actorId: hostId });

      const raw = JSON.parse(engine.serialize());
      raw.phase = 'PLAYING';
      raw.table.currentPlayerIndex = 1; // 当前轮到索引 1 的目标玩家
      raw.table.direction = direction;
      raw.table.pendingDrawStack = 0;
      raw.table.pendingDrawSourceValue = null;
      raw.table.hasDrawnThisTurn = false;
      raw.table.drawnPlayableCardId = null;
      raw.table.unoWindow = null;
      raw.table.pendingInteraction = null;
      engine.hydrate(JSON.stringify(raw));

      const res = engine.dispatch({
        type: 'HOST_KICK_PLAYER',
        actorId: hostId,
        targetPlayerId: targetId,
      });
      expect(res.ok).toBe(true);

      const state = engine.getAuthoritativeState();
      expect(state.players.map((p) => p.id)).toEqual([hostId, otherId]);
      expect(state.players.find((p) => p.id === targetId)).toBeUndefined();
      expect(state.phase).toBe('PLAYING');
      expect(state.table.currentPlayerIndex).toBe(expectedTurnIndex);
      expect(state.table.direction).toBe(direction);

      // 牌库守恒：摸牌堆 + 弃牌堆 + 所有玩家手牌严格保持 108 张，且无重复/漏牌
      expect(countAllCards(engine)).toBe(108);
      const allCardIds = [
        ...state.drawPile,
        ...state.discardPile,
        ...state.players.flatMap((p) => p.hand),
      ].map((c) => c.id);
      expect(new Set(allCardIds).size).toBe(108);
    }
  );

  it('双人局踢出对手后自动退回准备大厅并解除被踢玩家令牌绑定', () => {
    const engine = new UnoEngine(ClassicMod, { rng: NO_SHUFFLE_RNG });
    const [hostId, guestId] = joinPlayers(engine, 2);
    engine.dispatch({ type: 'START_GAME', actorId: hostId });

    const res = engine.dispatch({
      type: 'HOST_KICK_PLAYER',
      actorId: hostId,
      targetPlayerId: guestId,
    });
    expect(res.ok).toBe(true);

    let state = engine.getAuthoritativeState();
    expect(state.phase).toBe('LOBBY');
    expect(state.players.map((p) => p.id)).toEqual([hostId]);
    expect(state.drawPile).toHaveLength(0);
    expect(state.discardPile).toHaveLength(0);
    expect(state.players[0]!.hand).toHaveLength(0);
    expect(state.players[0]!.isHost).toBe(true);

    // 旧令牌不再认领原座位，只能作为全新座位重新加入
    const rejoin = engine.dispatch({
      type: 'JOIN_ROOM',
      playerToken: 'host_controls_token_1',
      nickname: '重新加入的玩家',
    });
    expect(rejoin.ok).toBe(true);
    expect(rejoin.playerId).toBeTruthy();

    state = engine.getAuthoritativeState();
    expect(state.players).toHaveLength(2);
    const rejoinedSeat = state.players.find(
      (p) => p.playerToken === 'host_controls_token_1'
    );
    expect(rejoinedSeat?.nickname).toBe('重新加入的玩家');
    expect(rejoinedSeat?.isHost).toBe(false);
    expect(state.players.filter((p) => p.isHost)).toHaveLength(1);
  });

  it('房主强制重开：redeal 清空挂起锁并立即重发，lobby 退回准备大厅', () => {
    const engine = new UnoEngine(ClassicMod, { rng: NO_SHUFFLE_RNG });
    const [hostId, p2, p3] = joinPlayers(engine, 3);
    engine.dispatch({ type: 'START_GAME', actorId: hostId });

    // 人为制造上一局遗留的质疑锁、叠牌栈与 UNO 窗口
    const dirty = JSON.parse(engine.serialize());
    dirty.phase = 'AWAITING_INTERACTION';
    dirty.table.direction = -1;
    dirty.table.pendingDrawStack = 8;
    dirty.table.pendingDrawSourceValue = 'wild_draw4';
    dirty.table.unoWindow = { targetPlayerId: p2, calledBySelf: false };
    dirty.table.pendingInteraction = {
      type: 'CHALLENGE_WILD_DRAW4',
      actorPlayerId: p3,
      offenderPlayerId: p2,
      sourceCardId: 'dirty_source_card',
      priorColor: 'red',
      declaredColor: 'blue',
      wasBluffing: true,
    };
    engine.hydrate(JSON.stringify(dirty));

    const redeal = engine.dispatch({
      type: 'HOST_RESTART_GAME',
      actorId: hostId,
      mode: 'redeal',
    });
    expect(redeal.ok).toBe(true);

    let state = engine.getAuthoritativeState();
    expect(state.phase).toBe('PLAYING');
    expect(state.roundNumber).toBe(2);
    expect(state.table.pendingDrawStack).toBe(0);
    expect(state.table.pendingDrawSourceValue).toBeNull();
    expect(state.table.pendingInteraction).toBeNull();
    expect(state.table.unoWindow).toBeNull();
    expect(state.table.hasDrawnThisTurn).toBe(false);
    expect(state.players.every((p) => p.hand.length === 7)).toBe(true);
    expect(countAllCards(engine)).toBe(108);

    const lobby = engine.dispatch({
      type: 'HOST_RESTART_GAME',
      actorId: hostId,
      mode: 'lobby',
    });
    expect(lobby.ok).toBe(true);

    state = engine.getAuthoritativeState();
    expect(state.phase).toBe('LOBBY');
    expect(state.drawPile).toHaveLength(0);
    expect(state.discardPile).toHaveLength(0);
    expect(state.players.every((p) => p.hand.length === 0)).toBe(true);
    expect(state.table.pendingDrawStack).toBe(0);
    expect(state.table.pendingInteraction).toBeNull();
    expect(state.table.unoWindow).toBeNull();
    expect(state.table.direction).toBe(1);
  });

  it('房主强制重开时人数不足 2 人自动退回准备大厅', () => {
    const engine = new UnoEngine(ClassicMod, { rng: NO_SHUFFLE_RNG });
    const [hostId] = joinPlayers(engine, 1);

    const res = engine.dispatch({
      type: 'HOST_RESTART_GAME',
      actorId: hostId,
      mode: 'redeal',
    });
    expect(res.ok).toBe(true);
    expect(engine.getAuthoritativeState().phase).toBe('LOBBY');
  });

  it('入房、有效动作与 SYNC_PLAYER_PRESENCE 会刷新 connected / lastActiveAt', () => {
    let now = 1_000;
    const engine = new UnoEngine(ClassicMod, {
      rng: NO_SHUFFLE_RNG,
      now: () => now,
    });
    const [p1, p2] = joinPlayers(engine, 2);

    let state = engine.getAuthoritativeState();
    expect(state.players[0]!.connected).toBe(true);
    expect(state.players[0]!.lastActiveAt).toBe(1_000);
    expect(state.players[1]!.connected).toBe(true);
    expect(state.players[1]!.lastActiveAt).toBe(1_000);

    // 公开视图同样携带在线与最近活跃时间
    let view = engine.getPlayerView(p1);
    expect(view.players.find((p) => p.id === p1)!.connected).toBe(true);
    expect(view.players.find((p) => p.id === p1)!.lastActiveAt).toBe(1_000);

    engine.dispatch({ type: 'START_GAME', actorId: p1 });
    const raw = JSON.parse(engine.serialize());
    raw.phase = 'PLAYING';
    raw.table.currentPlayerIndex = 0;
    raw.table.pendingDrawStack = 0;
    raw.table.pendingDrawSourceValue = null;
    raw.table.hasDrawnThisTurn = false;
    raw.table.drawnPlayableCardId = null;
    raw.table.unoWindow = null;
    raw.table.pendingInteraction = null;
    engine.hydrate(JSON.stringify(raw));

    now = 2_000;
    expect(engine.dispatch({ type: 'DRAW_CARD', actorId: p1 }).ok).toBe(true);
    state = engine.getAuthoritativeState();
    expect(state.players[0]!.lastActiveAt).toBe(2_000);

    now = 3_000;
    expect(
      engine.dispatch({
        type: 'SYNC_PLAYER_PRESENCE',
        playerId: p2,
        connected: false,
      }).ok
    ).toBe(true);
    view = engine.getPlayerView(p1);
    expect(view.players.find((p) => p.id === p2)!.connected).toBe(false);
    expect(view.players.find((p) => p.id === p2)!.isConnected).toBe(false);
    expect(state.players[1]!.lastActiveAt).toBe(1_000);

    now = 4_000;
    expect(
      engine.dispatch({
        type: 'SYNC_PLAYER_PRESENCE',
        playerId: p2,
        connected: true,
      }).ok
    ).toBe(true);
    state = engine.getAuthoritativeState();
    expect(state.players[1]!.connected).toBe(true);
    expect(state.players[1]!.lastActiveAt).toBe(4_000);

    // 失败动作不是有效活跃信号
    now = 5_000;
    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: p2,
        cardId: 'not_in_hand',
      }).ok
    ).toBe(false);
    expect(engine.getAuthoritativeState().players[1]!.lastActiveAt).toBe(4_000);

    // 相同令牌重新入房同样刷新活跃时间
    now = 6_000;
    expect(
      engine.dispatch({
        type: 'JOIN_ROOM',
        playerToken: 'host_controls_token_0',
        nickname: '玩家1',
      }).ok
    ).toBe(true);
    expect(engine.getAuthoritativeState().players[0]!.lastActiveAt).toBe(6_000);

    // 不存在的玩家同步应失败
    expect(
      engine.dispatch({
        type: 'SYNC_PLAYER_PRESENCE',
        playerId: 'missing_player',
        connected: true,
      }).ok
    ).toBe(false);
  });
});
