// packages/web-client/src/components/WelcomeScreen.tsx
import React, { useState } from 'react';
import { UiStyleMode } from '../utils/appearanceTheme';
import { AVATAR_CHOICES } from '../utils/cardHelpers';
import { soundFX } from '../utils/sound';
import { FlatBookIcon, FlatPaletteIcon } from './FlatIcons';

interface WelcomeScreenProps {
  initialNickname: string;
  initialAvatar: string;
  connectionStatus: 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED';
  errorText: string | null;
  uiStyle: UiStyleMode;
  onOpenRulebook: () => void;
  onOpenAppearance: () => void;
  onSubmit: (nickname: string, avatar: string) => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  initialNickname,
  initialAvatar,
  connectionStatus,
  errorText,
  uiStyle,
  onOpenRulebook,
  onOpenAppearance,
  onSubmit,
}) => {
  const [nickname, setNickname] = useState(initialNickname);
  const [avatar, setAvatar] = useState(initialAvatar || AVATAR_CHOICES[0]);
  const isFlat = uiStyle === 'flat';

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    soundFX.unlock();
    const clean = nickname.trim() || `牌友${Math.floor(Math.random() * 90 + 10)}`;
    onSubmit(clean, avatar);
  };

  return (
    <div className="welcome-screen">
      <form className="welcome-card glass-panel" onSubmit={handleJoin}>
        <div className="welcome-header-row">
          <div className="welcome-brand">
            <span className="welcome-logo-badge">UNO</span>
            <div>
              <h1>UNO Party 联机牌桌</h1>
              <p>免注册入座 · 局域网热点 &amp; 公网远程互通</p>
            </div>
          </div>

          <div className="welcome-quick-tools">
            <button
              type="button"
              className="icon-btn inline-icon-btn"
              onClick={onOpenRulebook}
              title="查看全模式规则说明书"
            >
              {isFlat ? <FlatBookIcon size={15} /> : null}
              <span>{isFlat ? '规则' : '📖 规则'}</span>
            </button>
            <button
              type="button"
              className="icon-btn inline-icon-btn"
              onClick={onOpenAppearance}
              title="切换界面风格与房间颜色"
            >
              {isFlat ? <FlatPaletteIcon size={15} /> : null}
              <span>{isFlat ? '外观' : '🎨 外观'}</span>
            </button>
          </div>
        </div>

        <div className="welcome-body-grid">
          <div className="form-section welcome-avatar-section">
            <label className="form-label">选择你的牌桌头像</label>
            <div className="avatar-grid">
              {AVATAR_CHOICES.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={`avatar-option ${avatar === item ? 'is-active' : ''}`}
                  onClick={() => setAvatar(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div className="welcome-submit-col">
            <div className="form-section">
              <label className="form-label" htmlFor="nickname-input">
                你的昵称
              </label>
              <input
                id="nickname-input"
                type="text"
                className="text-input"
                maxLength={14}
                placeholder="输入昵称（如：阿明）"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                autoFocus
              />
            </div>

            {errorText ? <div className="error-banner">{errorText}</div> : null}

            <button
              type="submit"
              className="primary-btn primary-btn--large"
              disabled={connectionStatus === 'CONNECTING'}
            >
              {connectionStatus === 'CONNECTING'
                ? '正在连接主机...'
                : isFlat
                  ? '立即入座房间'
                  : '🎴 立即入座房间'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
