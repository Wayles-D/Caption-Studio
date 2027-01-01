/**
 * THE sound-effect registry — the single place the application learns that a
 * semantic sound ID like `tick` corresponds to an actual audio asset.
 *
 * Nothing else in the codebase may reference a sound file path directly:
 * every consumer (the timeline UI, the Web Audio preview engine, the FFmpeg
 * export pipeline, the AI semantic-event mapper) refers to a sound by its ID
 * and resolves it through this module. Swapping in better-sounding assets,
 * adding a new effect, or moving the whole set behind a CDN is therefore a
 * change to this file plus the asset location — never a codebase-wide edit.
 *
 * ASSET LOCATION. Files live in `public/sounds/` at the repo root. That one
 * directory serves BOTH sides with no duplication:
 *   - the browser fetches them from Vite's static root (`/sounds/flicker%20v1.mp3`),
 *   - the export pipeline reads the same files off disk (see
 *     resolveSoundFilePath), so preview and export are guaranteed to be
 *     mixing the identical waveform rather than two copies that can drift.
 * The library is BHYND's own pack, made by `backend/scripts/generate-sound-pack.js`,
 * and two flickers. Nothing goes in here without the right to give it out.
 *
 * MOVING TO OBJECT STORAGE/CDN LATER. Both resolvers below take an explicit
 * base, defaulting to the local one. Pointing `VITE_SOUNDS_BASE_URL` (client)
 * or `SOUNDS_DIR` (server) elsewhere is the entire migration — no editor code
 * knows or cares where the bytes come from.
 */

/**
 * Every sound effect the editor ships with, keyed by its semantic ID.
 *
 * `category` is purely for grouping in the picker UI. `defaultVolume` is the
 * volume a newly-created event gets, per-sound rather than one global number,
 * because these assets are deliberately not loudness-matched to each other (a
 * whoosh wants to sit lower in the mix than a tick).
 */
/**
 * Display order and human names for the picker's groupings. Kept here rather
 * than in the UI because the grouping is a property of the LIBRARY, not of
 * one view of it — the picker, and anything else that lists sounds later,
 * should not each invent their own idea of what "ui" means.
 */
import { PACK_SOUNDS, PACK_FAMILIES, PACK_SECTIONS, PACK_DEFAULT_VOLUME, packFileName, usageFor } from './soundPack.js';

/**
 * The BHYND pack's families, as picker categories. Prefixed `bh-` because
 * several pack families share a name with a classic category (`ui`,
 * `motion`, `impact`, `tension`, `sting`) while meaning a different group of
 * files, and a category is how the picker buckets sounds.
 */
export const packCategoryId = (family) => `bh-${family}`;

const CLASSIC_CATEGORIES = [
  { id: 'motion', label: 'Flickers' }
];

/**
 * Sections: the level above categories. The pack's own sections first (Text
 * & Captions, Cinematic, UI, Tech, Motion, Mood, Foley), then the flickers
 * under Classic. Four hundred sounds in one flat list is "here are
 * 400 random sounds"; a section says which KIND of sound you are looking at.
 */
export const SOUND_SECTIONS = [
  ...PACK_SECTIONS.map((s) => ({ id: s.id, label: s.label })),
  { id: 'classic', label: 'Classic' }
];

export const SOUND_CATEGORIES = [
  ...PACK_FAMILIES.map((f) => ({ id: packCategoryId(f.id), label: f.label, section: f.section })),
  ...CLASSIC_CATEGORIES.map((c) => ({ ...c, section: 'classic' }))
];

const CLASSIC_SOUNDS = {
  // Two takes of the same effect: which one cuts better is a per-edit call.
  'flicker-1': { id: 'flicker-1', label: 'Flicker (1)', file: 'flicker v1.mp3', category: 'motion', defaultVolume: 0.5, use: 'glitchy flicker; a glitch, a switch, a jarring beat' , duration: 1.04 },
  'flicker-2': { id: 'flicker-2', label: 'Flicker (2)', file: 'flicker v2.mp3', category: 'motion', defaultVolume: 0.5, use: 'glitchy flicker, second take; alternative to flicker-1' , duration: 2.12 }
};

/**
 * SOUNDS TAKEN OUT (V2.9.141): downloaded ones with no licence on file, some of
 * them clips of films, songs and brands, which an app people pay for cannot
 * give out. A project that used one plays the closest BHYND sound instead.
 */
const RETIRED_SOUNDS = {
  tick: 'micro-tick-bright', pop: 'pop-bright', click: 'micro-click-soft', notification: 'ui-notification', ding: 'chime-bell', sparkle: 'shimmer-sparkle', 'whatsapp-send': 'ui-message',
  typing: 'device-typing', 'typing-fast': 'device-typing-fast', 'whatsapp-type': 'device-typing', 'iphone-typing': 'device-phone-tap', 'iphone-delete': 'device-backspace',
  whoosh: 'whoosh-short', swipe: 'motion-swipe-soft', rewind: 'stop-rewind', 'riser-metallic': 'rise-tension', 'riser-reverse': 'rise-reverse-cymbal',
  hit: 'impact-punch', shutter: 'camera-shutter', cash: 'object-coin', 'core-hit': 'cinematic-hit-soft',
  tension: 'tension-drone', 'clock-ticking': 'tension-tick', 'clock-fast': 'tension-countdown', 'sad-violin': 'comedy-fail', 'this-is-the-end': 'sting-dark',
  'a-few-moments-later': 'comedy-awkward', dexter: 'comedy-rimshot', spiderman: 'sting-bright', 'let-him-cook': 'success-achieve', 'who-are-you': 'sting-reveal', 'yep-thats-me': 'stop-record-scratch',
  faaah: 'comedy-honk', awww: 'comedy-awkward', romance: 'chime-wind', 'indian-song': 'comedy-rimshot',
  'netflix-intro': 'cinematic-title', 'netflix-intro-long': 'cinematic-title-reveal'
};
/** The library's id for a sound: itself, or what a retired one became. */
export const currentSoundId = (soundId) => (Object.hasOwn(RETIRED_SOUNDS, soundId) ? RETIRED_SOUNDS[soundId] : soundId);
/**
 * A saved sound event in today's library. One that played a retired sound plays
 * its replacement from the start and whole: a trim made for the old recording
 * could land past the end of the new one, which would be silence.
 */
export function withCurrentSound(event) {
  if (!event || typeof event !== 'object') return event;
  const basedOn = event.basedOn ? { basedOn: currentSoundId(event.basedOn) } : {};
  const soundId = currentSoundId(event.soundId);
  return soundId === event.soundId ? { ...event, ...basedOn } : { ...event, ...basedOn, soundId, trimStart: 0, duration: null };
}

/**
 * The BHYND pack, registered from its generated manifest
 * (shared/soundPackManifest.js) rather than typed out here: its files, labels,
 * descriptions, tiers and MEASURED durations come from the generator
 * (backend/scripts/generate-sound-pack.js), so a regenerated pack can never
 * disagree with the registry about what it contains.
 *
 * Every pack sound shares one default volume, because the pack IS
 * loudness-matched — each family is mastered to its own level under speech
 * at that volume (see soundPack.js), which is the difference from the classic
 * assets above, each of which needed its own number.
 */
const PACK_REGISTRY = Object.fromEntries(PACK_SOUNDS.map((s) => [s.id, {
  id: s.id,
  label: s.label,
  file: packFileName(s.id),
  category: packCategoryId(s.family),
  defaultVolume: PACK_DEFAULT_VOLUME,
  use: s.use,
  pack: true,
  family: s.family,
  tier: s.tier,
  // 'word' — dry and tail-free, safe on consecutive words; 'moment' — for the
  // few beats that deserve weight or a tail.
  usage: usageFor(s),
  tags: s.tags,
  ...(s.literal ? { literal: true } : {}),
  duration: s.duration
}]));

const CLASSIC_SECTION = Object.fromEntries(Object.keys(CLASSIC_SOUNDS).map((id) => [id, { ...CLASSIC_SOUNDS[id], section: 'classic' }]));

export const SOUND_REGISTRY = { ...PACK_REGISTRY, ...CLASSIC_SECTION };

export const SOUND_IDS = Object.keys(SOUND_REGISTRY);

/** Fallback for an unknown/removed sound ID, so a stale project never renders silence with no explanation. */
export const FALLBACK_SOUND_ID = 'micro-tick-bright';

/** Where the assets live relative to the repo root — shared by both resolvers below. */
export const SOUNDS_DIR_NAME = 'sounds';

// YOUR OWN SOUNDS AS SOUND EFFECTS (V2.9.28): a sound brought in through the
// Media panel and used as an SFX goes on the SFX lane like a built-in one,
// under the id `user:<assetId>`. Its entry — name, length, and in the
// browser a playable URL — is registered here (each sound effect carries its
// name and length, see shared/audioTimeline.js), so everything that reads a
// sound's definition (labels, lengths, waveforms, the preview player) treats
// it as one of the library's. The export finds its file by the asset id.
const USER_PREFIX = 'user:';
const USER_SOUNDS = new Map();
export const userSoundId = (assetId) => `${USER_PREFIX}${assetId}`;
export const isUserSoundId = (soundId) => typeof soundId === 'string' && soundId.startsWith(USER_PREFIX) && soundId.length > USER_PREFIX.length;
export const userSoundAssetId = (soundId) => (isUserSoundId(soundId) ? soundId.slice(USER_PREFIX.length) : null);

/** Registers (or completes) one of your own sounds: { assetId, name?, duration?, url? }. */
export function registerUserSound({ assetId, name, duration, url }) {
  if (!assetId) return null;
  const id = userSoundId(assetId);
  const known = USER_SOUNDS.get(id);
  const entry = {
    id,
    label: name || known?.label || 'Your sound',
    duration: Number(duration) > 0 ? Number(duration) : known?.duration ?? null,
    defaultVolume: 1,
    user: true,
    assetId,
    url: url || known?.url || null,
    file: null
  };
  USER_SOUNDS.set(id, entry);
  return entry;
}

export function isKnownSoundId(soundId) {
  return typeof soundId === 'string' && (Object.hasOwn(SOUND_REGISTRY, currentSoundId(soundId)) || isUserSoundId(soundId));
}

/**
 * The registry entry for `soundId`, falling back to FALLBACK_SOUND_ID rather
 * than returning undefined — callers are render/mix paths where "no entry"
 * would mean a silent, unexplained gap in the exported video.
 */
export function getSoundDefinition(soundId) {
  if (isUserSoundId(soundId)) return USER_SOUNDS.get(soundId) || registerUserSound({ assetId: userSoundAssetId(soundId) });
  return SOUND_REGISTRY[currentSoundId(soundId)] || SOUND_REGISTRY[FALLBACK_SOUND_ID];
}

/** Every registry entry as a flat array — backs the sound picker UI. */
export function listSounds() {
  return SOUND_IDS.map((id) => SOUND_REGISTRY[id]);
}

/**
 * The library grouped for display: `[{ id, label, sounds }]`, in
 * SOUND_CATEGORIES order, skipping any group that has nothing in it.
 *
 * A sound whose category is not in the list still appears, under "Other" —
 * adding an asset should never make it silently invisible in the picker just
 * because its category was not registered here first.
 */
export function listSoundsByCategory() {
  const byCategory = new Map(SOUND_CATEGORIES.map((c) => [c.id, []]));
  const extras = [];
  listSounds().forEach((sound) => {
    const bucket = byCategory.get(sound.category);
    if (bucket) bucket.push(sound);
    else extras.push(sound);
  });
  const groups = SOUND_CATEGORIES
    .map((c) => ({ id: c.id, label: c.label, section: c.section, sounds: byCategory.get(c.id) }))
    .filter((group) => group.sounds.length > 0);
  if (extras.length) groups.push({ id: 'other', label: 'Other', section: 'classic', sounds: extras });
  return groups;
}

/** The grouped library one level up: `[{ id, label, groups }]` in SOUND_SECTIONS order, empty sections skipped. */
export function listSoundSections() {
  const groups = listSoundsByCategory();
  return SOUND_SECTIONS
    .map((s) => ({ id: s.id, label: s.label, groups: groups.filter((g) => g.section === s.id) }))
    .filter((s) => s.groups.length > 0);
}

/**
 * Browser-side URL for a sound. `baseUrl` defaults to the app's own static
 * root; pass a CDN/object-storage origin (or set VITE_SOUNDS_BASE_URL, which
 * src/js/components/audioEngine.js reads) to serve them from elsewhere with
 * no other code change.
 */
export function resolveSoundUrl(soundId, baseUrl = `/${SOUNDS_DIR_NAME}`) {
  // One of your own: its own URL (this device's copy), once known.
  if (isUserSoundId(soundId)) return getSoundDefinition(soundId).url || null;
  const trimmed = String(baseUrl).replace(/\/+$/, '');
  // Encoded, because asset filenames are whatever the sound came with —
  // some have spaces ("flicker v1.mp3"), which are not legal in a URL path as-is. The server-side
  // resolver needs no equivalent: it joins a real filesystem path.
  return `${trimmed}/${encodeURIComponent(getSoundDefinition(soundId).file)}`;
}

/** Just the file name — for the server-side path resolver, which owns its own directory root. */
export function resolveSoundFileName(soundId) {
  // Your own sounds are not in the library's folder (the export resolves them by asset id).
  return isUserSoundId(soundId) ? null : getSoundDefinition(soundId).file;
}
