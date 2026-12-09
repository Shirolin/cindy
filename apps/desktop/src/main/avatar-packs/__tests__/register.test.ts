import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  userData: '',
  ownerId: 'owner-a' as string | null,
  generation: 1,
  pending: false,
  guard: vi.fn(),
  send: vi.fn(),
  showOpenDialog: vi.fn(),
  protocolHandler: null as ((request: Request) => Promise<Response>) | null,
  stableListeners: new Set<() => void>(),
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  dialog: { showOpenDialog: state.showOpenDialog },
  ipcMain: { handle: (name: string, handler: never) => state.handlers.set(name, handler) },
  protocol: {
    handle: (_scheme: string, handler: (request: Request) => Promise<Response>) => {
      state.protocolHandler = handler;
    },
  },
  BrowserWindow: {
    fromWebContents: () => ({ id: 1 }),
    getAllWindows: () => [{ id: 1, webContents: { send: state.send } }],
  },
}));

vi.mock('../../security/trustedAppRenderer.js', () => ({
  assertTrustedAppRendererEvent: state.guard,
  isTrustedCindyRendererWindow: () => true,
}));
vi.mock('../../logger', () => ({ createLogger: () => ({ warn() {}, info() {}, error() {} }) }));
vi.mock('../../appSessionState', () => ({
  activeOwnerScopeKey: () => `${state.ownerId ? 'local' : 'signed-out'}:${state.ownerId ?? 'none'}:${state.generation}`,
  getActiveAppSession: () => ({
    mode: state.ownerId ? 'local' : 'signed-out',
    dataOwnerId: state.ownerId,
    generation: state.generation,
  }),
  isAppSessionBoundaryPending: () => state.pending,
  ownerScopedUserDataPath: (...parts: string[]) =>
    path.join(state.userData, 'owners', state.ownerId ?? 'none', ...parts),
  onAppSessionStable: (listener: () => void) => {
    state.stableListeners.add(listener);
    return () => {
      state.stableListeners.delete(listener);
    };
  },
}));

import { registerCindyMediaProtocolHandler } from '../../cindy-media/cindyMediaProtocol';
import { registerAvatarPacksIpc } from '../register';

let root: string;
const event = { sender: { id: 1 } };

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cindy-avatar-packs-ipc-')));
  state.userData = path.join(root, 'userData');
  state.ownerId = 'owner-a';
  state.generation = 1;
  state.pending = false;
  state.guard.mockReset();
  state.send.mockReset();
  state.showOpenDialog.mockReset();
  state.protocolHandler = null;
  state.stableListeners.clear();
  state.handlers.clear();
  registerAvatarPacksIpc();
  registerCindyMediaProtocolHandler();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

async function makePackFile(id: string): Promise<string> {
  const png = await sharp({
    create: { width: 16, height: 16, channels: 4, background: { r: 20, g: 40, b: 80, alpha: 1 } },
  }).png().toBuffer();
  const zip = new JSZip();
  zip.file('cindy.json', JSON.stringify({
    formatVersion: 1,
    type: 'avatar-pack',
    id,
    name: { en: `Pack ${id}`, 'zh-CN': `头像包 ${id}` },
    states: { idle: { still: 'stills/idle.png' } },
  }));
  zip.file('stills/idle.png', png);
  const filePath = path.join(root, `${id}.cindy`);
  fs.writeFileSync(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
  return filePath;
}

describe('avatar-packs IPC', () => {
  it('lists, imports via filePath or dialog, broadcasts changes, and deletes packs', async () => {
    const list = () => state.handlers.get('avatar-packs:list')!(event);
    const importPack = (filePath?: unknown) => state.handlers.get('avatar-packs:import')!(event, filePath);
    const deletePack = (packId: unknown) => state.handlers.get('avatar-packs:delete')!(event, packId);

    expect(await list()).toEqual([]);

    state.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    expect(await importPack()).toEqual({ type: 'cancelled' });

    const packPath = await makePackFile('cat-buddy');
    state.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [packPath] });
    expect(await importPack()).toMatchObject({ type: 'avatar-pack', id: 'cat-buddy' });
    expect(state.send).toHaveBeenCalledWith(
      'avatar-packs:changed',
      [expect.objectContaining({ id: 'cat-buddy' })],
    );

    const listed = await list();
    expect(listed).toEqual([expect.objectContaining({ id: 'cat-buddy' })]);

    expect(await deletePack('cat-buddy')).toEqual({ ok: true });
    expect(await list()).toEqual([]);
    expect(state.send).toHaveBeenLastCalledWith('avatar-packs:changed', []);
  });

  it('rejects untrusted callers, invalid paths, and non-avatar-pack archives', async () => {
    state.guard.mockImplementationOnce(() => { throw new Error('Untrusted sender'); });
    await expect(state.handlers.get('avatar-packs:list')!(event)).rejects.toThrow('Untrusted sender');

    expect(await state.handlers.get('avatar-packs:import')!(event, 'relative.cindy')).toEqual({ type: 'invalid' });

    const zip = new JSZip();
    zip.file('cindy.json', JSON.stringify({ formatVersion: 1, type: 'theme', themes: ['light.json'] }));
    zip.file('light.json', '{}');
    const themePath = path.join(root, 'theme.cindy');
    fs.writeFileSync(themePath, await zip.generateAsync({ type: 'nodebuffer' }));
    expect(await state.handlers.get('avatar-packs:import')!(event, themePath)).toEqual({ type: 'unsupported' });
  });

  it('scopes packs per owner, blocks protocol reads while signed out or pending, and broadcasts on session stable', async () => {
    const list = () => state.handlers.get('avatar-packs:list')!(event) as Promise<Array<{ id: string; states: { idle?: { stillUrl: string } } }>>;
    const importPack = (filePath?: unknown) => state.handlers.get('avatar-packs:import')!(event, filePath);
    const deletePack = (packId: unknown) => state.handlers.get('avatar-packs:delete')!(event, packId);

    const packPath = await makePackFile('owner-a-pack');
    expect(await importPack(packPath)).toMatchObject({ type: 'avatar-pack', id: 'owner-a-pack' });
    const ownerAPacks = await list();
    expect(ownerAPacks).toHaveLength(1);
    const assetUrl = ownerAPacks[0]!.states.idle!.stillUrl;

    const okResponse = await state.protocolHandler!(new Request(assetUrl));
    expect(okResponse.status).toBe(200);
    expect(okResponse.headers.get('X-Content-Type-Options')).toBe('nosniff');

    state.ownerId = 'owner-b';
    state.generation += 1;
    expect(await list()).toEqual([]);
    expect(await deletePack('owner-a-pack')).toEqual({ ok: false });
    expect((await state.protocolHandler!(new Request(assetUrl))).status).toBe(404);

    state.send.mockClear();
    for (const listener of state.stableListeners) listener();
    expect(state.send).toHaveBeenCalledWith('avatar-packs:changed', []);

    state.ownerId = null;
    state.generation += 1;
    expect(await list()).toEqual([]);
    expect(await importPack(packPath)).toEqual({ type: 'failed' });
    expect(await deletePack('owner-a-pack')).toEqual({ ok: false });
    expect((await state.protocolHandler!(new Request(assetUrl))).status).toBe(403);

    state.ownerId = 'owner-a';
    state.generation += 1;
    state.send.mockClear();
    for (const listener of state.stableListeners) listener();
    expect(state.send).toHaveBeenCalledWith(
      'avatar-packs:changed',
      [expect.objectContaining({ id: 'owner-a-pack' })],
    );

    state.pending = true;
    expect(await list()).toEqual([]);
    expect(await importPack(packPath)).toEqual({ type: 'failed' });
    expect(await deletePack('owner-a-pack')).toEqual({ ok: false });
    expect((await state.protocolHandler!(new Request(assetUrl))).status).toBe(403);

    state.pending = false;
    state.showOpenDialog.mockImplementationOnce(async () => {
      state.generation += 1;
      return { canceled: false, filePaths: [packPath] };
    });
    expect(await importPack()).toEqual({ type: 'failed' });
  });
});
