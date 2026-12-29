// packages/web-client/src/components/InteractionModal.tsx
// 手机竖屏表现为底部抽屉 (Bottom Sheet)，手机横屏表现为右侧宽幅紧凑抽屉，PC 端表现为中央浮层

import React from 'react';
import {
  ClientGameView,
  GameAction,
  HostControlCommand,
  HostNetworkInfo,
  SelectableColor,
} from '@uno-party/game-core';
import { UiStyleMode } from '../utils/appearanceTheme';
import { getColorMeta } from '../utils/cardHelpers';
import { FlatHomeIcon, FlatRestartIcon } from './FlatIcons';
import { InvitePanel } from './InvitePanel';
import {
  SideAwareColorPicker,
  TargetPlayerPickerModal,
} from './VariantOverlays';

interface InteractionModalProps {
  view: ClientGameView;
  hostInfo: HostNetworkInfo | null;
  uiStyle?: UiStyleMode;
  showInviteDrawer: boolean;
  onCloseInviteDrawer: () => void;
  onAction: (action: GameAction) => void;
  onHostControl: (cmd: HostControlCommand) => void;
  onToast: (msg: string) => void;
}

export const InteractionModal: React.FC<InteractionModalProps> = ({
  view,
  hostInfo,
  uiStyle = 'original',
  showInviteDrawer,
  onCloseInviteDrawer,
  onAction,
  onHostControl,
  onToast,
}) => {
  const viewer = view.players.find((p) => p.id === view.viewerId);
  const isHost = Boolean(viewer?.isHost);
  const isFlat = uiStyle === 'flat';
  const pending = view.table.pendingInteraction;

  // 1. 牌局内随时呼出的扫码/远程链接抽屉
  if (showInviteDrawer) {
    return (
      <div className="modal-backdrop" onClick={onCloseInviteDrawer}>
        <div
          className="modal-sheet modal-sheet--wide"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sheet-handle" />
          <InvitePanel
            hostInfo={hostInfo}
            isHost={isHost}
            uiStyle={uiStyle}
            onHostControl={onHostControl}
            onToast={onToast}
          />
          <button
            type="button"
            className="secondary-btn full-width-btn"
            onClick={onCloseInviteDrawer}
          >
            返回牌桌
          </button>
        </div>
      </div>
    );
  }

  // 2. 局末计分板 / 最终胜利结算抽屉
  if (view.phase === 'ROUND_END' || view.phase === 'GAME_OVER') {
    const winner = view.players.find((p) => p.id === view.table.roundWinnerId);
    const ranked = [...view.players].sort((a, b) => b.score - a.score);

    return (
      <div className="modal-backdrop">
        <div className="modal-sheet">
          <div className="sheet-handle" />
          <div className="victory-header">
            <span className="victory-trophy">🏆</span>
            <h3>
              {view.phase === 'GAME_OVER'
                ? `${winner?.nickname ?? '赢家'} 夺得本场总冠军！`
                : `${winner?.nickname ?? '赢家'} 赢得第 ${view.roundNumber} 局！`}
            </h3>
            <p className="subtle-meta">
              {view.houseRules.targetScore > 0
                ? `积分赛制：率先达到 ${view.houseRules.targetScore} 分获胜`
                : '单局决胜赛制'}
            </p>
          </div>

          <div className="scoreboard-list">
            {ranked.map((p, idx) => (
              <div
                key={p.id}
                className={`scoreboard-row ${p.id === winner?.id ? 'is-winner' : ''}`}
              >
                <span className="rank-num">#{idx + 1}</span>
                <span className="rank-avatar">{p.avatar}</span>
                <span className="rank-name">
                  {p.nickname}
                  {p.id === winner?.id ? ' 🎉' : `（余 ${p.handCount} 张）`}
                </span>
                <strong className="rank-score">{p.score} 分</strong>
              </div>
            ))}
          </div>

          {isHost ? (
            <div className="sheet-btn-group">
              {view.phase === 'ROUND_END' ? (
                <button
                  type="button"
                  className="primary-btn primary-btn--large"
                  onClick={() =>
                    onAction({ type: 'START_NEXT_ROUND', actorId: view.viewerId })
                  }
                >
                  {isFlat
                    ? `开始第 ${view.roundNumber + 1} 局`
                    : `▶️ 开始第 ${view.roundNumber + 1} 局`}
                </button>
              ) : (
                <button
                  type="button"
                  className="primary-btn primary-btn--large inline-icon-btn"
                  onClick={() =>
                    onAction({ type: 'START_GAME', actorId: view.viewerId })
                  }
                >
                  {isFlat ? <FlatRestartIcon size={15} /> : null}
                  <span>{isFlat ? '原班人马再来一局' : '🔄 原班人马再来一局'}</span>
                </button>
              )}
              <button
                type="button"
                className="secondary-btn inline-icon-btn"
                onClick={() =>
                  onAction({ type: 'RETURN_TO_LOBBY', actorId: view.viewerId })
                }
              >
                {isFlat ? <FlatHomeIcon size={15} /> : null}
                <span>
                  {isFlat ? '返回大厅调整房规 / 加人' : '🏠 返回大厅调整房规 / 加人'}
                </span>
              </button>
            </div>
          ) : (
            <p className="waiting-host-tip">
              {isFlat
                ? '等待房主开启下一局或返回大厅...'
                : '⏳ 等待房主开启下一局或返回大厅...'}
            </p>
          )}
        </div>
      </div>
    );
  }

  // 3. 万能牌选色 / +4 质疑 / 指定目标交互抽屉（仅在轮到本人响应时弹出遮罩）
  if (view.phase !== 'AWAITING_INTERACTION' || !pending) {
    return null;
  }

  if (pending.actorPlayerId !== view.viewerId) {
    return null;
  }

  if (pending.type === 'CHOOSE_COLOR') {
    const title =
      pending.reason === 'OPENING_WILD'
        ? isFlat
          ? '开局万能牌：请指定起始颜色'
          : '🎨 开局万能牌：请指定起始颜色'
        : pending.reason === 'WILD_DRAW4'
          ? isFlat
            ? '王牌 +4：请指定接下来的激活颜色'
            : '🎨 王牌 +4：请指定接下来的激活颜色'
          : isFlat
            ? '请指定接下来的激活颜色'
            : '🎨 请指定接下来的激活颜色';
    const subtitle =
      pending.reason === 'OPENING_WILD'
        ? '开局首张底牌为万能牌，由你指定起始颜色并开始出牌'
        : view.table.activeSide === 'dark'
          ? '黑暗面：粉 / 青 / 橙 / 紫 四色，PC 端可按 1~4 秒选'
          : '光明面：红 / 黄 / 绿 / 蓝 四色，PC 端可按 1~4 秒选';

    return (
      <SideAwareColorPicker
        open
        side={view.table.activeSide}
        title={title}
        subtitle={subtitle}
        onSelectColor={(color) =>
          onAction({
            type: 'RESOLVE_INTERACTION',
            actorId: view.viewerId,
            resolution: {
              type: 'CHOOSE_COLOR',
              color: color as SelectableColor,
            },
          })
        }
      />
    );
  }

  if (pending.type === 'CHOOSE_ROULETTE_COLOR') {
    return (
      <SideAwareColorPicker
        open
        side="light"
        title={isFlat ? '颜色轮盘：请盲选一种颜色' : '🎯 颜色轮盘：请盲选一种颜色'}
        subtitle="从摸牌堆连续翻牌直到出现该颜色的有色牌（万能牌不停），随后跳过你的出牌回合。PC 端可按 1~4 秒选。"
        onSelectColor={(color) =>
          onAction({
            type: 'RESOLVE_COLOR_ROULETTE',
            actorId: view.viewerId,
            chosenColor: color as 'red' | 'yellow' | 'green' | 'blue',
          })
        }
      />
    );
  }

  if (pending.type === 'CHOOSE_SWAP_TARGET') {
    const candidates = view.players
      .filter((p) => pending.candidatePlayerIds.includes(p.id))
      .map((p) => ({
        id: p.id,
        nickname: p.nickname,
        cardCount: p.handCount,
        eliminated: p.eliminated ?? p.isEliminated,
      }));
    return (
      <TargetPlayerPickerModal
        open
        candidates={candidates}
        title="7 换牌：选择一名玩家交换全部手牌"
        onSelectTarget={(targetPlayerId) =>
          onAction({
            type: 'CHOOSE_SWAP_TARGET',
            actorId: view.viewerId,
            targetPlayerId,
          })
        }
      />
    );
  }

  if (pending.type === 'CHALLENGE_WILD_DRAW4') {
    const offender = view.players.find((p) => p.id === pending.offenderPlayerId);
    const priorMeta = getColorMeta(pending.priorColor);
    const declaredMeta = getColorMeta(pending.declaredColor);
    const canStackPlus4 = view.legalCardIds.length > 0;

    return (
      <div className="modal-backdrop">
        <div className="modal-sheet">
          <div className="sheet-handle" />
          <h3>
            {isFlat
              ? `是否质疑【${offender?.nickname ?? '上家'}】的王牌 +4？`
              : `⚖️ 是否质疑【${offender?.nickname ?? '上家'}】的王牌 +4？`}
          </h3>
          <p className="challenge-desc">
            上家在桌面为{' '}
            <strong style={{ color: priorMeta.bg }}>【{priorMeta.label}】</strong>{' '}
            时打出了 <strong>王牌 +4</strong>，并将颜色改为了{' '}
            <strong style={{ color: declaredMeta.bg }}>【{declaredMeta.label}】</strong>。
          </p>
          <ul className="challenge-rules-list">
            <li>
              <strong>质疑成功</strong>（他手里其实藏有{priorMeta.label}牌）：他替你罚摸{' '}
              <strong>4 张</strong>，且本回合归你出牌！
            </li>
            <li>
              <strong>质疑失败</strong>（他确实没有{priorMeta.label}牌）：你被加重罚摸{' '}
              <strong>6 张</strong>并跳过回合。
            </li>
          </ul>

          <div className="sheet-btn-group">
            <button
              type="button"
              className="danger-btn"
              onClick={() =>
                onAction({
                  type: 'RESOLVE_INTERACTION',
                  actorId: view.viewerId,
                  resolution: { type: 'CHALLENGE_WILD_DRAW4', decision: 'CHALLENGE' },
                })
              }
            >
              {isFlat ? '质疑他违规出 +4！' : '🔍 质疑他违规出 +4！'}
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() =>
                onAction({
                  type: 'RESOLVE_INTERACTION',
                  actorId: view.viewerId,
                  resolution: { type: 'CHALLENGE_WILD_DRAW4', decision: 'ACCEPT' },
                })
              }
            >
              {isFlat ? '稳妥接受 +4 罚牌' : '😮‍💨 稳妥接受 +4 罚牌'}
            </button>
          </div>

          {canStackPlus4 ? (
            <div className="stack-override-box">
              <span>
                {isFlat
                  ? '你手牌中也有可叠加的王牌，可直接叠牌转嫁给下家：'
                  : '💡 你手牌中也有可叠加的王牌，可直接叠牌转嫁给下家：'}
              </span>
              <div className="stack-quick-cards">
                {(viewer?.hand ?? [])
                  .filter((c) => view.legalCardIds.includes(c.id))
                  .map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="primary-btn"
                      onClick={() =>
                        onAction({
                          type: 'PLAY_CARD',
                          actorId: view.viewerId,
                          cardId: c.id,
                          sayUno: (viewer?.hand?.length ?? 0) === 2,
                        })
                      }
                    >
                      {isFlat
                        ? `直接叠出我的 +4（累计 +${view.table.pendingDrawStack + 4}）`
                        : `⚡ 直接叠出我的 +4（累计 +${view.table.pendingDrawStack + 4}）`}
                    </button>
                  ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (pending.type === 'CHOOSE_TARGET_PLAYER') {
    const candidates = view.players.filter((p) =>
      pending.candidatePlayerIds.includes(p.id)
    );
    return (
      <div className="modal-backdrop">
        <div className="modal-sheet">
          <div className="sheet-handle" />
          <h3>{isFlat ? '请选择一名目标玩家' : '🎯 请选择一名目标玩家'}</h3>
          <div className="target-player-grid">
            {candidates.map((p) => (
              <button
                key={p.id}
                type="button"
                className="target-player-btn"
                onClick={() =>
                  onAction({
                    type: 'RESOLVE_INTERACTION',
                    actorId: view.viewerId,
                    resolution: { type: 'CHOOSE_TARGET_PLAYER', targetPlayerId: p.id },
                  })
                }
              >
                <span className="seat-avatar">{p.avatar}</span>
                <strong>{p.nickname}</strong>
                <span>剩余 {p.handCount} 张牌</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return null;
};
