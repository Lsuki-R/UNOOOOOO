// packages/web-client/src/components/UnoCard.tsx
import React from 'react';
import { Card, CardSide, CardValue, getActiveFace } from '@uno-party/game-core';
import { getCardCornerLabel, getColorMeta } from '../utils/cardHelpers';

export interface UnoCardProps {
  card: Card;
  side: CardSide;
  /** 当前规则包 ID，用于加载 /collab/<modId>/<assetKey>.svg|.png 联名插画 */
  modId?: string;
  size?: 'sm' | 'md' | 'lg';
  playable?: boolean;
  dimmed?: boolean;
  selected?: boolean;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onTouchStart?: (e: React.TouchEvent<HTMLButtonElement>) => void;
  onTouchMove?: (e: React.TouchEvent<HTMLButtonElement>) => void;
  onTouchEnd?: (e: React.TouchEvent<HTMLButtonElement>) => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

function renderDrawStackGraphic(label: string): React.ReactNode {
  return (
    <svg viewBox="0 0 64 64" className="uno-card-svg">
      <rect
        x="12"
        y="14"
        width="25"
        height="36"
        rx="5"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        transform="rotate(-12 24 32)"
      />
      <rect
        x="26"
        y="12"
        width="25"
        height="36"
        rx="5"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        transform="rotate(9 38 30)"
      />
      <text
        x="34"
        y="41"
        textAnchor="middle"
        fontSize="19"
        fontWeight="900"
        fill="currentColor"
      >
        {label}
      </text>
    </svg>
  );
}

function renderRouletteWheelGraphic(): React.ReactNode {
  return (
    <svg viewBox="0 0 64 64" className="uno-card-svg">
      <circle cx="32" cy="32" r="22" fill="none" stroke="currentColor" strokeWidth="4" />
      <path d="M32 32 L32 10 A22 22 0 0 1 54 32 Z" fill="#ec4899" />
      <path d="M32 32 L54 32 A22 22 0 0 1 32 54 Z" fill="#14b8a6" />
      <path d="M32 32 L32 54 A22 22 0 0 1 10 32 Z" fill="#f97316" />
      <path d="M32 32 L10 32 A22 22 0 0 1 32 10 Z" fill="#a855f7" />
      <circle cx="32" cy="32" r="6" fill="#0f172a" stroke="#ffffff" strokeWidth="2.5" />
      <path d="M32 2 L38 12 L26 12 Z" fill="#ffffff" />
    </svg>
  );
}

function renderCenterGraphic(value: CardValue): React.ReactNode {
  switch (value) {
    case 'flip':
      return (
        <svg viewBox="0 0 64 64" className="uno-card-svg">
          <rect
            x="10"
            y="18"
            width="28"
            height="38"
            rx="6"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            transform="rotate(-12 24 37)"
          />
          <rect
            x="26"
            y="8"
            width="28"
            height="38"
            rx="6"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            transform="rotate(14 40 27)"
          />
          <path
            d="M16 12 C25 4, 39 4, 48 13 L43 17 L55 17 L55 5 L51 9 C40 -2, 22 -1, 12 8 Z"
            fill="currentColor"
          />
        </svg>
      );

    case 'draw1':
      return renderDrawStackGraphic('+1');

    case 'draw5':
      return renderDrawStackGraphic('+5');

    case 'draw4':
      return renderDrawStackGraphic('+4');

    case 'draw6':
    case 'wild_draw6':
      return renderDrawStackGraphic('+6');

    case 'draw10':
    case 'wild_draw10':
      return renderDrawStackGraphic('+10');

    case 'wild_draw2':
      return renderDrawStackGraphic('+2');

    case 'wild_draw_color':
      return renderRouletteWheelGraphic();

    case 'wild_color_roulette':
      return renderRouletteWheelGraphic();

    case 'discard_all':
      return (
        <svg viewBox="0 0 64 64" className="uno-card-svg">
          <rect x="8" y="18" width="24" height="34" rx="5" fill="currentColor" opacity="0.55" transform="rotate(-10 20 35)" />
          <rect x="20" y="14" width="24" height="34" rx="5" fill="currentColor" opacity="0.78" transform="rotate(2 32 31)" />
          <rect x="32" y="18" width="24" height="34" rx="5" fill="currentColor" transform="rotate(12 44 35)" />
          <path d="M32 24 L32 42 M26 36 L32 42 L38 36" fill="none" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'skip_everyone':
      return (
        <svg viewBox="0 0 64 64" className="uno-card-svg">
          <circle cx="32" cy="32" r="21" fill="none" stroke="currentColor" strokeWidth="5" />
          <line x1="17" y1="47" x2="47" y2="17" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
          <text x="32" y="39" textAnchor="middle" fontSize="16" fontWeight="900" fill="currentColor">
            ALL
          </text>
        </svg>
      );

    case 'wild_reverse_draw4':
      return (
        <svg viewBox="0 0 64 64" className="uno-card-svg">
          <path
            d="M14 22 C20 11, 37 9, 46 17 L41 22 L55 22 L55 8 L50 13 C38 1, 14 2, 9 20 Z"
            fill="currentColor"
          />
          <path
            d="M50 42 C44 53, 27 55, 18 47 L23 42 L9 42 L9 56 L14 51 C26 63, 50 62, 55 44 Z"
            fill="currentColor"
          />
          <text x="32" y="38" textAnchor="middle" fontSize="18" fontWeight="900" fill="currentColor">
            +4
          </text>
        </svg>
      );
    case 'skip':
      return (
        <svg viewBox="0 0 64 64" className="uno-card-svg">
          <circle cx="32" cy="32" r="21" fill="none" stroke="currentColor" strokeWidth="7" />
          <line x1="17" y1="47" x2="47" y2="17" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
        </svg>
      );

    case 'reverse':
      return (
        <svg viewBox="0 0 64 64" className="uno-card-svg">
          <path
            d="M18 26 C22 16, 38 14, 46 22 L41 27 L54 27 L54 14 L49 19 C39 9, 18 11, 13 24 Z"
            fill="currentColor"
          />
          <path
            d="M46 38 C42 48, 26 50, 18 42 L23 37 L10 37 L10 50 L15 45 C25 55, 46 53, 51 40 Z"
            fill="currentColor"
          />
        </svg>
      );

    case 'draw2':
      return (
        <svg viewBox="0 0 64 64" className="uno-card-svg">
          <rect
            x="14"
            y="18"
            width="22"
            height="30"
            rx="4"
            fill="currentColor"
            stroke="#ffffff"
            strokeWidth="2.5"
            transform="rotate(-10 25 33)"
          />
          <rect
            x="28"
            y="14"
            width="22"
            height="30"
            rx="4"
            fill="currentColor"
            stroke="#ffffff"
            strokeWidth="2.5"
            transform="rotate(8 39 29)"
          />
        </svg>
      );

    case 'wild':
      return (
        <svg viewBox="0 0 64 64" className="uno-card-svg">
          <clipPath id="wildOvalClip">
            <ellipse cx="32" cy="32" rx="22" ry="26" transform="rotate(22 32 32)" />
          </clipPath>
          <g clipPath="url(#wildOvalClip)">
            <rect x="0" y="0" width="32" height="32" fill="#e11d48" />
            <rect x="32" y="0" width="32" height="32" fill="#2563eb" />
            <rect x="0" y="32" width="32" height="32" fill="#eab308" />
            <rect x="32" y="32" width="32" height="32" fill="#16a34a" />
          </g>
          <ellipse
            cx="32"
            cy="32"
            rx="22"
            ry="26"
            transform="rotate(22 32 32)"
            fill="none"
            stroke="#ffffff"
            strokeWidth="3"
          />
        </svg>
      );

    case 'wild_draw4':
      return (
        <svg viewBox="0 0 64 64" className="uno-card-svg">
          <rect x="10" y="20" width="17" height="24" rx="3" fill="#e11d48" stroke="#fff" strokeWidth="2" transform="rotate(-14 18 32)" />
          <rect x="20" y="13" width="17" height="24" rx="3" fill="#2563eb" stroke="#fff" strokeWidth="2" transform="rotate(-4 28 25)" />
          <rect x="28" y="23" width="17" height="24" rx="3" fill="#eab308" stroke="#fff" strokeWidth="2" transform="rotate(6 36 35)" />
          <rect x="37" y="16" width="17" height="24" rx="3" fill="#16a34a" stroke="#fff" strokeWidth="2" transform="rotate(15 45 28)" />
        </svg>
      );

    case 'collab_super_star':
      return (
        <svg viewBox="0 0 64 64" className="uno-card-svg">
          <polygon
            points="32,8 39,23 56,25 43,36 47,53 32,44 17,53 21,36 8,25 25,23"
            fill="#facc15"
            stroke="#ffffff"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="27" cy="29" r="2.2" fill="#0f172a" />
          <circle cx="37" cy="29" r="2.2" fill="#0f172a" />
        </svg>
      );

    default: {
      const text = getCardCornerLabel(value);
      const needUnderline = value === '6' || value === '9';
      return (
        <span className={`uno-card-number ${needUnderline ? 'has-underline' : ''}`}>
          {text}
        </span>
      );
    }
  }
}

export const UnoCard: React.FC<UnoCardProps> = ({
  card,
  side,
  modId,
  size = 'md',
  playable = false,
  dimmed = false,
  selected = false,
  className = '',
  onClick,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onMouseEnter,
  onMouseLeave,
}) => {
  const face = getActiveFace(card, side);
  const meta = getColorMeta(face.color);
  const corner = face.badgeIcon || getCardCornerLabel(face.value);
  const isWild = face.color === 'wild';
  const isCollabCard = Boolean(face.title || face.badgeIcon || face.skillDescription);

  const artSources = face.assetKey
    ? modId
      ? [
          `/collab/${modId}/${face.assetKey}.svg`,
          `/collab/${modId}/${face.assetKey}.png`,
          `/assets/${face.assetKey}`,
        ]
      : [`/assets/${face.assetKey}`]
    : [];
  const [artAttempt, setArtAttempt] = React.useState(0);
  React.useEffect(() => {
    setArtAttempt(0);
  }, [card.id, modId, face.assetKey]);
  const artSrc = artSources[artAttempt];

  return (
    <button
      type="button"
      className={[
        'uno-card',
        `uno-card--${size}`,
        isWild ? 'uno-card--wild' : '',
        isCollabCard ? 'uno-card--collab-special' : '',
        playable ? 'is-playable' : '',
        dimmed ? 'is-dimmed' : '',
        selected ? 'is-selected' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        {
          '--card-bg': meta.bg,
          '--card-glow': meta.glow,
        } as React.CSSProperties
      }
      title={
        face.title
          ? `${face.title}${face.skillDescription ? ` · ${face.skillDescription}` : ''}`
          : undefined
      }
      onClick={onClick}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <span className="uno-card__inner">
        <span className="uno-card__corner uno-card__corner--tl">{corner}</span>
        <span className="uno-card__oval">
          {artSrc ? (
            <img
              src={artSrc}
              alt={face.title || corner}
              className="uno-card__custom-art"
              onError={() => setArtAttempt((attempt) => attempt + 1)}
            />
          ) : null}
          {isCollabCard ? (
            <span className="uno-card__collab-overlay">
              {face.badgeIcon ? (
                <span className="uno-card__collab-icon">{face.badgeIcon}</span>
              ) : null}
              {face.title ? (
                <span className="uno-card__collab-title">{face.title}</span>
              ) : null}
            </span>
          ) : (
            <span className="uno-card__center">{renderCenterGraphic(face.value)}</span>
          )}
        </span>
        <span className="uno-card__corner uno-card__corner--br">{corner}</span>
      </span>
    </button>
  );
};

export const UnoCardBack: React.FC<{
  size?: 'sm' | 'md' | 'lg';
  countBadge?: number;
  highlight?: boolean;
  label?: string;
  onClick?: () => void;
}> = ({ size = 'md', countBadge, highlight = false, label, onClick }) => {
  return (
    <button
      type="button"
      className={[
        'uno-card',
        'uno-card--back',
        `uno-card--${size}`,
        highlight ? 'is-draw-highlight' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={onClick}
    >
      <span className="uno-card__inner uno-card__back-inner">
        <span className="uno-card__back-oval">
          <span className="uno-card__back-logo">UNO</span>
        </span>
        {typeof countBadge === 'number' ? (
          <span className="uno-card__pile-count">{countBadge} 张</span>
        ) : null}
        {label ? <span className="uno-card__pile-cta">{label}</span> : null}
      </span>
    </button>
  );
};
