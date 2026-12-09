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
    enabled = DEFAULT_ENABLED;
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
    if (enabled === DEFAULT_ENABLED) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    cached = enabled;
  }
  listeners.forEach((notify) => notify());
}

export function useStatusAvatarBreathing(): boolean {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_ENABLED);
}

export function resetStatusAvatarBreathingForTests(): void {
  cached = undefined;
}
