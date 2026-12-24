/**
 * CHOOSING AUTOMATIC SOUNDS FROM THE FREE LIBRARY, ALONE OR WITH BHYND'S
 * (V2.9.57; the rules in shared/soundSource.js).
 *
 * The same two steps as BHYND's own choice (keywordAnalysisService.js
 * chooseSounds): search for what each moment should sound like, then one small
 * request in which the model compares the few found, described in full, and
 * takes one or none. Here the search is the free library's (with the server's
 * key, answers remembered for a day), and with 'both' BHYND's closest sounds
 * are offered beside them.
 *
 * Only the moments that are going to be placed are sent, so one request is
 * small: at most 13 moments of six sounds each.
 */
import { pickRequestMoment, MAX_PICK_MOMENTS } from '../../shared/soundSource.js';
import { shortlistSounds, describeSound } from '../../shared/soundMatch.js';
import { findFreeSounds } from '../controllers/freeSoundController.js';
import { askAnalysisModel } from './keywordAnalysisService.js';
import { isKnownSoundId, getSoundDefinition } from '../../shared/soundRegistry.js';

/** Sounds offered per moment, from each library. */
const OFFER = { free: { free: 6, bhynd: 0 }, both: { free: 3, bhynd: 3 } };
/** Longer than this is rarely an accent; kept only when nothing shorter was found. */
const ACCENT_MAX_SECONDS = 6;
const LIST_BEAT_MAX_SECONDS = 1.5;
/** A stand-in for one of BHYND's own sounds (V2.9.58) plays again and again: short, or cut short. */
const KIND_MAX_SECONDS = 2;
/** Searches at once: the free library is a public service. */
const SEARCHES_AT_ONCE = 4;

const CHOOSING = {
  name: 'sound_source_choice',
  schema: () => ({
    type: 'object',
    additionalProperties: false,
    required: ['choices'],
    properties: {
      choices: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['moment', 'sound', 'fit'],
          properties: { moment: { type: 'integer' }, sound: { type: 'string' }, fit: { type: 'string', enum: ['exact', 'suits', 'none'] } }
        }
      }
    }
  }),
  prompt: () => `You are the sound designer on a short-form video. For each numbered moment you get the line being spoken, with the words that will carry the sound in [brackets], the sound the editor asked for, and a few sounds to choose from: "id | name, length: what it is".
Sounds whose id starts with "free-" are real recordings from an online library, described only by their title and the tags their uploader gave them. Titles can be file names, and tags can be vague or wrong: take one only when its title or tags clearly say it IS the sound asked for. Every sound is cut to a short accent and levelled, so length matters less than what it is.
Choose the ONE sound a viewer would find right for that line.
- Judge by what the line MEANS and what each sound IS, not by shared words. "Time is money" can take a cash sound; "in the meantime" cannot take a clock.
- A sound must work UNDER speech: when two fit, take the drier, cleaner one. No music, speech, ambience or a long scene.
- A recording of a real thing happening (a gun, an animal, a vehicle, an alarm, a person) only when the line is about that thing. Asked for "a cinematic hit" on a line about something else, a gunshot is "none", not "exact".
- A moment called "SOUND FOR EVERY ..." stands in for one of BHYND's own sounds (described there) wherever BHYND plays it: on caption words as they appear, as list cards land, at a flash between shots. It plays many times under speech, so take the one closest to that description: short, clean and dry. A "suits" answer is fine when it has the same character.
- A moment called "LIST BEATS" is one sound played on every item of every list in the video: it must be very short, light and dry, like a click or a tick.
- "fit": "exact" when the sound is the thing the line is about, "suits" when it is a good accent for it, "none" when none of them is right. "none" is a good answer: a wrong sound is worse than none.
- Copy the id exactly. For "none", give the closest id anyway.
Respond with ONLY JSON: {"choices":[{"moment":<int>,"sound":"<id>","fit":"exact|suits|none"}]}`
};

/** BHYND's own options for a stand-in: the sound it stands in for, then the closest to what was asked. */
function kindOptions(m, count) {
  const own = isKnownSoundId(m.soundId) ? [getSoundDefinition(m.soundId)] : [];
  const close = shortlistSounds({ soundWanted: m.wanted, soundCategory: null, words: [] }, count + 1).filter((s) => s.id !== m.soundId);
  return [...own, ...close].slice(0, count).map((s) => ({ id: s.id, soundId: s.id, text: describeSound(s) }));
}

const seconds = (s) => (Number.isFinite(s) ? (s < 1 ? `${s.toFixed(2)}s` : `${s.toFixed(1)}s`) : 'length unknown');

/** Enough found to choose between; fewer, and a shorter wording is tried too. */
const ENOUGH_FOUND = 3;
/** The most searches one moment may make. */
const MOST_SEARCHES = 4;

/**
 * The wordings a moment is searched by, the asked-for one first. The free
 * library wants every word to match, so "sharp cinematic hit" finds nothing
 * where "cinematic hit" finds plenty. Shorter runs of the same words, longest
 * first, and those that keep the LAST word before the others: in "sharp
 * cinematic hit" the sound is the hit, and "sharp cinematic" finds piano
 * chords and drones.
 */
export function wordingsFor(wanted) {
  const words = String(wanted || '').toLowerCase().split(/\s+/).filter(Boolean);
  const runs = [];
  for (let length = words.length; length >= 1; length--) {
    for (let from = 0; from + length <= words.length; from++) {
      const wording = words.slice(from, from + length).join(' ');
      // A single word that names no sound is no search at all.
      if (length === 1 && wording.length < 3) continue;
      runs.push({ wording, length, last: from + length === words.length });
    }
  }
  const [first, ...rest] = runs;
  const ordered = first ? [first, ...rest.filter((r) => r.last), ...rest.filter((r) => !r.last)] : [];
  return [...new Set(ordered.map((r) => r.wording))].slice(0, MOST_SEARCHES);
}

/** What the free library has for a moment: its own wording first, shorter ones while too little is found. */
async function searchWidely(wanted, search) {
  const found = [];
  let firstError = null;
  for (const wording of wordingsFor(wanted)) {
    try {
      for (const sound of await search(wording)) if (!found.some((s) => s.file === sound.file)) found.push(sound);
    } catch (err) {
      // No key or no searches left: every other wording would fail the same way.
      if (err.code === 'no_key' || err.code === 'rate_limited') throw err;
      firstError = firstError || err;
    }
    if (found.length >= ENOUGH_FOUND) break;
  }
  if (!found.length && firstError) throw firstError;
  return found;
}

function freeOptions(found, count, maxSeconds) {
  const short = found.filter((s) => !(s.seconds > maxSeconds));
  return (short.length >= Math.min(2, found.length) ? short : found).slice(0, count);
}

/** Runs `job` over `items`, a few at once, in order. */
async function inTurns(items, job) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(SEARCHES_AT_ONCE, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await job(items[i]);
    }
  }));
  return out;
}

/**
 * `{ picks: [{ key, kind: 'free', sound } | { key, kind: 'bhynd', soundId } | { key, kind: 'none' }] }`
 * for `rawMoments` (shared/soundSource.js pickRequestMoment). Throws an Error
 * with a `code` when it cannot choose at all: 'no_key', 'not_configured',
 * 'rate_limited', 'failed'.
 */
export async function chooseFromSource(source, rawMoments, { search = findFreeSounds, ask = askAnalysisModel } = {}) {
  const offer = OFFER[source];
  if (!offer) throw Object.assign(new Error('Unknown sound source.'), { code: 'bad_request' });
  const moments = (Array.isArray(rawMoments) ? rawMoments : []).map(pickRequestMoment).filter(Boolean).slice(0, MAX_PICK_MOMENTS);
  if (!moments.length) return { picks: [] };

  let noKey = null;
  const offered = await inTurns(moments, async (m) => {
    let found = [];
    try {
      found = await searchWidely(m.wanted || m.spoken, search);
    } catch (err) {
      if (err.code === 'no_key' || err.code === 'rate_limited') noKey = noKey || err;
      else console.warn(`[SoundChoice] Free search for "${m.wanted}" failed: ${err.message}`);
    }
    const free = freeOptions(found, offer.free, m.list ? LIST_BEAT_MAX_SECONDS : m.kind ? KIND_MAX_SECONDS : ACCENT_MAX_SECONDS)
      .map((s, i) => ({ id: `free-${i + 1}`, sound: s, text: `free-${i + 1} | ${s.name}, ${seconds(s.seconds)}: a free recording${s.tags?.length ? `; tagged ${s.tags.join(', ')}` : ''}` }));
    const bhynd = !offer.bhynd || m.list ? []
      // With both, a stand-in may simply be the BHYND sound it stands in for, or one close to it.
      : m.kind ? kindOptions(m, offer.bhynd)
      : shortlistSounds({ soundWanted: m.wanted, soundCategory: m.category || null, words: m.spoken.split(' ').filter(Boolean).slice(0, m.run ? 6 : 1).map((word) => ({ word })) }, offer.bhynd)
        .map((s) => ({ id: s.id, soundId: s.id, text: describeSound(s) }));
    return [...bhynd, ...free];
  });
  // The free library cannot be searched at all: with it alone, say so, rather
  // than choosing from nothing and leaving every moment silent. With both,
  // BHYND's sounds are still there to choose from.
  if (noKey && source === 'free' && offered.every((o) => !o.some((x) => x.sound))) throw noKey;

  const open = moments.map((m, i) => ({ m, options: offered[i] })).filter(({ options }) => options.length);
  const picks = new Map(moments.map((m) => [m.key, { key: m.key, kind: 'none' }]));
  if (open.length) {
    const text = open.map(({ m, options }, i) => [
      m.kind
        ? `${i}. SOUND FOR EVERY "${m.type}": ${m.line || m.wanted} (asked for: ${m.wanted})`
        : m.list
        ? `${i}. LIST BEATS: every item of the lists in this video, such as "${m.line}" (asked for: ${m.wanted})`
        : `${i}. "${m.line}" (${m.type.replace(/_/g, ' ') || 'accent'}; asked for: ${m.wanted || 'an accent'})`,
      ...options.map((o) => `   ${o.text}`)
    ].join('\n')).join('\n');
    const answer = await ask(text, CHOOSING);
    const seen = new Set();
    for (const choice of Array.isArray(answer?.choices) ? answer.choices : []) {
      const moment = open[Number(choice?.moment)];
      if (!moment || seen.has(moment.m.key)) continue;
      seen.add(moment.m.key);
      if (choice.fit === 'none') continue;
      // Only a sound it was offered for THIS moment: never one it made up.
      const option = moment.options.find((o) => o.id === choice.sound);
      if (option?.sound) picks.set(moment.m.key, { key: moment.m.key, kind: 'free', sound: option.sound });
      else if (option?.soundId) picks.set(moment.m.key, { key: moment.m.key, kind: 'bhynd', soundId: option.soundId });
    }
  }
  return { picks: [...picks.values()] };
}
