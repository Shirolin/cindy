import path from 'node:path';
import { BrowserWindow, dialog, ipcMain } from 'electron';
import {
  resolveAvatarPackDisplayName,
  type AvatarPackDeleteResult,
  type AvatarPackImportResult,
} from '../../shared/avatarPacks';
import { CindyFileError } from '../../shared/cindyFile';
import {
  activeOwnerScopeKey,
  getActiveAppSession,
  isAppSessionBoundaryPending,
  onAppSessionStable,
} from '../appSessionState';
import { inspectCindyFile } from '../cindy-files/reader';
import { getResolvedMainLocale } from '../i18n.desktop.js';
import { createLogger } from '../logger';
import {
  assertTrustedAppRendererEvent,
  isTrustedCindyRendererWindow,
} from '../security/trustedAppRenderer.js';
import { getAvatarPacksDir, listInstalledAvatarPacks } from './loader';
import { deleteAvatarPack, installAvatarPack } from './packages';

const log = createLogger('avatar-packs');

let unsubscribeAppSessionStable: (() => void) | null = null;

export function broadcastAvatarPacks(): void {
  const payload = listInstalledAvatarPacks();
  for (const window of BrowserWindow.getAllWindows()) {
    if (!isTrustedCindyRendererWindow(window)) continue;
    try {
      window.webContents.send('avatar-packs:changed', payload);
    } catch (error) {
      log.warn(`Failed to push avatar packs to window ${window.id}:`, error);
    }
  }
}

function captureSessionGuard(): () => void {
  const owner = activeOwnerScopeKey();
  const hasOwner = Boolean(getActiveAppSession().dataOwnerId);
  const assertCurrent = () => {
    if (
      !hasOwner ||
      isAppSessionBoundaryPending() ||
      !getActiveAppSession().dataOwnerId ||
      activeOwnerScopeKey() !== owner
    ) {
      throw new Error('Application session changed');
    }
  };
  assertCurrent();
  return assertCurrent;
}

async function importAvatarPackFromPath(
  filePath: unknown,
  assertCurrent: () => void,
): Promise<AvatarPackImportResult> {
  if (
    typeof filePath !== 'string' ||
    filePath.length > 4096 ||
    filePath.includes('\0') ||
    !path.isAbsolute(filePath) ||
    !filePath.toLowerCase().endsWith('.cindy')
  ) {
    return { type: 'invalid' };
  }
  try {
    assertCurrent();
    const inspected = await inspectCindyFile(filePath);
    assertCurrent();
    if (inspected.type !== 'avatar-pack') return { type: 'unsupported' };
    const packsDir = getAvatarPacksDir();
    if (!packsDir) return { type: 'failed' };
    const installed = await installAvatarPack(inspected, packsDir, assertCurrent);
    assertCurrent();
    broadcastAvatarPacks();
    assertCurrent();
    return {
      type: 'avatar-pack',
      id: installed.id,
      name: resolveAvatarPackDisplayName(installed, getResolvedMainLocale()),
    };
  } catch (error) {
    if (error instanceof CindyFileError) return { type: error.code };
    log.warn('Avatar pack import did not complete.');
    return { type: 'failed' };
  }
}

export function registerAvatarPacksIpc(): void {
  unsubscribeAppSessionStable?.();
  unsubscribeAppSessionStable = onAppSessionStable(() => {
    broadcastAvatarPacks();
  });

  ipcMain.handle('avatar-packs:list', async (event) => {
    assertTrustedAppRendererEvent(event);
    if (isAppSessionBoundaryPending()) return [];
    return listInstalledAvatarPacks();
  });

  ipcMain.handle('avatar-packs:import', async (event, rawFilePath?: unknown): Promise<AvatarPackImportResult> => {
    assertTrustedAppRendererEvent(event);
    try {
      const assertCurrent = captureSessionGuard();
      let targetPath: unknown = rawFilePath;
      if (targetPath === undefined || targetPath === null) {
        const parentWindow = BrowserWindow.fromWebContents(event.sender);
        const options: Electron.OpenDialogOptions = {
          properties: ['openFile'],
          filters: [{ name: 'Cindy Package (*.cindy)', extensions: ['cindy'] }],
        };
        const picked = parentWindow
          ? await dialog.showOpenDialog(parentWindow, options)
          : await dialog.showOpenDialog(options);
        assertCurrent();
        if (picked.canceled || picked.filePaths.length === 0) {
          return { type: 'cancelled' };
        }
        targetPath = picked.filePaths[0];
      }
      return await importAvatarPackFromPath(targetPath, assertCurrent);
    } catch {
      log.warn('Avatar pack import did not complete.');
      return { type: 'failed' };
    }
  });

  ipcMain.handle('avatar-packs:delete', async (event, packId: unknown): Promise<AvatarPackDeleteResult> => {
    assertTrustedAppRendererEvent(event);
    try {
      const assertCurrent = captureSessionGuard();
      const packsDir = getAvatarPacksDir();
      if (!packsDir) return { ok: false };
      const result = await deleteAvatarPack(packsDir, packId, assertCurrent);
      assertCurrent();
      if (result.ok) broadcastAvatarPacks();
      return result;
    } catch {
      log.warn('Avatar pack delete did not complete.');
      return { ok: false };
    }
  });
}
