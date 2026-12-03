import { randomUUID } from 'node:crypto';
import { throwIpcError } from '../../utils/ipcValidate.js';
import { extractManagedBotAvatarHash } from '../../../shared/botAvatarValue.js';
import {
  isBotStatusArtworkStatus,
  parseBotStatusArtwork,
  serializeBotStatusArtwork,
  type BotStatusArtwork,
} from '../../../shared/botStatusArtwork.js';

export interface BotStatusArtworkRow {
  status: string;
  statusArtwork: string | null;
  currentVersion: number;
}

export interface BotStatusArtworkUpdatePayload {
  id: string;
  statusArtwork: string;
  botStatusArtworkRefs: Array<{ id: string; hash: string; createdAt: number }>;
  expectedCurrentVersion: number;
  now: number;
}

export interface SetBotStatusArtworkDeps<TProfile> {
  readCurrent: (botId: string) => Promise<BotStatusArtworkRow | null>;
  decodeImage: (raw: unknown) => { buffer: Buffer; mimeType: string } | null;
  storeImage: (image: { buffer: Buffer; mimeType: string }) => Promise<{ url: string }>;
  commitUpdate: (payload: BotStatusArtworkUpdatePayload) => Promise<void>;
  readProfile: (botId: string) => Promise<TProfile>;
  broadcastUpdated: (botId: string) => void;
  assertCurrent: () => void;
  now?: () => number;
  newId?: () => string;
}

function readRequiredText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') throwIpcError('INVALID_PARAMS', `${field} 必须是字符串`);
  const trimmed = value.trim();
  if (!trimmed) throwIpcError('INVALID_PARAMS', `${field} 不能为空`);
  if (trimmed.length > maxLength) throwIpcError('INVALID_PARAMS', `${field} 过长`);
  return trimmed;
}

/**
 * Pure main-side handler for `local-db:bots:set-status-artwork`.
 * Validates input & bot lifecycle state, stores bounded avatar bytes when setting,
 * updates `status_artwork` + media refs in one transaction, and broadcasts change.
 */
export async function setBotStatusArtworkCore<TProfile>(
  raw: unknown,
  deps: SetBotStatusArtworkDeps<TProfile>,
): Promise<{ canceled: false; profile: TProfile }> {
  const body =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const botId = readRequiredText(body.botId, 'botId', 128);
  const status = readRequiredText(body.status, 'status', 32);
  if (!isBotStatusArtworkStatus(status)) throwIpcError('INVALID_PARAMS', '未知的伙伴状态');
  if (body.clear !== undefined && typeof body.clear !== 'boolean') {
    throwIpcError('INVALID_PARAMS', 'clear 必须是布尔值');
  }
  const clear = body.clear === true;

  const current = await deps.readCurrent(botId);
  if (!current) throwIpcError('NOT_FOUND', 'Bot 不存在');
  if (current.status === 'archived') {
    throwIpcError('PRECONDITION_FAILED', '已停止的 Bot 不能修改头像');
  }

  const artwork: BotStatusArtwork = { ...parseBotStatusArtwork(current.statusArtwork) };
  if (clear) {
    delete artwork[status];
  } else {
    const image = deps.decodeImage(body.avatarImageBase64);
    if (!image) throwIpcError('INVALID_PARAMS', '头像图无效');
    deps.assertCurrent();
    const written = await deps.storeImage(image);
    artwork[status] = written.url;
  }

  deps.assertCurrent();
  const now = (deps.now ?? Date.now)();
  const newId = deps.newId ?? randomUUID;
  const refs = Object.values(artwork).map((url) => {
    const hash = extractManagedBotAvatarHash(url);
    if (!hash) throwIpcError('INVALID_PARAMS', '头像地址不是受管媒体');
    return { id: newId(), hash, createdAt: now };
  });

  await deps.commitUpdate({
    id: botId,
    statusArtwork: serializeBotStatusArtwork(artwork),
    botStatusArtworkRefs: refs,
    expectedCurrentVersion: current.currentVersion,
    now,
  });
  deps.assertCurrent();
  const profile = await deps.readProfile(botId);
  deps.assertCurrent();
  deps.broadcastUpdated(botId);
  return { canceled: false, profile };
}
