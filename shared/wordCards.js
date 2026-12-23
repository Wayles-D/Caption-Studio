/**
 * WORD CARDS (V2.9.48): the full-screen sentence creators cut to between
 * shots, in one tap. A card is an ordinary Scene (a text element of kind
 * 'interlude', shared/textElement.js) dressed in one of these looks, so the
 * preview and the export draw it as they draw any scene, and every part stays
 * an ordinary setting to change afterwards.
 *
 * `style` keys are getStyleParams() keys; every look sets the same ones, so
 * one look replaces another whole. Words arrive as they are said (textMotion).
 */
const COMMON = {
  textCase: 'normal',
  outlineSize: 0,
  shadowMode: 'none',
  shadowSize: 0,
  backgroundColor: 'transparent',
  letterSpacing: 0,
  wordSpacing: 7,
  lineHeight: 1.1,
  textMaxWidth: 86,
  position: 'manual',
  customPosX: 50,
  customPosY: 50,
  textAlign: 'center',
  animationMode: 'karaoke',
  captionAnimationType: 'none',
  enableKeywordHighlighting: true,
  emphasisGrow: false,
  keywordCase: 'match',
  keywordScale: 1,
  keywordAnimation: 'none',
  preset: 'word-card'
};
const face = (font, weight) => ({ fontFamily: font, fontWeight: weight });
const ink = (color, keywordColor) => ({ activeWordColor: color, inactiveWordColor: color, keywordColor });

export const WORD_CARD_LOOKS = [
  {
    id: 'clean', label: 'Clean', description: 'Dark words on white. It pushes your video away.',
    background: { type: 'color', color: '#FFFFFF' },
    transition: { in: { type: 'push-up', duration: 0.35 }, out: { type: 'push-up', duration: 0.35 } },
    style: { ...COMMON, ...ink('#111111', '#0A6CFF'), ...face('Poppins', '700'), textMotion: 'rise' }
  },
  {
    id: 'night', label: 'Night', description: 'White words on black, straight in.',
    background: { type: 'color', color: '#000000' },
    transition: { in: { type: 'cut' }, out: { type: 'cut' } },
    style: { ...COMMON, ...ink('#FFFFFF', '#C8FF3D'), ...face('Poppins', '700'), textMotion: 'pop' }
  },
  {
    id: 'loud', label: 'Loud', description: 'Tall black capitals on yellow that slam in.',
    background: { type: 'color', color: '#FFD400' },
    transition: { in: { type: 'cut' }, out: { type: 'cut' } },
    style: { ...COMMON, ...ink('#0A0A0A', '#D3201F'), ...face('Anton', '400'), textCase: 'uppercase', textMotion: 'slam' }
  },
  {
    id: 'editorial', label: 'Editorial', description: 'A magazine serif on cream, coming into focus.',
    background: { type: 'color', color: '#F4EFE6' },
    transition: { in: { type: 'fade', duration: 0.3 }, out: { type: 'fade', duration: 0.3 } },
    style: { ...COMMON, ...ink('#1C1A17', '#B23A22'), ...face('PP Editorial New', '400'), textMotion: 'focus' }
  },
  {
    id: 'you', label: 'You, blurred', description: 'White words over your own shot, out of focus.',
    background: { type: 'speaker' },
    transition: { in: { type: 'fade', duration: 0.25 }, out: { type: 'fade', duration: 0.25 } },
    style: { ...COMMON, ...ink('#FFFFFF', '#FFD400'), ...face('Poppins', '700'), textMotion: 'focus' }
  }
];

export const getWordCardLook = (id) => WORD_CARD_LOOKS.find((l) => l.id === id) || null;

/** A silence this long ends a sentence, when the transcript has no punctuation to. */
const SENTENCE_GAP = 0.8;
/** A card is read in a glance: a run-on sentence gives only the captions round the one tapped. */
export const MAX_CARD_WORDS = 16;

/**
 * The captions that make up the sentence `eventId` is in, in order: outwards
 * from it, up to a full stop, a real pause, a hidden caption, or
 * MAX_CARD_WORDS. Always includes the caption itself.
 */
export function sentenceCaptions(captionEvents, words, eventId) {
  const events = [...(captionEvents || [])].sort((a, b) => a.start - b.start);
  const at = events.findIndex((e) => e.id === eventId);
  if (at < 0) return [];
  const textOf = (e) => String(words?.[e.wordIndices[e.wordIndices.length - 1]]?.word ?? '').trim();
  const endsSentence = (e) => /[.!?…]["'”’)\]]*$/.test(textOf(e));
  const joined = (a, b) => a.enabled !== false && b.enabled !== false && !endsSentence(a) && b.start - a.end < SENTENCE_GAP;
  let from = at;
  let to = at;
  let count = events[at].wordIndices.length;
  const fits = (e) => count + e.wordIndices.length <= MAX_CARD_WORDS;
  while (from > 0 && joined(events[from - 1], events[from]) && fits(events[from - 1])) { from -= 1; count += events[from].wordIndices.length; }
  while (to < events.length - 1 && joined(events[to], events[to + 1]) && fits(events[to + 1])) { to += 1; count += events[to].wordIndices.length; }
  return events.slice(from, to + 1);
}

/**
 * The largest type a card's words fit in: no word wider than the card, and
 * the wrapped lines within `maxHeight`. `widthAt100(word)` is the word's
 * width in 100px type; the rest is in the renderer's own units
 * (PHONE_FRAME_CSS_WIDTH across), so a size means the same at any resolution.
 */
export function fitCardFontSize(cardWords, widthAt100, { maxWidth, maxHeight, lineHeight = 1.1, wordSpacing = 0, min = 14, max = 64 }) {
  const widths = (cardWords || []).filter(Boolean).map(widthAt100);
  for (let size = max; size > min; size -= 1) {
    let lines = 1;
    let line = 0;
    let fits = true;
    for (const w100 of widths) {
      const w = (w100 * size) / 100;
      if (w > maxWidth) { fits = false; break; }
      const next = line ? line + size * 0.25 + wordSpacing + w : w;
      if (next > maxWidth) { lines += 1; line = w; } else line = next;
    }
    if (fits && lines * size * lineHeight <= maxHeight) return size;
  }
  return min;
}
