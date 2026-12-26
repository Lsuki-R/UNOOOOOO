// packages/web-client/src/utils/cardHelpers.ts
import { Card, CardColor, CardSide, CardValue, getActiveFace } from '@uno-party/game-core';

export type HandSortMode = 'deal' | 'color' | 'value';

export interface ColorStyleMeta {
  label: string;
  bg: string;
  accent: string;
  glow: string;
  hotkey?: string;
}

export const COLOR_STYLE_MAP: Record<string, ColorStyleMeta> = {
  red: {
    label: '红色',
    bg: '#e11d48',
    accent: '#fda4af',
    glow: 'rgba(225, 29, 72, 0.55)',
    hotkey: '1',
  },
  yellow: {
    label: '黄色',
    bg: '#eab308',
    accent: '#fef08a',
    glow: 'rgba(234, 179, 8, 0.55)',
    hotkey: '2',
  },
  green: {
    label: '绿色',
    bg: '#16a34a',
    accent: '#86efac',
    glow: 'rgba(22, 163, 74, 0.55)',
    hotkey: '3',
  },
  blue: {
    label: '蓝色',
    bg: '#2563eb',
    accent: '#93c5fd',
    glow: 'rgba(37, 99, 235, 0.55)',
    hotkey: '4',
  },
  pink: {
    label: '粉色',
    bg: '#ec4899',
    accent: '#f9a8d4',
    glow: 'rgba(236, 72, 153, 0.55)',
    hotkey: '1',
  },
  teal: {
    label: '青色',
    bg: '#14b8a6',
    accent: '#5eead4',
    glow: 'rgba(20, 184, 166, 0.55)',
    hotkey: '2',
  },
  orange: {
    label: '橙色',
    bg: '#f97316',
    accent: '#fdba74',
    glow: 'rgba(249, 115, 22, 0.55)',
    hotkey: '3',
  },
  purple: {
    label: '紫色',
    bg: '#a855f7',
    accent: '#d8b4fe',
    glow: 'rgba(168, 85, 247, 0.55)',
    hotkey: '4',
  },
  wild: {
    label: '万能色',
    bg: '#1e293b',
    accent: '#f8fafc',
    glow: 'rgba(148, 163, 184, 0.45)',
  },
};

export function getColorMeta(color: CardColor): ColorStyleMeta {
  return (
    COLOR_STYLE_MAP[color] ?? {
      label: color,
      bg: '#475569',
      accent: '#cbd5e1',
      glow: 'rgba(100, 116, 139, 0.45)',
    }
  );
}

export function getCardCornerLabel(value: CardValue): string {
  switch (value) {
    case 'skip':
      return '⊘';
    case 'reverse':
      return '⇄';
    case 'draw1':
      return '+1';
    case 'draw2':
      return '+2';
    case 'draw4':
      return '+4';
    case 'draw5':
      return '+5';
    case 'draw6':
      return '+6';
    case 'draw10':
      return '+10';
    case 'wild':
      return 'W';
    case 'wild_draw2':
      return '+2';
    case 'wild_draw4':
      return '+4';
    case 'wild_draw6':
      return '+6';
    case 'wild_draw10':
      return '+10';
    case 'flip':
      return 'FLIP';
    case 'skip_everyone':
      return '⊘∀';
    case 'wild_draw_color':
      return '+C';
    case 'discard_all':
      return 'ALL';
    case 'wild_reverse_draw4':
      return '⇄+4';
    case 'wild_color_roulette':
      return '🎯';
    case 'collab_super_star':
      return '⭐';
    default:
      return String(value).replace('collab_', '').toUpperCase();
  }
}

export function getCardDisplayName(color: CardColor, value: CardValue): string {
  const colorName = color === 'wild' ? '' : getColorMeta(color).label + ' ';
  switch (value) {
    case 'skip':
      return `${colorName}跳过`;
    case 'reverse':
      return `${colorName}反转`;
    case 'draw1':
      return `${colorName}+1`;
    case 'draw2':
      return `${colorName}+2`;
    case 'wild':
      return '变色万能牌';
    case 'wild_draw2':
      return '万能 +2';
    case 'wild_draw4':
      return '王牌 +4';
    case 'collab_super_star':
      return '⭐ 无敌星万能牌';
    case 'flip':
      return `${colorName}翻转牌`;
    case 'draw5':
      return `${colorName}+5`;
    case 'skip_everyone':
      return `${colorName}跳过所有人`;
    case 'wild_draw_color':
      return '万能抽至指定色';
    case 'draw4':
      return `${colorName}+4`;
    case 'draw6':
      return '万能 +6';
    case 'draw10':
      return '万能 +10';
    case 'wild_draw6':
      return '万能 +6';
    case 'wild_draw10':
      return '万能 +10';
    case 'discard_all':
      return `${colorName}同色全弃`;
    case 'wild_reverse_draw4':
      return '万能反转 +4';
    case 'wild_color_roulette':
      return '颜色轮盘';
    default:
      return `${colorName}${value}`;
  }
}

const COLOR_ORDER: Record<string, number> = {
  red: 1,
  yellow: 2,
  green: 3,
  blue: 4,
  pink: 5,
  teal: 6,
  orange: 7,
  purple: 8,
  wild: 99,
};

export function sortHandCards(
  hand: Card[],
  side: CardSide,
  mode: HandSortMode
): Card[] {
  if (mode === 'deal') return hand;
  const copy = [...hand];
  copy.sort((a, b) => {
    const fa = getActiveFace(a, side);
    const fb = getActiveFace(b, side);
    const ca = COLOR_ORDER[fa.color] ?? 50;
    const cb = COLOR_ORDER[fb.color] ?? 50;

    if (mode === 'color') {
      if (ca !== cb) return ca - cb;
      if (fa.score !== fb.score) return fa.score - fb.score;
      return String(fa.value).localeCompare(String(fb.value));
    }

    // mode === 'value'
    if (fa.value !== fb.value) {
      if (fa.score !== fb.score) return fa.score - fb.score;
      return String(fa.value).localeCompare(String(fb.value));
    }
    return ca - cb;
  });
  return copy;
}

export const AVATAR_CHOICES = [
  '😎',
  '🦊',
  '🐼',
  '🐱',
  '🐶',
  '🐯',
  '🐸',
  '🐙',
  '🦄',
  '🐲',
  '👻',
  '🤠',
];
