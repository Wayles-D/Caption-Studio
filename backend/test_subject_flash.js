/**
 * V2.9.37 — SUBJECT FLASH at a cut (shared/cutEffects.js + shared/objects/effects.js).
 *
 *  1. The settings: made safe, kept per cut, every cut or one cut.
 *  2. The beats: ON, OFF, ON… then the whole shot — the same for every caller.
 *  3. The object effects it is drawn as: one per cut and per object; picking
 *     objects narrows it; a cut without it makes none.
 *  4. The sound at each cut.
 *  6. A real export (the crossing fixture, cut at 2 s): the MP4's own frames
 *     flash at the cut and are the plain shot after it.
 *  5. The pixels (the ONE draw the preview and the export share): on an ON
 *     beat the frame is covered and the object shows through, lit; on an OFF
 *     beat all of it is covered; after the flash nothing is drawn.
 *
 *   node backend/test_subject_flash.js
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import ffmpegPath from 'ffmpeg-static';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { setExportGpu } from './utils/graphicsCompositor.js';
import { createCanvas } from '@napi-rs/canvas';
import {
  cutsWithEffects, normalizeCutEffect, normalizeCutEffects, cutEffectFor, subjectFlashBeat, cutFlashObjectEffects, cutFlashSounds,
  isCutFlashEffect, SUBJECT_FLASH_DURATION, CUT_EFFECTS, normalizeSubjectFlash
} from '../shared/cutEffects.js';
import { normalizeObjectEffect, resolveObjectEffects, drawObjectEffects, OBJECT_EFFECT_TYPES, effectMaskTrackKeys } from '../shared/objects/effects.js';
import { buildTrack, normalizeTrack } from '../shared/objects/tracking.js';
import { resolveVideoTransformAtTime } from '../shared/videoTransform.js';

let checks = 0;
const ok = (cond, label) => { assert.ok(cond, label); checks += 1; };

// --- 1. Settings ------------------------------------------------------------------
ok(CUT_EFFECTS.some((e) => e.id === 'subject-flash'), 'Subject flash is offered with the cut effects');
const plain = normalizeCutEffect({ type: 'subject-flash' });
ok(plain.duration === SUBJECT_FLASH_DURATION.default, 'it starts at its own length');
ok(plain.flash.flashes === 3 && plain.flash.look === 'lit' && plain.flash.sound === 'flicker-1' && plain.flash.objects.length === 0, 'with sensible settings: 3 flashes, lit, a flicker, every object');
const wild = normalizeCutEffect({ type: 'subject-flash', duration: 9, flash: { flashes: 40, look: 'neon', color: 'red', backColor: '#123456', opacity: 3, sound: 'boom', objects: ['a', 'a', 7, ''] } });
ok(wild.duration === SUBJECT_FLASH_DURATION.max, 'its length is kept in range');
ok(wild.flash.flashes === 8 && wild.flash.look === 'lit' && wild.flash.color === '#FFFFFF' && wild.flash.backColor === '#123456' && wild.flash.opacity === 1 && wild.flash.sound === 'flicker-1', 'every setting is kept in range or put back to its default');
ok(JSON.stringify(wild.flash.objects) === '["a"]', 'the picked objects are kept once each, junk dropped');
const kept = normalizeCutEffect({ type: 'zoom-punch', flash: { flashes: 5 } });
ok(kept.flash.flashes === 5, 'its settings survive trying another choice');

// --- 2. Beats ----------------------------------------------------------------------
const beats = [0, 0.09, 0.11, 0.21, 0.31, 0.41, 0.51, 0.59].map((t) => subjectFlashBeat(t, 0.6, 3)?.on);
ok(JSON.stringify(beats) === '[true,true,false,true,false,true,false,false]', 'ON, OFF, ON, OFF, ON, OFF across the length');
ok(subjectFlashBeat(0.6, 0.6, 3) === null && subjectFlashBeat(-0.01, 0.6, 3) === null, 'nothing before the cut or once it is over');

// --- 3. The object effects ----------------------------------------------------------
const segments = [
  { id: 'A', timelineStart: 0, timelineEnd: 2, sourceIn: 0, sourceOut: 2 },
  { id: 'B', timelineStart: 2, timelineEnd: 4, sourceIn: 3, sourceOut: 5 },
  { id: 'C', timelineStart: 4, timelineEnd: 6, sourceIn: 6, sourceOut: 8 }
];
const objects = [{ trackKey: 'person', label: 'Person' }, { trackKey: 'car', label: 'Car' }];
const every = { all: { type: 'subject-flash', duration: 0.6, flash: {} }, bySegment: {} };
const cuts = cutsWithEffects(segments, every);
ok(cuts.length === 2 && cuts.every((c) => c.flash), 'every cut carries its flash settings');
const fx = cutFlashObjectEffects(cuts, objects);
ok(fx.length === 4, 'one effect per cut and per object');
ok(fx.every(isCutFlashEffect) && fx.every((e) => e.type === 'flash'), 'all marked as made by a subject flash');
ok(fx.filter((e) => e.trackKey === 'person').map((e) => e.start).join(',') === '2,4', 'each starts at its cut');
const normalized = fx.map(normalizeObjectEffect);
ok(normalized.every(Boolean), 'each is a valid object effect');
ok(Math.abs(normalized[0].end - normalized[0].start - 0.6) < 1e-9 && normalized[0].fadeIn === 0, 'as long as the flash, with no fade');
ok(!OBJECT_EFFECT_TYPES.includes('flash'), 'not offered to add by hand in Objects');
ok(effectMaskTrackKeys(normalized).length === 2, 'it asks for the objects\' exact shapes');
const onlyCar = { all: { type: 'subject-flash', duration: 0.6, flash: { objects: ['car'] } }, bySegment: { C: { type: 'none' } } };
const narrowed = cutFlashObjectEffects(cutsWithEffects(segments, onlyCar), objects);
ok(narrowed.length === 1 && narrowed[0].trackKey === 'car' && narrowed[0].start === 2, 'picking the car flashes only the car, and a cut set to None has none');
const oneCut = { all: null, bySegment: { C: { type: 'subject-flash', duration: 0.4, flash: { flashes: 2, look: 'silhouette' } } } };
ok(cutEffectFor(oneCut, 'C').flash.look === 'silhouette' && cutFlashObjectEffects(cutsWithEffects(segments, oneCut), objects).every((e) => e.start === 4), 'one cut on its own keeps its own settings');
ok(normalizeCutEffects(oneCut).bySegment.C.flash.flashes === 2, 'and they are stored with it');

// --- 4. Sounds -------------------------------------------------------------------------
const sounds = cutFlashSounds(cuts);
ok(sounds.length === 2 && sounds[0].soundId === 'flicker-1' && sounds[0].startTime === 2 && Math.abs(sounds[0].duration - 0.75) < 1e-9, 'a flicker at each cut, as long as the flash and a little ring');
ok(cutFlashSounds(cutsWithEffects(segments, { all: { type: 'subject-flash', flash: { sound: 'none' } } })).length === 0, '"No sound" places none');

// --- 5. Pixels --------------------------------------------------------------------------
const W = 320;
const H = 180;
// A tracked object standing still in the middle: x 40-60%, y 30-90%.
const box = { x: 0.4, y: 0.3, width: 0.2, height: 0.6 };
const samples = [];
for (let t = 0; t <= 8; t += 0.2) samples.push({ time: +t.toFixed(3), box, confidence: 0.95, state: 'tracked' });
const track = normalizeTrack(buildTrack({
  detection: { id: 'det-person', class: 'person', label: 'Person', time: 0, box, confidence: 0.95 },
  config: {}, samples, gaps: [], ends: { forward: { reason: 'video-end', time: 8 }, backward: { reason: 'video-start', time: 0 } }
}));
const tracks = new Map([['person', track]]);
const placementAt = () => ({ canvasWidth: W, canvasHeight: H, boxWidth: W, boxHeight: H, transform: resolveVideoTransformAtTime({}, 0) });
const personFlash = normalized.filter((e) => e.trackKey === 'person');
const frameAt = (t) => {
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  const resolved = resolveObjectEffects(personFlash, tracks, t, placementAt, W, H);
  drawObjectEffects(ctx, resolved, { canvasWidth: W, canvasHeight: H, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
  return ctx.getImageData(0, 0, W, H).data;
};
const px = (d, x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
const onBeat = frameAt(2.05);
ok(px(onBeat, 10, 10)[3] === 255 && px(onBeat, 10, 10)[0] === 0, 'ON: the rest of the frame is covered in the background colour');
const inside = px(onBeat, W / 2, Math.round(H * 0.6));
ok(inside[3] === 255 && inside[0] > 240 && inside[1] > 240 && inside[2] > 240, 'ON: the object is solid white in its own shape (Colour on the object 100%)');
// Colour on the object at 0%: the object as filmed shows through the cover.
{
  const asFilmed = cutFlashObjectEffects(cutsWithEffects(segments, { all: { type: 'subject-flash', duration: 0.6, flash: { brightness: 0 } } }), objects)
    .filter((e) => e.trackKey === 'person').map(normalizeObjectEffect);
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  drawObjectEffects(ctx, resolveObjectEffects(asFilmed, tracks, 2.05, placementAt, W, H), { canvasWidth: W, canvasHeight: H, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
  const d = ctx.getImageData(0, 0, W, H).data;
  ok(px(d, W / 2, Math.round(H * 0.6))[3] < 128, 'Colour on the object 0%: the object shows as filmed through the cover');
  ok(normalizeSubjectFlash({ brightness: 0.4 }).brightness === 0.4 && normalizeSubjectFlash({}).brightness === 1 && normalizeSubjectFlash({ brightness: 7 }).brightness === 1, 'Colour on the object: kept, solid by default, held to 0–100%');
}
const offBeat = frameAt(2.15);
ok(px(offBeat, 10, 10)[3] === 255 && px(offBeat, W / 2, Math.round(H * 0.6))[3] === 255, 'OFF: the frame and the object are covered');
const after = frameAt(2.7);
ok(px(after, 10, 10)[3] === 0 && px(after, W / 2, Math.round(H * 0.6))[3] === 0, 'after the flash: the whole shot, nothing drawn');
const before = frameAt(1.9);
ok(px(before, 10, 10)[3] === 0, 'before the cut: nothing drawn');
// A silhouette: the object becomes a solid shape in the flash colour.
const silhouette = cutFlashObjectEffects(cutsWithEffects(segments, { all: { type: 'subject-flash', duration: 0.6, flash: { look: 'silhouette', color: '#FF0000', opacity: 0.5 } } }), objects)
  .filter((e) => e.trackKey === 'person').map(normalizeObjectEffect);
{
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  drawObjectEffects(ctx, resolveObjectEffects(silhouette, tracks, 2.05, placementAt, W, H), { canvasWidth: W, canvasHeight: H, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
  const d = ctx.getImageData(0, 0, W, H).data;
  const mid = px(d, W / 2, Math.round(H * 0.6));
  ok(mid[0] > 200 && mid[1] < 60 && mid[3] > 200, 'Silhouette: the object is a solid shape in the flash colour');
  ok(Math.abs(px(d, 10, 10)[3] - 128) < 4, 'and the cover follows its opacity (50%)');
}

// --- 5b. Segmented, but hidden at this moment (V2.9.39) -------------------------------
// Where the object's segmentation spans a moment but gives no mask there (it
// is hidden, or not itself), a shape effect draws NOTHING for it — not its
// tracked box. Without any segmentation the box still stands in.
{
  const noMask = () => null;
  const covered = () => true;
  const draw = (effects, t, shapeCoveredAt) => {
    const c = createCanvas(W, H);
    const ctx = c.getContext('2d');
    const resolved = resolveObjectEffects(effects, tracks, t, placementAt, W, H, undefined, noMask, t, shapeCoveredAt);
    drawObjectEffects(ctx, resolved, { canvasWidth: W, canvasHeight: H, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
    return { d: ctx.getImageData(0, 0, W, H).data, resolved };
  };
  const centre = [W / 2, Math.round(H * 0.6)];
  const flicker = [normalizeObjectEffect({ id: 'fl', type: 'flicker', trackKey: 'person', label: 'Person', start: 0, end: 8, fade: 0, fadeIn: 0, fadeOut: 0, keyframes: [{ t: 0, easing: 'steps(1)', values: { opacity: 1 } }] })];
  const hidden = draw(flicker, 3, covered);
  ok(hidden.resolved[0]?.shapeHidden === true, 'hidden here: the item says so');
  ok(px(hidden.d, ...centre)[3] === 0, 'Flicker, segmented but hidden here: nothing drawn (no white box)');
  const unsegmented = draw(flicker, 3, null);
  ok(!unsegmented.resolved[0]?.shapeHidden && px(unsegmented.d, ...centre)[3] > 240, 'Flicker, never segmented: its box still stands in');
  const flashHidden = draw(personFlash, 2.05, covered);
  const at = px(flashHidden.d, ...centre);
  ok(at[3] === 255 && Math.max(at[0], at[1], at[2]) < 30, 'Subject flash, hidden on an ON beat: the cover hides it (black, no white box)');
  ok(px(draw(personFlash, 2.05, null).d, ...centre)[0] > 240, 'Subject flash, never segmented: its box still flashes white');
}

// --- 6. A real export -------------------------------------------------------------------
{
  setExportGpu(false);
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = path.join(here, '..', 'tests', 'fixtures', 'objects', 'crossing.mp4');
  const VW = 640;
  const VH = 360;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-subject-flash-'));
  // Cut at 2 s on the timeline: source 0-2 s, then 2.5-4 s.
  const videoEdits = { segments: [{ id: 'P1', sourceIn: 0, sourceOut: 2 }, { id: 'P2', sourceIn: 2.5, sourceOut: 4 }] };
  const exportCuts = cutsWithEffects([
    { id: 'P1', timelineStart: 0, timelineEnd: 2, sourceIn: 0, sourceOut: 2 },
    { id: 'P2', timelineStart: 2, timelineEnd: 3.5, sourceIn: 2.5, sourceOut: 4 }
  ], { all: { type: 'subject-flash', duration: 0.6, flash: { flashes: 3 } } });
  const objectEffects = cutFlashObjectEffects(exportCuts, [{ trackKey: 'person', label: 'Person' }]).map(normalizeObjectEffect);
  const params = {
    preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke',
    videoEdits, cutEffects: { all: { type: 'subject-flash', duration: 0.6 } }, objectEffects, objectEffectTracks: { person: track }
  };
  const out = path.join(work, 'flash.mp4');
  ok(await tryRenderCaptionsWithGraphics(src, [], params, out, path.join(work, 'frames')) === true, 'the export renders on the graphics path');
  const frame = (t) => {
    const r = spawnSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
    const buf = r.stdout;
    return (x, y) => { const i = (y * VW + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; };
  };
  const dark = (c) => c[0] < 24 && c[1] < 24 && c[2] < 24;
  const corner = [20, 20];
  const mid = [VW / 2, Math.round(VH * 0.6)];
  const plainCorner = frame(3.0)(...corner);
  ok(!dark(plainCorner), 'the shot itself is not dark there (so the checks mean something)');
  const on = frame(2.05);
  ok(dark(on(...corner)) && !dark(on(...mid)), 'ON beat in the file: the frame covered, the object showing');
  const off = frame(2.12);
  ok(dark(off(...corner)) && dark(off(...mid)), 'OFF beat in the file: all covered');
  const later = frame(3.0);
  ok(!dark(later(...corner)) && !dark(later(...mid)), 'after the flash: the whole shot');
  const earlier = frame(1.5);
  ok(!dark(earlier(...corner)), 'before the cut: the shot as it was');
  fs.rmSync(work, { recursive: true, force: true });
}

console.log(`✓ Subject flash: ${checks} checks passed`);
