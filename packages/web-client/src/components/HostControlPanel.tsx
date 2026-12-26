import React, { useEffect, useState } from 'react';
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
  onDispatchAction,
  onShutdownSuccess,
  afkThresholdMs = 30_000,
}) => {
  const [now, setNow] = useState(() => Date.now());
  const [confirmRestartMode, setConfirmRestartMode] = useState<
    'redeal' | 'lobby' | null
  >(null);
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);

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
    <div
      style={{
        padding: '12px',
        borderRadius: '12px',
        background: 'rgba(15, 23, 42, 0.78)',
        border: '1px solid rgba(148, 163, 184, 0.22)',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '13px',
          fontWeight: 700,
          color: '#e2e8f0',
        }}
      >
        <span>房主控场面板</span>
        <span style={{ fontSize: '11px', fontWeight: 400, color: '#94a3b8' }}>
          在线 {players.filter((p) => p.connected !== false).length}/{players.length}
        </span>
      </div>

      {/* 1. 强制重开牌局控制区 */}
      {phase !== 'lobby' && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => handleRestart('redeal')}
            style={{
              flex: 1,
              minWidth: '110px',
              padding: '7px 10px',
              borderRadius: '8px',
              border: '1px solid rgba(245, 158, 11, 0.5)',
              background:
                confirmRestartMode === 'redeal'
                  ? '#d97706'
                  : 'rgba(245, 158, 11, 0.15)',
              color: confirmRestartMode === 'redeal' ? '#ffffff' : '#fcd34d',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {confirmRestartMode === 'redeal'
              ? '确认立即重发？'
              : '强制重开本局'}
          </button>

          <button
            type="button"
            onClick={() => handleRestart('lobby')}
            style={{
              flex: 1,
              minWidth: '110px',
              padding: '7px 10px',
              borderRadius: '8px',
              border: '1px solid rgba(148, 163, 184, 0.35)',
              background:
                confirmRestartMode === 'lobby'
                  ? '#475569'
                  : 'rgba(148, 163, 184, 0.12)',
              color: '#e2e8f0',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {confirmRestartMode === 'lobby' ? '确认回大厅？' : '退回准备大厅'}
          </button>
        </div>
      )}

      {/* 2. 玩家在线/挂机监控与踢人列表 */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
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
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '6px 8px',
                borderRadius: '8px',
                background:
                  isOffline || isTurnAfk
                    ? 'rgba(239, 68, 68, 0.13)'
                    : 'rgba(30, 41, 59, 0.65)',
                fontSize: '12px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  minWidth: 0,
                  flexWrap: 'wrap',
                }}
              >
                <span
                  style={{
                    width: '7px',
                    height: '7px',
                    borderRadius: '50%',
                    flexShrink: 0,
                    background: isOffline
                      ? '#ef4444'
                      : isTurnAfk
                        ? '#f59e0b'
                        : '#22c55e',
                  }}
                />
                <span
                  style={{
                    color: '#f1f5f9',
                    fontWeight: 500,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {p.nickname}
                  {isSelf ? ' (房主)' : ''}
                </span>

                {typeof p.cardCount === 'number' && phase === 'playing' && (
                  <span style={{ color: '#94a3b8', fontSize: '11px' }}>
                    {p.cardCount}张
                  </span>
                )}

                {isOffline && (
                  <span
                    style={{
                      padding: '1px 5px',
                      borderRadius: '4px',
                      background: 'rgba(239, 68, 68, 0.25)',
                      color: '#fca5a5',
                      fontSize: '11px',
                    }}
                  >
                    离线
                  </span>
                )}

                {isTurnAfk && (
                  <span
                    style={{
                      padding: '1px 5px',
                      borderRadius: '4px',
                      background: 'rgba(245, 158, 11, 0.25)',
                      color: '#fcd34d',
                      fontSize: '11px',
                    }}
                  >
                    挂机 {Math.floor(idleMs / 1000)}s
                  </span>
                )}
              </div>

              {!isSelf && (
                <button
                  type="button"
                  onClick={() => handleKick(p.id)}
                  style={{
                    flexShrink: 0,
                    padding: '3px 8px',
                    borderRadius: '6px',
                    border: '1px solid rgba(239, 68, 68, 0.45)',
                    background:
                      confirmKickId === p.id
                        ? '#dc2626'
                        : 'rgba(239, 68, 68, 0.14)',
                    color: confirmKickId === p.id ? '#ffffff' : '#fca5a5',
                    fontSize: '11px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {confirmKickId === p.id ? '确认移出？' : '踢出'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* 3. 关闭房间并退出后台进程 */}
      <div
        style={{
          paddingTop: '10px',
          borderTop: '1px solid rgba(148, 163, 184, 0.16)',
        }}
      >
        <ShutdownRoomButton
          playerToken={playerToken}
          isHost={isHost}
          onShutdownSuccess={onShutdownSuccess}
        />
      </div>
    </div>
  );
};
