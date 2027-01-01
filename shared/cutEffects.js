/**
 * EFFECTS AT THE TALKING HEAD'S OWN CUTS (Scenes part 2) — what happens to
 * the picture at a join in the edit list (shared/timelineMap.js): a zoom
 * punch, a white flash, a blur that sharpens, or a glitch.
 *
 * The EFFECTS are one-sided: they only need the picture AFTER the cut.
 *
 * TRANSITIONS (V2.9.35, docs/cut-transitions-plan.md) show both shots: from
 * the cut, for the transition's length, the OUTGOING shot is drawn over the
 * incoming one as a made-up scene whose background is the talking head at the
 * outgoing shot's own time (it keeps playing past its cut point, on the
 * footage that was cut out), and whose "going out" is the transition picked —
 * so it peels off, slides away, fades or shatters, and the incoming shot is
 * revealed under it. The cut itself, the voice and every time stay as they are.
 * Where there is no footage after the cut point (the end of the file, or a
 * plain split where the next shot carries straight on) it holds its last frame.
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
import { currentSoundId } from './soundRegistry.js';
import { applyEasing } from './motion/easing.js';
import { normalizeWarp, JOIN_LEAD } from './smoothJoin.js';

export const CUT_EFFECTS = [
  { id: 'none', label: 'None', description: 'A plain cut.' },
  { id: 'zoom-punch', label: 'Zoom punch', description: 'The new shot jumps closer, then settles.' },
  { id: 'flash', label: 'Flash', description: 'A white flash over the cut.' },
  { id: 'blur', label: 'Blur', description: 'The new shot starts soft and sharpens.' },
  { id: 'glitch', label: 'Glitch', description: 'The new shot tears in.' },
  // V2.9.37: the trending "subject flash" — see subjectFlashBeat below.
  { id: 'subject-flash', label: 'Subject flash', description: 'Your chosen object flashes on its own, then the whole shot shows.' }
];

export const CUT_EFFECT_DURATION = { min: 0.15, max: 1, default: 0.3 };

/**
 * SUBJECT FLASH (V2.9.37) — the edit people make by hand: at the cut, the
 * person (or car, or anything tracked in Objects) strobes on its own against
 * a dark frame a few times, then the whole shot shows. It is drawn by the
 * object-effects pipeline (shared/objects/effects.js, type 'flash'), on the
 * object's own cut-out shape, from object effects made on the fly per cut
 * (cutFlashObjectEffects) — never stored, so moving a cut moves its flash.
 *
 *   flashes    how many times the object flashes (1-8)
 *   look       'lit': the object as filmed, lit with the flash colour;
 *              'silhouette': a solid shape in the flash colour
 *   color      the flash colour
 *   backColor  what covers the rest of the frame while it flashes
 *   opacity    how strongly the rest of the frame is covered (0-1)
 *   sound      a sound at the cut: 'none' or a library sound id
 *   objects    the tracked objects that flash (track keys); empty = every one
 */
export const SUBJECT_FLASH_DURATION = { min: 0.2, max: 2, default: 0.6 };
export const SUBJECT_FLASH_LOOKS = ['lit', 'silhouette'];
export const SUBJECT_FLASH_SOUNDS = [
  { id: 'none', label: 'No sound' },
  { id: 'flicker-1', label: 'Flicker (1)' },
  { id: 'flicker-2', label: 'Flicker (2)' },
  { id: 'camera-shutter', label: 'Camera shutter' }
];
/**
 * `brightness`: how much of the flash colour fills the object, 0 (the object
 * as filmed) to 1 (solid — a person gone fully white). `opacity`: how much
 * the rest of the frame is covered.
 */
export const SUBJECT_FLASH_DEFAULTS = { flashes: 3, look: 'lit', color: '#FFFFFF', backColor: '#000000', opacity: 1, brightness: 1, sound: 'flicker-1', objects: [] };

const isHex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

/** A subject flash's settings made safe. */
export function normalizeSubjectFlash(raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const d = SUBJECT_FLASH_DEFAULTS;
  return {
    flashes: Math.round(clamp(finite(f.flashes, d.flashes), 1, 8)),
    look: SUBJECT_FLASH_LOOKS.includes(f.look) ? f.look : d.look,
    color: isHex(f.color) ? f.color : d.color,
    backColor: isHex(f.backColor) ? f.backColor : d.backColor,
    opacity: clamp(finite(f.opacity, d.opacity), 0, 1),
    brightness: clamp(finite(f.brightness, d.brightness), 0, 1),
    sound: SUBJECT_FLASH_SOUNDS.some((o) => o.id === currentSoundId(f.sound)) ? currentSoundId(f.sound) : d.sound,
    objects: Array.isArray(f.objects) ? [...new Set(f.objects.filter((k) => typeof k === 'string' && k).map((k) => k.slice(0, 300)))] : []
  };
}

/**
 * Where a subject flash is at `t` seconds into it: the span is cut into two
 * beats per flash — ON (only the object shows, lit) then OFF (the frame is
 * covered) — and the whole shot shows once it is over. Null outside it.
 * The preview, the export and the cards all ask this one function.
 */
export function subjectFlashBeat(t, duration, flashes) {
  if (!(duration > 0) || t < 0 || t >= duration) return null;
  const beats = 2 * Math.max(1, Math.round(flashes) || 1);
  const index = Math.min(beats - 1, Math.floor((t / duration) * beats));
  return { on: index % 2 === 0, index, beats };
}

/** The length range a cut's choice takes. */
export function cutDurationRange(type) {
  if (type === 'subject-flash') return SUBJECT_FLASH_DURATION;
  return isCutTransition(type) ? CUT_TRANSITION_DURATION : CUT_EFFECT_DURATION;
}

// The transitions: each one the scene transition of the same name, played as
// the outgoing shot leaves (shared/scene.js drawSceneTransition).
export const CUT_TRANSITIONS = [
  // V2.9.137: for a pause or a repeat taken out of someone talking (shared/smoothJoin.js).
  { id: 'tr-smooth', scene: 'smooth', label: 'Smooth', description: 'The last picture melts into the next, so a cut in talking is hard to see.' },
  { id: 'tr-peel', scene: 'peel', label: 'Page peel', description: 'The last shot peels off like a page and the next is underneath.' },
  { id: 'tr-fade', scene: 'fade', label: 'Crossfade', description: 'The last shot fades into the next.' },
  { id: 'tr-slide-left', scene: 'slide-right', label: 'Slide left', description: 'The last shot slides away to the left over the next.' },
  { id: 'tr-slide-right', scene: 'slide-left', label: 'Slide right', description: 'The last shot slides away to the right over the next.' },
  { id: 'tr-slide-up', scene: 'slide-down', label: 'Slide up', description: 'The last shot slides away upward over the next.' },
  { id: 'tr-slide-down', scene: 'slide-up', label: 'Slide down', description: 'The last shot drops away over the next.' },
  // A push: the next shot comes in from the other side, pushing the last one out.
  { id: 'tr-push-left', scene: 'push-right', label: 'Push left', description: 'The next shot comes in from the right and pushes the last one out.' },
  { id: 'tr-push-right', scene: 'push-left', label: 'Push right', description: 'The next shot comes in from the left and pushes the last one out.' },
  { id: 'tr-push-up', scene: 'push-down', label: 'Push up', description: 'The next shot rises in and pushes the last one up and away.' },
  { id: 'tr-push-down', scene: 'push-up', label: 'Push down', description: 'The next shot drops in and pushes the last one down and away.' },
  { id: 'tr-zoom', scene: 'zoom', label: 'Zoom out', description: 'The last shot shrinks and fades into the next.' },
  { id: 'tr-blur', scene: 'blur', label: 'Blur through', description: 'The last shot blurs away into the next.' },
  { id: 'tr-shards', scene: 'shards', label: 'Shatter', description: 'The last shot breaks into pieces that fly off.' },
  { id: 'tr-wipe', scene: 'wipe', label: 'Colour wipe', description: 'A wave of colour sweeps the last shot away.' },
  { id: 'tr-glitch', scene: 'glitch', label: 'Glitch out', description: 'The last shot tears and flickers away.' }
];
export const CUT_TRANSITION_DURATION = { min: 0.15, max: 1.5, default: 0.5 };
const TRANSITION_SCENE = new Map(CUT_TRANSITIONS.map((t) => [t.id, t.scene]));
/** Whether a cut's choice is a transition between the two shots (not a one-sided effect). */
export const isCutTransition = (type) => TRANSITION_SCENE.has(type);

const EFFECT_IDS = new Set([...CUT_EFFECTS.map((e) => e.id), ...TRANSITION_SCENE.keys()]);
const ZOOM_PUNCH = 0.14;
const CUT_SCENE_PREFIX = 'cutfx-';

const finite = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** One cut's effect made safe. */
export function normalizeCutEffect(raw) {
  const e = raw && typeof raw === 'object' ? raw : {};
  const type = EFFECT_IDS.has(e.type) ? e.type : 'none';
  const range = cutDurationRange(type);
  const out = { type, duration: clamp(finite(e.duration, range.default), range.min, range.max) };
  // The flash's own settings, kept while another choice is tried, so going
  // back to Subject flash finds them as they were.
  if (type === 'subject-flash' || e.flash) out.flash = normalizeSubjectFlash(e.flash);
  // A transition's sound (V2.9.40): a plain cut, or a crossfade over its length.
  if (e.sound === 'crossfade') out.sound = 'crossfade';
  // A smooth cut's bend, and the cut it was worked out for (source seconds).
  const warp = type === 'tr-smooth' ? normalizeWarp(e.warp) : null;
  if (warp) out.warp = { ...warp, out: finite(e.warp.out, 0), in: finite(e.warp.in, 0) };
  return out;
}

/** The choices for a transition's sound. */
export const CUT_SOUNDS = [
  { id: 'cut', label: 'Cut', description: 'The sound cuts straight to the new shot.' },
  { id: 'crossfade', label: 'Crossfade', description: 'The old shot\'s sound fades out as the new one fades in.' }
];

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
 * A transition also carries `outgoing`: where the last shot plays from in the
 * file ({ from, speed, end }; speed 0 = its last frame held). `sourceDuration`
 * (when known) stops it at the end of the file.
 */
export function cutsWithEffects(segments, cutEffects, sourceDuration = Infinity) {
  if (!normalizeCutEffects(cutEffects) || !Array.isArray(segments)) return [];
  const out = [];
  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.blank || segments[i - 1].blank) continue;
    const fx = cutEffectFor(cutEffects, seg.id);
    if (fx.type === 'none') continue;
    const room = seg.timelineEnd - seg.timelineStart;
    const duration = Math.min(fx.duration, room);
    if (duration <= 0.02) continue;
    if (!isCutTransition(fx.type)) { out.push({ segmentId: seg.id, at: seg.timelineStart, type: fx.type, duration, ...(fx.type === 'subject-flash' ? { flash: fx.flash || normalizeSubjectFlash(null) } : {}) }); continue; }
    if (fx.type === 'tr-smooth') {
      // Its last picture, held and bent: no more of what was cut out is seen.
      const from = Math.max(segments[i - 1].sourceIn, segments[i - 1].sourceOut - HOLD_INSIDE);
      // Trimmed since: the bend was for another pair of pictures, so it only fades.
      const same = fx.warp && Math.abs(fx.warp.out - segments[i - 1].sourceOut) < 0.06 && Math.abs(fx.warp.in - seg.sourceIn) < 0.06;
      const lead = Math.min(JOIN_LEAD, (segments[i - 1].timelineEnd - segments[i - 1].timelineStart) / 2);
      out.push({ segmentId: seg.id, at: seg.timelineStart - lead, type: fx.type, duration: duration + lead, outgoing: { from, speed: 0, end: from }, ...(same ? { warp: fx.warp } : {}) });
      continue;
    }
    const outgoing = outgoingShot(segments[i - 1], seg, sourceDuration);
    // A crossfade needs sound after the cut point: none for a held last frame.
    const sound = fx.sound === 'crossfade' && outgoing.speed > 0 ? { sound: 'crossfade' } : {};
    out.push({ segmentId: seg.id, at: seg.timelineStart, type: fx.type, duration, outgoing, ...sound });
  }
  return out;
}

/**
 * The cuts whose sound crossfades (V2.9.40): [{ at, duration }], in timeline
 * time — what the export's sound join (backend/utils/editedSource.js) and the
 * preview (src/js/components/cutOutgoing.js) crossfade. Given the SOUND's
 * pieces (V2.9.24: the picture can be cut on its own), only where the sound
 * is cut too: a picture-only cut has one sound running on, nothing to fade.
 */
export function cutSoundCrossfades(cuts, soundSegments = null) {
  return (cuts || []).filter((c) => c.sound === 'crossfade' && (!soundSegments || soundCutAt(soundSegments, c.at)))
    .map((c) => ({ at: c.at, duration: c.duration }));
}

/** Whether the sound jumps at `at` (timeline time): a join between two kept pieces that do not carry on. */
function soundCutAt(segments, at) {
  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i];
    const prev = segments[i - 1];
    if (Math.abs(seg.timelineStart - at) >= 0.02) continue;
    return !seg.blank && !prev.blank && Math.abs(seg.sourceIn - prev.sourceOut) >= 0.002;
  }
  return false;
}

// A frame's worth (at 30 fps): a held frame sits this far inside its shot.
const HOLD_INSIDE = 1 / 30;

/**
 * Where the outgoing shot plays from during a transition: straight on from
 * its cut point at its own speed, on the footage that was cut out — or its
 * last frame held when there is none (the file ends, or the next shot is that
 * very footage, a plain split).
 */
function outgoingShot(prev, next, sourceDuration) {
  const from = prev.sourceOut;
  // The file's end, or the end of the one video it came from when several were put together.
  const last = Math.min(Number.isFinite(sourceDuration) && sourceDuration > 0 ? sourceDuration : Infinity, prev.clipOut ?? Infinity);
  const end = last - HOLD_INSIDE;
  const carriesOn = Math.abs(next.sourceIn - prev.sourceOut) < 0.002;
  if (carriesOn || from >= end) return { from: Math.max(prev.sourceIn, from - HOLD_INSIDE), speed: 0, end: Math.max(prev.sourceIn, from - HOLD_INSIDE) };
  return { from, speed: prev.speed > 0 ? prev.speed : 1, end };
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
    if (isCutTransition(cut.type) && cut.outgoing) {
      // The outgoing shot, over the incoming one, leaving by the transition picked.
      return [{ ...base, ...(cut.warp ? { warp: cut.warp } : {}), background: { type: 'speaker', blur: 0, dim: 0, source: cut.outgoing }, transition: { in: { type: 'cut' }, out: { type: TRANSITION_SCENE.get(cut.type), duration: cut.duration } } }];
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

/**
 * The zoom punches, attached to the video transform as `cutZooms`
 * (resolveVideoTransformAtTime reads them) — and the push transitions, which
 * move the incoming video in as the outgoing shot leaves, added to its
 * `scenePushes` like a scene's push (shared/scene.js scenePushOffsetAt).
 */
export function withCutZooms(videoTransform, cuts) {
  const zooms = (cuts || []).filter((c) => c.type === 'zoom-punch').map((c) => ({ at: c.at, duration: c.duration }));
  const pushes = cutEffectScenes((cuts || []).filter((c) => /^tr-push-/.test(c.type)))
    .map((el) => ({ kind: 'interlude', start: el.start, end: el.end, transition: el.transition, fromCut: true }));
  if (!zooms.length && !pushes.length) return videoTransform;
  return {
    ...(videoTransform || {}),
    ...(zooms.length ? { cutZooms: zooms } : {}),
    ...(pushes.length ? { scenePushes: [...(videoTransform?.scenePushes || []), ...pushes] } : {})
  };
}

/**
 * The video transform as the OUTGOING shot of a transition sees it: without
 * the pushes the transitions themselves make (the outgoing shot moves by its
 * own scene transition; the push moves only the incoming video).
 */
export function withoutCutPushes(videoTransform) {
  const pushes = videoTransform?.scenePushes;
  if (!pushes?.some((p) => p.fromCut)) return videoTransform;
  return { ...videoTransform, scenePushes: pushes.filter((p) => !p.fromCut) };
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

/**
 * The object effects a subject flash is drawn as: one per cut and per object
 * that flashes there — `objects` the project's tracked objects
 * ([{ trackKey, label }]); a cut that names none flashes every one. Raw
 * records, made whole by normalizeObjectEffect wherever they are drawn.
 */
export function cutFlashObjectEffects(cuts, objects) {
  const list = Array.isArray(objects) ? objects : [];
  return (cuts || []).filter((c) => c.type === 'subject-flash').flatMap((cut) => {
    const flash = cut.flash || normalizeSubjectFlash(null);
    const chosen = flash.objects.length ? list.filter((o) => flash.objects.includes(o.trackKey)) : list;
    return chosen.map((o) => ({
      id: `cutflash-${cut.segmentId}-${o.trackKey}`.slice(0, 200),
      type: 'flash',
      trackKey: o.trackKey,
      label: o.label || 'Object',
      start: cut.at,
      end: cut.at + cut.duration,
      enabled: true,
      fade: 0,
      fadeIn: 0,
      fadeOut: 0,
      appearance: { shape: 'object', flashes: flash.flashes, look: flash.look, color: flash.color, backColor: flash.backColor, opacity: flash.opacity, brightness: flash.brightness }
    }));
  });
}

/** Whether an object effect is one a subject flash made (never listed, never edited). */
export function isCutFlashEffect(effect) {
  return typeof effect?.id === 'string' && effect.id.startsWith('cutflash-');
}

/** The sounds subject flashes ask for: [{ soundId, startTime, duration, eventKey }], one per cut. */
export function cutFlashSounds(cuts) {
  return (cuts || []).filter((c) => c.type === 'subject-flash' && c.flash && c.flash.sound !== 'none').map((cut) => ({
    soundId: cut.flash.sound,
    startTime: cut.at,
    // As long as the flashing, and a little ring after it.
    duration: Math.round((cut.duration + 0.15) * 1000) / 1000,
    eventKey: `cutflash-${cut.segmentId}`
  }));
}
