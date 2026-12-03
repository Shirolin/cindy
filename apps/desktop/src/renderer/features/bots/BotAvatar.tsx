import { TEAMMATE_AVATAR, type TeammateStatus } from '@cindy/maker-shared/teammate-status';
/**
 * BotAvatar — the single Bot identity mark used by every Bot surface.
 *
 * One component, one shape: a flat round tint with a centered emoji (or the
 * name's first grapheme when a Bot has no emoji yet). Colors come from the
 * registered `--bot-avatar-*-bg` family (DESIGN.md §2 / §10 "Bot Avatar Hues");
 * never inline a hex here and never borrow a text/focus token as a fill — the
 * pre-redesign avatar did exactly that and painted emoji onto the focus ring.
 *
 * Legacy data compatibility: the four historical `avatarColor` values
 * (violet / blue / amber / graphite) are members of the new hue family, so old
 * rows resolve without any data migration. Anything unrecognized is hashed into
 * a stable hue instead of collapsing every legacy Bot onto one color.
 *
 * A managed-URL `avatar` (an uploaded image, normalized by main) and a known
 * bundled preset sentinel render as an `<img>`. Any unknown
 * `cindy://avatar/…` sentinel is not a grapheme, so it falls back to the neutral
 * initial instead of painting the raw sentinel string as text.
 *
 * A cloud companion's actor avatar (an `https://` public image, cloud-companions.md) also
 * arrives in `avatar` when the row is built from the cloud (its main computer is offline):
 * it renders as artwork too. Only a single grapheme is ever painted as text.
 */
import { rewriteToRemoteMediaOrigin } from '@/../shared/remoteMediaUrl';
import { useEffect, useRef, useState } from 'react';

import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useStatusAvatarBreathing } from '@/hooks/useStatusAvatarBreathing';

import cindyPresetAvatar from '@/assets/bot-presets/cindy.png';
// Bundled status portraits: the fallback whenever a Bot has no portrait for its
// current status (see `status` below). The still PNG is also the reduced-motion
// and pre-load state; the animated WebP takes over when motion is allowed.
import statusIdleArtwork from '@/assets/bot-status/idle.png';
import statusRunningArtwork from '@/assets/bot-status/running.png';
import statusDoneArtwork from '@/assets/bot-status/done.png';
import statusErrorArtwork from '@/assets/bot-status/error.png';
import statusAwaitingArtwork from '@/assets/bot-status/awaiting.png';
import statusUnreadArtwork from '@/assets/bot-status/unread.png';
import statusIdleAnimation from '@/assets/bot-status/idle.webp';
import statusRunningAnimation from '@/assets/bot-status/running.webp';
import statusDoneAnimation from '@/assets/bot-status/done.webp';
import statusErrorAnimation from '@/assets/bot-status/error.webp';
import statusAwaitingAnimation from '@/assets/bot-status/awaiting.webp';
import statusUnreadAnimation from '@/assets/bot-status/unread.webp';
// Upgrade failure/older remote-host fallback only; migrated profiles use cindy-media.
import dashPresetAvatar from '../../../../resources/legacy-teammate-avatars/dash.png';
import liziPresetAvatar from '../../../../resources/legacy-teammate-avatars/lizi.png';
import { cn } from '@/lib/utils';
import { isManagedBotAvatarUrl, isSingleBotAvatarGrapheme } from '../../../shared/botAvatarValue';
import {
  BOT_AVATAR_HUES,
  botAvatarHueForSeed,
  botAvatarInitial,
  normalizeBotAvatarHue,
  type BotAvatarHue,
} from '../../../shared/botAvatarHue';
import { CINDY_AVATAR_SCHEME_PREFIX, isCindyAvatarSentinel } from './botAvatarIdentity';
import type { BotStatusArtwork } from '../../../shared/botStatusArtwork';
import { useCachedCompanionAvatar, type CompanionAvatarSource } from './companionAvatarCache';

// The sentinel lives in an asset-free leaf module (see botAvatarIdentity.ts) but
// stays part of this module's public surface: UI code imports the avatar
// vocabulary from BotAvatar.
export { CINDY_AVATAR_SCHEME_PREFIX, isCindyAvatarSentinel };
// Hue and initial are shared with the main process (Agent Island) and re-exported here.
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

// Bundled portrait per status. A Bot's own `statusArtwork` entry wins over this;
// without either, the mark falls back to the ordinary avatar.
const STATUS_ARTWORK: Readonly<Record<TeammateStatus, string>> = {
  idle: statusIdleArtwork,
  running: statusRunningArtwork,
  done: statusDoneArtwork,
  error: statusErrorArtwork,
  awaiting: statusAwaitingArtwork,
  unread: statusUnreadArtwork,
};

// Same portraits, animated. Only the bundled set moves; a Bot's own uploaded
// portrait stays whatever it uploaded.
const STATUS_ANIMATION: Readonly<Record<TeammateStatus, string>> = {
  idle: statusIdleAnimation,
  running: statusRunningAnimation,
  done: statusDoneAnimation,
  error: statusErrorAnimation,
  awaiting: statusAwaitingAnimation,
  unread: statusUnreadAnimation,
};

// Every bundled portrait, still or animated. Used where the component needs to
// recognise "this layer is our own artwork" without caring which variant.
const BUNDLED_STATUS_SOURCES: ReadonlySet<string> = new Set([
  ...Object.values(STATUS_ARTWORK),
  ...Object.values(STATUS_ANIMATION),
]);

const SIZE_CLASSES = {
  /** 20px — the ContentHeader lockup, where the mark sits next to 13px text. */
  xs: 'h-5 w-5 text-11',
  sm: 'h-7 w-7 text-14',
  md: 'h-10 w-10 text-20',
  row: 'h-11 w-11 text-20',
  strip: 'h-9 w-9 text-18',
  lg: 'h-14 w-14 text-28',
  /** 64px — the roster card portrait. `text-28` is the top of the numeric scale. */
  xl: 'h-16 w-16 text-28',
} as const;

export type BotAvatarSize = keyof typeof SIZE_CLASSES;

export interface BotAvatarAssignment {
  hue: BotAvatarHue;
  /** Grapheme or reserved sentinel — the same shape as `BotProfile.avatar`. */
  emoji: string;
}

/**
 * Same name → same hue, so a new Bot looks intentional before any edit. There is
 * no auto-assigned character or emoji anymore: a fresh Bot starts on the hue
 * tint plus its name's initial, and only ever changes if the Bot's own name
 * changes.
 */
export function botAvatarAssignment(seed: string): BotAvatarAssignment {
  return { hue: botAvatarHueForSeed(seed), emoji: '' };
}

export function botAvatarHueToken(value: string | null | undefined): string {
  return HUE_TOKENS[normalizeBotAvatarHue(value)];
}

export interface BotAvatarProps {
  /** Bot-shaped source; only these fields are read. */
  bot: {
    avatarUrl?: string | null;
    deviceId?: string;
    name: string;
    avatar?: string | null;
    avatarColor?: string | null;
    /** Bot-chosen portrait per status (bot_profiles.status_artwork). */
    statusArtwork?: BotStatusArtwork | null;
  };
  size?: BotAvatarSize;
  className?: string;
  /**
   * When set, the whole mark is replaced by the portrait for that status: the
   * Bot's own artwork first, then the bundled portrait. Unset (settings, dialogs)
   * always shows the ordinary avatar.
   */
  status?: TeammateStatus;
}

export function BotAvatar({ bot, size = 'md', className, status }: BotAvatarProps) {
  const emoji = (bot.avatar ?? '').trim();
  const bundledArtwork = BUNDLED_AVATAR_BY_SENTINEL[emoji.toLowerCase()] ?? null;
  const publicArtwork = [bot.avatarUrl, emoji].find((value) => value?.startsWith('https://')) ?? null;
  // Avatars held elsewhere (another computer, the cloud) are read from this computer's copy first.
  const remoteManaged = !publicArtwork && !bundledArtwork && !!bot.deviceId && isManagedBotAvatarUrl(emoji);
  const cacheSource: CompanionAvatarSource | null = publicArtwork ? { avatar: publicArtwork, deviceId: null }
    : remoteManaged ? { avatar: emoji, deviceId: bot.deviceId! } : null;
  const cached = useCachedCompanionAvatar(cacheSource);
  const original = publicArtwork ?? bundledArtwork ?? (isManagedBotAvatarUrl(emoji) ? rewriteToRemoteMediaOrigin(emoji, bot.deviceId ? { kind: 'device', deviceId: bot.deviceId } : undefined) : null);
  // While the local lookup runs, only the tint shows (no initial flashing before the image).
  const waiting = cached === undefined;
  // The local copy first; if it cannot load (e.g. recycled meanwhile), the original address.
  const candidates = waiting ? [] : [...new Set([cached, original].filter((value): value is string => !!value))];
  const candidateKey = candidates.join('\n');
  const [failed, setFailed] = useState<readonly string[]>([]);
  useEffect(() => setFailed([]), [candidateKey, status]);
  const visibleArtwork = candidates.find((candidate) => !failed.includes(candidate)) ?? null;
  // Anything that is not one grapheme (an unresolved sentinel, an address whose image failed)
  // falls through to the initial rather than painting the raw string.
  const glyph = !visibleArtwork && isSingleBotAvatarGrapheme(emoji) ? emoji : '';
  const fallbackInitial = botAvatarInitial(bot.name);
  const initial = waiting ? '' : fallbackInitial;
  // The Bot's own portrait for this status first; a broken or missing one falls
  // back to the bundled portrait rather than the ordinary avatar.
  const ownStatusArtwork = status ? bot.statusArtwork?.[status] ?? null : null;
  // Motion is opt-out: the animated portrait is the default, and asking for
  // reduced motion falls back to the still PNG of the same drawing.
  const reducedMotion = useReducedMotion();
  const bundledStatusArtwork = status ? (reducedMotion ? STATUS_ARTWORK : STATUS_ANIMATION)[status] : null;
  const statusCandidates = status
    ? [
        ownStatusArtwork
          ? rewriteToRemoteMediaOrigin(ownStatusArtwork, bot.deviceId ? { kind: 'device', deviceId: bot.deviceId } : undefined)
          : null,
        bundledStatusArtwork,
      ].filter((value): value is string => !!value)
    : [];
  const statusArtwork = statusCandidates.find((candidate) => !failed.includes(candidate)) ?? null;

  // Status portraits cross-fade in place: `shown` is the layer the user sees,
  // `entering` fades in over it once the image is decodable. The first paint is
  // always static — page entry, screenshots and a fresh row must never catch a
  // half-faded face. Reduced motion swaps immediately.
  const breathingEnabled = useStatusAvatarBreathing();
  const [shown, setShown] = useState<string | null>(statusArtwork);
  const [entering, setEntering] = useState<string | null>(null);
  const [enteringLoaded, setEnteringLoaded] = useState(false);
  const [popping, setPopping] = useState(false);
  const requested = useRef<string | null>(statusArtwork);
  if (requested.current !== statusArtwork) {
    const previous = requested.current;
    requested.current = statusArtwork;
    setEnteringLoaded(false);
    if (!statusArtwork) {
      setShown(null);
      setEntering(null);
    } else if (previous === null || reducedMotion) {
      setShown(statusArtwork);
      setEntering(null);
    } else if (statusArtwork !== shown) {
      setEntering(statusArtwork);
      if (status === 'done') setPopping(true);
    }
  }
  // The fade hands over to the incoming layer once its animation ends. A native
  // listener is used because React only wires `onAnimationEnd` when the runtime
  // exposes AnimationEvent, and the same handler must also fire for a reused node.
  const enteringLayer = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    const node = enteringLayer.current;
    if (!entering || !enteringLoaded || !node) return;
    const settle = () => {
      setShown(entering);
      setEntering(null);
      setEnteringLoaded(false);
    };
    node.addEventListener('animationend', settle);
    return () => node.removeEventListener('animationend', settle);
  }, [entering, enteringLoaded]);

  const root = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const node = root.current;
    if (!popping || !node) return;
    const settle = (event: AnimationEvent) => {
      if (event.target === node) setPopping(false);
    };
    node.addEventListener('animationend', settle);
    return () => node.removeEventListener('animationend', settle);
  }, [popping]);

  const artworkLayers: Array<{ src: string; current: boolean; entering: boolean }> = [];
  if (shown) artworkLayers.push({ src: shown, current: !entering, entering: false });
  if (entering) artworkLayers.push({ src: entering, current: true, entering: true });
  return (
    <span
      ref={root}
      aria-hidden
      className={cn(
        'relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full leading-none',
        SIZE_CLASSES[size],
        // Running breathes on the sidebar's running loop, with a narrower range:
        // a portrait dipping to the dot's 0.3 reads as a broken image. The
        // global switch keeps it still for people who dislike the pulsing.
        status === 'running' && breathingEnabled && 'status-artwork-breathing',
        popping && 'status-artwork-done-pop',
        className,
      )}
      // Kept even for artwork: the hue is what shows through while the bundled
      // image decodes, so the avatar never flashes white.
      style={{ backgroundColor: botAvatarHueToken(bot.avatarColor),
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
              // The incoming layer stays transparent until the file can be
              // decoded, so a slow portrait never flashes blank over the old one.
              onLoad={layer.entering ? () => setEnteringLoaded(true) : undefined}
              // Status queries and snapshots identify only the incoming portrait.
              data-bot-status-artwork={layer.current ? status : undefined}
              className={cn(
                'pointer-events-none absolute inset-0 h-full w-full select-none rounded-full object-cover',
                layer.entering && (enteringLoaded ? 'status-artwork-in' : 'opacity-0'),
                status && BUNDLED_STATUS_SOURCES.has(layer.src) &&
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
        <span>{glyph}</span>
      ) : (
        <span className="font-medium text-[var(--text-primary)]">{initial}</span>
      )}
    </span>
  );
}
