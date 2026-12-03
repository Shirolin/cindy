declare const __CINDY_STANDALONE_DESKTOP__: boolean;

// Vite seals the value into the application. Forge reads the build environment.
export const STANDALONE_DESKTOP = typeof __CINDY_STANDALONE_DESKTOP__ !== 'undefined'
  ? __CINDY_STANDALONE_DESKTOP__
  : typeof process !== 'undefined' && process.env.CINDY_STANDALONE_DESKTOP === '1';

export const STANDALONE_DESKTOP_NAME = 'CindyAvatar';
