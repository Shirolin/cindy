import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inspectCindyFile, readCindyZipEntry } from '../reader';

let root: string;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'cindy-file-reader-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

async function archive(files: Record<string, string>, prefix = '') {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) zip.file(prefix + name, content);
  const file = path.join(root, 'sample.cindy');
  await fs.writeFile(file, await zip.generateAsync({ type: 'nodebuffer' }));
  return file;
}

const manifest = { formatVersion: 1, type: 'theme', themes: ['themes/light.json'] };

describe('Cindy file identification', () => {
  it.each(['', 'wrapped/'])('delegates legacy ghost.json packages unchanged (%s)', async (prefix) => {
    const file = await archive({
      'ghost.json': '{"schemaVersion":3,"id":"legacy"}',
      'main.js': '// original plugin bytes',
      'cindy.json': '{"formatVersion":999,"type":"future"}',
    }, prefix);
    const before = await fs.readFile(file);
    expect(await inspectCindyFile(file)).toEqual({ type: 'plugin' });
    expect(await fs.readFile(file)).toEqual(before);
  });

  it.each(['', 'wrapped/'])('identifies a declared theme and binds it to package bytes (%s)', async (prefix) => {
    const file = await archive({ 'cindy.json': JSON.stringify(manifest), 'themes/light.json': '{}' }, prefix);
    const result = await inspectCindyFile(file);
    expect(result.type).toBe('theme');
    if (result.type !== 'theme') return;
    expect(result.manifest).toEqual(manifest);
    expect(result.packageSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(await readCindyZipEntry(result.zip.file(prefix + 'themes/light.json')!, 100)).toEqual(Buffer.from('{}'));
  });

  it.each([
    { ...manifest, type: 'future-document' },
    { ...manifest, formatVersion: 3 },
  ])('reports unsupported types and newer formats without plugin fallback: %j', async (value) => {
    const file = await archive({ 'cindy.json': JSON.stringify(value) });
    await expect(inspectCindyFile(file)).rejects.toMatchObject({ code: 'unsupported' });
    expect(await fs.readdir(root)).toEqual(['sample.cindy']);
  });

  it('recognizes v2 resource declarations while preserving v1 dispatch', async () => {
    const value = { ...manifest, formatVersion: 2, resources: [{ id: 'body', kind: 'font', path: 'assets/body.ttf' }] };
    const result = await inspectCindyFile(await archive({ 'cindy.json': JSON.stringify(value) }));
    expect(result).toMatchObject({ type: 'theme', manifest: value });
  });

  it.each([
    'not json',
    JSON.stringify({ ...manifest, formatVersion: 0 }),
    JSON.stringify({ ...manifest, themes: ['../outside.json'] }),
    JSON.stringify({ ...manifest, themes: [] }),
    JSON.stringify({ ...manifest, formatVersion: 2, resources: [{ id: 'bg', kind: 'image', path: '../outside.png' }] }),
    JSON.stringify({ ...manifest, formatVersion: 2, resources: [{ id: 'bg', kind: 'script', path: 'code.js' }] }),
    JSON.stringify({ ...manifest, formatVersion: 2, resources: [{ id: 'bg', kind: 'image', path: 'a.png' }, { id: 'bg', kind: 'image', path: 'b.png' }] }),
  ])('keeps invalid declarations separate from unsupported types: %s', async (value) => {
    await expect(inspectCindyFile(await archive({ 'cindy.json': value }))).rejects.toMatchObject({ code: 'invalid' });
  });

  it('rejects unsafe original paths even if JSZip canonicalizes them', async () => {
    await expect(inspectCindyFile(await archive({
      'cindy.json': JSON.stringify(manifest), '../escape.txt': 'escape',
    }))).rejects.toMatchObject({ code: 'invalid' });
  });

  it('rejects path aliases, symbolic links and oversized manifest output', async () => {
    const zip = new JSZip();
    zip.file('cindy.json', JSON.stringify(manifest));
    zip.file('CINDY.JSON', '{}');
    const file = path.join(root, 'sample.cindy');
    await fs.writeFile(file, await zip.generateAsync({ type: 'nodebuffer' }));
    await expect(inspectCindyFile(file)).rejects.toMatchObject({ code: 'invalid' });
    zip.remove('CINDY.JSON');
    zip.file('asset.png', '/outside', { unixPermissions: 0o120777 });
    await fs.writeFile(file, await zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' }));
    await expect(inspectCindyFile(file)).rejects.toMatchObject({ code: 'invalid' });
    zip.remove('asset.png');
    zip.file('cindy.json', ' '.repeat(256 * 1024 + 1));
    await fs.writeFile(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    await expect(inspectCindyFile(file)).rejects.toMatchObject({ code: 'invalid' });
  });

  it.each(['', 'wrapped/'])('identifies a declared avatar-pack and binds it to package bytes (%s)', async (prefix) => {
    const packManifest = {
      formatVersion: 1,
      type: 'avatar-pack',
      id: 'black-cat-buddy',
      name: { 'zh-CN': '小黑猫伙伴', en: 'Black Cat Buddy' },
      defaultHue: 'violet',
      states: {
        idle: { still: 'stills/idle.png', animated: 'animations/idle.webp' },
      },
      motion: { breathingOnRunning: true, donePop: true },
    };
    const file = await archive({
      'cindy.json': JSON.stringify(packManifest),
      'stills/idle.png': 'stub',
      'animations/idle.webp': 'stub',
    }, prefix);
    const result = await inspectCindyFile(file);
    expect(result.type).toBe('avatar-pack');
    if (result.type !== 'avatar-pack') return;
    expect(result.manifest).toEqual(packManifest);
    expect(result.packageSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects unsupported avatar-pack format versions and invalid avatar-pack manifests', async () => {
    const validBase = {
      formatVersion: 1,
      type: 'avatar-pack',
      id: 'sample-pack',
      name: 'Sample Pack',
      states: { idle: { still: 'stills/idle.png' } },
    };
    await expect(
      inspectCindyFile(await archive({ 'cindy.json': JSON.stringify({ ...validBase, formatVersion: 2 }) })),
    ).rejects.toMatchObject({ code: 'unsupported' });

    const invalidCases = [
      { ...validBase, id: 'Bad_Id' },
      { ...validBase, id: 'con' },
      { ...validBase, name: '' },
      { ...validBase, name: {} },
      { ...validBase, defaultHue: 'rainbow' },
      { ...validBase, states: {} },
      { ...validBase, states: { sleeping: { still: 'stills/idle.png' } } },
      { ...validBase, states: { idle: { still: '../outside.png' } } },
      { ...validBase, states: { idle: { still: 'stills/idle.png', extra: 'x' } } },
      { ...validBase, motion: { breathingOnRunning: 'yes' } },
      { ...validBase, motion: { unknownFlag: true } },
      { ...validBase, script: 'evil.js' },
    ];
    for (const bad of invalidCases) {
      await expect(
        inspectCindyFile(await archive({ 'cindy.json': JSON.stringify(bad) })),
      ).rejects.toMatchObject({ code: 'invalid' });
    }
  });
});
