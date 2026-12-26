import React from 'react';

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
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9500,
        background: 'rgba(2, 6, 23, 0.72)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          borderRadius: '18px',
          padding: '18px',
          background: side === 'dark' ? '#1e1b4b' : '#0f172a',
          border:
            side === 'dark'
              ? '1px solid rgba(168, 85, 247, 0.45)'
              : '1px solid rgba(148, 163, 184, 0.25)',
          boxShadow: '0 -10px 30px rgba(0, 0, 0, 0.45)',
          color: '#f8fafc',
        }}
      >
        <div style={{ fontSize: '16px', fontWeight: 700, marginBottom: '4px' }}>
          {title}
        </div>
        {subtitle && (
          <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '14px' }}>
            {subtitle}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: '10px',
            marginTop: subtitle ? '0' : '12px',
          }}
        >
          {options.map((opt, idx) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onSelectColor(opt.id)}
              style={{
                padding: '14px 12px',
                borderRadius: '12px',
                border: '2px solid rgba(255,255,255,0.22)',
                background: opt.hex,
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '14px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                textShadow: '0 1px 2px rgba(0,0,0,0.4)',
              }}
            >
              <span>{opt.label}</span>
              <span style={{ opacity: 0.75, fontSize: '11px' }}>[{idx + 1}]</span>
            </button>
          ))}
        </div>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            style={{
              marginTop: '12px',
              width: '100%',
              padding: '9px',
              borderRadius: '10px',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              background: 'transparent',
              color: '#cbd5e1',
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            取消
          </button>
        )}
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
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9500,
        background: 'rgba(2, 6, 23, 0.75)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          borderRadius: '18px',
          padding: '18px',
          background: '#0f172a',
          border: '1px solid rgba(245, 158, 11, 0.45)',
          color: '#f8fafc',
        }}
      >
        <div style={{ fontSize: '16px', fontWeight: 700, marginBottom: '12px' }}>
          {title}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {activeCandidates.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectTarget(p.id)}
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                border: '1px solid rgba(148, 163, 184, 0.28)',
                background: 'rgba(30, 41, 59, 0.85)',
                color: '#f1f5f9',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                fontSize: '14px',
              }}
            >
              <span style={{ fontWeight: 600 }}>{p.nickname}</span>
              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: '999px',
                  background: 'rgba(245, 158, 11, 0.2)',
                  color: '#fcd34d',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                持有 {p.cardCount} 张牌
              </span>
            </button>
          ))}
        </div>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            style={{
              marginTop: '12px',
              width: '100%',
              padding: '9px',
              borderRadius: '10px',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              background: 'transparent',
              color: '#cbd5e1',
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            取消
          </button>
        )}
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
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '8px',
        padding: '6px 10px',
      }}
    >
      {isFlip && (
        <span
          style={{
            padding: '4px 12px',
            borderRadius: '999px',
            fontSize: '12px',
            fontWeight: 700,
            background:
              currentSide === 'dark'
                ? 'linear-gradient(90deg, #6b21a8, #be185d)'
                : 'linear-gradient(90deg, #0284c7, #2563eb)',
            color: '#ffffff',
            boxShadow: '0 2px 10px rgba(0,0,0,0.3)',
          }}
        >
          {currentSide === 'dark' ? '黑暗面 DARK SIDE' : '光明面 LIGHT SIDE'}
        </span>
      )}

      {pendingDrawCount > 0 && (
        <span
          style={{
            padding: '4px 12px',
            borderRadius: '999px',
            fontSize: '12px',
            fontWeight: 800,
            background: 'rgba(220, 38, 38, 0.9)',
            color: '#ffffff',
            border: '1px solid #fca5a5',
          }}
        >
          累计罚牌 +{pendingDrawCount}
          {activePenaltyTier > 0 ? `（需 ≥ +${activePenaltyTier} 叠加）` : ''}
        </span>
      )}

      {isNoMercy && selfEliminated && (
        <span
          style={{
            padding: '4px 12px',
            borderRadius: '999px',
            fontSize: '12px',
            fontWeight: 700,
            background: 'rgba(71, 85, 105, 0.85)',
            color: '#e2e8f0',
          }}
        >
          已爆牌出局（观战中）
        </span>
      )}

      {nearMercyDanger && (
        <span
          style={{
            padding: '4px 12px',
            borderRadius: '999px',
            fontSize: '12px',
            fontWeight: 700,
            background:
              selfHandCount >= mercyLimit - 3
                ? 'rgba(239, 68, 68, 0.28)'
                : 'rgba(245, 158, 11, 0.22)',
            color: selfHandCount >= mercyLimit - 3 ? '#fca5a5' : '#fcd34d',
            border: '1px solid rgba(239, 68, 68, 0.5)',
          }}
        >
          爆牌警报：{selfHandCount} / {mercyLimit} 张（满 {mercyLimit} 张直接淘汰）
        </span>
      )}
    </div>
  );
};
