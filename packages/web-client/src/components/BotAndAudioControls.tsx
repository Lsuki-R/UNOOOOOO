import React, { useState } from 'react';
import { unoSfx } from '../utils/soundEffects';

export interface BotSeatSummary {
  id: string;
  nickname: string;
  isBot?: boolean;
  isHosted?: boolean;
}

export interface BotAndAudioControlsProps {
  isHost: boolean;
  phase: 'lobby' | 'playing' | 'finished' | string;
  selfIsHosted?: boolean;
  autoHostAfkEnabled?: boolean;
  players: BotSeatSummary[];
  maxPlayers?: number;
  onAddBot: (difficulty?: 'normal' | 'aggressive') => void;
  onRemoveBot: (botPlayerId: string) => void;
  onToggleSelfHosting: (hosted: boolean) => void;
  onToggleAutoHostAfk?: (enabled: boolean) => void;
}

/**
 * 阶段四一体化工具栏组件：
 * - 所有玩家可用：「音效开关」+「个人临时托管代打」开关
 * - 房主专属（准备大厅一键补位）：「+ 添加 AI 机器人」、「移除 AI」、「超时自动托管」开关
 */
export const BotAndAudioControls: React.FC<BotAndAudioControlsProps> = ({
  isHost,
  phase,
  selfIsHosted = false,
  autoHostAfkEnabled = true,
  players,
  maxPlayers = 8,
  onAddBot,
  onRemoveBot,
  onToggleSelfHosting,
  onToggleAutoHostAfk,
}) => {
  const [muted, setMuted] = useState(() => unoSfx.isMuted());

  const bots = players.filter((p) => p.isBot);
  const canAddMoreBots = isHost && phase === 'lobby' && players.length < maxPlayers;

  const handleToggleSound = () => {
    const nextMuted = unoSfx.toggleMute();
    setMuted(nextMuted);
    if (!nextMuted) {
      unoSfx.play('tap');
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        padding: '10px 12px',
        borderRadius: '12px',
        background: 'rgba(15, 23, 42, 0.72)',
        border: '1px solid rgba(148, 163, 184, 0.2)',
      }}
    >
      {/* 顶部通用快捷开关行：音效 + 本人托管 */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '8px',
        }}
      >
        <button
          type="button"
          onClick={handleToggleSound}
          style={{
            padding: '6px 11px',
            borderRadius: '8px',
            border: '1px solid rgba(148, 163, 184, 0.3)',
            background: muted ? 'rgba(51, 65, 85, 0.5)' : 'rgba(14, 165, 233, 0.18)',
            color: muted ? '#94a3b8' : '#7dd3fc',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {muted ? '🔇 音效已静音' : '🔊 音效已开启'}
        </button>

        {phase === 'playing' && (
          <button
            type="button"
            onClick={() => {
              unoSfx.play('tap');
              onToggleSelfHosting(!selfIsHosted);
            }}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: selfIsHosted
                ? '1px solid rgba(245, 158, 11, 0.65)'
                : '1px solid rgba(148, 163, 184, 0.3)',
              background: selfIsHosted
                ? 'rgba(245, 158, 11, 0.25)'
                : 'rgba(30, 41, 59, 0.75)',
              color: selfIsHosted ? '#fde68a' : '#cbd5e1',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {selfIsHosted ? '🤖 托管代打中（点击恢复手打）' : '🤖 开启临时托管'}
          </button>
        )}

        {isHost && onToggleAutoHostAfk && (
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '12px',
              color: '#cbd5e1',
              cursor: 'pointer',
              marginLeft: 'auto',
            }}
          >
            <input
              type="checkbox"
              checked={autoHostAfkEnabled}
              onChange={(e) => onToggleAutoHostAfk(e.target.checked)}
            />
            <span>断线/30s超时自动代打</span>
          </label>
        )}
      </div>

      {/* 房主大厅 AI 机器人补位控制行 */}
      {isHost && phase === 'lobby' && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '8px',
            paddingTop: '6px',
            borderTop: '1px solid rgba(148, 163, 184, 0.14)',
          }}
        >
          <button
            type="button"
            disabled={!canAddMoreBots}
            onClick={() => {
              unoSfx.play('tap');
              onAddBot('normal');
            }}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(139, 92, 246, 0.5)',
              background: canAddMoreBots
                ? 'rgba(124, 58, 237, 0.25)'
                : 'rgba(51, 65, 85, 0.35)',
              color: canAddMoreBots ? '#ddd6fe' : '#64748b',
              fontSize: '12px',
              fontWeight: 600,
              cursor: canAddMoreBots ? 'pointer' : 'not-allowed',
            }}
          >
            + 添加 AI 陪练 ({players.length}/{maxPlayers})
          </button>

          <button
            type="button"
            disabled={!canAddMoreBots}
            onClick={() => {
              unoSfx.play('tap');
              onAddBot('aggressive');
            }}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(236, 72, 153, 0.45)',
              background: canAddMoreBots
                ? 'rgba(219, 39, 119, 0.2)'
                : 'rgba(51, 65, 85, 0.35)',
              color: canAddMoreBots ? '#fbcfe8' : '#64748b',
              fontSize: '12px',
              fontWeight: 600,
              cursor: canAddMoreBots ? 'pointer' : 'not-allowed',
            }}
          >
            + 添加激进型 AI
          </button>

          {bots.map((bot) => (
            <span
              key={bot.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '3px 8px',
                borderRadius: '999px',
                background: 'rgba(139, 92, 246, 0.16)',
                border: '1px solid rgba(139, 92, 246, 0.35)',
                color: '#e9d5ff',
                fontSize: '11px',
              }}
            >
              <span>🤖 {bot.nickname}</span>
              <button
                type="button"
                onClick={() => onRemoveBot(bot.id)}
                title="移除此机器人"
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: '#fca5a5',
                  cursor: 'pointer',
                  fontWeight: 700,
                  padding: '0 2px',
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
