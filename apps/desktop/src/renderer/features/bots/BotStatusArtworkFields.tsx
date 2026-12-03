import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import {
  SettingsCard,
  SettingsDrawerScope,
  SettingsRow,
  SettingsSection,
} from '@/components/ui/settings-rows';
import { Switch } from '@/components/ui/switch';
import {
  setStatusAvatarBreathing,
  useStatusAvatarBreathing,
} from '@/hooks/useStatusAvatarBreathing';
import {
  BOT_STATUS_ARTWORK_STATUSES,
  type BotStatusArtworkStatus,
} from '../../../shared/botStatusArtwork';
import { extractIpcError } from '../../../shared/ipcError';
import type { BotProfile } from './botStore';
import { BotAvatar } from './BotAvatar';
import { BotPortraitPicker } from './BotPortraitPicker';

const ACTION_CLASS =
  'h-auto min-h-7 min-w-0 max-w-full whitespace-normal py-1 text-center [overflow-wrap:anywhere]';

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
  onSet: (
    status: BotStatusArtworkStatus,
    input: { avatarImageBase64?: string; clear?: boolean },
  ) => Promise<void>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const breathingEnabled = useStatusAvatarBreathing();
  const [busy, setBusy] = useState<{ status: BotStatusArtworkStatus; clear: boolean } | null>(null);
  const [failed, setFailed] = useState<Partial<Record<BotStatusArtworkStatus, string>>>({});
  const restoreFocus = useRef<{ status: BotStatusArtworkStatus; clear: boolean } | null>(null);
  const chooseButtons = useRef<Partial<Record<BotStatusArtworkStatus, HTMLButtonElement | null>>>(
    {},
  );
  const resetButtons = useRef<Partial<Record<BotStatusArtworkStatus, HTMLButtonElement | null>>>(
    {},
  );

  useEffect(() => {
    const request = restoreFocus.current;
    if (!request || busy) return;
    restoreFocus.current = null;
    if (document.activeElement === document.body) {
      const { status, clear } = request;
      const reset = clear && failed[status] ? resetButtons.current[status] : null;
      (reset ?? chooseButtons.current[status])?.focus();
    }
  }, [busy, failed]);

  const run = async (
    status: BotStatusArtworkStatus,
    input: { avatarImageBase64?: string; clear?: boolean },
  ) => {
    const request = { status, clear: input.clear === true };
    restoreFocus.current = request;
    setBusy(request);
    setFailed((previous) => ({ ...previous, [status]: undefined }));
    try {
      await onSet(status, input);
    } catch (err) {
      const detail = extractIpcError(err)?.message.trim();
      setFailed((previous) => ({
        ...previous,
        [status]: detail || t('bots.statusArtwork.failed'),
      }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsDrawerScope>
      <SettingsSection
        className="mt-6"
        titleId={`${id}-title`}
        aria-labelledby={`${id}-title`}
        title={t('bots.statusArtwork.title')}
        description={t('bots.statusArtwork.description')}
      >
        <SettingsCard>
          {BOT_STATUS_ARTWORK_STATUSES.map((status) => {
            const custom = Boolean(bot.statusArtwork?.[status]);
            const statusId = `${id}-${status}`;
            const label =
              status === 'idle' ? t('bots.statusArtwork.idle') : t(`bots.avatarStatus.${status}`);
            const saving = busy?.status === status;
            return (
              <SettingsRow
                key={status}
                media
                className="gap-2.5 px-3"
                lead={<BotAvatar bot={bot} size="strip" status={status} />}
                title={<span id={statusId}>{label}</span>}
                hint={
                  failed[status] ? (
                    <span role="alert" className="text-[var(--text-danger)]">
                      {failed[status]}
                    </span>
                  ) : custom ? (
                    t('settings.defaults.customizedBadge')
                  ) : undefined
                }
                trailing={
                  <div className="ml-auto flex max-w-[58%] shrink-0 flex-wrap items-center justify-end gap-1">
                    <BotPortraitPicker
                      mode="status"
                      contextLabel={label}
                      disabled={disabled || busy !== null}
                      onChange={(portrait) =>
                        void run(status, { avatarImageBase64: portrait.split(',')[1] })
                      }
                      trigger={
                        <Button
                          ref={(node) => {
                            chooseButtons.current[status] = node;
                          }}
                          id={`${statusId}-choose`}
                          aria-labelledby={`${statusId}-choose ${statusId}`}
                          variant="secondary"
                          size="sm"
                          compact
                          className={ACTION_CLASS}
                          loading={saving && !busy?.clear}
                          disabled={disabled || busy !== null}
                        >
                          {custom
                            ? t('bots.statusArtwork.replace')
                            : t('bots.statusArtwork.choose')}
                        </Button>
                      }
                    />
                    {custom ? (
                      <Button
                        ref={(node) => {
                          resetButtons.current[status] = node;
                        }}
                        id={`${statusId}-reset`}
                        aria-labelledby={`${statusId}-reset ${statusId}`}
                        variant="secondary"
                        tone="quiet"
                        size="sm"
                        compact
                        className={ACTION_CLASS}
                        loading={saving && busy?.clear === true}
                        disabled={disabled || busy !== null}
                        onClick={() => void run(status, { clear: true })}
                      >
                        {t('bots.statusArtwork.clear')}
                      </Button>
                    ) : null}
                  </div>
                }
              />
            );
          })}
          <SettingsRow
            title={<span id={`${id}-breathing`}>{t('bots.statusArtwork.breathingTitle')}</span>}
            hint={t('bots.statusArtwork.breathingHint')}
            trailing={
              <Switch
                checked={breathingEnabled}
                onCheckedChange={(next) => setStatusAvatarBreathing(next)}
                aria-labelledby={`${id}-breathing`}
              />
            }
          />
        </SettingsCard>
      </SettingsSection>
    </SettingsDrawerScope>
  );
}
