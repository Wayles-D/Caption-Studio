/**
 * TEXT MOTION STYLES (V2.6.0) — the kinetic-type looks creators make in After
 * Effects, as ready-made bundles of this engine's motions, timed by the words
 * themselves. One choice (the Motion tool) animates every caption: no
 * keyframes, no lining motion up with the voice by hand — the transcript
 * already knows when each word is said.
 *
 * A style says, for a caption's words:
 *
 *   word      the entrance every word makes ({ preset, duration, easing,
 *             intensity } — ./presets.js, ./easing.js), when it is said
 *   keyword   what a KEYWORD does instead or as well: its own `entrance`,
 *             and/or an `emphasis` played as it is said (a punch, a flash)
 *   early     'all' | 'keywords' — those words are on screen, faint
 *             (GHOST_OPACITY), from the moment the caption appears, and
 *             brighten when said ("software" seen before "It's a")
 *   stagger   words enter one after another from the caption's start (a
 *             cascade) instead of when each is said: seconds per word, or
 *             (V2.9.31) { each, from: 'start'|'end'|'center'|'edges'|
 *             'random', ease } — GSAP's stagger, ./stagger.js
 *   letters   LETTER BY LETTER (V2.6.1): each letter of a word makes this
 *             entrance ({ preset, duration, easing, intensity }), one after
 *             another across the time the word is said — or, with preset
 *             'scramble', the word decodes from random characters, left to
 *             right (evaluateTextMotionLetters)
 *
 * Everything here is plain data run through the same evaluator as every
 * other motion (./motion.js), so the preview and the export agree by
 * construction, and a style can be put on any object that has words.
 */
import { IDENTITY_DELTA, HIDDEN_DELTA, GHOST_OPACITY } from './presets.js';
import { normalizeMotion, evaluateMotion, combineMotionDeltas, resolveMotionWindow, motionActiveSpan } from './motion.js';
import { staggerDelay } from './stagger.js';

const STYLES = [
  {
    id: 'none', label: 'None',
    description: 'Words appear with the caption, no motion.'
  },
  {
    id: 'pop', label: 'Pop',
    description: 'Each word pops in as it is said; keywords punch.',
    word: { preset: 'pop-in', duration: 0.3, easing: 'back-out' },
    // Gentle: it lands on top of the pop's own overshoot, and a bigger
    // punch runs into the words beside it.
    keyword: { emphasis: { preset: 'punch', duration: 0.35, easing: 'linear', intensity: 0.5 } }
  },
  {
    id: 'rise', label: 'Rise',
    description: 'Words lift gently into place as they are said.',
    word: { preset: 'rise', duration: 0.3, easing: 'ease-out' }
  },
  {
    id: 'focus', label: 'Focus',
    description: 'Words come into focus from a soft blur.',
    word: { preset: 'blur-in', duration: 0.35, easing: 'ease-out' }
  },
  {
    id: 'keyword-punch', label: 'Keyword Punch',
    description: 'The caption stays still; keywords hit bigger as they are said.',
    keyword: { emphasis: { preset: 'punch', duration: 0.4, easing: 'linear', intensity: 0.8 } }
  },
  {
    id: 'keyword-preview', label: 'Keyword First',
    description: 'Keywords show early, faint, then flash when said; other words rise in.',
    word: { preset: 'rise', duration: 0.3, easing: 'ease-out' },
    keyword: { emphasis: { preset: 'flash', duration: 0.5, easing: 'linear' } },
    early: 'keywords'
  },
  {
    id: 'light-up', label: 'Light Up',
    description: 'The whole caption waits, faint; each word lights up as it is said.',
    keyword: { emphasis: { preset: 'punch', duration: 0.35, easing: 'linear' } },
    early: 'all'
  },
  {
    id: 'cascade', label: 'Cascade',
    description: 'The caption arrives word after word in a quick wave.',
    word: { preset: 'rise', duration: 0.4, easing: 'back-out', intensity: 1.2 },
    stagger: 0.07
  },
  {
    id: 'drop', label: 'Drop',
    description: 'Words drop in from above and bounce to rest.',
    word: { preset: 'drop-in', duration: 0.5, easing: 'spring' }
  },
  // Motion engine V2 (V2.9.31): staggers from any origin, springs and elastics.
  {
    id: 'center-out', label: 'Center Out',
    description: 'The caption opens from its middle word outwards.',
    word: { preset: 'zoom-in', duration: 0.4, easing: 'back-out', intensity: 0.8 },
    stagger: { each: 0.06, from: 'center' }
  },
  {
    id: 'random-pop', label: 'Random Pop',
    description: 'Words pop in in a playful, scattered order.',
    word: { preset: 'pop-in', duration: 0.45, easing: 'spring-bouncy' },
    stagger: { each: 0.06, from: 'random' }
  },
  {
    id: 'slam', label: 'Slam',
    description: 'Each word slams down from big as it is said; keywords shake the line.',
    word: { preset: 'zoom-out-in', duration: 0.28, easing: 'expo-out', intensity: 0.6 },
    keyword: { emphasis: { preset: 'shake-x', duration: 0.35, easing: 'linear', intensity: 0.8 } }
  },
  {
    id: 'elastic', label: 'Elastic',
    description: 'Words stretch in and snap to size on a springy band.',
    word: { preset: 'stretch-in', duration: 0.6, easing: 'elastic-out' }
  },
  {
    id: 'whip', label: 'Whip',
    description: 'Words whip in from the side, one after another.',
    word: { preset: 'whip-left', duration: 0.35, easing: 'expo-out' },
    stagger: { each: 0.05, from: 'start' }
  },
  {
    id: 'shoot', label: 'Shoot Up',
    description: 'Words are shot up from below as they are said, fast, then settle softly.',
    word: { preset: 'shoot-up', duration: 0.55, easing: 'expo-out' }
  },
  {
    id: 'jelly', label: 'Jelly',
    description: 'Words land with a squash and a wobble as they are said.',
    word: { preset: 'squash-in', duration: 0.55, easing: 'linear', intensity: 0.7 }
  },
  // LETTER BY LETTER (V2.6.1).
  {
    id: 'type-on', label: 'Type On',
    description: 'Letters type on one by one as each word is said.',
    letters: { preset: 'fade', duration: 0.02, easing: 'linear' }
  },
  {
    id: 'letter-cascade', label: 'Letter Cascade',
    description: 'Letters rise into place one after another.',
    letters: { preset: 'rise', duration: 0.3, easing: 'back-out', intensity: 1.2 }
  },
  {
    id: 'letter-pop', label: 'Letter Pop',
    description: 'Letters pop in one by one with a little bounce.',
    letters: { preset: 'pop-in', duration: 0.24, easing: 'back-out' }
  },
  {
    id: 'bounce', label: 'Bounce',
    description: 'Letters drop in and bounce, one after another.',
    letters: { preset: 'drop-in', duration: 0.45, easing: 'spring', intensity: 0.8 }
  },
  {
    id: 'soft-type', label: 'Soft Type',
    description: 'Letters come into focus one after another.',
    letters: { preset: 'blur-in', duration: 0.3, easing: 'ease-out' }
  },
  {
    id: 'decode', label: 'Decode',
    description: 'Each word scrambles, then locks into place letter by letter.',
    letters: { preset: 'scramble' }
  }
];

const BY_ID = new Map(STYLES.map((s) => [s.id, s]));

/** The styles, in gallery order: { id, label, description, group: 'word' | 'letter' }. */
export const TEXT_MOTION_STYLES = STYLES.map(({ id, label, description, letters }) => ({ id, label, description, group: letters ? 'letter' : 'word' }));

export function getTextMotionStyle(id) {
  const style = BY_ID.get(id);
  return style && style.id !== 'none' ? style : null;
}

export function isTextMotionStyle(id) {
  return BY_ID.has(id);
}

/** Whether a style keeps this word on screen (faint) before it is said. */
export function textMotionShowsEarly(styleId, word) {
  const style = getTextMotionStyle(styleId);
  if (!style?.early || !word) return false;
  return style.early === 'all' || (style.early === 'keywords' && !!word.isKeyword);
}

/**
 * One word's motions, each with the span it is timed from:
 *  - its entrance: when it is said — or, in a cascade, `stagger` after the
 *    word before it from the caption's start; a word shown early brightens;
 *  - a keyword's emphasis: always when it is said.
 */
function wordPlan(style, word, index, phrase) {
  const keyword = !!word.isKeyword;
  const said = { start: word.start, end: word.end };
  const early = textMotionShowsEarly(style.id, word);
  const entranceSpec = early
    ? { preset: 'brighten', duration: 0.25, easing: 'ease-out' }
    : (keyword && style.keyword?.entrance) || style.word;
  const entranceFrom = style.stagger && !early
    ? { start: phrase.start + staggerDelay(index, phrase.words?.length || 1, style.stagger), end: phrase.end }
    : said;
  const plan = [];
  const entrance = normalizeMotion(entranceSpec);
  if (entrance) plan.push({ motion: entrance, own: entranceFrom });
  const emphasis = keyword ? normalizeMotion(style.keyword?.emphasis) : null;
  if (emphasis) plan.push({ motion: emphasis, own: said });
  return { plan, early, said };
}

/**
 * How a style moves word `index` of `phrase` at `time`, as one motion delta
 * (IDENTITY_DELTA when the style leaves it alone). A word shown early is
 * faint until it is said, rather than hidden.
 */
export function evaluateTextMotion(styleId, word, index, phrase, time) {
  const style = getTextMotionStyle(styleId);
  if (!style || !word || !phrase) return IDENTITY_DELTA;
  const { plan, early, said } = wordPlan(style, word, index, phrase);
  if (early && time < said.start) return { ...IDENTITY_DELTA, opacity: GHOST_OPACITY };
  return plan.reduce(
    (d, { motion, own }) => combineMotionDeltas(d, evaluateMotion(motion, time, resolveMotionWindow(motion, own, phrase))),
    IDENTITY_DELTA
  );
}

/**
 * Where a style is moving any of a caption's words — what the exporter samples
 * densely. `onlyIndex`: one word's alone (a word with motion of its own, V2.9.18).
 */
export function textMotionActiveSpans(styleId, phrase, onlyIndex = null) {
  const style = getTextMotionStyle(styleId);
  if (!style || !phrase?.words?.length) return [];
  const spans = [];
  phrase.words.forEach((word, index) => {
    if (onlyIndex != null && index !== onlyIndex) return;
    if (style.letters) spans.push(...letterSpans(style, word));
    wordPlan(style, word, index, phrase).plan.forEach(({ motion, own }) => {
      const span = motionActiveSpan(motion, resolveMotionWindow(motion, own, phrase));
      if (span && span.end > span.start) spans.push(span);
    });
  });
  return spans;
}

// --- Letter by letter (V2.6.1) ------------------------------------------------------

/** Whether a style moves letters (the renderer then draws a moving word letter by letter). */
export function textMotionHasLetters(styleId) {
  return !!getTextMotionStyle(styleId)?.letters;
}

// Letters start one after another across most of the time the word is said,
// never slower than this apart (a long word types fast) nor faster.
const LETTER_STAGGER = { share: 0.8, min: 0.012, max: 0.06 };
// Decode: how long every letter scrambles before the first one locks, and
// how often the random characters change.
const SCRAMBLE = { lead: 0.12, changesPerSecond: 20 };
const SCRAMBLE_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ#%&@$';
const SCRAMBLE_LOWER = 'abcdefghjkmnpqrstuvwxyz#%&@$';
const SCRAMBLE_DIGITS = '0123456789';

/** A random-looking character for letter `i` at `time` — the same every time, so the export matches the preview. */
function scrambled(char, i, time) {
  const set = /[0-9]/.test(char) ? SCRAMBLE_DIGITS : char === char.toLowerCase() && char !== char.toUpperCase() ? SCRAMBLE_LOWER : SCRAMBLE_UPPER;
  const step = Math.floor(time * SCRAMBLE.changesPerSecond);
  const h = Math.abs(Math.sin((i + 1) * 12.9898 + step * 78.233) * 43758.5453);
  return set[Math.floor((h - Math.floor(h)) * set.length)];
}

/** When each letter of a word of `count` letters starts, from the word's own time. */
function letterTimes(word, count) {
  const span = Math.max(0.05, (word.end ?? word.start) - word.start);
  const stagger = count > 1 ? Math.min(LETTER_STAGGER.max, Math.max(LETTER_STAGGER.min, (span * LETTER_STAGGER.share) / count)) : 0;
  return { stagger, startOf: (i) => word.start + i * stagger };
}

/**
 * A word, letter by letter, at `time` — for a style with `letters`. `text`
 * is the word as DRAWN (its case applied). Returns null for a style without
 * letters; { active: false } when the word is at rest (drawn whole, as
 * always); else { active: true, letters: [{ delta, glyph }] }, one per
 * character, each delta in font sizes around the letter's own centre.
 */
export function evaluateTextMotionLetters(styleId, word, index, phrase, time, text) {
  const spec = getTextMotionStyle(styleId)?.letters;
  if (!spec || !word || !text) return null;
  const chars = Array.from(text);
  const { stagger, startOf } = letterTimes(word, chars.length);
  if (spec.preset === 'scramble') {
    const settleOf = (i) => word.start + SCRAMBLE.lead + i * stagger;
    if (time >= settleOf(chars.length - 1)) return { active: false };
    return {
      active: true,
      letters: chars.map((char, i) => ({
        delta: time < word.start ? HIDDEN_DELTA : IDENTITY_DELTA,
        glyph: time < settleOf(i) && /[\p{L}\p{N}]/u.test(char) ? scrambled(char, i, time) : char
      }))
    };
  }
  const motion = normalizeMotion(spec);
  if (!motion) return null;
  if (time >= startOf(chars.length - 1) + motion.duration) return { active: false };
  return {
    active: true,
    letters: chars.map((char, i) => ({
      delta: evaluateMotion(motion, time, { start: startOf(i), end: phrase?.end ?? Infinity }),
      glyph: char
    }))
  };
}

/** Where a letter style is moving a word — added to what the exporter samples densely. */
function letterSpans(style, word) {
  const count = Math.max(1, Array.from(word.word ?? word.text ?? '').length);
  const { stagger } = letterTimes(word, count);
  const length = style.letters.preset === 'scramble'
    ? SCRAMBLE.lead + (count - 1) * stagger
    : (count - 1) * stagger + (normalizeMotion(style.letters)?.duration ?? 0);
  return length > 0 ? [{ start: word.start, end: word.start + length }] : [];
}

// --- Exits and loops (V2.6.2) ---------------------------------------------------------
//
// Chosen apart from the entrance style (the Motion tool's Exit and While on
// screen groups), so any entrance combines with any exit and any loop. An
// exit plays over the caption's last moments, ending as it ends; a loop runs
// while it is on screen, each word a little behind the one before (a wave).

const EXITS = [
  { id: 'none', label: 'None', description: 'Words go with the caption.' },
  { id: 'fade-out', label: 'Fade Out', description: 'The caption fades away as it ends.', motion: { preset: 'fade-out', duration: 0.25, easing: 'ease-in' } },
  { id: 'sink', label: 'Sink', description: 'Words drop a little and fade.', motion: { preset: 'sink', duration: 0.3, easing: 'ease-in' } },
  { id: 'fly-up', label: 'Fly Up', description: 'Words lift away one after another.', motion: { preset: 'fly-up', duration: 0.35, easing: 'ease-in' }, stagger: 0.05 },
  { id: 'shrink', label: 'Shrink', description: 'The caption shrinks away.', motion: { preset: 'shrink', duration: 0.25, easing: 'ease-in' } },
  { id: 'blur-out', label: 'Blur Out', description: 'Words go soft and dissolve.', motion: { preset: 'blur-out', duration: 0.3, easing: 'ease-in' } },
  { id: 'zoom-out', label: 'Zoom Out', description: 'The caption shrinks away into the distance.', motion: { preset: 'zoom-out', duration: 0.3, easing: 'expo-in' } },
  { id: 'drop-away', label: 'Drop Away', description: 'Words fall away one after another.', motion: { preset: 'slide-out-down', duration: 0.35, easing: 'back-in', intensity: 0.8 }, stagger: 0.04 },
  { id: 'blink-out', label: 'Blink Out', description: 'The caption blinks twice and is gone.', motion: { preset: 'blink-out', duration: 0.16, easing: 'linear' } },
  { id: 'whip-out', label: 'Whip Out', description: 'Words whip away to the side.', motion: { preset: 'whip-out', duration: 0.3, easing: 'expo-in' }, stagger: 0.03 }
];

const LOOPS = [
  { id: 'none', label: 'None', description: 'Words keep still once they are in.' },
  { id: 'float', label: 'Float', description: 'Words drift gently up and down, in a wave.', motion: { preset: 'float', duration: 1.8 }, wave: 0.12 },
  { id: 'pulse', label: 'Pulse', description: 'The caption breathes, softly growing and settling.', motion: { preset: 'pulse', duration: 1.3 } },
  { id: 'sway', label: 'Sway', description: 'Words rock gently from side to side.', motion: { preset: 'sway', duration: 2.2 }, wave: 0.18 },
  { id: 'shake', label: 'Shake', description: 'A nervous jitter — for tension or excitement.', motion: { preset: 'shake', duration: 0.7 }, wave: 0.3 },
  { id: 'wiggle', label: 'Wiggle', description: 'Each word drifts on its own, restless and organic.', motion: { preset: 'wiggle', duration: 1.2, intensity: 0.8 }, wave: 0.37 },
  { id: 'bob', label: 'Bob', description: 'Words bounce on the spot, in a wave.', motion: { preset: 'bob', duration: 0.9 }, wave: 0.15 },
  { id: 'breathe', label: 'Breathe', description: 'The caption slowly swells and softens.', motion: { preset: 'breathe', duration: 2.6 } },
  { id: 'jiggle', label: 'Jiggle', description: 'Words squash and stretch, soft and springy.', motion: { preset: 'jelly-loop', duration: 1.1 }, wave: 0.2 }
];

const pick = (list) => list.map(({ id, label, description }) => ({ id, label, description }));
export const TEXT_MOTION_EXITS = pick(EXITS);
export const TEXT_MOTION_LOOPS = pick(LOOPS);
const EXIT_BY_ID = new Map(EXITS.map((e) => [e.id, e]));
const LOOP_BY_ID = new Map(LOOPS.map((l) => [l.id, l]));

/** Word `index`'s exit and loop, each with the window it runs in. */
function extrasPlan(exitId, loopId, word, index, phrase) {
  const plan = [];
  const exit = EXIT_BY_ID.get(exitId);
  const exitMotion = exit && normalizeMotion(exit.motion);
  if (exitMotion) {
    // With a stagger the first word leaves first and the last ends with the caption.
    const last = (phrase.words?.length || 1) - 1;
    const end = phrase.end - (exit.stagger || 0) * (last - index);
    plan.push({ motion: exitMotion, window: { start: Math.min(word.start, end), end } });
  }
  const loop = LOOP_BY_ID.get(loopId);
  const loopMotion = loop && normalizeMotion({ ...loop.motion, phase: (loop.wave || 0) * index });
  if (loopMotion) plan.push({ motion: loopMotion, window: { start: phrase.start, end: phrase.end } });
  return plan;
}

/** Whether a params bag has any text motion at all (a style, an exit or a loop). */
export function hasTextMotion(params) {
  return [params?.textMotion, params?.textMotionExit, params?.textMotionLoop].some((id) => id && id !== 'none');
}

/** A word's exit and loop at `time`, as one delta (IDENTITY_DELTA when neither is chosen). */
export function evaluateTextMotionExtras(exitId, loopId, word, index, phrase, time) {
  if (!word || !phrase) return IDENTITY_DELTA;
  return extrasPlan(exitId, loopId, word, index, phrase).reduce(
    (d, { motion, window }) => combineMotionDeltas(d, evaluateMotion(motion, time, window)),
    IDENTITY_DELTA
  );
}

/** Where a caption's exit and loop are moving it — added to what the exporter samples densely (`onlyIndex`: one word's). */
export function textMotionExtrasSpans(exitId, loopId, phrase, onlyIndex = null) {
  if (!phrase?.words?.length) return [];
  const spans = [];
  phrase.words.forEach((word, index) => {
    if (onlyIndex != null && index !== onlyIndex) return;
    extrasPlan(exitId, loopId, word, index, phrase).forEach(({ motion, window }) => {
      const span = motionActiveSpan(motion, window);
      if (span && span.end > span.start) spans.push(span);
    });
  });
  return spans;
}
