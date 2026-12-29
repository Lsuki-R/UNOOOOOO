// packages/web-client/src/components/RulebookModal.tsx
// 全模式规则说明书弹窗：
// - 竖屏 & PC：顶部模式切换 + 三栏标签 + 大字号高对比滚动阅读区（概览横幅随正文自然上滚，不死占可视高度）
// - 手机横屏：自动切换为「单行紧凑顶栏（内联三栏标签）+ 左侧玩法导航栏 + 右侧全高大字阅读区」

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getRulebookByModId,
  HouseRules,
  listAllRulebooks,
  ModRulebook,
  RulebookHouseRuleItem,
} from '@uno-party/game-core';
import { UiStyleMode } from '../utils/appearanceTheme';
import { setAndroidHostFloatingVisible } from '../utils/nativeBridge';
import { FlatBookIcon, FlatCheckIcon, FlatCloseIcon } from './FlatIcons';
import { UnoCard } from './UnoCard';

export interface RulebookModalProps {
  open: boolean;
  onClose: () => void;
  uiStyle: UiStyleMode;
  /** 在房间大厅或牌局内打开时传入当前房间 modId，自动默认选中并标记「当前」 */
  currentModId?: string;
  /** 在房间大厅或牌局内打开时传入当前房间 houseRules，自动标注各项房规已开启/已关闭 */
  currentHouseRules?: HouseRules;
}

type RulebookTab = 'MECHANICS' | 'CARDS' | 'HOUSE_RULES';

const MOD_ID_CANONICAL: Record<string, string> = {
  'uno-classic': 'classic',
  'uno-flip': 'flip',
  'uno-no-mercy': 'no-mercy',
  'collab-superstar': 'uno-collab-superstar',
};

function canonicalModId(modId?: string): string | undefined {
  if (!modId) return undefined;
  return MOD_ID_CANONICAL[modId] ?? modId;
}

function formatCompactModTitle(modId: string, fullName: string): string {
  if (modId === 'no-mercy' || fullName.includes('No Mercy')) {
    return 'UNO 毫不留情版';
  }
  if (modId === 'flip' || fullName.includes('Flip')) {
    return 'UNO Flip! 双面版';
  }
  if (modId === 'classic') {
    return 'UNO 经典标准版';
  }
  return fullName.replace(/^UNO\s*联名示范\s*[·・-]\s*/, '联名 · ');
}

function formatLiveHouseRuleStatus(
  item: RulebookHouseRuleItem,
  rules: HouseRules
): { text: string; active: boolean } {
  const raw = rules[item.key];
  if (typeof raw === 'boolean') {
    return {
      text: raw ? '当前已开启' : '当前已关闭',
      active: raw,
    };
  }
  if (item.key === 'targetScore') {
    const score = Number(raw ?? 0);
    return {
      text: score > 0 ? `当前：${score} 分积分制` : '当前：单局决胜',
      active: true,
    };
  }
  if (item.key === 'mercyLimit' || item.key === 'initialHandSize') {
    return {
      text: `当前：${Number(raw)} 张`,
      active: true,
    };
  }
  return {
    text: `当前：${String(raw)}`,
    active: true,
  };
}

export const RulebookModal: React.FC<RulebookModalProps> = ({
  open,
  onClose,
  uiStyle,
  currentModId,
  currentHouseRules,
}) => {
  const rulebooks = useMemo(() => listAllRulebooks(), []);
  const normalizedRoomModId = canonicalModId(currentModId);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);

  const [selectedModId, setSelectedModId] = useState<string>(() => {
    const matched = normalizedRoomModId
      ? getRulebookByModId(normalizedRoomModId)?.modId
      : undefined;
    return matched ?? rulebooks[0]?.modId ?? 'classic';
  });
  const [activeTab, setActiveTab] = useState<RulebookTab>('MECHANICS');

  useEffect(() => {
    if (!open) return;
    const matched = normalizedRoomModId
      ? getRulebookByModId(normalizedRoomModId)?.modId
      : undefined;
    if (matched) {
      setSelectedModId(matched);
    }
    setActiveTab('MECHANICS');
  }, [open, normalizedRoomModId]);

  useEffect(() => {
    if (!open) return;
    setAndroidHostFloatingVisible(false);
    return () => {
      setAndroidHostFloatingVisible(true);
    };
  }, [open]);

  useEffect(() => {
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0;
    }
  }, [selectedModId, activeTab, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || rulebooks.length === 0) return null;

  const activeBook: ModRulebook =
    rulebooks.find((b) => b.modId === selectedModId) ?? rulebooks[0];
  const isCurrentRoomMod = Boolean(
    normalizedRoomModId && activeBook.modId === normalizedRoomModId
  );

  const renderSectionTabs = (extraClassName: string) => (
    <div className={`segmented-tabs rulebook-subtabs ${extraClassName}`}>
      <button
        type="button"
        className={`seg-tab ${activeTab === 'MECHANICS' ? 'is-active' : ''}`}
        onClick={() => setActiveTab('MECHANICS')}
      >
        核心机制 ({activeBook.coreMechanics.length})
      </button>
      <button
        type="button"
        className={`seg-tab ${activeTab === 'CARDS' ? 'is-active' : ''}`}
        onClick={() => setActiveTab('CARDS')}
      >
        特殊牌图鉴 ({activeBook.specialCards.length})
      </button>
      <button
        type="button"
        className={`seg-tab ${activeTab === 'HOUSE_RULES' ? 'is-active' : ''}`}
        onClick={() => setActiveTab('HOUSE_RULES')}
      >
        房规说明 ({activeBook.houseRules.length})
      </button>
    </div>
  );

  return (
    <div
      className="modal-backdrop modal-backdrop--overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="UNO 全模式规则说明书"
    >
      <div
        className="modal-sheet modal-sheet--xl rulebook-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />

        <div className="overlay-modal-header rulebook-top-header">
          <div className="overlay-modal-title">
            {uiStyle === 'flat' ? <FlatBookIcon size={18} /> : <span>📖</span>}
            <h3>规则说明书</h3>
          </div>

          {renderSectionTabs('rulebook-subtabs--landscape')}

          <button
            type="button"
            className="modal-close-btn modal-close-pill"
            onClick={onClose}
            aria-label="关闭规则说明书"
          >
            {uiStyle === 'flat' ? <FlatCloseIcon size={15} /> : <span>✕</span>}
            <span className="modal-close-label">关闭</span>
          </button>
        </div>

        <div className="rulebook-workspace">
          <div
            className="rulebook-mod-switcher"
            role="tablist"
            aria-label="选择 UNO 玩法"
          >
            {rulebooks.map((book) => {
              const isSelected = book.modId === activeBook.modId;
              const isRoomCurrent =
                Boolean(normalizedRoomModId) && book.modId === normalizedRoomModId;

              return (
                <button
                  key={book.modId}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`rulebook-mod-pill ${isSelected ? 'is-active' : ''}`}
                  onClick={() => setSelectedModId(book.modId)}
                >
                  <span className="rulebook-mod-pill-name">
                    {formatCompactModTitle(book.modId, book.modName)}
                  </span>
                  {isRoomCurrent ? (
                    <em className="rulebook-current-tag">当前</em>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="rulebook-main-pane">
            {renderSectionTabs('rulebook-subtabs--portrait')}

            <div ref={bodyScrollRef} className="rulebook-body-scroll">
              <div className="rulebook-hero-box">
                <div className="rulebook-hero-head">
                  <div className="rulebook-hero-titles">
                    <strong>{activeBook.modName}</strong>
                    <span className="rulebook-deck-badge">{activeBook.deckTag}</span>
                    <span className="rulebook-type-badge">{activeBook.badge}</span>
                  </div>
                </div>
                <p className="rulebook-hero-summary">{activeBook.summary}</p>
              </div>

              {activeTab === 'MECHANICS' ? (
                <div className="rulebook-mechanics-pane">
                  <div className="rulebook-overview-grid">
                    <div className="rulebook-info-card">
                      <span className="rulebook-info-label">牌库构成</span>
                      <p>{activeBook.deckComposition}</p>
                    </div>
                    <div className="rulebook-info-card">
                      <span className="rulebook-info-label">获胜与结算条件</span>
                      <p>{activeBook.winCondition}</p>
                    </div>
                  </div>

                  <div className="rulebook-steps-list">
                    {activeBook.coreMechanics.map((item) => (
                      <div key={item.step} className="rulebook-step-card">
                        <span className="rulebook-step-index">{item.step}</span>
                        <div className="rulebook-step-content">
                          <h4>{item.title}</h4>
                          <p>{item.detail}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {activeTab === 'CARDS' ? (
                <div className="rulebook-cards-list">
                  {activeBook.specialCards.map((entry) => (
                    <div key={entry.id} className="rulebook-card-row">
                      <div className="rulebook-card-thumb" aria-hidden="true">
                        <UnoCard
                          card={entry.previewCard}
                          side={entry.side}
                          modId={activeBook.modId}
                          size="sm"
                        />
                      </div>
                      <div className="rulebook-card-detail">
                        <div className="rulebook-card-head">
                          <strong>{entry.title}</strong>
                          <span className="rulebook-card-cat">
                            {entry.categoryBadge}
                          </span>
                        </div>
                        <div className="rulebook-card-meta">
                          <span>张数：{entry.countLabel}</span>
                          <span>计分：{entry.scoreLabel}</span>
                          <span>色系：{entry.colorLabel}</span>
                        </div>
                        <p>{entry.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {activeTab === 'HOUSE_RULES' ? (
                <div className="rulebook-houserules-list">
                  {currentHouseRules && !isCurrentRoomMod ? (
                    <div className="rulebook-room-note">
                      提示：当前房间正在运行其他玩法，以下展示本模式的默认房规说明。
                    </div>
                  ) : null}
                  {activeBook.houseRules.map((item) => {
                    const live =
                      currentHouseRules && isCurrentRoomMod
                        ? formatLiveHouseRuleStatus(item, currentHouseRules)
                        : null;

                    return (
                      <div key={item.key} className="rulebook-houserule-card">
                        <div className="rulebook-houserule-head">
                          <strong>{item.title}</strong>
                          {live ? (
                            <span
                              className={`rulebook-live-status ${
                                live.active ? 'is-on' : 'is-off'
                              }`}
                            >
                              {uiStyle === 'flat' && live.active ? (
                                <FlatCheckIcon size={12} />
                              ) : null}
                              {live.text}
                            </span>
                          ) : (
                            <span className="rulebook-default-status">
                              {item.defaultLabel}
                            </span>
                          )}
                        </div>
                        <p>{item.description}</p>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="overlay-modal-footer">
          <button
            type="button"
            className="secondary-btn full-width-btn"
            onClick={onClose}
          >
            关闭说明书，继续游戏
          </button>
        </div>
      </div>
    </div>
  );
};
