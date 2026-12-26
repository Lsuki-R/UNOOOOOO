import dgram from 'node:dgram';
import os from 'node:os';

export const UNO_LAN_UDP_PORT = 41234;
export const UNO_LAN_MAGIC = 'UNO_PARTY_V1';

export interface LanRoomBeaconPayload {
  magic: typeof UNO_LAN_MAGIC;
  roomId: string;
  roomName: string;
  hostPlatform: 'pc' | 'android';
  modId: string;
  phase: string;
  playerCount: number;
  httpPort: number;
  wsPath: string;
  bundleHash: string;
  timestamp: number;
}

function getBroadcastAddresses(): string[] {
  const targets = new Set<string>(['255.255.255.255']);
  const interfaces = os.networkInterfaces();
  for (const list of Object.values(interfaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal && iface.address && iface.netmask) {
        const ipParts = iface.address.split('.').map(Number);
        const maskParts = iface.netmask.split('.').map(Number);
        if (ipParts.length === 4 && maskParts.length === 4) {
          const bcast = ipParts
            .map((octet, idx) => (octet | (~maskParts[idx]! & 255)) >>> 0)
            .join('.');
          targets.add(bcast);
        }
      }
    }
  }
  return [...targets];
}

/**
 * 启动局域网 UDP 房间广播器（与 Android App 端的 LanRoomDiscovery 完全同协议互通）。
 * 开启后，同一 Wi-Fi / 热点下的安卓 App 打开「加入房间」即可免扫码自动发现本电脑房间。
 */
export function startLanRoomBroadcaster(options: {
  roomId: string;
  httpPort: number;
  bundleHash?: string;
  getDynamicStatus: () => {
    roomName: string;
    modId: string;
    phase: string;
    playerCount: number;
  };
  intervalMs?: number;
}): { stop: () => void } {
  const {
    roomId,
    httpPort,
    bundleHash = 'dev',
    getDynamicStatus,
    intervalMs = 2500,
  } = options;

  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  let closed = false;

  socket.on('error', () => {
    // 局域网广播异常不应影响主 HTTP/WS 服务
  });

  socket.bind(0, () => {
    try {
      socket.setBroadcast(true);
    } catch {
      // ignore
    }
  });

  const timer = setInterval(() => {
    if (closed) return;
    const status = getDynamicStatus();
    const packet: LanRoomBeaconPayload = {
      magic: UNO_LAN_MAGIC,
      roomId,
      roomName: status.roomName,
      hostPlatform: 'pc',
      modId: status.modId,
      phase: status.phase,
      playerCount: status.playerCount,
      httpPort,
      wsPath: '/ws',
      bundleHash,
      timestamp: Date.now(),
    };
    const buf = Buffer.from(JSON.stringify(packet), 'utf-8');
    for (const addr of getBroadcastAddresses()) {
      socket.send(buf, 0, buf.length, UNO_LAN_UDP_PORT, addr, () => {});
    }
  }, intervalMs);

  timer.unref?.();

  return {
    stop: () => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      try {
        socket.close();
      } catch {
        // ignore
      }
    },
  };
}
