// packages/web-client/src/components/AppearanceModal.tsx
// 外观与配色面板：支持「经典原版风格 vs 简约扁平风格」二选一切换 + 本地房间配色（6 预设色 + #HEX 自定义色号）

import React, { useEffect, useState } from 'react';
import {
  addCustomHexColor,
  AppearanceSettings,
  DEFAULT_FLAT_BASE_HEX,
  deriveThemePalette,
  isLightSurfaceHex,
  MAX_CUSTOM_HEX_COUNT,
  normalizeHexColor,
  PRESET_ROOM_COLORS,
  removeCustomHexColor,
  UiStyleMode,
} from '../utils/appearanceTheme';
import {
  FlatCheckIcon,
  FlatCloseIcon,
  FlatPaletteIcon,
  FlatPlusIcon,
} from './FlatIcons';
import { setAndroidHostFloatingVisible } from '../utils/nativeBridge';

export interface AppearanceModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppearanceSettings;
  onChangeSettings: (next: AppearanceSettings) => void;
  onToast?: (msg: string) => void;
}

export const AppearanceModal: React.FC<AppearanceModalProps> = ({
  open,
  onClose,
  settings,
  onChangeSettings,
  onToast,
}) => {
  const [hexInput, setHexInput] = useState<string>(settings.selectedHex);
  const [inputError, setInputError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setHexInput(settings.selectedHex);
    setInputError(null);
  }, [open, settings.selectedHex]);

  useEffect(() => {
    if (!open) return;
    setAndroidHostFloatingVisible(false);
    return () => {
      setAndroidHostFloatingVisible(true);
    };
  }, [open]);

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

  if (!open) return null;

  const isFlat = settings.uiStyle === 'flat';
  const normalizedDraft = normalizeHexColor(hexInput);
  const pickerValue = normalizedDraft.ok
    ? normalizedDraft.hex
    : settings.selectedHex || DEFAULT_FLAT_BASE_HEX;

  const effectivePreviewHex =
    settings.activeColorMode === 'custom'
      ? settings.selectedHex
      : settings.uiStyle === 'flat'
        ? DEFAULT_FLAT_BASE_HEX
        : '#0D1B2E';
  const previewPalette = deriveThemePalette(settings.uiStyle, effectivePreviewHex);

  const handleSelectStyle = (nextStyle: UiStyleMode) => {
    if (settings.uiStyle === nextStyle) return;
    onChangeSettings({
      ...settings,
      uiStyle: nextStyle,
    });
  };

  const handleUseDefaultColor = () => {
    setInputError(null);
    onChangeSettings({
      ...settings,
      activeColorMode: 'default',
    });
  };

  const handleSelectSwatch = (hex: string) => {
    setInputError(null);
    setHexInput(hex);
    onChangeSettings({
      ...settings,
      activeColorMode: 'custom',
      selectedHex: hex,
    });
  };

  const handleAddAndApplyHex = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addCustomHexColor(settings, hexInput);
    if (!res.ok) {
      setInputError(res.error);
      return;
    }
    setInputError(null);
    setHexInput(res.hex);
    onChangeSettings(res.next);
    onToast?.(`已应用个人房间配色 ${res.hex}`);
  };

  const handleDeleteCustomHex = (hex: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = removeCustomHexColor(settings, hex);
    onChangeSettings(next);
  };

  return (
    <div
      className="modal-backdrop modal-backdrop--overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="外观风格与个人房间配色"
    >
      <div
        className="modal-sheet modal-sheet--wide appearance-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />

        <div className="overlay-modal-header">
          <div className="overlay-modal-title">
            {isFlat ? <FlatPaletteIcon size={18} /> : <span>🎨</span>}
            <h3>外观风格与房间配色</h3>
          </div>
          <button
            type="button"
            className="modal-close-btn modal-close-pill"
            onClick={onClose}
            aria-label="关闭外观面板"
          >
            {isFlat ? <FlatCloseIcon size={15} /> : <span>✕</span>}
            <span className="modal-close-label">关闭</span>
          </button>
        </div>

        <div className="appearance-body-scroll">
          {/* 上半区：界面与牌桌双视觉风格二选一切换 */}
          <section className="appearance-section">
            <div className="appearance-section-head">
              <strong>界面与牌桌视觉风格</strong>
              <span>点击即时切换，不影响牌局</span>
            </div>

            <div className="style-mode-cards">
              <button
                type="button"
                className={`style-mode-card ${
                  settings.uiStyle === 'original' ? 'is-selected' : ''
                }`}
                onClick={() => handleSelectStyle('original')}
              >
                <div className="style-preview-thumb style-preview-thumb--original">
                  <span className="thumb-pill-glow" />
                  <span className="thumb-card-mini is-red" />
                  <span className="thumb-card-mini is-blue" />
                </div>
                <div className="style-mode-info">
                  <div className="style-mode-title-row">
                    <strong>经典原版风格</strong>
                    {settings.uiStyle === 'original' ? (
                      <span className="style-active-tag">使用中</span>
                    ) : null}
                  </div>
                  <p>保留原版深邃渐变光效、毛玻璃面板与动感发光牌桌</p>
                </div>
              </button>

              <button
                type="button"
                className={`style-mode-card ${
                  settings.uiStyle === 'flat' ? 'is-selected' : ''
                }`}
                onClick={() => handleSelectStyle('flat')}
              >
                <div className="style-preview-thumb style-preview-thumb--flat">
                  <span className="thumb-flat-ring" />
                  <span className="thumb-card-mini is-green" />
                  <span className="thumb-card-mini is-gold" />
                </div>
                <div className="style-mode-info">
                  <div className="style-mode-title-row">
                    <strong>简约扁平风格</strong>
                    {settings.uiStyle === 'flat' ? (
                      <span className="style-active-tag">使用中</span>
                    ) : null}
                  </div>
                  <p>实体桌游哑光纯色毡面、1.5px 利落线框与线性几何图标</p>
                </div>
              </button>
            </div>
          </section>

          {/* 下半区：本地房间颜色选择 + 十六进制 #HEX 色号添加 */}
          <section className="appearance-section">
            <div className="appearance-section-head">
              <strong>房间配色（仅自己可见）</strong>
              <span>
                {settings.activeColorMode === 'default'
                  ? settings.uiStyle === 'flat'
                    ? '当前：扁平默认松石绿'
                    : '当前：默认跟随玩法'
                  : `当前：${settings.selectedHex}（对比度 ${previewPalette.contrastRatio.toFixed(1)}:1）`}
              </span>
            </div>

            {/* 默认配色恢复按钮 */}
            <button
              type="button"
              className={`default-color-row ${
                settings.activeColorMode === 'default' ? 'is-selected' : ''
              }`}
              onClick={handleUseDefaultColor}
            >
              <div className="default-color-dot-group">
                <i style={{ background: '#0d1b2e' }} />
                <i style={{ background: '#2A5C4D' }} />
              </div>
              <div className="default-color-text">
                <strong>默认配色（跟随当前风格与玩法）</strong>
                <span>
                  {settings.uiStyle === 'original'
                    ? '100% 呈现原版深海蓝 / Flip 暗夜紫 / 联名原生牌桌'
                    : '使用实体桌游默认哑光松石绿 (#2A5C4D)'}
                </span>
              </div>
              {settings.activeColorMode === 'default' ? (
                <span className="swatch-check-badge">
                  {isFlat ? <FlatCheckIcon size={13} /> : '✓'}
                </span>
              ) : null}
            </button>

            {/* 6 款内置精选色板 */}
            <div className="swatch-group-label">精选预设桌布色</div>
            <div className="preset-swatches-grid">
              {PRESET_ROOM_COLORS.map((preset) => {
                const selected =
                  settings.activeColorMode === 'custom' &&
                  settings.selectedHex === preset.hex;
                const lightSwatch = isLightSurfaceHex(preset.hex);

                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`preset-swatch-btn ${selected ? 'is-selected' : ''}`}
                    onClick={() => handleSelectSwatch(preset.hex)}
                  >
                    <span
                      className="preset-swatch-chip"
                      style={{
                        backgroundColor: preset.hex,
                        color: lightSwatch ? '#14181F' : '#F8FAFC',
                      }}
                    >
                      {selected ? (isFlat ? <FlatCheckIcon size={14} /> : '✓') : null}
                    </span>
                    <span className="preset-swatch-meta">
                      <strong>{preset.name}</strong>
                      <code>{preset.hex}</code>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 玩家已保存的自定义 #HEX 色块（带 × 删除角标） */}
            {settings.customHexList.length > 0 ? (
              <>
                <div className="swatch-group-label">
                  我的自定义色板 ({settings.customHexList.length}/{MAX_CUSTOM_HEX_COUNT})
                </div>
                <div className="custom-swatches-wrap">
                  {settings.customHexList.map((hex) => {
                    const selected =
                      settings.activeColorMode === 'custom' &&
                      settings.selectedHex === hex;
                    const lightSwatch = isLightSurfaceHex(hex);

                    return (
                      <div
                        key={hex}
                        className={`custom-swatch-pill ${selected ? 'is-selected' : ''}`}
                      >
                        <button
                          type="button"
                          className="custom-swatch-apply"
                          onClick={() => handleSelectSwatch(hex)}
                        >
                          <i
                            className="custom-swatch-dot"
                            style={{
                              backgroundColor: hex,
                              borderColor: lightSwatch
                                ? 'rgba(20,24,31,0.28)'
                                : 'rgba(255,255,255,0.35)',
                            }}
                          />
                          <code>{hex}</code>
                        </button>
                        <button
                          type="button"
                          className="custom-swatch-remove"
                          title={`删除 ${hex}`}
                          aria-label={`删除自定义颜色 ${hex}`}
                          onClick={(e) => handleDeleteCustomHex(hex, e)}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}

            {/* 十六进制 #HEX 色号添加表单 + 原生 color 取色联动 */}
            <form className="hex-add-form" onSubmit={handleAddAndApplyHex}>
              <div className="swatch-group-label">输入十六进制色号 (#HEX) 添加新配色</div>
              <div className="hex-input-row">
                <label className="native-color-picker-wrap" title="点击打开调色板选色">
                  <input
                    type="color"
                    value={pickerValue}
                    onChange={(e) => {
                      setHexInput(e.target.value.toUpperCase());
                      setInputError(null);
                    }}
                    aria-label="辅助取色器"
                  />
                  <span
                    className="native-color-preview"
                    style={{ backgroundColor: pickerValue }}
                  />
                </label>

                <input
                  type="text"
                  className="text-input hex-text-input"
                  value={hexInput}
                  maxLength={9}
                  placeholder="#2A5C4D 或 #EAE4D7"
                  onChange={(e) => {
                    setHexInput(e.target.value);
                    if (inputError) setInputError(null);
                  }}
                  aria-label="十六进制色号输入框"
                />

                <button type="submit" className="primary-btn hex-submit-btn">
                  {isFlat ? <FlatPlusIcon size={15} /> : null}
                  <span>添加并应用</span>
                </button>
              </div>

              {inputError ? (
                <div className="hex-error-tip" role="alert">
                  {inputError}
                </div>
              ) : (
                <div className="hex-helper-tip">
                  支持 <code>#RRGGBB</code> 或 <code>#RGB</code> 格式；系统自动按 WCAG 2.1 亮度适配深浅高对比文字。
                </div>
              )}
            </form>
          </section>
        </div>

        <div className="overlay-modal-footer">
          <button
            type="button"
            className="secondary-btn full-width-btn"
            onClick={onClose}
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
