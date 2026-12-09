import { TEAMMATE_AVATAR, type TeammateStatus } from '@cindy/maker-shared/teammate-status';
import { rewriteToRemoteMediaOrigin } from '@/../shared/remoteMediaUrl';
import { useEffect, useState } from 'react';

import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useStatusAvatarBreathing } from '@/hooks/useStatusAvatarBreathing';
import { useStatusAvatarEnabled } from '@/hooks/useStatusAvatarEnabled';
import { useAppHidden, useStatusArtworkTransition } from './useStatusArtworkTransition';

import cindyPresetAvatar from '@/assets/bot-presets/cindy.png';
import dashPresetAvatar from '../../../../resources/legacy-teammate-avatars/dash.png';
import liziPresetAvatar from '../../../../resources/legacy-teammate-avatars/lizi.png';
import { cn } from '@/lib/utils';
import type { InstalledAvatarPack } from '../../../shared/avatarPacks';
import { isManagedBotAvatarUrl, isSingleBotAvatarGrapheme } from '../../../shared/botAvatarValue';
import {
  BOT_AVATAR_HUES,
  botAvatarHueForSeed,
  botAvatarInitial,
  normalizeBotAvatarHue,
  type BotAvatarHue,
} from '../../../shared/botAvatarHue';
import { useAvatarPack } from './avatarPackStore';
import { CINDY_AVATAR_SCHEME_PREFIX, isCindyAvatarSentinel } from './botAvatarIdentity';
import type { BotStatusArtwork } from '../../../shared/botStatusArtwork';
import { useCachedCompanionAvatar, type CompanionAvatarSource } from './companionAvatarCache';

export { CINDY_AVATAR_SCHEME_PREFIX, isCindyAvatarSentinel };
export { BOT_AVATAR_HUES, botAvatarHueForSeed, botAvatarInitial, normalizeBotAvatarHue, type BotAvatarHue };

const HUE_TOKENS: Record<BotAvatarHue, string> = {
  red: 'var(--bot-avatar-red-bg)',
  orange: 'var(--bot-avatar-orange-bg)',
  amber: 'var(--bot-avatar-amber-bg)',
  green: 'var(--bot-avatar-green-bg)',
  teal: 'var(--bot-avatar-teal-bg)',
  blue: 'var(--bot-avatar-blue-bg)',
  violet: 'var(--bot-avatar-violet-bg)',
  pink: 'var(--bot-avatar-pink-bg)',
  graphite: 'var(--bot-avatar-graphite-bg)',
};

const BUNDLED_AVATAR_BY_SENTINEL: Readonly<Record<string, string>> = {
  'cindy://avatar/preset/cindy': cindyPresetAvatar,
  'cindy://avatar/preset/dash': dashPresetAvatar,
  'cindy://avatar/preset/lizi': liziPresetAvatar,
};

const GLYPH_FONT_SIZE = 'clamp(10px, 1em, 55cqmin)';

function isPackStatusUrl(pack: InstalledAvatarPack | null, src: string): boolean {
  if (!pack) return false;
  for (const entry of Object.values(pack.states)) {
    if (entry?.stillUrl === src || entry?.animatedUrl === src) return true;
  }
  return false;
}

const SIZE_CLASSES = {
  xs: 'h-5 w-5 text-11',
  sm: 'h-7 w-7 text-14',
  md: 'h-10 w-10 text-20',
  row: 'h-11 w-11 text-20',
  strip: 'h-9 w-9 text-18',
  lg: 'h-14 w-14 text-28',
  xl: 'h-16 w-16 text-28',
} as const;

export type BotAvatarSize = keyof typeof SIZE_CLASSES;

export interface BotAvatarAssignment {
  hue: BotAvatarHue;
  emoji: string;
}

export function botAvatarAssignment(seed: string): BotAvatarAssignment {
  return { hue: botAvatarHueForSeed(seed), emoji: '' };
}

export function botAvatarHueToken(value: string | null | undefined): string {
  return HUE_TOKENS[normalizeBotAvatarHue(value)];
}

export interface BotAvatarProps {
  bot: {
    avatarUrl?: string | null;
    deviceId?: string;
    name: string;
    avatar?: string | null;
    avatarColor?: string | null;
    statusArtwork?: BotStatusArtwork | null;
  };
  size?: BotAvatarSize;
  className?: string;
  status?: TeammateStatus;
  animated?: boolean;
}

export function BotAvatar({ bot, size = 'md', className, status, animated = true }: BotAvatarProps) {
  const emoji = (bot.avatar ?? '').trim();
  const bundledArtwork = BUNDLED_AVATAR_BY_SENTINEL[emoji.toLowerCase()] ?? null;
  const publicArtwork = [bot.avatarUrl, emoji].find((value) => value?.startsWith('https://')) ?? null;
  const remoteManaged = !publicArtwork && !bundledArtwork && !!bot.deviceId && isManagedBotAvatarUrl(emoji);
  const cacheSource: CompanionAvatarSource | null = publicArtwork ? { avatar: publicArtwork, deviceId: null }
    : remoteManaged ? { avatar: emoji, deviceId: bot.deviceId! } : null;
  const cached = useCachedCompanionAvatar(cacheSource);
  const original = publicArtwork ?? bundledArtwork ?? (isManagedBotAvatarUrl(emoji) ? rewriteToRemoteMediaOrigin(emoji, bot.deviceId ? { kind: 'device', deviceId: bot.deviceId } : undefined) : null);
  const waiting = cached === undefined;
  const candidates = waiting ? [] : [...new Set([cached, original].filter((value): value is string => !!value))];
  const candidateKey = candidates.join('\n');
  const statusAvatarEnabled = useStatusAvatarEnabled();
  const effectiveStatus = statusAvatarEnabled ? status : undefined;
  const boundPack = useAvatarPack(effectiveStatus ? bot.statusArtwork?.packId : null);
  const ownStatusArtwork = effectiveStatus ? bot.statusArtwork?.[effectiveStatus] ?? null : null;
  const reducedMotion = useReducedMotion();
  const appHidden = useAppHidden();
  const still = !animated || reducedMotion || appHidden;
  const playAnimated = !still;
  const packEntry = effectiveStatus ? boundPack?.states[effectiveStatus] ?? null : null;
  const packPreferred = packEntry
    ? playAnimated && packEntry.animatedUrl
      ? packEntry.animatedUrl
      : packEntry.stillUrl
    : null;
  const packFallback = packEntry && packPreferred !== packEntry.stillUrl ? packEntry.stillUrl : null;
  const statusCandidates = effectiveStatus
    ? [
        ...new Set(
          [
            ownStatusArtwork
              ? rewriteToRemoteMediaOrigin(
                  ownStatusArtwork,
                  bot.deviceId ? { kind: 'device', deviceId: bot.deviceId } : undefined,
                )
              : null,
            packPreferred,
            packFallback,
          ].filter((value): value is string => !!value),
        ),
      ]
    : [];
  const statusCandidateKey = statusCandidates.join('\n');
  const [failed, setFailed] = useState<readonly string[]>([]);
  useEffect(() => setFailed([]), [candidateKey, statusCandidateKey, effectiveStatus]);
  const visibleArtwork = candidates.find((candidate) => !failed.includes(candidate)) ?? null;
  const glyph = !visibleArtwork && isSingleBotAvatarGrapheme(emoji) ? emoji : '';
  const fallbackInitial = botAvatarInitial(bot.name);
  const initial = waiting ? '' : fallbackInitial;
  const statusArtwork = statusCandidates.find((candidate) => !failed.includes(candidate)) ?? null;

  const breathingEnabled = useStatusAvatarBreathing();
  const allowDonePop = animated && !still && boundPack?.motion?.donePop !== false;
  const {
    layers: artworkLayers,
    enteringLoaded,
    markEnteringLoaded,
    enteringLayerRef: enteringLayer,
    rootRef: root,
    popping,
  } = useStatusArtworkTransition(statusArtwork, effectiveStatus, still, allowDonePop, failed);
  const showBreathing =
    artworkLayers.length > 0 &&
    animated &&
    effectiveStatus === 'running' &&
    breathingEnabled &&
    boundPack?.motion?.breathingOnRunning !== false;
  return (
    <span
      ref={root}
      aria-hidden
      className={cn(
        'relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full',
        SIZE_CLASSES[size],
        showBreathing && 'status-artwork-breathing',
        popping && 'status-artwork-done-pop',
        className,
      )}
      style={{ backgroundColor: botAvatarHueToken(bot.avatarColor), containerType: 'size',
        ...((size === 'row' || size === 'strip') ? { width: TEAMMATE_AVATAR[size], height: TEAMMATE_AVATAR[size] } : {}) }}
    >
      {artworkLayers.length > 0 ? (
        <span className="absolute inset-0">
          {artworkLayers.map((layer) => (
            <img
              key={layer.src}
              ref={layer.entering ? enteringLayer : undefined}
              referrerPolicy="no-referrer"
              src={layer.src}
              alt=""
              draggable={false}
              onError={() =>
                setFailed((previous) =>
                  previous.includes(layer.src) ? previous : [...previous, layer.src],
                )
              }
              onLoad={layer.entering ? markEnteringLoaded : undefined}
              data-bot-status-artwork={layer.current ? effectiveStatus : undefined}
              className={cn(
                'pointer-events-none absolute inset-0 h-full w-full select-none rounded-full object-cover',
                layer.entering && (enteringLoaded ? 'status-artwork-in' : 'opacity-0'),
                effectiveStatus &&
                  isPackStatusUrl(boundPack, layer.src) &&
                  'outline outline-1 -outline-offset-1 outline-[color-mix(in_srgb,var(--text-primary)_48%,transparent)]',
              )}
            />
          ))}
        </span>
      ) : visibleArtwork ? (
        <img
          referrerPolicy="no-referrer"
          src={visibleArtwork}
          alt=""
          draggable={false}
          data-share-avatar-fallback={fallbackInitial || undefined}
          onError={() => setFailed((previous) => [...previous, visibleArtwork])}
          className="pointer-events-none h-full w-full select-none rounded-full object-cover"
        />
      ) : glyph ? (
        <span className="leading-none" style={{ fontSize: GLYPH_FONT_SIZE }}>{glyph}</span>
      ) : (
        <span className="font-medium leading-none text-[var(--text-primary)]" style={{ fontSize: GLYPH_FONT_SIZE }}>{initial}</span>
      )}
    </span>
  );
}
