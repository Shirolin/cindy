import { useEffect, useId, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import {
  SettingsCard,
  SettingsDrawerScope,
  SettingsRow,
  SettingsSection,
} from '@/components/ui/settings-rows';
import { Switch } from '@/components/ui/switch';
import { Tip } from '@/components/ui/tooltip';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import {
  setStatusAvatarAnimation,
  useStatusAvatarAnimationOverride,
} from '@/hooks/useStatusAvatarAnimation';
import {
  setStatusAvatarBreathing,
  useStatusAvatarBreathing,
} from '@/hooks/useStatusAvatarBreathing';
import {
  setStatusAvatarEnabled,
  useStatusAvatarEnabled,
} from '@/hooks/useStatusAvatarEnabled';
import { cn } from '@/lib/utils';
import {
  BOT_STATUS_ARTWORK_STATUSES,
  type BotStatusArtworkStatus,
} from '../../../shared/botStatusArtwork';
import { extractIpcError } from '../../../shared/ipcError';
import type { BotProfile } from './botStore';
import {
  BOT_AVATAR_HUES,
  BotAvatar,
  botAvatarHueToken,
  normalizeBotAvatarHue,
  type BotAvatarHue,
} from './BotAvatar';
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
  avatarColor,
  disabled,
  onSet,
  onAvatarColorChange,
}: {
  bot: BotProfile;
  /** Draft hue kept in sync with the profile form; falls back to `bot.avatarColor`. */
  avatarColor?: string | null;
  disabled?: boolean;
  onSet: (
    status: BotStatusArtworkStatus,
    input: { avatarImageBase64?: string; clear?: boolean },
  ) => Promise<void>;
  onAvatarColorChange?: (hue: BotAvatarHue) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const statusAvatarEnabled = useStatusAvatarEnabled();
  const reducedMotion = useReducedMotion();
  const animationOverride = useStatusAvatarAnimationOverride();
  const animationEnabled = animationOverride ?? !reducedMotion;
  const breathingEnabled = useStatusAvatarBreathing();
  const activeHue = normalizeBotAvatarHue(avatarColor ?? bot.avatarColor);
  const previewBot = { ...bot, avatarColor: activeHue };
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
          <SettingsRow
            title={<span id={`${id}-enabled`}>{t('bots.statusArtwork.enabledTitle')}</span>}
            hint={t('bots.statusArtwork.enabledHint')}
            trailing={
              <Switch
                checked={statusAvatarEnabled}
                onCheckedChange={(next) => setStatusAvatarEnabled(next)}
                aria-labelledby={`${id}-enabled`}
              />
            }
          />
          {statusAvatarEnabled ? (
            <>
              {onAvatarColorChange ? (
                <SettingsRow
                  title={<span id={`${id}-bg-color`}>{t('bots.statusArtwork.backgroundColorTitle')}</span>}
                  hint={t('bots.statusArtwork.backgroundColorHint')}
                  trailing={
                    <div
                      role="radiogroup"
                      aria-labelledby={`${id}-bg-color`}
                      className="ml-auto flex max-w-[62%] flex-wrap items-center justify-end gap-1.5"
                    >
                      {BOT_AVATAR_HUES.map((hue) => {
                        const selected = activeHue === hue;
                        const hueLabel = t(`bots.statusArtwork.hue.${hue}`);
                        return (
                          <Tip key={hue} text={hueLabel}>
                            <button
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              aria-label={hueLabel}
                              disabled={disabled}
                              onClick={() => onAvatarColorChange(hue)}
                              className={cn(
                                'flex h-7 w-7 items-center justify-center rounded-full outline-none transition-transform focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50',
                                selected && 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--settings-card-bg,var(--surface-panel))]',
                              )}
                              style={{ backgroundColor: botAvatarHueToken(hue) }}
                            >
                              {selected ? (
                                <Check
                                  size={14}
                                  strokeWidth={2.5}
                                  className="text-[var(--text-primary)]"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </button>
                          </Tip>
                        );
                      })}
                    </div>
                  }
                />
              ) : null}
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
                    lead={<BotAvatar bot={previewBot} size="strip" status={status} />}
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
                title={<span id={`${id}-animation`}>{t('bots.statusArtwork.animationTitle')}</span>}
                hint={t('bots.statusArtwork.animationHint')}
                trailing={
                  <Switch
                    checked={animationEnabled}
                    onCheckedChange={(next) => setStatusAvatarAnimation(next)}
                    aria-labelledby={`${id}-animation`}
                  />
                }
              />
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
            </>
          ) : null}
        </SettingsCard>
      </SettingsSection>
    </SettingsDrawerScope>
  );
}
