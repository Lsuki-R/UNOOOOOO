// packages/game-core/src/__tests__/classic.test.ts

import { describe, expect, it } from 'vitest';
import {
  buildClassicDeck,
  ClassicMod,
  computeBotAction,
  SuperStarCollabMod,
  UnoEngine,
} from '../index';

describe('UNO Classic 核心状态机与扩展机制测试', () => {
  it('标准经典牌库应严格包含 108 张卡牌', () => {
    const deck = buildClassicDeck();
    expect(deck).toHaveLength(108);
    expect(deck.filter((c) => c.lightFace.value === 'wild')).toHaveLength(4);
    expect(deck.filter((c) => c.lightFace.value === 'wild_draw4')).toHaveLength(4);
  });

  it('防作弊视图裁剪：不应泄露他人手牌、摸牌堆、身份令牌及 +4 虚张声势机密位', () => {
    const engine = new UnoEngine(ClassicMod, { rng: () => 0.42 });
    const p1 = engine.dispatch({
      type: 'JOIN_ROOM',
      playerToken: 'secret_token_1',
      nickname: '房主阿明',
    }).playerId!;
    const p2 = engine.dispatch({
      type: 'JOIN_ROOM',
      playerToken: 'secret_token_2',
      nickname: '牌友小红',
    }).playerId!;

    engine.dispatch({ type: 'START_GAME', actorId: p1 });

    const p1View = engine.getPlayerView(p1);
    const selfSeat = p1View.players.find((p) => p.id === p1)!;
    const opponentSeat = p1View.players.find((p) => p.id === p2)!;

    expect(selfSeat.hand).toHaveLength(7);
    expect(opponentSeat.hand).toBeUndefined();
    expect(opponentSeat.handCount).toBe(7);
    expect((opponentSeat as unknown as Record<string, unknown>).playerToken).toBeUndefined();
    expect((p1View as unknown as Record<string, unknown>).drawPile).toBeUndefined();
  });

  it('双人局打出 Reverse 应等效于 Skip，出牌权继续留在当前玩家', () => {
    const engine = new UnoEngine(ClassicMod);
    const p1 = engine.dispatch({ type: 'JOIN_ROOM', playerToken: 't1', nickname: 'A' }).playerId!;
    engine.dispatch({ type: 'JOIN_ROOM', playerToken: 't2', nickname: 'B' });
    engine.dispatch({ type: 'START_GAME', actorId: p1 });

    const raw = JSON.parse(engine.serialize());
    raw.phase = 'PLAYING';
    raw.table.currentPlayerIndex = 0;
    raw.table.activeColor = 'red';
    raw.table.activeValue = '5';
    raw.table.pendingInteraction = null;
    raw.players[0].hand = [
      {
        id: 'test_rev',
        lightFace: { color: 'red', value: 'reverse', score: 20, actionTags: ['action', 'reverse'] },
      },
      {
        id: 'test_num',
        lightFace: { color: 'red', value: '9', score: 9, actionTags: ['number'] },
      },
    ];
    engine.hydrate(JSON.stringify(raw));

    const res = engine.dispatch({
      type: 'PLAY_CARD',
      actorId: p1,
      cardId: 'test_rev',
      sayUno: true,
    });
    expect(res.ok).toBe(true);
    expect(engine.getPlayerView(p1).table.currentPlayerIndex).toBe(0);
  });

  it('支持 +4 合法性质疑（违规虚张声势罚上家 4 张 vs 合法出牌反罚质疑者 6 张）与漏喊 UNO 举报', () => {
    const engine = new UnoEngine(ClassicMod);
    const p1 = engine.dispatch({ type: 'JOIN_ROOM', playerToken: 't1', nickname: 'A' }).playerId!;
    const p2 = engine.dispatch({ type: 'JOIN_ROOM', playerToken: 't2', nickname: 'B' }).playerId!;
    engine.dispatch({ type: 'START_GAME', actorId: p1 });

    const raw = JSON.parse(engine.serialize());
    raw.phase = 'PLAYING';
    raw.table.currentPlayerIndex = 0;
    raw.table.activeColor = 'green';
    raw.table.activeValue = '3';
    raw.table.pendingInteraction = null;
    raw.players[0].hand = [
      {
        id: 'c_wd4',
        lightFace: {
          color: 'wild',
          value: 'wild_draw4',
          score: 50,
          actionTags: ['wild', 'draw', 'stackable', 'choose_color', 'challengeable'],
        },
      },
      {
        id: 'c_g8',
        lightFace: { color: 'green', value: '8', score: 8, actionTags: ['number'] },
      },
    ];
    engine.hydrate(JSON.stringify(raw));

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: p1,
        cardId: 'c_wd4',
        chosenColor: 'blue',
      }).ok
    ).toBe(true);

    const p2ViewBefore = engine.getPlayerView(p2);
    expect(p2ViewBefore.table.pendingInteraction?.type).toBe('CHALLENGE_WILD_DRAW4');
    expect(
      (p2ViewBefore.table.pendingInteraction as unknown as Record<string, unknown>).wasBluffing
    ).toBeUndefined();

    expect(engine.dispatch({ type: 'CATCH_UNO', actorId: p2 }).ok).toBe(true);
    expect(
      engine.dispatch({
        type: 'RESOLVE_INTERACTION',
        actorId: p2,
        resolution: { type: 'CHALLENGE_WILD_DRAW4', decision: 'CHALLENGE' },
      }).ok
    ).toBe(true);

    const p1After = engine.getPlayerView(p1);
    expect(p1After.players.find((p) => p.id === p1)!.handCount).toBe(7);
    expect(p1After.table.currentPlayerIndex).toBe(1);
  });

  it('联名示范包 SuperStarCollabMod 支持反弹累计罚牌池与大厅无缝切换玩法', () => {
    const engine = new UnoEngine(ClassicMod);
    const p1 = engine.dispatch({ type: 'JOIN_ROOM', playerToken: 't1', nickname: 'A' }).playerId!;
    const p2 = engine.dispatch({ type: 'JOIN_ROOM', playerToken: 't2', nickname: 'B' }).playerId!;

    expect(engine.switchMod(SuperStarCollabMod).ok).toBe(true);
    expect(engine.getPlayerView(p1).modId).toBe('uno-collab-superstar');

    engine.dispatch({ type: 'START_GAME', actorId: p1 });
    const raw = JSON.parse(engine.serialize());
    raw.phase = 'PLAYING';
    raw.table.currentPlayerIndex = 1; // 轮到 p2 承受 +2
    raw.table.pendingDrawStack = 2;
    raw.table.pendingDrawSourceValue = 'draw2';
    raw.players[1].hand = [
      {
        id: 'collab_superstar_1',
        lightFace: {
          color: 'wild',
          value: 'collab_super_star',
          score: 50,
          actionTags: ['wild', 'choose_color', 'stackable', 'tag_reflect'],
        },
      },
      {
        id: 'c_r1',
        lightFace: { color: 'red', value: '1', score: 1, actionTags: ['number'] },
      },
    ];
    engine.hydrate(JSON.stringify(raw));

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: p2,
        cardId: 'collab_superstar_1',
        chosenColor: 'yellow',
        sayUno: true,
      }).ok
    ).toBe(true);

    const viewAfter = engine.getPlayerView(p1);
    expect(viewAfter.table.activeColor).toBe('yellow');
    expect(viewAfter.table.pendingDrawStack).toBe(2);
    expect(viewAfter.table.currentPlayerIndex).toBe(0); // +2 已被反弹回 p1!
  });

  it('AI 机器人决策器可基于裁剪后的安全视图自动完成合法出牌或摸牌', () => {
    const engine = new UnoEngine(ClassicMod, { rng: () => 0.35 });
    const hostId = engine.dispatch({
      type: 'JOIN_ROOM',
      playerToken: 'host_t',
      nickname: '房主',
    }).playerId!;
    const botId = engine.dispatch({
      type: 'JOIN_ROOM',
      playerToken: 'bot_t',
      nickname: '机器人阿狸',
      isBot: true,
    }).playerId!;

    engine.dispatch({ type: 'START_GAME', actorId: hostId });

    for (let step = 0; step < 12; step++) {
      const state = engine.getAuthoritativeState();
      if (state.phase === 'GAME_OVER' || state.phase === 'ROUND_END') break;
      const actorId =
        state.phase === 'AWAITING_INTERACTION' && state.table.pendingInteraction
          ? state.table.pendingInteraction.actorPlayerId
          : state.players[state.table.currentPlayerIndex].id;

      const view = engine.getPlayerView(actorId);
      const action = computeBotAction(view, () => 0.5);
      expect(action).not.toBeNull();
      expect(engine.dispatch(action!).ok).toBe(true);
    }

    expect(engine.getPlayerView(botId).eventLog.length).toBeGreaterThan(2);
  });
});
