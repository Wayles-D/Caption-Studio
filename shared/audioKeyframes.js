/**
 * VOLUME KEYFRAMES (V2.9.0) — a sound effect's or a music/voice track's level
 * keyframed like everything else (shared/keyframes.js): duck the music under
 * the voice and bring it back, at the moments you choose, along the same
 * easing curves.
 *
 * As with images and shapes (shared/layerKeyframes.js), a keyframe's `t` is
 * seconds from the clip's own start on the timeline, so moving the clip takes
 * its volume curve along; trimming its head or splitting it keeps each
 * keyframe where it was (shiftAudioKeyframesForNewStart).
 *
 * The preview follows the curve with Web Audio gain automation
 * (volumeEnvelope, src/js/components/audioEngine.js); the export with ffmpeg's
 * volume filter evaluating the SAME curves exactly (volumeExpression,
 * backend/utils/audioMixFilter.js). Fades still apply on top of either.
 */
import { evaluatePropertyAtTime, upsertKeyframeEntry, getPropertyTrack, shiftKeyframeTimes, DEFAULT_KEYFRAME_EASING } from './keyframes.js';
import { applyEasing } from './motion/easing.js';

export const hasVolumeKeyframes = (clip) => getPropertyTrack(clip?.keyframes, 'volume').length > 0;

/** The level at `localT` seconds into the clip: its keyframes', else its own. */
export function volumeAt(clip, localT) {
  const v = evaluatePropertyAtTime(clip?.keyframes, 'volume', localT);
  return v !== undefined ? v : clip?.volume ?? 1;
}

/** ◆ — a keyframe at `localT` holding the level heard there now. */
export function keyframeVolumeNow(clip, localT) {
  return upsertKeyframeEntry(clip.keyframes, localT, { volume: volumeAt(clip, localT) });
}

/**
 * A volume edit on a keyframed clip becomes a keyframe at the playhead
 * (`localT`), its own level left as it was; on a clip without keyframes it
 * simply changes the level (the ◆ switches animation on).
 */
export function routeVolumeEdit(before, next, localT) {
  if (!hasVolumeKeyframes(before) || !next || next.volume === before.volume) return next;
  return { ...next, volume: before.volume, keyframes: upsertKeyframeEntry(before.keyframes, localT, { volume: next.volume }) };
}

/** Its head moves to `newLocalZero` seconds into the old clip: keyframes keep their place on the timeline. */
export function shiftAudioKeyframesForNewStart(clip, delta) {
  if (!Array.isArray(clip?.keyframes) || !clip.keyframes.length || !delta) return {};
  return { keyframes: shiftKeyframeTimes(clip.keyframes, -delta) };
}

// ── The curve, as pieces ─────────────────────────────────────────────────

/** The track as segments {a, b, va, vb, easing}, with the level held before the first and after the last. */
function segments(clip) {
  const track = getPropertyTrack(clip?.keyframes, 'volume');
  const out = [];
  for (let i = 0; i < track.length - 1; i++) {
    out.push({ a: track[i].t, b: track[i + 1].t, va: track[i].v, vb: track[i + 1].v, easing: track[i + 1].e || DEFAULT_KEYFRAME_EASING });
  }
  return { track, segments: out };
}

/**
 * The curve as points {t, v} (clip seconds) for Web Audio's linear ramps:
 * every keyframe, plus a point every `step` seconds inside a curved (non-
 * linear) segment so the ramps follow the curve. From 0 to `duration`.
 */
export function volumeEnvelope(clip, duration, step = 0.03) {
  const { track, segments: segs } = segments(clip);
  if (!track.length) return [];
  const points = [{ t: 0, v: volumeAt(clip, 0) }];
  segs.forEach((s) => {
    const span = s.b - s.a;
    if (span > 0 && s.easing !== 'linear') {
      for (let t = s.a + step; t < s.b - 1e-9; t += step) points.push({ t, v: s.va + (s.vb - s.va) * applyEasing((t - s.a) / span, s.easing) });
    }
    points.push({ t: s.b, v: s.vb });
  });
  if (track[0].t > 0) points.splice(1, 0, { t: track[0].t, v: track[0].v });
  const end = Number.isFinite(duration) ? duration : track[track.length - 1].t;
  return points.filter((p) => p.t >= 0 && p.t <= end + 1e-9).sort((x, y) => x.t - y.t);
}

const n = (v) => Number(v).toFixed(5);
// Each curve exactly as shared/motion/easing.js defines it, in ffmpeg's expression language (p = 0..1).
const SPRING_END = 1 - Math.exp(-6) * Math.cos(11);
const CURVE_EXPR = {
  linear: (p) => p,
  'ease-in': (p) => `(${p})*(${p})`,
  'ease-out': (p) => `(1-(1-(${p}))*(1-(${p})))`,
  'ease-in-out': (p) => `if(lt(${p},0.5),2*(${p})*(${p}),1-pow(-2*(${p})+2,2)/2)`,
  'back-out': (p) => `(1+2.70158*pow((${p})-1,3)+1.70158*pow((${p})-1,2))`,
  spring: (p) => `if(gte(${p},1),1,(1-exp(-6*(${p}))*cos(11*(${p})))/${n(SPRING_END)})`
};

/**
 * The curve for ffmpeg's `volume` filter (eval=frame, `t` = seconds into the
 * clip): a SUM of one term per stretch — held before, each segment, held
 * after — so it never nests deeply however many keyframes there are. null
 * when the clip has no volume keyframes.
 */
export function volumeExpression(clip) {
  const { track, segments: segs } = segments(clip);
  if (!track.length) return null;
  if (track.length === 1) return n(track[0].v);
  const terms = [`lt(t,${n(track[0].t)})*${n(track[0].v)}`];
  segs.forEach((s) => {
    const span = s.b - s.a;
    if (span <= 0) return;
    const p = `(t-${n(s.a)})/${n(span)}`;
    const curve = (CURVE_EXPR[s.easing] || CURVE_EXPR.linear)(p);
    terms.push(`gte(t,${n(s.a)})*lt(t,${n(s.b)})*(${n(s.va)}+${n(s.vb - s.va)}*${curve})`);
  });
  const last = track[track.length - 1];
  terms.push(`gte(t,${n(last.t)})*${n(last.v)}`);
  return terms.join('+');
}
