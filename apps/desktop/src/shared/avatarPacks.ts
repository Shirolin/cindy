import type { BotAvatarHue } from './botAvatarHue.js';
import type { BotStatusArtworkStatus } from './botStatusArtwork.js';
import type { CindyFileOpenResult } from './cindyFile.js';

export const AVATAR_PACK_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function isValidAvatarPackId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    AVATAR_PACK_ID_RE.test(value) &&
    !WINDOWS_RESERVED_NAME_RE.test(value)
  );
}

export type AvatarPackName = string | Record<string, string>;

export interface AvatarPackMotion {
  breathingOnRunning?: boolean;
  donePop?: boolean;
}

export interface InstalledAvatarPackState {
  stillUrl: string;
  animatedUrl?: string;
}

export interface InstalledAvatarPack {
  id: string;
  name: AvatarPackName;
  packageSha256: string;
  defaultHue?: BotAvatarHue;
  states: Partial<Record<BotStatusArtworkStatus, InstalledAvatarPackState>>;
  motion?: AvatarPackMotion;
}

export type AvatarPackImportResult = CindyFileOpenResult | { type: 'cancelled' };

export interface AvatarPackDeleteResult {
  ok: boolean;
}

export function resolveAvatarPackDisplayName(
  pack: Pick<InstalledAvatarPack, 'id' | 'name'>,
  locale?: string,
): string {
  const { id, name } = pack;
  if (typeof name === 'string') {
    const trimmed = name.trim();
    return trimmed || id;
  }
  const entries = Object.entries(name).filter(([, value]) => typeof value === 'string' && value.trim().length > 0);
  if (entries.length === 0) return id;
  if (locale) {
    const exact =
      Object.hasOwn(name, locale) && typeof name[locale] === 'string'
        ? name[locale].trim()
        : '';
    if (exact) return exact;
    const lower = locale.toLowerCase();
    const ci = entries.find(([key]) => key.toLowerCase() === lower);
    if (ci) return ci[1].trim();
    const base = lower.split('-')[0];
    if (base) {
      const baseExact = entries.find(([key]) => key.toLowerCase() === base);
      if (baseExact) return baseExact[1].trim();
      const basePrefix = entries.find(([key]) => key.toLowerCase().startsWith(`${base}-`));
      if (basePrefix) return basePrefix[1].trim();
    }
  }
  const en = entries.find(([key]) => key.toLowerCase() === 'en' || key.toLowerCase().startsWith('en-'));
  if (en) return en[1].trim();
  return entries[0][1].trim();
}
