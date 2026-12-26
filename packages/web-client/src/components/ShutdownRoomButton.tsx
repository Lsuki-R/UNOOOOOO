import React, { useEffect, useState } from 'react';

export interface ShutdownRoomButtonProps {
  playerToken: string;
  isHost: boolean;
  /** 关服请求成功后的回调（用于立即停用前端 WebSocket 自动重连） */
  onShutdownSuccess?: () => void;
}

export const ShutdownRoomButton: React.FC<ShutdownRoomButtonProps> = ({
  playerToken,
  isHost,
  onShutdownSuccess,
}) => {
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [closed, setClosed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          background: 'rgba(15, 23, 42, 0.94)',
          color: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          textAlign: 'center',
        }}
      >
        <h2 style={{ fontSize: '22px', fontWeight: 700, marginBottom: '12px' }}>
          房间与后台服务已安全关闭
        </h2>
        <p
          style={{
            color: '#94a3b8',
            fontSize: '14px',
            maxWidth: '380px',
            lineHeight: 1.6,
          }}
        >
          本机 Node.js 房间服务及穿透进程已退出，现在可以直接关闭此浏览器标签页。
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <button
          type="button"
          disabled={loading}
          onClick={handleClick}
          style={{
            flex: 1,
            padding: '8px 12px',
            borderRadius: '8px',
            border: confirming
              ? '1px solid #ef4444'
              : '1px solid rgba(239, 68, 68, 0.45)',
            background: confirming ? '#dc2626' : 'rgba(220, 38, 38, 0.14)',
            color: confirming ? '#ffffff' : '#fca5a5',
            fontWeight: 600,
            fontSize: '12px',
            cursor: loading ? 'not-allowed' : 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          {loading
            ? '正在关闭服务...'
            : confirming
              ? '确认关闭房间并退出进程？'
              : '关闭房间并退出服务'}
        </button>

        {confirming && !loading && (
          <button
            type="button"
            onClick={() => setConfirming(false)}
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              background: 'transparent',
              color: '#cbd5e1',
              fontSize: '12px',
              cursor: 'pointer',
            }}
          >
            取消
          </button>
        )}
      </div>

      {errorMsg && (
        <span style={{ color: '#f87171', fontSize: '12px' }}>{errorMsg}</span>
      )}
    </div>
  );
};
