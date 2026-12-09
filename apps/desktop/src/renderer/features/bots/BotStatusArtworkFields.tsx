import { useEffect, useId, useRef, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog-provider';
import { Select } from '@/components/ui/select';
import {
  SettingsCard,
  SettingsDrawerScope,
  SettingsRow,
  SettingsSection,
} from '@/components/ui/settings-rows';
import { Switch } from '@/components/ui/switch';
import { Tip } from '@/components/ui/tooltip';
import {
  setStatusAvatarBreathing,
  useStatusAvatarBreathing,
} from '@/hooks/useStatusAvatarBreathing';
import {
  setStatusAvatarEnabled,
  useStatusAvatarEnabled,
} from '@/hooks/useStatusAvatarEnabled';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { resolveAvatarPackDisplayName, type InstalledAvatarPack } from '../../../shared/avatarPacks';
import {
  BOT_STATUS_ARTWORK_STATUSES,
  type BotStatusArtworkStatus,
} from '../../../shared/botStatusArtwork';
import { extractIpcError } from '../../../shared/ipcError';
import { refreshAvatarPacks, useAvatarPacks } from './avatarPackStore';
import type { BotProfile } from './botStore';
import { useBotTranslation } from './botPronounContext';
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
const NO_PACK_VALUE = '__none__';

export function BotStatusArtworkFields({
  bot,
  avatarColor,
  disabled,
  onSet,
  onSetPack,
  onAvatarColorChange,
}: {
  bot: BotProfile;
  avatarColor?: string | null;
  disabled?: boolean;
  onSet: (
    status: BotStatusArtworkStatus,
    input: { avatarImageBase64?: string; clear?: boolean },
  ) => Promise<void>;
  onSetPack?: (packId: string | null) => Promise<void>;
  onAvatarColorChange?: (hue: BotAvatarHue) => void;
}) {
  const { t, i18n } = useBotTranslation();
  const { confirm } = useConfirmDialog();
  const id = useId();
  const statusAvatarEnabled = useStatusAvatarEnabled();
  const breathingEnabled = useStatusAvatarBreathing();
  const packs = useAvatarPacks();
  const activePackId = bot.statusArtwork?.packId ?? null;
  const activePack = activePackId ? packs.find((pack) => pack.id === activePackId) ?? null : null;
  const selectedPackValue = activePack ? activePack.id : NO_PACK_VALUE;
  const packOptions = [
    { value: NO_PACK_VALUE, label: t('bots.statusArtwork.packNone') },
    ...packs.map((pack) => ({
      value: pack.id,
      label: resolveAvatarPackDisplayName(pack, i18n?.language),
    })),
  ];
  const activeHue = normalizeBotAvatarHue(avatarColor ?? bot.avatarColor);
  const previewBot = { ...bot, avatarColor: activeHue };
  const [busy, setBusy] = useState<{ status: BotStatusArtworkStatus; clear: boolean } | null>(null);
  const [packBusy, setPackBusy] = useState<'select' | 'import' | 'delete' | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const [failed, setFailed] = useState<Partial<Record<BotStatusArtworkStatus, string>>>({});
  const anyBusy = busy !== null || packBusy !== null;
  const inFlightRef = useRef(false);
  const restoreFocus = useRef<{ status: BotStatusArtworkStatus; clear: boolean } | null>(null);
  const chooseButtons = useRef<Partial<Record<BotStatusArtworkStatus, HTMLButtonElement | null>>>(
    {},
  );
  const resetButtons = useRef<Partial<Record<BotStatusArtworkStatus, HTMLButtonElement | null>>>(
    {},
  );
  const hueButtons = useRef<Partial<Record<BotAvatarHue, HTMLButtonElement | null>>>({});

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
    if (inFlightRef.current) return;
    inFlightRef.current = true;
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
      inFlightRef.current = false;
      setBusy(null);
    }
  };

  const runPackChange = async (packId: string | null) => {
    if (!onSetPack || inFlightRef.current) return;
    inFlightRef.current = true;
    setPackBusy('select');
    setPackError(null);
    try {
      await onSetPack(packId);
    } catch (err) {
      const detail = extractIpcError(err)?.message.trim();
      setPackError(detail || t('bots.statusArtwork.failed'));
    } finally {
      inFlightRef.current = false;
      setPackBusy(null);
    }
  };

  const handleImportPack = async () => {
    if (inFlightRef.current) return;
    const api = typeof window !== 'undefined' ? window.electronAPI?.avatarPacks : undefined;
    if (!api || !onSetPack) return;
    inFlightRef.current = true;
    setPackBusy('import');
    setPackError(null);
    try {
      const result = await api.import();
      if (result.type === 'cancelled') return;
      if (result.type === 'avatar-pack') {
        await refreshAvatarPacks().catch(() => undefined);
        toast.success(t('bots.statusArtwork.packImported', { name: result.name }), { duration: 5000 });
        try {
          await onSetPack(result.id);
        } catch (bindErr) {
          const detail = extractIpcError(bindErr)?.message.trim();
          setPackError(detail || t('bots.statusArtwork.failed'));
        }
        return;
      }
      if (result.type === 'unsupported' || result.type === 'invalid') {
        setPackError(t(`cindyFiles.${result.type}`));
        return;
      }
      setPackError(t('bots.statusArtwork.packImportFailed'));
    } catch (err) {
      const detail = extractIpcError(err)?.message.trim();
      setPackError(detail || t('bots.statusArtwork.packImportFailed'));
    } finally {
      inFlightRef.current = false;
      setPackBusy(null);
    }
  };

  const handleDeletePack = async (pack: InstalledAvatarPack) => {
    if (inFlightRef.current) return;
    const api = typeof window !== 'undefined' ? window.electronAPI?.avatarPacks : undefined;
    if (!api || !onSetPack) return;
    inFlightRef.current = true;
    try {
      const confirmed = await confirm({
        title: t('bots.statusArtwork.deletePackConfirmTitle'),
        description: t('bots.statusArtwork.deletePackConfirmBody', {
          name: resolveAvatarPackDisplayName(pack, i18n?.language),
        }),
        confirmText: t('bots.statusArtwork.deletePack'),
        confirmVariant: 'destructive',
      });
      if (!confirmed) return;
      setPackBusy('delete');
      setPackError(null);
      const result = await api.delete(pack.id);
      if (!result.ok) {
        setPackError(t('bots.statusArtwork.failed'));
        return;
      }
      await refreshAvatarPacks().catch(() => undefined);
      if (bot.statusArtwork?.packId === pack.id) {
        await onSetPack(null);
      }
    } catch (err) {
      const detail = extractIpcError(err)?.message.trim();
      setPackError(detail || t('bots.statusArtwork.failed'));
    } finally {
      inFlightRef.current = false;
      setPackBusy(null);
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
                onCheckedChange={(next) => {
                  setPackError(null);
                  setFailed({});
                  setStatusAvatarEnabled(next);
                }}
                aria-labelledby={`${id}-enabled`}
              />
            }
          />
          {statusAvatarEnabled ? (
            <>
              {onSetPack ? (
                <SettingsRow
                  wrap
                  title={<span id={`${id}-pack`}>{t('bots.statusArtwork.packTitle')}</span>}
                  hint={
                    packError ? (
                      <span role="alert" className="text-[var(--text-danger)]">
                        {packError}
                      </span>
                    ) : (
                      t('bots.statusArtwork.packHint')
                    )
                  }
                  trailing={
                    <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1.5">
                      <Select
                        id={`${id}-pack-select`}
                        label={t('bots.statusArtwork.packTitle')}
                        value={selectedPackValue}
                        options={packOptions}
                        size="compact"
                        truncateOptions
                        className="w-[152px]"
                        disabled={disabled || anyBusy}
                        onValueChange={(value) =>
                          void runPackChange(value === NO_PACK_VALUE ? null : value)
                        }
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        compact
                        className={ACTION_CLASS}
                        loading={packBusy === 'import'}
                        disabled={disabled || anyBusy}
                        onClick={() => void handleImportPack()}
                      >
                        {t('bots.statusArtwork.importPack')}
                      </Button>
                      {activePack ? (
                        <Tip text={t('bots.statusArtwork.deletePack')}>
                          <Button
                            type="button"
                            variant="secondary"
                            tone="quiet"
                            size="sm"
                            compact
                            aria-label={t('bots.statusArtwork.deletePack')}
                            loading={packBusy === 'delete'}
                            disabled={disabled || anyBusy}
                            onClick={() => void handleDeletePack(activePack)}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </Button>
                        </Tip>
                      ) : null}
                    </div>
                  }
                />
              ) : null}
              {onAvatarColorChange ? (
                <SettingsRow
                  wrap
                  title={<span id={`${id}-bg-color`}>{t('bots.statusArtwork.backgroundColorTitle')}</span>}
                  hint={t('bots.statusArtwork.backgroundColorHint')}
                  trailing={
                    <div
                      role="radiogroup"
                      aria-labelledby={`${id}-bg-color`}
                      className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1.5"
                    >
                      {BOT_AVATAR_HUES.map((hue, index) => {
                        const selected = activeHue === hue;
                        const hueLabel = t(`bots.statusArtwork.hue.${hue}`);
                        return (
                          <Tip key={hue} text={hueLabel}>
                            <button
                              ref={(node) => {
                                hueButtons.current[hue] = node;
                              }}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              aria-label={hueLabel}
                              tabIndex={selected ? 0 : -1}
                              disabled={disabled}
                              onClick={() => onAvatarColorChange(hue)}
                              onKeyDown={(event) => {
                                if (disabled) return;
                                let delta = 0;
                                if (event.key === 'ArrowRight' || event.key === 'ArrowDown') delta = 1;
                                else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') delta = -1;
                                if (delta === 0) return;
                                event.preventDefault();
                                const nextHue =
                                  BOT_AVATAR_HUES[(index + delta + BOT_AVATAR_HUES.length) % BOT_AVATAR_HUES.length]!;
                                onAvatarColorChange(nextHue);
                                hueButtons.current[nextHue]?.focus();
                              }}
                              className={cn(
                                'flex h-7 w-7 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50',
                                selected && 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--surface-elevated)]',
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
                          disabled={disabled || anyBusy}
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
                              disabled={disabled || anyBusy}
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
                            disabled={disabled || anyBusy}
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
            </>
          ) : null}
        </SettingsCard>
      </SettingsSection>
    </SettingsDrawerScope>
  );
}
