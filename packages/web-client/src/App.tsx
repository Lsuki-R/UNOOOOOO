// packages/web-client/src/App.tsx
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ClientGameView,
  ClientToHostMessage,
  GameAction,
  HostControlCommand,
  HostNetworkInfo,
  HostToClientMessage,
} from '@uno-party/game-core';
import { AppearanceModal } from './components/AppearanceModal';
import { GameTable } from './components/GameTable';
import { LobbyScreen } from './components/LobbyScreen';
import { RoomTerminatedOverlay } from './components/RoomTerminatedOverlay';
import { RulebookModal } from './components/RulebookModal';
import { WelcomeScreen } from './components/WelcomeScreen';
import {
  AppearanceSettings,
  applyAppearanceToDocument,
  loadAppearanceSettings,
  saveAppearanceSettings,
} from './utils/appearanceTheme';
import { HandSortMode } from './utils/cardHelpers';
import { triggerHaptic } from './utils/nativeBridge';
import { soundFX } from './utils/sound';
import { unoSfx } from './utils/soundEffects';
import {
  ConfirmMode,
  getOrCreatePlayerToken,
  getSavedConfirmMode,
  getSavedProfile,
  getSavedSoundMuted,
  regeneratePlayerToken,
  saveConfirmMode,
  saveProfile,
  saveSoundMuted,
} from './utils/storage';

function buildWsUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const customHost = params.get('host');
  if (customHost) {
    if (customHost.startsWith('ws://') || customHost.startsWith('wss://')) {
      return customHost;
    }
    const proto = customHost.startsWith('https://') ? 'wss://' : 'ws://';
    const stripped = customHost.replace(/^https?:\/\//, '').replace(/\/$/, '');
    return `${proto}${stripped}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export const App: React.FC = () => {
  const savedProfile = getSavedProfile();
  const [playerToken, setPlayerToken] = useState<string>(() => getOrCreatePlayerToken());
  const [profile, setProfile] = useState<{ nickname: string; avatar: string }>({
    nickname: savedProfile.nickname,
    avatar: savedProfile.avatar,
  });
  const [wantsJoin, setWantsJoin] = useState<boolean>(savedProfile.hasJoinedBefore);
  const [editingProfile, setEditingProfile] = useState<boolean>(false);

  const [connStatus, setConnStatus] = useState<
    'CONNECTING' | 'CONNECTED' | 'DISCONNECTED'
  >('DISCONNECTED');
  const [view, setView] = useState<ClientGameView | null>(null);
  const [hostInfo, setHostInfo] = useState<HostNetworkInfo | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);
  const [terminated, setTerminated] = useState<{
    mode: 'closed' | 'kicked';
    reason?: string;
  } | null>(null);

  const [soundMuted, setSoundMuted] = useState<boolean>(() => {
    const m = getSavedSoundMuted();
    soundFX.setMuted(m);
    unoSfx.setMuted(m);
    return m;
  });
  const [confirmMode, setConfirmMode] = useState<ConfirmMode>(() =>
    getSavedConfirmMode()
  );
  const [sortMode, setSortMode] = useState<HandSortMode>('color');

  // 玩家本地视觉风格（经典原版 / 简约扁平）与个人房间配色
  const [appearance, setAppearance] = useState<AppearanceSettings>(() =>
    loadAppearanceSettings()
  );
  const [showRulebook, setShowRulebook] = useState<boolean>(false);
  const [showAppearance, setShowAppearance] = useState<boolean>(false);

  useLayoutEffect(() => {
    applyAppearanceToDocument(appearance);
  }, [appearance]);

  const handleChangeAppearance = useCallback((next: AppearanceSettings) => {
    setAppearance(next);
    saveAppearanceSettings(next);
    applyAppearanceToDocument(next);
  }, []);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const prevEventIdRef = useRef<number>(0);
  const prevTurnPlayerIdRef = useRef<string | null>(null);
  const prevActiveSideRef = useRef<'light' | 'dark' | null>(null);
  const prevPendingDrawRef = useRef<number>(0);
  /** 供 850ms AI 心跳定时器读取最新安全视图，避免每次 VIEW_UPDATE 重建 interval */
  const viewRef = useRef<ClientGameView | null>(null);
  /** 一旦收到关房/被踢通知，立即永久关闭自动重连，直至用户主动换新身份重进 */
  const terminatedRef = useRef(false);
  viewRef.current = view;

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastText(null);
    }, 3200);
  }, []);

  const sendToHost = useCallback(
    (payload: ClientToHostMessage) => {
      if (terminatedRef.current) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        showToast('正在重连主机，请稍候重试...');
        return;
      }
      ws.send(JSON.stringify(payload));
    },
    [showToast]
  );

  // 建立 WebSocket 连接并支持手机切微信后回到前台秒级自动重连
  useEffect(() => {
    if (!wantsJoin || !profile.nickname.trim()) return;

    let disposed = false;

    /** 关房 / 被踢：立即停用自动重连并切换到不可恢复的终止遮罩 */
    const stopReconnectForTermination = (
      mode: 'closed' | 'kicked',
      reason?: string
    ) => {
      terminatedRef.current = true;
      setTerminated({ mode, reason });
      setConnStatus('DISCONNECTED');
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      const current = wsRef.current;
      if (
        current &&
        (current.readyState === WebSocket.OPEN ||
          current.readyState === WebSocket.CONNECTING)
      ) {
        try {
          current.close(1000);
        } catch {
          // 忽略关闭异常
        }
      }
    };

    const connect = () => {
      if (disposed || terminatedRef.current) return;
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      setConnStatus('CONNECTING');
      const ws = new WebSocket(buildWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed || terminatedRef.current) {
          ws.close();
          return;
        }
        setConnStatus('CONNECTED');
        setErrorText(null);
        const hello: ClientToHostMessage = {
          type: 'HELLO',
          playerToken,
          nickname: profile.nickname,
          avatar: profile.avatar,
        };
        ws.send(JSON.stringify(hello));
      };

      ws.onmessage = (ev) => {
        let msg: HostToClientMessage;
        try {
          msg = JSON.parse(String(ev.data)) as HostToClientMessage;
        } catch {
          return;
        }

        if (msg.type === 'WELCOME') {
          setHostInfo(msg.hostInfo);
        } else if (msg.type === 'HOST_INFO_UPDATE') {
          setHostInfo(msg.hostInfo);
        } else if (msg.type === 'VIEW_UPDATE') {
          setView(msg.view);
        } else if (msg.type === 'ACTION_ERROR') {
          setErrorText(msg.error);
          showToast(`⚠️ ${msg.error}`);
        } else if (msg.type === 'ROOM_CLOSED') {
          stopReconnectForTermination('closed', msg.reason);
        } else if (msg.type === 'PLAYER_KICKED') {
          stopReconnectForTermination('kicked', msg.reason);
        } else if (msg.type === 'KICKED') {
          stopReconnectForTermination('kicked', msg.reason);
        }
      };

      ws.onclose = (ev) => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (disposed) return;

        // 服务端主动以特定 reason 关闭，说明房间已终止，绝不能再调度重连
        if (ev.reason === 'HOST_SHUTDOWN' || ev.reason === 'KICKED_BY_HOST') {
          stopReconnectForTermination(
            ev.reason === 'HOST_SHUTDOWN' ? 'closed' : 'kicked',
            ev.reason === 'HOST_SHUTDOWN'
              ? '房主已关闭房间并退出服务'
              : '你已被房主移出房间'
          );
          return;
        }

        if (terminatedRef.current || ev.code === 4001) return;
        setConnStatus('DISCONNECTED');
        reconnectTimerRef.current = window.setTimeout(connect, 1500);
      };

      ws.onerror = () => {
        // onclose will trigger automatic reconnect
      };
    };

    connect();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !terminatedRef.current) {
        connect();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const pingInterval = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'PING', ts: Date.now() }));
      }
    }, 15000);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(pingInterval);
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [wantsJoin, profile.nickname, profile.avatar, playerToken, showToast]);

  // 根据最新牌局事件播放合成音效与触感振动反馈
  useEffect(() => {
    if (!view) {
      prevActiveSideRef.current = null;
      prevPendingDrawRef.current = 0;
      return;
    }

    const latest = view.eventLog[view.eventLog.length - 1];
    if (latest && latest.id !== prevEventIdRef.current) {
      prevEventIdRef.current = latest.id;
      if (latest.type === 'CARD_PLAYED' || latest.type === 'JUMP_IN_PLAYED') {
        unoSfx.play('play');
        triggerHaptic('play');
      } else if (latest.type === 'CARDS_DRAWN') {
        unoSfx.play('draw');
        const reason = String(latest.meta?.reason ?? '');
        const isPenaltyDraw =
          reason !== 'TURN_DRAW' &&
          (reason.includes('DRAW') ||
            reason.includes('PENALTY') ||
            reason.includes('FLIP_') ||
            reason.includes('NO_MERCY'));
        triggerHaptic(isPenaltyDraw ? 'penalty' : 'tap');
      } else if (latest.type === 'UNO_CALLED' || latest.type === 'UNO_CAUGHT') {
        unoSfx.play('uno');
        triggerHaptic('uno');
      } else if (latest.type === 'ROUND_ENDED') {
        unoSfx.play('win');
        triggerHaptic('uno');
      } else if (latest.type === 'PLAYER_ELIMINATED') {
        unoSfx.play('eliminated');
        triggerHaptic('penalty');
      }
    }

    const side = view.table.activeSide;
    if (
      view.phase !== 'LOBBY' &&
      prevActiveSideRef.current !== null &&
      prevActiveSideRef.current !== side
    ) {
      unoSfx.play('flip');
      triggerHaptic('tap');
    }
    prevActiveSideRef.current = side;

    const pendingDraw =
      view.table.pendingDrawCount ?? view.table.pendingDrawStack ?? 0;
    if (view.phase !== 'LOBBY' && pendingDraw > prevPendingDrawRef.current) {
      unoSfx.play('penalty', pendingDraw);
      triggerHaptic('penalty');
    }
    prevPendingDrawRef.current = pendingDraw;

    const currentTurnPlayer = view.players[view.table.currentPlayerIndex];
    const turnId = view.phase === 'PLAYING' ? currentTurnPlayer?.id ?? null : null;
    if (turnId && turnId !== prevTurnPlayerIdRef.current) {
      prevTurnPlayerIdRef.current = turnId;
      if (turnId === view.viewerId) {
        unoSfx.play('turn');
        triggerHaptic(view.table.pendingDrawStack > 0 ? 'penalty' : 'turn');
      }
    }
  }, [view]);

  const heartbeatSelf = view?.players.find((p) => p.id === view?.viewerId);
  const shouldRunHostAiHeartbeat = Boolean(
    view &&
      heartbeatSelf?.isHost &&
      connStatus === 'CONNECTED' &&
      !terminated &&
      (view.phase === 'PLAYING' || view.phase === 'AWAITING_INTERACTION')
  );

  // 房主前端 AI 心跳：PC 由服务端 750ms 守护定时器驱动，安卓 QuickJS 由本心跳通过 WebSocket 驱动
  useEffect(() => {
    if (!shouldRunHostAiHeartbeat) return;

    const checkAndStep = () => {
      const current = viewRef.current;
      if (!current || terminatedRef.current) return;
      if (current.phase !== 'PLAYING' && current.phase !== 'AWAITING_INTERACTION') {
        return;
      }

      const pending = current.table.pendingInteraction;
      const actorId = pending
        ? pending.actorPlayerId
        : current.players[current.table.currentPlayerIndex]?.id;
      if (!actorId) return;
      const actor = current.players.find((p) => p.id === actorId);
      if (!actor) return;

      const now = Date.now();
      const idleMs = actor.lastActiveAt
        ? Math.max(0, now - actor.lastActiveAt)
        : 0;
      const autoHostAfkEnabled = current.houseRules.autoHostAfk !== false;
      const shouldAutomate =
        Boolean(actor.isBot || actor.isHosted) ||
        (autoHostAfkEnabled &&
          ((actor.connected === false && idleMs >= 8_000) || idleMs >= 30_000));

      if (!shouldAutomate) return;
      sendToHost({
        type: 'ACTION',
        action: {
          type: 'HOST_STEP_BOT',
          actorId: current.viewerId,
        },
      });
    };

    checkAndStep();
    const timer = window.setInterval(checkAndStep, 850);
    return () => window.clearInterval(timer);
  }, [shouldRunHostAiHeartbeat, sendToHost]);

  const dispatchAction = useCallback(
    (action: GameAction) => {
      soundFX.unlock();
      sendToHost({ type: 'ACTION', action });
    },
    [sendToHost]
  );

  const dispatchHostControl = useCallback(
    (control: HostControlCommand) => {
      soundFX.unlock();
      sendToHost({ type: 'HOST_CONTROL', control });
    },
    [sendToHost]
  );

  // PC 键盘快捷键支持：Space (喊/抓 UNO)、D (摸牌/过牌)、S (理牌)、1~4 (选色)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showRulebook || showAppearance) return;
      if (!view || terminated || view.phase === 'LOBBY') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const pending = view.table.pendingInteraction;
      if (
        view.phase === 'AWAITING_INTERACTION' &&
        pending?.type === 'CHOOSE_COLOR' &&
        pending.actorPlayerId === view.viewerId
      ) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < pending.availableColors.length) {
          e.preventDefault();
          dispatchAction({
            type: 'RESOLVE_INTERACTION',
            actorId: view.viewerId,
            resolution: {
              type: 'CHOOSE_COLOR',
              color: pending.availableColors[idx],
            },
          });
          return;
        }
      }

      if (
        view.phase === 'AWAITING_INTERACTION' &&
        pending?.type === 'CHOOSE_ROULETTE_COLOR' &&
        pending.actorPlayerId === view.viewerId
      ) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < pending.availableColors.length) {
          e.preventDefault();
          dispatchAction({
            type: 'RESOLVE_COLOR_ROULETTE',
            actorId: view.viewerId,
            chosenColor: pending.availableColors[idx],
          });
          return;
        }
      }

      if (e.code === 'Space') {
        if (view.canCallUno) {
          e.preventDefault();
          dispatchAction({ type: 'CALL_UNO', actorId: view.viewerId });
        } else if (view.catchablePlayerIds.length > 0) {
          e.preventDefault();
          dispatchAction({
            type: 'CATCH_UNO',
            actorId: view.viewerId,
            targetPlayerId: view.catchablePlayerIds[0],
          });
        }
        return;
      }

      if (e.key === 'd' || e.key === 'D') {
        if (view.canPass) {
          e.preventDefault();
          dispatchAction({ type: 'PASS_AFTER_DRAW', actorId: view.viewerId });
        } else if (view.canDraw) {
          e.preventDefault();
          dispatchAction({ type: 'DRAW_CARD', actorId: view.viewerId });
        }
        return;
      }

      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setSortMode((prev) =>
          prev === 'color' ? 'value' : prev === 'value' ? 'deal' : 'color'
        );
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, terminated, showRulebook, showAppearance, dispatchAction]);

  const handleToggleSound = () => {
    setSoundMuted((prev) => {
      const next = !prev;
      soundFX.setMuted(next);
      unoSfx.setMuted(next);
      saveSoundMuted(next);
      if (!next) unoSfx.play('tap');
      return next;
    });
  };

  const handleCycleConfirmMode = () => {
    setConfirmMode((prev) => {
      const next: ConfirmMode =
        prev === 'auto' ? 'two-step' : prev === 'two-step' ? 'single' : 'auto';
      saveConfirmMode(next);
      const label =
        next === 'two-step'
          ? '已开启二次确认出牌（防滑屏误触）'
          : next === 'single'
            ? '已切换为单击立即出牌'
            : '已切换为按设备自动识别';
      showToast(label);
      return next;
    });
  };

  /** 房主关服请求已成功：立即冻结重连，保留组件内关服完成遮罩 */
  const handleShutdownSuccess = useCallback(() => {
    terminatedRef.current = true;
    setTerminated({ mode: 'closed' });
    setConnStatus('DISCONNECTED');
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    try {
      wsRef.current?.close(1000);
    } catch {
      // 忽略关闭异常
    }
  }, []);

  /** 被踢玩家以全新 playerToken 重新建立会话 */
  const handleRejoinWithFreshToken = useCallback(() => {
    const freshToken = regeneratePlayerToken();
    terminatedRef.current = false;
    setTerminated(null);
    setErrorText(null);
    setHostInfo(null);
    setView(null);
    setPlayerToken(freshToken);
    setWantsJoin(true);
    setConnStatus('CONNECTING');
  }, []);

  const handleProfileSubmit = (nickname: string, avatar: string) => {
    saveProfile(nickname, avatar);
    setProfile({ nickname, avatar });
    setEditingProfile(false);
    setWantsJoin(true);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'HELLO',
          playerToken,
          nickname,
          avatar,
        } satisfies ClientToHostMessage)
      );
    }
  };

  return (
    <div className="app-viewport">
      {connStatus === 'DISCONNECTED' && wantsJoin && view && !terminated ? (
        <div className="reconnect-toast">
          {appearance.uiStyle === 'flat'
            ? '网络波动，正在自动重连并恢复手牌...'
            : '🔄 网络波动，正在自动重连并恢复手牌...'}
        </div>
      ) : null}

      {toastText ? <div className="floating-toast">{toastText}</div> : null}

      {!wantsJoin || editingProfile || !view ? (
        <WelcomeScreen
          initialNickname={profile.nickname}
          initialAvatar={profile.avatar}
          connectionStatus={wantsJoin ? connStatus : 'DISCONNECTED'}
          errorText={errorText}
          uiStyle={appearance.uiStyle}
          onOpenRulebook={() => setShowRulebook(true)}
          onOpenAppearance={() => setShowAppearance(true)}
          onSubmit={handleProfileSubmit}
        />
      ) : view.phase === 'LOBBY' ? (
        <LobbyScreen
          view={view}
          hostInfo={hostInfo}
          soundMuted={soundMuted}
          playerToken={playerToken}
          uiStyle={appearance.uiStyle}
          onOpenRulebook={() => setShowRulebook(true)}
          onOpenAppearance={() => setShowAppearance(true)}
          onShutdownSuccess={handleShutdownSuccess}
          onToggleSound={handleToggleSound}
          onEditProfile={() => setEditingProfile(true)}
          onAction={dispatchAction}
          onHostControl={dispatchHostControl}
          onToast={showToast}
        />
      ) : (
        <GameTable
          view={view}
          hostInfo={hostInfo}
          soundMuted={soundMuted}
          confirmMode={confirmMode}
          sortMode={sortMode}
          playerToken={playerToken}
          appearance={appearance}
          onOpenRulebook={() => setShowRulebook(true)}
          onOpenAppearance={() => setShowAppearance(true)}
          onShutdownSuccess={handleShutdownSuccess}
          onToggleSound={handleToggleSound}
          onCycleConfirmMode={handleCycleConfirmMode}
          onChangeSortMode={setSortMode}
          onAction={dispatchAction}
          onHostControl={dispatchHostControl}
          onToast={showToast}
        />
      )}

      {/* 全模式规则说明书弹窗（任何阶段随时可开，不打断出牌） */}
      <RulebookModal
        open={showRulebook}
        onClose={() => setShowRulebook(false)}
        uiStyle={appearance.uiStyle}
        currentModId={view?.modId}
        currentHouseRules={view?.houseRules}
      />

      {/* 个人外观风格与房间配色面板（仅本地生效） */}
      <AppearanceModal
        open={showAppearance}
        onClose={() => setShowAppearance(false)}
        settings={appearance}
        onChangeSettings={handleChangeAppearance}
        onToast={showToast}
      />

      <RoomTerminatedOverlay
        mode={terminated?.mode ?? null}
        reason={terminated?.reason}
        onRejoinWithFreshToken={
          terminated?.mode === 'kicked' ? handleRejoinWithFreshToken : undefined
        }
      />
    </div>
  );
};
