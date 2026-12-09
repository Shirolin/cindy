// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi_mock_react_i18next();
function vi_mock_react_i18next() {
  return undefined;
}

import type { InstalledAvatarPack } from '../../../../shared/avatarPacks';
import { resetAvatarPackStoreForTests } from '../avatarPackStore';
import {
  BOT_AVATAR_HUES,
  BotAvatar,
  botAvatarAssignment,
  botAvatarInitial,
  botAvatarHueToken,
  isCindyAvatarSentinel,
  normalizeBotAvatarHue,
} from '../BotAvatar';
import { resetCompanionAvatarCacheForTests } from '../companionAvatarCache';
import { setStatusAvatarBreathing } from '@/hooks/useStatusAvatarBreathing';
import { setStatusAvatarEnabled } from '@/hooks/useStatusAvatarEnabled';

afterEach(() => {
  cleanup();
  resetCompanionAvatarCacheForTests();
  resetAvatarPackStoreForTests();
  setStatusAvatarBreathing(true);
  setStatusAvatarEnabled(true);
  document.documentElement.removeAttribute('data-app-hidden');
  delete (window as { electronAPI?: unknown }).electronAPI;
});

describe('Bot avatar hue family', () => {
  it('resolves every hue to a registered bot-avatar token', () => {
    for (const hue of BOT_AVATAR_HUES) {
      expect(botAvatarHueToken(hue)).toBe(`var(--bot-avatar-${hue}-bg)`);
    }
  });

  it('keeps the four legacy avatarColor values readable without a data migration', () => {
    for (const legacy of ['violet', 'blue', 'amber', 'graphite'] as const) {
      expect(normalizeBotAvatarHue(legacy)).toBe(legacy);
    }
    expect(botAvatarHueToken('graphite')).toBe('var(--bot-avatar-graphite-bg)');
  });

  it('never resolves an unknown or empty color to an unregistered token', () => {
    const empty = normalizeBotAvatarHue('');
    const unknown = normalizeBotAvatarHue('chartreuse');
    expect(BOT_AVATAR_HUES).toContain(empty);
    expect(BOT_AVATAR_HUES).toContain(unknown);
    expect(normalizeBotAvatarHue('chartreuse')).toBe(unknown);
    expect(normalizeBotAvatarHue('VIOLET')).toBe('violet');
    expect(normalizeBotAvatarHue(undefined)).toBe('violet');
  });
});

describe('Bot avatar auto assignment', () => {
  it('gives the same name the same hue every time, and never an auto character', () => {
    const first = botAvatarAssignment('Release Steward');
    const second = botAvatarAssignment('Release Steward');
    expect(second).toEqual(first);
    expect(BOT_AVATAR_HUES).toContain(first.hue);
    expect(first.emoji).toBe('');
  });

  it('spreads different names over the hue family instead of always picking one', () => {
    const hues = new Set<string>();
    for (let index = 0; index < 40; index += 1) {
      const assignment = botAvatarAssignment(`bot-${index}`);
      hues.add(assignment.hue);
      expect(assignment.emoji).toBe('');
    }
    expect(hues.size).toBeGreaterThan(3);
  });
});

describe('Managed Bot avatar images', () => {
  const managed = `cindy-media://blobs/${'a'.repeat(64)}.webp`;

  it('renders a managed image address as artwork', () => {
    render(<BotAvatar bot={{ name: 'Nova', avatar: managed, avatarColor: 'teal' }} />);
    expect(document.querySelector('img')?.getAttribute('src')).toBe(managed);
    expect(screen.queryByText(managed)).toBeNull();
  });

  it('falls back to the Bot initial when a managed blob cannot be decoded', () => {
    const { container } = render(
      <BotAvatar bot={{ name: 'Nova', avatar: managed, avatarColor: 'teal' }} />,
    );
    const image = container.querySelector('img');
    expect(image).not.toBeNull();
    fireEvent.error(image!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('N');
  });
});

describe('Cloud companion avatar addresses', () => {
  const cloud = 'https://cdn.example.com/cindy/public/avatar/owner/793983c0-7ed4-47aa-9c00-000000000000.png';

  it('renders a public image address in avatar as artwork, never as text', () => {
    const { container } = render(<BotAvatar bot={{ name: 'Miao', avatar: cloud, avatarColor: 'violet' }} />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(cloud);
    expect(container.textContent).toBe('');
  });

  it('falls back to the initial when the image cannot load', () => {
    const { container } = render(<BotAvatar bot={{ name: 'Miao', avatar: cloud, avatarColor: 'violet' }} />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('M');
  });

  it('paints only a single grapheme as text', () => {
    for (const value of ['http://insecure.example/a.png', 'data:image/png;base64,AAAA', 'not an emoji']) {
      const { container } = render(<BotAvatar bot={{ name: 'Miao', avatar: value, avatarColor: 'violet' }} />);
      expect(container.querySelector('img')).toBeNull();
      expect(container.textContent).toBe('M');
      cleanup();
    }
    const { container } = render(<BotAvatar bot={{ name: 'Miao', avatar: '🦊', avatarColor: 'violet' }} />);
    expect(container.textContent).toBe('🦊');
  });
});

describe('Reserved Cindy avatar sentinel', () => {
  it('recognizes the whole cindy://avatar/ namespace, case- and padding-insensitively', () => {
    for (const value of [
      'cindy://avatar/official',
      'cindy://avatar/preset/shiba',
      'cindy://avatar/future-mark',
      '  CINDY://AVATAR/Whatever  ',
    ]) {
      expect(isCindyAvatarSentinel(value)).toBe(true);
    }
  });

  it('resolves the three built-in teammate portraits as packaged artwork', () => {
    for (const id of ['cindy', 'lizi', 'dash']) {
      const { container } = render(
        <BotAvatar
          bot={{ name: id, avatar: `cindy://avatar/preset/${id}`, avatarColor: 'blue' }}
        />,
      );
      expect(container.querySelector('img')).not.toBeNull();
      cleanup();
    }
  });

  it('rejects everything outside the namespace', () => {
    for (const value of ['', '   ', '🤖', 'cindy://media/official', null, undefined]) {
      expect(isCindyAvatarSentinel(value)).toBe(false);
    }
  });
});

describe('BotAvatar rendering', () => {
  it('paints a round tint from the token family and centers the emoji', () => {
    const { container } = render(
      <BotAvatar bot={{ name: 'Nova', avatar: '🚀', avatarColor: 'teal' }} size="sm" />,
    );
    const mark = container.firstElementChild as HTMLElement;
    expect(mark.className).toContain('rounded-full');
    expect(mark.style.backgroundColor || mark.getAttribute('style')).toContain(
      'var(--bot-avatar-teal-bg)',
    );
    expect(mark.textContent).toBe('🚀');
  });

  it('falls back to the first grapheme of the name when no emoji is set', () => {
    const { container } = render(
      <BotAvatar bot={{ name: 'nova pilot', avatar: '', avatarColor: 'blue' }} />,
    );
    expect(container.textContent).toBe('N');
    expect(botAvatarInitial('  发布助手')).toBe('发');
    expect(botAvatarInitial('')).toBe('?');
  });

  it('renders the avatar glyph inside a size container with a tight line height', () => {
    const { container } = render(
      <BotAvatar bot={{ name: 'join', avatar: 'j', avatarColor: 'teal' }} size="sm" />,
    );
    const mark = container.firstElementChild as HTMLElement;
    expect(mark.getAttribute('style')).toContain('container-type: size');
    const glyph = mark.querySelector('span') as HTMLElement;
    expect(glyph.className).toContain('leading-none');
    expect(mark.textContent).toBe('j');
  });

  it('falls back to the initial for a sentinel this build cannot (or no longer) resolve', () => {
    for (const value of [
      'cindy://avatar/preset/unicorn',
      'cindy://avatar/official',
      'cindy://avatar/future-mark',
    ]) {
      const { container } = render(
        <BotAvatar bot={{ name: 'nova pilot', avatar: value, avatarColor: 'blue' }} />,
      );
      const mark = container.firstElementChild as HTMLElement;
      expect(mark.querySelector('img')).toBeNull();
      expect(mark.textContent).toBe('N');
      cleanup();
    }
  });
});

describe('Local copies of avatars held elsewhere', () => {
  const cloud = 'https://cdn.example.com/cindy/public/avatar/owner/793983c0.png';
  const copy = `cindy-media://blobs/${'c'.repeat(64)}.png`;
  const install = (resolve: (request: { avatar: string; deviceId?: string | null; fetch?: boolean }) => Promise<string | null>) => {
    const fn = vi.fn(resolve);
    Object.defineProperty(window, 'electronAPI', { configurable: true, writable: true, value: { maker: { resolveCompanionAvatar: fn } } });
    return fn;
  };

  it('shows the local copy first', async () => {
    install(async () => copy);
    const { container } = render(<BotAvatar bot={{ name: 'Miao', avatar: cloud, avatarColor: 'violet' }} />);
    expect(container.textContent).toBe('');
    await vi.waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe(copy));
  });

  it('shows the original when nothing is cached yet and keeps a copy for next time', async () => {
    const resolve = install(async (request) => (request.fetch ? copy : null));
    const { container } = render(<BotAvatar bot={{ name: 'Miao', avatar: cloud, avatarColor: 'violet' }} />);
    await vi.waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe(cloud));
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith({ avatar: cloud, deviceId: null, fetch: true }));
    cleanup();
    const next = render(<BotAvatar bot={{ name: 'Miao', avatar: cloud, avatarColor: 'violet' }} />);
    expect(next.container.querySelector('img')?.getAttribute('src')).toBe(copy);
  });

  it('asks again on a later display when keeping a copy failed', async () => {
    let online = false;
    const resolve = install(async (request) => (request.fetch && online ? copy : null));
    render(<BotAvatar bot={{ name: 'Miao', avatar: cloud, avatarColor: 'violet' }} />);
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith({ avatar: cloud, deviceId: null, fetch: true }));
    await vi.waitFor(() => expect(resolve.mock.results.length).toBe(2));
    await resolve.mock.results[1]!.value;
    cleanup();
    online = true;
    render(<BotAvatar bot={{ name: 'Miao', avatar: cloud, avatarColor: 'violet' }} />);
    await vi.waitFor(() => expect(resolve.mock.calls.filter(([request]) => request.fetch)).toHaveLength(2));
  });

  it('falls back to the original address when the local copy cannot load', async () => {
    const resolve = install(async () => copy);
    const { container } = render(<BotAvatar bot={{ name: 'Miao', avatar: cloud, avatarColor: 'violet' }} />);
    await act(async () => {
      await resolve.mock.results[0]!.value;
    });
    expect(container.querySelector('img')?.getAttribute('src')).toBe(copy);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(cloud);
    fireEvent.error(container.querySelector('img')!);
    expect(container.textContent).toBe('M');
  });

  it('asks for another computer\'s managed avatar with that computer', async () => {
    const managed = `cindy-media://blobs/${'d'.repeat(64)}.webp`;
    const resolve = install(async () => copy);
    render(<BotAvatar bot={{ name: 'Miao', avatar: managed, deviceId: 'laptop', avatarColor: 'violet' }} />);
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith({ avatar: managed, deviceId: 'laptop' }));
  });
});

describe('Bot avatar status portraits', () => {
  const STATUSES = ['idle', 'running', 'done', 'error', 'awaiting', 'unread'] as const;
  const PACK_SHA = '1'.repeat(64);
  const makePack = (overrides: Partial<InstalledAvatarPack> = {}): InstalledAvatarPack => ({
    id: 'black-cat-buddy',
    name: { en: 'Black Cat Buddy', 'zh-CN': '小黑猫伙伴' },
    packageSha256: PACK_SHA,
    defaultHue: 'violet',
    states: {
      idle: {
        stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/idle.png`,
        animatedUrl: `cindy-media://avatar-packs/${PACK_SHA}/animations/idle.webp`,
      },
      running: {
        stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/running.png`,
        animatedUrl: `cindy-media://avatar-packs/${PACK_SHA}/animations/running.webp`,
      },
      done: {
        stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/done.png`,
        animatedUrl: `cindy-media://avatar-packs/${PACK_SHA}/animations/done.webp`,
      },
      error: {
        stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/error.png`,
        animatedUrl: `cindy-media://avatar-packs/${PACK_SHA}/animations/error.webp`,
      },
      awaiting: {
        stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/awaiting.png`,
        animatedUrl: `cindy-media://avatar-packs/${PACK_SHA}/animations/awaiting.webp`,
      },
      unread: {
        stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/unread.png`,
        animatedUrl: `cindy-media://avatar-packs/${PACK_SHA}/animations/unread.webp`,
      },
    },
    motion: { breathingOnRunning: true, donePop: true },
    ...overrides,
  });

  const packedBot = (overrides: Partial<Parameters<typeof BotAvatar>[0]['bot']> = {}) => ({
    name: 'Miao',
    avatar: '🤖',
    avatarColor: 'violet',
    statusArtwork: { packId: 'black-cat-buddy' },
    ...overrides,
  });

  it('falls back cleanly to the ordinary avatar when no pack or custom status image is configured', () => {
    for (const status of STATUSES) {
      const { container, unmount } = render(
        <BotAvatar bot={{ name: 'Miao', avatar: '🦊', avatarColor: 'violet' }} status={status} />,
      );
      expect(container.querySelector('[data-bot-status-artwork]')).toBeNull();
      expect(container.firstElementChild?.className).not.toContain('status-artwork-breathing');
      expect(container.textContent).toBe('🦊');
      unmount();
    }
  });

  it('paints a bound avatar pack portrait with subtle inset ring for every status', () => {
    resetAvatarPackStoreForTests([makePack()]);
    for (const status of STATUSES) {
      const { container, unmount } = render(<BotAvatar bot={packedBot()} status={status} />);
      const img = container.querySelector('img');
      expect(img?.getAttribute('data-bot-status-artwork')).toBe(status);
      expect(img?.getAttribute('src')).toBe(`cindy-media://avatar-packs/${PACK_SHA}/animations/${status}.webp`);
      expect(img?.className).toContain('outline-1');
      unmount();
    }
  });

  it('loads packs reactively via window.electronAPI.avatarPacks and updates on onChanged', async () => {
    const pack = makePack();
    let onChangedCb: ((packs: InstalledAvatarPack[]) => void) | undefined;
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list: vi.fn(async () => [pack]),
          import: vi.fn(),
          delete: vi.fn(),
          onChanged: vi.fn((cb: (packs: InstalledAvatarPack[]) => void) => {
            onChangedCb = cb;
            return () => {};
          }),
        },
      },
    });
    const { container } = render(<BotAvatar bot={packedBot()} status="idle" />);
    await vi.waitFor(() =>
      expect(container.querySelector('img')?.getAttribute('src')).toBe(pack.states.idle!.animatedUrl),
    );
    act(() => {
      onChangedCb?.([]);
    });
    expect(container.querySelector('[data-bot-status-artwork]')).toBeNull();
    expect(container.textContent).toBe('🤖');
  });

  it('animates the bound pack portrait, and holds still under reduced motion', () => {
    resetAvatarPackStoreForTests([makePack()]);
    const bot = packedBot();
    const animatedView = render(<BotAvatar bot={bot} status="idle" />);
    expect(animatedView.container.querySelector('img')?.getAttribute('src')).toMatch(/\.webp$/);
    animatedView.unmount();

    const previous = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: String(query).includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      const reduced = render(<BotAvatar bot={bot} status="idle" />);
      expect(reduced.container.querySelector('img')?.getAttribute('src')).toMatch(/\.png$/);
    } finally {
      window.matchMedia = previous;
    }
  });

  it('shows the ordinary avatar when no status is given', () => {
    resetAvatarPackStoreForTests([makePack()]);
    const { container } = render(<BotAvatar bot={packedBot()} />);
    expect(container.querySelector('[data-bot-status-artwork]')).toBeNull();
  });

  it('prefers the Bot\'s own portrait over the bound pack for the current status', () => {
    resetAvatarPackStoreForTests([makePack()]);
    const own = `cindy-media://blobs/${'e'.repeat(64)}.png`;
    const { container } = render(
      <BotAvatar
        bot={packedBot({ statusArtwork: { packId: 'black-cat-buddy', running: own } })}
        status="running"
      />,
    );
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe(own);
    expect(img?.className).not.toContain('outline-1');
  });

  it('falls back from failed custom image to the bound pack, then to the ordinary avatar', () => {
    const pack = makePack();
    resetAvatarPackStoreForTests([pack]);
    const own = `cindy-media://blobs/${'f'.repeat(64)}.png`;
    const { container } = render(
      <BotAvatar
        bot={packedBot({ statusArtwork: { packId: 'black-cat-buddy', error: own } })}
        status="error"
      />,
    );
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe(own);
    fireEvent.error(img);
    expect(container.querySelectorAll('img')).toHaveLength(1);
    const next = container.querySelector('img[data-bot-status-artwork="error"]')!;
    expect(next.getAttribute('src')).toBe(pack.states.error!.animatedUrl);
    expect(next.className).not.toContain('opacity-0');
    fireEvent.error(next);
    expect(container.querySelectorAll('img')).toHaveLength(1);
    const stillFallback = container.querySelector('img[data-bot-status-artwork="error"]')!;
    expect(stillFallback.getAttribute('src')).toBe(pack.states.error!.stillUrl);
    expect(stillFallback.className).not.toContain('opacity-0');
    fireEvent.error(stillFallback);
    expect(container.querySelector('[data-bot-status-artwork]')).toBeNull();
    expect(container.textContent).toBe('🤖');
  });

  it('replaces a failed first-paint animated portrait in place without keeping the broken image or triggering done-pop', () => {
    const pack = makePack();
    resetAvatarPackStoreForTests([pack]);
    const { container } = render(<BotAvatar bot={packedBot()} status="done" />);
    const initial = container.querySelector('img')!;
    expect(initial.getAttribute('src')).toBe(pack.states.done!.animatedUrl);
    expect(container.firstElementChild?.className).not.toContain('status-artwork-done-pop');

    fireEvent.error(initial);

    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(1);
    expect(images[0]?.getAttribute('src')).toBe(pack.states.done!.stillUrl);
    expect(images[0]?.getAttribute('data-bot-status-artwork')).toBe('done');
    expect(images[0]?.className).not.toContain('opacity-0');
    expect(container.firstElementChild?.className).not.toContain('status-artwork-done-pop');
  });

  it('cross-fades the old portrait under the new one, then drops it', () => {
    resetAvatarPackStoreForTests([makePack()]);
    const bot = packedBot();
    const { container, rerender } = render(<BotAvatar bot={bot} status="idle" />);
    const layers = () => Array.from(container.querySelectorAll('img'));
    expect(layers()).toHaveLength(1);

    rerender(<BotAvatar bot={bot} status="running" />);
    const [old, next] = layers();
    expect(layers()).toHaveLength(2);
    expect(old?.getAttribute('data-bot-status-artwork')).toBeNull();
    expect(next?.className).toContain('opacity-0');

    fireEvent.load(next!);
    expect(next?.className).toContain('status-artwork-in');
    fireEvent.animationEnd(next!);
    expect(layers()).toHaveLength(1);
    expect(layers()[0]?.getAttribute('data-bot-status-artwork')).toBe('running');
  });

  it('breathes while running and respects both the breathing switch and pack motion config', () => {
    resetAvatarPackStoreForTests([makePack()]);
    const bot = packedBot();
    const { container, rerender } = render(<BotAvatar bot={bot} status="running" />);
    expect(container.firstElementChild?.className).toContain('status-artwork-breathing');
    rerender(<BotAvatar bot={bot} status="idle" />);
    expect(container.firstElementChild?.className).not.toContain('status-artwork-breathing');

    setStatusAvatarBreathing(false);
    rerender(<BotAvatar bot={bot} status="running" />);
    expect(container.firstElementChild?.className).not.toContain('status-artwork-breathing');
    setStatusAvatarBreathing(true);

    act(() => {
      resetAvatarPackStoreForTests([makePack({ motion: { breathingOnRunning: false, donePop: false } })]);
    });
    rerender(<BotAvatar bot={bot} status="running" />);
    expect(container.firstElementChild?.className).not.toContain('status-artwork-breathing');
  });

  it('pops the avatar once on the way into done when allowed, and respects pack donePop: false', () => {
    resetAvatarPackStoreForTests([makePack()]);
    const bot = packedBot();
    const { container, rerender } = render(<BotAvatar bot={bot} status="idle" />);
    expect(container.firstElementChild?.className).not.toContain('status-artwork-done-pop');

    rerender(<BotAvatar bot={bot} status="running" />);
    rerender(<BotAvatar bot={bot} status="done" />);
    expect(container.firstElementChild?.className).toContain('status-artwork-done-pop');
    fireEvent.animationEnd(container.firstElementChild!);
    expect(container.firstElementChild?.className).not.toContain('status-artwork-done-pop');

    act(() => {
      resetAvatarPackStoreForTests([makePack({ motion: { breathingOnRunning: true, donePop: false } })]);
    });
    rerender(<BotAvatar bot={bot} status="running" />);
    rerender(<BotAvatar bot={bot} status="done" />);
    expect(container.firstElementChild?.className).not.toContain('status-artwork-done-pop');
  });

  it('drops the pending entering layer on a rapid A -> B -> A status round-trip', () => {
    resetAvatarPackStoreForTests([makePack()]);
    const bot = packedBot();
    const { container, rerender } = render(<BotAvatar bot={bot} status="idle" />);
    const layers = () => Array.from(container.querySelectorAll('img'));

    rerender(<BotAvatar bot={bot} status="running" />);
    expect(layers()).toHaveLength(2);

    rerender(<BotAvatar bot={bot} status="idle" />);
    expect(layers()).toHaveLength(1);
    expect(layers()[0]?.getAttribute('data-bot-status-artwork')).toBe('idle');
    expect(layers()[0]?.className).not.toContain('opacity-0');
  });

  it('freezes pack animated WebP to still PNG while the window is hidden, then resumes cleanly', async () => {
    resetAvatarPackStoreForTests([makePack()]);
    const bot = packedBot();
    const { container } = render(<BotAvatar bot={bot} status="idle" />);
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/\.webp$/);

    await act(async () => {
      document.documentElement.setAttribute('data-app-hidden', 'true');
      await Promise.resolve();
    });
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/\.png$/);

    await act(async () => {
      document.documentElement.removeAttribute('data-app-hidden');
      await Promise.resolve();
    });
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/\.webp$/);
  });

  it('falls back to the regular avatar when status avatars are globally disabled', () => {
    resetAvatarPackStoreForTests([makePack()]);
    const bot = packedBot({ avatar: '🦊', avatarColor: 'teal' });
    const { container } = render(<BotAvatar bot={bot} status="running" />);
    expect(container.querySelector('[data-bot-status-artwork="running"]')).not.toBeNull();
    expect(container.firstElementChild?.className).toContain('status-artwork-breathing');

    act(() => {
      setStatusAvatarEnabled(false);
    });
    expect(container.querySelector('[data-bot-status-artwork]')).toBeNull();
    expect(container.firstElementChild?.className).not.toContain('status-artwork-breathing');
    expect(container.textContent).toBe('🦊');

    act(() => {
      setStatusAvatarEnabled(true);
    });
    expect(container.querySelector('[data-bot-status-artwork="running"]')).not.toBeNull();
  });

  it('keeps animated={false} portraits static (still PNG, no breathing or done-pop) while preserving custom artwork and master toggle', () => {
    resetAvatarPackStoreForTests([makePack()]);
    const bot = packedBot({ name: 'Cindy', avatar: '🦊' });

    const { container, rerender } = render(<BotAvatar bot={bot} status="idle" animated={false} />);
    expect(container.querySelector('img')?.getAttribute('data-bot-status-artwork')).toBe('idle');
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/\.png$/);
    expect(container.firstElementChild?.className).not.toContain('status-artwork-breathing');

    rerender(<BotAvatar bot={bot} status="running" animated={false} />);
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('img')?.getAttribute('data-bot-status-artwork')).toBe('running');
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/\.png$/);
    expect(container.firstElementChild?.className).not.toContain('status-artwork-breathing');

    rerender(<BotAvatar bot={bot} status="done" animated={false} />);
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('img')?.getAttribute('data-bot-status-artwork')).toBe('done');
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/\.png$/);
    expect(container.firstElementChild?.className).not.toContain('status-artwork-done-pop');

    const own = `cindy-media://blobs/${'9'.repeat(64)}.png`;
    rerender(
      <BotAvatar
        bot={{ ...bot, statusArtwork: { packId: 'black-cat-buddy', idle: own } }}
        status="idle"
        animated={false}
      />,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe(own);

    act(() => {
      setStatusAvatarEnabled(false);
    });
    expect(container.querySelector('[data-bot-status-artwork]')).toBeNull();
    expect(container.textContent).toBe('🦊');
  });
});
