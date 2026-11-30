/**
 * SOUNDS WITH MOTION (V2.6.9) — gentle sounds that land WITH the captions'
 * motion: as a keyword is said (and grows, pops or gets its mark), and on an
 * exclamation, never crowding each other. Only sounds from a GENTLE set the
 * creator chooses (Sharp Tick by default) — soft ticks, pops, plucks, caption
 * accents, airy whooshes, pen and marker strokes; never the clicks, knocks or
 * hits the automatic effects reach for.
 *
 * A keyword with an underline or circle mark gets a pen/marker stroke that
 * matches its mark, when one is in the chosen set — the sound of the line
 * being drawn.
 *
 * Plain data out: { soundId, sourceTime, eventKey } per moment, in SOURCE
 * time (the editor maps it to the timeline, so cuts and speed are honoured).
 */
import { isKnownSoundId, getSoundDefinition } from '../soundRegistry.js';

/** The gentle sounds offered, in the order shown. */
export const GENTLE_SOUNDS = [
  'micro-tick-sharp', 'micro-tick-soft', 'micro-tick-bright',
  'pop-soft', 'pop-tiny', 'pop-round', 'pop-muted',
  'micro-pluck', 'pluck-soft', 'pluck-glass', 'pluck-tonal-a', 'pluck-tonal-e',
  'blip-soft', 'blip-tiny', 'blip-up',
  'caption-appear', 'caption-appear-tonal', 'caption-settle', 'caption-emphasis', 'caption-reveal', 'caption-accent',
  'chime-soft', 'shimmer-soft', 'shimmer-tiny', 'shimmer-twinkle',
  'whoosh-soft', 'whoosh-airy', 'whoosh-tiny', 'air-breath',
  'writing-marker-underline', 'writing-pen-underline', 'writing-pencil-underline', 'writing-marker-circle', 'writing-pencil-circle'
].filter(isKnownSoundId);

export const DEFAULT_GENTLE_SOUNDS = ['micro-tick-sharp'];

// The stroke that sounds like a mark being drawn.
const MARK_SOUNDS = {
  underline: ['writing-marker-underline', 'writing-pen-underline', 'writing-pencil-underline'],
  circle: ['writing-marker-circle', 'writing-pencil-circle'],
  box: ['writing-marker-underline', 'writing-pen-underline'],
  highlight: ['writing-marker-underline']
};

// Sounds closer than this would blur together: the later one is dropped.
export const MIN_SOUND_GAP = 0.35;
// Motion sounds sit under the voice: this share of a sound's own default level.
export const MOTION_SOUND_LEVEL = 0.6;

// WHOOSH INTO THE BIG MOMENT (V2.7.1): a soft whoosh that swells and PEAKS
// as a caption's hero keyword lands — what reels do before the big word
// appears (seen in the reference study). Its start is set so the swell's
// height (about this far through the sound) meets the keyword.
export const WHOOSH_SOUND = 'whoosh-airy';
const WHOOSH_PEAK_AT = 0.7;
// Not more often than this, so the swell stays special.
export const WHOOSH_MIN_GAP = 1.2;

/** The chosen set, cleaned: known gentle sounds only, never empty. */
export function chosenGentleSounds(ids) {
  const clean = (Array.isArray(ids) ? ids : []).filter((id) => GENTLE_SOUNDS.includes(id));
  return clean.length ? clean : DEFAULT_GENTLE_SOUNDS.filter(isKnownSoundId);
}

/**
 * The sounds for these captions. `motions[i]` is caption i's motion
 * ({ keywordMark, … } — from auto-motion); `chosen` the creator's gentle set.
 */
export function planMotionSounds(phrases, motions, chosen, { whoosh = false } = {}) {
  const set = chosenGentleSounds(chosen);
  const plain = set.filter((id) => !id.startsWith('writing-'));
  const rotation = plain.length ? plain : set;
  let turn = 0;
  let lastTime = -Infinity;
  const out = [];
  (phrases || []).forEach((phrase, i) => {
    const words = phrase.words || [];
    const mark = motions?.[i]?.keywordMark || 'none';
    const text = words.map((w) => (w.word ?? w.text ?? '').trim()).join(' ');
    const moments = [];
    words.forEach((w) => { if (w.isKeyword) moments.push({ time: w.start, key: `kw:${w.wordIndex ?? w.start}`, keyword: true }); });
    // An exclamation with no keyword still gets a soft accent as it lands.
    if (!moments.length && /!["')\]]*$/.test(text) && words.length) moments.push({ time: words[0].start, key: `ex:${phrase.captionEventId ?? i}` });
    moments.forEach((m) => {
      // Too close to the last one: left silent (and the rotation keeps its turn).
      if (m.time - lastTime < MIN_SOUND_GAP) return;
      const stroke = m.keyword && MARK_SOUNDS[mark]?.find((id) => set.includes(id));
      lastTime = m.time;
      out.push({ soundId: stroke || rotation[turn++ % rotation.length], sourceTime: m.time, eventKey: m.key });
    });
  });
  if (whoosh && isKnownSoundId(WHOOSH_SOUND)) {
    const lead = (getSoundDefinition(WHOOSH_SOUND).duration || 0.8) * WHOOSH_PEAK_AT;
    let lastWhoosh = -Infinity;
    (phrases || []).forEach((phrase) => {
      const hero = (phrase.words || []).find((w) => w.isKeyword);
      if (!hero || hero.start - lastWhoosh < WHOOSH_MIN_GAP) return;
      lastWhoosh = hero.start;
      out.push({ soundId: WHOOSH_SOUND, sourceTime: Math.max(0, hero.start - lead), eventKey: `whoosh:${hero.wordIndex ?? hero.start}`, whoosh: true });
    });
    out.sort((a, b) => a.sourceTime - b.sourceTime);
  }
  return out;
}
