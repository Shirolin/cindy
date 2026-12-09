import {
  BRAND_IDENTITY,
  STANDALONE_DESKTOP,
  STANDALONE_DESKTOP_NAME,
  brandUserDataDirName,
  type CindyRegion,
} from '@cindy/maker-shared/brand-identity';

function hasExplicitUserDataDir(argv: readonly string[]): boolean {
  return argv.some((a) => a === '--user-data-dir' || a.startsWith('--user-data-dir='));
}

export function resolveRegionUserDataDirName(input: {
  isPackaged: boolean;
  region: CindyRegion;
  argv: readonly string[];
  envUserDataDir?: string;
}): string | null {
  if (hasExplicitUserDataDir(input.argv)) return null;
  if (STANDALONE_DESKTOP) return STANDALONE_DESKTOP_NAME;
  const dirName = brandUserDataDirName(input.region);
  if (dirName === BRAND_IDENTITY.userDataDirName) return null;
  return dirName;
}
