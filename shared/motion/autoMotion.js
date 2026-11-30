/**
 * AUTO-MOTION (V2.6.5) — a whole video's captions animated in one click, each
 * with motion that fits what it says, the way an editor would choose it:
 *
 *   the opening line (the hook)   a confident entrance that grabs
 *   a caption with a keyword      a keyword move, and a mark drawn on it
 *   a number or a count           it decodes or cascades in
 *   a question                    it drops in, a beat of curiosity
 *   an exclamation                it pops (and, energetic, it shakes)
 *   everything else               calm entrances, varied so no two in a row match
 *   a sentence before a pause     it leaves (fades or sinks) instead of cutting
 *
 * ENERGY sets the palette: Calm (soft, minimal marks), Balanced, Energetic
 * (bouncy, more marks and loops). The plan is DETERMINISTIC — the same
 * captions always get the same motion — and plain data: one { textMotion,
 * textMotionExit, textMotionLoop, keywordMark } per caption, stored on each
 * caption's own settings (shared/captionTransform.js merges them), so every
 * choice can be changed afterwards, caption by caption.
 */

export const AUTO_MOTION_ENERGIES = [
  { id: 'calm', label: 'Calm' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'energetic', label: 'Energetic' }
];

const PALETTES = {
  calm: {
    hook: 'focus',
    plain: ['rise', 'focus', 'soft-type'],
    keyword: ['keyword-punch', 'light-up'],
    number: 'cascade',
    question: 'rise',
    exclaim: 'pop',
    marks: ['underline'],
    markEvery: 2, // a mark on every other keyword caption
    exit: 'fade-out',
    exclaimLoop: 'none'
  },
  balanced: {
    hook: 'pop',
    plain: ['rise', 'letter-cascade', 'focus', 'cascade'],
    keyword: ['keyword-preview', 'pop', 'keyword-punch'],
    number: 'decode',
    question: 'drop',
    exclaim: 'pop',
    marks: ['underline', 'circle', 'highlight', 'box'],
    markEvery: 1,
    exit: 'sink',
    exclaimLoop: 'pulse'
  },
  energetic: {
    hook: 'letter-pop',
    plain: ['pop', 'letter-pop', 'bounce', 'drop', 'cascade'],
    keyword: ['pop', 'keyword-preview', 'letter-pop'],
    number: 'decode',
    question: 'drop',
    exclaim: 'pop',
    marks: ['circle', 'highlight', 'underline', 'box', 'arrow'],
    markEvery: 1,
    exit: 'fly-up',
    exclaimLoop: 'shake'
  }
};

const NUMBER_WORDS = /^(one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|hundred|thousand|million|billion|half|double|twice)$/i;
// A pause after a caption this long is a breath: the caption leaves with an
// exit instead of being cut by the next.
const PAUSE_SECONDS = 0.45;

const textOf = (phrase) => (phrase.words || []).map((w) => (w.word ?? w.text ?? '').trim()).join(' ').trim();

/** What a caption is, for choosing its motion. */
function describe(phrase, index, next) {
  const words = phrase.words || [];
  const text = textOf(phrase);
  const bare = words.map((w) => (w.word ?? w.text ?? '').replace(/[^\p{L}\p{N}]/gu, ''));
  return {
    hook: index === 0,
    keyword: words.some((w) => w.isKeyword),
    number: bare.some((w) => /\d/.test(w) || NUMBER_WORDS.test(w)),
    question: /\?["')\]]*$/.test(text),
    exclaim: /!["')\]]*$/.test(text),
    sentenceEnd: /[.!?…]["')\]]*$/.test(text),
    pauseAfter: !next || next.start - phrase.end >= PAUSE_SECONDS
  };
}

/**
 * The motion for every caption: an array, one entry per phrase in order —
 * { textMotion, textMotionExit, textMotionLoop, keywordMark }.
 */
export function planAutoMotion(phrases, { energy = 'balanced' } = {}) {
  const palette = PALETTES[energy] || PALETTES.balanced;
  const plan = [];
  let plainTurn = 0;
  let keywordTurn = 0;
  let markTurn = 0;
  let keywordCaptions = 0;
  (phrases || []).forEach((phrase, index) => {
    const what = describe(phrase, index, phrases[index + 1]);
    const previous = plan[index - 1]?.textMotion;
    // The next from a rotation, never the same as the caption before.
    const fromTurn = (list, turn) => {
      let pick = list[turn % list.length];
      if (pick === previous && list.length > 1) pick = list[(turn + 1) % list.length];
      return pick;
    };
    let textMotion;
    if (what.hook) textMotion = palette.hook;
    else if (what.number) textMotion = palette.number;
    else if (what.question) textMotion = palette.question;
    else if (what.exclaim) textMotion = palette.exclaim;
    else if (what.keyword) textMotion = fromTurn(palette.keyword, keywordTurn++);
    else textMotion = fromTurn(palette.plain, plainTurn++);

    let keywordMark = 'none';
    if (what.keyword) {
      keywordCaptions += 1;
      if ((keywordCaptions - 1) % palette.markEvery === 0) keywordMark = palette.marks[markTurn++ % palette.marks.length];
    }
    plan.push({
      textMotion,
      textMotionExit: what.sentenceEnd && what.pauseAfter ? palette.exit : 'none',
      textMotionLoop: what.exclaim ? palette.exclaimLoop : 'none',
      keywordMark
    });
  });
  return plan;
}

/** The fields auto-motion sets on a caption (and clears again). */
// focusFlash (V2.8.3) is one caption's own like the rest — set by hand, never planned.
export const AUTO_MOTION_FIELDS = ['textMotion', 'textMotionExit', 'textMotionLoop', 'keywordMark', 'focusFlash'];
