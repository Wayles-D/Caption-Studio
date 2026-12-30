/**
 * CAPTION TEMPLATES (V2.7.1) — whole looks in one click: the layout (the
 * hierarchy creators use, or a stack, or a plain line), the type and colours,
 * the keyword's case and look, the motion, a keyword mark, and the gentle
 * sounds (with a whoosh into the big words). Applying one sets these on the
 * project, so EVERY caption in the video follows it — timed by the transcript
 * — and every part stays an ordinary setting the creator can change after.
 *
 * Built from the reference study (roadmap Section 12): Ins-27 (lime hierarchy),
 * Ins-6 / Ins-3 (serif italic), Ins-1 (condensed orange), plus a centred
 * stack, a highlighter look and a build-up look.
 *
 * `settings` are project style params (src/js/state.js getStyleParams);
 * `sounds` the Sounds with motion choice. Every motion field is set
 * explicitly so a template replaces whatever motion was there before.
 */

const NO_MOTION = { textMotion: 'none', textMotionExit: 'none', textMotionLoop: 'none', keywordMark: 'none' };
const COMMON = {
  enableKeywordHighlighting: true,
  textCase: 'normal',
  keywordCase: 'match',
  // One colour, unless a template says otherwise.
  keywordColor2: null,
  stackAlign: 'stagger',
  emphasisGrow: true,
  // The staggered hierarchy: lead-in at the keyword's left, the rest at its right.
  hierarchyLeadAlign: 'left',
  hierarchyTrailAlign: 'right',
  animationMode: 'karaoke',
  captionMode: 'sentence',
  position: 'bottom',
  textAlign: 'center',
  // One soft shadow behind the whole caption, so small white words read on
  // bright, busy footage too (as the reference reels keep them readable).
  shadowMode: 'unified',
  unifiedShadowColor: '#000000',
  unifiedShadowOpacity: 70,
  unifiedShadowBlur: 12,
  unifiedShadowOffsetX: 0,
  unifiedShadowOffsetY: 3,
  ...NO_MOTION
};

export const CAPTION_TEMPLATES = [
  {
    id: 'stacked', label: 'Stacked Words',
    description: 'Words shoot up as you say them and pile up tight, the ones that matter huge in two colours. Blinks out.',
    settings: { ...COMMON, currentPreset: 'wayles-poppins', fontFamily: 'Poppins', keywordFont: 'Poppins', keywordColor: '#3FD9C4', keywordColor2: '#A8FFE9', animationMode: 'typewriter', captionLayout: 'stacked', emphasisSize: 'medium', textMotion: 'shoot', textMotionExit: 'blink-out' },
    sounds: { soundsWithMotion: true, gentleSounds: ['micro-tick-soft'], motionWhoosh: true }
  },
  {
    id: 'spotlight', label: 'Spotlight',
    description: 'Small words, one huge lime keyword, staggered. Pops in with a tick and a whoosh.',
    settings: { ...COMMON, currentPreset: 'wayles-poppins', fontFamily: 'Poppins', keywordFont: 'Poppins', keywordColor: '#C8FF3D', captionLayout: 'hierarchy', emphasisSize: 'medium', textMotion: 'pop' },
    sounds: { soundsWithMotion: true, gentleSounds: ['micro-tick-sharp'], motionWhoosh: true }
  },
  {
    id: 'editorial', label: 'Editorial',
    description: 'A big serif italic keyword between quiet small words; comes into focus.',
    settings: { ...COMMON, currentPreset: 'poppins-editorial', fontFamily: 'Poppins', keywordFont: null, keywordColor: '#FFFFFF', captionLayout: 'hierarchy', emphasisSize: 'large', textMotion: 'focus' },
    sounds: { soundsWithMotion: true, gentleSounds: ['caption-accent'], motionWhoosh: true }
  },
  {
    id: 'headline', label: 'Headline',
    description: 'Tall condensed orange keyword in capitals, staggered; rises in.',
    settings: { ...COMMON, currentPreset: 'wayles-poppins', fontFamily: 'Poppins', keywordFont: 'Anton', keywordColor: '#FF6A2B', keywordCase: 'uppercase', captionLayout: 'hierarchy', emphasisSize: 'large', textMotion: 'rise' },
    sounds: { soundsWithMotion: true, gentleSounds: ['micro-tick-sharp'], motionWhoosh: true }
  },
  {
    id: 'stack', label: 'Clean Stack',
    description: 'The keyword on its own bold yellow line, centred, underlined as it is said.',
    settings: { ...COMMON, currentPreset: 'wayles-poppins', fontFamily: 'Poppins', keywordFont: 'Archivo Black', keywordColor: '#FFD43B', captionLayout: 'emphasis', emphasisSize: 'medium', textMotion: 'letter-pop', keywordMark: 'underline', keywordMarkColor: '#FFD43B', keywordMarkStyle: 'straight' },
    sounds: { soundsWithMotion: true, gentleSounds: ['micro-tick-soft', 'writing-pen-underline'], motionWhoosh: false }
  },
  {
    id: 'marker', label: 'Marker Notes',
    description: 'Plain lines; keywords get a highlighter swipe with a marker sound.',
    settings: { ...COMMON, currentPreset: 'wayles-poppins', fontFamily: 'Poppins', keywordFont: 'Poppins', keywordColor: '#FFFFFF', captionLayout: 'flow', textMotion: 'rise', keywordMark: 'highlight', keywordMarkColor: '#FFD43B', keywordMarkStyle: 'straight' },
    sounds: { soundsWithMotion: true, gentleSounds: ['writing-marker-underline'], motionWhoosh: false }
  },
  {
    id: 'build', label: 'Build Up',
    description: 'Words appear as you say them and stay; the keyword grows big and lime.',
    settings: { ...COMMON, currentPreset: 'wayles-poppins', fontFamily: 'Poppins', keywordFont: 'Poppins', keywordColor: '#C8FF3D', animationMode: 'typewriter', captionLayout: 'hierarchy', emphasisSize: 'medium', textMotion: 'soft-type' },
    sounds: { soundsWithMotion: true, gentleSounds: ['micro-tick-soft'], motionWhoosh: false }
  }
];

export function getCaptionTemplate(id) {
  return CAPTION_TEMPLATES.find((t) => t.id === id) || null;
}
