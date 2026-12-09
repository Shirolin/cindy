import { randomUUID } from 'node:crypto';
import { throwIpcError } from '../../utils/ipcValidate.js';
import { isValidAvatarPackId } from '../../../shared/avatarPacks.js';
import { extractManagedBotAvatarHash } from '../../../shared/botAvatarValue.js';
import {
  BOT_STATUS_ARTWORK_STATUSES,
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
  expectedStatusArtwork: string;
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

export type SetBotStatusArtworkPackDeps<TProfile> = Omit<
  SetBotStatusArtworkDeps<TProfile>,
  'decodeImage' | 'storeImage'
> & {
  hasPack: (packId: string) => boolean;
};

function readRequiredText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') throwIpcError('INVALID_PARAMS', `${field} 必须是字符串`);
  const trimmed = value.trim();
  if (!trimmed) throwIpcError('INVALID_PARAMS', `${field} 不能为空`);
  if (trimmed.length > maxLength) throwIpcError('INVALID_PARAMS', `${field} 过长`);
  return trimmed;
}

function collectStatusArtworkMediaRefs(
  artwork: BotStatusArtwork,
  now: number,
  newId: () => string,
): Array<{ id: string; hash: string; createdAt: number }> {
  const refs: Array<{ id: string; hash: string; createdAt: number }> = [];
  for (const status of BOT_STATUS_ARTWORK_STATUSES) {
    const url = artwork[status];
    if (url === undefined) continue;
    const hash = extractManagedBotAvatarHash(url);
    if (!hash) throwIpcError('INVALID_PARAMS', '头像地址不是受管媒体');
    refs.push({ id: newId(), hash, createdAt: now });
  }
  return refs;
}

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
  if (current.status === 'archived' || current.status === 'deleting') {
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
  const refs = collectStatusArtworkMediaRefs(artwork, now, newId);

  await deps.commitUpdate({
    id: botId,
    statusArtwork: serializeBotStatusArtwork(artwork),
    expectedStatusArtwork: current.statusArtwork ?? '',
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

export async function setBotStatusArtworkPackCore<TProfile>(
  raw: unknown,
  deps: SetBotStatusArtworkPackDeps<TProfile>,
): Promise<{ canceled: false; profile: TProfile }> {
  const body =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const botId = readRequiredText(body.botId, 'botId', 128);
  const packId = body.packId;
  if (packId !== null && !isValidAvatarPackId(packId)) {
    throwIpcError('INVALID_PARAMS', '头像包 ID 无效');
  }

  const current = await deps.readCurrent(botId);
  if (!current) throwIpcError('NOT_FOUND', 'Bot 不存在');
  if (current.status === 'archived' || current.status === 'deleting') {
    throwIpcError('PRECONDITION_FAILED', '已停止的 Bot 不能修改头像');
  }
  if (packId !== null && !deps.hasPack(packId)) {
    throwIpcError('NOT_FOUND', '头像包未安装');
  }

  const artwork: BotStatusArtwork = { ...parseBotStatusArtwork(current.statusArtwork) };
  if (packId === null) {
    delete artwork.packId;
  } else {
    artwork.packId = packId;
  }

  deps.assertCurrent();
  const now = (deps.now ?? Date.now)();
  const newId = deps.newId ?? randomUUID;
  const refs = collectStatusArtworkMediaRefs(artwork, now, newId);

  await deps.commitUpdate({
    id: botId,
    statusArtwork: serializeBotStatusArtwork(artwork),
    expectedStatusArtwork: current.statusArtwork ?? '',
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
