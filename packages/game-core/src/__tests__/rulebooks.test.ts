// packages/game-core/src/__tests__/rulebooks.test.ts

import { describe, expect, it } from 'vitest';
import {
  ACTIVE_MODS,
  buildCollabDeck,
  buildRulebookFromCollabSpec,
  defineCollabMod,
  getActiveFace,
  getRulebookByModId,
  listAllRulebooks,
} from '../index';
import { UnoHostBridge } from '../quickjs-entry';

describe('全模式规则说明书 (ModRulebook)', () => {
  it('ACTIVE_MODS 中所有已注册规则包均返回非空且字段完整的 ModRulebook', () => {
    expect(ACTIVE_MODS.length).toBeGreaterThanOrEqual(5);

    const allBooks = listAllRulebooks();
    expect(allBooks.length).toBe(ACTIVE_MODS.length);

    for (const mod of ACTIVE_MODS) {
      const book = getRulebookByModId(mod.modId);
      expect(book, `缺失 ${mod.modId} 的规则说明书`).toBeDefined();
      const rb = book!;

      expect(rb.modId).toBe(mod.modId);
      expect(rb.modName.trim().length).toBeGreaterThan(0);
      expect(rb.deckCount).toBeGreaterThanOrEqual(108);
      expect(rb.deckTag).toContain(String(rb.deckCount));
      expect(rb.summary.trim().length).toBeGreaterThan(0);
      expect(rb.deckComposition.trim().length).toBeGreaterThan(0);
      expect(rb.winCondition.trim().length).toBeGreaterThan(0);
      expect(rb.coreMechanics.length).toBeGreaterThanOrEqual(3);
      expect(rb.specialCards.length).toBeGreaterThanOrEqual(5);
      expect(rb.houseRules.length).toBeGreaterThanOrEqual(5);

      // 校验说明书声明牌数与权威引擎实际 buildDeck() 构建张数严格一致
      const actualDeck = mod.buildDeck(() => 0.5);
      expect(rb.deckCount).toBe(actualDeck.length);

      // 校验每张图鉴预览卡均可安全通过 getActiveFace 读取面属性
      for (const cardEntry of rb.specialCards) {
        expect(cardEntry.title.trim().length).toBeGreaterThan(0);
        expect(cardEntry.description.trim().length).toBeGreaterThan(0);
        expect(cardEntry.totalCount).toBeGreaterThan(0);
        const face = getActiveFace(cardEntry.previewCard, cardEntry.side);
        expect(face.value).toBeTruthy();
        expect(face.color).toBeTruthy();
      }
    }
  });

  it('核对现有 5 套内置玩法的关键规则要素与别名兼容', () => {
    const classic = getRulebookByModId('classic')!;
    expect(classic.deckCount).toBe(108);
    expect(getRulebookByModId('uno-classic')?.modId).toBe('classic');
    expect(
      classic.coreMechanics.some(
        (m) => m.detail.includes('4 张') && m.detail.includes('6 张')
      )
    ).toBe(true);

    const flip = getRulebookByModId('flip')!;
    expect(flip.deckCount).toBe(112);
    expect(getRulebookByModId('uno-flip')?.modId).toBe('flip');
    expect(flip.specialCards.some((c) => c.side === 'light')).toBe(true);
    expect(flip.specialCards.some((c) => c.side === 'dark')).toBe(true);
    expect(flip.houseRules.some((r) => r.key === 'revealBackFace')).toBe(true);

    const noMercy = getRulebookByModId('no-mercy')!;
    expect(noMercy.deckCount).toBe(168);
    expect(getRulebookByModId('uno-no-mercy')?.modId).toBe('no-mercy');
    expect(
      noMercy.coreMechanics.some((m) => m.detail.includes('25 张'))
    ).toBe(true);
    expect(
      noMercy.specialCards.some((c) => c.previewCard.lightFace.value === 'wild_color_roulette')
    ).toBe(true);

    const superStar = getRulebookByModId('uno-collab-superstar')!;
    expect(superStar.deckCount).toBe(112);
    expect(
      superStar.specialCards.some((c) => c.previewCard.lightFace.value === 'collab_super_star')
    ).toBe(true);

    const starlight = getRulebookByModId('collab-starlight')!;
    expect(starlight.deckCount).toBe(116);
    expect(
      starlight.specialCards.some((c) => c.previewCard.lightFace.value === 'wild_collab_shield')
    ).toBe(true);
    expect(
      starlight.specialCards.some((c) => c.previewCard.lightFace.value === 'wild_collab_duel')
    ).toBe(true);
  });

  it('通过 defineCollabMod() 动态定义的新联名规则包可自动计算总牌数并生成特殊牌图鉴', () => {
    const customSpec = defineCollabMod({
      id: 'collab-cyber-meteor',
      name: '赛博流星联名版',
      description: '测试动态联名包：4 张万能流星冲刺 + 四色各 2 张脉冲干扰',
      baseDeck: 'classic',
      theme: {
        primaryHex: '#14b8a6',
        accentHex: '#2dd4bf',
        tableGradient: 'radial-gradient(circle, #134e4a, #042f2e)',
        badgeLabel: 'CYBER METEOR',
      },
      specialCards: [
        {
          value: 'wild_collab_meteor',
          color: 'wild',
          count: 4,
          score: 50,
          title: '流星冲刺',
          badgeIcon: '☄️',
          skillDescription: '选定新颜色并额外获得一次出牌机会',
          needsColorChoice: true,
        },
        {
          value: 'collab_pulse_jam',
          color: 'each_color',
          count: 2,
          score: 35,
          title: '脉冲干扰',
          badgeIcon: '⚡',
          skillDescription: '令目标对手随机摸 2 张牌',
          needsTargetOpponent: true,
        },
      ],
      effects: {
        wild_collab_meteor: () => ({ extraTurnForActor: true }),
        collab_pulse_jam: (ctx) => {
          if (ctx.targetPlayerId) {
            ctx.drawCardsForPlayer(ctx.targetPlayerId, 2);
          }
        },
      },
      onBeforePenaltyDraw: ({ incomingDrawCount }) => incomingDrawCount,
    });

    const builtDeck = buildCollabDeck(customSpec);
    // 108 基础牌 + 4 张 wild + (2 * 4 色 = 8 张) = 120 张
    expect(builtDeck).toHaveLength(120);

    const autoBook = buildRulebookFromCollabSpec(customSpec);
    expect(autoBook.modId).toBe('collab-cyber-meteor');
    expect(autoBook.modName).toBe('赛博流星联名版');
    expect(autoBook.deckCount).toBe(120);
    expect(autoBook.deckTag).toContain('120');
    expect(autoBook.deckTag).toContain('12');

    const meteorEntry = autoBook.specialCards.find((c) =>
      c.title.includes('流星冲刺')
    );
    const pulseEntry = autoBook.specialCards.find((c) =>
      c.title.includes('脉冲干扰')
    );

    expect(meteorEntry).toBeDefined();
    expect(meteorEntry?.totalCount).toBe(4);
    expect(meteorEntry?.score).toBe(50);
    expect(meteorEntry?.description).toContain('额外获得一次出牌机会');

    expect(pulseEntry).toBeDefined();
    expect(pulseEntry?.totalCount).toBe(8);
    expect(pulseEntry?.score).toBe(35);
    expect(pulseEntry?.countLabel).toContain('四色各 2 张');
  });

  it('QuickJS UnoHostBridge 同步导出规则说明书 JSON 接口', () => {
    const flipJson = UnoHostBridge.getRulebookJson('flip');
    const parsedFlip = JSON.parse(flipJson) as { modId: string; deckCount: number };
    expect(parsedFlip.modId).toBe('flip');
    expect(parsedFlip.deckCount).toBe(112);

    const allJson = UnoHostBridge.listRulebooksJson();
    const parsedAll = JSON.parse(allJson) as Array<{ modId: string }>;
    expect(parsedAll.length).toBe(ACTIVE_MODS.length);
  });
});
