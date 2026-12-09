import { describe, expect, it, vi } from 'vitest';

import {
  setBotStatusArtworkCore,
  setBotStatusArtworkPackCore,
  type BotStatusArtworkRow,
  type SetBotStatusArtworkDeps,
  type SetBotStatusArtworkPackDeps,
} from '../botStatusArtworkCore';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const URL_A = `cindy-media://blobs/${HASH_A}.png`;
const URL_B = `cindy-media://blobs/${HASH_B}.webp`;

function makeDeps(
  overrides: Partial<SetBotStatusArtworkDeps<{ id: string }> & Pick<SetBotStatusArtworkPackDeps<{ id: string }>, 'hasPack'>> = {},
): SetBotStatusArtworkDeps<{ id: string }> & Pick<SetBotStatusArtworkPackDeps<{ id: string }>, 'hasPack'> {
  const row: BotStatusArtworkRow = {
    status: 'active',
    statusArtwork: JSON.stringify({ idle: URL_A }),
    currentVersion: 3,
  };
  return {
    readCurrent: vi.fn(async () => row),
    decodeImage: vi.fn((raw) => (raw === 'valid' ? { buffer: Buffer.from('img'), mimeType: 'image/webp' } : null)),
    storeImage: vi.fn(async () => ({ url: URL_B })),
    hasPack: vi.fn(() => true),
    commitUpdate: vi.fn(async () => {}),
    readProfile: vi.fn(async (id) => ({ id })),
    broadcastUpdated: vi.fn(),
    assertCurrent: vi.fn(),
    now: () => 1700000000000,
    newId: (() => {
      let n = 0;
      return () => `ref-${++n}`;
    })(),
    ...overrides,
  };
}

describe('setBotStatusArtworkCore', () => {
  it('stores uploaded artwork, commits serialized statusArtwork with media refs, and broadcasts', async () => {
    const deps = makeDeps();
    const result = await setBotStatusArtworkCore(
      { botId: 'bot-1', status: 'running', avatarImageBase64: 'valid' },
      deps,
    );

    expect(result).toEqual({ canceled: false, profile: { id: 'bot-1' } });
    expect(deps.storeImage).toHaveBeenCalledTimes(1);
    expect(deps.commitUpdate).toHaveBeenCalledWith({
      id: 'bot-1',
      statusArtwork: JSON.stringify({ idle: URL_A, running: URL_B }),
      expectedStatusArtwork: JSON.stringify({ idle: URL_A }),
      botStatusArtworkRefs: [
        { id: 'ref-1', hash: HASH_A, createdAt: 1700000000000 },
        { id: 'ref-2', hash: HASH_B, createdAt: 1700000000000 },
      ],
      expectedCurrentVersion: 3,
      now: 1700000000000,
    });
    expect(deps.broadcastUpdated).toHaveBeenCalledWith('bot-1');
  });

  it('preserves bound packId without treating it as a managed media ref', async () => {
    const existing = JSON.stringify({ packId: 'black-cat-buddy', idle: URL_A });
    const deps = makeDeps({
      readCurrent: vi.fn(async () => ({ status: 'active', statusArtwork: existing, currentVersion: 4 })),
    });
    await setBotStatusArtworkCore(
      { botId: 'bot-1', status: 'running', avatarImageBase64: 'valid' },
      deps,
    );
    expect(deps.commitUpdate).toHaveBeenCalledWith({
      id: 'bot-1',
      statusArtwork: JSON.stringify({ packId: 'black-cat-buddy', idle: URL_A, running: URL_B }),
      expectedStatusArtwork: existing,
      botStatusArtworkRefs: [
        { id: 'ref-1', hash: HASH_A, createdAt: 1700000000000 },
        { id: 'ref-2', hash: HASH_B, createdAt: 1700000000000 },
      ],
      expectedCurrentVersion: 4,
      now: 1700000000000,
    });
  });

  it('clears one status entry without touching media storage', async () => {
    const deps = makeDeps();
    await setBotStatusArtworkCore({ botId: 'bot-1', status: 'idle', clear: true }, deps);

    expect(deps.storeImage).not.toHaveBeenCalled();
    expect(deps.commitUpdate).toHaveBeenCalledWith({
      id: 'bot-1',
      statusArtwork: '',
      expectedStatusArtwork: JSON.stringify({ idle: URL_A }),
      botStatusArtworkRefs: [],
      expectedCurrentVersion: 3,
      now: 1700000000000,
    });
  });

  it('rejects invalid status, non-boolean clear, invalid image, missing bot, and archived bot', async () => {
    const deps = makeDeps();
    await expect(
      setBotStatusArtworkCore({ botId: 'bot-1', status: 'sleeping', clear: true }, deps),
    ).rejects.toThrow(/INVALID_PARAMS/);

    await expect(
      setBotStatusArtworkCore({ botId: 'bot-1', status: 'idle', clear: 'yes' }, deps),
    ).rejects.toThrow(/INVALID_PARAMS/);

    await expect(
      setBotStatusArtworkCore({ botId: 'bot-1', status: 'idle', avatarImageBase64: 'bad' }, deps),
    ).rejects.toThrow(/INVALID_PARAMS/);

    await expect(
      setBotStatusArtworkCore(
        { botId: 'missing', status: 'idle', clear: true },
        makeDeps({ readCurrent: vi.fn(async () => null) }),
      ),
    ).rejects.toThrow(/NOT_FOUND/);

    await expect(
      setBotStatusArtworkCore(
        { botId: 'archived-bot', status: 'idle', clear: true },
        makeDeps({
          readCurrent: vi.fn(async () => ({ status: 'archived', statusArtwork: '', currentVersion: 1 })),
        }),
      ),
    ).rejects.toThrow(/PRECONDITION_FAILED/);

    await expect(
      setBotStatusArtworkCore(
        { botId: 'deleting-bot', status: 'idle', clear: true },
        makeDeps({
          readCurrent: vi.fn(async () => ({ status: 'deleting', statusArtwork: '', currentVersion: 1 })),
        }),
      ),
    ).rejects.toThrow(/PRECONDITION_FAILED/);

    expect(deps.commitUpdate).not.toHaveBeenCalled();
    expect(deps.broadcastUpdated).not.toHaveBeenCalled();
  });
});

describe('setBotStatusArtworkPackCore', () => {
  it('binds and clears packId with CAS while preserving existing per-status overrides and media refs', async () => {
    const deps = makeDeps();
    const bound = await setBotStatusArtworkPackCore(
      { botId: 'bot-1', packId: 'black-cat-buddy' },
      deps,
    );
    expect(bound).toEqual({ canceled: false, profile: { id: 'bot-1' } });
    expect(deps.commitUpdate).toHaveBeenCalledWith({
      id: 'bot-1',
      statusArtwork: JSON.stringify({ idle: URL_A, packId: 'black-cat-buddy' }),
      expectedStatusArtwork: JSON.stringify({ idle: URL_A }),
      botStatusArtworkRefs: [{ id: 'ref-1', hash: HASH_A, createdAt: 1700000000000 }],
      expectedCurrentVersion: 3,
      now: 1700000000000,
    });
    expect(deps.broadcastUpdated).toHaveBeenCalledWith('bot-1');

    const withPackOnly = makeDeps({
      readCurrent: vi.fn(async () => ({
        status: 'active',
        statusArtwork: JSON.stringify({ packId: 'black-cat-buddy' }),
        currentVersion: 5,
      })),
    });
    await setBotStatusArtworkPackCore({ botId: 'bot-1', packId: null }, withPackOnly);
    expect(withPackOnly.commitUpdate).toHaveBeenCalledWith({
      id: 'bot-1',
      statusArtwork: '',
      expectedStatusArtwork: JSON.stringify({ packId: 'black-cat-buddy' }),
      botStatusArtworkRefs: [],
      expectedCurrentVersion: 5,
      now: 1700000000000,
    });
  });

  it('rejects invalid packId, missing bot, and archived or deleting bots', async () => {
    const deps = makeDeps();
    await expect(
      setBotStatusArtworkPackCore({ botId: 'bot-1', packId: '../escape' }, deps),
    ).rejects.toThrow(/INVALID_PARAMS/);
    await expect(
      setBotStatusArtworkPackCore({ botId: 'bot-1', packId: 'con' }, deps),
    ).rejects.toThrow(/INVALID_PARAMS/);
    await expect(
      setBotStatusArtworkPackCore({ botId: 'bot-1', packId: 123 }, deps),
    ).rejects.toThrow(/INVALID_PARAMS/);

    await expect(
      setBotStatusArtworkPackCore(
        { botId: 'missing', packId: 'black-cat-buddy' },
        makeDeps({ readCurrent: vi.fn(async () => null) }),
      ),
    ).rejects.toThrow(/NOT_FOUND/);

    await expect(
      setBotStatusArtworkPackCore(
        { botId: 'archived-bot', packId: 'black-cat-buddy' },
        makeDeps({
          readCurrent: vi.fn(async () => ({ status: 'archived', statusArtwork: '', currentVersion: 1 })),
        }),
      ),
    ).rejects.toThrow(/PRECONDITION_FAILED/);

    await expect(
      setBotStatusArtworkPackCore(
        { botId: 'deleting-bot', packId: null },
        makeDeps({
          readCurrent: vi.fn(async () => ({ status: 'deleting', statusArtwork: '', currentVersion: 1 })),
        }),
      ),
    ).rejects.toThrow(/PRECONDITION_FAILED/);

    const uninstalledDeps = makeDeps({ hasPack: vi.fn(() => false) });
    await expect(
      setBotStatusArtworkPackCore({ botId: 'bot-1', packId: 'missing-pack' }, uninstalledDeps),
    ).rejects.toThrow(/NOT_FOUND/);
    expect(uninstalledDeps.commitUpdate).not.toHaveBeenCalled();
    expect(uninstalledDeps.broadcastUpdated).not.toHaveBeenCalled();

    await setBotStatusArtworkPackCore({ botId: 'bot-1', packId: null }, uninstalledDeps);
    expect(uninstalledDeps.commitUpdate).toHaveBeenCalledTimes(1);

    expect(deps.commitUpdate).not.toHaveBeenCalled();
    expect(deps.broadcastUpdated).not.toHaveBeenCalled();
  });
});
