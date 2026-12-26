// packages/game-core/src/__tests__/phase4.test.ts

import { describe, expect, it } from 'vitest';
import {
  buildCollabDeck,
  ClassicMod,
  getModById,
  StarlightCollabMod,
  UnoEngine,
  type ActionTag,
  type Card,
  type CardColor,
  type CardFace,
  type CardValue,
  type RuleMod,
} from '../index';

function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tagsFor(value: string, color: string): ActionTag[] {
  if (/^[0-9]$/.test(value)) return ['number'];
  if (color === 'wild' || value.startsWith('wild')) return ['wild', 'choose_color'];
  if (value.startsWith('draw')) return ['action', 'draw', 'stackable'];
  if (value === 'skip') return ['action', 'skip'];
  if (value === 'reverse') return ['action', 'reverse'];
  return ['action'];
}

function makeCard(
  id: string,
  color: CardColor,
  value: CardValue,
  score = 1
): Card {
  const face: CardFace = {
    color,
    value,
    score,
    actionTags: tagsFor(String(value), color),
  };
  return { id, lightFace: face };
}

function joinPlayers(engine: UnoEngine, count: number): string[] {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const res = engine.dispatch({
      type: 'JOIN_ROOM',
      playerToken: `phase4_token_${i}`,
      nickname: `阶段四玩家${i + 1}`,
    });
    expect(res.ok).toBe(true);
    ids.push(res.playerId!);
  }
  return ids;
}

function resetTable(raw: any): void {
  raw.phase = 'PLAYING';
  raw.table.currentPlayerIndex = 0;
  raw.table.activeSide = 'light';
  raw.table.currentSide = 'light';
  raw.table.activeColor = 'blue';
  raw.table.activeValue = '9';
  raw.table.direction = 1;
  raw.table.pendingDrawStack = 0;
  raw.table.pendingDrawCount = 0;
  raw.table.activePenaltyTier = 0;
  raw.table.pendingDrawSourceValue = null;
  raw.table.hasDrawnThisTurn = false;
  raw.table.drawnPlayableCardId = null;
  raw.table.unoWindow = null;
  raw.table.pendingInteraction = null;
}

function mutateState(engine: UnoEngine, mutate: (raw: any) => void): void {
  const raw = JSON.parse(engine.serialize());
  mutate(raw);
  engine.hydrate(JSON.stringify(raw));
}

const starlightRuleMod = getModById('collab-starlight') as RuleMod;

function createCollabGame(
  count = 2,
  rngSeed = 401,
  houseRules?: Record<string, unknown>
): { engine: UnoEngine; ids: string[] } {
  const engine = new UnoEngine(starlightRuleMod, {
    rng: seededRng(rngSeed),
    houseRules: houseRules as never,
  });
  const ids = joinPlayers(engine, count);
  expect(engine.dispatch({ type: 'START_GAME', actorId: ids[0] }).ok).toBe(true);
  return { engine, ids };
}

describe('阶段四：星穹护盾联名版 SDK', () => {
  it('牌库严格 116 张，包含 4 张星穹护盾与 4 张引力决斗，并透出卡面元数据', () => {
    const specDeck = buildCollabDeck(StarlightCollabMod);
    expect(specDeck).toHaveLength(116);
    expect(specDeck.filter((c) => c.value === 'wild_collab_shield')).toHaveLength(4);
    expect(specDeck.filter((c) => c.value === 'wild_collab_duel')).toHaveLength(4);

    const engineDeck = starlightRuleMod.buildDeck(seededRng(402));
    expect(engineDeck).toHaveLength(116);
    const shield = engineDeck.find((c) => c.lightFace.value === 'wild_collab_shield');
    const duel = engineDeck.find((c) => c.lightFace.value === 'wild_collab_duel');
    expect(shield?.lightFace.title).toBe('星穹护盾');
    expect(shield?.lightFace.badgeIcon).toBe('🛡️');
    expect(shield?.lightFace.skillDescription).toContain('星穹护盾');
    expect(duel?.lightFace.title).toBe('引力决斗');
    expect(duel?.lightFace.badgeIcon).toBe('⚔️');
    expect(starlightRuleMod.modId).toBe('collab-starlight');
    expect(starlightRuleMod.requiredAssets).toEqual(
      expect.arrayContaining(['starlight_shield', 'starlight_duel'])
    );
  });

  it('打出 wild_collab_shield 获得护盾，并抵消下一次 +2 罚牌且清空罚牌池', () => {
    const { engine, ids } = createCollabGame();
    const [hostId, guestId] = ids;
    mutateState(engine, (raw) => {
      resetTable(raw);
      raw.players[0].hand = [
        makeCard('p4_shield_1', 'wild', 'wild_collab_shield', 50),
        makeCard('p4_keep_1', 'green', '1', 1),
      ];
      raw.players[1].hand = [
        makeCard('p4_red_draw2', 'red', 'draw2', 20),
        makeCard('p4_keep_2', 'yellow', '2', 2),
      ];
    });

    const shieldPlay = engine.dispatch({
      type: 'PLAY_CARD',
      actorId: hostId,
      cardId: 'p4_shield_1',
      chosenColor: 'red',
    });
    expect(shieldPlay.ok).toBe(true);
    let state = engine.getAuthoritativeState();
    expect(state.players[0]!.shieldCount).toBe(1);
    expect((state.collabState.shields as Record<string, number>)[hostId]).toBe(1);
    expect(engine.getPlayerView(guestId).players.find((p) => p.id === hostId)?.shieldCount).toBe(1);
    expect(state.table.activeColor).toBe('red');

    const draw2Play = engine.dispatch({
      type: 'PLAY_CARD',
      actorId: guestId,
      cardId: 'p4_red_draw2',
    });
    expect(draw2Play.ok).toBe(true);
    state = engine.getAuthoritativeState();
    expect(state.table.pendingDrawStack).toBe(2);
    expect(state.table.currentPlayerIndex).toBe(0);

    const handBeforePenalty = state.players[0]!.hand.length;
    const penaltyDraw = engine.dispatch({ type: 'DRAW_CARD', actorId: hostId });
    expect(penaltyDraw.ok).toBe(true);
    state = engine.getAuthoritativeState();
    expect(state.players[0]!.hand).toHaveLength(handBeforePenalty);
    expect(state.players[0]!.shieldCount).toBe(0);
    expect((state.collabState.shields as Record<string, number>)[hostId]).toBe(0);
    expect(state.table.pendingDrawStack).toBe(0);
    expect(state.table.pendingDrawCount).toBe(0);
    expect(state.eventLog.some((ev) => ev.message.includes('星穹护盾破碎'))).toBe(true);
  });

  it('联名万能特殊牌未传色时进入选色窗口，RESOLVE_INTERACTION 后正常结算', () => {
    const { engine, ids } = createCollabGame(2, 405);
    const [hostId] = ids;
    mutateState(engine, (raw) => {
      resetTable(raw);
      raw.players[0].hand = [
        makeCard('p4_shield_pending', 'wild', 'wild_collab_shield', 50),
        makeCard('p4_keep_pending', 'green', '1', 1),
      ];
      raw.players[1].hand = [
        makeCard('p4_keep_pending_2', 'yellow', '2', 2),
        makeCard('p4_keep_pending_3', 'blue', '3', 3),
      ];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: hostId,
        cardId: 'p4_shield_pending',
      }).ok
    ).toBe(true);
    let state = engine.getAuthoritativeState();
    expect(state.phase).toBe('AWAITING_INTERACTION');
    expect(state.table.pendingInteraction?.type).toBe('CHOOSE_COLOR');
    expect(state.players[0]!.shieldCount).toBe(0);

    expect(
      engine.dispatch({
        type: 'RESOLVE_INTERACTION',
        actorId: hostId,
        resolution: { type: 'CHOOSE_COLOR', color: 'green' },
      }).ok
    ).toBe(true);
    state = engine.getAuthoritativeState();
    expect(state.phase).toBe('PLAYING');
    expect(state.table.pendingInteraction).toBeNull();
    expect(state.table.activeColor).toBe('green');
    expect(state.players[0]!.shieldCount).toBe(1);
    expect(state.table.currentPlayerIndex).toBe(1);
  });

  it('护盾也能抵消未开启质疑叠牌时的 +4 罚抽', () => {
    const { engine, ids } = createCollabGame(2, 403, {
      enableWildDraw4Challenge: false,
      allowStacking: false,
    });
    const [hostId, guestId] = ids;
    mutateState(engine, (raw) => {
      resetTable(raw);
      raw.players[0].hand = [
        makeCard('p4_shield_2', 'wild', 'wild_collab_shield', 50),
        makeCard('p4_keep_3', 'green', '3', 3),
      ];
      raw.players[1].hand = [
        makeCard('p4_wild4', 'wild', 'wild_draw4', 50),
        makeCard('p4_keep_4', 'yellow', '4', 4),
      ];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: hostId,
        cardId: 'p4_shield_2',
        chosenColor: 'red',
      }).ok
    ).toBe(true);
    const before = engine.getAuthoritativeState().players[0]!.hand.length;
    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: guestId,
        cardId: 'p4_wild4',
        chosenColor: 'green',
      }).ok
    ).toBe(true);

    const state = engine.getAuthoritativeState();
    expect(state.players[0]!.hand).toHaveLength(before);
    expect(state.players[0]!.shieldCount).toBe(0);
    expect(state.table.pendingDrawCount).toBe(0);
    expect(state.eventLog.some((ev) => ev.message.includes('抵消了 +4 罚牌'))).toBe(true);
  });

  it('打出 wild_collab_duel 正常比点并令败者摸 3 张牌', () => {
    const { engine, ids } = createCollabGame();
    const [hostId, guestId] = ids;
    mutateState(engine, (raw) => {
      resetTable(raw);
      raw.players[0].hand = [
        makeCard('p4_duel', 'wild', 'wild_collab_duel', 50),
        makeCard('p4_high_score', 'red', '9', 9),
      ];
      raw.players[1].hand = [
        makeCard('p4_low_score', 'blue', '1', 1),
        makeCard('p4_other', 'green', '8', 8),
      ];
    });

    const beforeOpponentHand = engine.getAuthoritativeState().players[1]!.hand.length;
    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: hostId,
        cardId: 'p4_duel',
        chosenColor: 'yellow',
      }).ok
    ).toBe(true);

    const state = engine.getAuthoritativeState();
    // 发起者剩余手牌最小点数 9 >= 对手 1：对手落败并罚摸 3 张
    expect(state.players[1]!.hand).toHaveLength(beforeOpponentHand + 3);
    expect(state.players[0]!.hand).toHaveLength(1);
    expect(state.eventLog.some((ev) => ev.message.includes('引力决斗'))).toBe(true);
    expect(state.eventLog.some((ev) => ev.message.includes('落败罚摸 3 张牌'))).toBe(true);
  });
});

describe('阶段四：AI 机器人、临时托管与自动步进', () => {
  it('ADD_BOT / REMOVE_BOT / TOGGLE_PLAYER_HOSTING / autoHostAfk 房规闭环', () => {
    const engine = new UnoEngine(ClassicMod, { rng: seededRng(410) });
    const [hostId, guestId] = joinPlayers(engine, 2);

    // 非房主不能添加机器人
    expect(engine.dispatch({ type: 'ADD_BOT', actorId: guestId }).ok).toBe(false);

    const bot1 = engine.dispatch({
      type: 'ADD_BOT',
      actorId: hostId,
      difficulty: 'aggressive',
    });
    const bot2 = engine.dispatch({ type: 'ADD_BOT', actorId: hostId });
    expect(bot1.ok).toBe(true);
    expect(bot2.ok).toBe(true);
    expect(bot1.playerId).toBeTruthy();
    expect(bot2.playerId).toBeTruthy();

    let state = engine.getAuthoritativeState();
    expect(state.players).toHaveLength(4);
    const bots = state.players.filter((p) => p.isBot);
    expect(bots).toHaveLength(2);
    expect(new Set(bots.map((p) => p.nickname)).size).toBe(2);
    expect(state.players.find((p) => p.id === bot1.playerId)?.botDifficulty).toBe(
      'aggressive'
    );
    expect(state.players.find((p) => p.id === bot1.playerId)?.connected).toBe(true);

    // 非房主 / 非机器人不能移除
    expect(
      engine.dispatch({
        type: 'REMOVE_BOT',
        actorId: guestId,
        botPlayerId: bot1.playerId!,
      }).ok
    ).toBe(false);
    expect(
      engine.dispatch({
        type: 'REMOVE_BOT',
        actorId: hostId,
        botPlayerId: guestId,
      }).ok
    ).toBe(false);

    expect(
      engine.dispatch({
        type: 'REMOVE_BOT',
        actorId: hostId,
        botPlayerId: bot2.playerId!,
      }).ok
    ).toBe(true);
    expect(engine.getAuthoritativeState().players).toHaveLength(3);

    expect(
      engine.dispatch({
        type: 'TOGGLE_PLAYER_HOSTING',
        actorId: guestId,
        hosted: true,
      }).ok
    ).toBe(true);
    expect(
      engine.getAuthoritativeState().players.find((p) => p.id === guestId)?.isHosted
    ).toBe(true);
    expect(
      engine.getPlayerView(hostId).players.find((p) => p.id === guestId)?.isHosted
    ).toBe(true);

    expect(
      engine.dispatch({
        type: 'UPDATE_HOUSE_RULES',
        actorId: hostId,
        rules: { autoHostAfk: false },
      }).ok
    ).toBe(true);
    expect(engine.getAuthoritativeState().houseRules.autoHostAfk).toBe(false);

    // 房主也开启托管后，4 个座位全部自动驱动；600ms 节流阻止重复步进
    expect(
      engine.dispatch({
        type: 'TOGGLE_PLAYER_HOSTING',
        actorId: hostId,
        hosted: true,
      }).ok
    ).toBe(true);
    expect(engine.dispatch({ type: 'START_GAME', actorId: hostId }).ok).toBe(true);
    const first = engine.stepAutomatedTurn(1000);
    expect(first.executed).toBe(true);
    const throttled = engine.stepAutomatedTurn(1300);
    expect(throttled.executed).toBe(false);
    const next = engine.stepAutomatedTurn(1700);
    expect(next.executed).toBe(true);
  });

  it('断线超时后自动托管会代打，但不会把离线玩家误标为在线', () => {
    const engine = new UnoEngine(ClassicMod, { rng: seededRng(411) });
    const [hostId, guestId] = joinPlayers(engine, 2);
    expect(engine.dispatch({ type: 'START_GAME', actorId: hostId }).ok).toBe(true);

    mutateState(engine, (raw) => {
      resetTable(raw);
      raw.table.currentPlayerIndex = 1;
      raw.table.activeColor = 'red';
      raw.table.activeValue = '5';
      raw.players[1].connected = false;
      raw.players[1].isConnected = false;
      raw.players[1].lastActiveAt = 0;
    });

    // 房主可在牌局进行中关闭 autoHostAfk；关闭后离线超时玩家不会被自动代打
    expect(
      engine.dispatch({
        type: 'UPDATE_HOUSE_RULES',
        actorId: hostId,
        rules: { autoHostAfk: false },
      }).ok
    ).toBe(true);
    expect(engine.stepAutomatedTurn(100000, true).executed).toBe(false);

    expect(
      engine.dispatch({
        type: 'UPDATE_HOUSE_RULES',
        actorId: hostId,
        rules: { autoHostAfk: true },
      }).ok
    ).toBe(true);
    const timedOut = engine.stepAutomatedTurn(100000, true);
    expect(timedOut.executed).toBe(true);
    expect(timedOut.actorId).toBe(guestId);

    const state = engine.getAuthoritativeState();
    const guest = state.players.find((p) => p.id === guestId)!;
    expect(guest.connected).toBe(false);
    expect(guest.isConnected).toBe(false);
    expect(guest.lastActiveAt).toBe(0);
  });
});

describe.each([
  { modId: 'classic' as const, seed: 421 },
  { modId: 'flip' as const, seed: 422 },
  { modId: 'no-mercy' as const, seed: 423 },
  { modId: 'collab-starlight' as const, seed: 424 },
])('阶段四：4 个自动座位在 $modId 模式完整打完一局', ({ modId, seed }) => {
  it('纯同步 stepAutomatedTurn 循环直至胜者产生，零报错零死锁', () => {
    const mod = getModById(modId);
    expect(mod).toBeTruthy();
    const engine = new UnoEngine(mod!, { rng: seededRng(seed) });
    const hostId = joinPlayers(engine, 1)[0]!;

    // 房主 + 3 个 AI 机器人 = 4 个自动座位（房主本人开启临时托管）
    for (let i = 0; i < 3; i++) {
      const bot = engine.dispatch({
        type: 'ADD_BOT',
        actorId: hostId,
        difficulty: i === 0 ? 'aggressive' : 'normal',
      });
      expect(bot.ok).toBe(true);
    }
    expect(engine.getAuthoritativeState().players).toHaveLength(4);
    expect(engine.dispatch({ type: 'TOGGLE_PLAYER_HOSTING', actorId: hostId, hosted: true }).ok).toBe(
      true
    );
    expect(engine.dispatch({ type: 'START_GAME', actorId: hostId }).ok).toBe(true);

    let now = 1_000_000;
    let steps = 0;
    let finalPhase = engine.getAuthoritativeState().phase;
    for (; steps < 20000; steps++) {
      finalPhase = engine.getAuthoritativeState().phase;
      if (finalPhase === 'GAME_OVER' || finalPhase === 'ROUND_END') break;
      const step = engine.stepAutomatedTurn(now, true);
      now += 700;
      expect(step.error).toBeUndefined();
      expect(step.executed).toBe(true);
    }

    const state = engine.getAuthoritativeState();
    expect(steps).toBeLessThan(20000);
    expect(['GAME_OVER', 'ROUND_END']).toContain(state.phase);
    expect(Boolean(state.table.gameWinnerId || state.table.roundWinnerId)).toBe(true);
  });
});
