/**
 * 安卓通用 App WebView 原生桥接工具 (window.UnoNativeBridge)
 * 在普通 PC / 手机浏览器中自动优雅降级为 Web 标准 API。
 */

export interface AndroidUnoNativeBridge {
  vibrate?: (durationMs: number) => void;
  getPersistentPlayerToken?: () => string;
  savePersistentPlayerToken?: (token: string) => void;
  getPersistentNickname?: () => string;
  savePersistentNickname?: (nickname: string) => void;
  copyToClipboard?: (text: string) => void;
  shareInviteLink?: (title: string, url: string) => void;
  openHostOverlay?: () => void;
  isAndroidHostMode?: () => boolean;
  setHostFloatingVisible?: (visible: boolean) => void;
}

declare global {
  interface Window {
    UnoNativeBridge?: AndroidUnoNativeBridge;
  }
}

export function isInsideUnoAndroidApp(): boolean {
  return typeof window !== 'undefined' && Boolean(window.UnoNativeBridge);
}

export function isAndroidLocalHostSession(): boolean {
  try {
    return Boolean(window.UnoNativeBridge?.isAndroidHostMode?.());
  } catch {
    return false;
  }
}

/**
 * 打开全屏规则书或外观弹窗时，通知安卓端临时隐藏右上角「房主码/穿透」悬浮球；
 * 若运行在尚未包含该原生方法的旧版 APK 上，则向 <html> 写入避让属性由 CSS 留出安全右边距。
 */
export function setAndroidHostFloatingVisible(visible: boolean): void {
  if (typeof document === 'undefined') return;
  try {
    const bridge = window.UnoNativeBridge;
    if (typeof bridge?.setHostFloatingVisible === 'function') {
      bridge.setHostFloatingVisible(visible);
      document.documentElement.removeAttribute('data-android-host-legacy-pill');
      return;
    }
    if (isAndroidLocalHostSession()) {
      if (!visible) {
        document.documentElement.setAttribute('data-android-host-legacy-pill', 'true');
      } else {
        document.documentElement.removeAttribute('data-android-host-legacy-pill');
      }
    }
  } catch {
    // 忽略普通浏览器环境
  }
}

export type HapticKind = 'tap' | 'play' | 'turn' | 'penalty' | 'uno';

const HAPTIC_DURATION: Record<HapticKind, number> = {
  tap: 15,
  play: 28,
  turn: 45,
  penalty: 90,
  uno: 120,
};

/**
 * 触发跨端触觉振动反馈（优先调用安卓原生 Vibrator，浏览器端降级至 navigator.vibrate）。
 */
export function triggerHaptic(kind: HapticKind = 'tap'): void {
  const ms = HAPTIC_DURATION[kind] ?? 20;
  try {
    if (window.UnoNativeBridge?.vibrate) {
      window.UnoNativeBridge.vibrate(ms);
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // 忽略浏览器权限拦截
  }
}

/**
 * 读取持久化玩家身份令牌：
 * 在安卓 App 内优先读写原生 SharedPreferences，保证每次进不同 trycloudflare.com 随机穿透域名房间时都能维持固定身份与昵称。
 */
export function getOrInitPlayerToken(storageKey: string = 'uno_party_player_token'): string {
  try {
    const nativeTok = window.UnoNativeBridge?.getPersistentPlayerToken?.();
    if (nativeTok && nativeTok.length >= 8) {
      localStorage.setItem(storageKey, nativeTok);
      return nativeTok;
    }
  } catch {
    // fallback
  }

  let localTok = localStorage.getItem(storageKey);
  if (!localTok || localTok.length < 8) {
    localTok =
      'p_' +
      Math.random().toString(36).slice(2, 10) +
      '_' +
      Date.now().toString(36);
    localStorage.setItem(storageKey, localTok);
  }

  try {
    window.UnoNativeBridge?.savePersistentPlayerToken?.(localTok);
  } catch {
    // ignore
  }
  return localTok;
}

export function getSavedNickname(storageKey: string = 'uno_party_nickname'): string {
  try {
    const nativeName = window.UnoNativeBridge?.getPersistentNickname?.();
    if (nativeName) return nativeName;
  } catch {
    // fallback
  }
  return localStorage.getItem(storageKey) || '';
}

export function saveNickname(nickname: string, storageKey: string = 'uno_party_nickname'): void {
  localStorage.setItem(storageKey, nickname);
  try {
    window.UnoNativeBridge?.savePersistentNickname?.(nickname);
  } catch {
    // ignore
  }
}

export function openAndroidHostConsoleOverlay(): void {
  try {
    window.UnoNativeBridge?.openHostOverlay?.();
  } catch {
    // ignore
  }
}
