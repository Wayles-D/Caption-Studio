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
 *   - the browser fetches them from Vite's static root (`/sounds/tick.mp3`),
 *   - the export pipeline reads the same files off disk (see
 *     resolveSoundFilePath), so preview and export are guaranteed to be
 *     mixing the identical waveform rather than two copies that can drift.
 * The bundled files are synthesized locally by
 * `backend/scripts/generate-sounds.js` (FFmpeg only, no network) so a fresh
 * clone is immediately functional offline; replacing any of them with a real
 * recording of the same name is a drop-in with no code change.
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
  { id: 'ui', label: 'UI & Alerts' },
  { id: 'typing', label: 'Typing & Messaging' },
  { id: 'motion', label: 'Transitions & Risers' },
  { id: 'impact', label: 'Impacts' },
  { id: 'tension', label: 'Tension & Drama' },
  { id: 'meme', label: 'Memes & Voices' },
  { id: 'sting', label: 'Stings' }
];

/**
 * Sections: the level above categories. The pack's own sections first (Text
 * & Captions, Cinematic, UI, Tech, Motion, Mood, Foley), then the original
 * library under Classic. Four hundred sounds in one flat list is "here are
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
  // --- UI & Alerts ---------------------------------------------------------
  tick: { id: 'tick', label: 'Tick', file: 'tick.mp3', category: 'ui', defaultVolume: 0.7, use: 'tiny dry tick; beat under each item of a list' , duration: 0.1 },
  pop: { id: 'pop', label: 'Pop', file: 'pop.mp3', category: 'ui', defaultVolume: 0.7, use: 'small bright pop; a word landing, a quick reveal' , duration: 0.73 },
  click: { id: 'click', label: 'Click', file: 'click.mp3', category: 'ui', defaultVolume: 0.6, use: 'soft UI click; a choice being made, an answer arriving' , duration: 0.22 },
  notification: { id: 'notification', label: 'Notification', file: 'notification.mp3', category: 'ui', defaultVolume: 0.55, use: 'phone notification chime; a message or alert being mentioned' , duration: 4.68 },
  ding: { id: 'ding', label: 'Ding', file: 'ding-sound-effect.mp3', category: 'ui', defaultVolume: 0.55, use: 'single clear bell; a correct answer, a point made' , duration: 2.98 },
  sparkle: { id: 'sparkle', label: 'Sparkle', file: 'sparkle.mp3', category: 'ui', defaultVolume: 0.5, use: 'light shimmer; something pleasing, a finishing touch' , duration: 7.11 },
  'whatsapp-send': { id: 'whatsapp-send', label: 'WhatsApp Send', file: 'whatsapp-send.mp3', category: 'ui', defaultVolume: 0.6, use: 'WhatsApp sent blip; a message being sent' , duration: 1.75 },

  // --- Typing & Messaging --------------------------------------------------
  // These are TEXTURES rather than one-shots — several run for seconds of
  // continuous keystrokes. An event places the whole file and shortens it
  // per-use via `event.duration` + `fadeOut` (see
  // backend/utils/audioMixFilter.js), and their defaults sit low because a
  // bed under speech has to duck out of the way.
  typing: { id: 'typing', label: 'Keyboard Typing', file: 'typing.mp3', category: 'typing', defaultVolume: 0.45, use: 'seconds of keyboard typing; someone writing or coding' , duration: 9.79 },
  'typing-fast': { id: 'typing-fast', label: 'Typing (Fast)', file: 'typingssss.mp3', category: 'typing', defaultVolume: 0.45, use: 'fast frantic keystrokes; rushing, urgency at a keyboard' , duration: 10.01 },
  'whatsapp-type': { id: 'whatsapp-type', label: 'WhatsApp Typing', file: 'whatsapp-type.mp3', category: 'typing', defaultVolume: 0.45, use: 'WhatsApp typing bubble; a reply being written' , duration: 5.59 },
  'iphone-typing': { id: 'iphone-typing', label: 'iPhone Typing', file: 'iphone-typing-text.mp3', category: 'typing', defaultVolume: 0.5, use: 'iPhone keyboard taps; texting on a phone' , duration: 0.44 },
  'iphone-delete': { id: 'iphone-delete', label: 'iPhone Delete', file: 'iphone-typing-text-deleting-letter.mp3', category: 'typing', defaultVolume: 0.5, use: 'iPhone delete key; deleting or correcting a message' , duration: 0.29 },

  // --- Transitions & Risers ------------------------------------------------
  whoosh: { id: 'whoosh', label: 'Whoosh', file: 'whoosh.mp3', category: 'motion', defaultVolume: 0.5, use: 'short air whoosh; a cut, a scene change, a list opening' , duration: 0.58 },
  swipe: { id: 'swipe', label: 'Swipe', file: 'swipe.mp3', category: 'motion', defaultVolume: 0.5, use: 'quick swipe; moving between items or screens' , duration: 0.34 },
  rewind: { id: 'rewind', label: 'Rewind', file: 'rewind.mp3', category: 'motion', defaultVolume: 0.5, use: 'tape rewind; going back, replaying, a callback' , duration: 2.62 },
  'riser-metallic': { id: 'riser-metallic', label: 'Metallic Riser', file: 'ES_Riser Metallic - SFX Producer.mp3', category: 'motion', defaultVolume: 0.45, use: 'metallic riser building tension; leads INTO a reveal' , duration: 1.75 },
  'riser-reverse': { id: 'riser-reverse', label: 'Reverse Riser', file: 'Reverse riser 02 - ( Sound Effects Transition )_25032024.m4a', category: 'motion', defaultVolume: 0.45, use: 'reverse riser sucking inwards; leads into a cut or reveal' , duration: 5.06 },
  // Two takes of the same effect, kept as separate entries rather than one
  // "Flicker" picking a winner — which take cuts better is a per-edit call,
  // and an unpicked variant sitting unreachable on disk is the exact problem
  // this registry exists to prevent.
  'flicker-1': { id: 'flicker-1', label: 'Flicker (1)', file: 'flicker v1.mp3', category: 'motion', defaultVolume: 0.5, use: 'glitchy flicker; a glitch, a switch, a jarring beat' , duration: 1.04 },
  'flicker-2': { id: 'flicker-2', label: 'Flicker (2)', file: 'flicker v2.mp3', category: 'motion', defaultVolume: 0.5, use: 'glitchy flicker, second take; alternative to flicker-1' , duration: 2.12 },

  // --- Impacts -------------------------------------------------------------
  hit: { id: 'hit', label: 'Hit', file: 'hit.mp3', category: 'impact', defaultVolume: 0.6, use: 'blunt impact; a hard statement landing' , duration: 0.38 },
  shutter: { id: 'shutter', label: 'Camera Shutter', file: 'shutter.mp3', category: 'impact', defaultVolume: 0.6, use: 'camera shutter; a photo, a camera, capturing something' , duration: 0.77 },
  cash: { id: 'cash', label: 'Cash Register', file: 'cash.mp3', category: 'impact', defaultVolume: 0.6, use: 'cash register ka-ching; money, price, profit, a sale' , duration: 0.94 },
  'core-hit': { id: 'core-hit', label: 'Core Hit', file: 'core-sound-effect.mp3', category: 'impact', defaultVolume: 0.55, use: 'deep cinematic boom; the heaviest statement in the video' , duration: 0.73 },

  // --- Tension & Drama -----------------------------------------------------
  tension: { id: 'tension', label: 'Tension', file: 'tension.mp3', category: 'tension', defaultVolume: 0.45, use: 'low tense drone; suspense, stakes, something worrying' , duration: 16.56 },
  'clock-ticking': { id: 'clock-ticking', label: 'Clock Ticking', file: 'clock_ticking_edited-2.mp3', category: 'tension', defaultVolume: 0.45, use: 'steady clock tick; time passing, a deadline' , duration: 61.63 },
  'clock-fast': { id: 'clock-fast', label: 'Clock Ticking (Fast)', file: 'clock-ticking-fast.mp3', category: 'tension', defaultVolume: 0.5, use: 'fast ticking clock; running out of time, urgency' , duration: 3.74 },
  'sad-violin': { id: 'sad-violin', label: 'Sad Violin', file: 'sad-violin.mp3', category: 'tension', defaultVolume: 0.5, use: 'tiny sad violin; mock pity, a small misfortune' , duration: 4.6 },
  'this-is-the-end': { id: 'this-is-the-end', label: 'This Is The End', file: 'this-is-the-end-adele.mp3', category: 'tension', defaultVolume: 0.5, use: 'Adele "this is the end"; something ending dramatically' , duration: 3.11 },

  // --- Memes & Voices ------------------------------------------------------
  'a-few-moments-later': { id: 'a-few-moments-later', label: 'A Few Moments Later', file: 'a-few-moments-later-sponge-bob-meme.mp3', category: 'meme', defaultVolume: 0.6, use: 'SpongeBob "a few moments later"; a time skip' , duration: 2.04 },
  dexter: { id: 'dexter', label: 'Dexter', file: 'dexter-meme.mp3', category: 'meme', defaultVolume: 0.6, use: 'Dexter meme sting; a comedic reveal or smug moment' , duration: 10.71 },
  spiderman: { id: 'spiderman', label: 'Spider-Man Theme', file: 'spiderman-meme-song.mp3', category: 'meme', defaultVolume: 0.55, use: 'Spider-Man theme; heroic or comedic triumph' , duration: 12.43 },
  'let-him-cook': { id: 'let-him-cook', label: 'Let Him Cook', file: 'let-him-cook-now.mp3', category: 'meme', defaultVolume: 0.6, use: '"let him cook"; someone doing something impressive' , duration: 8.59 },
  'who-are-you': { id: 'who-are-you', label: 'Who Are You', file: 'who-r-u-1.mp3', category: 'meme', defaultVolume: 0.6, use: '"who are you?"; a surprising identity or reveal' , duration: 4.52 },
  'yep-thats-me': { id: 'yep-thats-me', label: "Yep, That's Me", file: 'yep_-that_s-me-you_re-probably-wondering.mp3', category: 'meme', defaultVolume: 0.6, use: '"yep, that’s me, you’re probably wondering"; freeze-frame self-intro' , duration: 7.1 },
  faaah: { id: 'faaah', label: 'Faaah', file: 'faaah.mp3', category: 'meme', defaultVolume: 0.6, use: 'loud comedic "faaah"; an absurd or shocking beat' , duration: 1.96 },
  awww: { id: 'awww', label: 'Awww', file: 'awwwww.mp3', category: 'meme', defaultVolume: 0.6, use: 'crowd "awww"; something sweet or disappointing' , duration: 1.88 },
  romance: { id: 'romance', label: 'Romance', file: 'romanceeeeeeeeeeeeee.mp3', category: 'meme', defaultVolume: 0.55, use: 'swooning romance sting; a romantic or fawning beat' , duration: 5.86 },
  'indian-song': { id: 'indian-song', label: 'Indian Song', file: 'indian-song.mp3', category: 'meme', defaultVolume: 0.5, use: 'Indian song clip; comedic cultural punchline' , duration: 7.05 },

  // --- Stings --------------------------------------------------------------
  'netflix-intro': { id: 'netflix-intro', label: 'Netflix Intro', file: 'netflix-intro.mp3', category: 'sting', defaultVolume: 0.55, use: 'Netflix "ta-dum"; a dramatic reveal or title moment' , duration: 4.1 },
  'netflix-intro-long': { id: 'netflix-intro-long', label: 'Netflix Intro (Long)', file: 'netflix-original-long-intro.mp3', category: 'sting', defaultVolume: 0.55, use: 'full-length Netflix intro; a big title moment, used sparingly' , duration: 18.17 }
};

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

/**
 * The ids the ANALYSIS MODEL is told about by name: the classic library plus
 * the pack's LITERAL sounds (foley — a pencil, a camera shutter, a keyboard:
 * things a word can literally be).
 *
 * Not the whole pack, and deliberately. The model runs under a budget of
 * 8,000 tokens a minute (see keywordAnalysisService.js), and describing all
 * ~400 sounds would cost more than that on its own. It does not need to: it
 * picks a STYLE of sound per moment (a category — see soundProfiles.js), and
 * the category resolves to pack sounds here in BHYND. Names are only for the
 * literal case, where the word IS the thing a specific sound depicts.
 */
export const PROMPT_SOUND_IDS = SOUND_IDS.filter((id) => !SOUND_REGISTRY[id].pack || SOUND_REGISTRY[id].literal);

/** Fallback for an unknown/removed sound ID, so a stale project never renders silence with no explanation. */
export const FALLBACK_SOUND_ID = 'tick';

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
  return typeof soundId === 'string' && (Object.hasOwn(SOUND_REGISTRY, soundId) || isUserSoundId(soundId));
}

/**
 * The registry entry for `soundId`, falling back to FALLBACK_SOUND_ID rather
 * than returning undefined — callers are render/mix paths where "no entry"
 * would mean a silent, unexplained gap in the exported video.
 */
export function getSoundDefinition(soundId) {
  if (isUserSoundId(soundId)) return USER_SOUNDS.get(soundId) || registerUserSound({ assetId: userSoundAssetId(soundId) });
  return SOUND_REGISTRY[soundId] || SOUND_REGISTRY[FALLBACK_SOUND_ID];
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
 * The library written out for the content-analysis prompt, grouped by
 * category: the exact, closed set of sound IDs the model may name.
 *
 * GENERATED, never hand-written. That is the whole point. The original design
 * kept sound names out of the prompt because hard-coding them would mean
 * re-prompting and re-validating the model every time the sound design
 * changed — a real cost, and the reason the model was only ever told about
 * meaning. Deriving the list from the registry removes that cost: adding an
 * asset here offers it to the model on the very next call, with no prompt
 * edit and nothing to keep in sync. What remains true is that the model
 * cannot invent an ID, because everything it returns is checked back against
 * this same registry (see isKnownSoundId).
 *
 * Each entry carries its `use` — what the sound IS and when to reach for it —
 * because a name is not a description. "faaah (Faaah)" and "core-hit (Core
 * Hit)" tell a model nothing it can act on, so it was picking by whichever id
 * looked vaguely apt and defaulting to the three or four with self-evident
 * names. A sound nobody can tell apart from its label is functionally missing
 * from the library however carefully it is registered, which is the same
 * failure as not registering it at all.
 *
 * Still generated, so the cost of describing a sound is paid once, here, next
 * to the asset it describes — not in a prompt that would then have to be kept
 * in step with the registry by hand.
 */
export function describeSoundLibraryForPrompt() {
  const offered = new Set(PROMPT_SOUND_IDS);
  return listSoundsByCategory()
    .map((group) => {
      const sounds = group.sounds.filter((s) => offered.has(s.id));
      if (!sounds.length) return null;
      // The pack's literal sounds are listed by id alone, grouped: their ids
      // already say what they depict ("camera-shutter", "writing-pencil-underline"),
      // and a description apiece would spend the model's token budget
      // restating the name. The classic assets keep theirs — "faaah" says nothing.
      // Where an id does NOT say it ("comedy-awkward" is crickets), its label rides along.
      const says = (s) => s.label.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2).every((w) => s.id.includes(w.slice(0, 4)));
      const named = (s) => (says(s) ? s.id : `${s.id} (${s.label})`);
      if (sounds.every((s) => s.pack)) return `${group.label}: ${sounds.map(named).join(', ')}`;
      const lines = sounds.map((s) => `  ${s.id} — ${s.use || s.label}`);
      return `${group.label}:\n${lines.join('\n')}`;
    })
    .filter(Boolean)
    .join('\n');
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
  // several ship with spaces and parentheses ("ES_Riser Metallic - SFX
  // Producer.mp3"), which are not legal in a URL path as-is. The server-side
  // resolver needs no equivalent: it joins a real filesystem path.
  return `${trimmed}/${encodeURIComponent(getSoundDefinition(soundId).file)}`;
}

/** Just the file name — for the server-side path resolver, which owns its own directory root. */
export function resolveSoundFileName(soundId) {
  // Your own sounds are not in the library's folder (the export resolves them by asset id).
  return isUserSoundId(soundId) ? null : getSoundDefinition(soundId).file;
}
