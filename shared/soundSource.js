/**
 * WHERE AUTOMATIC SOUNDS COME FROM (V2.9.57): BHYND's own library, the free
 * library (Openverse, shared/freeSounds.js) alone, or both.
 *
 * BHYND's own choice is made with the analysis (keywordAnalysisService's
 * chooseSounds). The free and the mixed choice are made afterwards, only for
 * the moments that are going to be placed, and kept per source in
 * appState.soundPicks so switching back and forth never asks twice:
 *
 *   soundPicks = { free: { [key]: pick }, both: { [key]: pick } }
 *   pick = { kind: 'free', soundId, volume, trimStart, name, duration }
 *        | { kind: 'bhynd', soundId }
 *        | { kind: 'none' }
 *
 * With the free library alone, a moment nothing fits stays SILENT (the owner's
 * choice: it is a test of that library, not of BHYND's). With both, it gets
 * its style's plain BHYND accent, as with BHYND alone.
 *
 * Pure: no network, no DOM.
 */
export const SOUND_SOURCES = [
  // "BHYND", not "BHYND sounds": under "Sounds from" it says the same, and
  // fits one line in the 300px panel.
  { id: 'bhynd', label: 'BHYND', hint: 'The sounds that come with BHYND.' },
  { id: 'free', label: 'Free library', hint: 'Only real recordings from the free library. Where nothing there fits, there is no sound.' },
  { id: 'both', label: 'Both', hint: 'Whichever fits best each time, from BHYND or the free library.' }
];
export const DEFAULT_SOUND_SOURCE = 'bhynd';
export const isSoundSource = (id) => SOUND_SOURCES.some((s) => s.id === id);
export const soundSourceOf = (id) => (isSoundSource(id) ? id : DEFAULT_SOUND_SOURCE);

/** With the free library alone, every list beat shares ONE sound, chosen once under this key. */
export const LIST_BEAT_KEY = 'list-beats';
/** What the list beats ask the free library for. */
export const LIST_BEAT_WANTED = 'short soft click';

/** The most moments one choosing request carries: the director never places more than 12 accents, plus the list beats. */
export const MAX_PICK_MOMENTS = 13;

/** A moment's identity in soundPicks: the same moment of the same speech gives the same key on every analysis. */
export function momentPickKey(moment) {
  return Number.isFinite(moment?.timestamp) ? `${moment?.type}@${Math.round(moment.timestamp * 1000)}` : null;
}

const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * One moment as the server needs it to choose: what to search for and the line
 * it sits in. Also how the server reads one back from a request, so whatever
 * arrives is cut to size here.
 */
export function pickRequestMoment(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const key = clean(raw.key, 80);
  if (!key) return null;
  const list = raw.list === true;
  // One BHYND sound's free stand-in, used again and again (V2.9.58).
  const kind = raw.kind === true;
  const spoken = clean(raw.spoken, 120);
  return {
    key,
    list,
    kind,
    soundId: kind ? clean(raw.soundId, 60) : '',
    type: clean(raw.type, 40),
    wanted: clean(raw.wanted, 60).toLowerCase() || (list ? LIST_BEAT_WANTED : ''),
    spoken,
    line: clean(raw.line, 300) || spoken,
    category: clean(raw.category, 40),
    run: raw.run === true
  };
}

/** Whether a pick that came back is one this app can use. */
export function isUsablePick(pick) {
  if (!pick || typeof pick !== 'object') return false;
  if (pick.kind === 'none') return true;
  if (pick.kind === 'bhynd') return typeof pick.soundId === 'string' && !!pick.soundId;
  return pick.kind === 'free' && typeof pick.soundId === 'string' && !!pick.soundId;
}

// ── EVERY AUTOMATIC SOUND (V2.9.58) ─────────────────────────────────────────
// Beyond the sounds placed from what is said, BHYND places sounds of its own:
// Sounds with motion (caption templates, edit styles, auto motion), a list's
// card pops and reveals, and a Subject flash's sound at a cut. Each of those
// names a BHYND sound. With the free library (alone or with BHYND's), every
// BHYND sound so used gets ONE free choice per project, kept in soundPicks
// under kindPickKey(id), so a template's tick is the same free tick on every
// word, and placing again never asks again.

/** The sources of sounds that follow the switch this way (the 'ai' ones are chosen per moment, above). */
export const KIND_SOUND_SOURCES = ['motion', 'list', 'cut-flash'];
const KIND_PREFIX = 'sound:';
export const kindPickKey = (soundId) => `${KIND_PREFIX}${soundId}`;
export const isKindPickKey = (key) => typeof key === 'string' && key.startsWith(KIND_PREFIX);

// What to ask the free library for, where a sound's own name would find the
// wrong thing ("Caption Appear" is BHYND's name for a soft pop).
const KIND_WORDING = {
  caption: 'soft pop',
  air: 'air whoosh',
  shimmer: 'sparkle',
  chime: 'soft chime'
};

/** The words the free library is searched by for this BHYND sound ({ id, label, family }). */
export function kindWording(sound) {
  if (!sound) return '';
  if (KIND_WORDING[sound.family]) return KIND_WORDING[sound.family];
  const label = String(sound.label || sound.id || '').toLowerCase()
    .replace(/\([^)]*\)/g, ' ').replace(/\b[a-z]\b/g, ' ').replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();
  // "Marker Underline" is a marker being drawn: that is what a recording is called.
  if (sound.family === 'writing') return `${label.split(' ')[0]} writing`;
  return label;
}

/** The choosing request for one BHYND sound, as pickRequestMoment reads it. */
export function kindPickRequest(sound) {
  if (!sound?.id) return null;
  return { key: kindPickKey(sound.id), kind: true, soundId: sound.id, type: sound.label || sound.id, wanted: kindWording(sound), line: sound.use || '' };
}

/**
 * What an automatic sound that names BHYND sound `soundId` plays, given the
 * source and its picks: { play: 'bhynd' } (the sound itself), { play: 'free',
 * pick }, or { play: 'silent' }. `missing` is true when no choice has been made
 * for it yet (ask for one): with the free library alone it is silent until
 * then, with both it is BHYND's sound meanwhile.
 */
export function resolveKindSound(soundId, source, picks) {
  if (source !== 'free' && source !== 'both') return { play: 'bhynd', missing: false };
  const pick = picks?.[kindPickKey(soundId)];
  if (!pick) return { play: source === 'free' ? 'silent' : 'bhynd', missing: true };
  if (pick.kind === 'free' && typeof pick.soundId === 'string' && pick.soundId) return { play: 'free', pick, missing: false };
  if (pick.kind === 'bhynd' && source === 'both') return { play: 'bhynd', missing: false };
  return { play: source === 'free' ? 'silent' : 'bhynd', missing: false };
}

// ── THE APP-WIDE DEFAULT (V2.9.58) ──────────────────────────────────────────
/** Where this browser keeps the source new projects start with. */
export const DEFAULT_SOUND_SOURCE_STORAGE_KEY = 'bhynd-default-sound-source';
