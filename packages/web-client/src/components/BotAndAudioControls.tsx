import React, { useState } from 'react';
import { UiStyleMode } from '../utils/appearanceTheme';
import { unoSfx } from '../utils/soundEffects';
import {
  FlatBotIcon,
  FlatCloseIcon,
  FlatPlusIcon,
  FlatVolumeOffIcon,
  FlatVolumeOnIcon,
} from './FlatIcons';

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
  uiStyle?: UiStyleMode;
  soundMuted?: boolean;
  onToggleSound?: () => void;
  onAddBot: (difficulty?: 'normal' | 'aggressive') => void;
  onRemoveBot: (botPlayerId: string) => void;
  onToggleSelfHosting: (hosted: boolean) => void;
  onToggleAutoHostAfk?: (enabled: boolean) => void;
}

/**
 * 一体化工具栏组件：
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
  uiStyle = 'original',
  soundMuted,
  onToggleSound,
  onAddBot,
  onRemoveBot,
  onToggleSelfHosting,
  onToggleAutoHostAfk,
}) => {
  const [localMuted, setLocalMuted] = useState(() => unoSfx.isMuted());
  const isFlat = uiStyle === 'flat';
  const muted = typeof soundMuted === 'boolean' ? soundMuted : localMuted;

  const bots = players.filter((p) => p.isBot);
  const canAddMoreBots = isHost && phase === 'lobby' && players.length < maxPlayers;

  const handleToggleSound = () => {
    if (onToggleSound) {
      onToggleSound();
      return;
    }
    const nextMuted = unoSfx.toggleMute();
    setLocalMuted(nextMuted);
    if (!nextMuted) {
      unoSfx.play('tap');
    }
  };

  return (
    <div className="bot-audio-panel">
      {/* 顶部通用快捷开关行：音效 + 本人托管 */}
      <div className="bot-audio-top-row">
        <button
          type="button"
          className={`bot-ctrl-btn ${muted ? 'is-muted' : 'is-sound-on'}`}
          onClick={handleToggleSound}
        >
          {isFlat ? (
            muted ? (
              <FlatVolumeOffIcon size={14} />
            ) : (
              <FlatVolumeOnIcon size={14} />
            )
          ) : null}
          <span>
            {isFlat
              ? muted
                ? '音效已静音'
                : '音效已开启'
              : muted
                ? '🔇 音效已静音'
                : '🔊 音效已开启'}
          </span>
        </button>

        {phase === 'playing' ? (
          <button
            type="button"
            className={`bot-ctrl-btn ${selfIsHosted ? 'is-hosted-on' : ''}`}
            onClick={() => {
              unoSfx.play('tap');
              onToggleSelfHosting(!selfIsHosted);
            }}
          >
            {isFlat ? <FlatBotIcon size={14} /> : null}
            <span>
              {isFlat
                ? selfIsHosted
                  ? '托管代打中（点击恢复）'
                  : '开启临时托管'
                : selfIsHosted
                  ? '🤖 托管代打中（点击恢复手打）'
                  : '🤖 开启临时托管'}
            </span>
          </button>
        ) : null}

        {isHost && onToggleAutoHostAfk ? (
          <label className="bot-afk-toggle">
            <input
              type="checkbox"
              checked={autoHostAfkEnabled}
              onChange={(e) => onToggleAutoHostAfk(e.target.checked)}
            />
            <span>断线/30s超时自动代打</span>
          </label>
        ) : null}
      </div>

      {/* 房主大厅 AI 机器人补位控制行 */}
      {isHost && phase === 'lobby' ? (
        <div className="bot-lobby-row">
          <button
            type="button"
            disabled={!canAddMoreBots}
            className="bot-add-btn is-normal"
            onClick={() => {
              unoSfx.play('tap');
              onAddBot('normal');
            }}
          >
            {isFlat ? <FlatPlusIcon size={13} /> : null}
            <span>
              {isFlat ? '' : '+ '}添加 AI 陪练 ({players.length}/{maxPlayers})
            </span>
          </button>

          <button
            type="button"
            disabled={!canAddMoreBots}
            className="bot-add-btn is-aggressive"
            onClick={() => {
              unoSfx.play('tap');
              onAddBot('aggressive');
            }}
          >
            {isFlat ? <FlatPlusIcon size={13} /> : null}
            <span>{isFlat ? '' : '+ '}添加激进型 AI</span>
          </button>

          {bots.map((bot) => (
            <span key={bot.id} className="bot-seat-tag">
              {isFlat ? <FlatBotIcon size={13} /> : null}
              <span>{isFlat ? bot.nickname : `🤖 ${bot.nickname}`}</span>
              <button
                type="button"
                className="bot-remove-icon-btn"
                onClick={() => onRemoveBot(bot.id)}
                title="移除此机器人"
              >
                {isFlat ? <FlatCloseIcon size={12} /> : '×'}
              </button>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
};
