/**
 * useStatusAvatarAnimation — 「播放动态头像」的本机覆写开关。
 * ---------------------------------------------------------------------------
 * 存 localStorage（`bots.statusAvatarAnimation`）：
 * - 未设置（`null`）：默认跟随系统 / 宿主 `prefers-reduced-motion`；
 * - `'true'`：即使系统关闭了动画效果，内置伙伴状态头像仍播放 `.webp` 动图
 *   （窗口隐藏 `[data-app-hidden='true']` 时仍照常冻结为静态 `.png`）；
 * - `'false'`：强制使用静态 `.png`。
 */

import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'bots.statusAvatarAnimation';

let cached: boolean | null | undefined;
const listeners = new Set<() => void>();

function read(): boolean | null {
  if (cached !== undefined) return cached;
  let override: boolean | null = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'true') override = true;
    else if (raw === 'false') override = false;
  } catch {
    // localStorage 不可用时跟随系统偏好。
  }
  cached = override;
  return override;
}

let listening = false;

function subscribe(listener: () => void): () => void {
  if (!listening) {
    listening = true;
    window.addEventListener('storage', (event) => {
      if (event.key !== null && event.key !== STORAGE_KEY) return;
      cached = undefined;
      listeners.forEach((notify) => notify());
    });
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setStatusAvatarAnimation(enabled: boolean): void {
  cached = enabled;
  try {
    localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    // 写失败时本窗口仍然按新值渲染。
  }
  listeners.forEach((notify) => notify());
}

export function useStatusAvatarAnimationOverride(): boolean | null {
  return useSyncExternalStore(subscribe, read, () => null);
}

/** Test seam: clears both the module cache and persisted override. */
export function resetStatusAvatarAnimationForTests(): void {
  cached = undefined;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  listeners.forEach((notify) => notify());
}
