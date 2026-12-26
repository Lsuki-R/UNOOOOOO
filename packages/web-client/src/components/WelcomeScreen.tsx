// packages/web-client/src/components/WelcomeScreen.tsx
import React, { useState } from 'react';
import { AVATAR_CHOICES } from '../utils/cardHelpers';
import { soundFX } from '../utils/sound';

interface WelcomeScreenProps {
  initialNickname: string;
  initialAvatar: string;
  connectionStatus: 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED';
  errorText: string | null;
  onSubmit: (nickname: string, avatar: string) => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  initialNickname,
  initialAvatar,
  connectionStatus,
  errorText,
  onSubmit,
}) => {
  const [nickname, setNickname] = useState(initialNickname);
  const [avatar, setAvatar] = useState(initialAvatar || AVATAR_CHOICES[0]);

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    soundFX.unlock();
    const clean = nickname.trim() || `牌友${Math.floor(Math.random() * 90 + 10)}`;
    onSubmit(clean, avatar);
  };

  return (
    <div className="welcome-screen">
      <form className="welcome-card glass-panel" onSubmit={handleJoin}>
        <div className="welcome-brand">
          <span className="welcome-logo-badge">UNO</span>
          <div>
            <h1>UNO Party 联机牌桌</h1>
            <p>免注册入座 · 局域网热点 &amp; 公网远程互通</p>
          </div>
        </div>

        <div className="form-section">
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
          {connectionStatus === 'CONNECTING' ? '正在连接主机...' : '🎴 立即入座房间'}
        </button>
      </form>
    </div>
  );
};
