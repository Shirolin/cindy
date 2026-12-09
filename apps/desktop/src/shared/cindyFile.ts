import type { AppearanceResourceDefinition } from './appearanceDefinition';
import { BOT_AVATAR_HUES, type BotAvatarHue } from './botAvatarHue.js';
import { isBotStatusArtworkStatus, type BotStatusArtworkStatus } from './botStatusArtwork.js';
import {
  isValidAvatarPackId,
  type AvatarPackMotion,
  type AvatarPackName,
} from './avatarPacks.js';

export const CINDY_PACKAGE_MANIFEST = 'cindy.json';
export const CINDY_PACKAGE_FORMAT_VERSION = 2;

export interface CindyThemePackageManifest {
  formatVersion: 1 | 2;
  type: 'theme';
  themes: string[];
  resources?: AppearanceResourceDefinition[];
}

export interface CindyAvatarPackStateEntry {
  still: string;
  animated?: string;
}

export type CindyAvatarPackMotion = AvatarPackMotion;

export interface CindyAvatarPackManifest {
  formatVersion: 1;
  type: 'avatar-pack';
  id: string;
  name: AvatarPackName;
  defaultHue?: BotAvatarHue;
  states: Partial<Record<BotStatusArtworkStatus, CindyAvatarPackStateEntry>>;
  motion?: CindyAvatarPackMotion;
}

export type CindyPackageManifest = CindyThemePackageManifest | CindyAvatarPackManifest;

export type CindyFileOpenResult =
  | { type: 'plugin' }
  | { type: 'theme'; names: string[] }
  | { type: 'avatar-pack'; id: string; name: string }
  | { type: 'unsupported' | 'invalid' | 'failed' };

export class CindyFileError extends Error {
  constructor(public readonly code: 'unsupported' | 'invalid') {
    super(code);
  }
}

export function isCindyPackagePath(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 4096
    && !/[\\:<>"|?*\x00-\x1f]/.test(value)
    && value.split('/').every(part => part !== '' && part !== '.' && part !== '..'
      && !/[. ]$/.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
}

const AVATAR_PACK_ALLOWED_KEYS = new Set([
  'formatVersion',
  'type',
  'id',
  'name',
  'defaultHue',
  'states',
  'motion',
]);
const AVATAR_PACK_STATE_ALLOWED_KEYS = new Set(['still', 'animated']);
const AVATAR_PACK_MOTION_ALLOWED_KEYS = new Set(['breathingOnRunning', 'donePop']);
const LOCALE_KEY_RE = /^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

function parseAvatarPackLabel(raw: unknown): string {
  if (typeof raw !== 'string' || CONTROL_CHAR_RE.test(raw)) throw new CindyFileError('invalid');
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 120) throw new CindyFileError('invalid');
  return trimmed;
}

function parseAvatarPackName(raw: unknown): AvatarPackName {
  if (typeof raw === 'string') return parseAvatarPackLabel(raw);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new CindyFileError('invalid');
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0 || entries.length > 64) throw new CindyFileError('invalid');
  const out: Record<string, string> = {};
  for (const [locale, label] of entries) {
    if (locale.length > 32 || !LOCALE_KEY_RE.test(locale) || locale in Object.prototype) {
      throw new CindyFileError('invalid');
    }
    out[locale] = parseAvatarPackLabel(label);
  }
  return out;
}

function parseAvatarPackManifest(value: Record<string, unknown>): CindyAvatarPackManifest {
  if (value.formatVersion !== 1) throw new CindyFileError('unsupported');
  if (Object.keys(value).some(key => !AVATAR_PACK_ALLOWED_KEYS.has(key))) {
    throw new CindyFileError('invalid');
  }
  if (!isValidAvatarPackId(value.id)) throw new CindyFileError('invalid');
  const name = parseAvatarPackName(value.name);
  let defaultHue: BotAvatarHue | undefined;
  if (value.defaultHue !== undefined) {
    if (
      typeof value.defaultHue !== 'string' ||
      !(BOT_AVATAR_HUES as readonly string[]).includes(value.defaultHue)
    ) {
      throw new CindyFileError('invalid');
    }
    defaultHue = value.defaultHue as BotAvatarHue;
  }
  if (!value.states || typeof value.states !== 'object' || Array.isArray(value.states)) {
    throw new CindyFileError('invalid');
  }
  const stateEntries = Object.entries(value.states as Record<string, unknown>);
  if (stateEntries.length === 0) throw new CindyFileError('invalid');
  const states: Partial<Record<BotStatusArtworkStatus, CindyAvatarPackStateEntry>> = {};
  for (const [status, rawEntry] of stateEntries) {
    if (!isBotStatusArtworkStatus(status)) throw new CindyFileError('invalid');
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      throw new CindyFileError('invalid');
    }
    const entry = rawEntry as Record<string, unknown>;
    if (Object.keys(entry).some(key => !AVATAR_PACK_STATE_ALLOWED_KEYS.has(key))) {
      throw new CindyFileError('invalid');
    }
    if (!isCindyPackagePath(entry.still)) throw new CindyFileError('invalid');
    if (entry.animated !== undefined && !isCindyPackagePath(entry.animated)) {
      throw new CindyFileError('invalid');
    }
    states[status] = {
      still: entry.still,
      ...(entry.animated !== undefined ? { animated: entry.animated } : {}),
    };
  }
  let motion: CindyAvatarPackMotion | undefined;
  if (value.motion !== undefined) {
    if (!value.motion || typeof value.motion !== 'object' || Array.isArray(value.motion)) {
      throw new CindyFileError('invalid');
    }
    const rawMotion = value.motion as Record<string, unknown>;
    if (Object.keys(rawMotion).some(key => !AVATAR_PACK_MOTION_ALLOWED_KEYS.has(key))) {
      throw new CindyFileError('invalid');
    }
    if (
      rawMotion.breathingOnRunning !== undefined &&
      typeof rawMotion.breathingOnRunning !== 'boolean'
    ) {
      throw new CindyFileError('invalid');
    }
    if (rawMotion.donePop !== undefined && typeof rawMotion.donePop !== 'boolean') {
      throw new CindyFileError('invalid');
    }
    motion = {
      ...(rawMotion.breathingOnRunning !== undefined
        ? { breathingOnRunning: rawMotion.breathingOnRunning }
        : {}),
      ...(rawMotion.donePop !== undefined ? { donePop: rawMotion.donePop } : {}),
    };
  }
  return {
    formatVersion: 1,
    type: 'avatar-pack',
    id: value.id,
    name,
    ...(defaultHue !== undefined ? { defaultHue } : {}),
    states,
    ...(motion !== undefined ? { motion } : {}),
  };
}

export function parseCindyPackageManifest(raw: unknown): CindyPackageManifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new CindyFileError('invalid');
  const value = raw as Record<string, unknown>;
  if (!Number.isSafeInteger(value.formatVersion) || (value.formatVersion as number) < 1
    || typeof value.type !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(value.type)) {
    throw new CindyFileError('invalid');
  }
  if (value.type === 'avatar-pack') {
    return parseAvatarPackManifest(value);
  }
  if ((value.formatVersion as number) > CINDY_PACKAGE_FORMAT_VERSION || value.type !== 'theme') {
    throw new CindyFileError('unsupported');
  }
  if (!Array.isArray(value.themes) || value.themes.length === 0 || value.themes.length > 256
    || !value.themes.every(isCindyPackagePath)
    || new Set(value.themes).size !== value.themes.length) throw new CindyFileError('invalid');
  let resources: AppearanceResourceDefinition[] | undefined;
  if (value.resources !== undefined) {
    if (value.formatVersion !== 2 || !Array.isArray(value.resources) || value.resources.length > 256) throw new CindyFileError('invalid');
    const ids = new Set<string>();
    resources = value.resources.map((raw): AppearanceResourceDefinition => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new CindyFileError('invalid');
      const r = raw as Record<string, unknown>;
      if (Object.keys(r).some(key => !['id', 'kind', 'path'].includes(key)) || typeof r.id !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,64}$/.test(r.id) || ids.has(r.id) || !['font', 'image', 'video'].includes(String(r.kind)) ||
          !isCindyPackagePath(r.path)) throw new CindyFileError('invalid');
      ids.add(r.id);
      return { id: r.id, kind: r.kind as AppearanceResourceDefinition['kind'], path: r.path };
    });
  }
  return { formatVersion: value.formatVersion as 1 | 2, type: 'theme', themes: value.themes, ...(resources ? { resources } : {}) };
}
