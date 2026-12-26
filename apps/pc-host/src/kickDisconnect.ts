import type { WebSocket } from 'ws';

export interface KickDisconnectOptions {
  targetPlayerId: string;
  /** 获取绑定到该 playerId 的所有活跃 WebSocket 连接 */
  getSocketsByPlayerId: (playerId: string) => Iterable<WebSocket>;
  /** 清理服务端维护的 playerToken -> playerId 映射表 */
  revokePlayerTokens?: (playerId: string) => void;
  reason?: string;
}

/**
 * 在引擎成功执行 HOST_KICK_PLAYER 后调用：
 * 吊销被踢玩家的认证令牌并主动通知、断开其所有 WebSocket 连接。
 */
export function disconnectKickedPlayer(options: KickDisconnectOptions): void {
  const {
    targetPlayerId,
    getSocketsByPlayerId,
    revokePlayerTokens,
    reason = '你已被房主移出房间',
  } = options;

  revokePlayerTokens?.(targetPlayerId);

  const payload = JSON.stringify({
    type: 'PLAYER_KICKED',
    reason,
  });

  for (const sock of getSocketsByPlayerId(targetPlayerId)) {
    try {
      if (sock.readyState === 1) {
        sock.send(payload);
      }
      sock.close(1000, 'KICKED_BY_HOST');
    } catch {
      // 忽略单个连接关闭异常
    }
  }
}
