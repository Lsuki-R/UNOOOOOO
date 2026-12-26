// packages/game-core/src/mods/collab-superstar.ts
// 联名版扩展示范包：演示如何通过 composeMod 用几十行代码新增官方联名专属牌与技能

import { composeMod } from '../hooks';
import { Card } from '../types';
import { ClassicMod } from './classic';

export const SuperStarCollabMod = composeMod(ClassicMod, {
  modId: 'uno-collab-superstar',
  modName: 'UNO 联名示范 · 无敌星版',
  version: '1.0.0',
  description: '经典 108 张底牌 + 4 张【无敌星万能牌】：可无视并调转反弹任意 +2/+4 累计罚牌池！',
  extraCards: (): Card[] =>
    [1, 2, 3, 4].map((n) => ({
      id: `collab_superstar_${n}`,
      lightFace: {
        color: 'wild',
        value: 'collab_super_star',
        score: 50,
        actionTags: ['wild', 'choose_color', 'stackable', 'tag_reflect'],
        description: '无敌星：指定新颜色，若桌面有累计罚牌则直接反转方向反弹给上家！',
      },
    })),
  hooks: {
    onOpeningCard(ctx) {
      if (ctx.face.value === 'collab_super_star') {
        return { action: 'REDRAW' };
      }
      return ClassicMod.hooks.onOpeningCard!(ctx);
    },
    onValidatePlay({ face, isCurrentTurn }) {
      // 允许在被 +2 / +4 锁定罚牌池时打出无敌星进行反弹
      if (isCurrentTurn && face.value === 'collab_super_star') {
        return { decision: 'ALLOW' };
      }
      return { decision: 'PASS' };
    },
    onCardEffect({ state, actor, card, face, chosenColor, mutator }) {
      if (face.value !== 'collab_super_star') {
        return { handled: false };
      }

      const selectableColors = ClassicMod.getSelectableColors(state.table.activeSide);
      const hadPenalty = state.table.pendingDrawStack > 0;

      if (hadPenalty) {
        state.table.direction = (state.table.direction * -1) as 1 | -1;
        mutator.emitEvent(
          'MOD_EFFECT',
          `⭐ ${actor.nickname} 发动【无敌星】将 +${state.table.pendingDrawStack} 罚牌反向弹回！`,
          { actorId: actor.id, meta: { reflectedStack: state.table.pendingDrawStack } }
        );
      } else {
        mutator.emitEvent('MOD_EFFECT', `⭐ ${actor.nickname} 打出了【无敌星】万能牌！`, {
          actorId: actor.id,
        });
      }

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
    },
  },
});
