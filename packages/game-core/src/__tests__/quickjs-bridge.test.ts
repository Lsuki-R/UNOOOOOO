// packages/game-core/src/__tests__/quickjs-bridge.test.ts

import { beforeEach, describe, expect, it } from 'vitest';
import { UnoHostBridge } from '../quickjs-entry';

interface BridgeResult {
  ok: boolean;
  error?: string;
  playerId?: string;
  kickedPlayerId?: string;
  modId?: string;
  modName?: string;
}

interface BridgeSummary {
  roomId: string;
  hostId: string | null;
  modId: string;
  modName: string;
  modVersion: string;
  requiredAssets: string[];
  phase: string;
  playerCount: number;
  availableMods: Array<{ modId: string; modName: string; available: boolean }>;
}

interface BridgeView {
  viewerId: string;
  modId: string;
  phase: string;
  players: Array<{
    id: string;
    nickname: string;
    avatar: string;
    isBot?: boolean;
    botDifficulty?: 'normal' | 'aggressive';
    isHosted?: boolean;
    shieldCount?: number;
    isConnected: boolean;
    connected?: boolean;
    hand?: unknown[];
  }>;
  table: { activeSide: string };
}

function parseJson<T>(raw: string): T {
  return JSON.parse(raw) as T;
}

function initRoom(modId: string): BridgeResult {
  return parseJson<BridgeResult>(UnoHostBridge.initRoom(modId));
}

function join(token: string, nickname: string, avatar?: string): BridgeResult {
  return parseJson<BridgeResult>(
    UnoHostBridge.handleClientPayload(
      JSON.stringify({
        kind: 'JOIN',
        playerToken: token,
        nickname,
        avatar,
      })
    )
  );
}

function sendAction(
  authenticatedPlayerId: string,
  action: Record<string, unknown>
): BridgeResult {
  return parseJson<BridgeResult>(
    UnoHostBridge.handleClientPayload(
      JSON.stringify({
        kind: 'ACTION',
        authenticatedPlayerId,
        action,
      })
    )
  );
}

function sendPresence(authenticatedPlayerId: string, connected: boolean): BridgeResult {
  return parseJson<BridgeResult>(
    UnoHostBridge.handleClientPayload(
      JSON.stringify({
        kind: 'PRESENCE',
        authenticatedPlayerId,
        connected,
      })
    )
  );
}

function sendHostControl(
  authenticatedPlayerId: string,
  control: Record<string, unknown>
): BridgeResult {
  return parseJson<BridgeResult>(
    UnoHostBridge.handleClientPayload(
      JSON.stringify({
        kind: 'HOST_CONTROL',
        authenticatedPlayerId,
        control,
      })
    )
  );
}

function getView(playerId: string): BridgeView {
  return parseJson<BridgeView>(UnoHostBridge.getPlayerViewJson(playerId));
}

function getSummary(): BridgeSummary {
  return parseJson<BridgeSummary>(UnoHostBridge.getRoomSummaryJson());
}

function joinHostAndGuest(modId: string): { hostId: string; guestId: string } {
  expect(initRoom(modId).ok).toBe(true);
  const host = join(`host_token_${modId}`, '桥接房主', '🐯');
  const guest = join(`guest_token_${modId}`, '桥接牌友');
  expect(host.ok).toBe(true);
  expect(guest.ok).toBe(true);
  return { hostId: host.playerId!, guestId: guest.playerId! };
}

describe('QuickJS UnoHostBridge 沙盒桥接', () => {
  beforeEach(() => {
    UnoHostBridge.initRoom('classic');
  });

  it('initRoom / JOIN / getPlayerViewJson / getRoomSummaryJson 返回完整 JSON', () => {
    const initialized = initRoom('classic');
    expect(initialized.ok).toBe(true);
    expect(initialized.modId).toBe('classic');

    const host = join('bridge_host_token', '桥接房主', '🐯');
    expect(host.ok).toBe(true);
    expect(host.playerId).toBeTruthy();
    expect(UnoHostBridge.isHostToken('bridge_host_token')).toBe('true');
    expect(UnoHostBridge.isHostToken('missing_token')).toBe('false');

    const guest = join('bridge_guest_token', '桥接牌友', '🦊');
    expect(guest.ok).toBe(true);
    expect(guest.playerId).not.toBe(host.playerId);

    const summary = getSummary();
    expect(summary.hostId).toBe(host.playerId);
    expect(summary.modId).toBe('classic');
    expect(summary.playerCount).toBe(2);
    expect(summary.roomId.length).toBeGreaterThan(0);
    expect(summary.modName.length).toBeGreaterThan(0);
    expect(summary.requiredAssets).toEqual([]);
    expect(summary.availableMods.map((m) => m.modId)).toEqual(
      expect.arrayContaining(['classic', 'flip', 'no-mercy'])
    );
    expect(summary.availableMods.every((m) => m.available)).toBe(true);

    const guestView = getView(guest.playerId!);
    expect(guestView.viewerId).toBe(guest.playerId);
    expect(guestView.players).toHaveLength(2);
    const hostSeatFromGuest = guestView.players.find((p) => p.id === host.playerId);
    expect(hostSeatFromGuest?.nickname).toBe('桥接房主');
    expect(hostSeatFromGuest?.avatar).toBe('🐯');
    // 防作弊：对手手牌摘要绝不携带完整 hand
    expect(hostSeatFromGuest?.hand).toBeUndefined();

    const start = sendAction(host.playerId!, { type: 'START_GAME' });
    expect(start.ok).toBe(true);
    const startedView = getView(host.playerId!);
    expect(startedView.phase === 'PLAYING' || startedView.phase === 'AWAITING_INTERACTION').toBe(
      true
    );
    expect(startedView.players.find((p) => p.id === host.playerId)?.hand?.length ?? 0).toBeGreaterThanOrEqual(7);
    expect(startedView.players.find((p) => p.id === guest.playerId)?.hand).toBeUndefined();

    // 同令牌重连应恢复原座位
    expect(sendPresence(guest.playerId!, false).ok).toBe(true);
    expect(getView(host.playerId!).players.find((p) => p.id === guest.playerId)?.connected).toBe(
      false
    );
    const rejoined = join('bridge_guest_token', '桥接牌友');
    expect(rejoined.ok).toBe(true);
    expect(rejoined.playerId).toBe(guest.playerId);
  });

  it('ACTION 强制覆写 actorId：伪造房主身份的请求被拒绝，真实房主的请求以认证身份生效', () => {
    const { hostId, guestId } = joinHostAndGuest('classic');

    // 非房主伪造 actorId 为房主：若未覆写将被当成房主重开
    const forgedRestart = sendAction(guestId, {
      type: 'HOST_RESTART_GAME',
      actorId: hostId,
      mode: 'lobby',
    });
    expect(forgedRestart.ok).toBe(false);

    const forgedKick = sendAction(guestId, {
      type: 'HOST_KICK_PLAYER',
      actorId: hostId,
      targetPlayerId: guestId,
    });
    expect(forgedKick.ok).toBe(false);
    expect(getSummary().playerCount).toBe(2);

    // 房主即使携带伪造的 actorId（指向游客），服务端也会以认证的房主身份执行
    const validKick = sendAction(hostId, {
      type: 'HOST_KICK_PLAYER',
      actorId: guestId,
      targetPlayerId: guestId,
    });
    expect(validKick.ok).toBe(true);
    expect(validKick.kickedPlayerId).toBe(guestId);

    // 被踢玩家 token 映射已吊销，房间只剩房主
    expect(UnoHostBridge.isHostToken('guest_token_classic')).toBe('false');
    expect(UnoHostBridge.isHostToken('host_token_classic')).toBe('true');
    expect(getSummary().playerCount).toBe(1);
    expect(getSummary().hostId).toBe(hostId);

    // 会话级指令不得通过 ACTION 伪造
    const forgedJoin = sendAction(hostId, {
      type: 'JOIN_ROOM',
      playerToken: 'hijack_token',
      nickname: 'hijack',
    });
    expect(forgedJoin.ok).toBe(false);
  });

  it('三种官方模式均可初始化、开局、切换并生成独立安全视图', () => {
    for (const modId of ['classic', 'flip', 'no-mercy'] as const) {
      const { hostId, guestId } = joinHostAndGuest(modId);
      const summary = getSummary();
      expect(summary.modId).toBe(modId);
      expect(summary.availableMods.some((m) => m.modId === modId)).toBe(true);

      const start = sendAction(hostId, { type: 'START_GAME' });
      expect(start.ok).toBe(true);
      const view = getView(guestId);
      expect(view.modId).toBe(modId);
      expect(view.phase === 'PLAYING' || view.phase === 'AWAITING_INTERACTION').toBe(true);
      expect(view.players.find((p) => p.id === guestId)?.hand?.length ?? 0).toBeGreaterThanOrEqual(7);
      expect(view.players.find((p) => p.id === hostId)?.hand).toBeUndefined();
    }

    const { hostId } = joinHostAndGuest('classic');
    for (const modId of ['flip', 'no-mercy', 'classic'] as const) {
      const switched = sendAction(hostId, {
        type: 'SELECT_MOD',
        actorId: 'forged_actor',
        modId,
      });
      expect(switched.ok).toBe(true);
      expect(getSummary().modId).toBe(modId);
    }

    // 非房主无法切换规则
    const guestJoin = join('late_guest_token', '后来者');
    expect(guestJoin.ok).toBe(true);
    expect(
      sendAction(guestJoin.playerId!, {
        type: 'SELECT_MOD',
        actorId: hostId,
        modId: 'flip',
      }).ok
    ).toBe(false);
    expect(getSummary().modId).toBe('classic');
  });

  it('PRESENCE、HOST_CONTROL 与 HOST_RESTART_GAME 与 pc-host 行为一致', () => {
    const { hostId, guestId } = joinHostAndGuest('classic');

    expect(sendPresence(guestId, false).ok).toBe(true);
    let view = getView(hostId);
    expect(view.players.find((p) => p.id === guestId)?.connected).toBe(false);
    expect(view.players.find((p) => p.id === guestId)?.isConnected).toBe(false);
    expect(sendPresence(guestId, true).ok).toBe(true);
    expect(getView(hostId).players.find((p) => p.id === guestId)?.connected).toBe(true);

    // 房主通过 HOST_CONTROL 添加 AI 机器人
    const botRes = sendHostControl(hostId, { command: 'ADD_BOT' });
    expect(botRes.ok).toBe(true);
    expect(getSummary().playerCount).toBe(3);
    view = getView(hostId);
    expect(view.players.some((p) => p.isBot)).toBe(true);

    // 非房主 HOST_CONTROL 应被拒绝
    expect(
      sendHostControl(guestId, { command: 'SWITCH_MOD', modId: 'flip' }).ok
    ).toBe(false);

    expect(sendHostControl(hostId, { command: 'SWITCH_MOD', modId: 'flip' }).ok).toBe(true);
    expect(getSummary().modId).toBe('flip');

    expect(sendAction(hostId, { type: 'START_GAME' }).ok).toBe(true);
    expect(getSummary().phase).not.toBe('LOBBY');

    const restarted = sendAction(hostId, {
      type: 'HOST_RESTART_GAME',
      mode: 'lobby',
    });
    expect(restarted.ok).toBe(true);
    expect(getSummary().phase).toBe('LOBBY');

    expect(sendAction(hostId, { type: 'START_GAME' }).ok).toBe(true);
    expect(
      sendAction(hostId, {
        type: 'HOST_RESTART_GAME',
        mode: 'redeal',
      }).ok
    ).toBe(true);
    expect(getSummary().phase).not.toBe('LOBBY');
    expect(getSummary().playerCount).toBe(3);
  });

  it('阶段四：桥接支持 AI 托管动作与 collab-starlight 联名模组', () => {
    const initialized = initRoom('collab-starlight');
    expect(initialized.ok).toBe(true);
    expect(initialized.modId).toBe('collab-starlight');
    expect(getSummary().modId).toBe('collab-starlight');
    expect(
      getSummary().availableMods.some((m) => m.modId === 'collab-starlight')
    ).toBe(true);

    const host = join('phase4_bridge_host', '阶段四房主');
    expect(host.ok).toBe(true);
    expect(host.playerId).toBeTruthy();

    for (let i = 0; i < 3; i++) {
      const bot = sendAction(host.playerId!, {
        type: 'ADD_BOT',
        difficulty: i === 0 ? 'aggressive' : 'normal',
      });
      expect(bot.ok).toBe(true);
      expect(bot.playerId).toBeTruthy();
    }
    expect(getSummary().playerCount).toBe(4);
    let view = getView(host.playerId!);
    expect(view.players.filter((p) => p.isBot)).toHaveLength(3);
    expect(view.players.every((p) => p.shieldCount === 0)).toBe(true);

    const botToRemove = view.players.find((p) => p.isBot)!;
    expect(
      sendAction(host.playerId!, {
        type: 'REMOVE_BOT',
        botPlayerId: botToRemove.id,
      }).ok
    ).toBe(true);
    expect(getSummary().playerCount).toBe(3);

    const extraBot = sendAction(host.playerId!, { type: 'ADD_BOT' });
    expect(extraBot.ok).toBe(true);
    expect(getSummary().playerCount).toBe(4);

    expect(
      sendAction(host.playerId!, {
        type: 'TOGGLE_PLAYER_HOSTING',
        hosted: true,
      }).ok
    ).toBe(true);
    view = getView(host.playerId!);
    expect(view.players.find((p) => p.id === host.playerId)?.isHosted).toBe(true);

    expect(sendAction(host.playerId!, { type: 'START_GAME' }).ok).toBe(true);
    const stepped = sendAction(host.playerId!, {
      type: 'HOST_STEP_BOT',
      now: 1_000_000,
      force: true,
    });
    expect(stepped.ok).toBe(true);
    expect(getSummary().phase).not.toBe('LOBBY');
    expect(getView(host.playerId!).modId).toBe('collab-starlight');
  });
});
