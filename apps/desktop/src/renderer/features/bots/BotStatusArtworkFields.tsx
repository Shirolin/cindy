import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  BOT_STATUS_ARTWORK_STATUSES,
  type BotStatusArtworkStatus,
} from '../../../shared/botStatusArtwork';
import type { BotProfile } from './botStore';
import { BotAvatar } from './BotAvatar';
import { BotPortraitPicker } from './BotPortraitPicker';

/**
 * Per-status portraits for one Bot: six rows, each choosing or clearing the
 * image that replaces the whole identity mark while the Bot is in that status.
 * Rows without a chosen image keep the bundled portrait, so the preview always
 * shows what the sidebar will actually paint.
 */
export function BotStatusArtworkFields({
  bot,
  disabled,
  onSet,
}: {
  bot: BotProfile;
  disabled?: boolean;
  onSet: (status: BotStatusArtworkStatus, input: { avatarImageBase64?: string; clear?: boolean }) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<BotStatusArtworkStatus | null>(null);
  const [failed, setFailed] = useState<BotStatusArtworkStatus | null>(null);

  const run = async (status: BotStatusArtworkStatus, input: { avatarImageBase64?: string; clear?: boolean }) => {
    setBusy(status);
    setFailed(null);
    try {
      await onSet(status, input);
    } catch {
      setFailed(status);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="mt-6 border-t border-[var(--border-subtle)] pt-4" aria-labelledby="bot-status-artwork-title">
      <h3 id="bot-status-artwork-title" className="text-14 font-medium text-[var(--text-primary)]">
        {t('bots.statusArtwork.title')}
      </h3>
      <p className="mt-1 text-12 text-[var(--text-secondary)]">{t('bots.statusArtwork.description')}</p>
      <div className="mt-3 flex flex-col gap-2">
        {BOT_STATUS_ARTWORK_STATUSES.map((status) => {
          const custom = Boolean(bot.statusArtwork?.[status]);
          return (
            <div key={status} className="flex items-center gap-3">
              <BotAvatar bot={bot} size="sm" status={status} />
              <span className="w-20 shrink-0 text-13 text-[var(--text-primary)]">
                {status === 'idle' ? t('bots.statusArtwork.idle') : t(`bots.avatarStatus.${status}`)}
              </span>
              <div className="ml-auto flex items-center gap-2">
                {failed === status ? (
                  <span className="text-12 text-[var(--error-fg)]">{t('bots.statusArtwork.failed')}</span>
                ) : null}
                <BotPortraitPicker
                  disabled={disabled || busy !== null}
                  onChange={(portrait) => void run(status, { avatarImageBase64: portrait.split(',')[1] })}
                  trigger={
                    <Button type="button" variant="secondary" size="sm" disabled={disabled || busy !== null}>
                      {busy === status ? <Spinner size={12} /> : null}
                      {custom ? t('bots.statusArtwork.replace') : t('bots.statusArtwork.choose')}
                    </Button>
                  }
                />
                {custom ? (
                  <Button
                    type="button"
                    variant="secondary"
                    tone="quiet"
                    size="sm"
                    disabled={disabled || busy !== null}
                    onClick={() => void run(status, { clear: true })}
                  >
                    {t('bots.statusArtwork.clear')}
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
