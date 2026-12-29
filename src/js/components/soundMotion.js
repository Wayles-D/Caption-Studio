/**
 * MOTION THAT FOLLOWS THE SOUND, in the editor (V2.9.63): reads the sound
 * the rhythm is read from (./rhythm.js: the first music track, else the
 * video's own sound, or whichever is chosen there), as its beats or its
 * loudness, puts it in a motion's own time and writes the part's keyframes
 * (shared/motionStudio/soundMotion.js) as one Undo.
 */
import { resolveRhythmSource, ensureRhythmAnalysis, getActiveBeatMap, getTimelineBeats, decodeMono, projectSourcePoints } from './rhythm.js';
import { loudnessEnvelope, beatPulse, loudnessCurve } from '../../../shared/motionStudio/soundMotion.js';
import { applySoundMotion } from '../../../shared/motionStudio/edit.js';
import { editMotionScene, getMotionLayer } from './motionLayers.js';

/** The sound it listens to, in words ("Video sound", a track's name), or null when there is none. */
export function soundSourceLabel() {
  return resolveRhythmSource()?.label || null;
}

const envelopes = new Map();
/** How loud a source is over its own length (read once): { points, duration }. */
export async function envelopeOf(source) {
  if (!envelopes.has(source.url)) {
    envelopes.set(source.url, decodeMono(source.url, source.fallbackUrl).then(({ samples, sampleRate, duration }) => ({ points: loudnessEnvelope(samples, sampleRate, 30), duration })));
    envelopes.get(source.url).catch(() => envelopes.delete(source.url));
  }
  return envelopes.get(source.url);
}

/**
 * The curve for a motion: { curve, found, problem }. `found` counts beats
 * (or loudness points); `problem` is a plain sentence when nothing usable was
 * heard.
 */
export async function soundCurveFor(layer, { mode, settle = 0.25, smooth = 0.5, even = false }) {
  const source = resolveRhythmSource();
  if (!source) return { curve: [], found: 0, problem: 'There is no sound to follow yet. Add music or use a video with sound.' };
  const length = layer.end - layer.start;
  if (mode === 'beats') {
    await ensureRhythmAnalysis();
    const map = getActiveBeatMap();
    if (!map) return { curve: [], found: 0, problem: 'The sound could not be read. Try again in a moment.' };
    if (map.status !== 'ok') return { curve: [], found: 0, problem: 'No steady beat was found in this sound. Try "How loud it is" instead.' };
    const beats = getTimelineBeats().map((b) => ({ time: b.time - layer.start, strength: b.strength })).filter((b) => b.time >= 0 && b.time <= length);
    if (!beats.length) return { curve: [], found: 0, problem: 'No beats fall inside this motion. Move it under the music, or make it longer.' };
    return { curve: beatPulse(beats, { length, settle, even }), found: beats.length, problem: null };
  }
  let env;
  try { env = await envelopeOf(source); } catch { return { curve: [], found: 0, problem: 'The sound could not be read. Try again in a moment.' }; }
  const points = projectSourcePoints(env.points, env.duration).map((p) => ({ time: p.time - layer.start, strength: p.strength }));
  const curve = loudnessCurve(points, { length, smooth });
  if (!curve.some((c) => c.s > 0.05)) return { curve: [], found: 0, problem: 'This motion sits where the sound is silent.' };
  return { curve, found: curve.length, problem: null };
}

/** Makes the part's property move with the sound: one Undo. Resolves to { found, problem }. */
export async function makeMoveWithSound(layerId, nodeId, path, { mode, amount, settle, smooth, even, t }) {
  const layer = getMotionLayer(layerId);
  if (!layer) return { found: 0, problem: 'That motion is no longer there.' };
  const { curve, found, problem } = await soundCurveFor(layer, { mode, settle, smooth, even });
  if (problem) return { found, problem };
  editMotionScene(layerId, (s) => applySoundMotion(s, nodeId, path, curve, amount, t));
  return { found, problem: null };
}
