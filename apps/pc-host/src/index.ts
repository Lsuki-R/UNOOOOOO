// apps/pc-host/src/index.ts
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  ClassicMod,
  ClientToHostMessage,
  GameAction,
  getModById,
  HostNetworkInfo,
  HostToClientMessage,
  listModSummaries,
  UnoEngine,
} from '@uno-party/game-core';
import { generateTerminalQr, ScannedNetwork, scanLocalNetwork } from './network.js';
import { disconnectKickedPlayer } from './kickDisconnect.js';
import { startLanRoomBroadcaster } from './lanDiscovery.js';
import { createShutdownHandler } from './shutdown.js';
import { CloudflareTunnelManager } from './tunnel.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function resolveWebDistDir(): string {
  const candidates = [
    path.resolve(__dirname, '../../../packages/web-client/dist'),
    path.resolve(__dirname, '../../packages/web-client/dist'),
    path.resolve(process.cwd(), 'packages/web-client/dist'),
    path.resolve(process.cwd(), '../../packages/web-client/dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return candidates[0];
}

function loadWebManifest(webDistDir: string): { json: string; bundleHash: string } {
  try {
    const raw = fs.readFileSync(path.join(webDistDir, 'manifest.json'), 'utf-8');
    const parsed = JSON.parse(raw) as { bundleHash?: unknown };
    return {
      json: raw,
      bundleHash: typeof parsed.bundleHash === 'string' ? parsed.bundleHash : 'dev',
    };
  } catch {
    const fallback = {
      app: 'uno-party',
      bundleHash: 'dev',
      supportedMods: ['classic', 'flip', 'no-mercy', 'collab-starlight'],
      builtAt: new Date(0).toISOString(),
    };
    return { json: JSON.stringify(fallback), bundleHash: 'dev' };
  }
}

interface ClientSession {
  ws: WebSocket;
  playerId: string | null;
  playerToken: string | null;
  isLoopback: boolean;
}

async function main() {
  const args = process.argv.slice(2);
  const autoTunnel = args.includes('--tunnel');
  const portArgIdx = args.indexOf('--port');
  const preferredPort =
    portArgIdx !== -1 && args[portArgIdx + 1]
      ? Number(args[portArgIdx + 1])
      : Number(process.env.PORT || 8080);

  const webDistDir = resolveWebDistDir();
  const webManifest = loadWebManifest(webDistDir);
  const engine = new UnoEngine(ClassicMod);
  const sessions = new Set<ClientSession>();
  /** 服务端维护的 playerToken -> playerId 绑定表（被踢/离开时吊销） */
  const tokenToPlayerId = new Map<string, string>();

  let activePort = preferredPort;
  let scannedNet: ScannedNetwork = { lanEndpoints: [], ipv6Urls: [] };
  let automationTimer: NodeJS.Timeout | null = null;
  let lanBroadcaster: { stop: () => void } | null = null;

  const tunnelManager = new CloudflareTunnelManager(() => {
    broadcastHostInfo();
  });

  function isHostToken(token: string | undefined): boolean {
    if (!token) return false;
    const authState = engine.getAuthoritativeState();
    const boundPlayerId = tokenToPlayerId.get(token);
    const player =
      (boundPlayerId
        ? authState.players.find((p) => p.id === boundPlayerId)
        : undefined) ?? authState.players.find((p) => p.playerToken === token);
    return Boolean(player?.isHost);
  }

  function isRoomEmpty(): boolean {
    return engine.getAuthoritativeState().players.length === 0;
  }

  function buildHostInfo(): HostNetworkInfo {
    const state = engine.getAuthoritativeState();
    const tunnel = tunnelManager.getSnapshot();
    return {
      port: activePort,
      roomId: state.roomId,
      modId: state.modId,
      modName: state.modName,
      modVersion: state.modVersion,
      requiredAssets: state.requiredAssets,
      phase: state.phase,
      playerCount: state.players.length,
      lanEndpoints: scannedNet.lanEndpoints,
      ipv6Urls: scannedNet.ipv6Urls,
      tunnelStatus: tunnel.status,
      tunnelUrl: tunnel.url,
      tunnelQrSvg: tunnel.qrSvg,
      tunnelError: tunnel.error,
      availableMods: listModSummaries(),
    };
  }

  function sendJson(ws: WebSocket, msg: HostToClientMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  /**
   * 【防作弊红线】严禁广播 getAuthoritativeState()！
   * 必须针对每个客户端绑定的 playerId 单独调用 getPlayerView(playerId) 点对点发送。
   */
  function broadcastViewsAndScheduleBots(): void {
    for (const session of sessions) {
      if (session.playerId) {
        const safeView = engine.getPlayerView(session.playerId);
        sendJson(session.ws, { type: 'VIEW_UPDATE', view: safeView });
      }
    }
  }

  function broadcastHostInfo(): void {
    const info = buildHostInfo();
    for (const session of sessions) {
      sendJson(session.ws, { type: 'HOST_INFO_UPDATE', hostInfo: info });
    }
  }

  // ---------------- HTTP Server (Static Web UI + /api/host-info) ----------------
  let handleShutdownRequest: ReturnType<typeof createShutdownHandler> | null = null;

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    // CORS headers for dev mode & Android hybrid WebView asset checks
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Player-Token');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === '/api/host/shutdown') {
      if (req.method !== 'POST') {
        res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '请使用 POST 请求关房接口' }));
        return;
      }
      if (!handleShutdownRequest) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '关房服务尚未就绪' }));
        return;
      }
      void handleShutdownRequest(req, res);
      return;
    }

    if (pathname === '/api/manifest') {
      if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '请使用 GET 请求资源清单' }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(webManifest.json);
      return;
    }

    if (pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, roomId: engine.getAuthoritativeState().roomId }));
      return;
    }

    if (pathname === '/api/host-info') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(buildHostInfo()));
      return;
    }

    // Serve static files from packages/web-client/dist
    let targetPath = path.resolve(
      webDistDir,
      pathname === '/' ? 'index.html' : `.${pathname}`
    );

    if (!targetPath.startsWith(webDistDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
      const spaIndex = path.join(webDistDir, 'index.html');
      if (fs.existsSync(spaIndex)) {
        targetPath = spaIndex;
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(
          '前端静态产物尚未构建。请先在项目根目录运行 `pnpm build` 或使用 `pnpm dev:web` 启动开发前端。'
        );
        return;
      }
    }

    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(targetPath).pipe(res);
  });

  // ---------------- WebSocket Authoritative Gateway (/ws) ----------------
  const wss = new WebSocketServer({ server, path: '/ws' });

  handleShutdownRequest = createShutdownHandler({
    httpServer: server,
    wss,
    getTunnelProcess: () => tunnelManager.getChildProcess(),
    isHostToken,
    isRoomEmpty,
    stopLanBroadcaster: () => lanBroadcaster?.stop(),
    stopAutomationGuard: () => {
      if (automationTimer) {
        clearInterval(automationTimer);
        automationTimer = null;
      }
    },
  });

  wss.on('connection', (ws, req) => {
    const remoteAddr = req.socket.remoteAddress ?? '';
    const isLoopback =
      remoteAddr === '127.0.0.1' ||
      remoteAddr === '::1' ||
      remoteAddr === '::ffff:127.0.0.1';

    const session: ClientSession = {
      ws,
      playerId: null,
      playerToken: null,
      isLoopback,
    };
    sessions.add(session);

    ws.on('message', (rawData) => {
      let msg: ClientToHostMessage;
      try {
        msg = JSON.parse(rawData.toString('utf8')) as ClientToHostMessage;
      } catch {
        sendJson(ws, { type: 'ACTION_ERROR', error: '无效的 JSON 消息格式' });
        return;
      }

      if (msg.type === 'PING') {
        sendJson(ws, { type: 'PONG', ts: msg.ts });
        return;
      }

      if (msg.type === 'HELLO') {
        const token = (msg.playerToken || '').trim();
        if (!token) {
          sendJson(ws, { type: 'ACTION_ERROR', error: '缺少客户端身份令牌 playerToken' });
          return;
        }

        const joinRes = engine.dispatch({
          type: 'JOIN_ROOM',
          playerToken: token,
          nickname: (msg.nickname || '牌友').slice(0, 16),
          avatar: msg.avatar,
        });

        if (!joinRes.ok || !joinRes.playerId) {
          sendJson(ws, {
            type: 'ACTION_ERROR',
            error: joinRes.error ?? '加入房间失败',
          });
          return;
        }

        // 若同一玩家开启了新标签页或切后台重连，关闭旧连接绑定
        for (const other of sessions) {
          if (other !== session && other.playerId === joinRes.playerId) {
            other.playerId = null;
            other.ws.close(4001, 'Replaced by newer connection');
          }
        }

        session.playerId = joinRes.playerId;
        session.playerToken = token;
        tokenToPlayerId.set(token, joinRes.playerId);

        // 连接建立/重连即同步在线状态与最近活跃时间
        engine.dispatch({
          type: 'SYNC_PLAYER_PRESENCE',
          playerId: joinRes.playerId,
          connected: true,
          timestamp: Date.now(),
        });

        sendJson(ws, {
          type: 'WELCOME',
          playerId: joinRes.playerId,
          hostInfo: buildHostInfo(),
        });
        broadcastHostInfo();
        broadcastViewsAndScheduleBots();
        return;
      }

      if (!session.playerId) {
        sendJson(ws, { type: 'ACTION_ERROR', error: '请先发送 HELLO 完成入座握手' });
        return;
      }

      if (msg.type === 'HOST_CONTROL') {
        const authPlayer = engine
          .getAuthoritativeState()
          .players.find((p) => p.id === session.playerId);

        if (!authPlayer?.isHost && !session.isLoopback) {
          sendJson(ws, { type: 'ACTION_ERROR', error: '仅房主可执行主机管理指令' });
          return;
        }

        const ctrl = msg.control;
        if (ctrl.command === 'ADD_BOT') {
          const botRes = engine.dispatch({
            type: 'ADD_BOT',
            // 本机 loopback 调试通道沿用既有特权；模型内仍校验房主动作身份
            actorId: engine.getAuthoritativeState().hostId ?? session.playerId,
            difficulty: 'normal',
          });
          if (!botRes.ok) {
            sendJson(ws, { type: 'ACTION_ERROR', error: botRes.error ?? '添加机器人失败' });
            return;
          }
          broadcastHostInfo();
          broadcastViewsAndScheduleBots();
          return;
        }

        if (ctrl.command === 'SWITCH_MOD') {
          const targetMod = getModById(ctrl.modId);
          if (!targetMod) {
            sendJson(ws, { type: 'ACTION_ERROR', error: '该玩法模组尚未解锁或不存在' });
            return;
          }
          const swRes = engine.switchMod(targetMod);
          if (!swRes.ok) {
            sendJson(ws, { type: 'ACTION_ERROR', error: swRes.error ?? '切换玩法失败' });
            return;
          }
          broadcastHostInfo();
          broadcastViewsAndScheduleBots();
          return;
        }

        if (ctrl.command === 'START_TUNNEL') {
          tunnelManager.start(activePort);
          return;
        }

        if (ctrl.command === 'STOP_TUNNEL') {
          tunnelManager.stop();
          return;
        }
        return;
      }

      if (msg.type === 'ACTION') {
        const incoming = msg.action;
        if (
          incoming.type === 'JOIN_ROOM' ||
          incoming.type === 'RECONNECT_PLAYER' ||
          incoming.type === 'SET_PLAYER_CONNECTED' ||
          incoming.type === 'SYNC_PLAYER_PRESENCE'
        ) {
          sendJson(ws, { type: 'ACTION_ERROR', error: '非法客户端会话指令' });
          return;
        }

        // 【防作弊红线】强制将 actorId 覆写为当前 WebSocket 连接真实绑定的 playerId
        const safeAction: GameAction = {
          ...incoming,
          actorId: session.playerId,
        };

        // 房主踢人（含大厅旧版踢人入口）成功后吊销目标令牌并主动断开其连接
        const kickedTargetId =
          safeAction.type === 'HOST_KICK_PLAYER' || safeAction.type === 'KICK_PLAYER'
            ? safeAction.targetPlayerId
            : null;

        const res = engine.dispatch(safeAction);
        if (!res.ok) {
          sendJson(ws, { type: 'ACTION_ERROR', error: res.error ?? '操作无效' });
          return;
        }

        if (kickedTargetId) {
          disconnectKickedPlayer({
            targetPlayerId: kickedTargetId,
            getSocketsByPlayerId: (playerId) => {
              const sockets: WebSocket[] = [];
              for (const other of sessions) {
                if (other.playerId === playerId) {
                  sockets.push(other.ws);
                }
              }
              return sockets;
            },
            revokePlayerTokens: (playerId) => {
              for (const [token, boundPlayerId] of tokenToPlayerId) {
                if (boundPlayerId === playerId) {
                  tokenToPlayerId.delete(token);
                }
              }
            },
          });

          // 在关闭握手完成前解除会话绑定，避免 close 事件把已移除玩家重新写回在线状态
          for (const other of sessions) {
            if (other.playerId === kickedTargetId) {
              other.playerId = null;
              other.playerToken = null;
            }
          }
        }

        if (safeAction.type === 'LEAVE_ROOM' && engine.getAuthoritativeState().phase === 'LOBBY') {
          if (session.playerToken) {
            tokenToPlayerId.delete(session.playerToken);
          }
          session.playerId = null;
          session.playerToken = null;
        }

        broadcastHostInfo();
        broadcastViewsAndScheduleBots();
      }
    });

    ws.on('close', () => {
      sessions.delete(session);
      if (session.playerId) {
        // 标记为暂时离线但保留座位与房主身份，方便手机切微信发链接后切回秒重连
        engine.dispatch({
          type: 'SYNC_PLAYER_PRESENCE',
          playerId: session.playerId,
          connected: false,
        });
        broadcastViewsAndScheduleBots();
      }
    });
  });

  // ---------------- Port Binding with Automatic Fallback ----------------
  await new Promise<void>((resolve, reject) => {
    let attemptPort = preferredPort;
    const maxPort = preferredPort + 10;

    const tryListen = () => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && attemptPort < maxPort) {
          attemptPort += 1;
          tryListen();
        } else {
          reject(err);
        }
      });

      server.listen(attemptPort, '0.0.0.0', () => {
        activePort = attemptPort;
        resolve();
      });
    };

    tryListen();
  });

  scannedNet = await scanLocalNetwork(activePort);
  const primaryLan = scannedNet.lanEndpoints[0];

  // 局域网 UDP 自动发现：与安卓 App LanRoomDiscovery.kt 的 UNO_PARTY_V1 信令完全同协议
  try {
    lanBroadcaster = startLanRoomBroadcaster({
      roomId: engine.getAuthoritativeState().roomId,
      httpPort: activePort,
      bundleHash: webManifest.bundleHash,
      getDynamicStatus: () => {
        const state = engine.getAuthoritativeState();
        return {
          roomName: `UNO Party · ${state.modName}`,
          modId: state.modId,
          phase: state.phase,
          playerCount: state.players.length,
        };
      },
    });
    console.log('📡 局域网 UDP 自动发现已启动（UDP 41234 · UNO_PARTY_V1）');
  } catch (err) {
    console.warn('⚠️ 局域网 UDP 自动发现启动失败，但本机房间仍可正常使用:', err);
  }

  // 服务端 AI / 托管守护：由外层定时器驱动纯同步 engine.stepAutomatedTurn()
  automationTimer = setInterval(() => {
    const state = engine.getAuthoritativeState();
    if (state.phase !== 'PLAYING' && state.phase !== 'AWAITING_INTERACTION') return;
    const step = engine.stepAutomatedTurn();
    if (step.executed) {
      broadcastViewsAndScheduleBots();
    } else if (step.error) {
      console.warn('⚠️ 自动托管步进失败:', step.error);
    }
  }, 750);
  automationTimer.unref?.();

  console.log('\n============================================================');
  console.log('🎴 UNO Party 本地权威主机已启动！');
  console.log(`🏠 本机房主入口 : http://localhost:${activePort}`);
  for (const ep of scannedNet.lanEndpoints) {
    console.log(`📱 局域网/热点  : ${ep.url}  [${ep.label}]`);
  }
  if (scannedNet.ipv6Urls.length > 0) {
    console.log(`⚡ IPv6 公网直连: ${scannedNet.ipv6Urls[0]}`);
  }
  console.log('============================================================\n');

  if (primaryLan) {
    console.log(`📷 同 Wi-Fi / 手机热点朋友可直接用手机浏览器扫描下方二维码入局 (${primaryLan.url})：\n`);
    console.log(await generateTerminalQr(primaryLan.url));
  }

  if (autoTunnel) {
    console.log('⏳ 正在启动 Cloudflare Tunnel 免费公网远程穿透...');
    tunnelManager.start(activePort);
  } else {
    console.log('💡 提示：进入网页大厅后，房主可随时点击【开启公网远程穿透】生成微信邀请链接。\n');
  }

  const shutdown = () => {
    if (automationTimer) {
      clearInterval(automationTimer);
      automationTimer = null;
    }
    lanBroadcaster?.stop();
    tunnelManager.stop();
    wss.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('❌ 启动 UNO Party 主机失败:', err);
  process.exit(1);
});
