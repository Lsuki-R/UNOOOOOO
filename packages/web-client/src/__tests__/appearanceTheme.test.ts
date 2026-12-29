// packages/web-client/src/__tests__/appearanceTheme.test.ts

import { describe, expect, it } from 'vitest';
import {
  addCustomHexColor,
  computeContrastRatio,
  computeRelativeLuminance,
  DEFAULT_APPEARANCE_SETTINGS,
  deriveThemePalette,
  isLightSurfaceHex,
  MAX_CUSTOM_HEX_COUNT,
  normalizeHexColor,
  PRESET_ROOM_COLORS,
  removeCustomHexColor,
} from '../utils/appearanceTheme';

describe('十六进制 #HEX 色号校验与双风格 WCAG 高对比派生', () => {
  it('内置 6 款精选预设颜色色号完整准确', () => {
    expect(PRESET_ROOM_COLORS.map((c) => c.hex)).toEqual([
      '#2A5C4D',
      '#23272D',
      '#EAE4D7',
      '#34495E',
      '#6D433B',
      '#49435C',
    ]);
  });

  it('normalizeHexColor 支持 #RGB、RGB、#RRGGBB、RRGGBB 并拦截非法字符与错误长度', () => {
    expect(normalizeHexColor('#2a5c4d')).toEqual({ ok: true, hex: '#2A5C4D' });
    expect(normalizeHexColor('eae4d7')).toEqual({ ok: true, hex: '#EAE4D7' });
    expect(normalizeHexColor('  #f0a  ')).toEqual({ ok: true, hex: '#FF00AA' });
    expect(normalizeHexColor('369')).toEqual({ ok: true, hex: '#336699' });

    const emptyRes = normalizeHexColor('   ');
    expect(emptyRes.ok).toBe(false);

    const hashOnly = normalizeHexColor('#');
    expect(hashOnly.ok).toBe(false);

    const badChar = normalizeHexColor('#2A5C4G');
    expect(badChar.ok).toBe(false);
    if (!badChar.ok) {
      expect(badChar.error).toContain('非法字符');
    }

    const badLen4 = normalizeHexColor('#1234');
    expect(badLen4.ok).toBe(false);
    if (!badLen4.ok) {
      expect(badLen4.error).toContain('长度');
    }

    const badLen8 = normalizeHexColor('#11223344');
    expect(badLen8.ok).toBe(false);
  });

  it('WCAG 2.1 相对亮度与明暗底自动高对比度文字派生（浅底深墨字 / 深底亮白字）', () => {
    expect(computeRelativeLuminance('#000000')).toBeCloseTo(0, 5);
    expect(computeRelativeLuminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(computeContrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);

    // 极浅色：暖砂白 #EAE4D7、米白 #FAF8F5 -> 必须判定为浅色底并使用深色主文字，严禁浅底白字
    for (const lightHex of ['#EAE4D7', '#FAF8F5', '#FFFFFF', '#FDE047']) {
      expect(isLightSurfaceHex(lightHex)).toBe(true);

      const flatLight = deriveThemePalette('flat', lightHex);
      expect(flatLight.isLight).toBe(true);
      expect(flatLight.textPrimary).toBe('#14181F');
      expect(flatLight.contrastRatio).toBeGreaterThanOrEqual(7);
      // flat 变量必须为 100% 不透明纯色 #RRGGBB
      expect(flatLight.cssVars['--flat-bg']).toMatch(/^#[0-9A-F]{6}$/);
      expect(flatLight.cssVars['--flat-panel']).toMatch(/^#[0-9A-F]{6}$/);

      const origLight = deriveThemePalette('original', lightHex);
      expect(origLight.isLight).toBe(true);
      expect(origLight.textPrimary).toBe('#111827');
      expect(origLight.contrastRatio).toBeGreaterThanOrEqual(7);
    }

    // 深色与中深色：松石绿 #2A5C4D、深炭黑 #23272D、极深 #16181C -> 判定为深色底并使用高对比浅色文字
    for (const darkHex of ['#2A5C4D', '#23272D', '#16181C', '#34495E', '#6D433B', '#49435C']) {
      expect(isLightSurfaceHex(darkHex)).toBe(false);

      const flatDark = deriveThemePalette('flat', darkHex);
      expect(flatDark.isLight).toBe(false);
      expect(flatDark.textPrimary).toBe('#F5F7F8');
      expect(flatDark.contrastRatio).toBeGreaterThanOrEqual(5.5);
      expect(flatDark.cssVars['--flat-bg']).toBe(darkHex);
      expect(flatDark.cssVars['--flat-panel']).toMatch(/^#[0-9A-F]{6}$/);

      const origDark = deriveThemePalette('original', darkHex);
      expect(origDark.isLight).toBe(false);
      expect(origDark.textPrimary).toBe('#F8FAFC');
      expect(origDark.contrastRatio).toBeGreaterThanOrEqual(5.5);
    }
  });

  it('自定义色板增删管理：支持去重、上限 18 个截断与删除当前色自动回退', () => {
    let state = { ...DEFAULT_APPEARANCE_SETTINGS };

    // 添加合法自定义短色号 #abc -> #AABBCC
    const added1 = addCustomHexColor(state, '#abc');
    expect(added1.ok).toBe(true);
    if (!added1.ok) return;
    state = added1.next;
    expect(state.activeColorMode).toBe('custom');
    expect(state.selectedHex).toBe('#AABBCC');
    expect(state.customHexList).toEqual(['#AABBCC']);

    // 添加内置预设色时直接选中但不重复塞入 customHexList
    const addedPreset = addCustomHexColor(state, '#2a5c4d');
    expect(addedPreset.ok).toBe(true);
    if (!addedPreset.ok) return;
    state = addedPreset.next;
    expect(state.selectedHex).toBe('#2A5C4D');
    expect(state.customHexList).toEqual(['#AABBCC']);

    // 连续添加 22 个不同自定义色号，严格限制最多保存 18 个
    for (let i = 1; i <= 22; i++) {
      const hex = `#1020${String(i).padStart(2, '0')}`;
      const r = addCustomHexColor(state, hex);
      expect(r.ok).toBe(true);
      if (r.ok) state = r.next;
    }
    expect(state.customHexList).toHaveLength(MAX_CUSTOM_HEX_COUNT);
    expect(state.selectedHex).toBe('#102022');

    // 删除当前正在使用的色号时平滑回退到列表下一项
    const afterRemoveActive = removeCustomHexColor(state, '#102022');
    expect(afterRemoveActive.customHexList).not.toContain('#102022');
    expect(afterRemoveActive.selectedHex).toBe('#102021');
  });
});
