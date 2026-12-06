/**
 * THE VIDEO'S COLOUR IN THE EXPORT (V2.9.27, shared/adjust.js): brightness,
 * contrast, saturation and warmth as ONE FFmpeg stage — the very colour
 * matrix the preview's SVG filter uses, so the export matches it.
 *
 * colorchannelmixer is FFmpeg's 3x4 matrix, minus a constant term; the
 * constant (contrast pivots round mid-grey) rides on the alpha channel of an
 * rgba frame (alpha = 1), as `ra`/`ga`/`ba`. A colour that never changes is
 * one fixed stage; a keyframed one ramps every gain with timed `sendcmd`
 * commands — the way the video's opacity is ramped (videoTransformFilter.js).
 */
import { resolveVideoTransformAtTime, videoHasAdjust } from '../../shared/videoTransform.js';
import { adjustFfmpegOptions, ADJUST_FIELDS } from '../../shared/adjust.js';

const STEP_SECONDS = 0.04;
const MAX_SAMPLES = 400;
const GAINS = ['rr', 'rg', 'rb', 'ra', 'gr', 'gg', 'gb', 'ga', 'br', 'bg', 'bb', 'ba'];

const keyframed = (vt) => (vt?.keyframes || []).some((k) => ADJUST_FIELDS.some((f) => k?.values?.[f] != null));
const optionString = (o) => [...GAINS, 'aa'].map((g) => `${g}=${o[g]}`).join(':');

/**
 * The colour stage from `inputLabel` to `[vadjust]`, or null when the video's
 * colour is as shot. `offset` is this render window's start on the timeline
 * (the stage's own clock starts at 0); `seconds` its length.
 */
export function buildVideoAdjustStage(videoTransform, { inputLabel, offset = 0, seconds = 0 } = {}) {
  if (!videoHasAdjust(videoTransform)) return null;
  const label = '[vadjust]';
  const at = (t) => adjustFfmpegOptions(resolveVideoTransformAtTime(videoTransform, offset + t));
  if (!keyframed(videoTransform) || !(seconds > 0)) {
    return { text: `${inputLabel}format=rgba,colorchannelmixer=${optionString(at(0))}${label}`, label };
  }
  const step = Math.max(STEP_SECONDS, seconds / MAX_SAMPLES);
  const commands = [];
  let previous = null;
  for (let t = 0; t <= seconds + 1e-9; t += step) {
    const o = at(Math.min(t, seconds));
    // Only the gains that changed since the last sample are sent.
    GAINS.forEach((g) => { if (!previous || previous[g] !== o[g]) commands.push(`${t.toFixed(3)} colorchannelmixer ${g} ${o[g]}`); });
    previous = o;
  }
  // One command per interval, so no commas; `;` escaped for the filtergraph parser.
  return { text: `${inputLabel}format=rgba,sendcmd=c='${commands.join('\\;')}',colorchannelmixer=${optionString(at(0))}${label}`, label };
}
