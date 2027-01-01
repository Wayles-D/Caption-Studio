/**
 * MATCHING A SOUND TO WHAT IS SAID (V2.9.56).
 *
 * The analysis model says, in plain words, what each moment should sound like
 * ("cash register opening"). This searches EVERY sound in the library for the
 * few that are closest, by what each one is described as being, and writes
 * those out in full — what it is, how long, how it may be used — for the
 * model to choose between. It chooses from eight it has read about instead of
 * naming one from four hundred it has only seen the ids of, and the whole
 * library is in reach without its ~400 descriptions ever being sent (the
 * account's limit is 8,000 tokens a minute).
 *
 * Pure: no network, no DOM.
 */
import { SOUND_REGISTRY, isKnownSoundId, getSoundDefinition } from './soundRegistry.js';
import { resolveCategorySound } from './soundProfiles.js';

/** Candidates offered per moment. */
export const SHORTLIST_SIZE = 7;

/** Pops are never chosen automatically (see withoutAutomaticPops); by hand they are all still there. */
const isPop = (s) => s.id === 'pop' || s.family === 'pop';

const PLAIN = new Set(('a an and are as at be by for from in into is it its of on one or out over the to up with without that this then than very sound sounds effect noise audio soft short quick light small '
  + 'something someone being').split(' '));

// Words people use for the same noise. Each line is one meaning.
const SAME = [
  ['money', 'cash', 'price', 'dollar', 'pay', 'payment', 'sale', 'sales', 'revenue', 'profit', 'coin', 'register', 'income'],
  ['camera', 'photo', 'photograph', 'picture', 'shutter', 'snapshot'],
  ['type', 'keyboard', 'keystroke', 'key'],
  ['write', 'pen', 'pencil', 'draw', 'scribble', 'sketch', 'marker'],
  ['message', 'text', 'notification', 'notify', 'alert', 'chat', 'dm'],
  ['phone', 'call', 'ring', 'ringtone'],
  ['win', 'success', 'correct', 'achievement', 'complete', 'done', 'reward', 'victory'],
  ['fail', 'wrong', 'error', 'mistake', 'lose', 'buzzer'],
  ['clock', 'time', 'deadline', 'countdown', 'timer', 'tick'],
  ['whoosh', 'swoosh', 'swish', 'swipe', 'wind'],
  ['boom', 'explosion', 'impact', 'hit', 'thud', 'punch', 'slam'],
  ['paper', 'page', 'document', 'sheet', 'book'],
  ['robot', 'ai', 'digital', 'computer', 'software', 'tech', 'app'],
  ['electric', 'electricity', 'power', 'spark', 'zap'],
  ['light', 'lamp', 'switch', 'bulb'],
  ['laugh', 'funny', 'comedy', 'joke'],
  ['magic', 'sparkle', 'shimmer', 'twinkle', 'glitter'],
  ['glitch', 'broken', 'corrupt', 'static'],
  ['mouse', 'click', 'cursor'],
  ['door', 'open', 'unlock', 'lock', 'key'],
  ['rewind', 'back', 'reverse'],
  ['riser', 'build', 'rise', 'tension', 'suspense']
];
const SAME_AS = new Map();
SAME.forEach((line) => line.forEach((w) => SAME_AS.set(w, new Set([...(SAME_AS.get(w) || []), ...line]))));

/** "typing" -> "type", "coins" -> "coin": enough for words to meet. */
function stem(w) {
  let s = w;
  if (s.length > 5 && s.endsWith('ing')) {
    s = s.slice(0, -3);
    if (/(.)\1$/.test(s) && !/(ll|ss|zz)$/.test(s)) s = s.slice(0, -1);
  } else if (s.length > 4 && s.endsWith('ies')) s = `${s.slice(0, -3)}y`;
  else if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  if (s.length > 3 && s.endsWith('e')) s = s.slice(0, -1);
  return s;
}
const SAME_STEMS = new Map([...SAME_AS].map(([w, set]) => [stem(w), new Set([...set].map(stem))]));

export function soundTerms(text) {
  return [...new Set(String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !PLAIN.has(w)).map(stem))];
}

/** Every sound's words, weighted by where they stand: what it IS counts over when to use it. */
let index = null;
function soundIndex() {
  if (index) return index;
  const rows = Object.values(SOUND_REGISTRY).filter((s) => !isPop(s)).map((sound) => {
    const weights = new Map();
    const add = (text, weight) => soundTerms(text).forEach((t) => weights.set(t, Math.max(weights.get(t) || 0, weight)));
    const [is, when = ''] = String(sound.use || '').split(';');
    add(when, 1);
    add(is, 2);
    add((sound.tags || []).join(' '), 2);
    add(`${sound.label} ${sound.id}`, 3);
    return { sound, weights };
  });
  const count = new Map();
  rows.forEach(({ weights }) => weights.forEach((_, t) => count.set(t, (count.get(t) || 0) + 1)));
  // A word forty sounds share says little; one only two have says nearly all.
  index = { rows, rarity: (t) => Math.log(1 + rows.length / (count.get(t) || rows.length)) };
  return index;
}

/** Whether a sound may repeat on several words in a row. */
export const fitsRun = (sound) => sound.usage === 'word' || (!sound.pack && sound.duration <= 0.25);

/**
 * Sounds closest to `wanted`, best first: `[{ sound, score }]`. `spoken` (the
 * words said) only nudges: the description is what was asked for.
 */
export function searchSounds(wanted, { spoken = '', run = false, limit = SHORTLIST_SIZE } = {}) {
  const { rows, rarity } = soundIndex();
  const asked = new Map();
  soundTerms(spoken).forEach((t) => asked.set(t, 0.35));
  soundTerms(wanted).forEach((t) => asked.set(t, 1));
  if (!asked.size) return [];
  return rows
    .filter(({ sound }) => !run || fitsRun(sound))
    .map(({ sound, weights }) => {
      let score = 0;
      asked.forEach((importance, t) => {
        let best = weights.has(t) ? weights.get(t) * rarity(t) : 0;
        SAME_STEMS.get(t)?.forEach((other) => {
          if (other !== t && weights.has(other)) best = Math.max(best, 0.5 * weights.get(other) * rarity(other));
        });
        score += importance * best;
      });
      return { sound, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || (a.sound.duration || 0) - (b.sound.duration || 0))
    .slice(0, limit);
}

/** How a sound is written out for the model: what it is, in full. */
export function describeSound(sound) {
  const length = sound.duration > 0 ? `${sound.duration < 1 ? sound.duration.toFixed(2) : sound.duration.toFixed(1)}s` : '';
  return `${sound.id} | ${sound.label}, ${length}: ${sound.use}`;
}

/**
 * What the model chooses between for one moment: the closest sounds, plus the
 * plain accents of its style, so "nothing literal fits" still has a good answer.
 */
export function shortlistSounds(event, limit = SHORTLIST_SIZE) {
  const run = (event.words?.length || 1) > 1;
  const spoken = (event.words || []).map((w) => w.word).join(' ') || event.word || '';
  const plain = resolveCategorySound(event.soundCategory, { run });
  const found = searchSounds(event.soundWanted, { spoken, run, limit }).map(({ sound }) => sound.id);
  const ids = found.slice(0, plain ? limit - 1 : limit);
  if (plain && !ids.includes(plain)) ids.push(plain);
  return ids.filter(isKnownSoundId).map(getSoundDefinition);
}
