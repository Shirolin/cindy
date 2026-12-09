import type { TeammateStatus } from '@cindy/maker-shared/teammate-status';
import { isValidAvatarPackId } from './avatarPacks.js';
import { isManagedBotAvatarUrl } from './botAvatarValue.js';

export const BOT_STATUS_ARTWORK_STATUSES = [
  'idle',
  'running',
  'done',
  'error',
  'awaiting',
  'unread',
] as const satisfies readonly TeammateStatus[];

export type BotStatusArtworkStatus = (typeof BOT_STATUS_ARTWORK_STATUSES)[number];

export type BotStatusArtwork = Partial<Record<BotStatusArtworkStatus, string>> & {
  packId?: string;
};

const STATUS_SET: ReadonlySet<string> = new Set(BOT_STATUS_ARTWORK_STATUSES);

export function isBotStatusArtworkStatus(value: string): value is BotStatusArtworkStatus {
  return STATUS_SET.has(value);
}

export function parseBotStatusArtwork(raw: string | null | undefined): BotStatusArtwork {
  if (!raw) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  return collectBotStatusArtwork(value);
}

export function normalizeBotStatusArtwork(value: unknown): BotStatusArtwork {
  return typeof value === 'string' ? parseBotStatusArtwork(value) : collectBotStatusArtwork(value);
}

function collectBotStatusArtwork(value: unknown): BotStatusArtwork {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: BotStatusArtwork = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'packId') {
      if (isValidAvatarPackId(raw)) out.packId = raw;
      continue;
    }
    if (!isBotStatusArtworkStatus(key)) continue;
    if (!isManagedBotAvatarUrl(raw)) continue;
    out[key] = raw;
  }
  return out;
}

export function serializeBotStatusArtwork(value: BotStatusArtwork): string {
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (key === 'packId') {
      if (isValidAvatarPackId(raw)) out.packId = raw;
      continue;
    }
    if (isBotStatusArtworkStatus(key) && isManagedBotAvatarUrl(raw)) {
      out[key] = raw;
    }
  }
  return Object.keys(out).length ? JSON.stringify(out) : '';
}
