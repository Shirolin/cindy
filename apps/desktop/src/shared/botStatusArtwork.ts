/**
 * Per-status Bot portraits: a Bot may replace its whole identity mark for each
 * TeammateStatus, stored on `bot_profiles.status_artwork` as a JSON object of
 * status → managed media URL. Anything else in that column is ignored, so a
 * hand-edited or stale value can never paint an arbitrary remote image.
 */
import type { TeammateStatus } from '@cindy/maker-shared/teammate-status';
import { isManagedBotAvatarUrl } from './botAvatarValue';

export const BOT_STATUS_ARTWORK_STATUSES = [
  'idle',
  'running',
  'done',
  'error',
  'awaiting',
  'unread',
] as const satisfies readonly TeammateStatus[];

export type BotStatusArtworkStatus = (typeof BOT_STATUS_ARTWORK_STATUSES)[number];

export type BotStatusArtwork = Partial<Record<BotStatusArtworkStatus, string>>;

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

/** Validates an already-decoded value (renderer projection of the same column). */
export function normalizeBotStatusArtwork(value: unknown): BotStatusArtwork {
  return typeof value === 'string' ? parseBotStatusArtwork(value) : collectBotStatusArtwork(value);
}

function collectBotStatusArtwork(value: unknown): BotStatusArtwork {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: BotStatusArtwork = {};
  for (const [status, url] of Object.entries(value as Record<string, unknown>)) {
    if (!isBotStatusArtworkStatus(status)) continue;
    if (!isManagedBotAvatarUrl(url)) continue;
    out[status] = url;
  }
  return out;
}

/** Empty string when nothing is set, matching the column's default. */
export function serializeBotStatusArtwork(value: BotStatusArtwork): string {
  const entries = Object.entries(value).filter(([, url]) => isManagedBotAvatarUrl(url));
  return entries.length ? JSON.stringify(Object.fromEntries(entries)) : '';
}
