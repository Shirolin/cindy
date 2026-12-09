import { useSyncExternalStore } from 'react';
import type { InstalledAvatarPack } from '../../../shared/avatarPacks';

type AvatarPacksBridge = NonNullable<Window['electronAPI']>['avatarPacks'];

let cachedPacks: readonly InstalledAvatarPack[] = [];
let cachedSignature = '[]';
let boundApi: AvatarPacksBridge | null = null;
let unsubscribeBridge: (() => void) | null = null;
let storeVersion = 0;
let hydrated = false;
let inFlight: Promise<readonly InstalledAvatarPack[]> | null = null;
const listeners = new Set<() => void>();

function avatarPacksApi(): AvatarPacksBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.electronAPI?.avatarPacks;
}

function signatureOf(packs: readonly InstalledAvatarPack[]): string {
  return JSON.stringify(packs);
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

function applyPacks(next: readonly InstalledAvatarPack[]): boolean {
  const normalized = Array.isArray(next) ? [...next] : [];
  storeVersion += 1;
  hydrated = true;
  const nextSignature = signatureOf(normalized);
  if (nextSignature === cachedSignature) return false;
  cachedPacks = normalized;
  cachedSignature = nextSignature;
  notify();
  return true;
}

function syncSubscription(): void {
  const api = avatarPacksApi();
  if (!api) {
    if (boundApi) {
      unsubscribeBridge?.();
      unsubscribeBridge = null;
      boundApi = null;
      hydrated = false;
      inFlight = null;
    }
    return;
  }
  if (api === boundApi) {
    if (!hydrated && !inFlight) {
      void refreshAvatarPacks().catch(() => undefined);
    }
    return;
  }
  unsubscribeBridge?.();
  boundApi = api;
  hydrated = false;
  inFlight = null;
  unsubscribeBridge =
    api.onChanged?.((next) => {
      if (boundApi === api) {
        applyPacks(next);
      }
    }) ?? null;
  void refreshAvatarPacks().catch(() => undefined);
}

export async function refreshAvatarPacks(): Promise<readonly InstalledAvatarPack[]> {
  const api = avatarPacksApi();
  if (!api) return cachedPacks;
  const activeApi = api;
  const startVersion = storeVersion;
  const request = (async () => {
    const list = await activeApi.list();
    if ((boundApi === null || boundApi === activeApi) && startVersion === storeVersion) {
      applyPacks(list);
    }
    return cachedPacks;
  })();
  inFlight = request;
  try {
    return await request;
  } finally {
    if (inFlight === request) {
      inFlight = null;
    }
  }
}

export function getAvatarPacks(): readonly InstalledAvatarPack[] {
  return cachedPacks;
}

function subscribeAvatarPacks(listener: () => void): () => void {
  listeners.add(listener);
  syncSubscription();
  return () => {
    listeners.delete(listener);
  };
}

export function useAvatarPacks(): readonly InstalledAvatarPack[] {
  return useSyncExternalStore(subscribeAvatarPacks, getAvatarPacks, getAvatarPacks);
}

export function useAvatarPack(packId: string | null | undefined): InstalledAvatarPack | null {
  const packs = useAvatarPacks();
  if (!packId) return null;
  return packs.find((pack) => pack.id === packId) ?? null;
}

export function resetAvatarPackStoreForTests(initial: readonly InstalledAvatarPack[] = []): void {
  unsubscribeBridge?.();
  unsubscribeBridge = null;
  boundApi = null;
  hydrated = false;
  inFlight = null;
  storeVersion += 1;
  cachedPacks = [...initial];
  cachedSignature = signatureOf(cachedPacks);
  notify();
}
