// packages/web-client/src/components/LobbyScreen.tsx
import React, { useState } from 'react';
import {
  ClientGameView,
  COLLAB_MOD_REGISTRY,
  GameAction,
  HostControlCommand,
  HostNetworkInfo,
  HouseRules,
} from '@uno-party/game-core';
import { UiStyleMode } from '../utils/appearanceTheme';
import { BotAndAudioControls } from './BotAndAudioControls';
import {
  FlatBookIcon,
  FlatCloseIcon,
  FlatPaletteIcon,
  FlatPlusIcon,
  FlatSettingsIcon,
  FlatVolumeOffIcon,
  FlatVolumeOnIcon,
} from './FlatIcons';
import { HostControlPanel } from './HostControlPanel';
import { InvitePanel } from './InvitePanel';

interface LobbyScreenProps {
  view: ClientGameView;
  hostInfo: HostNetworkInfo | null;
  soundMuted: boolean;
  playerToken: string;
  uiStyle: UiStyleMode;
  onOpenRulebook: () => void;
  onOpenAppearance: () => void;
  onShutdownSuccess: () => void;
  onToggleSound: () => void;
  onEditProfile: () => void;
  onAction: (action: GameAction) => void;
  onHostControl: (cmd: HostControlCommand) => void;
  onToast: (msg: string) => void;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  view,
  hostInfo,
  soundMuted,
  playerToken,
  uiStyle,
  onOpenRulebook,
  onOpenAppearance,
  onShutdownSuccess,
  onToggleSound,
  onEditProfile,
  onAction,
  onHostControl,
  onToast,
}) => {
  const [mobileTab, setMobileTab] = useState<'SEATS' | 'RULES' | 'INVITE'>('SEATS');

  const viewer = view.players.find((p) => p.id === view.viewerId);
  const isHost = Boolean(viewer?.isHost);
  const isFlat = uiStyle === 'flat';
  const rules = view.houseRules;
  const isClassicLike =
    view.modId === 'classic' ||
    view.modId === 'uno-classic' ||
    view.modId === 'uno-collab-superstar' ||
    Boolean(
      COLLAB_MOD_REGISTRY.find(
        (spec) => spec.id === view.modId && spec.baseDeck === 'classic'
      )
    );

  const toggleRule = (key: keyof HouseRules, value: boolean | number) => {
    if (!isHost) return;
    onAction({
      type: 'UPDATE_HOUSE_RULES',
      actorId: view.viewerId,
      rules: { [key]: value },
    });
  };

  const hostMods = hostInfo?.availableMods ?? [
    {
      modId: view.modId,
      modName: view.modName,
      version: view.modVersion,
      description: '',
      available: true,
      badge: '当前模式',
    },
  ];
  // 自动遍历 COLLAB_MOD_REGISTRY，确保任何新注册的联名版无需改 UI 即出现在大厅
  const mods = [
    ...hostMods,
    ...COLLAB_MOD_REGISTRY.filter(
      (spec) => !hostMods.some((m) => m.modId === spec.id)
    ).map((spec) => ({
      modId: spec.id,
      modName: spec.name,
      version: '1.0.0',
      description: spec.description,
      available: true,
      badge: spec.theme.badgeLabel,
    })),
  ];

  return (
    <div className="lobby-shell">
      <header className="lobby-topbar glass-panel">
        <div className="lobby-title-group">
          <span className="mini-uno-badge">UNO</span>
          <div>
            <h2>{view.modName}</h2>
            <span className="subtle-meta">
              房间码 {view.roomId} · 已入座 {view.players.length}/10 人
            </span>
          </div>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="icon-btn inline-icon-btn"
            onClick={onOpenRulebook}
          >
            {isFlat ? <FlatBookIcon size={15} /> : null}
            <span>{isFlat ? '规则' : '📖 规则'}</span>
          </button>
          <button
            type="button"
            className="icon-btn inline-icon-btn"
            onClick={onOpenAppearance}
          >
            {isFlat ? <FlatPaletteIcon size={15} /> : null}
            <span>{isFlat ? '外观' : '🎨 外观'}</span>
          </button>
          <button
            type="button"
            className="icon-btn inline-icon-btn"
            onClick={onToggleSound}
          >
            {isFlat ? (
              soundMuted ? (
                <FlatVolumeOffIcon size={15} />
              ) : (
                <FlatVolumeOnIcon size={15} />
              )
            ) : null}
            <span>
              {isFlat
                ? soundMuted
                  ? '静音'
                  : '音效'
                : soundMuted
                  ? '🔇 静音'
                  : '🔊 音效'}
            </span>
          </button>
          <button type="button" className="icon-btn" onClick={onEditProfile}>
            {viewer?.avatar} 改名
          </button>
        </div>
      </header>

      {/* 手机竖屏专属三栏切换条 (PC 与手机横屏双栏时自动隐藏或全显) */}
      <nav className="lobby-mobile-tabs">
        <button
          type="button"
          className={`seg-tab ${mobileTab === 'SEATS' ? 'is-active' : ''}`}
          onClick={() => setMobileTab('SEATS')}
        >
          {isFlat ? `座位 (${view.players.length})` : `👥 座位 (${view.players.length})`}
        </button>
        <button
          type="button"
          className={`seg-tab ${mobileTab === 'RULES' ? 'is-active' : ''}`}
          onClick={() => setMobileTab('RULES')}
        >
          {isFlat ? (
            <>
              <FlatSettingsIcon size={14} />
              <span>玩法与房规</span>
            </>
          ) : (
            '⚙️ 玩法与房规'
          )}
        </button>
        <button
          type="button"
          className={`seg-tab ${mobileTab === 'INVITE' ? 'is-active' : ''}`}
          onClick={() => setMobileTab('INVITE')}
        >
          {isFlat ? '扫码与远程' : '📡 扫码与远程'}
        </button>
      </nav>

      <main className="lobby-grid">
        <div className="lobby-main-col">
          {/* 座位列表模块 */}
          <section
            className={`glass-panel lobby-section ${
              mobileTab !== 'SEATS' ? 'hide-on-mobile-portrait' : ''
            }`}
          >
            <div className="panel-header-row">
              <h3>
                {isFlat
                  ? `牌桌座位 (${view.players.length}/10)`
                  : `👥 牌桌座位 (${view.players.length}/10)`}
              </h3>
              {isHost && view.players.length < 10 ? (
                <button
                  type="button"
                  className="secondary-btn inline-icon-btn"
                  onClick={() => onHostControl({ command: 'ADD_BOT' })}
                >
                  {isFlat ? <FlatPlusIcon size={14} /> : null}
                  <span>{isFlat ? '添加 AI 机器人' : '🤖 + 添加 AI 机器人'}</span>
                </button>
              ) : null}
            </div>

            <div className="seats-grid">
              {view.players.map((p, idx) => (
                <div
                  key={p.id}
                  className={`seat-card ${p.id === view.viewerId ? 'is-self' : ''} ${
                    !p.isConnected ? 'is-offline' : ''
                  }`}
                >
                  <div className="seat-avatar">{p.avatar}</div>
                  <div className="seat-info">
                    <div className="seat-name-row">
                      <span className="seat-number">#{idx + 1}</span>
                      <span className="seat-nickname">{p.nickname}</span>
                      {p.id === view.viewerId ? (
                        <span className="tag-pill tag-self">我</span>
                      ) : null}
                      {p.isHost ? (
                        <span className="tag-pill tag-host">
                          {isFlat ? '房主' : '👑 房主'}
                        </span>
                      ) : null}
                      {p.isBot ? <span className="tag-pill tag-bot">AI</span> : null}
                    </div>
                    <span className="seat-status">
                      {p.isConnected
                        ? isFlat
                          ? '在线准备就绪'
                          : '🟢 在线准备就绪'
                        : isFlat
                          ? '暂时离线（重连保留座位）'
                          : '🟠 切后台/暂时离线（重连保留座位）'}
                    </span>
                  </div>
                  {isHost && p.id !== view.viewerId ? (
                    <button
                      type="button"
                      className="kick-btn"
                      title="移出座位"
                      onClick={() =>
                        onAction({
                          type: 'KICK_PLAYER',
                          actorId: view.viewerId,
                          targetPlayerId: p.id,
                        })
                      }
                    >
                      {isFlat ? <FlatCloseIcon size={14} /> : '✕'}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </section>

          {/* 房主控场管理区：强制重开 / 踢人 / 安全关服 */}
          {isHost ? (
            <section className="glass-panel lobby-section">
              <HostControlPanel
                isHost={isHost}
                selfId={view.viewerId}
                playerToken={playerToken}
                phase="lobby"
                uiStyle={uiStyle}
                players={view.players.map((p) => ({
                  id: p.id,
                  nickname: p.nickname,
                  cardCount: p.handCount,
                  connected: p.connected ?? p.isConnected,
                  lastActiveAt: p.lastActiveAt,
                }))}
                onDispatchAction={(action) =>
                  onAction({
                    ...action,
                    actorId: view.viewerId,
                  } as unknown as GameAction)
                }
                onShutdownSuccess={onShutdownSuccess}
              />
            </section>
          ) : null}

          {/* 音效 / 个人托管 / 房主 AI 陪练控制区 */}
          <section className="glass-panel lobby-section">
            <BotAndAudioControls
              isHost={isHost}
              phase="lobby"
              uiStyle={uiStyle}
              soundMuted={soundMuted}
              onToggleSound={onToggleSound}
              selfIsHosted={Boolean(viewer?.isHosted)}
              autoHostAfkEnabled={rules.autoHostAfk !== false}
              players={view.players.map((p) => ({
                id: p.id,
                nickname: p.nickname,
                isBot: p.isBot,
                isHosted: p.isHosted,
              }))}
              maxPlayers={10}
              onAddBot={(difficulty) =>
                onAction({
                  type: 'ADD_BOT',
                  actorId: view.viewerId,
                  difficulty,
                })
              }
              onRemoveBot={(botPlayerId) =>
                onAction({
                  type: 'REMOVE_BOT',
                  actorId: view.viewerId,
                  botPlayerId,
                })
              }
              onToggleSelfHosting={(hosted) =>
                onAction({
                  type: 'TOGGLE_PLAYER_HOSTING',
                  actorId: view.viewerId,
                  hosted,
                })
              }
              onToggleAutoHostAfk={(enabled) =>
                toggleRule('autoHostAfk', enabled)
              }
            />
          </section>

          {/* 玩法选择与细项房规模块 */}
          <section
            className={`glass-panel lobby-section ${
              mobileTab !== 'RULES' ? 'hide-on-mobile-portrait' : ''
            }`}
          >
            <div className="panel-header-row">
              <h3>{isFlat ? '玩法规则包与细项房规' : '🎴 玩法规则包与细项房规'}</h3>
              <div className="panel-header-tools">
                {!isHost ? <span className="subtle-meta">仅房主可调整</span> : null}
                <button
                  type="button"
                  className="secondary-btn inline-icon-btn lobby-rulebook-btn"
                  onClick={onOpenRulebook}
                >
                  {isFlat ? <FlatBookIcon size={14} /> : null}
                  <span>{isFlat ? '规则说明书' : '📖 规则说明书'}</span>
                </button>
              </div>
            </div>

            <div className="mod-cards-grid">
              {mods.map((m) => {
                const selected = m.modId === view.modId;
                const collabSpec = COLLAB_MOD_REGISTRY.find(
                  (spec) => spec.id === m.modId
                );
                return (
                  <button
                    key={m.modId}
                    type="button"
                    disabled={!isHost || !m.available}
                    className={`mod-card ${selected ? 'is-selected' : ''} ${
                      !m.available ? 'is-locked' : ''
                    }`}
                    style={
                      !isFlat && collabSpec
                        ? {
                            borderColor: selected
                              ? collabSpec.theme.accentHex
                              : `${collabSpec.theme.primaryHex}88`,
                            boxShadow: selected
                              ? `0 0 20px ${collabSpec.theme.accentHex}44`
                              : undefined,
                          }
                        : undefined
                    }
                    onClick={() => {
                      if (isHost && m.available && !selected) {
                        onAction({
                          type: 'SELECT_MOD',
                          actorId: view.viewerId,
                          modId: m.modId,
                        });
                      }
                    }}
                  >
                    <div className="mod-card-head">
                      <strong>{m.modName}</strong>
                      {m.badge ? <span className="mod-badge">{m.badge}</span> : null}
                    </div>
                    <p>{m.description}</p>
                  </button>
                );
              })}
            </div>

            <div className="rules-toggles-grid">
              {view.modId !== 'flip' ? (
                <label className="rule-switch">
                  <div>
                    <strong>允许罚牌叠加 (+2/+4/+6/+10)</strong>
                    <span>
                      {view.modId === 'no-mercy'
                        ? '下家可用同级或更高等级的罚牌继续叠加传递'
                        : '被罚牌时可打出同级或更高级罚牌传给下家'}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={rules.allowStacking}
                    disabled={!isHost}
                    onChange={(e) => toggleRule('allowStacking', e.target.checked)}
                  />
                </label>
              ) : null}

              {isClassicLike ? (
                <>
                  <label className="rule-switch">
                    <div>
                      <strong>允许 +4 叠在 +2 之上</strong>
                      <span>开启叠牌时，可用王牌 +4 接住上家的 +2</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={rules.allowWildDraw4OnDraw2}
                      disabled={!isHost || !rules.allowStacking}
                      onChange={(e) =>
                        toggleRule('allowWildDraw4OnDraw2', e.target.checked)
                      }
                    />
                  </label>

                  <label className="rule-switch">
                    <div>
                      <strong>+4 合法性质疑机制</strong>
                      <span>下家可质疑 +4 虚张声势：抓中罚上家 4 张，误判反罚 6 张</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={rules.enableWildDraw4Challenge}
                      disabled={!isHost}
                      onChange={(e) =>
                        toggleRule('enableWildDraw4Challenge', e.target.checked)
                      }
                    />
                  </label>
                </>
              ) : null}

              <label className="rule-switch">
                <div>
                  <strong>摸到能出为止</strong>
                  <span>无牌可出点击摸牌时，持续抽牌直到抽到合法可出牌为止</span>
                </div>
                <input
                  type="checkbox"
                  checked={rules.drawUntilPlayable}
                  disabled={!isHost}
                  onChange={(e) => toggleRule('drawUntilPlayable', e.target.checked)}
                />
              </label>

              <label className="rule-switch">
                <div>
                  <strong>同牌跨回合抢出 (Jump-in)</strong>
                  <span>持有与弃牌堆顶颜色和符号完全一致的牌时可随时插队抢出</span>
                </div>
                <input
                  type="checkbox"
                  checked={rules.allowJumpIn}
                  disabled={!isHost}
                  onChange={(e) => toggleRule('allowJumpIn', e.target.checked)}
                />
              </label>

              {view.modId === 'flip' ? (
                <label className="rule-switch">
                  <div>
                    <strong>公开手牌背面（拟真模式）</strong>
                    <span>
                      开启后其他玩家仅能看到你手牌朝外的非激活面（背面），绝不泄露当前激活面与真实卡牌 ID
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={rules.revealBackFace}
                    disabled={!isHost}
                    onChange={(e) => toggleRule('revealBackFace', e.target.checked)}
                  />
                </label>
              ) : null}

              {view.modId === 'no-mercy' ? (
                <div className="rule-select-row">
                  <div>
                    <strong>{isFlat ? '慈悲爆牌淘汰线' : '💥 慈悲爆牌淘汰线'}</strong>
                    <span>任一玩家手牌达到该张数立即爆牌出局，仅剩 1 名幸存者时直接判胜</span>
                  </div>
                  <div className="chip-group">
                    {[20, 25, 30].map((limit) => (
                      <button
                        key={limit}
                        type="button"
                        disabled={!isHost}
                        className={`chip-btn ${rules.mercyLimit === limit ? 'is-active' : ''}`}
                        onClick={() => toggleRule('mercyLimit', limit)}
                      >
                        {limit} 张
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="rule-select-row">
                <div>
                  <strong>起始手牌张数</strong>
                  <span>每位玩家开局初始分发的卡牌数量</span>
                </div>
                <div className="chip-group">
                  {[5, 7, 10].map((num) => (
                    <button
                      key={num}
                      type="button"
                      disabled={!isHost}
                      className={`chip-btn ${rules.initialHandSize === num ? 'is-active' : ''}`}
                      onClick={() => toggleRule('initialHandSize', num)}
                    >
                      {num} 张
                    </button>
                  ))}
                </div>
              </div>

              <div className="rule-select-row">
                <div>
                  <strong>胜利结算赛制</strong>
                  <span>单局清空手牌即胜，或多局累计积分达标获胜</span>
                </div>
                <div className="chip-group">
                  {[
                    { label: '单局决胜', score: 0 },
                    { label: '200 分制', score: 200 },
                    { label: '500 分制', score: 500 },
                  ].map((opt) => (
                    <button
                      key={opt.score}
                      type="button"
                      disabled={!isHost}
                      className={`chip-btn ${rules.targetScore === opt.score ? 'is-active' : ''}`}
                      onClick={() => toggleRule('targetScore', opt.score)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* 右侧邀请与公网穿透专栏 */}
        <aside
          className={`lobby-side-col ${
            mobileTab !== 'INVITE' ? 'hide-on-mobile-portrait' : ''
          }`}
        >
          <InvitePanel
            hostInfo={hostInfo}
            isHost={isHost}
            uiStyle={uiStyle}
            onHostControl={onHostControl}
            onToast={onToast}
          />
        </aside>
      </main>

      <footer className="lobby-bottom-bar glass-panel">
        {isHost ? (
          <>
            <span className="bottom-hint">
              {view.players.length < 2
                ? isFlat
                  ? '独自测试可先点上方「添加 AI 机器人」，或扫码邀朋友进房'
                  : '💡 独自测试可先点上方「+ 添加 AI 机器人」，或扫码邀朋友进房'
                : `已就绪 ${view.players.length} 名玩家，随时可以发牌开局`}
            </span>
            <button
              type="button"
              className="primary-btn primary-btn--large"
              disabled={view.players.length < 2}
              onClick={() =>
                onAction({
                  type: 'START_GAME',
                  actorId: view.viewerId,
                })
              }
            >
              {isFlat
                ? `开始发牌 (${view.players.length} 人局)`
                : `🚀 开始发牌 (${view.players.length} 人局)`}
            </button>
          </>
        ) : (
          <span className="bottom-hint">
            {isFlat
              ? '已入座，正在等待房主开始牌局...'
              : '⏳ 已入座，正在等待房主开始牌局...'}
          </span>
        )}
      </footer>
    </div>
  );
};
