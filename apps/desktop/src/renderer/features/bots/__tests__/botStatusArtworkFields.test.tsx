// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { InstalledAvatarPack } from '../../../../shared/avatarPacks';
import type { SelectProps } from '@/components/ui/select';
import { toast } from '@/lib/toast';
import { resetAvatarPackStoreForTests } from '../avatarPackStore';
import type { BotProfile } from '../botStore';
import { BotStatusArtworkFields } from '../BotStatusArtworkFields';
import { setStatusAvatarBreathing } from '@/hooks/useStatusAvatarBreathing';
import { setStatusAvatarEnabled } from '@/hooks/useStatusAvatarEnabled';

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(async () => true),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

vi.mock('@/components/ui/confirm-dialog-provider', () => ({
  useConfirmDialog: () => ({ confirm: mocks.confirm }),
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/components/ui/select', () => ({
  Select: ({ label, value, options = [], onValueChange, disabled }: SelectProps) => (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onValueChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

afterEach(() => {
  cleanup();
  resetAvatarPackStoreForTests();
  setStatusAvatarBreathing(true);
  setStatusAvatarEnabled(true);
  delete (window as { electronAPI?: unknown }).electronAPI;
  vi.clearAllMocks();
  mocks.confirm.mockResolvedValue(true);
});

const PACK_SHA = '2'.repeat(64);
const samplePack: InstalledAvatarPack = {
  id: 'black-cat-buddy',
  name: { en: 'Black Cat Buddy', 'zh-CN': '小黑猫伙伴' },
  packageSha256: PACK_SHA,
  defaultHue: 'violet',
  states: {
    idle: { stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/idle.png` },
    running: { stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/running.png` },
    done: { stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/done.png` },
    error: { stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/error.png` },
    awaiting: { stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/awaiting.png` },
    unread: { stillUrl: `cindy-media://avatar-packs/${PACK_SHA}/stills/unread.png` },
  },
};

const bot = {
  id: 'bot-1',
  name: 'Miao',
  description: '',
  avatar: '🐱',
  avatarColor: 'violet',
  enabled: true,
  skills: [],
  capabilities: {},
  statusArtwork: { running: `cindy-media://blobs/${'a'.repeat(64)}.png` },
} as unknown as BotProfile;

const packedBot = {
  ...bot,
  statusArtwork: {
    packId: samplePack.id,
    running: `cindy-media://blobs/${'a'.repeat(64)}.png`,
  },
} as unknown as BotProfile;

describe('Bot status artwork settings', () => {
  it('previews custom overrides and regular avatars when no pack is bound, and all 6 portraits when a pack is bound', () => {
    const unbound = render(<BotStatusArtworkFields bot={bot} onSet={vi.fn(async () => {})} />);
    expect(unbound.container.querySelectorAll('[data-bot-status-artwork]')).toHaveLength(1);
    expect(screen.getAllByText('bots.statusArtwork.clear')).toHaveLength(1);
    unbound.unmount();

    resetAvatarPackStoreForTests([samplePack]);
    const bound = render(<BotStatusArtworkFields bot={packedBot} onSet={vi.fn(async () => {})} />);
    expect(bound.container.querySelectorAll('[data-bot-status-artwork]')).toHaveLength(6);
    expect(screen.getAllByText('bots.statusArtwork.clear')).toHaveLength(1);
  });

  it('clears the Bot image for that status', async () => {
    const onSet = vi.fn(async () => {});
    render(<BotStatusArtworkFields bot={bot} onSet={onSet} />);
    fireEvent.click(screen.getByText('bots.statusArtwork.clear'));
    await waitFor(() => expect(onSet).toHaveBeenCalledWith('running', { clear: true }));
  });

  it('remembers the breathing switch across mounts', async () => {
    render(<BotStatusArtworkFields bot={bot} onSet={vi.fn(async () => {})} />);
    const toggle = screen.getByRole('switch', { name: 'bots.statusArtwork.breathingTitle' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(() => expect(localStorage.getItem('bots.statusAvatarBreathing')).toBe('false'));

    cleanup();
    render(<BotStatusArtworkFields bot={bot} onSet={vi.fn(async () => {})} />);
    expect(
      screen.getByRole('switch', { name: 'bots.statusArtwork.breathingTitle' }).getAttribute('aria-checked'),
    ).toBe('false');
  });

  it('reports a failed save and surfaces structured IPC error details', async () => {
    const onSet = vi.fn(async () => {
      throw new Error('nope');
    });
    render(<BotStatusArtworkFields bot={bot} onSet={onSet} />);
    fireEvent.click(screen.getByText('bots.statusArtwork.clear'));
    await screen.findByText('bots.statusArtwork.failed');

    onSet.mockRejectedValueOnce(new Error('Error invoking remote method: Error: [INVALID_ARGUMENT] 图片格式不受支持'));
    fireEvent.click(screen.getByText('bots.statusArtwork.clear'));
    await screen.findByText('图片格式不受支持');
  });

  it('collapses status artwork details and remembers the master toggle across mounts', async () => {
    resetAvatarPackStoreForTests([samplePack]);
    const onAvatarColorChange = vi.fn();
    const { container } = render(
      <BotStatusArtworkFields
        bot={packedBot}
        avatarColor="violet"
        onSet={vi.fn(async () => {})}
        onSetPack={vi.fn(async () => {})}
        onAvatarColorChange={onAvatarColorChange}
      />,
    );
    const master = screen.getByRole('switch', { name: 'bots.statusArtwork.enabledTitle' });
    expect(master.getAttribute('aria-checked')).toBe('true');
    expect(container.querySelectorAll('[data-bot-status-artwork]')).toHaveLength(6);
    expect(screen.getByRole('radiogroup', { name: 'bots.statusArtwork.backgroundColorTitle' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'bots.statusArtwork.packTitle' })).toBeTruthy();

    fireEvent.click(master);
    await waitFor(() => expect(localStorage.getItem('bots.statusAvatarEnabled')).toBe('false'));
    expect(container.querySelectorAll('[data-bot-status-artwork]')).toHaveLength(0);
    expect(screen.queryByRole('radiogroup', { name: 'bots.statusArtwork.backgroundColorTitle' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'bots.statusArtwork.packTitle' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'bots.statusArtwork.breathingTitle' })).toBeNull();

    cleanup();
    render(
      <BotStatusArtworkFields
        bot={packedBot}
        avatarColor="violet"
        onSet={vi.fn(async () => {})}
        onSetPack={vi.fn(async () => {})}
        onAvatarColorChange={onAvatarColorChange}
      />,
    );
    expect(
      screen.getByRole('switch', { name: 'bots.statusArtwork.enabledTitle' }).getAttribute('aria-checked'),
    ).toBe('false');
  });

  it('lets users pick from the 9 registered hues and previews the chosen background color', () => {
    resetAvatarPackStoreForTests([samplePack]);
    const onAvatarColorChange = vi.fn();
    const { container, rerender } = render(
      <BotStatusArtworkFields
        bot={packedBot}
        avatarColor="violet"
        onSet={vi.fn(async () => {})}
        onAvatarColorChange={onAvatarColorChange}
      />,
    );
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(9);
    expect(screen.getByRole('radio', { name: 'bots.statusArtwork.hue.violet' }).getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByRole('radio', { name: 'bots.statusArtwork.hue.teal' }));
    expect(onAvatarColorChange).toHaveBeenCalledWith('teal');

    rerender(
      <BotStatusArtworkFields
        bot={packedBot}
        avatarColor="teal"
        onSet={vi.fn(async () => {})}
        onAvatarColorChange={onAvatarColorChange}
      />,
    );
    expect(screen.getByRole('radio', { name: 'bots.statusArtwork.hue.teal' }).getAttribute('aria-checked')).toBe('true');
    const previewRoot = container.querySelector('[data-bot-status-artwork="idle"]')?.closest('span.rounded-full');
    expect((previewRoot as HTMLElement | null)?.style.backgroundColor).toBe('var(--bot-avatar-teal-bg)');
  });

  it('supports arrow-key navigation in the hue radiogroup and removes default storage keys when re-enabled', async () => {
    const onAvatarColorChange = vi.fn();
    render(
      <BotStatusArtworkFields
        bot={bot}
        avatarColor="blue"
        onSet={vi.fn(async () => {})}
        onAvatarColorChange={onAvatarColorChange}
      />,
    );
    const blue = screen.getByRole('radio', { name: 'bots.statusArtwork.hue.blue' });
    blue.focus();
    fireEvent.keyDown(blue, { key: 'ArrowRight' });
    expect(onAvatarColorChange).toHaveBeenCalledWith('violet');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'bots.statusArtwork.hue.violet' }));

    fireEvent.keyDown(blue, { key: 'ArrowLeft' });
    expect(onAvatarColorChange).toHaveBeenCalledWith('teal');

    const breathing = screen.getByRole('switch', { name: 'bots.statusArtwork.breathingTitle' });
    fireEvent.click(breathing);
    await waitFor(() => expect(localStorage.getItem('bots.statusAvatarBreathing')).toBe('false'));
    fireEvent.click(breathing);
    await waitFor(() => expect(localStorage.getItem('bots.statusAvatarBreathing')).toBeNull());

    const master = screen.getByRole('switch', { name: 'bots.statusArtwork.enabledTitle' });
    fireEvent.click(master);
    await waitFor(() => expect(localStorage.getItem('bots.statusAvatarEnabled')).toBe('false'));
    fireEvent.click(master);
    await waitFor(() => expect(localStorage.getItem('bots.statusAvatarEnabled')).toBeNull());
  });

  it('selects, imports, and deletes .cindy avatar packs cleanly', async () => {
    const list = vi.fn(async () => [samplePack]);
    const importPack = vi.fn(async () => ({
      type: 'avatar-pack' as const,
      id: samplePack.id,
      name: 'Black Cat Buddy',
    }));
    const deletePack = vi.fn(async () => ({ ok: true }));
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list,
          import: importPack,
          delete: deletePack,
          onChanged: vi.fn(() => () => {}),
        },
      },
    });
    const onSetPack = vi.fn(async () => {});
    const view = render(
      <BotStatusArtworkFields
        bot={bot}
        onSet={vi.fn(async () => {})}
        onSetPack={onSetPack}
      />,
    );

    await screen.findByRole('option', { name: 'Black Cat Buddy' });
    const select = screen.getByRole('combobox', { name: 'bots.statusArtwork.packTitle' });
    fireEvent.change(select, { target: { value: samplePack.id } });
    await waitFor(() => expect(onSetPack).toHaveBeenCalledWith(samplePack.id));

    fireEvent.change(select, { target: { value: '__none__' } });
    await waitFor(() => expect(onSetPack).toHaveBeenCalledWith(null));

    onSetPack.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'bots.statusArtwork.importPack' }));
    await waitFor(() => expect(importPack).toHaveBeenCalledOnce());
    await waitFor(() => expect(onSetPack).toHaveBeenCalledWith(samplePack.id));
    expect(toast.success).toHaveBeenCalledWith('bots.statusArtwork.packImported', { duration: 5000 });

    onSetPack.mockClear();
    view.rerender(
      <BotStatusArtworkFields
        bot={packedBot}
        onSet={vi.fn(async () => {})}
        onSetPack={onSetPack}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'bots.statusArtwork.deletePack' }));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith({
      title: 'bots.statusArtwork.deletePackConfirmTitle',
      description: 'bots.statusArtwork.deletePackConfirmBody',
      confirmText: 'bots.statusArtwork.deletePack',
      confirmVariant: 'destructive',
    }));
    await waitFor(() => expect(deletePack).toHaveBeenCalledWith(samplePack.id));
    await waitFor(() => expect(onSetPack).toHaveBeenCalledWith(null));
  });

  it('cancels global pack deletion when the user dismisses confirmation', async () => {
    mocks.confirm.mockResolvedValueOnce(false);
    const deletePack = vi.fn(async () => ({ ok: true }));
    resetAvatarPackStoreForTests([samplePack]);
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list: vi.fn(async () => [samplePack]),
          import: vi.fn(),
          delete: deletePack,
          onChanged: vi.fn(() => () => {}),
        },
      },
    });
    const onSetPack = vi.fn(async () => {});
    render(
      <BotStatusArtworkFields
        bot={packedBot}
        onSet={vi.fn(async () => {})}
        onSetPack={onSetPack}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'bots.statusArtwork.deletePack' }));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
    expect(deletePack).not.toHaveBeenCalled();
    expect(onSetPack).not.toHaveBeenCalled();
  });

  it('shows import success toast and reports bind failure separately when onSetPack rejects after import', async () => {
    const importPack = vi.fn(async () => ({
      type: 'avatar-pack' as const,
      id: samplePack.id,
      name: 'Black Cat Buddy',
    }));
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list: vi.fn(async () => [samplePack]),
          import: importPack,
          delete: vi.fn(async () => ({ ok: true })),
          onChanged: vi.fn(() => () => {}),
        },
      },
    });
    const onSetPack = vi.fn(async () => {
      throw new Error('bind failed');
    });
    render(
      <BotStatusArtworkFields
        bot={bot}
        onSet={vi.fn(async () => {})}
        onSetPack={onSetPack}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'bots.statusArtwork.importPack' }));
    await screen.findByText('bots.statusArtwork.failed');
    expect(toast.success).toHaveBeenCalledWith('bots.statusArtwork.packImported', { duration: 5000 });
    expect(screen.queryByText('bots.statusArtwork.packImportFailed')).toBeNull();
  });

  it('prevents concurrent duplicate import or clear actions on rapid double-clicks', async () => {
    let resolveImport!: (value: { type: 'cancelled' }) => void;
    const importPack = vi.fn(
      () => new Promise<{ type: 'cancelled' }>((resolve) => { resolveImport = resolve; }),
    );
    let resolveClear!: () => void;
    const onSet = vi.fn(() => new Promise<void>((resolve) => { resolveClear = resolve; }));

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list: vi.fn(async () => []),
          import: importPack,
          delete: vi.fn(async () => ({ ok: true })),
          onChanged: vi.fn(() => () => {}),
        },
      },
    });

    render(
      <BotStatusArtworkFields
        bot={bot}
        onSet={onSet}
        onSetPack={vi.fn(async () => {})}
      />,
    );

    const importButton = screen.getByRole('button', { name: 'bots.statusArtwork.importPack' });
    fireEvent.click(importButton);
    fireEvent.click(importButton);
    expect(importPack).toHaveBeenCalledTimes(1);

    resolveImport({ type: 'cancelled' });
    await waitFor(() => expect(importButton.hasAttribute('disabled')).toBe(false));

    const clearButton = screen.getByText('bots.statusArtwork.clear');
    fireEvent.click(clearButton);
    fireEvent.click(clearButton);
    expect(onSet).toHaveBeenCalledTimes(1);

    resolveClear();
    await waitFor(() => expect(clearButton.closest('button')?.hasAttribute('disabled')).toBe(false));
  });

  it('clears stale inline errors when toggling status avatars off and back on', async () => {
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list: vi.fn(async () => []),
          import: vi.fn(async () => ({ type: 'invalid' as const })),
          delete: vi.fn(async () => ({ ok: true })),
          onChanged: vi.fn(() => () => {}),
        },
      },
    });
    const onSet = vi.fn(async () => {
      throw new Error('nope');
    });
    render(
      <BotStatusArtworkFields
        bot={bot}
        onSet={onSet}
        onSetPack={vi.fn(async () => {})}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'bots.statusArtwork.importPack' }));
    await screen.findByText('cindyFiles.invalid');
    fireEvent.click(screen.getByText('bots.statusArtwork.clear'));
    await screen.findByText('bots.statusArtwork.failed');

    const master = screen.getByRole('switch', { name: 'bots.statusArtwork.enabledTitle' });
    fireEvent.click(master);
    fireEvent.click(master);

    expect(screen.queryByText('cindyFiles.invalid')).toBeNull();
    expect(screen.queryByText('bots.statusArtwork.failed')).toBeNull();
  });

  it('surfaces an inline error when importing an invalid .cindy pack', async () => {
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      writable: true,
      value: {
        avatarPacks: {
          list: vi.fn(async () => []),
          import: vi.fn(async () => ({ type: 'invalid' as const })),
          delete: vi.fn(async () => ({ ok: true })),
          onChanged: vi.fn(() => () => {}),
        },
      },
    });
    const onSetPack = vi.fn(async () => {});
    render(
      <BotStatusArtworkFields
        bot={bot}
        onSet={vi.fn(async () => {})}
        onSetPack={onSetPack}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'bots.statusArtwork.importPack' }));
    await screen.findByText('cindyFiles.invalid');
    expect(onSetPack).not.toHaveBeenCalled();
  });
});
