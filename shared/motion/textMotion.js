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
 *   stagger   seconds: words enter one after another from the caption's
 *             start (a cascade) instead of when each is said
 *
 * Everything here is plain data run through the same evaluator as every
 * other motion (./motion.js), so the preview and the export agree by
 * construction, and a style can be put on any object that has words.
 */
import { IDENTITY_DELTA, GHOST_OPACITY } from './presets.js';
import { normalizeMotion, evaluateMotion, combineMotionDeltas, resolveMotionWindow, motionActiveSpan } from './motion.js';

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
  }
];

const BY_ID = new Map(STYLES.map((s) => [s.id, s]));

/** The styles, in gallery order: { id, label, description }. */
export const TEXT_MOTION_STYLES = STYLES.map(({ id, label, description }) => ({ id, label, description }));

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
    ? { start: phrase.start + index * style.stagger, end: phrase.end }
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

/** Where a style is moving any of a caption's words — what the exporter samples densely. */
export function textMotionActiveSpans(styleId, phrase) {
  const style = getTextMotionStyle(styleId);
  if (!style || !phrase?.words?.length) return [];
  const spans = [];
  phrase.words.forEach((word, index) => {
    wordPlan(style, word, index, phrase).plan.forEach(({ motion, own }) => {
      const span = motionActiveSpan(motion, resolveMotionWindow(motion, own, phrase));
      if (span && span.end > span.start) spans.push(span);
    });
  });
  return spans;
}
