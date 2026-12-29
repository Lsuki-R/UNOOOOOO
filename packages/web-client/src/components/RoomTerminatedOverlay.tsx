import React from 'react';

export interface RoomTerminatedOverlayProps {
  mode: 'closed' | 'kicked' | null;
  reason?: string;
  /** 被踢玩家点击「更换新身份重新加入」时触发 */
  onRejoinWithFreshToken?: () => void;
}

export const RoomTerminatedOverlay: React.FC<RoomTerminatedOverlayProps> = ({
  mode,
  reason,
  onRejoinWithFreshToken,
}) => {
  if (!mode) return null;

  const isKicked = mode === 'kicked';

  return (
    <div className="terminated-overlay">
      <h2>{isKicked ? '你已被移出当前房间' : '房间已解散'}</h2>
      <p>
        {reason ||
          (isKicked
            ? '房主已将你移出本局座位，自动重连已停止。'
            : '房主已关闭房间并退出了后台服务，现在可以关闭此页面。')}
      </p>

      {isKicked && onRejoinWithFreshToken ? (
        <button
          type="button"
          className="primary-btn"
          onClick={onRejoinWithFreshToken}
        >
          以新身份重新进入房间
        </button>
      ) : null}
    </div>
  );
};
