import { useState } from 'react';

import type { InstalledAvatarPack } from '../../../src/shared/avatarPacks';
import { resetAvatarPackStoreForTests } from '../../../src/renderer/features/bots/avatarPackStore';
import { BotAvatar } from '../../../src/renderer/features/bots/BotAvatar';
import { mountPage } from '../../ui-page/harness';

function svgDataUrl(accent: string, glyph: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="34" r="18" fill="${accent}"/><circle cx="26" cy="31" r="2.5" fill="#fff"/><circle cx="38" cy="31" r="2.5" fill="#fff"/><path d="${glyph}" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const FIXTURE_PACK: InstalledAvatarPack = {
  id: 'fixture-status-pack',
  name: { en: 'Fixture Status Pack', 'zh-CN': '测试状态头像包' },
  packageSha256: 'a'.repeat(64),
  defaultHue: 'violet',
  states: {
    idle: {
      stillUrl: svgDataUrl('#4b5563', 'M26 40 Q32 43 38 40'),
      animatedUrl: svgDataUrl('#374151', 'M26 39 Q32 44 38 39'),
    },
    running: {
      stillUrl: svgDataUrl('#d97706', 'M25 40 L39 40'),
      animatedUrl: svgDataUrl('#ea580c', 'M25 39 L39 41'),
    },
    done: {
      stillUrl: svgDataUrl('#059669', 'M24 38 L30 43 L40 33'),
      animatedUrl: svgDataUrl('#10b981', 'M24 37 L30 43 L41 32'),
    },
    error: {
      stillUrl: svgDataUrl('#dc2626', 'M26 42 Q32 37 38 42'),
      animatedUrl: svgDataUrl('#ef4444', 'M26 43 Q32 36 38 43'),
    },
    awaiting: {
      stillUrl: svgDataUrl('#2563eb', 'M28 40 L36 40'),
      animatedUrl: svgDataUrl('#3b82f6', 'M27 40 L37 40'),
    },
    unread: {
      stillUrl: svgDataUrl('#7c3aed', 'M26 39 Q32 45 38 39'),
      animatedUrl: svgDataUrl('#8b5cf6', 'M26 38 Q32 46 38 38'),
    },
  },
  motion: { breathingOnRunning: true, donePop: true },
};

resetAvatarPackStoreForTests([FIXTURE_PACK]);

const bot = {
  name: 'Cindy',
  avatar: '',
  avatarColor: 'violet',
  statusArtwork: { packId: FIXTURE_PACK.id },
};

type Status = 'idle' | 'running' | 'done';

function Harness() {
  const [status, setStatus] = useState<Status>('idle');
  return (
    <div className="flex items-center gap-3 p-6">
      <span data-status-avatar>
        <BotAvatar bot={bot} size="row" status={status} />
      </span>
      <button type="button" onClick={() => setStatus('running')}>running</button>
      <button type="button" onClick={() => setStatus('done')}>done</button>
    </div>
  );
}

void mountPage({ render: () => <Harness /> });
