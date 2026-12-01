/**
 * The running version of bhYnd (V2.9.12) — package.json's, built in by
 * vite.config.js. The same number as the release tag (v2.9.12 → "2.9.12").
 */
/* global __APP_VERSION__ */
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

/** The version waiting to be loaded (an installed app's update), or null when it cannot be told. */
export async function fetchLatestVersion() {
  try {
    const res = await fetch('/version.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const { version } = await res.json();
    return typeof version === 'string' && version ? version : null;
  } catch {
    return null;
  }
}
