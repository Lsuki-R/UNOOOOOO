import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import {
  applyAppearanceToDocument,
  loadAppearanceSettings,
} from './utils/appearanceTheme';
import './styles/global.css';

// 首屏渲染前立即同步注入 data-ui-style 与个人房间配色，避免样式闪烁
applyAppearanceToDocument(loadAppearanceSettings());

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
