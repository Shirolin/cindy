import { protocol, type CustomScheme } from 'electron';

import { CindyFileError } from '../../shared/cindyFile';
import { isAppSessionBoundaryPending } from '../appSessionState';
import { getAvatarPacksDir, readInstalledAvatarPackAsset } from '../avatar-packs/loader';
import { parseAvatarPackAssetUrl } from '../avatar-packs/packages';
import * as blobStore from './blobStore.desktop';
import * as ledger from './ledger';
import { buildRangedFileResponse, buildRangedMediaResponse } from './rangeResponse';
import { createLogger } from '../logger';

const log = createLogger('cindyMediaProtocol');

const SCHEME = 'cindy-media';

export const cindyMediaSchemePrivilege: CustomScheme = {
  scheme: SCHEME,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    bypassCSP: false,
    stream: false,
    corsEnabled: false,
  },
};

export function registerCindyMediaProtocolHandler(): void {
  protocol.handle(SCHEME, async (request) => {
    try {
      if (parseAvatarPackAssetUrl(request.url)) {
        const packsDir = isAppSessionBoundaryPending() ? null : getAvatarPacksDir();
        if (!packsDir) {
          return new Response(null, { status: 403 });
        }
        const { buffer, mimeType } = await readInstalledAvatarPackAsset(request.url, packsDir);
        return buildRangedMediaResponse({
          buffer,
          mimeType,
          rangeHeader: request.headers.get('range'),
          cacheControl: 'public, max-age=31536000, immutable',
        });
      }
      if (blobStore.parseOrgSplashUrl(request.url)) {
        const { buffer, mimeType } = await blobStore.readOrgSplashFile(request.url);
        return buildRangedMediaResponse({
          buffer,
          mimeType,
          rangeHeader: request.headers.get('range'),
          cacheControl: 'public, max-age=31536000, immutable',
        });
      }
      if (blobStore.parseClientWallpaperUrl(request.url)?.ext === '.mp4') {
        return await buildRangedFileResponse({
          ...(await blobStore.openClientWallpaperVideo(request.url)),
          rangeHeader: request.headers.get('range'),
          cacheControl: 'public, max-age=31536000, immutable',
          signal: request.signal,
        });
      }
      const { buffer, mimeType } = blobStore.parseClientWallpaperUrl(request.url)
        ? await blobStore.readClientWallpaperFile(request.url)
        : await blobStore.readFile(request.url);
      const parsed = blobStore.parseBlobUrl(request.url);
      if (parsed) void ledger.touchBlob(parsed.hash);
      return buildRangedMediaResponse({
        buffer,
        mimeType,
        rangeHeader: request.headers.get('range'),
        cacheControl: 'public, max-age=31536000, immutable',
      });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      const msg = (err as Error)?.message ?? '';
      if (err instanceof CindyFileError || msg.includes('cindy-media:')) {
        return new Response(null, { status: 403 });
      }
      if (code === 'ENOENT') {
        return new Response(null, { status: 404 });
      }
      log.error('[cindy-media] handler error:', err);
      return new Response(null, { status: 500 });
    }
  });
}
