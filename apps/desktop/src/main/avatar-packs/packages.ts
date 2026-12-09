import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN_MEMBER_UPLOAD_MAX_UNCOMPRESSED_BYTES } from '@cindy/plugin-protocol';
import {
  isValidAvatarPackId,
  type AvatarPackDeleteResult,
  type InstalledAvatarPack,
  type InstalledAvatarPackState,
} from '../../shared/avatarPacks';
import type { BotStatusArtworkStatus } from '../../shared/botStatusArtwork';
import {
  CINDY_PACKAGE_MANIFEST,
  CindyFileError,
  isCindyPackagePath,
  parseCindyPackageManifest,
  type CindyAvatarPackManifest,
} from '../../shared/cindyFile';
import { CINDY_MANIFEST_MAX_BYTES, readCindyZipEntry, type InspectedCindyFile } from '../cindy-files/reader';
import { withCrossProcessLock } from '../device-link/crossProcessLock';
import { atomicWriteFileSync } from '../utils/atomicWriteFile';
import { getSharp } from '../utils/lazySharp';
import {
  isRealPathWithinRoot,
  readBoundedFileNoFollow,
  readBoundedFileNoFollowSync,
} from '../utils/readBoundedFile';

const PACKAGES_DIR = '.packages';
const INSTALL_INDEX = 'installed.json';
const INDEX_MAX_BYTES = 1024 * 1024;
export const AVATAR_PACK_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_PACK_IMAGE_MAX_DIMENSION = 2048;
export const AVATAR_PACK_IMAGE_MAX_PIXELS = AVATAR_PACK_IMAGE_MAX_DIMENSION * AVATAR_PACK_IMAGE_MAX_DIMENSION;
export const AVATAR_PACK_IMAGE_MAX_PAGES = 240;
export const AVATAR_PACK_IMAGE_MAX_TOTAL_PIXELS = 64_000_000;
export const AVATAR_PACK_URL_PREFIX = 'cindy-media://avatar-packs/';

interface InstalledAvatarPackReference {
  id: string;
  packageSha256: string;
}

interface DetectedImageFormat {
  format: 'png' | 'webp' | 'jpeg' | 'gif';
  mimeType: string;
}

export function detectAvatarPackImageFormat(bytes: Buffer): DetectedImageFormat | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { format: 'png', mimeType: 'image/png' };
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { format: 'webp', mimeType: 'image/webp' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { format: 'jpeg', mimeType: 'image/jpeg' };
  }
  if (
    bytes.length >= 6 &&
    (bytes.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      bytes.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return { format: 'gif', mimeType: 'image/gif' };
  }
  return null;
}

export function avatarPackAssetUrl(packageSha256: string, relativePath: string): string {
  const encoded = relativePath.split('/').map((part) => encodeURIComponent(part)).join('/');
  return `${AVATAR_PACK_URL_PREFIX}${packageSha256}/${encoded}`;
}

export function parseAvatarPackAssetUrl(
  url: string,
): { packageSha256: string; relativePath: string } | null {
  if (typeof url !== 'string' || !url.startsWith(AVATAR_PACK_URL_PREFIX)) return null;
  if (url.includes('?') || url.includes('#')) return null;
  const remainder = url.slice(AVATAR_PACK_URL_PREFIX.length);
  const slash = remainder.indexOf('/');
  if (slash !== 64) return null;
  const packageSha256 = remainder.slice(0, 64);
  if (!/^[a-f0-9]{64}$/.test(packageSha256)) return null;
  const rawPath = remainder.slice(65);
  if (!rawPath || /%2f|%5c/i.test(rawPath)) return null;
  const segments = rawPath.split('/');
  const decoded: string[] = [];
  for (const segment of segments) {
    if (!segment) return null;
    try {
      decoded.push(decodeURIComponent(segment));
    } catch {
      return null;
    }
  }
  const relativePath = decoded.join('/');
  if (!isCindyPackagePath(relativePath)) return null;
  return { packageSha256, relativePath };
}

function packageFilePath(root: string, relative: string): string {
  if (!isCindyPackagePath(relative)) throw new CindyFileError('invalid');
  let current = root;
  const parts = relative.split('/');
  for (const [i, part] of parts.entries()) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink() || (i < parts.length - 1 ? !stat.isDirectory() : !stat.isFile())) {
      throw new CindyFileError('invalid');
    }
  }
  if (!isRealPathWithinRoot(fs.realpathSync.native(current), root)) throw new CindyFileError('invalid');
  return current;
}

function packageDirectory(parent: string, name: string): string {
  const dir = path.join(parent, name);
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new CindyFileError('invalid');
  const real = fs.realpathSync.native(dir);
  if (!isRealPathWithinRoot(real, parent)) throw new CindyFileError('invalid');
  return real;
}

function readInstalledReferences(packages: string): InstalledAvatarPackReference[] {
  let bytes: Buffer | undefined;
  for (const name of [INSTALL_INDEX, `${INSTALL_INDEX}.bak`]) {
    try {
      const content = readBoundedFileNoFollowSync(path.join(packages, name), INDEX_MAX_BYTES, {
        containWithin: packages,
      });
      if (!content) throw new CindyFileError('invalid');
      bytes = content;
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  if (!bytes) return [];
  const parsed = JSON.parse(bytes.toString('utf8'));
  if (!parsed || parsed.formatVersion !== 1 || !Array.isArray(parsed.packs)) {
    throw new CindyFileError('invalid');
  }
  const ids = new Set<string>();
  return parsed.packs.map((entry: unknown): InstalledAvatarPackReference => {
    if (!entry || typeof entry !== 'object') throw new CindyFileError('invalid');
    const ref = entry as InstalledAvatarPackReference;
    if (
      !isValidAvatarPackId(ref.id) ||
      ids.has(ref.id) ||
      typeof ref.packageSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(ref.packageSha256)
    ) {
      throw new CindyFileError('invalid');
    }
    ids.add(ref.id);
    return { id: ref.id, packageSha256: ref.packageSha256 };
  });
}

function declaredStatePaths(manifest: CindyAvatarPackManifest): string[] {
  const paths = new Set<string>();
  for (const entry of Object.values(manifest.states)) {
    if (!entry) continue;
    paths.add(entry.still);
    if (entry.animated) paths.add(entry.animated);
  }
  return [...paths];
}

function declaredAnimatedPaths(manifest: CindyAvatarPackManifest): Set<string> {
  const paths = new Set<string>();
  for (const entry of Object.values(manifest.states)) {
    if (entry?.animated) paths.add(entry.animated);
  }
  return paths;
}

function toInstalledAvatarPack(
  manifest: CindyAvatarPackManifest,
  packageSha256: string,
): InstalledAvatarPack {
  const states: Partial<Record<BotStatusArtworkStatus, InstalledAvatarPackState>> = {};
  for (const [status, entry] of Object.entries(manifest.states)) {
    if (!entry) continue;
    states[status as BotStatusArtworkStatus] = {
      stillUrl: avatarPackAssetUrl(packageSha256, entry.still),
      ...(entry.animated ? { animatedUrl: avatarPackAssetUrl(packageSha256, entry.animated) } : {}),
    };
  }
  return {
    id: manifest.id,
    name: manifest.name,
    packageSha256,
    ...(manifest.defaultHue ? { defaultHue: manifest.defaultHue } : {}),
    states,
    ...(manifest.motion ? { motion: manifest.motion } : {}),
  };
}

export function readInstalledAvatarPacksSync(packsDir: string): InstalledAvatarPack[] {
  if (!fs.existsSync(packsDir)) return [];
  const root = fs.realpathSync.native(packsDir);
  let packages: string;
  let installed: InstalledAvatarPackReference[];
  try {
    packages = packageDirectory(root, PACKAGES_DIR);
    installed = readInstalledReferences(packages);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    return [];
  }
  const packs: InstalledAvatarPack[] = [];
  for (const ref of installed) {
    try {
      const dir = packageDirectory(packages, ref.packageSha256);
      const manifestBytes = readBoundedFileNoFollowSync(
        packageFilePath(dir, CINDY_PACKAGE_MANIFEST),
        CINDY_MANIFEST_MAX_BYTES,
        { containWithin: dir },
      );
      if (!manifestBytes) continue;
      const manifest = parseCindyPackageManifest(JSON.parse(manifestBytes.toString('utf8')));
      if (manifest.type !== 'avatar-pack' || manifest.id !== ref.id) continue;
      let valid = true;
      for (const relative of declaredStatePaths(manifest)) {
        const size = fs.statSync(packageFilePath(dir, relative)).size;
        if (!size || size > AVATAR_PACK_IMAGE_MAX_BYTES) {
          valid = false;
          break;
        }
      }
      if (!valid) continue;
      packs.push(toInstalledAvatarPack(manifest, ref.packageSha256));
    } catch {
      continue;
    }
  }
  return packs;
}

export async function installAvatarPack(
  inspected: Extract<InspectedCindyFile, { type: 'avatar-pack' }>,
  packsDir: string,
  assertCurrent: () => void = () => {},
): Promise<InstalledAvatarPack> {
  const files = new Map<string, Buffer>();
  let total = 0;
  const read = async (relative: string, limit: number): Promise<Buffer> => {
    const cached = files.get(relative);
    if (cached) {
      if (cached.length > limit) throw new CindyFileError('invalid');
      return cached;
    }
    const entry = inspected.zip.file(inspected.prefix + relative);
    if (!entry) throw new CindyFileError('invalid');
    const bytes = await readCindyZipEntry(
      entry,
      Math.min(limit, PLUGIN_MEMBER_UPLOAD_MAX_UNCOMPRESSED_BYTES - total),
    );
    if (!bytes.length) throw new CindyFileError('invalid');
    total += bytes.length;
    files.set(relative, bytes);
    return bytes;
  };
  await read(CINDY_PACKAGE_MANIFEST, CINDY_MANIFEST_MAX_BYTES);
  const sharp = getSharp();
  const animatedPaths = declaredAnimatedPaths(inspected.manifest);
  const checkedImages = new Set<string>();
  for (const relative of declaredStatePaths(inspected.manifest)) {
    const bytes = await read(relative, AVATAR_PACK_IMAGE_MAX_BYTES);
    if (checkedImages.has(relative)) continue;
    const detected = detectAvatarPackImageFormat(bytes);
    if (!detected) throw new CindyFileError('invalid');
    try {
      const metadata = await sharp(bytes, {
        limitInputPixels: AVATAR_PACK_IMAGE_MAX_PIXELS,
      }).metadata();
      const pages = metadata.pages ?? 1;
      const frameHeight = metadata.pageHeight ?? metadata.height;
      if (
        metadata.format !== detected.format ||
        !metadata.width ||
        !frameHeight ||
        !Number.isInteger(pages) ||
        pages < 1 ||
        metadata.width > AVATAR_PACK_IMAGE_MAX_DIMENSION ||
        frameHeight > AVATAR_PACK_IMAGE_MAX_DIMENSION ||
        pages > AVATAR_PACK_IMAGE_MAX_PAGES ||
        metadata.width * frameHeight * pages > AVATAR_PACK_IMAGE_MAX_TOTAL_PIXELS ||
        (!animatedPaths.has(relative) && pages !== 1)
      ) {
        throw new CindyFileError('invalid');
      }
    } catch (error) {
      if (error instanceof CindyFileError) throw error;
      throw new CindyFileError('invalid');
    }
    checkedImages.add(relative);
  }
  for (const relative of files.keys()) {
    const parts = relative.split('/');
    for (let i = 1; i < parts.length; i++) {
      if (files.has(parts.slice(0, i).join('/'))) throw new CindyFileError('invalid');
    }
  }
  assertCurrent();
  await fs.promises.mkdir(packsDir, { recursive: true });
  const root = await fs.promises.realpath(packsDir);
  await fs.promises.mkdir(path.join(root, PACKAGES_DIR), { recursive: true, mode: 0o700 });
  const packages = packageDirectory(root, PACKAGES_DIR);
  return withCrossProcessLock(
    path.join(packages, 'install.lock'),
    { label: 'avatar-pack-install' },
    async (status) => {
      if (!status.held) throw new Error('Avatar pack installation is busy in another process');
      assertCurrent();
      const current = readInstalledReferences(packages);
      const target = path.join(packages, inspected.packageSha256);
      const commit = () => {
        const previousHash = current.find((ref) => ref.id === inspected.manifest.id)?.packageSha256;
        const next = new Map(current.map((ref) => [ref.id, ref]));
        next.set(inspected.manifest.id, {
          id: inspected.manifest.id,
          packageSha256: inspected.packageSha256,
        });
        const nextValues = [...next.values()];
        const content = JSON.stringify({ formatVersion: 1, packs: nextValues });
        if (Buffer.byteLength(content) > INDEX_MAX_BYTES) throw new CindyFileError('invalid');
        assertCurrent();
        packageDirectory(root, PACKAGES_DIR);
        atomicWriteFileSync(path.join(packages, INSTALL_INDEX), content);
        if (
          previousHash &&
          previousHash !== inspected.packageSha256 &&
          !nextValues.some((ref) => ref.packageSha256 === previousHash)
        ) {
          try {
            fs.rmSync(path.join(packages, previousHash), { recursive: true, force: true });
          } catch {
          }
        }
        return toInstalledAvatarPack(inspected.manifest, inspected.packageSha256);
      };
      const verifyExisting = async () => {
        const dir = packageDirectory(packages, inspected.packageSha256);
        for (const [relative, bytes] of files) {
          const existing = await readBoundedFileNoFollow(packageFilePath(dir, relative), bytes.length, {
            containWithin: dir,
          });
          if (!existing?.equals(bytes)) throw new CindyFileError('invalid');
        }
      };
      if (fs.existsSync(target)) {
        await verifyExisting();
        return commit();
      }
      const staging = await fs.promises.mkdtemp(path.join(packages, '.staging-'));
      let promoted = false;
      let committed = false;
      try {
        for (const [relative, bytes] of files) {
          const destination = path.join(staging, relative);
          await fs.promises.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
          await fs.promises.writeFile(destination, bytes, { flag: 'wx', mode: 0o600 });
        }
        assertCurrent();
        packageDirectory(root, PACKAGES_DIR);
        try {
          fs.renameSync(staging, target);
          promoted = true;
        } catch (error) {
          if (!fs.existsSync(target)) throw error;
          await verifyExisting();
        }
        const installed = commit();
        committed = true;
        return installed;
      } finally {
        await fs.promises.rm(staging, { recursive: true, force: true });
        if (
          promoted &&
          !committed &&
          !current.some((ref) => ref.packageSha256 === inspected.packageSha256)
        ) {
          try {
            await fs.promises.rm(target, { recursive: true, force: true });
          } catch {
          }
        }
      }
    },
  );
}

export async function deleteAvatarPack(
  packsDir: string,
  packId: unknown,
  assertCurrent: () => void = () => {},
): Promise<AvatarPackDeleteResult> {
  if (!isValidAvatarPackId(packId)) return { ok: false };
  if (!fs.existsSync(packsDir)) return { ok: false };
  const root = await fs.promises.realpath(packsDir);
  let packages: string;
  try {
    packages = packageDirectory(root, PACKAGES_DIR);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ok: false };
    throw error;
  }
  return withCrossProcessLock(
    path.join(packages, 'install.lock'),
    { label: 'avatar-pack-delete' },
    async (status) => {
      if (!status.held) throw new Error('Avatar pack storage is busy in another process');
      assertCurrent();
      const current = readInstalledReferences(packages);
      const removed = current.find((ref) => ref.id === packId);
      if (!removed) return { ok: false };
      const remaining = current.filter((ref) => ref.id !== packId);
      const content = JSON.stringify({ formatVersion: 1, packs: remaining });
      assertCurrent();
      packageDirectory(root, PACKAGES_DIR);
      atomicWriteFileSync(path.join(packages, INSTALL_INDEX), content);
      if (!remaining.some((ref) => ref.packageSha256 === removed.packageSha256)) {
        try {
          fs.rmSync(path.join(packages, removed.packageSha256), { recursive: true, force: true });
        } catch {
        }
      }
      return { ok: true };
    },
  );
}

export async function readAvatarPackAsset(
  packsDir: string,
  url: string,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const parsed = parseAvatarPackAssetUrl(url);
  if (!parsed) throw new Error('cindy-media: invalid avatar pack url');
  if (!fs.existsSync(packsDir)) {
    throw Object.assign(new Error('Avatar pack not found'), { code: 'ENOENT' });
  }
  const root = await fs.promises.realpath(packsDir);
  const packages = packageDirectory(root, PACKAGES_DIR);
  const installed = readInstalledReferences(packages);
  if (!installed.some((ref) => ref.packageSha256 === parsed.packageSha256)) {
    throw Object.assign(new Error('Avatar pack not installed'), { code: 'ENOENT' });
  }
  const dir = packageDirectory(packages, parsed.packageSha256);
  const manifestBytes = readBoundedFileNoFollowSync(
    packageFilePath(dir, CINDY_PACKAGE_MANIFEST),
    CINDY_MANIFEST_MAX_BYTES,
    { containWithin: dir },
  );
  if (!manifestBytes) throw new Error('cindy-media: invalid avatar pack manifest');
  const manifest = parseCindyPackageManifest(JSON.parse(manifestBytes.toString('utf8')));
  if (manifest.type !== 'avatar-pack') throw new Error('cindy-media: invalid avatar pack manifest');
  const declared = new Set(declaredStatePaths(manifest));
  if (!declared.has(parsed.relativePath)) {
    throw new Error('cindy-media: undeclared avatar pack asset');
  }
  const buffer = await readBoundedFileNoFollow(
    packageFilePath(dir, parsed.relativePath),
    AVATAR_PACK_IMAGE_MAX_BYTES,
    { containWithin: dir },
  );
  if (!buffer || !buffer.length) throw new Error('cindy-media: invalid avatar pack asset');
  const detected = detectAvatarPackImageFormat(buffer);
  if (!detected) throw new Error('cindy-media: invalid avatar pack image');
  return { buffer, mimeType: detected.mimeType };
}
