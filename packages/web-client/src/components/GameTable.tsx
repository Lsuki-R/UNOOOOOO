// packages/web-client/src/components/GameTable.tsx
// 核心牌桌视图：同时深度适配手机竖屏单手触屏、手机短高度横屏双拇指操作、以及 PC 宽屏环绕牌桌

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Card,
  ClientGameView,
  COLLAB_MOD_REGISTRY,
  GameAction,
  getActiveFace,
  HostControlCommand,
  HostNetworkInfo,
  PublicPlayerView,
} from '@uno-party/game-core';
import { AppearanceSettings } from '../utils/appearanceTheme';
import {
  getCardDisplayName,
  getColorMeta,
  HandSortMode,
  sortHandCards,
} from '../utils/cardHelpers';
import { ConfirmMode } from '../utils/storage';
import { triggerHaptic } from '../utils/nativeBridge';
import { unoSfx } from '../utils/soundEffects';
import { BotAndAudioControls } from './BotAndAudioControls';
import {
  FlatBookIcon,
  FlatBotIcon,
  FlatHomeIcon,
  FlatInviteIcon,
  FlatLogIcon,
  FlatPaletteIcon,
  FlatSettingsIcon,
  FlatSortCardsIcon,
  FlatTouchIcon,
  FlatVolumeOffIcon,
  FlatVolumeOnIcon,
} from './FlatIcons';
import { HostControlPanel } from './HostControlPanel';
import { InteractionModal } from './InteractionModal';
import { UnoCard, UnoCardBack } from './UnoCard';
import { VariantStatusBanner } from './VariantOverlays';

interface GameTableProps {
  view: ClientGameView;
  hostInfo: HostNetworkInfo | null;
  soundMuted: boolean;
  confirmMode: ConfirmMode;
  sortMode: HandSortMode;
  playerToken: string;
  appearance: AppearanceSettings;
  onOpenRulebook: () => void;
  onOpenAppearance: () => void;
  onShutdownSuccess: () => void;
  onToggleSound: () => void;
  onCycleConfirmMode: () => void;
  onChangeSortMode: (mode: HandSortMode) => void;
  onAction: (action: GameAction) => void;
  onHostControl: (cmd: HostControlCommand) => void;
  onToast: (msg: string) => void;
}

interface TouchGestureRef {
  cardId: string;
  startX: number;
  startY: number;
  swipedUp: boolean;
  movedHorizontally: boolean;
}

/** 将其他玩家按相对于本家的顺时针真实座位顺序旋转排列 */
function getRotatedOpponents(
  players: PublicPlayerView[],
  viewerId: string
): PublicPlayerView[] {
  const selfIdx = players.findIndex((p) => p.id === viewerId);
  if (selfIdx === -1) return players;
  const ordered: PublicPlayerView[] = [];
  for (let offset = 1; offset < players.length; offset++) {
    ordered.push(players[(selfIdx + offset) % players.length]);
  }
  return ordered;
}

/** PC 宽屏环形牌桌：将对手分配到左弧、顶弧、右弧三个方位 */
function splitOpponentsForRing(opponents: PublicPlayerView[]): {
  left: PublicPlayerView[];
  top: PublicPlayerView[];
  right: PublicPlayerView[];
} {
  const n = opponents.length;
  if (n === 0) return { left: [], top: [], right: [] };
  if (n === 1) return { left: [], top: [opponents[0]], right: [] };
  if (n === 2) return { left: [opponents[0]], top: [], right: [opponents[1]] };
  if (n === 3) return { left: [opponents[0]], top: [opponents[1]], right: [opponents[2]] };

  const leftCount = Math.ceil((n - 2) / 2);
  const rightCount = Math.floor((n - 2) / 2);
  const topCount = n - leftCount - rightCount;

  const left = opponents.slice(0, leftCount);
  const top = opponents.slice(leftCount, leftCount + topCount);
  const right = opponents.slice(leftCount + topCount);
  return { left, top, right };
}

export const GameTable: React.FC<GameTableProps> = ({
  view,
  hostInfo,
  soundMuted,
  confirmMode,
  sortMode,
  playerToken,
  appearance,
  onOpenRulebook,
  onOpenAppearance,
  onShutdownSuccess,
  onToggleSound,
  onCycleConfirmMode,
  onChangeSortMode,
  onAction,
  onHostControl,
  onToast,
}) => {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [preSayUno, setPreSayUno] = useState<boolean>(false);
  const [twoRowHand, setTwoRowHand] = useState<boolean>(false);
  const [showLogSidebar, setShowLogSidebar] = useState<boolean>(true);
  const [showInviteDrawer, setShowInviteDrawer] = useState<boolean>(false);
  const [showHostDrawer, setShowHostDrawer] = useState<boolean>(false);
  const [showControlsDrawer, setShowControlsDrawer] = useState<boolean>(false);
  const [isCoarsePointer, setIsCoarsePointer] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(pointer: coarse)').matches
      : false
  );

  const touchRef = useRef<TouchGestureRef | null>(null);
  const uiStyle = appearance.uiStyle;
  const isFlat = uiStyle === 'flat';

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    const handler = (e: MediaQueryListEvent) => setIsCoarsePointer(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const requireTwoStep =
    confirmMode === 'two-step' || (confirmMode === 'auto' && isCoarsePointer);

  const viewer = view.players.find((p) => p.id === view.viewerId);
  const isHost = Boolean(viewer?.isHost);
  const hostPanelPhase =
    view.phase === 'LOBBY'
      ? 'lobby'
      : view.phase === 'PLAYING' || view.phase === 'AWAITING_INTERACTION'
        ? 'playing'
        : 'finished';
  const currentTurnPlayerId = view.players[view.table.currentPlayerIndex]?.id;
  const hostPanelPlayers = view.players.map((p) => ({
    id: p.id,
    nickname: p.nickname,
    cardCount: p.handCount,
    connected: p.connected ?? p.isConnected,
    lastActiveAt: p.lastActiveAt,
  }));

  const renderHostControlPanel = () => (
    <HostControlPanel
      isHost={isHost}
      selfId={view.viewerId}
      playerToken={playerToken}
      phase={hostPanelPhase}
      uiStyle={uiStyle}
      currentTurnPlayerId={currentTurnPlayerId}
      players={hostPanelPlayers}
      onDispatchAction={(action) =>
        onAction({
          ...action,
          actorId: view.viewerId,
        } as unknown as GameAction)
      }
      onShutdownSuccess={onShutdownSuccess}
    />
  );

  const renderBotAudioControls = () => (
    <BotAndAudioControls
      isHost={isHost}
      phase={hostPanelPhase}
      uiStyle={uiStyle}
      soundMuted={soundMuted}
      onToggleSound={onToggleSound}
      selfIsHosted={Boolean(viewer?.isHosted)}
      autoHostAfkEnabled={view.houseRules.autoHostAfk !== false}
      players={view.players.map((p) => ({
        id: p.id,
        nickname: p.nickname,
        isBot: p.isBot,
        isHosted: p.isHosted,
      }))}
      maxPlayers={10}
      onAddBot={(difficulty) =>
        onAction({ type: 'ADD_BOT', actorId: view.viewerId, difficulty })
      }
      onRemoveBot={(botPlayerId) =>
        onAction({ type: 'REMOVE_BOT', actorId: view.viewerId, botPlayerId })
      }
      onToggleSelfHosting={(hosted) =>
        onAction({
          type: 'TOGGLE_PLAYER_HOSTING',
          actorId: view.viewerId,
          hosted,
        })
      }
      onToggleAutoHostAfk={(enabled) =>
        onAction({
          type: 'UPDATE_HOUSE_RULES',
          actorId: view.viewerId,
          rules: { autoHostAfk: enabled },
        })
      }
    />
  );

  const rawHand = viewer?.hand ?? [];
  const sortedHand = useMemo(
    () => sortHandCards(rawHand, view.table.activeSide, sortMode),
    [rawHand, view.table.activeSide, sortMode]
  );

  // 当手牌达到 12 张以上（No Mercy 高压场景）且在触屏竖屏上，自动开启双排紧凑视图
  useEffect(() => {
    if (isCoarsePointer && rawHand.length >= 12) {
      setTwoRowHand(true);
    } else if (rawHand.length <= 8) {
      setTwoRowHand(false);
    }
  }, [rawHand.length, isCoarsePointer]);

  useEffect(() => {
    if (selectedCardId && !rawHand.some((c) => c.id === selectedCardId)) {
      setSelectedCardId(null);
    }
    if (rawHand.length !== 2) {
      setPreSayUno(false);
    }
  }, [rawHand, selectedCardId]);

  const legalSet = useMemo(() => new Set(view.legalCardIds), [view.legalCardIds]);
  const currentPlayer = view.players[view.table.currentPlayerIndex];
  const isMyTurn = currentPlayer?.id === view.viewerId && view.phase === 'PLAYING';
  const activeColorMeta = getColorMeta(view.table.activeColor);
  const collabSpec = COLLAB_MOD_REGISTRY.find((spec) => spec.id === view.modId);

  const opponents = useMemo(
    () => getRotatedOpponents(view.players, view.viewerId),
    [view.players, view.viewerId]
  );
  const ringSlots = useMemo(() => splitOpponentsForRing(opponents), [opponents]);

  const previewCardId = selectedCardId ?? hoveredCardId;
  const previewCard = rawHand.find((c) => c.id === previewCardId) ?? null;
  const previewFace = previewCard
    ? getActiveFace(previewCard, view.table.activeSide)
    : null;

  const executePlayCard = (card: Card) => {
    if (!legalSet.has(card.id)) {
      triggerHaptic('tap');
      onToast('这张牌与当前桌面颜色或点数不匹配');
      return;
    }
    triggerHaptic('play');
    setSelectedCardId(null);
    onAction({
      type: 'PLAY_CARD',
      actorId: view.viewerId,
      cardId: card.id,
      sayUno: rawHand.length === 2 ? preSayUno : undefined,
    });
  };

  const handleCardClick = (card: Card, e: React.MouseEvent) => {
    e.stopPropagation();
    if (touchRef.current?.swipedUp) {
      touchRef.current = null;
      return;
    }

    if (!legalSet.has(card.id)) {
      setSelectedCardId(card.id === selectedCardId ? null : card.id);
      return;
    }

    if (!requireTwoStep) {
      executePlayCard(card);
      return;
    }

    if (selectedCardId === card.id) {
      executePlayCard(card);
    } else {
      triggerHaptic('tap');
      unoSfx.play('tap');
      setSelectedCardId(card.id);
    }
  };

  const handleCardTouchStart = (card: Card, e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    touchRef.current = {
      cardId: card.id,
      startX: t.clientX,
      startY: t.clientY,
      swipedUp: false,
      movedHorizontally: false,
    };
  };

  const handleCardTouchMove = (card: Card, e: React.TouchEvent) => {
    const ref = touchRef.current;
    const t = e.touches[0];
    if (!ref || !t || ref.cardId !== card.id) return;

    const dx = t.clientX - ref.startX;
    const dy = t.clientY - ref.startY;
    if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy)) {
      ref.movedHorizontally = true;
    }
    if (
      !ref.movedHorizontally &&
      !ref.swipedUp &&
      dy < -38 &&
      Math.abs(dy) > Math.abs(dx) * 1.35 &&
      legalSet.has(card.id)
    ) {
      ref.swipedUp = true;
      executePlayCard(card);
    }
  };

  const handleCardTouchEnd = () => {
    if (touchRef.current && !touchRef.current.swipedUp) {
      touchRef.current = null;
    }
  };

  const handleCycleSortMode = () => {
    const next: HandSortMode =
      sortMode === 'color' ? 'value' : sortMode === 'value' ? 'deal' : 'color';
    onChangeSortMode(next);
  };

  const renderOpponentBadge = (p: PublicPlayerView) => {
    const isTurn =
      currentPlayer?.id === p.id &&
      (view.phase === 'PLAYING' || view.phase === 'AWAITING_INTERACTION');
    const isUno = p.handCount === 1 && !p.isEliminated;
    const isCatchable = view.catchablePlayerIds.includes(p.id);

    return (
      <div
        key={p.id}
        className={[
          'opponent-seat',
          isTurn ? 'is-turn' : '',
          isUno ? 'is-uno' : '',
          !p.isConnected ? 'is-offline' : '',
          p.isEliminated ? 'is-eliminated' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="opponent-avatar-wrap">
          <span className="opponent-avatar">{p.avatar}</span>
          <span className={`opponent-card-count ${p.handCount <= 2 ? 'is-low' : ''}`}>
            {p.handCount}
          </span>
        </div>
        <div className="opponent-meta">
          <span className="opponent-name">
            {p.nickname}
            {p.isBot ? ' 🤖' : ''}
            {p.isHosted ? ' 🎮' : ''}
          </span>
          {p.shieldCount && p.shieldCount > 0 ? (
            <span className="shield-badge" title="星穹护盾：抵消下一次罚牌">
              🛡️×{p.shieldCount}
            </span>
          ) : null}
          <span className="opponent-sub">
            {p.isEliminated
              ? isFlat
                ? '已爆牌淘汰'
                : '💀 已爆牌淘汰'
              : !p.isConnected
                ? '离线托管中'
                : isTurn
                  ? isFlat
                    ? '思考出牌...'
                    : '⏳ 思考出牌...'
                  : `${p.score} 分`}
          </span>
          {p.visibleBackFaces && p.visibleBackFaces.length > 0 ? (
            <span
              className="opponent-backfaces"
              title={`拟真牌背：${p.visibleBackFaces
                .map((face) => getColorMeta(face.color).label)
                .join(' / ')}`}
            >
              {p.visibleBackFaces.slice(0, 8).map((face, idx) => (
                <i
                  key={`${p.id}_back_${idx}`}
                  style={{ background: getColorMeta(face.color).bg }}
                />
              ))}
              {p.visibleBackFaces.length > 8 ? (
                <small>+{p.visibleBackFaces.length - 8}</small>
              ) : null}
            </span>
          ) : null}
        </div>
        {isUno ? (
          <span className={`uno-pill-alert ${isCatchable ? 'is-catchable' : ''}`}>
            UNO!
          </span>
        ) : null}
      </div>
    );
  };

  // 计算顶部状态提示文案
  let statusBannerText = '';
  if (viewer?.isEliminated) {
    statusBannerText = isFlat
      ? '你已触发爆牌淘汰，正在观战本局'
      : '💀 你已触发爆牌淘汰，正在观战本局...';
  } else if (view.phase === 'AWAITING_INTERACTION' && view.table.pendingInteraction) {
    const actor = view.players.find(
      (p) => p.id === view.table.pendingInteraction?.actorPlayerId
    );
    statusBannerText =
      actor?.id === view.viewerId
        ? isFlat
          ? '请在弹窗中完成确认操作'
          : '👆 请在弹窗中完成确认操作'
        : `等待【${actor?.nickname ?? '玩家'}】做出选择...`;
  } else if (isMyTurn) {
    if (view.table.pendingDrawStack > 0) {
      statusBannerText =
        view.legalCardIds.length > 0
          ? `你的回合：可打出高亮罚牌继续叠加 (+${view.table.pendingDrawStack})，或点摸牌堆受罚`
          : `你的回合：无牌可叠，请点击摸牌堆摸 +${view.table.pendingDrawStack} 张牌`;
    } else if (view.canPass) {
      statusBannerText = '摸到了可出的牌！点击高亮牌立即打出，或点「保留并过牌」';
    } else if (view.legalCardIds.length > 0) {
      statusBannerText = requireTwoStep
        ? '你的回合：单击抽起预览，再次点击或向上轻划打出'
        : '你的回合：点击高亮手牌即可打出（或点摸牌堆摸牌）';
    } else {
      statusBannerText = '你的回合：当前无匹配手牌，请点击摸牌堆摸牌';
    }
  } else {
    statusBannerText = `等待【${currentPlayer?.nickname ?? '对手'}】出牌 ${
      view.table.direction === 1 ? '↻ 顺时针' : '↺ 逆时针'
    }`;
  }

  // PC 宽屏下根据手牌张数自适应重叠间距
  const pcOverlapPx =
    sortedHand.length <= 7
      ? -8
      : sortedHand.length <= 12
        ? -22
        : sortedHand.length <= 18
          ? -34
          : -44;

  // 仅当玩家处于「经典原版风格 + 默认跟随玩法配色」时才套用联名包原生背景渐变
  const shouldUseCollabGradient =
    appearance.uiStyle === 'original' &&
    appearance.activeColorMode === 'default' &&
    Boolean(collabSpec);

  return (
    <div
      className={`table-root side-${view.table.activeSide}`}
      style={
        {
          '--active-color': activeColorMeta.bg,
          '--active-glow': activeColorMeta.glow,
          ...(shouldUseCollabGradient && collabSpec
            ? { background: collabSpec.theme.tableGradient }
            : {}),
        } as React.CSSProperties
      }
      onClick={() => setSelectedCardId(null)}
    >
      {/* 顶部轻量状态与快捷设置栏 */}
      <header className="table-topbar" onClick={(e) => e.stopPropagation()}>
        <div className="topbar-left">
          <span className="mini-uno-badge">UNO</span>
          <span className="topbar-room">#{view.roomId}</span>
          <span className="topbar-mod hide-on-xs">{view.modName}</span>
        </div>

        <div className="topbar-right">
          {viewer?.shieldCount && viewer.shieldCount > 0 ? (
            <span className="shield-badge" title="星穹护盾：抵消下一次罚牌">
              🛡️×{viewer.shieldCount}
            </span>
          ) : null}
          <button
            type="button"
            className="tiny-pill-btn inline-icon-btn"
            title="随时查阅当前与全部 UNO 规则"
            onClick={onOpenRulebook}
          >
            {isFlat ? <FlatBookIcon size={14} /> : null}
            <span>{isFlat ? '规则' : '📖 规则'}</span>
          </button>
          <button
            type="button"
            className="tiny-pill-btn inline-icon-btn"
            title="切换原版/扁平风格与房间配色"
            onClick={onOpenAppearance}
          >
            {isFlat ? <FlatPaletteIcon size={14} /> : null}
            <span>{isFlat ? '外观' : '🎨 外观'}</span>
          </button>
          <button
            type="button"
            className="tiny-pill-btn inline-icon-btn"
            title="切换出牌确认方式"
            onClick={onCycleConfirmMode}
          >
            {isFlat ? <FlatTouchIcon size={14} /> : null}
            <span>
              {isFlat
                ? requireTwoStep
                  ? '二次确认'
                  : '单击秒出'
                : requireTwoStep
                  ? '👆 二次确认'
                  : '⚡ 单击秒出'}
            </span>
          </button>
          <button
            type="button"
            className="tiny-pill-btn inline-icon-btn"
            onClick={onToggleSound}
            title={soundMuted ? '开启音效' : '静音'}
          >
            {isFlat ? (
              soundMuted ? (
                <FlatVolumeOffIcon size={15} />
              ) : (
                <FlatVolumeOnIcon size={15} />
              )
            ) : soundMuted ? (
              '🔇'
            ) : (
              '🔊'
            )}
          </button>
          <button
            type="button"
            className="tiny-pill-btn inline-icon-btn hide-on-pc"
            onClick={() => setShowControlsDrawer(true)}
          >
            {isFlat ? <FlatBotIcon size={14} /> : null}
            <span>{isFlat ? '托管' : '🤖 托管'}</span>
          </button>
          <button
            type="button"
            className="tiny-pill-btn inline-icon-btn"
            onClick={() => setShowInviteDrawer(true)}
          >
            {isFlat ? <FlatInviteIcon size={14} /> : null}
            <span>{isFlat ? '邀请' : '📡 邀请'}</span>
          </button>
          <button
            type="button"
            className="tiny-pill-btn inline-icon-btn hide-on-mobile"
            onClick={() => setShowLogSidebar((v) => !v)}
          >
            {isFlat ? <FlatLogIcon size={14} /> : null}
            <span>{isFlat ? '战况' : '📜 战况'}</span>
          </button>
          {isHost ? (
            <>
              <button
                type="button"
                className="tiny-pill-btn inline-icon-btn hide-on-pc"
                onClick={() => setShowHostDrawer(true)}
              >
                {isFlat ? <FlatSettingsIcon size={14} /> : null}
                <span>{isFlat ? '管理' : '🛡️ 管理'}</span>
              </button>
              <button
                type="button"
                className="tiny-pill-btn inline-icon-btn"
                onClick={() =>
                  onAction({ type: 'RETURN_TO_LOBBY', actorId: view.viewerId })
                }
              >
                {isFlat ? <FlatHomeIcon size={14} /> : null}
                <span>{isFlat ? '大厅' : '🏠 大厅'}</span>
              </button>
            </>
          ) : null}
        </div>
      </header>

      <div className="table-stage">
        <div className="table-arena">
          {/* 1A. 手机端（含竖屏与短高度横屏）顶部紧凑对手条 */}
          <section
            className="mobile-opponents-strip"
            onClick={(e) => e.stopPropagation()}
          >
            {opponents.map(renderOpponentBadge)}
          </section>

          {/* 1B. PC 端环绕顶弧对手 */}
          <div className="pc-ring-top" onClick={(e) => e.stopPropagation()}>
            {ringSlots.top.map(renderOpponentBadge)}
          </div>

          {/* 2. 中央牌桌核心区（PC 端左右嵌入对手弧；手机横屏右侧嵌入拇指热区） */}
          <div className="arena-middle-row">
            <div className="pc-ring-side pc-ring-left" onClick={(e) => e.stopPropagation()}>
              {ringSlots.left.map(renderOpponentBadge)}
            </div>

            <div className="center-felt" onClick={(e) => e.stopPropagation()}>
              {/* 动态顺/逆时针环 */}
              <div
                className={`direction-orbit ${
                  view.table.direction === 1 ? 'is-cw' : 'is-ccw'
                }`}
              />

              {/* Flip 明暗面 / No Mercy 罚牌池与爆牌警戒横幅 */}
              <VariantStatusBanner
                modId={view.modId}
                currentSide={view.table.activeSide}
                pendingDrawCount={
                  view.table.pendingDrawCount ?? view.table.pendingDrawStack
                }
                activePenaltyTier={view.table.activePenaltyTier}
                selfHandCount={rawHand.length}
                mercyLimit={view.houseRules.mercyLimit}
                selfEliminated={Boolean(viewer?.isEliminated)}
                uiStyle={uiStyle}
              />

              <div className="status-banner-pill">{statusBannerText}</div>

              <div className="piles-row">
                {/* 摸牌堆 */}
                <div className="pile-slot">
                  <UnoCardBack
                    size="lg"
                    countBadge={view.drawPileCount}
                    highlight={view.canDraw}
                    label={
                      view.canDraw
                        ? view.table.pendingDrawStack > 0
                          ? `受罚 +${view.table.pendingDrawStack}`
                          : '点此摸牌'
                        : undefined
                    }
                    onClick={() => {
                      if (view.canDraw) {
                        triggerHaptic(
                          view.table.pendingDrawStack > 0 ? 'penalty' : 'tap'
                        );
                        onAction({ type: 'DRAW_CARD', actorId: view.viewerId });
                      }
                    }}
                  />
                  <span className="pile-caption">摸牌堆 [D]</span>
                </div>

                {/* 弃牌堆（外圈包裹当前激活色提示） */}
                <div className="pile-slot">
                  <div className="discard-halo">
                    {view.topDiscard ? (
                      <UnoCard
                        card={view.topDiscard}
                        side={view.table.activeSide}
                        modId={view.modId}
                        size="lg"
                      />
                    ) : null}
                  </div>
                  <span className="active-color-indicator">
                    <i
                      className="color-dot"
                      style={{ backgroundColor: activeColorMeta.bg }}
                    />
                    当前：{activeColorMeta.label} ·{' '}
                    {view.table.direction === 1 ? '顺时针 ↻' : '逆时针 ↺'}
                  </span>
                </div>
              </div>

              {/* 抢喊 UNO 与 举报漏喊 悬浮大按钮 */}
              {view.canCallUno || view.catchablePlayerIds.length > 0 ? (
                <div className="uno-shout-zone">
                  {view.canCallUno ? (
                    <button
                      type="button"
                      className="uno-shout-btn is-self-uno"
                      onClick={() => {
                        triggerHaptic('uno');
                        onAction({ type: 'CALL_UNO', actorId: view.viewerId });
                      }}
                    >
                      {isFlat ? '抢喊 UNO!' : '🔥 抢喊 UNO!'} <small>[Space]</small>
                    </button>
                  ) : null}

                  {view.catchablePlayerIds.map((targetId) => {
                    const offender = view.players.find((p) => p.id === targetId);
                    return (
                      <button
                        key={targetId}
                        type="button"
                        className="uno-shout-btn is-catch-uno"
                        onClick={() => {
                          triggerHaptic('uno');
                          onAction({
                            type: 'CATCH_UNO',
                            actorId: view.viewerId,
                            targetPlayerId: targetId,
                          });
                        }}
                      >
                        {isFlat
                          ? `抓【${offender?.nickname ?? '对手'}】漏喊 (+2)`
                          : `🚨 抓【${offender?.nickname ?? '对手'}】漏喊 UNO! (+2)`}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {/* 手机横屏专属右侧拇指快捷操作区（竖屏与 PC 自动隐藏） */}
            <aside
              className="landscape-thumb-dock"
              onClick={(e) => e.stopPropagation()}
              aria-label="横屏快捷操作区"
            >
              {view.canPass ? (
                <button
                  type="button"
                  className="thumb-dock-btn is-pass"
                  onClick={() =>
                    onAction({ type: 'PASS_AFTER_DRAW', actorId: view.viewerId })
                  }
                >
                  保留过牌
                </button>
              ) : (
                <button
                  type="button"
                  className={`thumb-dock-btn is-draw ${
                    view.canDraw ? 'is-ready' : ''
                  }`}
                  disabled={!view.canDraw}
                  onClick={() => {
                    if (!view.canDraw) return;
                    triggerHaptic(
                      view.table.pendingDrawStack > 0 ? 'penalty' : 'tap'
                    );
                    onAction({ type: 'DRAW_CARD', actorId: view.viewerId });
                  }}
                >
                  {view.table.pendingDrawStack > 0 && view.canDraw
                    ? `受罚 +${view.table.pendingDrawStack}`
                    : '摸牌'}
                </button>
              )}

              {view.canCallUno ? (
                <button
                  type="button"
                  className="thumb-dock-btn is-uno-alert"
                  onClick={() => {
                    triggerHaptic('uno');
                    onAction({ type: 'CALL_UNO', actorId: view.viewerId });
                  }}
                >
                  UNO!
                </button>
              ) : rawHand.length === 2 && isMyTurn ? (
                <button
                  type="button"
                  className={`thumb-dock-btn is-pre-uno ${
                    preSayUno ? 'is-active' : ''
                  }`}
                  onClick={() => setPreSayUno((v) => !v)}
                >
                  {preSayUno ? '已预喊UNO' : '预喊UNO'}
                </button>
              ) : null}

              {view.catchablePlayerIds.length > 0 ? (
                <button
                  type="button"
                  className="thumb-dock-btn is-catch-alert"
                  onClick={() => {
                    triggerHaptic('uno');
                    onAction({
                      type: 'CATCH_UNO',
                      actorId: view.viewerId,
                      targetPlayerId: view.catchablePlayerIds[0],
                    });
                  }}
                >
                  抓漏喊+2
                </button>
              ) : null}

              <button
                type="button"
                className="thumb-dock-btn is-sort inline-icon-btn"
                onClick={handleCycleSortMode}
              >
                {isFlat ? <FlatSortCardsIcon size={13} /> : null}
                <span>
                  {sortMode === 'color'
                    ? '按色理牌'
                    : sortMode === 'value'
                      ? '按数理牌'
                      : '发牌序'}
                </span>
              </button>
            </aside>

            <div className="pc-ring-side pc-ring-right" onClick={(e) => e.stopPropagation()}>
              {ringSlots.right.map(renderOpponentBadge)}
            </div>
          </div>

          {/* 3. 底部本家手牌舱 */}
          <section
            className={`hand-cabin ${isMyTurn ? 'is-my-turn' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* 选中或悬停卡牌时的技能说明与二次出牌确认条 */}
            <div className="hand-preview-bar">
              {previewCard && previewFace ? (
                <div className="card-tooltip-pill">
                  <strong>
                    {previewFace.title ??
                      getCardDisplayName(previewFace.color, previewFace.value)}
                  </strong>
                  {previewFace.description ? (
                    <span> · {previewFace.description}</span>
                  ) : null}
                  {requireTwoStep &&
                  selectedCardId === previewCard.id &&
                  legalSet.has(previewCard.id) ? (
                    <button
                      type="button"
                      className="confirm-play-chip"
                      onClick={() => executePlayCard(previewCard)}
                    >
                      ▲ 点此打出（或上划卡牌）
                    </button>
                  ) : null}
                </div>
              ) : (
                <span className="hand-Idle-hint">
                  {viewer?.avatar} {viewer?.nickname} · 手牌 {rawHand.length} 张 · 积分{' '}
                  {viewer?.score ?? 0}
                  {viewer?.isHosted ? (isFlat ? ' · 托管中' : ' · 🎮 托管中') : ''}
                  {viewer?.shieldCount && viewer.shieldCount > 0
                    ? ` · 🛡️×${viewer.shieldCount}`
                    : ''}
                </span>
              )}
            </div>

            {/* 快捷理牌与回合动作工具条 */}
            <div className="hand-toolbar">
              <div className="toolbar-group">
                <button
                  type="button"
                  className={`tool-chip inline-icon-btn ${
                    sortMode === 'color' ? 'is-active' : ''
                  }`}
                  onClick={() =>
                    onChangeSortMode(sortMode === 'color' ? 'deal' : 'color')
                  }
                >
                  {isFlat ? <FlatSortCardsIcon size={13} /> : null}
                  <span>{isFlat ? '按色理牌' : '🎨 按色理牌'}</span>
                </button>
                <button
                  type="button"
                  className={`tool-chip inline-icon-btn ${
                    sortMode === 'value' ? 'is-active' : ''
                  }`}
                  onClick={() =>
                    onChangeSortMode(sortMode === 'value' ? 'deal' : 'value')
                  }
                >
                  {isFlat ? <FlatSortCardsIcon size={13} /> : null}
                  <span>{isFlat ? '按数理牌' : '🔢 按数理牌'}</span>
                </button>
                {rawHand.length >= 12 ? (
                  <button
                    type="button"
                    className={`tool-chip hide-on-pc hide-on-landscape ${
                      twoRowHand ? 'is-active' : ''
                    }`}
                    onClick={() => setTwoRowHand((v) => !v)}
                  >
                    {twoRowHand ? '══ 单排滑轨' : '☷ 双排平铺'}
                  </button>
                ) : null}
              </div>

              <div className="toolbar-group">
                {rawHand.length === 2 && isMyTurn ? (
                  <button
                    type="button"
                    className={`tool-chip tool-chip--uno ${
                      preSayUno ? 'is-active' : ''
                    }`}
                    onClick={() => setPreSayUno((v) => !v)}
                  >
                    {isFlat
                      ? preSayUno
                        ? '已开启出牌喊 UNO!'
                        : '预喊 UNO'
                      : `📣 ${preSayUno ? '已开启出牌喊 UNO!' : '预喊 UNO'}`}
                  </button>
                ) : null}

                {view.canPass ? (
                  <button
                    type="button"
                    className="tool-chip tool-chip--pass"
                    onClick={() =>
                      onAction({ type: 'PASS_AFTER_DRAW', actorId: view.viewerId })
                    }
                  >
                    {isFlat ? '保留手牌过牌 [D]' : '⏭️ 保留手牌过牌 [D]'}
                  </button>
                ) : null}
              </div>
            </div>

            {/* 手牌排列容器：PC 弹性弧形单排 / 手机支持横向惯性滑轨与竖屏双排折叠 */}
            <div
              className={`hand-cards-scroller ${
                twoRowHand ? 'is-two-row-mobile' : 'is-rail-mobile'
              } ${rawHand.length >= 15 ? 'is-high-pressure' : ''}`}
              style={{ '--pc-card-overlap': `${pcOverlapPx}px` } as React.CSSProperties}
            >
              <div className="hand-cards-track">
                {sortedHand.map((card) => {
                  const isPlayable = legalSet.has(card.id);
                  const isSelected = selectedCardId === card.id;
                  const shouldDim =
                    (isMyTurn || view.legalCardIds.length > 0) && !isPlayable;

                  return (
                    <div key={card.id} className="hand-card-slot">
                      <UnoCard
                        card={card}
                        side={view.table.activeSide}
                        modId={view.modId}
                        size="md"
                        playable={isPlayable}
                        dimmed={shouldDim}
                        selected={isSelected}
                        onClick={(e) => handleCardClick(card, e)}
                        onTouchStart={(e) => handleCardTouchStart(card, e)}
                        onTouchMove={(e) => handleCardTouchMove(card, e)}
                        onTouchEnd={handleCardTouchEnd}
                        onMouseEnter={() => setHoveredCardId(card.id)}
                        onMouseLeave={() =>
                          setHoveredCardId((prev) => (prev === card.id ? null : prev))
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* PC 宽屏右侧常驻战况日志与快捷键提示栏 */}
        {showLogSidebar ? (
          <aside
            className="pc-battle-sidebar glass-panel"
            onClick={(e) => e.stopPropagation()}
          >
            {renderBotAudioControls()}
            {isHost ? renderHostControlPanel() : null}
            <h4 className="inline-icon-heading">
              {isFlat ? <FlatLogIcon size={15} /> : null}
              <span>{isFlat ? '实时战况动态' : '📜 实时战况动态'}</span>
            </h4>
            <div className="event-log-list">
              {[...view.eventLog].reverse().map((ev) => (
                <div key={ev.id} className={`event-item event-${ev.type.toLowerCase()}`}>
                  {ev.message}
                </div>
              ))}
            </div>
            <div className="hotkey-guide">
              <h5>{isFlat ? 'PC 键盘快捷键' : '⌨️ PC 键盘快捷键'}</h5>
              <div>
                <kbd>Space</kbd> 抢喊 UNO / 抓漏喊
              </div>
              <div>
                <kbd>D</kbd> 摸牌 / 摸牌后结束回合
              </div>
              <div>
                <kbd>S</kbd> 切换手牌排序
              </div>
              <div>
                <kbd>1</kbd>~<kbd>4</kbd> 万能牌快捷选色
              </div>
            </div>
          </aside>
        ) : null}
      </div>

      {/* 手机端房主管理抽屉 */}
      {isHost && showHostDrawer ? (
        <div
          className="modal-backdrop"
          onClick={() => setShowHostDrawer(false)}
        >
          <div
            className="modal-sheet modal-sheet--wide"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <h3>{isFlat ? '房主控场管理' : '🛡️ 房主控场管理'}</h3>
            {renderHostControlPanel()}
            <button
              type="button"
              className="secondary-btn full-width-btn"
              onClick={() => setShowHostDrawer(false)}
            >
              返回牌桌
            </button>
          </div>
        </div>
      ) : null}

      {/* 手机端音效 / 临时托管 / AI 陪练抽屉 */}
      {showControlsDrawer ? (
        <div
          className="modal-backdrop"
          onClick={() => setShowControlsDrawer(false)}
        >
          <div
            className="modal-sheet modal-sheet--wide"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <h3>{isFlat ? '音效与托管控制' : '🎛️ 音效与托管控制'}</h3>
            {renderBotAudioControls()}
            <button
              type="button"
              className="secondary-btn full-width-btn"
              onClick={() => setShowControlsDrawer(false)}
            >
              返回牌桌
            </button>
          </div>
        </div>
      ) : null}

      {/* 自适应弹窗/底部抽屉层 */}
      <InteractionModal
        view={view}
        hostInfo={hostInfo}
        uiStyle={uiStyle}
        showInviteDrawer={showInviteDrawer}
        onCloseInviteDrawer={() => setShowInviteDrawer(false)}
        onAction={onAction}
        onHostControl={onHostControl}
        onToast={onToast}
      />
    </div>
  );
};
