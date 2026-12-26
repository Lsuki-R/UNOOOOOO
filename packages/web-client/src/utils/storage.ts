// packages/web-client/src/utils/storage.ts
// 兼容非 HTTPS 局域网/手机热点环境 (http://192.168.x.x:8080 下 crypto.randomUUID 与 navigator.clipboard 可能不可用)

import {
  getOrInitPlayerToken,
  getSavedNickname,
  saveNickname,
} from './nativeBridge';

const TOKEN_KEY = 'uno_party_player_token';
const NICKNAME_KEY = 'uno_party_nickname';
const AVATAR_KEY = 'uno_party_avatar';
const SOUND_KEY = 'uno_party_sound_muted';
const CONFIRM_MODE_KEY = 'uno_party_confirm_mode'; // 'auto' | 'two-step' | 'single'

export type ConfirmMode = 'auto' | 'two-step' | 'single';

function generateFallbackToken(): string {
  const bytes = new Uint8Array(16);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generatePlayerToken(): string {
  return typeof window !== 'undefined' &&
    typeof window.crypto?.randomUUID === 'function'
    ? window.crypto.randomUUID()
    : `tok_${generateFallbackToken()}`;
}

export function getOrCreatePlayerToken(): string {
  try {
    // 安卓原生 SharedPreferences 优先，可在每次随机穿透域名间保持同一身份
    return getOrInitPlayerToken(TOKEN_KEY);
  } catch {
    const next = generatePlayerToken();
    try {
      window.UnoNativeBridge?.savePersistentPlayerToken?.(next);
    } catch {
      // ignore native bridge errors
    }
    return next;
  }
}

/** 被踢玩家以全新身份重新入房：强制生成本地新令牌并覆盖保存 */
export function regeneratePlayerToken(): string {
  const next = generatePlayerToken();
  try {
    localStorage.setItem(TOKEN_KEY, next);
  } catch {
    // Ignore storage errors in private browsing
  }
  try {
    window.UnoNativeBridge?.savePersistentPlayerToken?.(next);
  } catch {
    // ignore native bridge errors
  }
  return next;
}

export function getSavedProfile(): { nickname: string; avatar: string; hasJoinedBefore: boolean } {
  try {
    let nickname = '';
    try {
      nickname = getSavedNickname(NICKNAME_KEY) ?? '';
    } catch {
      nickname = localStorage.getItem(NICKNAME_KEY) ?? '';
    }
    const avatar = localStorage.getItem(AVATAR_KEY) ?? '😎';
    return { nickname, avatar, hasJoinedBefore: nickname.trim().length > 0 };
  } catch {
    return { nickname: '', avatar: '😎', hasJoinedBefore: false };
  }
}

export function saveProfile(nickname: string, avatar: string): void {
  const trimmed = nickname.trim();
  try {
    saveNickname(trimmed, NICKNAME_KEY);
  } catch {
    // 即使 localStorage 被禁用，也尽量写入安卓原生 SharedPreferences
    try {
      window.UnoNativeBridge?.savePersistentNickname?.(trimmed);
    } catch {
      // ignore
    }
  }
  try {
    localStorage.setItem(AVATAR_KEY, avatar);
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function getSavedSoundMuted(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSoundMuted(muted: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, muted ? '1' : '0');
  } catch {
    // Ignore
  }
}

export function getSavedConfirmMode(): ConfirmMode {
  try {
    const val = localStorage.getItem(CONFIRM_MODE_KEY);
    if (val === 'two-step' || val === 'single') return val;
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function saveConfirmMode(mode: ConfirmMode): void {
  try {
    localStorage.setItem(CONFIRM_MODE_KEY, mode);
  } catch {
    // Ignore
  }
}

/** 兼容局域网 HTTP 与公网 HTTPS 的剪贴板复制助手 */
export async function copyTextSafe(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to textarea execCommand fallback
    }
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
