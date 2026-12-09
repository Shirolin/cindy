// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { InstalledAvatarPack } from '../../../../shared/avatarPacks';
import {
  getAvatarPacks,
  refreshAvatarPacks,
  resetAvatarPackStoreForTests,
  useAvatarPacks,
} from '../avatarPackStore';

function makePack(id: string, shaChar: string): InstalledAvatarPack {
  const sha = shaChar.repeat(64);
  return {
    id,
    name: { en: id },
    packageSha256: sha,
    defaultHue: 'violet',
    states: {
      idle: { stillUrl: `cindy-media://avatar-packs/${sha}/stills/idle.png` },
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  cleanup();
  resetAvatarPackStoreForTests();
  delete (window as { electronAPI?: unknown }).electronAPI;
  vi.clearAllMocks();
});

describe('avatarPackStore', () => {
  it('ignores a stale list() response that resolves after a newer onChanged push', async () => {
    const initialList = deferred<InstalledAvatarPack[]>();
    const newPack = makePack('fresh-cat', '1');
    let onChangedCb: ((packs: InstalledAvatarPack[]) => void) | undefined;

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list: vi.fn(() => initialList.promise),
          import: vi.fn(),
          delete: vi.fn(),
          onChanged: vi.fn((cb: (packs: InstalledAvatarPack[]) => void) => {
            onChangedCb = cb;
            return () => {};
          }),
        },
      },
    });

    const view = renderHook(() => useAvatarPacks());
    expect(view.result.current).toEqual([]);

    act(() => {
      onChangedCb?.([newPack]);
    });
    expect(view.result.current.map((pack) => pack.id)).toEqual(['fresh-cat']);

    await act(async () => {
      initialList.resolve([]);
      await initialList.promise;
    });

    expect(getAvatarPacks().map((pack) => pack.id)).toEqual(['fresh-cat']);
    expect(view.result.current.map((pack) => pack.id)).toEqual(['fresh-cat']);
  });

  it('ignores a stale non-empty list() that resolves after onChanged([]) clears packs', async () => {
    const staleList = deferred<InstalledAvatarPack[]>();
    const oldPack = makePack('stale-cat', '2');
    let onChangedCb: ((packs: InstalledAvatarPack[]) => void) | undefined;

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list: vi.fn(() => staleList.promise),
          import: vi.fn(),
          delete: vi.fn(),
          onChanged: vi.fn((cb: (packs: InstalledAvatarPack[]) => void) => {
            onChangedCb = cb;
            return () => {};
          }),
        },
      },
    });

    const view = renderHook(() => useAvatarPacks());
    act(() => {
      onChangedCb?.([]);
    });

    await act(async () => {
      staleList.resolve([oldPack]);
      await staleList.promise;
    });

    expect(getAvatarPacks()).toEqual([]);
    expect(view.result.current).toEqual([]);
  });

  it('ignores an older overlapping refreshAvatarPacks() resolution after a newer one lands', async () => {
    const first = deferred<InstalledAvatarPack[]>();
    const second = deferred<InstalledAvatarPack[]>();
    const oldPack = makePack('old-pack', '3');
    const newPack = makePack('new-pack', '4');
    const list = vi
      .fn<() => Promise<InstalledAvatarPack[]>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list,
          import: vi.fn(),
          delete: vi.fn(),
          onChanged: vi.fn(() => () => {}),
        },
      },
    });

    const p1 = refreshAvatarPacks();
    const p2 = refreshAvatarPacks();

    second.resolve([newPack]);
    await p2;
    expect(getAvatarPacks().map((pack) => pack.id)).toEqual(['new-pack']);

    first.resolve([oldPack]);
    await p1;
    expect(getAvatarPacks().map((pack) => pack.id)).toEqual(['new-pack']);
  });

  it('retries list() on subsequent mount after a startup rejection instead of wedging empty', async () => {
    const recoveredPack = makePack('recovered-cat', '5');
    const firstAttempt = deferred<InstalledAvatarPack[]>();
    const list = vi
      .fn<() => Promise<InstalledAvatarPack[]>>()
      .mockReturnValueOnce(firstAttempt.promise)
      .mockResolvedValueOnce([recoveredPack]);

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list,
          import: vi.fn(),
          delete: vi.fn(),
          onChanged: vi.fn(() => () => {}),
        },
      },
    });

    const firstMount = renderHook(() => useAvatarPacks());
    expect(list).toHaveBeenCalledTimes(1);

    const concurrentMount = renderHook(() => useAvatarPacks());
    expect(list).toHaveBeenCalledTimes(1);

    await act(async () => {
      firstAttempt.reject(new Error('IPC not ready'));
      await firstAttempt.promise.catch(() => undefined);
    });
    expect(getAvatarPacks()).toEqual([]);

    firstMount.unmount();
    concurrentMount.unmount();

    const retryMount = renderHook(() => useAvatarPacks());
    await waitFor(() => expect(retryMount.result.current.map((pack) => pack.id)).toEqual(['recovered-cat']));
    expect(list).toHaveBeenCalledTimes(2);

    renderHook(() => useAvatarPacks());
    expect(list).toHaveBeenCalledTimes(2);
  });
});
