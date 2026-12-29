import React from 'react';
import { UiStyleMode } from '../utils/appearanceTheme';

export interface ColorOptionItem {
  id: string;
  label: string;
  hex: string;
}

export const LIGHT_COLOR_OPTIONS: readonly ColorOptionItem[] = [
  { id: 'red', label: '红 Red', hex: '#ef4444' },
  { id: 'yellow', label: '黄 Yellow', hex: '#eab308' },
  { id: 'green', label: '绿 Green', hex: '#22c55e' },
  { id: 'blue', label: '蓝 Blue', hex: '#3b82f6' },
];

export const DARK_COLOR_OPTIONS: readonly ColorOptionItem[] = [
  { id: 'pink', label: '粉 Pink', hex: '#ec4899' },
  { id: 'teal', label: '青 Teal', hex: '#14b8a6' },
  { id: 'orange', label: '橙 Orange', hex: '#f97316' },
  { id: 'purple', label: '紫 Purple', hex: '#a855f7' },
];

export interface SideAwareColorPickerProps {
  open: boolean;
  side?: 'light' | 'dark';
  title?: string;
  subtitle?: string;
  onSelectColor: (color: string) => void;
  onCancel?: () => void;
}

/**
 * 自适应双面选色抽屉（兼容经典四色、UNO Flip 黑暗面四色、以及 No Mercy 颜色轮盘盲选）。
 */
export const SideAwareColorPicker: React.FC<SideAwareColorPickerProps> = ({
  open,
  side = 'light',
  title = '选择指定颜色',
  subtitle,
  onSelectColor,
  onCancel,
}) => {
  if (!open) return null;
  const options = side === 'dark' ? DARK_COLOR_OPTIONS : LIGHT_COLOR_OPTIONS;

  return (
    <div className="modal-backdrop variant-picker-backdrop">
      <div
        className={`modal-sheet variant-picker-sheet ${
          side === 'dark' ? 'is-dark-side' : ''
        }`}
      >
        <div className="sheet-handle" />
        <div className="variant-picker-title">{title}</div>
        {subtitle ? (
          <div className="variant-picker-subtitle">{subtitle}</div>
        ) : null}

        <div className="side-color-options-grid">
          {options.map((opt, idx) => (
            <button
              key={opt.id}
              type="button"
              className="side-color-option-btn"
              style={{ '--swatch-hex': opt.hex } as React.CSSProperties}
              onClick={() => onSelectColor(opt.id)}
            >
              <span>{opt.label}</span>
              <span className="side-color-hotkey">[{idx + 1}]</span>
            </button>
          ))}
        </div>

        {onCancel ? (
          <button
            type="button"
            className="secondary-btn full-width-btn"
            onClick={onCancel}
          >
            取消
          </button>
        ) : null}
      </div>
    </div>
  );
};

export interface SwapTargetCandidate {
  id: string;
  nickname: string;
  cardCount: number;
  eliminated?: boolean;
}

export interface TargetPlayerPickerModalProps {
  open: boolean;
  candidates: SwapTargetCandidate[];
  title?: string;
  onSelectTarget: (targetPlayerId: string) => void;
  onCancel?: () => void;
}

/**
 * 毫不留情版「打出 7 指定换牌」目标玩家选择弹窗。
 */
export const TargetPlayerPickerModal: React.FC<TargetPlayerPickerModalProps> = ({
  open,
  candidates,
  title = '打出 7：选择一名玩家交换全部手牌',
  onSelectTarget,
  onCancel,
}) => {
  if (!open) return null;
  const activeCandidates = candidates.filter((c) => !c.eliminated);

  return (
    <div className="modal-backdrop variant-picker-backdrop">
      <div className="modal-sheet variant-picker-sheet is-swap-target">
        <div className="sheet-handle" />
        <div className="variant-picker-title">{title}</div>

        <div className="swap-candidates-list">
          {activeCandidates.map((p) => (
            <button
              key={p.id}
              type="button"
              className="swap-candidate-btn"
              onClick={() => onSelectTarget(p.id)}
            >
              <span className="swap-candidate-name">{p.nickname}</span>
              <span className="swap-candidate-count">持有 {p.cardCount} 张牌</span>
            </button>
          ))}
        </div>

        {onCancel ? (
          <button
            type="button"
            className="secondary-btn full-width-btn"
            onClick={onCancel}
          >
            取消
          </button>
        ) : null}
      </div>
    </div>
  );
};

export interface VariantStatusBannerProps {
  modId: 'classic' | 'flip' | 'no-mercy' | string;
  currentSide?: 'light' | 'dark';
  pendingDrawCount?: number;
  activePenaltyTier?: number;
  selfHandCount: number;
  mercyLimit?: number;
  selfEliminated?: boolean;
  uiStyle?: UiStyleMode;
}

/**
 * 牌桌顶部/中部动态压迫提示条：
 * - UNO Flip! 显示当前「光明面 / 黑暗面」主题徽章；
 * - UNO 毫不留情版 显示「累计罚牌池 +N（需 >= +Tier 叠加）」与「25张慈悲淘汰警戒进度」。
 */
export const VariantStatusBanner: React.FC<VariantStatusBannerProps> = ({
  modId,
  currentSide = 'light',
  pendingDrawCount = 0,
  activePenaltyTier = 0,
  selfHandCount,
  mercyLimit = 25,
  selfEliminated = false,
}) => {
  const isFlip = modId === 'flip';
  const isNoMercy = modId === 'no-mercy';
  const nearMercyDanger = isNoMercy && !selfEliminated && selfHandCount >= mercyLimit - 7;

  if (!isFlip && !isNoMercy && pendingDrawCount <= 0) {
    return null;
  }

  return (
    <div className="variant-status-banner">
      {isFlip ? (
        <span
          className={`variant-pill variant-pill--side ${
            currentSide === 'dark' ? 'is-dark' : 'is-light'
          }`}
        >
          {currentSide === 'dark' ? '黑暗面 DARK SIDE' : '光明面 LIGHT SIDE'}
        </span>
      ) : null}

      {pendingDrawCount > 0 ? (
        <span className="variant-pill variant-pill--penalty">
          累计罚牌 +{pendingDrawCount}
          {activePenaltyTier > 0 ? `（需 ≥ +${activePenaltyTier} 叠加）` : ''}
        </span>
      ) : null}

      {isNoMercy && selfEliminated ? (
        <span className="variant-pill variant-pill--eliminated">
          已爆牌出局（观战中）
        </span>
      ) : null}

      {nearMercyDanger ? (
        <span
          className={`variant-pill variant-pill--mercy ${
            selfHandCount >= mercyLimit - 3 ? 'is-critical' : ''
          }`}
        >
          爆牌警报：{selfHandCount} / {mercyLimit} 张（满 {mercyLimit} 张直接淘汰）
        </span>
      ) : null}
    </div>
  );
};
