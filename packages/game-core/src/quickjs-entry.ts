/**
 * QuickJS 嵌入式权威沙盒入口 (Android Host 专用同构桥接层)
 *
 * 打包产物: packages/game-core/dist/game-core.quickjs.global.js
 * 在 Android QuickJS 虚拟机中挂载 globalThis.UnoHostBridge，
 * 所有跨语言调用均通过纯 JSON 字符串通信，后续新增任何官方变体或联名规则包无需修改 Kotlin 代码。
 */
import { UnoEngine } from './engine';
import { ClassicMod } from './mods/classic';
import { getModById, listModSummaries } from './mods/registry';
import type { ModSummary } from './protocol';
import {
  buildRulebookFromCollabSpec,
  getRulebookByModId,
  listAllRulebooks,
  type ModRulebook,
  type RulebookCardEntry,
  type RulebookHouseRuleItem,
  type RulebookMechanicStep,
} from './rulebooks';
import type { GameAction, GamePhase } from './types';

export interface QuickJsBridgeRoomSummary {
  roomId: string;
  hostId: string | null;
  modId: string;
  modName: string;
  modVersion: string;
  requiredAssets: string[];
  phase: GamePhase | string;
  playerCount: number;
  availableMods: ModSummary[];
}

interface BridgeJoinPayload {
  kind: 'JOIN';
  playerToken?: string;
  nickname?: string;
  avatar?: string;
}

interface BridgePresencePayload {
  kind: 'PRESENCE';
  authenticatedPlayerId?: string;
  connected?: boolean;
  timestamp?: number;
}

interface BridgeActionPayload {
  kind: 'ACTION';
  authenticatedPlayerId?: string;
  action?: Record<string, unknown>;
}

interface BridgeHostControlPayload {
  kind: 'HOST_CONTROL';
  authenticatedPlayerId?: string;
  control?: {
    command?: string;
    modId?: string;
  };
}

type BridgePayload =
  | BridgeJoinPayload
  | BridgePresencePayload
  | BridgeActionPayload
  | BridgeHostControlPayload;

const SESSION_ONLY_ACTIONS = new Set([
  'JOIN_ROOM',
  'RECONNECT_PLAYER',
  'SET_PLAYER_CONNECTED',
  'SYNC_PLAYER_PRESENCE',
]);

class QuickJsRoomRuntime {
  private engine: UnoEngine;
  private tokenToPlayerId = new Map<string, string>();

  constructor(initialModId: string = 'classic') {
    this.engine = new UnoEngine(getModById(initialModId) ?? ClassicMod);
  }

  public initRoom(modId: string = 'classic'): string {
    const targetMod = getModById(modId);
    if (!targetMod) {
      return JSON.stringify({ ok: false, error: '该玩法模组不存在或尚未解锁' });
    }
    this.engine = new UnoEngine(targetMod);
    this.tokenToPlayerId.clear();
    return JSON.stringify({
      ok: true,
      modId: targetMod.modId,
      modName: targetMod.modName,
    });
  }

  /**
   * 处理来自本地 Ktor WebSocket 网关的客户端消息：
   * - JOIN: 绑定/恢复 playerToken -> playerId
   * - ACTION: 强制覆写 action.actorId = authenticatedPlayerId，严防客户端伪造身份
   * - PRESENCE: 同步在线状态
   * - HOST_CONTROL: 房主添加机器人 / 切换规则模组（与 pc-host HOST_CONTROL 对齐）
   */
  public handleClientPayload(rawJson: string): string {
    try {
      const payload = JSON.parse(rawJson) as BridgePayload;

      if (payload.kind === 'JOIN') {
        const token = String(payload.playerToken || '').trim();
        const nickname = String(payload.nickname || '玩家').trim() || '玩家';
        if (!token) {
          return JSON.stringify({ ok: false, error: '缺少 playerToken' });
        }

        const res = this.engine.dispatch({
          type: 'JOIN_ROOM',
          playerToken: token,
          nickname,
          avatar: typeof payload.avatar === 'string' ? payload.avatar : undefined,
        });

        if (res.ok && res.playerId) {
          this.tokenToPlayerId.set(token, res.playerId);
          return JSON.stringify({
            ok: true,
            playerId: res.playerId,
          });
        }
        return JSON.stringify({
          ok: false,
          error: res.error || '加入房间失败',
        });
      }

      if (payload.kind === 'PRESENCE') {
        const pid = payload.authenticatedPlayerId;
        if (!pid) return JSON.stringify({ ok: false, error: '未指定 playerId' });
        const res = this.engine.dispatch({
          type: 'SYNC_PLAYER_PRESENCE',
          playerId: pid,
          connected: Boolean(payload.connected),
          timestamp:
            typeof payload.timestamp === 'number' ? payload.timestamp : Date.now(),
        });
        return JSON.stringify({ ok: res.ok, error: res.error });
      }

      if (payload.kind === 'ACTION') {
        const actorId = payload.authenticatedPlayerId;
        if (!actorId) {
          return JSON.stringify({ ok: false, error: '未认证连接，请先 JOIN_ROOM' });
        }
        if (!this.engine.getAuthoritativeState().players.some((p) => p.id === actorId)) {
          return JSON.stringify({ ok: false, error: '当前连接绑定的玩家已不在房间内' });
        }

        const incomingAction = payload.action ?? {};
        const actionType = incomingAction.type;
        if (typeof actionType !== 'string') {
          return JSON.stringify({ ok: false, error: '缺少动作类型' });
        }
        if (SESSION_ONLY_ACTIONS.has(actionType)) {
          return JSON.stringify({ ok: false, error: '非法客户端会话指令' });
        }

        // 权威主机红线：强制覆写 actorId
        const safeAction = {
          ...incomingAction,
          actorId,
        } as unknown as GameAction;

        const kickTargetId =
          (actionType === 'HOST_KICK_PLAYER' || actionType === 'KICK_PLAYER') &&
          typeof incomingAction.targetPlayerId === 'string'
            ? incomingAction.targetPlayerId
            : undefined;

        const res = this.engine.dispatch(safeAction);

        if (res.ok && kickTargetId) {
          for (const [tok, pid] of this.tokenToPlayerId.entries()) {
            if (pid === kickTargetId) {
              this.tokenToPlayerId.delete(tok);
            }
          }
        }

        return JSON.stringify({
          ok: res.ok,
          error: res.error,
          playerId: res.ok ? res.playerId : undefined,
          kickedPlayerId: res.ok ? kickTargetId : undefined,
        });
      }

      if (payload.kind === 'HOST_CONTROL') {
        const actorId = payload.authenticatedPlayerId;
        const state = this.engine.getAuthoritativeState();
        if (!actorId || state.hostId !== actorId) {
          return JSON.stringify({ ok: false, error: '仅房主可执行主机管理指令' });
        }

        const control = payload.control ?? {};
        if (control.command === 'ADD_BOT') {
          const botRes = this.engine.dispatch({
            type: 'ADD_BOT',
            actorId,
            difficulty: 'normal',
          });
          return JSON.stringify({
            ok: botRes.ok,
            error: botRes.error,
            playerId: botRes.playerId,
          });
        }

        if (control.command === 'SWITCH_MOD') {
          const modId = typeof control.modId === 'string' ? control.modId : '';
          const modRes = this.engine.dispatch({
            type: 'SELECT_MOD',
            actorId,
            modId,
          });
          return JSON.stringify({ ok: modRes.ok, error: modRes.error });
        }

        return JSON.stringify({
          ok: false,
          error: '该 HOST_CONTROL 指令需由原生宿主处理',
        });
      }

      return JSON.stringify({ ok: false, error: '未知调用类型' });
    } catch (err) {
      return JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  public getPlayerViewJson(playerId: string): string {
    try {
      return JSON.stringify(this.engine.getPlayerView(playerId));
    } catch {
      return '{}';
    }
  }

  public isHostToken(playerToken: string): boolean {
    if (!playerToken) return false;
    const state = this.engine.getAuthoritativeState();
    const pid =
      this.tokenToPlayerId.get(playerToken) ??
      state.players.find((p) => p.playerToken === playerToken)?.id;
    return Boolean(pid && state.hostId === pid);
  }

  public getSummaryObject(): QuickJsBridgeRoomSummary {
    const st = this.engine.getAuthoritativeState();
    return {
      roomId: st.roomId,
      hostId: st.hostId ?? null,
      modId: st.modId,
      modName: st.modName,
      modVersion: st.modVersion,
      requiredAssets: st.requiredAssets,
      phase: st.phase,
      playerCount: st.players.length,
      availableMods: listModSummaries(),
    };
  }

  public getRoomSummaryJson(): string {
    return JSON.stringify(this.getSummaryObject());
  }
}

const singletonRuntime = new QuickJsRoomRuntime('classic');

const UnoHostBridge = {
  initRoom: (modId?: string) => singletonRuntime.initRoom(modId || 'classic'),
  handleClientPayload: (rawJson: string) => singletonRuntime.handleClientPayload(rawJson),
  getPlayerViewJson: (playerId: string) => singletonRuntime.getPlayerViewJson(playerId),
  getRoomSummaryJson: () => singletonRuntime.getRoomSummaryJson(),
  isHostToken: (token: string) => (singletonRuntime.isHostToken(token) ? 'true' : 'false'),
  getRulebookJson: (modId?: string) =>
    JSON.stringify(getRulebookByModId(modId || 'classic') ?? null),
  listRulebooksJson: () => JSON.stringify(listAllRulebooks()),
};

(globalThis as unknown as { UnoHostBridge: typeof UnoHostBridge }).UnoHostBridge = UnoHostBridge;

export {
  UnoHostBridge,
  buildRulebookFromCollabSpec,
  getRulebookByModId,
  listAllRulebooks,
  type ModRulebook,
  type RulebookCardEntry,
  type RulebookHouseRuleItem,
  type RulebookMechanicStep,
};
