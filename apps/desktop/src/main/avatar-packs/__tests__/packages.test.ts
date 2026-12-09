import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveAvatarPackDisplayName } from '../../../shared/avatarPacks';
import { parseCindyPackageManifest } from '../../../shared/cindyFile';
import { inspectCindyFile } from '../../cindy-files/reader';
import { setSharpForTest, type SharpModule } from '../../utils/lazySharp';
import {
  AVATAR_PACK_URL_PREFIX,
  deleteAvatarPack,
  installAvatarPack,
  parseAvatarPackAssetUrl,
  readAvatarPackAsset,
  readInstalledAvatarPacksSync,
} from '../packages';

let root: string;
let packsDir: string;

beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cindy-avatar-packs-')));
  packsDir = path.join(root, 'avatar-packs');
});

afterEach(() => {
  setSharpForTest(null);
  fs.rmSync(root, { recursive: true, force: true });
});

async function makePng(width: number, height: number, r = 40): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: { r, g: 80, b: 120, alpha: 1 } },
  }).png().toBuffer();
}

async function makeWebp(width: number, height: number, g = 120): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: { r: 60, g, b: 180, alpha: 1 } },
  }).webp().toBuffer();
}

async function makeAnimatedGif(width: number, height: number, pages: number): Promise<Buffer> {
  const frameBytes = width * height * 4;
  const raw = Buffer.alloc(frameBytes * pages, 180);
  for (let i = 0; i < pages; i++) {
    raw[i * frameBytes] = (i * 37) % 256;
    raw[i * frameBytes + 1] = (i * 73) % 256;
  }
  return sharp(raw, {
    raw: { width, height: height * pages, channels: 4, pageHeight: height },
  })
    .gif({ delay: Array.from({ length: pages }, () => 40) })
    .toBuffer();
}

async function writeArchive(name: string, entries: Record<string, string | Buffer>): Promise<string> {
  const zip = new JSZip();
  for (const [entryPath, content] of Object.entries(entries)) {
    zip.file(entryPath, content);
  }
  const filePath = path.join(root, name);
  fs.writeFileSync(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
  return filePath;
}

describe('avatar-packs packages', () => {
  it('installs, lists, serves declared assets, updates cleanly, and deletes without affecting other packs', async () => {
    const pngV1 = await makePng(32, 32, 30);
    const webpV1 = await makeWebp(32, 32, 90);
    const packAFile = await writeArchive('pack-a-v1.cindy', {
      'cindy.json': JSON.stringify({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'pack-a',
        name: { 'zh-CN': '猫猫一号', en: 'Cat One' },
        defaultHue: 'violet',
        states: {
          idle: { still: 'stills/idle.png', animated: 'animations/idle.webp' },
          done: { still: 'stills/idle.png' },
        },
        motion: { breathingOnRunning: true, donePop: false },
      }),
      'stills/idle.png': pngV1,
      'animations/idle.webp': webpV1,
      'notes.txt': 'undeclared-file',
    });

    const inspectedA1 = await inspectCindyFile(packAFile);
    expect(inspectedA1.type).toBe('avatar-pack');
    if (inspectedA1.type !== 'avatar-pack') return;

    const installedA1 = await installAvatarPack(inspectedA1, packsDir);
    expect(installedA1.id).toBe('pack-a');
    expect(installedA1.defaultHue).toBe('violet');
    expect(installedA1.motion).toEqual({ breathingOnRunning: true, donePop: false });
    expect(installedA1.states.idle?.stillUrl).toBe(
      `${AVATAR_PACK_URL_PREFIX}${inspectedA1.packageSha256}/stills/idle.png`,
    );
    expect(installedA1.states.idle?.animatedUrl).toBe(
      `${AVATAR_PACK_URL_PREFIX}${inspectedA1.packageSha256}/animations/idle.webp`,
    );

    const listed1 = readInstalledAvatarPacksSync(packsDir);
    expect(listed1).toEqual([installedA1]);

    const servedStill = await readAvatarPackAsset(packsDir, installedA1.states.idle!.stillUrl);
    expect(servedStill.mimeType).toBe('image/png');
    expect(servedStill.buffer.equals(pngV1)).toBe(true);

    const servedAnim = await readAvatarPackAsset(packsDir, installedA1.states.idle!.animatedUrl!);
    expect(servedAnim.mimeType).toBe('image/webp');
    expect(servedAnim.buffer.equals(webpV1)).toBe(true);

    await expect(
      readAvatarPackAsset(packsDir, `${AVATAR_PACK_URL_PREFIX}${inspectedA1.packageSha256}/notes.txt`),
    ).rejects.toThrow(/undeclared/);

    const packBFile = await writeArchive('pack-b.cindy', {
      'cindy.json': JSON.stringify({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'pack-b',
        name: 'Pack B',
        states: { idle: { still: 'idle.png' } },
      }),
      'idle.png': await makePng(16, 16, 180),
    });
    const inspectedB = await inspectCindyFile(packBFile);
    if (inspectedB.type !== 'avatar-pack') return;
    await installAvatarPack(inspectedB, packsDir);

    const pngV2 = await makePng(32, 32, 220);
    const packAV2File = await writeArchive('pack-a-v2.cindy', {
      'cindy.json': JSON.stringify({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'pack-a',
        name: { en: 'Cat One v2' },
        states: { idle: { still: 'stills/idle.png' } },
      }),
      'stills/idle.png': pngV2,
    });
    const inspectedA2 = await inspectCindyFile(packAV2File);
    if (inspectedA2.type !== 'avatar-pack') return;
    const installedA2 = await installAvatarPack(inspectedA2, packsDir);
    expect(installedA2.packageSha256).not.toBe(installedA1.packageSha256);
    expect(fs.existsSync(path.join(packsDir, '.packages', installedA1.packageSha256))).toBe(false);
    expect(readInstalledAvatarPacksSync(packsDir).map((p) => p.id)).toEqual(['pack-a', 'pack-b']);

    expect(await deleteAvatarPack(packsDir, 'pack-a')).toEqual({ ok: true });
    expect(fs.existsSync(path.join(packsDir, '.packages', installedA2.packageSha256))).toBe(false);
    expect(readInstalledAvatarPacksSync(packsDir).map((p) => p.id)).toEqual(['pack-b']);
    expect(await deleteAvatarPack(packsDir, 'pack-a')).toEqual({ ok: false });
    expect(await deleteAvatarPack(packsDir, '../bad')).toEqual({ ok: false });
  });

  it('rejects non-image payloads, oversized dimensions, and traversal URLs', async () => {
    const svgPack = await writeArchive('svg-pack.cindy', {
      'cindy.json': JSON.stringify({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'svg-pack',
        name: 'SVG Pack',
        states: { idle: { still: 'stills/idle.png' } },
      }),
      'stills/idle.png': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    });
    const inspectedSvg = await inspectCindyFile(svgPack);
    if (inspectedSvg.type !== 'avatar-pack') return;
    await expect(installAvatarPack(inspectedSvg, packsDir)).rejects.toMatchObject({ code: 'invalid' });

    const hugePack = await writeArchive('huge-pack.cindy', {
      'cindy.json': JSON.stringify({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'huge-pack',
        name: 'Huge Pack',
        states: { idle: { still: 'stills/idle.png' } },
      }),
      'stills/idle.png': await makePng(2049, 16),
    });
    const inspectedHuge = await inspectCindyFile(hugePack);
    if (inspectedHuge.type !== 'avatar-pack') return;
    await expect(installAvatarPack(inspectedHuge, packsDir)).rejects.toMatchObject({ code: 'invalid' });

    const hash = 'a'.repeat(64);
    expect(parseAvatarPackAssetUrl(`${AVATAR_PACK_URL_PREFIX}${hash}/../secret.png`)).toBeNull();
    expect(parseAvatarPackAssetUrl(`${AVATAR_PACK_URL_PREFIX}${hash}/stills%2fidle.png`)).toBeNull();
    expect(parseAvatarPackAssetUrl(`${AVATAR_PACK_URL_PREFIX}${hash}/stills/idle.png?x=1`)).toBeNull();
    expect(parseAvatarPackAssetUrl(`${AVATAR_PACK_URL_PREFIX}short/stills/idle.png`)).toBeNull();
  });

  it('rejects multi-frame images in still slots and animated images exceeding page or total pixel caps', async () => {
    const validStill = await makePng(16, 16, 40);
    const smallAnim = await makeAnimatedGif(16, 16, 3);

    const stillMultiFrameFile = await writeArchive('still-animated.cindy', {
      'cindy.json': JSON.stringify({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'still-animated',
        name: 'Still Animated',
        states: { idle: { still: 'stills/idle.gif' } },
      }),
      'stills/idle.gif': smallAnim,
    });
    const inspectedStillMulti = await inspectCindyFile(stillMultiFrameFile);
    if (inspectedStillMulti.type !== 'avatar-pack') return;
    await expect(installAvatarPack(inspectedStillMulti, packsDir)).rejects.toMatchObject({ code: 'invalid' });

    const tooManyPagesGif = await makeAnimatedGif(8, 8, 241);
    const tooManyPagesFile = await writeArchive('too-many-pages.cindy', {
      'cindy.json': JSON.stringify({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'too-many-pages',
        name: 'Too Many Pages',
        states: { idle: { still: 'stills/idle.png', animated: 'animations/idle.gif' } },
      }),
      'stills/idle.png': validStill,
      'animations/idle.gif': tooManyPagesGif,
    });
    const inspectedPages = await inspectCindyFile(tooManyPagesFile);
    if (inspectedPages.type !== 'avatar-pack') return;
    await expect(installAvatarPack(inspectedPages, packsDir)).rejects.toMatchObject({ code: 'invalid' });

    const pixelBombWebp = await makeWebp(16, 16, 120);
    const pixelBombFile = await writeArchive('pixel-bomb.cindy', {
      'cindy.json': JSON.stringify({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'pixel-bomb',
        name: 'Pixel Bomb',
        states: { idle: { still: 'stills/idle.png', animated: 'animations/idle.webp' } },
      }),
      'stills/idle.png': validStill,
      'animations/idle.webp': pixelBombWebp,
    });
    const inspectedPixels = await inspectCindyFile(pixelBombFile);
    if (inspectedPixels.type !== 'avatar-pack') return;
    setSharpForTest(
      ((input: Buffer, options?: Parameters<typeof sharp>[1]) => {
        if (input.equals(pixelBombWebp)) {
          return {
            metadata: async () => ({
              format: 'webp',
              width: 2048,
              height: 2048 * 20,
              pageHeight: 2048,
              pages: 20,
            }),
          };
        }
        return sharp(input, options);
      }) as unknown as SharpModule,
    );
    await expect(installAvatarPack(inspectedPixels, packsDir)).rejects.toMatchObject({ code: 'invalid' });
    setSharpForTest(null);

    const validAnimatedFile = await writeArchive('valid-animated.cindy', {
      'cindy.json': JSON.stringify({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'valid-animated',
        name: 'Valid Animated',
        states: { idle: { still: 'stills/idle.png', animated: 'animations/idle.gif' } },
      }),
      'stills/idle.png': validStill,
      'animations/idle.gif': smallAnim,
    });
    const inspectedValid = await inspectCindyFile(validAnimatedFile);
    if (inspectedValid.type !== 'avatar-pack') return;
    const installed = await installAvatarPack(inspectedValid, packsDir);
    expect(installed.id).toBe('valid-animated');
  });

  it('cleans up promoted package directory when commit fails after rename', async () => {
    const file = await writeArchive('commit-fail.cindy', {
      'cindy.json': JSON.stringify({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'commit-fail',
        name: 'Commit Fail',
        states: { idle: { still: 'stills/idle.png' } },
      }),
      'stills/idle.png': await makePng(16, 16, 90),
    });
    const inspected = await inspectCindyFile(file);
    if (inspected.type !== 'avatar-pack') return;

    let checks = 0;
    await expect(
      installAvatarPack(inspected, packsDir, () => {
        checks += 1;
        if (checks === 4) throw new Error('session-changed-during-commit');
      }),
    ).rejects.toThrow('session-changed-during-commit');

    expect(fs.existsSync(path.join(packsDir, '.packages', inspected.packageSha256))).toBe(false);
    expect(readInstalledAvatarPacksSync(packsDir)).toEqual([]);
  });

  it('resolves localized display names with fallback order and ignores prototype keys', () => {
    const pack = {
      id: 'black-cat-buddy',
      name: { 'zh-CN': '小黑猫伙伴', en: 'Black Cat Buddy', ja: '黒猫バディ' },
    };
    expect(resolveAvatarPackDisplayName(pack, 'zh-CN')).toBe('小黑猫伙伴');
    expect(resolveAvatarPackDisplayName(pack, 'zh-TW')).toBe('小黑猫伙伴');
    expect(resolveAvatarPackDisplayName(pack, 'en-US')).toBe('Black Cat Buddy');
    expect(resolveAvatarPackDisplayName(pack, 'fr')).toBe('Black Cat Buddy');
    expect(resolveAvatarPackDisplayName(pack, 'toString')).toBe('Black Cat Buddy');
    expect(resolveAvatarPackDisplayName(pack, 'constructor')).toBe('Black Cat Buddy');
    expect(resolveAvatarPackDisplayName(pack, 'valueOf')).toBe('Black Cat Buddy');
    expect(resolveAvatarPackDisplayName({ id: 'plain', name: 'Plain Name' }, 'zh-CN')).toBe('Plain Name');
    expect(() =>
      parseCindyPackageManifest({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'proto-pack',
        name: { toString: 'evil' },
        states: { idle: { still: 'idle.png' } },
      }),
    ).toThrow('invalid');
    expect(() =>
      parseCindyPackageManifest({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'proto-pack',
        name: { valueOf: 'evil' },
        states: { idle: { still: 'idle.png' } },
      }),
    ).toThrow('invalid');
    expect(() =>
      parseCindyPackageManifest({
        formatVersion: 1,
        type: 'avatar-pack',
        id: 'proto-pack',
        name: { constructor: 'evil' },
        states: { idle: { still: 'idle.png' } },
      }),
    ).toThrow('invalid');
  });
});
