// packages/game-core/src/engine.ts

import { EngineMutator, PlayValidationResult, RuleMod } from './hooks';
import {
  BOT_PRESET_NAMES,
  computeNextAutomatedAction,
  pickBestColorForHand,
  shouldAutomatePlayer,
  type BotCardLike,
  type BotPendingInteraction,
} from './ai/botBrain';
import {
  computeTurnIndexAfterKick,
  recycleKickedHandIntoDeck,
  type HostRestartMode,
} from './hostManagement';
import {
  getCollabModById,
} from './mods/collabSdk';
import {
  sanitizeOpponentFlipBackFaces,
  type FlipDualCard,
} from './mods/flip';
import { getModById } from './mods/registry';
import {
  ActionDispatchResult,
  Card,
  ClientGameView,
  DEFAULT_CLASSIC_HOUSE_RULES,
  GameAction,
  GameEvent,
  GameState,
  getActiveFace,
  getOppositeFace,
  HouseRules,
  PendingInteraction,
  PlayerState,
  PublicPendingInteraction,
  PublicPlayerView,
} from './types';

export interface UnoEngineOptions {
  roomId?: string;
  houseRules?: Partial<HouseRules>;
  /** 可注入确定性随机数生成器（便于单元测试复现牌序） */
  rng?: () => number;
  now?: () => number;
}

export interface AutomatedTurnResult {
  executed: boolean;
  actorId?: string;
  actionType?: string;
  followUpExecuted?: boolean;
  error?: string;
}

const MAX_EVENT_LOG = 40;

export class UnoEngine {
  private mod: RuleMod;
  private state: GameState;
  private rng: () => number;
  private now: () => number;
  private eventSeq = 1;
  private botSequence = 1;
  /** AI / 托管自动步进的最小间隔（毫秒），跨服务端定时器与前端心跳共用 */
  private lastAutomatedStepAt: number | null = null;
  /** 自动代打期间不把动作误记为玩家本人活跃 */
  private automatedDispatchDepth = 0;

  constructor(mod: RuleMod, options: UnoEngineOptions = {}) {
    this.mod = mod;
    this.rng = options.rng ?? Math.random;
    this.now = options.now ?? Date.now;

    const mergedRules: HouseRules = {
      ...DEFAULT_CLASSIC_HOUSE_RULES,
      ...mod.defaultHouseRules,
      ...options.houseRules,
    };

    const initialColors = mod.getSelectableColors('light');

    this.state = {
      roomId: options.roomId ?? this.generateShortCode(),
      modId: mod.modId,
      modName: mod.modName,
      modVersion: mod.version,
      requiredAssets: mod.requiredAssets ?? [],
      hostId: null,
      phase: 'LOBBY',
      roundNumber: 0,
      houseRules: mergedRules,
      players: [],
      drawPile: [],
      discardPile: [],
      collabState: {},
      table: {
        activeSide: 'light',
        currentSide: 'light',
        activeColor: initialColors[0] ?? 'red',
        activeValue: '0',
        direction: 1,
        currentPlayerIndex: 0,
        pendingDrawStack: 0,
        pendingDrawCount: 0,
        activePenaltyTier: 0,
        pendingDrawSourceValue: null,
        hasDrawnThisTurn: false,
        drawnPlayableCardId: null,
        unoWindow: null,
        pendingInteraction: null,
        roundWinnerId: null,
        gameWinnerId: null,
        customSlots: {},
      },
      eventLog: [],
    };
  }

  /** 仅限权威主机内部调试或持久化快照读取完整状态，严禁直接通过网络广播此返回值 */
  public getAuthoritativeState(): Readonly<GameState> {
    return this.state;
  }

  /** 在准备大厅无缝切换规则模组（保留全体在座玩家的 ID 与座位） */
  public switchMod(newMod: RuleMod): ActionDispatchResult {
    if (this.state.phase !== 'LOBBY') {
      return { ok: false, error: '仅可在准备大厅切换玩法规则包' };
    }
    this.mod = newMod;
    this.state.modId = newMod.modId;
    this.state.modName = newMod.modName;
    this.state.modVersion = newMod.version;
    this.state.requiredAssets = newMod.requiredAssets ?? [];
    this.state.houseRules = {
      ...DEFAULT_CLASSIC_HOUSE_RULES,
      ...newMod.defaultHouseRules,
    };
    this.state.collabState = getCollabModById(newMod.modId)?.initCollabState?.() ?? {};
    this.syncCollabShieldSnapshots();
    this.lastAutomatedStepAt = null;
    this.emitEvent('MOD_EFFECT', `房间玩法已切换为【${newMod.modName}】`);
    return { ok: true };
  }

  /** 序列化/反序列化支持（供安卓 QuickJS 沙盒快照恢复） */
  public serialize(): string {
    return JSON.stringify(this.state);
  }

  public hydrate(serializedJson: string): void {
    this.state = JSON.parse(serializedJson) as GameState;
    // 兼容早期快照：缺少 hostId 时从玩家座位上的房主标记补全
    if (!this.state.hostId) {
      this.state.hostId = this.state.players.find((p) => p.isHost)?.id ?? null;
    }
    // 兼容阶段一快照：补齐 Flip / No Mercy 引入的新字段
    if (!this.state.table.currentSide) {
      this.state.table.currentSide = this.state.table.activeSide ?? 'light';
    }
    if (typeof this.state.table.pendingDrawCount !== 'number') {
      this.state.table.pendingDrawCount = this.state.table.pendingDrawStack ?? 0;
    }
    if (typeof this.state.table.activePenaltyTier !== 'number') {
      this.state.table.activePenaltyTier = 0;
    }
    if (typeof this.state.houseRules.revealBackFace !== 'boolean') {
      this.state.houseRules.revealBackFace = false;
    }
    if (typeof this.state.houseRules.mercyLimit !== 'number') {
      this.state.houseRules.mercyLimit = 25;
    }
    if (typeof this.state.houseRules.autoHostAfk !== 'boolean') {
      this.state.houseRules.autoHostAfk = true;
    }
    if (!this.state.collabState) {
      this.state.collabState = {};
    }
    for (const player of this.state.players) {
      if (typeof player.eliminated !== 'boolean') {
        player.eliminated = player.isEliminated;
      }
      if (typeof player.isHosted !== 'boolean') {
        player.isHosted = false;
      }
    }
    this.eventSeq =
      (this.state.eventLog[this.state.eventLog.length - 1]?.id ?? 0) + 1;
    this.syncCollabShieldSnapshots();
    this.lastAutomatedStepAt = null;
  }

  /** ---------------- 统一动作分发入口 ---------------- */

  public dispatch(action: GameAction): ActionDispatchResult {
    const result = this.dispatchAction(action);

    if (result.ok) {
      this.syncCollabShieldSnapshots();
    }

    // 任何由玩家发起且被状态机接受的动作，都视为一次有效在线活跃信号
    if (
      result.ok &&
      this.automatedDispatchDepth === 0 &&
      'actorId' in action &&
      typeof action.actorId === 'string' &&
      this.shouldRefreshActivity(action.type)
    ) {
      this.touchPlayerActivity(action.actorId);
    }

    return result;
  }

  private dispatchAction(action: GameAction): ActionDispatchResult {
    switch (action.type) {
      case 'JOIN_ROOM':
        return this.handleJoinRoom(action);
      case 'RECONNECT_PLAYER':
        return this.handleReconnect(action.playerToken);
      case 'SET_PLAYER_CONNECTED':
        return this.handleSetPlayerConnected(action.actorId, action.isConnected);
      case 'SYNC_PLAYER_PRESENCE':
        return this.handleSyncPlayerPresence(
          action.playerId,
          action.connected,
          action.timestamp
        );
      case 'LEAVE_ROOM':
        return this.handleLeaveRoom(action.actorId);
      case 'KICK_PLAYER':
        return this.handleKickPlayer(action.actorId, action.targetPlayerId);
      case 'HOST_KICK_PLAYER':
        return this.handleHostKickPlayer(action.actorId, action.targetPlayerId);
      case 'HOST_RESTART_GAME':
        return this.handleHostRestartGame(action.actorId, action.mode ?? 'redeal');
      case 'RETURN_TO_LOBBY':
        return this.handleReturnToLobby(action.actorId);
      case 'UPDATE_HOUSE_RULES':
        return this.handleUpdateHouseRules(action.actorId, action.rules);
      case 'SELECT_MOD':
        return this.handleSelectMod(action.actorId, action.modId, action.rules);
      case 'UPDATE_ROOM_RULES':
        return this.handleUpdateRoomRules(
          action.actorId,
          action.modId,
          action.rules
        );
      case 'START_GAME':
        return this.handleStartGame(action.actorId, true);
      case 'START_NEXT_ROUND':
        return this.handleStartGame(action.actorId, false);
      case 'PLAY_CARD':
        return this.handlePlayCard(action);
      case 'DRAW_CARD':
        return this.handleDrawCard(action.actorId);
      case 'PASS_AFTER_DRAW':
        return this.handlePassAfterDraw(action.actorId);
      case 'CALL_UNO':
        return this.handleCallUno(action.actorId);
      case 'CATCH_UNO':
        return this.handleCatchUno(action.actorId, action.targetPlayerId);
      case 'RESOLVE_INTERACTION':
        return this.handleResolveInteraction(action.actorId, action.resolution);
      case 'RESOLVE_COLOR_ROULETTE':
        return this.handleResolveInteraction(action.actorId, {
          type: 'CHOOSE_COLOR',
          color: action.chosenColor,
        });
      case 'CHOOSE_SWAP_TARGET':
        return this.handleResolveInteraction(action.actorId, {
          type: 'CHOOSE_TARGET_PLAYER',
          targetPlayerId: action.targetPlayerId,
        });
      case 'ADD_BOT':
        return this.handleAddBot(action.actorId, action.difficulty, action.nickname);
      case 'REMOVE_BOT':
        return this.handleRemoveBot(action.actorId, action.botPlayerId);
      case 'TOGGLE_PLAYER_HOSTING':
        return this.handleTogglePlayerHosting(action.actorId, action.hosted);
      case 'HOST_STEP_BOT':
        return this.handleHostStepBot(action.actorId, action.now, action.force);
      default:
        return { ok: false, error: '未知的游戏动作指令' };
    }
  }

  private shouldRefreshActivity(type: GameAction['type']): boolean {
    switch (type) {
      case 'PLAY_CARD':
      case 'DRAW_CARD':
      case 'PASS_AFTER_DRAW':
      case 'CALL_UNO':
      case 'CATCH_UNO':
      case 'RESOLVE_INTERACTION':
      case 'START_GAME':
      case 'START_NEXT_ROUND':
      case 'RETURN_TO_LOBBY':
      case 'UPDATE_HOUSE_RULES':
      case 'SELECT_MOD':
      case 'UPDATE_ROOM_RULES':
      case 'RESOLVE_COLOR_ROULETTE':
      case 'CHOOSE_SWAP_TARGET':
      case 'TOGGLE_PLAYER_HOSTING':
      case 'ADD_BOT':
      case 'REMOVE_BOT':
      case 'KICK_PLAYER':
      case 'HOST_RESTART_GAME':
      case 'HOST_KICK_PLAYER':
        return true;
      default:
        return false;
    }
  }

  /** 刷新玩家在线活跃时间（不改变房间/牌局结构） */
  private touchPlayerActivity(playerId: string): void {
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player) return;
    player.connected = true;
    player.isConnected = true;
    player.lastActiveAt = this.now();
  }

  /** ---------------- 防作弊客户端安全视图生成 ---------------- */

  public getPlayerView(viewerId: string): ClientGameView {
    const { state } = this;
    const shieldTable = (state.collabState?.shields ?? {}) as Record<string, number>;

    const publicPlayers: PublicPlayerView[] = state.players.map((p) => {
      const isSelf = p.id === viewerId;
      const view: PublicPlayerView = {
        id: p.id,
        nickname: p.nickname,
        avatar: p.avatar,
        isHost: p.isHost,
        isBot: p.isBot,
        botDifficulty: p.botDifficulty,
        isHosted: Boolean(p.isHosted),
        shieldCount: Number(shieldTable[p.id] ?? 0) || 0,
        isConnected: p.isConnected,
        connected: p.connected ?? p.isConnected,
        lastActiveAt: p.lastActiveAt,
        isEliminated: p.isEliminated,
        eliminated: p.eliminated ?? p.isEliminated,
        handCount: p.hand.length,
        score: p.score,
      };

      if (isSelf) {
        view.hand = p.hand;
      } else if (
        state.houseRules.revealBackFace &&
        p.hand.some((c) => Boolean(c.darkFace))
      ) {
        // 仅下发朝外的非激活面（背面），绝不含当前激活面与卡牌 ID
        const backFaces = sanitizeOpponentFlipBackFaces(
          p.hand as unknown as FlipDualCard[],
          state.table.activeSide,
          true
        );
        if (backFaces && backFaces.length > 0) {
          view.visibleBackFaces = backFaces;
        }

        const oppositeFaces = p.hand
          .map((c) => getOppositeFace(c, state.table.activeSide))
          .filter((f): f is NonNullable<typeof f> => Boolean(f));
        if (oppositeFaces.length > 0) {
          view.revealedOppositeFaces = oppositeFaces;
        }
      }
      return view;
    });

    const viewer = state.players.find((p) => p.id === viewerId);
    const legalCardIds =
      viewer && !viewer.isEliminated
        ? viewer.hand
            .filter((c) => this.validatePlayInternal(viewer, c).decision === 'ALLOW')
            .map((c) => c.id)
        : [];

    const currentPlayer = state.players[state.table.currentPlayerIndex];
    const isViewerTurn =
      state.phase === 'PLAYING' &&
      currentPlayer?.id === viewerId &&
      !viewer?.isEliminated;

    const unoWindow = state.table.unoWindow;
    const canCallUno = Boolean(
      unoWindow && !unoWindow.calledBySelf && unoWindow.targetPlayerId === viewerId
    );
    const catchablePlayerIds =
      unoWindow &&
      !unoWindow.calledBySelf &&
      unoWindow.targetPlayerId !== viewerId &&
      viewer &&
      !viewer.isEliminated
        ? [unoWindow.targetPlayerId]
        : [];

    return {
      roomId: state.roomId,
      modId: state.modId,
      modName: state.modName,
      modVersion: state.modVersion,
      requiredAssets: state.requiredAssets,
      phase: state.phase,
      roundNumber: state.roundNumber,
      houseRules: state.houseRules,
      viewerId,
      players: publicPlayers,
      drawPileCount: state.drawPile.length,
      discardPileCount: state.discardPile.length,
      topDiscard: state.discardPile[state.discardPile.length - 1] ?? null,
      table: {
        ...state.table,
        pendingInteraction: this.sanitizeInteraction(state.table.pendingInteraction),
      },
      legalCardIds,
      canDraw: isViewerTurn && !state.table.hasDrawnThisTurn,
      canPass: isViewerTurn && state.table.hasDrawnThisTurn,
      canCallUno,
      catchablePlayerIds,
      eventLog: state.eventLog,
    };
  }

  private sanitizeInteraction(
    interaction: PendingInteraction | null
  ): PublicPendingInteraction | null {
    if (!interaction) return null;
    if (interaction.type === 'CHALLENGE_WILD_DRAW4') {
      const { wasBluffing: _secret, ...safe } = interaction;
      return safe;
    }
    if (interaction.type === 'CHOOSE_COLOR') {
      const { secretMeta: _secret, ...safe } = interaction;
      return safe;
    }
    if (interaction.type === 'CUSTOM_MOD') {
      const { secretPayload: _secret, ...safe } = interaction;
      return safe;
    }
    return interaction;
  }

  /** ---------------- 大厅与断线重连处理 ---------------- */

  private handleJoinRoom(
    action: Extract<GameAction, { type: 'JOIN_ROOM' }>
  ): ActionDispatchResult {
    const existing = this.state.players.find(
      (p) => p.playerToken === action.playerToken
    );
    if (existing) {
      const wasDisconnected = !existing.isConnected;
      existing.isConnected = true;
      existing.connected = true;
      existing.lastActiveAt = this.now();
      existing.nickname = action.nickname.trim() || existing.nickname;
      if (action.avatar) existing.avatar = action.avatar;
      if (wasDisconnected) {
        this.emitEvent('PLAYER_RECONNECTED', `${existing.nickname} 重连回到了牌桌`, {
          actorId: existing.id,
        });
      }
      return { ok: true, playerId: existing.id };
    }

    if (this.state.phase !== 'LOBBY') {
      return { ok: false, error: '牌局已经开始，可让房主返回大厅后再加入新座位' };
    }
    if (this.state.players.length >= 10) {
      return { ok: false, error: '房间人数已满（最多 10 人）' };
    }

    const playerId = `p_${this.state.players.length + 1}_${Math.floor(
      this.rng() * 9000 + 1000
    )}`;
    const isFirstHuman =
      !action.isBot && !this.state.players.some((p) => p.isHost);

    const newPlayer: PlayerState = {
      id: playerId,
      playerToken: action.playerToken,
      nickname: action.nickname.trim() || `玩家${this.state.players.length + 1}`,
      avatar: action.avatar ?? '🎴',
      isHost: isFirstHuman,
      isBot: Boolean(action.isBot),
      botDifficulty: action.isBot ? 'normal' : undefined,
      isHosted: false,
      shieldCount: 0,
      isConnected: true,
      connected: true,
      lastActiveAt: this.now(),
      isEliminated: false,
      eliminated: false,
      hand: [],
      score: 0,
    };

    this.state.players.push(newPlayer);
    if (newPlayer.isHost) {
      this.state.hostId = newPlayer.id;
    }
    this.emitEvent('PLAYER_JOINED', `${newPlayer.nickname} 加入了房间`, {
      actorId: playerId,
    });
    return { ok: true, playerId };
  }

  private handleReconnect(playerToken: string): ActionDispatchResult {
    const existing = this.state.players.find((p) => p.playerToken === playerToken);
    if (!existing) {
      return { ok: false, error: '未找到匹配的座位令牌，请重新加入' };
    }
    existing.isConnected = true;
    existing.connected = true;
    existing.lastActiveAt = this.now();
    this.emitEvent('PLAYER_RECONNECTED', `${existing.nickname} 已恢复连接`, {
      actorId: existing.id,
    });
    return { ok: true, playerId: existing.id };
  }

  private handleSetPlayerConnected(
    actorId: string,
    isConnected: boolean
  ): ActionDispatchResult {
    const target = this.state.players.find((p) => p.id === actorId);
    if (!target) return { ok: false, error: '玩家不存在' };
    target.isConnected = isConnected;
    target.connected = isConnected;
    if (isConnected) {
      target.lastActiveAt = this.now();
    }
    return { ok: true };
  }

  private handleSyncPlayerPresence(
    playerId: string,
    connected: boolean,
    timestamp?: number
  ): ActionDispatchResult {
    const target = this.state.players.find((p) => p.id === playerId);
    if (!target) return { ok: false, error: '玩家不存在' };
    target.connected = connected;
    target.isConnected = connected;
    if (connected) {
      target.lastActiveAt = timestamp ?? this.now();
    }
    return { ok: true };
  }

  private handleLeaveRoom(actorId: string): ActionDispatchResult {
    const idx = this.state.players.findIndex((p) => p.id === actorId);
    if (idx === -1) return { ok: false, error: '玩家不在房间内' };
    const target = this.state.players[idx];

    if (this.state.phase === 'LOBBY') {
      this.state.players.splice(idx, 1);
      if (target.isHost) {
        target.isHost = false;
        const nextHost = this.state.players.find((p) => !p.isBot) ?? this.state.players[0];
        if (nextHost) {
          nextHost.isHost = true;
          this.state.hostId = nextHost.id;
        } else {
          this.state.hostId = null;
        }
      }
    } else {
      target.isConnected = false;
      target.connected = false;
    }

    this.emitEvent('PLAYER_LEFT', `${target.nickname} 离开了房间`, {
      actorId,
    });
    return { ok: true };
  }

  /** ---------------- AI 机器人席位 / 临时托管 / 同步自动步进 ---------------- */

  private handleAddBot(
    actorId: string,
    difficulty?: 'normal' | 'aggressive',
    nickname?: string
  ): ActionDispatchResult {
    if (this.state.phase !== 'LOBBY') {
      return { ok: false, error: '仅可在准备大厅添加 AI 机器人' };
    }
    if (!this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可添加 AI 机器人' };
    }
    if (this.state.players.length >= 10) {
      return { ok: false, error: '房间人数已满（最多 10 人）' };
    }

    const usedNames = new Set(this.state.players.map((p) => p.nickname));
    let resolvedName = (nickname ?? '').trim().slice(0, 16);
    if (!resolvedName || usedNames.has(resolvedName)) {
      resolvedName = BOT_PRESET_NAMES.find((name) => !usedNames.has(name)) ?? '';
    }
    if (!resolvedName) {
      let suffix = 1;
      while (usedNames.has(`AI·${suffix}`)) suffix++;
      resolvedName = `AI·${suffix}`;
    }

    const timestamp = this.now();
    const botId = `bot_${timestamp}_${this.botSequence++}`;
    const bot: PlayerState = {
      id: botId,
      playerToken: `bot_token_${timestamp}_${this.botSequence}`,
      nickname: resolvedName,
      avatar: '🤖',
      isHost: false,
      isBot: true,
      botDifficulty: difficulty === 'aggressive' ? 'aggressive' : 'normal',
      isHosted: false,
      shieldCount: 0,
      isConnected: true,
      connected: true,
      lastActiveAt: timestamp,
      isEliminated: false,
      eliminated: false,
      hand: [],
      score: 0,
    };

    this.state.players.push(bot);
    this.emitEvent('PLAYER_JOINED', `${bot.nickname} 作为 AI 陪练加入了房间`, {
      actorId: botId,
      meta: { isBot: true, botDifficulty: bot.botDifficulty },
    });
    return { ok: true, playerId: botId };
  }

  private handleRemoveBot(actorId: string, botPlayerId: string): ActionDispatchResult {
    if (this.state.phase !== 'LOBBY') {
      return { ok: false, error: '仅可在准备大厅移除 AI 机器人' };
    }
    if (!this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可移除 AI 机器人' };
    }
    const idx = this.state.players.findIndex((p) => p.id === botPlayerId);
    if (idx === -1) return { ok: false, error: '目标机器人不存在' };
    const target = this.state.players[idx];
    if (!target.isBot) return { ok: false, error: '仅可移除 AI 机器人座位' };

    this.state.players.splice(idx, 1);
    const shields = (this.state.collabState?.shields ?? {}) as Record<string, number>;
    if (Object.prototype.hasOwnProperty.call(shields, botPlayerId)) {
      delete shields[botPlayerId];
      this.state.collabState.shields = shields;
    }
    this.emitEvent('PLAYER_LEFT', `${target.nickname} 已被房主移出房间`, {
      actorId,
      targetId: botPlayerId,
    });
    return { ok: true };
  }

  private handleTogglePlayerHosting(
    actorId: string,
    hosted?: boolean
  ): ActionDispatchResult {
    const player = this.state.players.find((p) => p.id === actorId);
    if (!player) return { ok: false, error: '玩家不存在' };
    player.isHosted = typeof hosted === 'boolean' ? hosted : !player.isHosted;
    player.lastActiveAt = this.now();
    player.connected = true;
    player.isConnected = true;
    this.emitEvent(
      'MOD_EFFECT',
      player.isHosted
        ? `${player.nickname} 开启了临时托管，AI 将自动代打`
        : `${player.nickname} 已恢复手动操作`,
      { actorId: player.id }
    );
    return { ok: true };
  }

  private handleHostStepBot(
    actorId: string | undefined,
    now?: number,
    force?: boolean
  ): ActionDispatchResult {
    if (actorId && !this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可驱动自动托管步进' };
    }
    const step = this.stepAutomatedTurn(now, force === true);
    if (step.error) return { ok: false, error: step.error };
    return { ok: true };
  }

  private toAutomatedGameAction(
    action: Record<string, unknown>,
    fallbackActorId: string
  ): GameAction | null {
    const type = action.type;
    if (typeof type !== 'string') return null;
    const actorId =
      typeof action.actorId === 'string' ? action.actorId : fallbackActorId;

    // botBrain 返回的是抽象挑战决策，转换为当前引擎的 RESOLVE_INTERACTION 信封
    if (type === 'CHALLENGE_WILD_DRAW4') {
      return {
        type: 'RESOLVE_INTERACTION',
        actorId,
        resolution: {
          type: 'CHALLENGE_WILD_DRAW4',
          decision: action.challenge === true ? 'CHALLENGE' : 'ACCEPT',
        },
      };
    }

    return { ...action, type, actorId } as unknown as GameAction;
  }

  /**
   * 纯同步自动步进：由宿主外层定时器或前端 HOST_STEP_BOT 心跳驱动。
   * 绝不使用 setTimeout / setInterval，100% 兼容 Android QuickJS 裸沙盒。
   */
  public stepAutomatedTurn(now?: number, force = false): AutomatedTurnResult {
    const { state } = this;
    if (state.phase !== 'PLAYING' && state.phase !== 'AWAITING_INTERACTION') {
      return { executed: false };
    }

    const timestamp = typeof now === 'number' ? now : this.now();
    if (
      !force &&
      this.lastAutomatedStepAt !== null &&
      timestamp >= this.lastAutomatedStepAt &&
      timestamp - this.lastAutomatedStepAt < 600
    ) {
      return { executed: false };
    }

    const pending = state.table.pendingInteraction;
    let pendingForBrain: BotPendingInteraction | null = null;
    if (pending) {
      pendingForBrain = {
        type: pending.type,
        actorId:
          'actorId' in pending && typeof pending.actorId === 'string'
            ? pending.actorId
            : pending.actorPlayerId,
      };
    }

    const playersForBrain = state.players.map((p) => {
      const isUnoTarget = state.table.unoWindow?.targetPlayerId === p.id;
      const calledBySelf = Boolean(isUnoTarget && state.table.unoWindow?.calledBySelf);
      return {
        id: p.id,
        nickname: p.nickname,
        hand: p.hand as unknown as BotCardLike[],
        isBot: p.isBot,
        botDifficulty: p.botDifficulty,
        isHosted: p.isHosted,
        connected: p.connected ?? p.isConnected,
        lastActiveAt: p.lastActiveAt,
        eliminated: p.isEliminated,
        unoCalled: calledBySelf,
        unoVulnerable: Boolean(isUnoTarget && !calledBySelf),
      };
    });

    const automationOptions = {
      now: timestamp,
      autoHostAfkEnabled: state.houseRules.autoHostAfk !== false,
      afkTimeoutMs: 30_000,
    };

    let chosen = computeNextAutomatedAction(
      {
        phase: 'playing',
        modId: state.modId,
        currentSide: state.table.activeSide,
        activeColor: state.table.activeColor,
        activeValue: String(state.table.activeValue),
        direction: state.table.direction,
        pendingDrawCount: state.table.pendingDrawCount,
        activePenaltyTier: state.table.activePenaltyTier,
        currentTurnPlayerId:
          state.players[state.table.currentPlayerIndex]?.id ?? '',
        players: playersForBrain,
        pendingInteraction: pendingForBrain,
        canPlayCard: (playerId, card) => {
          const p = state.players.find((player) => player.id === playerId);
          if (!p) return false;
          const actual = p.hand.find((c) => c.id === card.id);
          if (!actual) return false;
          return this.validatePlayInternal(p, actual).decision === 'ALLOW';
        },
        rng: this.rng,
      },
      automationOptions
    );

    // botBrain 的默认决策表未覆盖开局/交互产生的纯选色窗口，由引擎补齐自动选择
    if (!chosen && pending?.type === 'CHOOSE_COLOR') {
      const pendingActor = state.players.find((p) => p.id === pending.actorPlayerId);
      if (
        pendingActor &&
        shouldAutomatePlayer({
          player: {
            id: pendingActor.id,
            nickname: pendingActor.nickname,
            hand: pendingActor.hand as unknown as BotCardLike[],
            isBot: pendingActor.isBot,
            botDifficulty: pendingActor.botDifficulty,
            isHosted: pendingActor.isHosted,
            connected: pendingActor.connected ?? pendingActor.isConnected,
            lastActiveAt: pendingActor.lastActiveAt,
            eliminated: pendingActor.isEliminated,
          },
          ...automationOptions,
        })
      ) {
        const picked = pickBestColorForHand(
          pendingActor.hand as unknown as BotCardLike[],
          state.table.activeSide,
          undefined,
          false,
          this.rng
        );
        const color = pending.availableColors.includes(picked as never)
          ? picked
          : pending.availableColors[0];
        if (color) {
          chosen = {
            actorId: pendingActor.id,
            action: {
              type: 'RESOLVE_INTERACTION',
              actorId: pendingActor.id,
              resolution: { type: 'CHOOSE_COLOR', color },
            },
          };
        }
      }
    }

    if (!chosen) return { executed: false };

    const action = this.toAutomatedGameAction(chosen.action, chosen.actorId);
    if (!action) {
      return { executed: false, actorId: chosen.actorId, error: 'AI 返回了无效动作' };
    }

    const dispatchAutomated = (nextAction: GameAction): ActionDispatchResult => {
      this.automatedDispatchDepth += 1;
      try {
        return this.dispatch(nextAction);
      } finally {
        this.automatedDispatchDepth -= 1;
      }
    };

    let result = dispatchAutomated(action);
    let executedActionType = action.type;
    let fallbackPass = false;

    // 摸牌后若引擎仍停留在本回合，自动衔接过牌，避免 AI 回合卡死
    if (
      !result.ok &&
      action.type === 'DRAW_CARD' &&
      this.state.phase === 'PLAYING' &&
      this.state.table.hasDrawnThisTurn
    ) {
      const passRes = dispatchAutomated({
        type: 'PASS_AFTER_DRAW',
        actorId: action.actorId,
      });
      if (passRes.ok) {
        result = passRes;
        fallbackPass = true;
      }
    }

    if (!result.ok) {
      return {
        executed: false,
        actorId: chosen.actorId,
        actionType: action.type,
        error: result.error ?? '自动动作执行失败',
      };
    }

    let followUpExecuted = false;
    if (chosen.followUpAction) {
      const followUp = this.toAutomatedGameAction(
        chosen.followUpAction,
        chosen.actorId
      );
      if (followUp) {
        followUpExecuted = dispatchAutomated(followUp).ok;
      }
    }

    // 机器人 / 托管座位的最近活跃仅用于 UI 展示；AFK 真人不刷新，以便持续接管
    const automatedActor = this.state.players.find((p) => p.id === chosen.actorId);
    if (automatedActor && (automatedActor.isBot || automatedActor.isHosted)) {
      automatedActor.lastActiveAt = timestamp;
    }

    this.lastAutomatedStepAt = timestamp;
    return {
      executed: true,
      actorId: chosen.actorId,
      actionType: fallbackPass ? 'PASS_AFTER_DRAW' : executedActionType,
      followUpExecuted,
    };
  }

  private handleKickPlayer(
    actorId: string,
    targetPlayerId: string
  ): ActionDispatchResult {
    if (this.state.phase !== 'LOBBY') {
      return { ok: false, error: '仅可在准备大厅移除座位' };
    }
    if (!this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可移除座位' };
    }
    if (actorId === targetPlayerId) {
      return { ok: false, error: '不能移除自己' };
    }
    const idx = this.state.players.findIndex((p) => p.id === targetPlayerId);
    if (idx === -1) return { ok: false, error: '目标座位不存在' };
    const removed = this.state.players.splice(idx, 1)[0];
    this.emitEvent('PLAYER_LEFT', `${removed.nickname} 已被移出房间`, {
      actorId,
      targetId: targetPlayerId,
    });
    return { ok: true };
  }

  /** ---------------- 房主控场管理（强制重开 / 局中踢人） ---------------- */

  private isHostActor(actorId: string): boolean {
    if (!actorId) return false;
    if (this.state.hostId && this.state.hostId !== actorId) return false;
    const actor = this.state.players.find((p) => p.id === actorId);
    return Boolean(actor?.isHost);
  }

  private handleHostRestartGame(
    actorId: string,
    mode: HostRestartMode
  ): ActionDispatchResult {
    if (!this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可以强制重开牌局' };
    }

    if (mode === 'lobby' || this.state.players.length < 2) {
      this.resetRoomToLobby(
        actorId,
        mode === 'lobby'
          ? '房主已将房间带回准备大厅'
          : '人数不足 2 人，已退回准备大厅'
      );
      return { ok: true };
    }

    // 直接重新洗牌发牌：startNewRound 会完整重建牌堆、回合上下文、UNO 窗口与交互锁
    this.emitEvent('MOD_EFFECT', '房主强制重开了当前牌局，立即重新洗牌发牌', {
      actorId,
    });
    this.startNewRound();
    return { ok: true };
  }

  private handleHostKickPlayer(
    actorId: string,
    targetPlayerId: string
  ): ActionDispatchResult {
    if (!this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可以踢出玩家' };
    }
    if (actorId === targetPlayerId) {
      return { ok: false, error: '房主不能踢出自己' };
    }

    const targetIndex = this.state.players.findIndex((p) => p.id === targetPlayerId);
    if (targetIndex === -1) {
      return { ok: false, error: '目标玩家不在房间内' };
    }

    const playersCountBefore = this.state.players.length;
    const phaseBefore = this.state.phase;
    const currentTurnIndex = this.state.table.currentPlayerIndex;
    const direction = this.state.table.direction;
    const wasInGame = phaseBefore !== 'LOBBY';

    const target = this.state.players[targetIndex];
    const kickedHand = target.hand;
    const kickedNickname = target.nickname;

    // 移除座位并清理引擎内的 playerToken -> playerId 绑定
    this.state.players.splice(targetIndex, 1);
    target.hand = [];
    target.playerToken = '';

    this.emitEvent('PLAYER_LEFT', `${kickedNickname} 已被房主移出房间`, {
      actorId,
      targetId: targetPlayerId,
    });

    if (wasInGame) {
      // 牌库守恒：将被踢玩家手牌原地洗回摸牌堆
      recycleKickedHandIntoDeck(this.state.drawPile, kickedHand, this.rng);

      // 清理与被踢玩家直接关联的质疑/选色/目标/UNO 挂起锁
      this.clearLocksForRemovedPlayer(targetPlayerId);

      if (this.state.table.roundWinnerId === targetPlayerId) {
        this.state.table.roundWinnerId = null;
      }
      if (this.state.table.gameWinnerId === targetPlayerId) {
        this.state.table.gameWinnerId = null;
      }

      if (this.state.players.length < 2) {
        this.resetRoomToLobby(actorId, '人数不足 2 人，牌局已结束并退回准备大厅');
      } else {
        this.state.table.currentPlayerIndex = computeTurnIndexAfterKick({
          playersCountBefore,
          kickedIndex: targetIndex,
          currentTurnIndex,
          direction,
        });

        if (targetIndex === currentTurnIndex) {
          this.state.table.hasDrawnThisTurn = false;
          this.state.table.drawnPlayableCardId = null;
        }

        this.normalizeCurrentTurnIndex();

        // No Mercy 多人淘汰场景：踢人后仅剩 1 名未淘汰幸存者时直接判胜
        if (
          phaseBefore === 'PLAYING' ||
          phaseBefore === 'AWAITING_INTERACTION'
        ) {
          const survivors = this.getActivePlayersInternal();
          if (survivors.length === 1) {
            this.finishRound(survivors[0]);
          } else if (survivors.length === 0) {
            this.resetRoomToLobby(
              actorId,
              '所有玩家均已被淘汰，牌局已结束并退回准备大厅'
            );
          }
        }
      }
    }

    return { ok: true };
  }

  /** 清空当前牌局全部临时状态并回到准备大厅（保留座位与累计积分） */
  private resetRoomToLobby(actorId: string, message: string): void {
    this.state.phase = 'LOBBY';
    this.state.drawPile = [];
    this.state.discardPile = [];
    this.state.collabState = getCollabModById(this.state.modId)?.initCollabState?.() ?? {};
    this.lastAutomatedStepAt = null;

    for (const p of this.state.players) {
      p.hand = [];
      p.isEliminated = false;
      p.eliminated = false;
      p.visibleBackFaces = undefined;
      p.shieldCount = 0;
    }
    this.syncCollabShieldSnapshots();

    const initialColors = this.mod.getSelectableColors('light');
    this.state.table = {
      activeSide: 'light',
      currentSide: 'light',
      activeColor: initialColors[0] ?? 'red',
      activeValue: '0',
      direction: 1,
      currentPlayerIndex: 0,
      pendingDrawStack: 0,
      pendingDrawCount: 0,
      activePenaltyTier: 0,
      pendingDrawSourceValue: null,
      hasDrawnThisTurn: false,
      drawnPlayableCardId: null,
      unoWindow: null,
      pendingInteraction: null,
      roundWinnerId: null,
      gameWinnerId: null,
      customSlots: {},
    };

    this.emitEvent('MOD_EFFECT', message, { actorId });
  }

  private clearLocksForRemovedPlayer(playerId: string): void {
    const { table } = this.state;
    const pending = table.pendingInteraction;
    if (pending) {
      const involvesRemovedPlayer =
        pending.actorPlayerId === playerId ||
        (pending.type === 'CHALLENGE_WILD_DRAW4' &&
          pending.offenderPlayerId === playerId) ||
        (pending.type === 'CHOOSE_TARGET_PLAYER' &&
          pending.candidatePlayerIds.includes(playerId)) ||
        (pending.type === 'CHOOSE_SWAP_TARGET' &&
          pending.candidatePlayerIds.includes(playerId));

      if (involvesRemovedPlayer) {
        table.pendingInteraction = null;
        if (this.state.phase === 'AWAITING_INTERACTION') {
          this.state.phase = 'PLAYING';
        }
        table.pendingDrawStack = 0;
        table.pendingDrawCount = 0;
        table.activePenaltyTier = 0;
        table.pendingDrawSourceValue = null;
        table.hasDrawnThisTurn = false;
        table.drawnPlayableCardId = null;
      }
    }

    if (table.unoWindow?.targetPlayerId === playerId) {
      table.unoWindow = null;
    }
  }

  private normalizeCurrentTurnIndex(): void {
    const total = this.state.players.length;
    if (total === 0) {
      this.state.table.currentPlayerIndex = 0;
      return;
    }

    let idx = ((this.state.table.currentPlayerIndex % total) + total) % total;
    let guard = 0;
    while (this.state.players[idx]?.isEliminated && guard < total) {
      idx = (idx + this.state.table.direction + total) % total;
      guard++;
    }
    this.state.table.currentPlayerIndex = idx;
  }

  private handleReturnToLobby(actorId: string): ActionDispatchResult {
    if (!this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可以返回准备大厅' };
    }
    this.resetRoomToLobby(
      actorId,
      '房主已将房间带回准备大厅，可调整房规或邀请新朋友入座'
    );
    return { ok: true };
  }

  private applyHouseRulesPatch(patch: Partial<HouseRules>): void {
    this.state.houseRules = {
      ...this.state.houseRules,
      ...patch,
    };
    if (this.state.houseRules.mercyLimit < 0) {
      this.state.houseRules.mercyLimit = 0;
    }
  }

  private handleUpdateHouseRules(
    actorId: string,
    patch: Partial<HouseRules>
  ): ActionDispatchResult {
    if (!this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可修改房规配置' };
    }
    if (this.state.phase !== 'LOBBY') {
      // 牌局进行中仅允许房主开/关「断线超时自动托管」，其他房规仍锁定至大厅
      const keys = Object.keys(patch);
      if (
        keys.length > 0 &&
        keys.every((key) => key === 'autoHostAfk') &&
        typeof patch.autoHostAfk === 'boolean'
      ) {
        this.applyHouseRulesPatch({ autoHostAfk: patch.autoHostAfk });
        return { ok: true };
      }
      return { ok: false, error: '仅可在准备大厅修改房规' };
    }
    this.applyHouseRulesPatch(patch);
    return { ok: true };
  }

  private handleSelectMod(
    actorId: string,
    modId: string,
    rules?: Partial<HouseRules>
  ): ActionDispatchResult {
    if (this.state.phase !== 'LOBBY') {
      return { ok: false, error: '仅可在准备大厅切换玩法规则包' };
    }
    if (!this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可切换玩法规则包' };
    }
    const targetMod = getModById(modId);
    if (!targetMod) {
      return { ok: false, error: '该玩法模组尚未解锁或不存在' };
    }
    const switched = this.switchMod(targetMod);
    if (!switched.ok) return switched;
    if (rules) this.applyHouseRulesPatch(rules);
    return { ok: true };
  }

  private handleUpdateRoomRules(
    actorId: string,
    modId?: string,
    rules?: Partial<HouseRules>
  ): ActionDispatchResult {
    if (this.state.phase !== 'LOBBY') {
      return { ok: false, error: '仅可在准备大厅调整房间规则' };
    }
    if (!this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可调整房间规则' };
    }
    if (modId && modId !== this.state.modId) {
      const targetMod = getModById(modId);
      if (!targetMod) {
        return { ok: false, error: '该玩法模组尚未解锁或不存在' };
      }
      const switched = this.switchMod(targetMod);
      if (!switched.ok) return switched;
    }
    if (rules) this.applyHouseRulesPatch(rules);
    return { ok: true };
  }

  /** ---------------- 开局发牌与回合推进 ---------------- */

  private handleStartGame(actorId: string, resetScores: boolean): ActionDispatchResult {
    if (!this.isHostActor(actorId)) {
      return { ok: false, error: '仅房主可以开始牌局' };
    }
    if (this.state.players.length < 2) {
      return { ok: false, error: '至少需要 2 名玩家（可添加 AI 机器人补位）才能开局' };
    }
    if (
      resetScores &&
      this.state.phase !== 'LOBBY' &&
      this.state.phase !== 'GAME_OVER'
    ) {
      return { ok: false, error: '当前牌局正在进行中' };
    }
    if (!resetScores && this.state.phase !== 'ROUND_END') {
      return { ok: false, error: '当前不在局间结算阶段' };
    }

    if (resetScores) {
      this.state.roundNumber = 0;
      this.state.table.gameWinnerId = null;
      for (const p of this.state.players) {
        p.score = 0;
      }
    }

    this.startNewRound();
    return { ok: true };
  }

  private startNewRound(): void {
    const { state } = this;
    state.roundNumber += 1;
    state.phase = 'PLAYING';
    state.drawPile = this.shuffle([...this.mod.buildDeck(this.rng)]);
    state.discardPile = [];
    state.collabState = getCollabModById(state.modId)?.initCollabState?.() ?? {};
    this.lastAutomatedStepAt = null;

    for (const p of state.players) {
      p.hand = [];
      p.isEliminated = false;
      p.eliminated = false;
      p.visibleBackFaces = undefined;
    }
    this.syncCollabShieldSnapshots();

    state.table = {
      activeSide: 'light',
      currentSide: 'light',
      activeColor: this.mod.getSelectableColors('light')[0] ?? 'red',
      activeValue: '0',
      direction: 1,
      currentPlayerIndex: (state.roundNumber - 1) % state.players.length,
      pendingDrawStack: 0,
      pendingDrawCount: 0,
      activePenaltyTier: 0,
      pendingDrawSourceValue: null,
      hasDrawnThisTurn: false,
      drawnPlayableCardId: null,
      unoWindow: null,
      pendingInteraction: null,
      roundWinnerId: null,
      gameWinnerId: null,
      customSlots: {},
    };

    const handSize = Math.max(1, state.houseRules.initialHandSize);
    for (let i = 0; i < handSize; i++) {
      for (const p of state.players) {
        const card = state.drawPile.pop();
        if (card) p.hand.push(card);
      }
    }

    this.emitEvent('ROUND_STARTED', `第 ${state.roundNumber} 局开始，已完成发牌`);

    const mutator = this.createMutator();
    let safetyCounter = 0;
    while (state.drawPile.length > 0 && safetyCounter < 20) {
      safetyCounter++;
      const openingCard = state.drawPile.pop()!;
      const openingFace = getActiveFace(openingCard, state.table.activeSide);

      state.table.activeValue = openingFace.value;
      if (openingFace.color !== 'wild') {
        state.table.activeColor = openingFace.color;
      }

      const hookRes = this.mod.hooks.onOpeningCard?.({
        state,
        card: openingCard,
        face: openingFace,
        mutator,
      }) ?? { action: 'ACCEPT', initialTurnAdvanceSteps: 0 };

      if (hookRes.action === 'REDRAW') {
        state.drawPile.push(openingCard);
        this.shuffle(state.drawPile);
        continue;
      }

      state.discardPile.push(openingCard);
      if (hookRes.initialTurnAdvanceSteps && hookRes.initialTurnAdvanceSteps > 0) {
        this.advanceTurnInternal(hookRes.initialTurnAdvanceSteps);
      } else if (state.phase === 'PLAYING') {
        this.runTurnStartHook();
      }
      break;
    }
  }

  /** ---------------- 出牌、摸牌与 UNO 响应 ---------------- */

  private validatePlayInternal(player: PlayerState, card: Card): PlayValidationResult {
    const { state } = this;
    if (player.isEliminated) {
      return { decision: 'DENY', reason: '你已在本局淘汰出局' };
    }

    if (state.phase === 'AWAITING_INTERACTION') {
      const pending = state.table.pendingInteraction;
      const canOverrideWithStack =
        pending?.type === 'CHALLENGE_WILD_DRAW4' &&
        pending.actorPlayerId === player.id &&
        state.houseRules.allowStacking;
      if (!canOverrideWithStack) {
        return { decision: 'DENY', reason: '请先完成当前桌面弹窗交互' };
      }
    } else if (state.phase !== 'PLAYING') {
      return { decision: 'DENY', reason: '当前不在出牌阶段' };
    }

    const currentPlayer = state.players[state.table.currentPlayerIndex];
    const isCurrentTurn = currentPlayer?.id === player.id;
    const face = getActiveFace(card, state.table.activeSide);
    const topDiscard = state.discardPile[state.discardPile.length - 1] ?? null;

    return (
      this.mod.hooks.onValidatePlay?.({
        state,
        player,
        card,
        face,
        topDiscard,
        isCurrentTurn,
      }) ?? { decision: 'DENY', reason: '未定义出牌校验规则' }
    );
  }

  private handlePlayCard(
    action: Extract<GameAction, { type: 'PLAY_CARD' }>
  ): ActionDispatchResult {
    const { state } = this;
    const playerIndex = state.players.findIndex((p) => p.id === action.actorId);
    if (playerIndex === -1) return { ok: false, error: '玩家不存在' };
    const player = state.players[playerIndex];

    const cardIndex = player.hand.findIndex((c) => c.id === action.cardId);
    if (cardIndex === -1) return { ok: false, error: '手牌中不存在该卡牌' };
    const card = player.hand[cardIndex];

    const validation = this.validatePlayInternal(player, card);
    if (validation.decision !== 'ALLOW') {
      return {
        ok: false,
        error: validation.decision === 'DENY' ? validation.reason : '当前不可打出该牌',
      };
    }

    if (
      state.phase === 'AWAITING_INTERACTION' &&
      state.table.pendingInteraction?.type === 'CHALLENGE_WILD_DRAW4'
    ) {
      state.table.pendingInteraction = null;
      state.phase = 'PLAYING';
    }

    const face = getActiveFace(card, state.table.activeSide);
    const selectableColors = this.mod.getSelectableColors(state.table.activeSide);
    if (action.chosenColor && !selectableColors.includes(action.chosenColor)) {
      return { ok: false, error: '指定的颜色在当前牌面下无效' };
    }

    const priorColor = state.table.activeColor;
    const wasBluffing = player.hand.some(
      (c) =>
        c.id !== card.id && getActiveFace(c, state.table.activeSide).color === priorColor
    );

    state.table.unoWindow = null;

    if (validation.isJumpIn) {
      state.table.currentPlayerIndex = playerIndex;
      this.emitEvent('JUMP_IN_PLAYED', `${player.nickname} 触发同牌抢出！`, {
        actorId: player.id,
        meta: { cardId: card.id },
      });
    }

    player.hand.splice(cardIndex, 1);
    state.discardPile.push(card);
    state.table.hasDrawnThisTurn = false;
    state.table.drawnPlayableCardId = null;
    state.table.activeValue = face.value;
    if (face.color !== 'wild') {
      state.table.activeColor = face.color;
    }

    this.emitEvent('CARD_PLAYED', `${player.nickname} 打出了 [${face.color} ${face.value}]`, {
      actorId: player.id,
      meta: { cardId: card.id, color: face.color, value: face.value },
    });

    const mutator = this.createMutator();
    this.mod.hooks.onHandChange?.({
      state,
      player,
      reason: 'PLAY',
      mutator,
    });

    if (player.hand.length === 0) {
      this.settleWinningDrawCardPenalty(face.value, mutator);
      this.finishRound(player);
      return { ok: true };
    }

    if (player.hand.length === 1) {
      const preCalled = Boolean(action.sayUno);
      state.table.unoWindow = {
        targetPlayerId: player.id,
        calledBySelf: preCalled,
      };
      if (preCalled) {
        this.emitEvent('UNO_CALLED', `${player.nickname} 大喊了一声 UNO！`, {
          actorId: player.id,
        });
      }
    }

    const effectRes = this.mod.hooks.onCardEffect?.({
      state,
      actor: player,
      card,
      face,
      priorColor,
      chosenColor: action.chosenColor,
      targetPlayerId: action.targetPlayerId,
      wasBluffing,
      mutator,
    }) ?? { handled: true, turnAdvanceSteps: 1 };

    if ((player.hand.length as number) === 0 && state.phase === 'PLAYING') {
      this.finishRound(player);
      return { ok: true };
    }

    // 同色全弃等效果可能把 >1 张手牌直接压到 1 张，此时补开 UNO 判定窗口
    if (
      player.hand.length === 1 &&
      state.phase === 'PLAYING' &&
      !state.table.unoWindow
    ) {
      state.table.unoWindow = {
        targetPlayerId: player.id,
        calledBySelf: false,
      };
    }

    if (state.phase === 'PLAYING' && (effectRes.turnAdvanceSteps ?? 1) > 0) {
      this.advanceTurnInternal(effectRes.turnAdvanceSteps ?? 1);
    }

    return { ok: true };
  }

  private settleWinningDrawCardPenalty(
    lastCardValue: Card['lightFace']['value'],
    mutator: EngineMutator
  ): void {
    const { table } = this.state;
    let extraDraw = 0;
    if (lastCardValue === 'draw1') extraDraw = 1;
    else if (lastCardValue === 'draw2') extraDraw = 2;
    else if (lastCardValue === 'wild_draw2') extraDraw = 2;
    else if (
      lastCardValue === 'wild_draw4' ||
      lastCardValue === 'draw4' ||
      lastCardValue === 'wild_reverse_draw4'
    ) {
      extraDraw = 4;
    } else if (lastCardValue === 'draw5') extraDraw = 5;
    else if (lastCardValue === 'draw6' || lastCardValue === 'wild_draw6') extraDraw = 6;
    else if (lastCardValue === 'draw10' || lastCardValue === 'wild_draw10') extraDraw = 10;

    const totalPenalty = table.pendingDrawStack + extraDraw;
    if (totalPenalty > 0) {
      const victim = mutator.getNextActivePlayer(1);
      mutator.drawCards(victim.id, totalPenalty, 'FINAL_CARD_PENALTY');
      table.pendingDrawStack = 0;
      table.pendingDrawCount = 0;
      table.activePenaltyTier = 0;
      table.pendingDrawSourceValue = null;
    }
  }

  private handleDrawCard(actorId: string): ActionDispatchResult {
    const { state } = this;
    if (state.phase !== 'PLAYING') {
      return { ok: false, error: '当前存在未完成的交互，无法摸牌' };
    }
    const currentPlayer = state.players[state.table.currentPlayerIndex];
    if (!currentPlayer || currentPlayer.id !== actorId) {
      return { ok: false, error: '还没轮到你的回合' };
    }
    if (state.table.hasDrawnThisTurn) {
      return { ok: false, error: '本回合已摸过牌，请打出刚摸到的牌或点击结束回合' };
    }

    state.table.unoWindow = null;

    if (state.table.pendingDrawStack > 0) {
      const count = state.table.pendingDrawStack;
      state.table.pendingDrawStack = 0;
      state.table.pendingDrawCount = 0;
      state.table.activePenaltyTier = 0;
      state.table.pendingDrawSourceValue = null;
      this.drawCardsInternal(currentPlayer.id, count, 'PENALTY_STACK');
      this.advanceTurnInternal(1);
      return { ok: true };
    }

    if (state.houseRules.drawUntilPlayable) {
      let playableCard: Card | null = null;
      while (!currentPlayer.isEliminated) {
        const drawn = this.drawCardsInternal(currentPlayer.id, 1, 'TURN_DRAW');
        if (drawn.length === 0) break;
        const candidate = drawn[0];
        if (this.validatePlayInternal(currentPlayer, candidate).decision === 'ALLOW') {
          playableCard = candidate;
          break;
        }
      }

      if (currentPlayer.isEliminated || !playableCard) {
        this.advanceTurnInternal(1);
        return { ok: true };
      }

      state.table.hasDrawnThisTurn = true;
      state.table.drawnPlayableCardId = playableCard.id;
      return { ok: true };
    }

    const drawn = this.drawCardsInternal(currentPlayer.id, 1, 'TURN_DRAW');
    if (currentPlayer.isEliminated || drawn.length === 0) {
      this.advanceTurnInternal(1);
      return { ok: true };
    }

    const drawnCard = drawn[0];
    if (this.validatePlayInternal(currentPlayer, drawnCard).decision === 'ALLOW') {
      state.table.hasDrawnThisTurn = true;
      state.table.drawnPlayableCardId = drawnCard.id;
    } else {
      this.advanceTurnInternal(1);
    }

    return { ok: true };
  }

  private handlePassAfterDraw(actorId: string): ActionDispatchResult {
    const { state } = this;
    if (state.phase !== 'PLAYING') {
      return { ok: false, error: '当前不在常规出牌阶段' };
    }
    const currentPlayer = state.players[state.table.currentPlayerIndex];
    if (!currentPlayer || currentPlayer.id !== actorId) {
      return { ok: false, error: '还没轮到你的回合' };
    }
    if (!state.table.hasDrawnThisTurn) {
      return { ok: false, error: '必须先摸牌后才能选择跳过出牌' };
    }

    state.table.hasDrawnThisTurn = false;
    state.table.drawnPlayableCardId = null;
    this.emitEvent('TURN_PASSED', `${currentPlayer.nickname} 摸牌后选择保留手牌结束回合`, {
      actorId,
    });
    this.advanceTurnInternal(1);
    return { ok: true };
  }

  private handleCallUno(actorId: string): ActionDispatchResult {
    const win = this.state.table.unoWindow;
    if (!win || win.targetPlayerId !== actorId) {
      return { ok: false, error: '当前无需喊 UNO' };
    }
    if (win.calledBySelf) {
      return { ok: true };
    }
    win.calledBySelf = true;
    const player = this.state.players.find((p) => p.id === actorId);
    this.emitEvent('UNO_CALLED', `${player?.nickname ?? '玩家'} 及时喊出了 UNO！`, {
      actorId,
    });
    return { ok: true };
  }

  private handleCatchUno(actorId: string, targetPlayerId?: string): ActionDispatchResult {
    const win = this.state.table.unoWindow;
    if (!win || win.calledBySelf) {
      return { ok: false, error: '当前没有可举报漏喊 UNO 的目标' };
    }
    const targetId = targetPlayerId ?? win.targetPlayerId;
    if (targetId !== win.targetPlayerId) {
      return { ok: false, error: '该玩家未处于漏喊 UNO 状态' };
    }
    if (actorId === targetId) {
      return { ok: false, error: '不能举报自己漏喊 UNO' };
    }
    const catcher = this.state.players.find((p) => p.id === actorId);
    const offender = this.state.players.find((p) => p.id === targetId);
    if (!catcher || catcher.isEliminated || !offender) {
      return { ok: false, error: '无效的举报操作' };
    }

    this.state.table.unoWindow = null;
    this.drawCardsInternal(offender.id, 2, 'UNO_CAUGHT_PENALTY');
    this.emitEvent(
      'UNO_CAUGHT',
      `${catcher.nickname} 抓到了 ${offender.nickname} 漏喊 UNO！${offender.nickname} 被罚摸 2 张牌`,
      { actorId: catcher.id, targetId: offender.id }
    );
    return { ok: true };
  }

  private handleResolveInteraction(
    actorId: string,
    resolution: Extract<GameAction, { type: 'RESOLVE_INTERACTION' }>['resolution']
  ): ActionDispatchResult {
    const { state } = this;
    const pending = state.table.pendingInteraction;
    if (state.phase !== 'AWAITING_INTERACTION' || !pending) {
      return { ok: false, error: '当前没有待处理的交互弹窗' };
    }
    if (pending.actorPlayerId !== actorId) {
      return { ok: false, error: '当前交互需要等待其他指定玩家确认' };
    }
    const actor = state.players.find((p) => p.id === actorId);
    if (!actor) return { ok: false, error: '玩家不存在' };

    const handled = this.mod.hooks.onResolveInteraction?.({
      state,
      actor,
      resolution,
      mutator: this.createMutator(),
    });

    if (!handled) {
      return { ok: false, error: '交互参数不合法或不被当前规则支持' };
    }
    return { ok: true };
  }

  /** ---------------- 底层牌堆维护与辅助方法 ---------------- */

  private isPenaltyDrawReason(reason: string): boolean {
    if (!reason) return false;
    if (
      reason === 'TURN_DRAW' ||
      reason === 'EFFECT_DRAW' ||
      reason === 'COLLAB_EFFECT' ||
      reason === 'COLOR_ROULETTE'
    ) {
      return false;
    }
    return (
      reason.includes('PENALTY') ||
      reason.includes('DRAW') ||
      reason.includes('BLUFF_CAUGHT') ||
      reason.includes('CHALLENGE_FAILED') ||
      reason.includes('WILD_DRAW')
    );
  }

  private drawCardsInternal(playerId: string, count: number, reason: string): Card[] {
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player || player.isEliminated || count <= 0) return [];

    // 联名版护盾等在「即将承受罚牌」时拦截本次罚抽张数
    let effectiveCount = count;
    if (this.isPenaltyDrawReason(reason)) {
      const collabSpec = getCollabModById(this.state.modId);
      if (collabSpec?.onBeforePenaltyDraw) {
        const adjusted = collabSpec.onBeforePenaltyDraw({
          victimPlayerId: player.id,
          victimNickname: player.nickname,
          incomingDrawCount: effectiveCount,
          collabState: this.state.collabState,
          appendLog: (message) =>
            this.emitEvent('MOD_EFFECT', message, { targetId: player.id }),
        });
        if (Number.isFinite(adjusted)) {
          effectiveCount = Math.max(0, Math.floor(adjusted));
        }
        this.syncCollabShieldSnapshots();
      }
    }

    if (effectiveCount <= 0) {
      this.state.table.pendingDrawStack = 0;
      this.state.table.pendingDrawCount = 0;
      this.state.table.activePenaltyTier = 0;
      this.state.table.pendingDrawSourceValue = null;
      return [];
    }

    const drawn: Card[] = [];
    for (let i = 0; i < effectiveCount; i++) {
      if (this.state.drawPile.length === 0) {
        this.replenishDrawPileFromDiscard();
      }
      if (this.state.drawPile.length === 0) {
        break;
      }
      const card = this.state.drawPile.pop()!;
      player.hand.push(card);
      drawn.push(card);
    }

    if (drawn.length > 0) {
      if (
        player.hand.length > 1 &&
        this.state.table.unoWindow?.targetPlayerId === player.id
      ) {
        this.state.table.unoWindow = null;
      }

      this.emitEvent('CARDS_DRAWN', `${player.nickname} 摸了 ${drawn.length} 张牌`, {
        actorId: player.id,
        meta: { count: drawn.length, reason },
      });

      this.mod.hooks.onHandChange?.({
        state: this.state,
        player,
        reason: reason.includes('PENALTY') ? 'PENALTY' : 'DRAW',
        mutator: this.createMutator(),
      });

      const survivors = this.getActivePlayersInternal();
      if (
        survivors.length === 1 &&
        this.state.phase !== 'ROUND_END' &&
        this.state.phase !== 'GAME_OVER'
      ) {
        this.finishRound(survivors[0]);
      }
    }

    return drawn;
  }

  private replenishDrawPileFromDiscard(): void {
    if (this.state.discardPile.length <= 1) return;
    const topCard = this.state.discardPile.pop()!;
    const recycled = this.state.discardPile.splice(0, this.state.discardPile.length);
    this.state.discardPile.push(topCard);
    this.state.drawPile = this.shuffle(recycled);
    this.emitEvent('DECK_RESHUFFLED', '摸牌堆已耗尽，弃牌堆已重新洗匀补充');
  }

  private getActivePlayersInternal(): PlayerState[] {
    return this.state.players.filter((p) => !p.isEliminated);
  }

  private getNextActivePlayerIndex(fromIndex: number, steps = 1): number {
    const total = this.state.players.length;
    if (total === 0) return 0;
    let idx = fromIndex;
    let moved = 0;
    let guard = 0;

    while (moved < steps && guard < total * (steps + 2)) {
      guard++;
      idx = (idx + this.state.table.direction + total) % total;
      if (!this.state.players[idx].isEliminated) {
        moved++;
      }
    }
    return idx;
  }

  private advanceTurnInternal(steps = 1): void {
    if (this.state.phase === 'ROUND_END' || this.state.phase === 'GAME_OVER') return;
    this.state.table.hasDrawnThisTurn = false;
    this.state.table.drawnPlayableCardId = null;
    this.state.table.currentPlayerIndex = this.getNextActivePlayerIndex(
      this.state.table.currentPlayerIndex,
      steps
    );
    this.runTurnStartHook();
  }

  private runTurnStartHook(): void {
    const currentPlayer = this.state.players[this.state.table.currentPlayerIndex];
    if (!currentPlayer || currentPlayer.isEliminated) return;
    this.mod.hooks.onTurnStart?.({
      state: this.state,
      currentPlayer,
      mutator: this.createMutator(),
    });
  }

  private syncCollabShieldSnapshots(): void {
    const shields = (
      getCollabModById(this.state.modId)
        ? ((this.state.collabState?.shields ?? {}) as Record<string, number>)
        : {}
    );
    for (const player of this.state.players) {
      const count = Number(shields[player.id] ?? 0);
      player.shieldCount = Number.isFinite(count) ? count : 0;
    }
  }

  private eliminatePlayerInternal(playerId: string, reason?: string): void {
    const { state } = this;
    const player = state.players.find((p) => p.id === playerId);
    if (!player || player.isEliminated) return;

    const handCount = player.hand.length;
    player.isEliminated = true;
    player.eliminated = true;

    // 手牌洗回摸牌堆，保持牌库总量守恒并避免死亡手牌遗留在座位上
    recycleKickedHandIntoDeck(state.drawPile, player.hand, this.rng);

    if (state.table.unoWindow?.targetPlayerId === playerId) {
      state.table.unoWindow = null;
    }

    this.emitEvent(
      'PLAYER_ELIMINATED',
      reason ?? `${player.nickname} 手牌达到 ${handCount} 张，触发慈悲规则爆牌淘汰！`,
      { targetId: playerId, meta: { handCount } }
    );

    const survivors = this.getActivePlayersInternal();
    if (state.phase === 'ROUND_END' || state.phase === 'GAME_OVER') return;
    if (survivors.length === 1) {
      this.finishRound(survivors[0]);
    } else if (survivors.length === 0) {
      state.phase = 'GAME_OVER';
      state.table.gameWinnerId = null;
    }
  }

  private finishRound(winner: PlayerState): void {
    const { state } = this;
    state.table.pendingInteraction = null;
    state.table.unoWindow = null;
    state.table.hasDrawnThisTurn = false;
    state.table.drawnPlayableCardId = null;
    state.table.pendingDrawStack = 0;
    state.table.pendingDrawCount = 0;
    state.table.activePenaltyTier = 0;
    state.table.pendingDrawSourceValue = null;
    state.table.roundWinnerId = winner.id;

    this.mod.hooks.onRoundEnd?.({
      state,
      winner,
      mutator: this.createMutator(),
    });

    const target = state.houseRules.targetScore;
    if (target <= 0 || winner.score >= target) {
      state.phase = 'GAME_OVER';
      state.table.gameWinnerId = winner.id;
      this.emitEvent(
        'ROUND_ENDED',
        `${winner.nickname} 赢得本局并取得最终胜利！（总分：${winner.score}）`,
        { actorId: winner.id }
      );
    } else {
      state.phase = 'ROUND_END';
      this.emitEvent(
        'ROUND_ENDED',
        `${winner.nickname} 赢得第 ${state.roundNumber} 局！（当前总分：${winner.score}/${target}）`,
        { actorId: winner.id }
      );
    }
  }

  private createMutator(): EngineMutator {
    return {
      drawCards: (playerId, count, reason = 'EFFECT_DRAW') =>
        this.drawCardsInternal(playerId, count, reason),
      advanceTurn: (steps = 1) => this.advanceTurnInternal(steps),
      getNextActivePlayer: (steps = 1, fromIndex = this.state.table.currentPlayerIndex) =>
        this.state.players[this.getNextActivePlayerIndex(fromIndex, steps)],
      getActivePlayers: () => this.getActivePlayersInternal(),
      eliminatePlayer: (playerId, reason) =>
        this.eliminatePlayerInternal(playerId, reason),
      emitEvent: (type, message, extra) => this.emitEvent(type, message, extra),
    };
  }

  private emitEvent(
    type: GameEvent['type'],
    message: string,
    extra?: { actorId?: string; targetId?: string; meta?: Record<string, unknown> }
  ): void {
    this.state.eventLog.push({
      id: this.eventSeq++,
      timestamp: this.now(),
      type,
      message,
      actorId: extra?.actorId,
      targetId: extra?.targetId,
      meta: extra?.meta,
    });
    if (this.state.eventLog.length > MAX_EVENT_LOG) {
      this.state.eventLog.splice(0, this.state.eventLog.length - MAX_EVENT_LOG);
    }
  }

  private shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    return items;
  }

  private generateShortCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(this.rng() * chars.length)];
    }
    return code;
  }
}
