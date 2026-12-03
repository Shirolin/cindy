// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BotProfile } from '../botStore';
import { BotStatusArtworkFields } from '../BotStatusArtworkFields';
import { setStatusAvatarBreathing } from '@/hooks/useStatusAvatarBreathing';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(() => {
  cleanup();
  setStatusAvatarBreathing(true);
});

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

describe('Bot status artwork settings', () => {
  it('previews every status and offers "use default" only where the Bot has its own image', () => {
    const { container } = render(<BotStatusArtworkFields bot={bot} onSet={vi.fn(async () => {})} />);
    expect(container.querySelectorAll('[data-bot-status-artwork]')).toHaveLength(6);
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

    onSet.mockRejectedValueOnce(new Error("Error invoking remote method: Error: [INVALID_ARGUMENT] 图片格式不受支持"));
    fireEvent.click(screen.getByText('bots.statusArtwork.clear'));
    await screen.findByText('图片格式不受支持');
  });
});
