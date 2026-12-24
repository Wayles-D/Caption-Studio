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
  { id: 'free', label: 'Free library', hint: 'Only real recordings from the free library. A moment nothing there fits stays silent.' },
  { id: 'both', label: 'Both', hint: 'Whichever fits each moment best, from BHYND or the free library.' }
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
  const spoken = clean(raw.spoken, 120);
  return {
    key,
    list,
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
