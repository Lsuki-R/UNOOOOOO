// packages/game-core/src/protocol.ts
// PC 权威主机 (Node.js) 与 安卓通用 App 主机 (Kotlin Ktor) 共用的统一 WebSocket 消息协议

import { ClientGameView, GameAction, GamePhase } from './types';

export type TunnelStatus = 'STOPPED' | 'STARTING' | 'RUNNING' | 'ERROR';

export interface LanEndpoint {
  label: string;
  url: string;
  qrSvg: string;
}

export interface ModSummary {
  modId: string;
  modName: string;
  version: string;
  description: string;
  available: boolean;
  badge?: string;
}

export interface HostNetworkInfo {
  port: number;
  roomId: string;
  modId: string;
  modName: string;
  modVersion: string;
  requiredAssets: string[];
  phase: GamePhase;
  playerCount: number;
  lanEndpoints: LanEndpoint[];
  ipv6Urls: string[];
  tunnelStatus: TunnelStatus;
  tunnelUrl: string | null;
  tunnelQrSvg: string | null;
  tunnelError: string | null;
  availableMods: ModSummary[];
}

export type HostControlCommand =
  | { command: 'ADD_BOT' }
  | { command: 'SWITCH_MOD'; modId: string }
  | { command: 'START_TUNNEL' }
  | { command: 'STOP_TUNNEL' };

/** 客户端 -> 权威主机 */
export type ClientToHostMessage =
  | {
      type: 'HELLO';
      playerToken: string;
      nickname: string;
      avatar?: string;
    }
  | {
      type: 'ACTION';
      action: GameAction;
    }
  | {
      type: 'HOST_CONTROL';
      control: HostControlCommand;
    }
  | {
      type: 'PING';
      ts: number;
    };

/** 权威主机 -> 客户端 */
export type HostToClientMessage =
  | {
      type: 'WELCOME';
      playerId: string;
      hostInfo: HostNetworkInfo;
    }
  | {
      type: 'VIEW_UPDATE';
      view: ClientGameView;
    }
  | {
      type: 'HOST_INFO_UPDATE';
      hostInfo: HostNetworkInfo;
    }
  | {
      type: 'ACTION_ERROR';
      error: string;
    }
  | {
      type: 'KICKED';
      reason: string;
    }
  | {
      type: 'PLAYER_KICKED';
      reason?: string;
    }
  | {
      type: 'ROOM_CLOSED';
      reason?: string;
    }
  | {
      type: 'PONG';
      ts: number;
    };
