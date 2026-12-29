// packages/web-client/src/components/FlatIcons.tsx
// 简约扁平风格（flat）专用极简几何线性 SVG 图标集：统一 1.75px 描边

import React from 'react';

export interface FlatIconProps {
  size?: number;
  className?: string;
}

const baseSvgProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className: ['flat-svg-icon', className].filter(Boolean).join(' '),
  'aria-hidden': true as const,
});

/** 规则说明书 */
export const FlatBookIcon: React.FC<FlatIconProps> = ({ size = 16, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M3.5 4.5C3.5 3.95 3.95 3.5 4.5 3.5H8.5C9.33 3.5 10 4.17 10 5V16.2C9.45 15.75 8.75 15.5 8 15.5H4.5C3.95 15.5 3.5 15.05 3.5 14.5V4.5Z" />
    <path d="M16.5 4.5C16.5 3.95 16.05 3.5 15.5 3.5H11.5C10.67 3.5 10 4.17 10 5V16.2C10.55 15.75 11.25 15.5 12 15.5H15.5C16.05 15.5 16.5 15.05 16.5 14.5V4.5Z" />
  </svg>
);

/** 外观 / 调色盘 */
export const FlatPaletteIcon: React.FC<FlatIconProps> = ({ size = 16, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M10 3C6.13 3 3 5.91 3 9.5C3 13.09 6.13 16 10 16C10.97 16 11.75 15.22 11.75 14.25C11.75 13.8 11.57 13.4 11.3 13.1C11.05 12.82 10.92 12.45 10.92 12.06C10.92 11.2 11.62 10.5 12.48 10.5H14.25C15.77 10.5 17 9.27 17 7.75C17 5.13 13.87 3 10 3Z" />
    <circle cx="6.75" cy="8.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="9.25" cy="6.4" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="12.5" cy="6.8" r="0.9" fill="currentColor" stroke="none" />
  </svg>
);

/** 音量开启 */
export const FlatVolumeOnIcon: React.FC<FlatIconProps> = ({ size = 16, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M9.5 4.75L5.75 7.75H3.25V12.25H5.75L9.5 15.25V4.75Z" />
    <path d="M12.75 7.5C13.6 8.35 13.6 11.65 12.75 12.5" />
    <path d="M15 5.5C16.65 7.2 16.65 12.8 15 14.5" />
  </svg>
);

/** 静音 */
export const FlatVolumeOffIcon: React.FC<FlatIconProps> = ({ size = 16, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M9.5 4.75L5.75 7.75H3.25V12.25H5.75L9.5 15.25V4.75Z" />
    <path d="M13 8L16.5 11.5" />
    <path d="M16.5 8L13 11.5" />
  </svg>
);

/** 机器人 / AI 托管 */
export const FlatBotIcon: React.FC<FlatIconProps> = ({ size = 16, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <rect x="4" y="6.5" width="12" height="9" rx="2.2" />
    <path d="M10 3.5V6.5" />
    <circle cx="10" cy="3" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="7.5" cy="10.75" r="1" fill="currentColor" stroke="none" />
    <circle cx="12.5" cy="10.75" r="1" fill="currentColor" stroke="none" />
    <path d="M7.75 13.25H12.25" />
  </svg>
);

/** 房主控场设置 */
export const FlatSettingsIcon: React.FC<FlatIconProps> = ({ size = 16, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <circle cx="10" cy="10" r="2.5" />
    <path d="M10 3.25V5M10 15V16.75M3.25 10H5M15 10H16.75M5.2 5.2L6.45 6.45M13.55 13.55L14.8 14.8M14.8 5.2L13.55 6.45M6.45 13.55L5.2 14.8" />
  </svg>
);

/** 理牌 / 排序 */
export const FlatSortCardsIcon: React.FC<FlatIconProps> = ({ size = 15, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <rect x="3.5" y="4.5" width="7.5" height="11" rx="1.5" />
    <path d="M13.5 5.5V14.5" />
    <path d="M11.5 12.5L13.5 14.5L15.5 12.5" />
  </svg>
);

/** 重开 / 刷新 */
export const FlatRestartIcon: React.FC<FlatIconProps> = ({ size = 15, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M15.5 10A5.5 5.5 0 1 1 13.8 6" />
    <path d="M15.5 3.75V6.75H12.5" />
  </svg>
);

/** 关房 / 电源关闭 */
export const FlatPowerIcon: React.FC<FlatIconProps> = ({ size = 15, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M10 3.25V9.5" />
    <path d="M6.1 5.6A5.75 5.75 0 1 0 13.9 5.6" />
  </svg>
);

/** 复制 */
export const FlatCopyIcon: React.FC<FlatIconProps> = ({ size = 15, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <rect x="7" y="7" width="9" height="9.5" rx="1.6" />
    <path d="M13 7V5.1C13 4.22 12.28 3.5 11.4 3.5H5.6C4.72 3.5 4 4.22 4 5.1V11.9C4 12.78 4.72 13.5 5.6 13.5H7" />
  </svg>
);

/** 关闭 */
export const FlatCloseIcon: React.FC<FlatIconProps> = ({ size = 16, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M5 5L15 15" />
    <path d="M15 5L5 15" />
  </svg>
);

/** 勾选 */
export const FlatCheckIcon: React.FC<FlatIconProps> = ({ size = 15, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M4.25 10.25L8.1 14.1L15.75 6.25" />
  </svg>
);

/** 加号 */
export const FlatPlusIcon: React.FC<FlatIconProps> = ({ size = 15, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M10 4.25V15.75" />
    <path d="M4.25 10H15.75" />
  </svg>
);

/** 联机邀请 / 信号 */
export const FlatInviteIcon: React.FC<FlatIconProps> = ({ size = 15, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <circle cx="6" cy="10" r="2" />
    <circle cx="14.5" cy="5.5" r="1.8" />
    <circle cx="14.5" cy="14.5" r="1.8" />
    <path d="M7.8 9L12.8 6.4" />
    <path d="M7.8 11L12.8 13.6" />
  </svg>
);

/** 战况记录 */
export const FlatLogIcon: React.FC<FlatIconProps> = ({ size = 15, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M4 6H16" />
    <path d="M4 10H16" />
    <path d="M4 14H11.5" />
  </svg>
);

/** 返回大厅 */
export const FlatHomeIcon: React.FC<FlatIconProps> = ({ size = 15, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M3.5 9.2L10 4L16.5 9.2" />
    <path d="M5.5 8.2V15.5H14.5V8.2" />
  </svg>
);

/** 出牌交互模式（点击/闪电） */
export const FlatTouchIcon: React.FC<FlatIconProps> = ({ size = 15, className }) => (
  <svg {...baseSvgProps(size, className)}>
    <path d="M10.75 3.5L5.5 10.5H10L9.25 16.5L14.5 9.5H10L10.75 3.5Z" />
  </svg>
);
