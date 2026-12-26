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
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9998,
        background: 'rgba(15, 23, 42, 0.92)',
        color: '#f8fafc',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        textAlign: 'center',
      }}
    >
      <h2 style={{ fontSize: '22px', fontWeight: 700, marginBottom: '10px' }}>
        {isKicked ? '你已被移出当前房间' : '房间已解散'}
      </h2>
      <p
        style={{
          color: '#94a3b8',
          fontSize: '14px',
          maxWidth: '360px',
          lineHeight: 1.6,
          marginBottom: isKicked && onRejoinWithFreshToken ? '20px' : '0',
        }}
      >
        {reason ||
          (isKicked
            ? '房主已将你移出本局座位，自动重连已停止。'
            : '房主已关闭房间并退出了后台服务，现在可以关闭此页面。')}
      </p>

      {isKicked && onRejoinWithFreshToken && (
        <button
          type="button"
          onClick={onRejoinWithFreshToken}
          style={{
            padding: '10px 18px',
            borderRadius: '10px',
            border: '1px solid rgba(59, 130, 246, 0.5)',
            background: '#2563eb',
            color: '#ffffff',
            fontSize: '14px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          以新身份重新进入房间
        </button>
      )}
    </div>
  );
};
