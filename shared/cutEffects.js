/**
 * EFFECTS AT THE TALKING HEAD'S OWN CUTS (Scenes part 2) — what happens to
 * the picture at a join in the edit list (shared/timelineMap.js): a zoom
 * punch, a white flash, a blur that sharpens, or a glitch.
 *
 * Every one is one-sided: it only needs the picture AFTER the cut, so the
 * editor (one player at a time) and the exporter draw it the same way. A
 * crossfade or a slide between two shots needs both at once and is not here.
 *
 * Nothing new is drawn for them: each effect is a short scene (shared/scene.js)
 * made on the fly — never stored, never on the timeline — laid straight over
 * the video, under everything else (cutEffectScenes); the zoom punch rides on
 * the video transform like a scene's push (withCutZooms).
 *
 * Stored on the project as `cutEffects`:
 *   { all: { type, duration } | null,          every cut, made now or later
 *     bySegment: { [segmentId]: { type, duration } } }   one cut: the join at
 *                                                         that piece's start
 * A cut's own choice wins over `all`; type 'none' there switches it off.
 */
import { applyEasing } from './motion/easing.js';

export const CUT_EFFECTS = [
  { id: 'none', label: 'None', description: 'A plain cut.' },
  { id: 'zoom-punch', label: 'Zoom punch', description: 'The new shot jumps closer, then settles.' },
  { id: 'flash', label: 'Flash', description: 'A white flash over the cut.' },
  { id: 'blur', label: 'Blur', description: 'The new shot starts soft and sharpens.' },
  { id: 'glitch', label: 'Glitch', description: 'The new shot tears in.' }
];

export const CUT_EFFECT_DURATION = { min: 0.15, max: 1, default: 0.3 };

const EFFECT_IDS = new Set(CUT_EFFECTS.map((e) => e.id));
const ZOOM_PUNCH = 0.14;
const CUT_SCENE_PREFIX = 'cutfx-';

const finite = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** One cut's effect made safe. */
export function normalizeCutEffect(raw) {
  const e = raw && typeof raw === 'object' ? raw : {};
  return {
    type: EFFECT_IDS.has(e.type) ? e.type : 'none',
    duration: clamp(finite(e.duration, CUT_EFFECT_DURATION.default), CUT_EFFECT_DURATION.min, CUT_EFFECT_DURATION.max)
  };
}

/** The project's cut effects made safe (null when there are none). */
export function normalizeCutEffects(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const all = raw.all ? normalizeCutEffect(raw.all) : null;
  const bySegment = {};
  Object.entries(raw.bySegment && typeof raw.bySegment === 'object' ? raw.bySegment : {}).forEach(([id, e]) => {
    if (typeof id === 'string' && id) bySegment[id] = normalizeCutEffect(e);
  });
  if ((!all || all.type === 'none') && !Object.keys(bySegment).length) return null;
  return { all: all && all.type !== 'none' ? all : null, bySegment };
}

/** The effect at the cut before `segmentId` (none when nothing applies). */
export function cutEffectFor(cutEffects, segmentId) {
  const fx = normalizeCutEffects(cutEffects);
  if (!fx) return normalizeCutEffect(null);
  return fx.bySegment[segmentId] || fx.all || normalizeCutEffect(null);
}

/**
 * Every cut on the timeline that has an effect: [{ segmentId, at, type, duration }].
 * `segments` are resolved (timelineStart/End); a join into or out of a gap
 * (a deleted piece left black) gets none, and an effect never runs past its piece.
 */
export function cutsWithEffects(segments, cutEffects) {
  if (!normalizeCutEffects(cutEffects) || !Array.isArray(segments)) return [];
  const out = [];
  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.blank || segments[i - 1].blank) continue;
    const fx = cutEffectFor(cutEffects, seg.id);
    if (fx.type === 'none') continue;
    const room = seg.timelineEnd - seg.timelineStart;
    const duration = Math.min(fx.duration, room);
    if (duration > 0.02) out.push({ segmentId: seg.id, at: seg.timelineStart, type: fx.type, duration });
  }
  return out;
}

/**
 * The short scenes the flash, blur and glitch are drawn as — interlude
 * elements (shared/textElement.js's shape, no words) laid over the video
 * under every other layer. The zoom punch has none (withCutZooms).
 */
export function cutEffectScenes(cuts) {
  return (cuts || []).flatMap((cut) => {
    const base = { id: `${CUT_SCENE_PREFIX}${cut.segmentId}`, kind: 'interlude', start: cut.at, end: cut.at + cut.duration, text: '', words: [], enabled: true };
    if (cut.type === 'flash') {
      return [{ ...base, background: { type: 'color', color: '#FFFFFF' }, transition: { in: { type: 'cut' }, out: { type: 'fade', duration: cut.duration } } }];
    }
    if (cut.type === 'blur') {
      return [{ ...base, background: { type: 'speaker', blur: 70, dim: 0 }, transition: { in: { type: 'cut' }, out: { type: 'fade', duration: cut.duration } } }];
    }
    if (cut.type === 'glitch') {
      return [{ ...base, background: { type: 'speaker', blur: 0, dim: 0 }, transition: { in: { type: 'glitch', duration: cut.duration }, out: { type: 'cut' } } }];
    }
    return [];
  });
}

/** Whether a text element is one of those made-up scenes (never selectable, never listed). */
export function isCutEffectScene(element) {
  return typeof element?.id === 'string' && element.id.startsWith(CUT_SCENE_PREFIX);
}

/** The zoom punches, attached to the video transform as `cutZooms` (resolveVideoTransformAtTime reads them). */
export function withCutZooms(videoTransform, cuts) {
  const zooms = (cuts || []).filter((c) => c.type === 'zoom-punch').map((c) => ({ at: c.at, duration: c.duration }));
  return zooms.length ? { ...(videoTransform || {}), cutZooms: zooms } : videoTransform;
}

/** How much the zoom punches scale the video at `time` (1 = not at all). */
export function cutZoomScaleAt(zooms, time) {
  let scale = 1;
  (zooms || []).forEach((z) => {
    if (time < z.at || time >= z.at + z.duration) return;
    const p = applyEasing((time - z.at) / z.duration, 'ease-out');
    scale *= 1 + ZOOM_PUNCH * (1 - p);
  });
  return scale;
}

/** Where zoom punches move the video — what the exporter samples densely. */
export function cutZoomSpans(zooms) {
  return (zooms || []).map((z) => ({ start: z.at, end: z.at + z.duration }));
}
