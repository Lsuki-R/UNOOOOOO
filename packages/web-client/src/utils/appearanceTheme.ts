// packages/web-client/src/utils/appearanceTheme.ts
// 玩家个人本地外观与房间配色管理（仅保存在本地 localStorage，绝不影响同房其他玩家）

export type UiStyleMode = 'original' | 'flat';
export type ActiveColorMode = 'default' | 'custom';

export interface PresetColorItem {
  id: string;
  name: string;
  hex: string;
}

export interface AppearanceSettings {
  /** 全界面与牌桌视觉风格：经典原版 vs 简约扁平 */
  uiStyle: UiStyleMode;
  /** 房间配色模式：跟随默认 vs 玩家自定义色号 */
  activeColorMode: ActiveColorMode;
  /** 当前选中的 #RRGGBB 颜色色号 */
  selectedHex: string;
  /** 玩家手动输入保存的自定义 #RRGGBB 色号列表（最多 18 个） */
  customHexList: string[];
}

export type HexNormalizeResult =
  | { ok: true; hex: string }
  | { ok: false; error: string };

export interface DerivedThemePalette {
  baseHex: string;
  luminance: number;
  isLight: boolean;
  contrastRatio: number;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  cssVars: Record<string, string>;
}

export const MAX_CUSTOM_HEX_COUNT = 18;
export const DEFAULT_FLAT_BASE_HEX = '#2A5C4D';

const APPEARANCE_STORAGE_KEY = 'uno_party_appearance_v1';

/** 内置 6 款精选桌游预设配色 */
export const PRESET_ROOM_COLORS: readonly PresetColorItem[] = [
  { id: 'turquoise', name: '松石绿', hex: '#2A5C4D' },
  { id: 'charcoal', name: '深炭黑', hex: '#23272D' },
  { id: 'warm-sand', name: '暖砂白', hex: '#EAE4D7' },
  { id: 'slate-blue', name: '岩灰蓝', hex: '#34495E' },
  { id: 'terracotta', name: '赤陶棕', hex: '#6D433B' },
  { id: 'mist-plum', name: '雾杉紫', hex: '#49435C' },
];

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  uiStyle: 'original',
  activeColorMode: 'default',
  selectedHex: DEFAULT_FLAT_BASE_HEX,
  customHexList: [],
};

/**
 * 校验并标准化用户输入的十六进制色号：
 * 兼容 #RRGGBB、RRGGBB、#RGB、RGB；格式非法时返回清晰的中文错误提示。
 */
export function normalizeHexColor(input: string): HexNormalizeResult {
  const trimmed = String(input ?? '').trim();
  if (!trimmed) {
    return {
      ok: false,
      error: '请输入十六进制色号（如 #2A5C4D 或 #EAE4D7）',
    };
  }

  const raw = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (!raw) {
    return {
      ok: false,
      error: '请在 # 后输入 3 位或 6 位十六进制色号',
    };
  }

  if (!/^[0-9a-fA-F]+$/.test(raw)) {
    return {
      ok: false,
      error: '色号包含非法字符，仅支持 0-9 与 A-F 十六进制字符',
    };
  }

  if (raw.length === 3) {
    const expanded = raw
      .split('')
      .map((ch) => ch + ch)
      .join('')
      .toUpperCase();
    return { ok: true, hex: `#${expanded}` };
  }

  if (raw.length === 6) {
    return { ok: true, hex: `#${raw.toUpperCase()}` };
  }

  return {
    ok: false,
    error: '色号长度不正确，请输入 3 位（#RGB）或 6 位（#RRGGBB）色号',
  };
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const normalized = normalizeHexColor(hex);
  const clean = normalized.ok ? normalized.hex.slice(1) : '2A5C4D';
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v: number) => clamp(v).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const ratio = Math.max(0, Math.min(1, weightB));
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(
    a.r * (1 - ratio) + b.r * ratio,
    a.g * (1 - ratio) + b.g * ratio,
    a.b * (1 - ratio) + b.b * ratio
  );
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, Number(alpha.toFixed(3))));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function srgbChannelToLinear(channel8Bit: number): number {
  const s = Math.max(0, Math.min(255, channel8Bit)) / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * 计算 WCAG 2.1 相对亮度（Relative Luminance，范围 0 ~ 1）。
 */
export function computeRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const rl = srgbChannelToLinear(r);
  const gl = srgbChannelToLinear(g);
  const bl = srgbChannelToLinear(b);
  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
}

/**
 * 计算两个 #HEX 色号之间的 WCAG 2.1 对比度比值（范围 1 ~ 21）。
 */
export function computeContrastRatio(hexA: string, hexB: string): number {
  const l1 = computeRelativeLuminance(hexA);
  const l2 = computeRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * 判定背景色是否属于浅色底（需使用深墨色文字以保障 WCAG 高对比度可读性）。
 */
export function isLightSurfaceHex(hex: string): boolean {
  const darkInk = '#14181F';
  const lightInk = '#F8FAFC';
  return computeContrastRatio(hex, darkInk) >= computeContrastRatio(hex, lightInk);
}

/**
 * 根据当前视觉风格（original / flat）与目标色号派生完整高对比度语义 CSS 变量表。
 */
export function deriveThemePalette(
  uiStyle: UiStyleMode,
  rawHex: string
): DerivedThemePalette {
  const norm = normalizeHexColor(rawHex);
  const baseHex = norm.ok ? norm.hex : DEFAULT_FLAT_BASE_HEX;
  const luminance = computeRelativeLuminance(baseHex);
  const isLight = isLightSurfaceHex(baseHex);

  if (uiStyle === 'flat') {
    const textPrimary = isLight ? '#14181F' : '#F5F7F8';
    const textSecondary = isLight ? '#252C37' : '#E2E7EB';
    const textMuted = isLight ? '#4A5565' : '#BCC6CE';
    const panelHex = isLight
      ? mixHex(baseHex, '#FFFFFF', 0.64)
      : mixHex(baseHex, '#101418', 0.46);
    const panelAltHex = isLight
      ? mixHex(baseHex, '#14181F', 0.07)
      : mixHex(baseHex, '#FFFFFF', 0.1);
    const stageHex = isLight
      ? mixHex(baseHex, '#14181F', 0.055)
      : mixHex(baseHex, '#080B0E', 0.18);
    const inputHex = isLight ? '#FFFFFF' : mixHex(baseHex, '#0A0D12', 0.58);
    const borderHex = isLight
      ? mixHex(baseHex, '#14181F', 0.32)
      : mixHex(baseHex, '#FFFFFF', 0.28);
    const borderStrongHex = isLight
      ? mixHex(baseHex, '#14181F', 0.56)
      : mixHex(baseHex, '#FFFFFF', 0.5);

    const accentHex = isLight ? '#1F5C4A' : '#E5B546';
    const accentHoverHex = isLight ? '#18493A' : '#EEC25A';
    const accentBorderHex = isLight ? '#103529' : '#9B7118';
    const accentTextHex = isLight ? '#FFFFFF' : '#14181F';
    const activeChipBg = isLight
      ? mixHex(baseHex, '#1F5C4A', 0.16)
      : mixHex(baseHex, '#E5B546', 0.24);
    const activeChipText = isLight ? '#123D30' : '#FFF4D4';

    const contrastRatio = Math.min(
      computeContrastRatio(baseHex, textPrimary),
      computeContrastRatio(panelHex, textPrimary)
    );

    return {
      baseHex,
      luminance,
      isLight,
      contrastRatio,
      textPrimary,
      textSecondary,
      textMuted,
      cssVars: {
        '--bg-deep': baseHex,
        '--bg-felt': stageHex,
        '--panel-bg': panelHex,
        '--panel-border': borderHex,
        '--text-main': textPrimary,
        '--text-secondary': textSecondary,
        '--text-muted': textMuted,
        '--flat-bg': baseHex,
        '--flat-stage': stageHex,
        '--flat-panel': panelHex,
        '--flat-panel-alt': panelAltHex,
        '--flat-input': inputHex,
        '--flat-border': borderHex,
        '--flat-border-strong': borderStrongHex,
        '--flat-text': textPrimary,
        '--flat-text-secondary': textSecondary,
        '--flat-text-muted': textMuted,
        '--flat-accent': accentHex,
        '--flat-accent-hover': accentHoverHex,
        '--flat-accent-border': accentBorderHex,
        '--flat-accent-text': accentTextHex,
        '--flat-chip-active-bg': activeChipBg,
        '--flat-chip-active-text': activeChipText,
        '--flat-btn-secondary': isLight
          ? mixHex(baseHex, '#FFFFFF', 0.34)
          : mixHex(baseHex, '#FFFFFF', 0.12),
        '--flat-btn-secondary-hover': isLight
          ? mixHex(baseHex, '#14181F', 0.11)
          : mixHex(baseHex, '#FFFFFF', 0.2),
        '--flat-danger': isLight ? '#C53030' : '#D64545',
        '--flat-danger-border': isLight ? '#8B1E1E' : '#962828',
        '--flat-warning': isLight ? '#B45309' : '#D9822B',
        '--flat-success': isLight ? '#1B7351' : '#2B9368',
      },
    };
  }

  // original（经典原版风格）启用自定义房间色号：保留原版毛玻璃与径向渐变质感，同时自动适配深浅高对比度
  const textPrimary = isLight ? '#111827' : '#F8FAFC';
  const textSecondary = isLight ? '#1F2937' : '#E2E8F0';
  const textMuted = isLight ? '#4B5563' : '#CBD5E1';
  const bgDeep = isLight
    ? mixHex(baseHex, '#111827', 0.14)
    : mixHex(baseHex, '#05080F', 0.48);
  const bgHighlight = isLight
    ? mixHex(baseHex, '#FFFFFF', 0.36)
    : mixHex(baseHex, '#FFFFFF', 0.14);

  const panelHexRef = isLight
    ? mixHex(baseHex, '#FFFFFF', 0.72)
    : mixHex(baseHex, '#0B111E', 0.62);

  const panelBg = isLight
    ? hexToRgba(mixHex(baseHex, '#FFFFFF', 0.76), 0.78)
    : hexToRgba(mixHex(baseHex, '#0B111E', 0.62), 0.78);
  const surfaceSubtle = isLight
    ? hexToRgba(mixHex(baseHex, '#FFFFFF', 0.55), 0.72)
    : hexToRgba(mixHex(baseHex, '#0F172A', 0.46), 0.72);
  const surfaceElevated = isLight
    ? hexToRgba('#FFFFFF', 0.92)
    : hexToRgba(mixHex(baseHex, '#0B111E', 0.76), 0.94);
  const surfaceInput = isLight
    ? hexToRgba('#FFFFFF', 0.9)
    : hexToRgba(mixHex(baseHex, '#060A12', 0.72), 0.88);
  const panelBorder = isLight
    ? 'rgba(17, 24, 39, 0.20)'
    : 'rgba(248, 250, 252, 0.20)';
  const panelBorderStrong = isLight
    ? 'rgba(17, 24, 39, 0.34)'
    : 'rgba(248, 250, 252, 0.34)';

  const contrastRatio = Math.min(
    computeContrastRatio(baseHex, textPrimary),
    computeContrastRatio(panelHexRef, textPrimary)
  );

  return {
    baseHex,
    luminance,
    isLight,
    contrastRatio,
    textPrimary,
    textSecondary,
    textMuted,
    cssVars: {
      '--bg-deep': bgDeep,
      '--bg-felt': baseHex,
      '--panel-bg': panelBg,
      '--panel-border': panelBorder,
      '--text-main': textPrimary,
      '--text-secondary': textSecondary,
      '--text-muted': textMuted,
      '--orig-custom-page-bg': `radial-gradient(circle at 50% 25%, ${bgHighlight} 0%, ${baseHex} 54%, ${bgDeep} 100%)`,
      '--orig-custom-table-bg': `radial-gradient(circle at 50% 44%, ${bgHighlight} 0%, ${baseHex} 56%, ${bgDeep} 100%)`,
      '--orig-custom-felt-bg': isLight
        ? `radial-gradient(ellipse at center, ${hexToRgba('#FFFFFF', 0.62)} 0%, ${hexToRgba(baseHex, 0.52)} 72%, transparent 100%)`
        : `radial-gradient(ellipse at center, ${hexToRgba(bgHighlight, 0.78)} 0%, ${hexToRgba(bgDeep, 0.72)} 72%, transparent 100%)`,
      '--orig-custom-topbar-bg': isLight
        ? hexToRgba(mixHex(baseHex, '#FFFFFF', 0.68), 0.84)
        : hexToRgba(bgDeep, 0.78),
      '--orig-custom-cabin-bg': isLight
        ? `linear-gradient(180deg, ${hexToRgba('#FFFFFF', 0.42)} 0%, ${hexToRgba(mixHex(baseHex, '#FFFFFF', 0.65), 0.94)} 34%)`
        : `linear-gradient(180deg, ${hexToRgba(baseHex, 0.36)} 0%, ${hexToRgba(bgDeep, 0.94)} 34%)`,
      '--orig-custom-surface': surfaceSubtle,
      '--orig-custom-elevated': surfaceElevated,
      '--orig-custom-input': surfaceInput,
      '--orig-custom-border-strong': panelBorderStrong,
    },
  };
}

const ALL_MANAGED_CSS_VARS = [
  '--bg-deep',
  '--bg-felt',
  '--panel-bg',
  '--panel-border',
  '--text-main',
  '--text-secondary',
  '--text-muted',
  '--flat-bg',
  '--flat-stage',
  '--flat-panel',
  '--flat-panel-alt',
  '--flat-input',
  '--flat-border',
  '--flat-border-strong',
  '--flat-text',
  '--flat-text-secondary',
  '--flat-text-muted',
  '--flat-accent',
  '--flat-accent-hover',
  '--flat-accent-border',
  '--flat-accent-text',
  '--flat-chip-active-bg',
  '--flat-chip-active-text',
  '--flat-btn-secondary',
  '--flat-btn-secondary-hover',
  '--flat-danger',
  '--flat-danger-border',
  '--flat-warning',
  '--flat-success',
  '--orig-custom-page-bg',
  '--orig-custom-table-bg',
  '--orig-custom-felt-bg',
  '--orig-custom-topbar-bg',
  '--orig-custom-cabin-bg',
  '--orig-custom-surface',
  '--orig-custom-elevated',
  '--orig-custom-input',
  '--orig-custom-border-strong',
] as const;

/**
 * 向自定义色号列表中新增一个色号（自动去重、置顶、最多保留 18 个）。
 */
export function addCustomHexColor(
  settings: AppearanceSettings,
  inputHex: string
): { ok: true; next: AppearanceSettings; hex: string } | { ok: false; error: string } {
  const norm = normalizeHexColor(inputHex);
  if (!norm.ok) return norm;

  const isPreset = PRESET_ROOM_COLORS.some((item) => item.hex === norm.hex);
  const filtered = settings.customHexList.filter((item) => item !== norm.hex);
  const nextCustomList = isPreset
    ? filtered
    : [norm.hex, ...filtered].slice(0, MAX_CUSTOM_HEX_COUNT);

  return {
    ok: true,
    hex: norm.hex,
    next: {
      ...settings,
      activeColorMode: 'custom',
      selectedHex: norm.hex,
      customHexList: nextCustomList,
    },
  };
}

/**
 * 从自定义色号列表中删除一个色号；若恰好为当前使用中的色号，则平滑回退到默认或首个预设色。
 */
export function removeCustomHexColor(
  settings: AppearanceSettings,
  targetHex: string
): AppearanceSettings {
  const norm = normalizeHexColor(targetHex);
  const cleanTarget = norm.ok ? norm.hex : targetHex.toUpperCase();
  const nextList = settings.customHexList.filter((item) => item !== cleanTarget);

  if (settings.selectedHex === cleanTarget && settings.activeColorMode === 'custom') {
    const fallbackHex = nextList[0] ?? DEFAULT_FLAT_BASE_HEX;
    return {
      ...settings,
      activeColorMode: nextList.length > 0 ? 'custom' : 'default',
      selectedHex: fallbackHex,
      customHexList: nextList,
    };
  }

  return {
    ...settings,
    customHexList: nextList,
  };
}

export function loadAppearanceSettings(): AppearanceSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_APPEARANCE_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;

    const uiStyle: UiStyleMode =
      parsed.uiStyle === 'flat' ? 'flat' : 'original';
    const activeColorMode: ActiveColorMode =
      parsed.activeColorMode === 'custom' ? 'custom' : 'default';

    const selNorm = normalizeHexColor(parsed.selectedHex ?? DEFAULT_FLAT_BASE_HEX);
    const selectedHex = selNorm.ok ? selNorm.hex : DEFAULT_FLAT_BASE_HEX;

    const customHexList: string[] = [];
    if (Array.isArray(parsed.customHexList)) {
      for (const item of parsed.customHexList) {
        const n = normalizeHexColor(String(item));
        if (
          n.ok &&
          !customHexList.includes(n.hex) &&
          !PRESET_ROOM_COLORS.some((p) => p.hex === n.hex)
        ) {
          customHexList.push(n.hex);
        }
        if (customHexList.length >= MAX_CUSTOM_HEX_COUNT) break;
      }
    }

    return {
      uiStyle,
      activeColorMode,
      selectedHex,
      customHexList,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE_SETTINGS };
  }
}

export function saveAppearanceSettings(settings: AppearanceSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 忽略隐私模式 localStorage 写入受限
  }
}

/**
 * 将玩家外观配置即时注入到顶层 <html> 属性与 CSS 变量：
 * - original + default：清空全部覆盖变量，100% 呈现项目原生界面与牌桌；
 * - original + custom：保留毛玻璃与渐变光感，映射为该色号派生的径向渐变与高对比文字；
 * - flat + default/custom：注入整套 100% 不透明实心纯色桌游扁平变量。
 */
export function applyAppearanceToDocument(settings: AppearanceSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  root.setAttribute('data-ui-style', settings.uiStyle);
  root.setAttribute('data-color-mode', settings.activeColorMode);

  for (const key of ALL_MANAGED_CSS_VARS) {
    root.style.removeProperty(key);
  }

  if (settings.uiStyle === 'original' && settings.activeColorMode === 'default') {
    root.removeAttribute('data-color-scheme');
    return;
  }

  const targetHex =
    settings.uiStyle === 'flat' && settings.activeColorMode === 'default'
      ? DEFAULT_FLAT_BASE_HEX
      : settings.selectedHex;

  const palette = deriveThemePalette(settings.uiStyle, targetHex);
  root.setAttribute('data-color-scheme', palette.isLight ? 'light' : 'dark');

  for (const [key, val] of Object.entries(palette.cssVars)) {
    root.style.setProperty(key, val);
  }
}
