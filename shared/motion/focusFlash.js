/**
 * KEYWORD FOCUS FLASH (V2.8.3) — on a caption's keyword the VIDEO, not the
 * caption, drops for a beat into black and white, darkens, or blurs, so the
 * word lands on its own. The move reels use on the one word that matters.
 *
 * One module for both sides, so they cannot disagree: when (focusFlashSpans,
 * in source time like the words), and what — the same maths as a CSS filter
 * on the preview's video and as an ffmpeg filter in the export:
 *
 *   mono  luminance with Rec. 709 weights — CSS grayscale(1) exactly
 *   dim   every channel × 0.45 — CSS brightness(0.45) exactly
 *   blur  a Gaussian of 1% of the video's height — CSS blur() in px of the
 *         preview's own height, ffmpeg gblur sigma in px of the export's
 *
 * Set for every caption (params.focusFlash) or for one caption through its
 * own settings (captionTransforms, as marks and motion are).
 */
import { resolvePhraseParams } from '../captionTransform.js';
import { wordFocusFlash } from './wordMotion.js';

export const FOCUS_FLASH_MODES = [
  { id: 'none', label: 'None', description: 'The video stays as it is.' },
  { id: 'mono', label: 'Black & white', description: 'The video turns black and white for a beat on each keyword.' },
  { id: 'dim', label: 'Dim', description: 'The video darkens for a beat, so the keyword stands out.' },
  { id: 'blur', label: 'Blur', description: 'The video blurs for a beat behind the keyword.' }
];
const MODE_IDS = new Set(FOCUS_FLASH_MODES.map((m) => m.id));
export const isFocusFlash = (mode) => !!mode && mode !== 'none' && MODE_IDS.has(mode);

/** How long a flash holds, from the moment its keyword is said. */
export const FOCUS_HOLD_SECONDS = 0.7;
/** Flashes start at least this far apart — more often and it strobes. */
export const FOCUS_MIN_GAP_SECONDS = 1.5;

const DIM = 0.45;
const BLUR_SHARE = 0.01;
// Rec. 709 luma — what CSS grayscale(1) uses.
const LUMA = [0.2126, 0.7152, 0.0722];

/**
 * When the video flashes: [{ start, end, mode }] in SOURCE time, ordered,
 * never overlapping. Each caption's own settings decide whether it flashes.
 */
export function focusFlashSpans(phrases, params) {
  const spans = [];
  let lastStart = -Infinity;
  (phrases || []).forEach((phrase) => {
    const captionMode = resolvePhraseParams(params || {}, phrase)?.focusFlash;
    (phrase.words || []).forEach((w) => {
      // A word's own flash (V2.9.18, wordMotion.js) — any word, or none — else its caption's on a keyword.
      const mode = wordFocusFlash(params || {}, w, isFocusFlash(captionMode) ? captionMode : null);
      if (!isFocusFlash(mode) || !Number.isFinite(w?.start)) return;
      if (w.start - lastStart < FOCUS_MIN_GAP_SECONDS) return;
      lastStart = w.start;
      const prev = spans[spans.length - 1];
      const start = prev ? Math.max(w.start, prev.end) : w.start;
      spans.push({ start, end: w.start + FOCUS_HOLD_SECONDS, mode });
    });
  });
  return spans.filter((s) => s.end > s.start);
}

/** The flash showing at source time `t`, or null. */
export function focusFlashAt(spans, t) {
  for (const s of spans || []) if (t >= s.start && t < s.end) return s.mode;
  return null;
}

/** The preview's CSS filter for a mode, the video `heightPx` tall on screen. */
export function focusFlashCss(mode, heightPx) {
  if (mode === 'mono') return 'grayscale(1)';
  if (mode === 'dim') return `brightness(${DIM})`;
  if (mode === 'blur') return `blur(${(heightPx * BLUR_SHARE).toFixed(2)}px)`;
  return '';
}

/** The export's ffmpeg filter for a mode, on a video `heightPx` tall, on only while `enable` is true. */
export function focusFlashFfmpeg(mode, heightPx, enable) {
  const on = `:enable='${enable}'`;
  if (mode === 'mono') {
    const [r, g, b] = LUMA;
    return `colorchannelmixer=rr=${r}:rg=${g}:rb=${b}:gr=${r}:gg=${g}:gb=${b}:br=${r}:bg=${g}:bb=${b}${on}`;
  }
  if (mode === 'dim') return `colorchannelmixer=rr=${DIM}:gg=${DIM}:bb=${DIM}${on}`;
  if (mode === 'blur') return `gblur=sigma=${Math.max(0.5, heightPx * BLUR_SHARE).toFixed(2)}${on}`;
  return null;
}
