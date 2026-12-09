import type { InstalledAvatarPack } from '../../shared/avatarPacks';
import {
  getActiveAppSession,
  isAppSessionBoundaryPending,
  ownerScopedUserDataPath,
} from '../appSessionState';
import { readAvatarPackAsset, readInstalledAvatarPacksSync } from './packages';

export function getAvatarPacksDir(): string | null {
  if (isAppSessionBoundaryPending()) return null;
  if (!getActiveAppSession().dataOwnerId) return null;
  return ownerScopedUserDataPath('avatar-packs');
}

export function listInstalledAvatarPacks(
  packsDir: string | null = getAvatarPacksDir(),
): InstalledAvatarPack[] {
  if (!packsDir) return [];
  return readInstalledAvatarPacksSync(packsDir);
}

export function readInstalledAvatarPackAsset(
  url: string,
  packsDir: string | null = getAvatarPacksDir(),
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!packsDir) {
    return Promise.reject(new Error('cindy-media: avatar packs unavailable without active session'));
  }
  return readAvatarPackAsset(packsDir, url);
}
