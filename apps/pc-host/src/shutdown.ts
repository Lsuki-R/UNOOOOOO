import type { IncomingMessage, ServerResponse, Server as HttpServer } from 'node:http';
import { execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { WebSocket, WebSocketServer } from 'ws';

export interface ShutdownDeps {
  httpServer: HttpServer;
  wss: WebSocketServer;
  /** 获取当前 cloudflared 子进程（未开启穿透时返回 null） */
  getTunnelProcess?: () => ChildProcess | null;
  /** 校验传入的 playerToken 是否属于当前房间房主 */
  isHostToken: (token: string | undefined) => boolean;
  /** 当前房间是否尚未有任何玩家入座 */
  isRoomEmpty?: () => boolean;
  /** 停止局域网 UDP 房间广播器（关服退出前调用） */
  stopLanBroadcaster?: () => void;
  /** 停止服务端 AI / 超时托管守护定时器 */
  stopAutomationGuard?: () => void;
}

function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 16 * 1024) {
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export function killTunnelSafely(proc: ChildProcess | null | undefined): void {
  if (!proc || proc.killed) return;
  try {
    if (process.platform === 'win32' && proc.pid) {
      // Windows 下强制清理子进程树，防止残留 cloudflared.exe 占用后台
      execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], () => {});
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // 忽略已退出进程的异常
  }
}

export function createShutdownHandler(deps: ShutdownDeps) {
  let shuttingDown = false;

  return async function handleShutdownRequest(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> {
    if (shuttingDown) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, message: '服务正在关闭中' }));
      return;
    }

    const body = await readJsonBody(req);
    const headerToken = req.headers['x-player-token'];
    const token =
      (typeof body.playerToken === 'string' ? body.playerToken : undefined) ??
      (typeof headerToken === 'string' ? headerToken : undefined);

    const isLocalEmptyHost =
      isLoopbackAddress(req.socket.remoteAddress) &&
      (deps.isRoomEmpty ? deps.isRoomEmpty() : false);

    if (!deps.isHostToken(token) && !isLocalEmptyHost) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: '仅房主可关闭房间与后台服务' }));
      return;
    }

    shuttingDown = true;

    // 1. 立即响应 HTTP 请求，确保房主前端顺畅切入已关服界面
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, message: '房间已关闭，后台服务即将退出' }));

    // 2. 向全体客户端广播关房消息并主动以 1000 状态码关闭 WebSocket，阻止前端无限重连
    const closeNotice = JSON.stringify({
      type: 'ROOM_CLOSED',
      reason: '房主已关闭房间并退出服务',
    });

    deps.wss.clients.forEach((client: WebSocket) => {
      try {
        if (client.readyState === 1) {
          client.send(closeNotice);
        }
        client.close(1000, 'HOST_SHUTDOWN');
      } catch {
        // 忽略单个客户端断连错误
      }
    });

    // 3. 停止局域网 UDP 自动发现广播与 AI 守护定时器，并终止 Cloudflare Tunnel 穿透进程
    try {
      deps.stopAutomationGuard?.();
    } catch {
      // 忽略自动托管守护关闭异常
    }
    try {
      deps.stopLanBroadcaster?.();
    } catch {
      // 忽略广播器关闭异常
    }
    killTunnelSafely(deps.getTunnelProcess?.());

    // 4. 留出短暂缓冲供消息刷出网卡后关闭服务并退出进程
    console.log('\n[pc-host] 已收到房主关房指令，正在释放端口并退出进程...');
    setTimeout(() => {
      try {
        deps.wss.close();
        deps.httpServer.close(() => {
          process.exit(0);
        });
      } catch {
        process.exit(0);
      }
      setTimeout(() => process.exit(0), 500).unref();
    }, 250);
  };
}
