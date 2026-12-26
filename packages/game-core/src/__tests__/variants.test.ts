// packages/game-core/src/__tests__/variants.test.ts

import { describe, expect, it } from 'vitest';
import {
  buildFlipDeck,
  buildNoMercyDeck,
  canStackNoMercyPenalty,
  ClassicMod,
  FlipMod,
  getActiveFace,
  getOppositeFace,
  NoMercyMod,
  UnoEngine,
  type ActionTag,
  type Card,
  type CardColor,
  type CardFace,
  type CardValue,
  type HouseRules,
  type RuleMod,
} from '../index';

const NO_SHUFFLE_RNG = () => 0.999999;

/** 简单可复现的确定性伪随机序列，便于 No Mercy 牌库洗牌 */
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
  if (value.startsWith('draw')) return ['action', 'draw'];
  if (value === 'discard_all') return ['action', 'discard_all'];
  if (value === 'skip_everyone') return ['action', 'skip', 'skip_everyone'];
  if (value === 'skip') return ['action', 'skip'];
  if (value === 'reverse') return ['action', 'reverse'];
  if (value === 'flip') return ['action', 'flip'];
  return ['action'];
}

function makeFace(color: CardColor, value: CardValue): CardFace {
  return {
    color,
    value,
    score: 1,
    actionTags: tagsFor(String(value), color),
  };
}

function makeCard(
  id: string,
  lightColor: CardColor,
  lightValue: CardValue,
  dark?: { color: CardColor; value: CardValue }
): Card {
  return {
    id,
    lightFace: makeFace(lightColor, lightValue),
    darkFace: dark ? makeFace(dark.color, dark.value) : undefined,
  };
}

function joinPlayers(engine: UnoEngine, count: number): string[] {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const res = engine.dispatch({
      type: 'JOIN_ROOM',
      playerToken: `variant_token_${i}`,
      nickname: `玩家${i + 1}`,
    });
    expect(res.ok).toBe(true);
    ids.push(res.playerId!);
  }
  return ids;
}

function createEngine(
  mod: RuleMod,
  count: number,
  options: {
    rng?: () => number;
    houseRules?: Partial<HouseRules>;
    now?: () => number;
  } = {}
): { engine: UnoEngine; ids: string[] } {
  const engine = new UnoEngine(mod, {
    rng: options.rng ?? seededRng(20261225),
    houseRules: options.houseRules,
    now: options.now,
  });
  const ids = joinPlayers(engine, count);
  expect(engine.dispatch({ type: 'START_GAME', actorId: ids[0] }).ok).toBe(true);
  return { engine, ids };
}

function mutateState(engine: UnoEngine, mutate: (raw: any) => void): void {
  const raw = JSON.parse(engine.serialize());
  mutate(raw);
  engine.hydrate(JSON.stringify(raw));
}

function resetTableForTest(
  raw: any,
  overrides: {
    currentPlayerIndex?: number;
    activeSide?: 'light' | 'dark';
    activeColor?: string;
    activeValue?: string;
    direction?: 1 | -1;
  } = {}
): void {
  raw.phase = 'PLAYING';
  raw.table.currentPlayerIndex = overrides.currentPlayerIndex ?? 0;
  raw.table.activeSide = overrides.activeSide ?? 'light';
  raw.table.currentSide = overrides.activeSide ?? 'light';
  raw.table.activeColor = overrides.activeColor ?? 'red';
  raw.table.activeValue = overrides.activeValue ?? '5';
  raw.table.direction = overrides.direction ?? 1;
  raw.table.pendingDrawStack = 0;
  raw.table.pendingDrawCount = 0;
  raw.table.activePenaltyTier = 0;
  raw.table.pendingDrawSourceValue = null;
  raw.table.hasDrawnThisTurn = false;
  raw.table.drawnPlayableCardId = null;
  raw.table.unoWindow = null;
  raw.table.pendingInteraction = null;
}

describe('UNO Flip! 双面翻转版', () => {
  it('双面牌库严格为 112 张并可直接用于权威引擎', () => {
    const deck = buildFlipDeck(seededRng(7));
    expect(deck).toHaveLength(112);
    expect(deck.every((card) => Boolean(card.lightFace && card.darkFace))).toBe(true);

    const lightColors = new Set(
      deck
        .map((card) => card.lightFace.color)
        .filter((color) => color !== 'wild')
    );
    expect([...lightColors].sort()).toEqual(['blue', 'green', 'red', 'yellow']);

    const darkColors = new Set(
      deck
        .map((card) => card.darkFace.color)
        .filter((color) => color !== 'wild')
    );
    expect([...darkColors].sort()).toEqual(['orange', 'pink', 'purple', 'teal']);

    expect(FlipMod.modId).toBe('flip');
    const engineDeck = FlipMod.buildDeck(seededRng(7));
    expect(engineDeck).toHaveLength(112);
    expect(engineDeck.every((card) => Boolean(card.darkFace))).toBe(true);
  });

  it('开局首张起始牌为 flip 时立即翻面进入黑暗面', () => {
    const { engine } = createEngine(FlipMod, 2, { rng: seededRng(6) });
    const state = engine.getAuthoritativeState();
    expect(state.table.activeSide).toBe('dark');
    expect(state.table.currentSide).toBe('dark');
    expect(state.table.activeColor).toBe('orange');
    expect(state.table.activeValue).toBe('7');
  });

  it('打出 flip 后全场切换至黑暗面并以弃牌堆顶牌的新面颜色作为激活色', () => {
    const { engine, ids } = createEngine(FlipMod, 2, { rng: NO_SHUFFLE_RNG });
    mutateState(engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('flip_card', 'red', 'flip', { color: 'orange', value: '7' }),
        makeCard('extra_red', 'red', '5'),
      ];
      raw.players[1].hand = [makeCard('other_card', 'blue', '4')];
    });

    const result = engine.dispatch({
      type: 'PLAY_CARD',
      actorId: ids[0],
      cardId: 'flip_card',
      sayUno: true,
    });
    expect(result.ok).toBe(true);

    const state = engine.getAuthoritativeState();
    expect(state.table.activeSide).toBe('dark');
    expect(state.table.currentSide).toBe('dark');
    expect(state.table.activeColor).toBe('orange');
    expect(state.table.activeValue).toBe('7');

    const view = engine.getPlayerView(ids[1]);
    expect(view.table.activeSide).toBe('dark');
    expect(view.table.currentSide).toBe('dark');
    expect(view.table.activeColor).toBe('orange');
  });

  it('黑暗面 skip_everyone 会让出牌者立即继续行动，且暗面 draw5 罚抽并跳过下家', () => {
    const { engine, ids } = createEngine(FlipMod, 3, { rng: NO_SHUFFLE_RNG });
    mutateState(engine, (raw) => {
      resetTableForTest(raw, {
        activeSide: 'dark',
        activeColor: 'teal',
        activeValue: '4',
      });
      raw.players[0].hand = [
        makeCard('skip_everyone_card', 'red', '5', {
          color: 'teal',
          value: 'skip_everyone',
        }),
        makeCard('extra_card', 'pink', '2'),
      ];
      raw.players[1].hand = [makeCard('p1_card', 'purple', '1')];
      raw.players[2].hand = [makeCard('p2_card', 'orange', '1')];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'skip_everyone_card',
      }).ok
    ).toBe(true);
    expect(engine.getAuthoritativeState().table.currentPlayerIndex).toBe(0);

    // 再打出一张黑暗面 draw5，下家应摸 5 张并被跳过
    mutateState(engine, (raw) => {
      resetTableForTest(raw, {
        activeSide: 'dark',
        activeColor: 'pink',
        activeValue: '9',
      });
      raw.players[0].hand = [
        makeCard('draw5_card', 'pink', 'draw5'),
        makeCard('extra_card2', 'teal', '3'),
      ];
      raw.players[1].hand = [];
      raw.players[2].hand = [makeCard('p2_card_2', 'orange', '2')];
    });
    const drawPileBefore = engine.getAuthoritativeState().drawPile.length;
    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'draw5_card',
      }).ok
    ).toBe(true);

    const state = engine.getAuthoritativeState();
    expect(state.players[1]!.hand).toHaveLength(5);
    expect(state.drawPile.length).toBe(drawPileBefore - 5);
    expect(state.table.currentPlayerIndex).toBe(2);
  });

  it('光明面 draw1 罚抽 1 张并跳过下家', () => {
    const { engine, ids } = createEngine(FlipMod, 3, { rng: NO_SHUFFLE_RNG });
    mutateState(engine, (raw) => {
      resetTableForTest(raw, {
        activeSide: 'light',
        activeColor: 'red',
        activeValue: '4',
      });
      raw.players[0].hand = [
        makeCard('light_draw1', 'red', 'draw1'),
        makeCard('light_keep', 'blue', '2'),
      ];
      raw.players[1].hand = [];
      raw.players[2].hand = [makeCard('light_p2', 'green', '1')];
    });
    const drawPileBefore = engine.getAuthoritativeState().drawPile.length;

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'light_draw1',
      }).ok
    ).toBe(true);

    const state = engine.getAuthoritativeState();
    expect(state.players[1]!.hand).toHaveLength(1);
    expect(state.drawPile.length).toBe(drawPileBefore - 1);
    expect(state.table.currentPlayerIndex).toBe(2);
  });

  it('黑暗面 wild_draw_color 连续抽牌直到出现所选颜色（万能牌不停）', () => {
    const { engine, ids } = createEngine(FlipMod, 2, { rng: NO_SHUFFLE_RNG });
    const wildCard = makeCard('wheel_wild', 'red', '5', {
      color: 'wild',
      value: 'wild_draw_color',
    });
    const wrongTeal = makeCard('wrong_teal', 'red', '4', {
      color: 'teal',
      value: '3',
    });
    const targetPink = makeCard('target_pink', 'red', '3', {
      color: 'pink',
      value: '2',
    });

    mutateState(engine, (raw) => {
      resetTableForTest(raw, {
        activeSide: 'dark',
        activeColor: 'purple',
        activeValue: '8',
      });
      raw.players[0].hand = [wildCard, makeCard('keep_card', 'red', '1')];
      raw.players[1].hand = [];
      // drawPile 从末尾 pop，因此实际抽牌顺序为 wheel_wild -> wrong_teal -> target_pink
      raw.drawPile = [targetPink, wrongTeal, wildCard];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'wheel_wild',
        chosenColor: 'pink',
        sayUno: true,
      }).ok
    ).toBe(true);

    const state = engine.getAuthoritativeState();
    expect(state.players[1]!.hand).toHaveLength(3);
    const drawnFaces = state.players[1]!.hand.map((card) =>
      getActiveFace(card, 'dark')
    );
    expect(drawnFaces.map((face) => face.color)).toEqual(['wild', 'teal', 'pink']);
    expect(state.table.activeColor).toBe('pink');
    expect(state.table.pendingDrawStack).toBe(0);
  });

  it('默认绝不泄露对手手牌详情，开启 revealBackFace 仅下发非激活面且不含卡牌 ID', () => {
    const base = createEngine(FlipMod, 2, { rng: NO_SHUFFLE_RNG });
    const hiddenView = base.engine.getPlayerView(base.ids[0]);
    const hiddenOpponent = hiddenView.players.find((p) => p.id === base.ids[1])!;
    expect(hiddenOpponent.hand).toBeUndefined();
    expect(hiddenOpponent.visibleBackFaces).toBeUndefined();
    expect(hiddenOpponent.revealedOppositeFaces).toBeUndefined();

    const { engine, ids } = createEngine(FlipMod, 2, {
      rng: NO_SHUFFLE_RNG,
      houseRules: { revealBackFace: true },
    });
    const view = engine.getPlayerView(ids[0]);
    const opponentView = view.players.find((p) => p.id === ids[1])!;
    const opponentHand = engine.getAuthoritativeState().players[1]!.hand;

    expect(opponentView.hand).toBeUndefined();
    expect(opponentView.handCount).toBe(opponentHand.length);
    expect(opponentView.visibleBackFaces).toHaveLength(opponentHand.length);
    expect(opponentView.revealedOppositeFaces).toHaveLength(opponentHand.length);

    opponentHand.forEach((card, idx) => {
      const inactiveFace = getOppositeFace(card, 'light')!;
      const backFace = opponentView.visibleBackFaces![idx]!;
      expect(backFace.color).toBe(inactiveFace.color);
      expect(backFace.value).toBe(inactiveFace.value);
      expect(backFace.score).toBe(inactiveFace.score);
      expect((backFace as unknown as Record<string, unknown>).id).toBeUndefined();
    });
  });
});

describe("UNO Show 'Em No Mercy 毫不留情版", () => {
  it('牌库严格为 168 张，模组元数据与叠加校验函数正确', () => {
    const deck = buildNoMercyDeck();
    expect(deck).toHaveLength(168);
    expect(NoMercyMod.modId).toBe('no-mercy');
    expect(NoMercyMod.buildDeck()).toHaveLength(168);

    expect(canStackNoMercyPenalty({ activePenaltyTier: 4, candidateValue: 'draw2' })).toBe(
      false
    );
    expect(
      canStackNoMercyPenalty({ activePenaltyTier: 4, candidateValue: 'wild_draw6' })
    ).toBe(true);
  });

  it('递增叠牌管线：+2 不可叠在 +4 上，+6 可叠在 +4 上累计为 +10', () => {
    const { engine, ids } = createEngine(NoMercyMod, 2, {
      rng: seededRng(11),
    });
    mutateState(engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('red_draw4', 'red', 'draw4'),
        makeCard('keep_red', 'red', '1'),
      ];
      raw.players[1].hand = [
        makeCard('blue_draw2', 'blue', 'draw2'),
        makeCard('wild_draw6_card', 'wild', 'wild_draw6'),
        makeCard('green_9', 'green', '9'),
      ];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'red_draw4',
      }).ok
    ).toBe(true);

    let state = engine.getAuthoritativeState();
    expect(state.table.pendingDrawStack).toBe(4);
    expect(state.table.pendingDrawCount).toBe(4);
    expect(state.table.activePenaltyTier).toBe(4);
    expect(state.table.currentPlayerIndex).toBe(1);

    const p1View = engine.getPlayerView(ids[1]);
    expect(p1View.legalCardIds).toContain('wild_draw6_card');
    expect(p1View.legalCardIds).not.toContain('blue_draw2');

    // +2 无法拦截 +4 罚牌链
    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[1],
        cardId: 'blue_draw2',
      }).ok
    ).toBe(false);

    // +6 成功叠在 +4 上，累计罚牌达到 +10
    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[1],
        cardId: 'wild_draw6_card',
        chosenColor: 'blue',
      }).ok
    ).toBe(true);

    state = engine.getAuthoritativeState();
    expect(state.table.pendingDrawStack).toBe(10);
    expect(state.table.pendingDrawCount).toBe(10);
    expect(state.table.activePenaltyTier).toBe(6);
    expect(state.table.pendingDrawSourceValue).toBe('wild_draw6');
    expect(state.table.activeColor).toBe('blue');
    expect(state.table.currentPlayerIndex).toBe(0);
  });

  it('wild_reverse_draw4 反转方向并将 +4 传给新方向下家', () => {
    const { engine, ids } = createEngine(NoMercyMod, 3, {
      rng: seededRng(26),
    });
    mutateState(engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('wild_reverse_4', 'wild', 'wild_reverse_draw4'),
        makeCard('keep_after_wrd4', 'blue', '1'),
      ];
      raw.players[1].hand = [makeCard('p1_after_wrd4', 'green', '1')];
      raw.players[2].hand = [makeCard('p2_after_wrd4', 'yellow', '1')];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'wild_reverse_4',
        chosenColor: 'green',
      }).ok
    ).toBe(true);

    const state = engine.getAuthoritativeState();
    expect(state.table.direction).toBe(-1);
    expect(state.table.activeColor).toBe('green');
    expect(state.table.pendingDrawStack).toBe(4);
    expect(state.table.activePenaltyTier).toBe(4);
    expect(state.table.currentPlayerIndex).toBe(2);
  });

  it('wild_draw6 未选色时挂起 CHOOSE_COLOR，选色后结算 +6 叠牌', () => {
    const { engine, ids } = createEngine(NoMercyMod, 2, {
      rng: seededRng(27),
    });
    mutateState(engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('wild6_late', 'wild', 'wild_draw6'),
        makeCard('keep_wild6', 'red', '2'),
      ];
      raw.players[1].hand = [makeCard('p1_wild6', 'green', '1')];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'wild6_late',
      }).ok
    ).toBe(true);

    let state = engine.getAuthoritativeState();
    expect(state.phase).toBe('AWAITING_INTERACTION');
    expect(state.table.pendingInteraction?.type).toBe('CHOOSE_COLOR');

    expect(
      engine.dispatch({
        type: 'RESOLVE_INTERACTION',
        actorId: ids[0],
        resolution: { type: 'CHOOSE_COLOR', color: 'orange' as never },
      }).ok
    ).toBe(false);

    expect(
      engine.dispatch({
        type: 'RESOLVE_INTERACTION',
        actorId: ids[0],
        resolution: { type: 'CHOOSE_COLOR', color: 'green' },
      }).ok
    ).toBe(true);

    state = engine.getAuthoritativeState();
    expect(state.table.pendingInteraction).toBeNull();
    expect(state.table.activeColor).toBe('green');
    expect(state.table.pendingDrawStack).toBe(6);
    expect(state.table.activePenaltyTier).toBe(6);
    expect(state.table.currentPlayerIndex).toBe(1);
  });

  it('discard_all 一次性弃掉所有同色牌；若弃空手牌则直接获胜', () => {
    const { engine, ids } = createEngine(NoMercyMod, 2, {
      rng: seededRng(12),
    });
    mutateState(engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('red_discard_all', 'red', 'discard_all'),
        makeCard('red_3', 'red', '3'),
        makeCard('red_7', 'red', '7'),
        makeCard('blue_2', 'blue', '2'),
        makeCard('yellow_1', 'yellow', '1'),
      ];
      raw.players[1].hand = [makeCard('green_4', 'green', '4')];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'red_discard_all',
      }).ok
    ).toBe(true);

    const state = engine.getAuthoritativeState();
    expect(state.players[0]!.hand.map((c) => c.id)).toEqual(['blue_2', 'yellow_1']);
    expect(state.discardPile[state.discardPile.length - 1]!.id).toBe('red_discard_all');
    expect(state.table.currentPlayerIndex).toBe(1);

    // 若同色全弃后手中一张不剩，立即结算胜利
    const winGame = createEngine(NoMercyMod, 2, { rng: seededRng(13) });
    mutateState(winGame.engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('win_discard_all', 'red', 'discard_all'),
        makeCard('win_red_3', 'red', '3'),
        makeCard('win_red_7', 'red', '7'),
      ];
      raw.players[1].hand = [makeCard('win_green_4', 'green', '4')];
    });
    expect(
      winGame.engine.dispatch({
        type: 'PLAY_CARD',
        actorId: winGame.ids[0],
        cardId: 'win_discard_all',
      }).ok
    ).toBe(true);
    const wonState = winGame.engine.getAuthoritativeState();
    expect(wonState.phase).toBe('GAME_OVER');
    expect(wonState.table.gameWinnerId).toBe(winGame.ids[0]);
  });

  it('7 指定换牌：可直接指定目标，也可挂起 CHOOSE_SWAP_TARGET 等待选择', () => {
    const direct = createEngine(NoMercyMod, 3, { rng: seededRng(14) });
    mutateState(direct.engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('red_7', 'red', '7'),
        makeCard('p0_red_1', 'red', '1'),
        makeCard('p0_blue_2', 'blue', '2'),
      ];
      raw.players[1].hand = [makeCard('p1_green_1', 'green', '1')];
      raw.players[2].hand = [
        makeCard('p2_yellow_9', 'yellow', '9'),
        makeCard('p2_yellow_8', 'yellow', '8'),
      ];
    });

    expect(
      direct.engine.dispatch({
        type: 'PLAY_CARD',
        actorId: direct.ids[0],
        cardId: 'red_7',
        targetPlayerId: direct.ids[2],
      }).ok
    ).toBe(true);
    let state = direct.engine.getAuthoritativeState();
    expect(state.players[0]!.hand.map((c) => c.id)).toEqual([
      'p2_yellow_9',
      'p2_yellow_8',
    ]);
    expect(state.players[1]!.hand.map((c) => c.id)).toEqual(['p1_green_1']);
    expect(state.players[2]!.hand.map((c) => c.id)).toEqual([
      'p0_red_1',
      'p0_blue_2',
    ]);
    expect(state.table.currentPlayerIndex).toBe(1);

    // 多人局未指定目标时挂起交互，再由 CHOOSE_SWAP_TARGET 完成
    const pendingGame = createEngine(NoMercyMod, 3, { rng: seededRng(15) });
    mutateState(pendingGame.engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('red_7_pending', 'red', '7'),
        makeCard('p0_keep_1', 'red', '1'),
        makeCard('p0_keep_2', 'blue', '2'),
      ];
      raw.players[1].hand = [makeCard('p1_keep', 'green', '1')];
      raw.players[2].hand = [makeCard('p2_keep', 'yellow', '9')];
    });

    expect(
      pendingGame.engine.dispatch({
        type: 'PLAY_CARD',
        actorId: pendingGame.ids[0],
        cardId: 'red_7_pending',
      }).ok
    ).toBe(true);
    state = pendingGame.engine.getAuthoritativeState();
    expect(state.phase).toBe('AWAITING_INTERACTION');
    expect(state.table.pendingInteraction?.type).toBe('CHOOSE_SWAP_TARGET');

    expect(
      pendingGame.engine.dispatch({
        type: 'CHOOSE_SWAP_TARGET',
        actorId: pendingGame.ids[0],
        targetPlayerId: pendingGame.ids[2],
      }).ok
    ).toBe(true);
    state = pendingGame.engine.getAuthoritativeState();
    expect(state.phase).toBe('PLAYING');
    expect(state.players[0]!.hand.map((c) => c.id)).toEqual(['p2_keep']);
    expect(state.players[2]!.hand.map((c) => c.id)).toEqual([
      'p0_keep_1',
      'p0_keep_2',
    ]);
    expect(state.table.currentPlayerIndex).toBe(1);
  });

  it('0 在所有未淘汰玩家之间按当前方向轮换全部手牌', () => {
    const { engine, ids } = createEngine(NoMercyMod, 3, {
      rng: seededRng(16),
    });
    mutateState(engine, (raw) => {
      resetTableForTest(raw, { direction: 1 });
      raw.players[0].hand = [
        makeCard('red_0', 'red', '0'),
        makeCard('p0_blue_1', 'blue', '1'),
        makeCard('p0_blue_2', 'blue', '2'),
      ];
      raw.players[1].hand = [
        makeCard('p1_green_1', 'green', '1'),
        makeCard('p1_green_2', 'green', '2'),
      ];
      raw.players[2].hand = [
        makeCard('p2_yellow_1', 'yellow', '1'),
        makeCard('p2_yellow_2', 'yellow', '2'),
      ];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'red_0',
      }).ok
    ).toBe(true);

    const state = engine.getAuthoritativeState();
    expect(state.players[0]!.hand.map((c) => c.id)).toEqual([
      'p2_yellow_1',
      'p2_yellow_2',
    ]);
    expect(state.players[1]!.hand.map((c) => c.id)).toEqual([
      'p0_blue_1',
      'p0_blue_2',
    ]);
    expect(state.players[2]!.hand.map((c) => c.id)).toEqual([
      'p1_green_1',
      'p1_green_2',
    ]);
    expect(state.table.currentPlayerIndex).toBe(1);
  });

  it('wild_color_roulette 由受罚下家选色，连续翻牌遇到 Wild 不停直至目标色并跳过其回合', () => {
    const { engine, ids } = createEngine(NoMercyMod, 3, {
      rng: seededRng(17),
    });
    const drawWild = makeCard('pile_wild', 'wild', 'wild_color_roulette');
    const drawRed = makeCard('pile_red', 'red', '4');
    const drawBlue = makeCard('pile_blue', 'blue', '6');

    mutateState(engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('roulette_card', 'wild', 'wild_color_roulette'),
        makeCard('keep_red_card', 'red', '5'),
      ];
      raw.players[1].hand = [];
      raw.players[2].hand = [makeCard('p2_keep_card', 'green', '2')];
      // 实际抽牌顺序：Wild -> Red -> Blue，遇 Blue 才停止
      raw.drawPile = [drawBlue, drawRed, drawWild];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'roulette_card',
      }).ok
    ).toBe(true);

    let state = engine.getAuthoritativeState();
    expect(state.phase).toBe('AWAITING_INTERACTION');
    expect(state.table.pendingInteraction?.type).toBe('CHOOSE_ROULETTE_COLOR');
    expect(state.table.currentPlayerIndex).toBe(1);

    expect(
      engine.dispatch({
        type: 'RESOLVE_COLOR_ROULETTE',
        actorId: ids[1],
        chosenColor: 'blue',
      }).ok
    ).toBe(true);

    state = engine.getAuthoritativeState();
    expect(state.table.pendingInteraction).toBeNull();
    expect(state.table.activeColor).toBe('blue');
    expect(state.phase).toBe('PLAYING');
    expect(state.players[1]!.hand).toHaveLength(3);
    expect(state.players[1]!.hand.map((c) => c.id)).toEqual([
      'pile_wild',
      'pile_red',
      'pile_blue',
    ]);
    // 受罚下家被跳过，轮到索引 2 的玩家
    expect(state.table.currentPlayerIndex).toBe(2);
  });

  it('手牌达到 25 张立即慈悲淘汰；仅剩 1 名幸存者时直接判胜', () => {
    const { engine, ids } = createEngine(NoMercyMod, 2, {
      rng: seededRng(18),
    });
    mutateState(engine, (raw) => {
      resetTableForTest(raw, { currentPlayerIndex: 1 });
      raw.players[0].hand = [makeCard('winner_card', 'red', '1')];
      raw.players[1].hand = Array.from({ length: 24 }, (_, idx) =>
        makeCard(`crowded_${idx}`, 'blue', '3')
      );
    });

    expect(engine.dispatch({ type: 'DRAW_CARD', actorId: ids[1] }).ok).toBe(true);

    const state = engine.getAuthoritativeState();
    expect(state.players[1]!.isEliminated).toBe(true);
    expect(state.players[1]!.eliminated).toBe(true);
    expect(state.players[1]!.hand).toHaveLength(0);
    expect(state.phase).toBe('GAME_OVER');
    expect(state.table.gameWinnerId).toBe(ids[0]);
    expect(state.eventLog.some((ev) => ev.message.includes('慈悲规则爆牌淘汰'))).toBe(
      true
    );
  });

  it('mercyLimit 房规可自定义淘汰上限', () => {
    const { engine, ids } = createEngine(NoMercyMod, 2, {
      rng: seededRng(28),
      houseRules: { mercyLimit: 3 },
    });
    mutateState(engine, (raw) => {
      resetTableForTest(raw, { currentPlayerIndex: 1 });
      raw.players[0].hand = [makeCard('limit_winner', 'red', '1')];
      raw.players[1].hand = [
        makeCard('limit_1', 'blue', '2'),
        makeCard('limit_2', 'blue', '3'),
      ];
    });

    expect(engine.dispatch({ type: 'DRAW_CARD', actorId: ids[1] }).ok).toBe(true);
    const state = engine.getAuthoritativeState();
    expect(state.players[1]!.isEliminated).toBe(true);
    expect(state.phase).toBe('GAME_OVER');
    expect(state.table.gameWinnerId).toBe(ids[0]);
  });

  it('后续回合推进自动跳过已淘汰座位', () => {
    const { engine, ids } = createEngine(NoMercyMod, 3, {
      rng: seededRng(19),
    });
    mutateState(engine, (raw) => {
      resetTableForTest(raw);
      raw.players[1].isEliminated = true;
      raw.players[1].eliminated = true;
      raw.players[1].hand = [];
      raw.players[0].hand = [
        makeCard('red_5_play', 'red', '5'),
        makeCard('keep_after_play', 'blue', '1'),
      ];
      raw.players[2].hand = [makeCard('p2_hand', 'green', '1')];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'red_5_play',
      }).ok
    ).toBe(true);
    expect(engine.getAuthoritativeState().table.currentPlayerIndex).toBe(2);
  });

  it('房主踢人安全清理 No Mercy 挂起的换牌目标交互', () => {
    const { engine, ids } = createEngine(NoMercyMod, 3, {
      rng: seededRng(29),
    });
    mutateState(engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('kick_pending_7', 'red', '7'),
        makeCard('kick_pending_keep', 'blue', '2'),
      ];
      raw.players[1].hand = [makeCard('kick_target_hand', 'green', '1')];
      raw.players[2].hand = [makeCard('kick_survivor_hand', 'yellow', '1')];
    });

    expect(
      engine.dispatch({
        type: 'PLAY_CARD',
        actorId: ids[0],
        cardId: 'kick_pending_7',
      }).ok
    ).toBe(true);
    expect(
      engine.getAuthoritativeState().table.pendingInteraction?.type
    ).toBe('CHOOSE_SWAP_TARGET');

    expect(
      engine.dispatch({
        type: 'HOST_KICK_PLAYER',
        actorId: ids[0],
        targetPlayerId: ids[1],
      }).ok
    ).toBe(true);

    const state = engine.getAuthoritativeState();
    expect(state.players.map((p) => p.id)).toEqual([ids[0], ids[2]]);
    expect(state.phase).toBe('PLAYING');
    expect(state.table.pendingInteraction).toBeNull();
    expect(state.table.currentPlayerIndex).toBe(0);
  });

  it('房主重开/踢人在 No Mercy 挂起交互与多人淘汰场景下保持自洽', () => {
    // 1. 7 等待选目标时，房主退回大厅应完整清理挂起交互
    const pendingSwap = createEngine(NoMercyMod, 3, {
      rng: seededRng(20),
    });
    mutateState(pendingSwap.engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('restart_red_7', 'red', '7'),
        makeCard('restart_keep', 'blue', '2'),
      ];
    });
    expect(
      pendingSwap.engine.dispatch({
        type: 'PLAY_CARD',
        actorId: pendingSwap.ids[0],
        cardId: 'restart_red_7',
      }).ok
    ).toBe(true);
    expect(
      pendingSwap.engine.getAuthoritativeState().table.pendingInteraction?.type
    ).toBe('CHOOSE_SWAP_TARGET');

    expect(
      pendingSwap.engine.dispatch({
        type: 'HOST_RESTART_GAME',
        actorId: pendingSwap.ids[0],
        mode: 'lobby',
      }).ok
    ).toBe(true);
    let state = pendingSwap.engine.getAuthoritativeState();
    expect(state.phase).toBe('LOBBY');
    expect(state.table.pendingInteraction).toBeNull();
    expect(state.players.every((p) => p.hand.length === 0)).toBe(true);

    // 2. 颜色轮盘等待选色时，房主 redeal 应完整清理旧锁并重新发牌
    const pendingRoulette = createEngine(NoMercyMod, 3, {
      rng: seededRng(21),
    });
    mutateState(pendingRoulette.engine, (raw) => {
      resetTableForTest(raw);
      raw.players[0].hand = [
        makeCard('redeal_roulette', 'wild', 'wild_color_roulette'),
        makeCard('redeal_keep', 'red', '1'),
      ];
    });
    expect(
      pendingRoulette.engine.dispatch({
        type: 'PLAY_CARD',
        actorId: pendingRoulette.ids[0],
        cardId: 'redeal_roulette',
      }).ok
    ).toBe(true);
    expect(
      pendingRoulette.engine.getAuthoritativeState().table.pendingInteraction?.type
    ).toBe('CHOOSE_ROULETTE_COLOR');

    expect(
      pendingRoulette.engine.dispatch({
        type: 'HOST_RESTART_GAME',
        actorId: pendingRoulette.ids[0],
        mode: 'redeal',
      }).ok
    ).toBe(true);
    state = pendingRoulette.engine.getAuthoritativeState();
    expect(state.phase).toBe('PLAYING');
    expect(state.table.pendingInteraction).toBeNull();
    expect(state.table.pendingDrawCount).toBe(0);
    expect(state.table.activePenaltyTier).toBe(0);

    // 3. 踢出唯一仍在场的未淘汰玩家后，剩余未淘汰幸存者直接判胜
    const survivorGame = createEngine(NoMercyMod, 3, {
      rng: seededRng(22),
    });
    mutateState(survivorGame.engine, (raw) => {
      resetTableForTest(raw);
      raw.players[2].isEliminated = true;
      raw.players[2].eliminated = true;
      raw.players[2].hand = [];
      raw.players[1].hand = [makeCard('kickable_hand', 'green', '4')];
      raw.players[0].hand = [makeCard('host_survivor', 'red', '1')];
    });

    expect(
      survivorGame.engine.dispatch({
        type: 'HOST_KICK_PLAYER',
        actorId: survivorGame.ids[0],
        targetPlayerId: survivorGame.ids[1],
      }).ok
    ).toBe(true);
    state = survivorGame.engine.getAuthoritativeState();
    expect(state.players.map((p) => p.id)).toEqual([
      survivorGame.ids[0],
      survivorGame.ids[2],
    ]);
    expect(state.phase).toBe('GAME_OVER');
    expect(state.table.gameWinnerId).toBe(survivorGame.ids[0]);
  });
});

describe('大厅官方模式切换与专属房规', () => {
  it('房主可在三种官方模式间切换并配置 revealBackFace / mercyLimit', () => {
    const engine = new UnoEngine(ClassicMod, { rng: seededRng(23) });
    const [hostId, guestId] = joinPlayers(engine, 2);

    expect(
      engine.dispatch({
        type: 'SELECT_MOD',
        actorId: guestId,
        modId: 'flip',
      }).ok
    ).toBe(false);

    expect(
      engine.dispatch({
        type: 'SELECT_MOD',
        actorId: hostId,
        modId: 'flip',
        rules: { revealBackFace: true },
      }).ok
    ).toBe(true);
    let state = engine.getAuthoritativeState();
    expect(state.modId).toBe('flip');
    expect(state.modName).toContain('Flip');
    expect(state.houseRules.revealBackFace).toBe(true);

    expect(
      engine.dispatch({
        type: 'UPDATE_ROOM_RULES',
        actorId: hostId,
        modId: 'no-mercy',
        rules: { mercyLimit: 30, allowStacking: true },
      }).ok
    ).toBe(true);
    state = engine.getAuthoritativeState();
    expect(state.modId).toBe('no-mercy');
    expect(state.houseRules.mercyLimit).toBe(30);
    expect(state.houseRules.allowStacking).toBe(true);

    expect(
      engine.dispatch({
        type: 'SELECT_MOD',
        actorId: hostId,
        modId: 'classic',
      }).ok
    ).toBe(true);
    state = engine.getAuthoritativeState();
    expect(state.modId).toBe('classic');

    // 兼容旧别名
    expect(
      engine.dispatch({
        type: 'SELECT_MOD',
        actorId: hostId,
        modId: 'uno-no-mercy',
      }).ok
    ).toBe(true);
    expect(engine.getAuthoritativeState().modId).toBe('no-mercy');
  });
});
