/**
 * useStatusAvatarBreathing — 「工作中头像呼吸」的全局开关。
 * ---------------------------------------------------------------------------
 * 状态头像在伙伴工作时会轻微明暗起伏；有人觉得侧栏一直有东西在闪，所以给一个
 * 本机开关，默认开启。存 localStorage（`bots.statusAvatarBreathing`），与伙伴
 * 资料无关：一个开关影响所有伙伴。
 *
 * 一次性读完缓存到模块级，用 `useSyncExternalStore` 让侧栏里几十个头像共享
 * 同一个 storage 监听，而不是每个头像各挂一个 listener。
 */

import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'bots.statusAvatarBreathing';
const DEFAULT_ENABLED = true;

let cached: boolean | undefined;
const listeners = new Set<() => void>();

function read(): boolean {
  if (cached !== undefined) return cached;
  let enabled = DEFAULT_ENABLED;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'false') enabled = false;
    else if (raw === 'true') enabled = true;
  } catch {
    // localStorage 不可用时保持默认（不影响渲染）。
  }
  cached = enabled;
  return enabled;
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

export function setStatusAvatarBreathing(enabled: boolean): void {
  cached = enabled;
  try {
    localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    // 写失败时本窗口仍然按新值渲染。
  }
  listeners.forEach((notify) => notify());
}

export function useStatusAvatarBreathing(): boolean {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_ENABLED);
}

/** Test seam: drops the module cache so the next read hits storage. */
export function resetStatusAvatarBreathingForTests(): void {
  cached = undefined;
}
