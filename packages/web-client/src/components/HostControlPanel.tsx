import React, { useEffect, useState } from 'react';
import { UiStyleMode } from '../utils/appearanceTheme';
import { FlatHomeIcon, FlatRestartIcon, FlatSettingsIcon } from './FlatIcons';
import { ShutdownRoomButton } from './ShutdownRoomButton';

export interface ManageablePlayerItem {
  id: string;
  nickname: string;
  cardCount?: number;
  connected?: boolean;
  lastActiveAt?: number;
}

export interface HostControlPanelProps {
  isHost: boolean;
  selfId: string;
  playerToken: string;
  phase: 'lobby' | 'playing' | 'finished' | string;
  currentTurnPlayerId?: string;
  players: ManageablePlayerItem[];
  uiStyle?: UiStyleMode;
  onDispatchAction: (action: {
    type: string;
    [key: string]: unknown;
  }) => void;
  onShutdownSuccess?: () => void;
  /** 回合内超过多少毫秒无响应标记为挂机，默认 30000ms (30秒) */
  afkThresholdMs?: number;
}

export const HostControlPanel: React.FC<HostControlPanelProps> = ({
  isHost,
  selfId,
  playerToken,
  phase,
  currentTurnPlayerId,
  players,
  uiStyle = 'original',
  onDispatchAction,
  onShutdownSuccess,
  afkThresholdMs = 30_000,
}) => {
  const [now, setNow] = useState(() => Date.now());
  const [confirmRestartMode, setConfirmRestartMode] = useState<
    'redeal' | 'lobby' | null
  >(null);
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);

  const isFlat = uiStyle === 'flat';

  useEffect(() => {
    if (!isHost) return;
    const timer = window.setInterval(() => setNow(Date.now()), 3000);
    return () => window.clearInterval(timer);
  }, [isHost]);

  useEffect(() => {
    if (!confirmRestartMode && !confirmKickId) return;
    const timer = window.setTimeout(() => {
      setConfirmRestartMode(null);
      setConfirmKickId(null);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [confirmRestartMode, confirmKickId]);

  if (!isHost) return null;

  const handleRestart = (mode: 'redeal' | 'lobby') => {
    if (confirmRestartMode !== mode) {
      setConfirmRestartMode(mode);
      return;
    }
    onDispatchAction({ type: 'HOST_RESTART_GAME', mode });
    setConfirmRestartMode(null);
  };

  const handleKick = (targetPlayerId: string) => {
    if (confirmKickId !== targetPlayerId) {
      setConfirmKickId(targetPlayerId);
      return;
    }
    onDispatchAction({ type: 'HOST_KICK_PLAYER', targetPlayerId });
    setConfirmKickId(null);
  };

  return (
    <div className="host-control-panel">
      <div className="host-control-header">
        <span className="host-control-title">
          {isFlat ? <FlatSettingsIcon size={15} /> : null}
          <span>房主控场面板</span>
        </span>
        <span className="host-control-online">
          在线 {players.filter((p) => p.connected !== false).length}/{players.length}
        </span>
      </div>

      {/* 1. 强制重开牌局控制区 */}
      {phase !== 'lobby' ? (
        <div className="host-restart-row">
          <button
            type="button"
            className={`host-restart-btn is-redeal ${
              confirmRestartMode === 'redeal' ? 'is-confirming' : ''
            }`}
            onClick={() => handleRestart('redeal')}
          >
            {isFlat ? <FlatRestartIcon size={14} /> : null}
            <span>
              {confirmRestartMode === 'redeal'
                ? '确认立即重发？'
                : '强制重开本局'}
            </span>
          </button>

          <button
            type="button"
            className={`host-restart-btn is-lobby ${
              confirmRestartMode === 'lobby' ? 'is-confirming' : ''
            }`}
            onClick={() => handleRestart('lobby')}
          >
            {isFlat ? <FlatHomeIcon size={14} /> : null}
            <span>
              {confirmRestartMode === 'lobby' ? '确认回大厅？' : '退回准备大厅'}
            </span>
          </button>
        </div>
      ) : null}

      {/* 2. 玩家在线/挂机监控与踢人列表 */}
      <div className="host-players-list">
        {players.map((p) => {
          const isSelf = p.id === selfId;
          const isOffline = p.connected === false;
          const idleMs = p.lastActiveAt ? Math.max(0, now - p.lastActiveAt) : 0;
          const isTurnAfk =
            !isOffline &&
            phase === 'playing' &&
            currentTurnPlayerId === p.id &&
            idleMs >= afkThresholdMs;

          return (
            <div
              key={p.id}
              className={`host-player-row ${
                isOffline || isTurnAfk ? 'is-alert' : ''
              }`}
            >
              <div className="host-player-meta">
                <span
                  className={`host-presence-dot ${
                    isOffline ? 'is-offline' : isTurnAfk ? 'is-afk' : 'is-online'
                  }`}
                />
                <span className="host-player-name">
                  {p.nickname}
                  {isSelf ? ' (房主)' : ''}
                </span>

                {typeof p.cardCount === 'number' && phase === 'playing' ? (
                  <span className="host-player-cards">{p.cardCount}张</span>
                ) : null}

                {isOffline ? (
                  <span className="host-status-tag is-offline">离线</span>
                ) : null}

                {isTurnAfk ? (
                  <span className="host-status-tag is-afk">
                    挂机 {Math.floor(idleMs / 1000)}s
                  </span>
                ) : null}
              </div>

              {!isSelf ? (
                <button
                  type="button"
                  className={`host-kick-btn ${
                    confirmKickId === p.id ? 'is-confirming' : ''
                  }`}
                  onClick={() => handleKick(p.id)}
                >
                  {confirmKickId === p.id ? '确认移出？' : '踢出'}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* 3. 关闭房间并退出后台进程 */}
      <div className="host-shutdown-wrap">
        <ShutdownRoomButton
          playerToken={playerToken}
          isHost={isHost}
          uiStyle={uiStyle}
          onShutdownSuccess={onShutdownSuccess}
        />
      </div>
    </div>
  );
};
