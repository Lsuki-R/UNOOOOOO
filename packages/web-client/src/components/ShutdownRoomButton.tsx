import React, { useEffect, useState } from 'react';
import { UiStyleMode } from '../utils/appearanceTheme';
import { FlatPowerIcon } from './FlatIcons';

export interface ShutdownRoomButtonProps {
  playerToken: string;
  isHost: boolean;
  uiStyle?: UiStyleMode;
  /** 关服请求成功后的回调（用于立即停用前端 WebSocket 自动重连） */
  onShutdownSuccess?: () => void;
}

export const ShutdownRoomButton: React.FC<ShutdownRoomButtonProps> = ({
  playerToken,
  isHost,
  uiStyle = 'original',
  onShutdownSuccess,
}) => {
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [closed, setClosed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const isFlat = uiStyle === 'flat';

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  if (!isHost) return null;

  const handleClick = async () => {
    setErrorMsg(null);
    if (!confirming) {
      setConfirming(true);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/host/shutdown', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerToken }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        throw new Error(data.error || '关闭房间失败');
      }

      onShutdownSuccess?.();
      setClosed(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '网络请求失败');
      setConfirming(false);
    } finally {
      setLoading(false);
    }
  };

  if (closed) {
    return (
      <div className="terminated-overlay">
        <h2>房间与后台服务已安全关闭</h2>
        <p>
          本机房间服务及穿透进程已退出，现在可以直接关闭此浏览器标签页。
        </p>
      </div>
    );
  }

  return (
    <div className="shutdown-room-box">
      <div className="shutdown-room-row">
        <button
          type="button"
          disabled={loading}
          onClick={handleClick}
          className={`shutdown-room-btn ${confirming ? 'is-confirming' : ''}`}
        >
          {isFlat ? <FlatPowerIcon size={14} /> : null}
          <span>
            {loading
              ? '正在关闭服务...'
              : confirming
                ? '确认关闭房间并退出进程？'
                : '关闭房间并退出服务'}
          </span>
        </button>

        {confirming && !loading ? (
          <button
            type="button"
            className="shutdown-cancel-btn"
            onClick={() => setConfirming(false)}
          >
            取消
          </button>
        ) : null}
      </div>

      {errorMsg ? <span className="shutdown-error-msg">{errorMsg}</span> : null}
    </div>
  );
};
