/**
 * V2.9.68 — SUBJECT FLICKER REVEAL (shared/objects/reveal.js + the object
 * effect 'reveal' in shared/objects/effects.js).
 *
 *  1. The timing: flicker, hold, reveal, then nothing; steady and uneven.
 *  2. The styles and the stored effect: in range, every style valid.
 *  3. The pixels (the ONE draw the preview and the export share): during the
 *     flicker the frame is dark and the person shows on an ON step, lit; on an
 *     OFF step all is dark; during the reveal the dark lifts; after, nothing.
 *  4. A real export (the crossing fixture): the MP4's own frames.
 *
 *   node backend/test_flicker_reveal.js
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import ffmpegPath from 'ffmpeg-static';
import { createCanvas } from '@napi-rs/canvas';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { setExportGpu } from './utils/graphicsCompositor.js';
import { REVEAL_PRESETS, revealTotal, revealStateAt, flickerOnAt } from '../shared/objects/reveal.js';
import { normalizeObjectEffect, resolveObjectEffects, drawObjectEffects, OBJECT_EFFECT_TYPES, OBJECT_EFFECT_LABELS, EFFECT_DEFAULTS, effectMaskTrackKeys } from '../shared/objects/effects.js';
import { buildTrack, normalizeTrack } from '../shared/objects/tracking.js';
import { resolveVideoTransformAtTime } from '../shared/videoTransform.js';

let checks = 0;
const ok = (cond, label) => { assert.ok(cond, label); checks += 1; };
const near = (a, b, tol, label) => ok(Math.abs(a - b) <= tol, `${label} (${a} vs ${b})`);

// --- 1. Timing ---------------------------------------------------------------------------
const a = { speed: 10, flickerLength: 1, flash: 0.8, darkness: 0.9, revealAt: 0.5, revealLength: 1, glow: 0.4, rhythm: 'even' };
near(revealTotal(a), 2.5, 1e-9, 'the whole reveal: flicker + hold + reveal');
ok(revealStateAt(0, a).phase === 'flicker' && revealStateAt(0, a).on, 'it starts in the flicker, the person seen at once');
// 10 a second: each half-step 0.05 s.
ok([0.01, 0.06, 0.11, 0.16].map((t) => revealStateAt(t, a).on).join() === 'true,false,true,false', 'steady: on, off, on, off at the speed');
const off = revealStateAt(0.06, a);
ok(off.cover === 0.9 && off.fill === 0 && off.glow === 0, 'OFF: all dark at the darkness, nothing lit');
const on = revealStateAt(0.01, a);
ok(on.cover === 0.9 && on.fill === 0.8 && on.glow === 0.4, 'ON: the person lit at Flash brightness, with its glow');
const hold = revealStateAt(1.25, a);
ok(hold.phase === 'hold' && hold.on && hold.cover === 0.9, 'hold: the person stays, the room still dark');
near(hold.fill, 0.4, 1e-9, 'and the light dies away across the hold');
ok(revealStateAt(1.5, a).phase === 'reveal', 'then the reveal');
near(revealStateAt(2, a).cover, 0.45, 1e-9, 'halfway through the reveal, half as dark');
ok(revealStateAt(1.75, a).cover > revealStateAt(2.25, a).cover, 'the dark only lifts');
ok(revealStateAt(2.5, a) === null && revealStateAt(-0.1, a) === null, 'nothing before or after');
ok(revealStateAt(1.0, { ...a, revealAt: 0 }).phase === 'reveal', 'no hold: the reveal follows the flicker straight away');
{
  const steps = Array.from({ length: 200 }, (_, i) => flickerOnAt(i * 0.005, 10, 'uneven'));
  const runs = [];
  steps.forEach((s, i) => { if (i === 0 || s !== steps[i - 1]) runs.push(1); else runs[runs.length - 1] += 1; });
  ok(steps[0] === true, 'uneven: still on at once');
  ok(new Set(runs.slice(0, -1)).size > 2, `uneven: the steps are not all one length (${runs.join(',')})`);
  ok(JSON.stringify(steps) === JSON.stringify(Array.from({ length: 200 }, (_, i) => flickerOnAt(i * 0.005, 10, 'uneven'))), 'and the same every time (preview and export agree)');
}

// --- 2. Styles and the stored effect -----------------------------------------------------
ok(OBJECT_EFFECT_TYPES.includes('reveal') && OBJECT_EFFECT_LABELS.reveal === 'Flicker reveal', 'offered in Objects as "Flicker reveal"');
ok(REVEAL_PRESETS.map((p) => p.label).join('|') === 'Rapid strobe|Cinematic flicker|Slow reveal|Light burst', 'the four styles');
REVEAL_PRESETS.forEach((p) => {
  const e = normalizeObjectEffect({ type: 'reveal', trackKey: 'person', start: 0, end: 3, appearance: { ...p.values, preset: p.id } });
  ok(Object.entries(p.values).every(([k, v]) => e.appearance[k] === v), `${p.label}: every value kept`);
});
ok(REVEAL_PRESETS.find((p) => p.id === 'rapid').values.speed > REVEAL_PRESETS.find((p) => p.id === 'slow').values.speed, 'Rapid strobe is faster than Slow reveal');
ok(revealTotal(REVEAL_PRESETS.find((p) => p.id === 'slow').values) > revealTotal(REVEAL_PRESETS.find((p) => p.id === 'rapid').values), 'and Slow reveal takes longer');
const wild = normalizeObjectEffect({ type: 'reveal', trackKey: 'p', start: 0, end: 2, appearance: { speed: 99, darkness: 4, flash: -1, revealLength: 60, rhythm: 'wobbly', preset: 'disco', backColor: 'dark' } });
ok(wild.appearance.speed === 30 && wild.appearance.darkness === 1 && wild.appearance.flash === 0 && wild.appearance.revealLength === 5, 'settings kept in range');
ok(wild.appearance.rhythm === 'uneven' && wild.appearance.preset === 'cinematic' && wild.appearance.backColor === '#000000', 'unknown choices go back to the defaults (Cinematic flicker)');
ok(EFFECT_DEFAULTS.reveal.preset === 'cinematic', 'a new one starts as the Cinematic flicker');
ok(effectMaskTrackKeys([wild]).join() === 'p', 'it asks for the object\'s exact shape');

// --- 3. Pixels ---------------------------------------------------------------------------
const W = 320;
const H = 180;
const box = { x: 0.4, y: 0.3, width: 0.2, height: 0.6 };
const samples = [];
for (let t = 0; t <= 8; t += 0.2) samples.push({ time: +t.toFixed(3), box, confidence: 0.95, state: 'tracked' });
const track = normalizeTrack(buildTrack({
  detection: { id: 'det-person', class: 'person', label: 'Person', time: 0, box, confidence: 0.95 },
  config: {}, samples, gaps: [], ends: { forward: { reason: 'video-end', time: 8 }, backward: { reason: 'video-start', time: 0 } }
}));
const tracks = new Map([['person', track]]);
const placementAt = () => ({ canvasWidth: W, canvasHeight: H, boxWidth: W, boxHeight: H, transform: resolveVideoTransformAtTime({}, 0) });
const reveal = normalizeObjectEffect({ type: 'reveal', trackKey: 'person', label: 'Person', start: 1, end: 3.5, fade: 0, fadeIn: 0, fadeOut: 0, appearance: { ...a, darkness: 1, flash: 1, glow: 0 } });
const frameAt = (t, effect = reveal) => {
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  drawObjectEffects(ctx, resolveObjectEffects([effect], tracks, t, placementAt, W, H), { canvasWidth: W, canvasHeight: H, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
  return ctx.getImageData(0, 0, W, H).data;
};
const px = (d, x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
const corner = [10, 10];
const mid = [W / 2, Math.round(H * 0.6)];
const onStep = frameAt(1.01);
ok(px(onStep, ...corner)[3] === 255 && px(onStep, ...corner)[0] === 0, 'ON step: the room is dark');
ok(px(onStep, ...mid)[0] > 240 && px(onStep, ...mid)[3] === 255, 'ON step: the person is lit white (Flash brightness 100%)');
const offStep = frameAt(1.06);
ok(px(offStep, ...corner)[3] === 255 && px(offStep, ...mid)[3] === 255 && px(offStep, ...mid)[0] < 10, 'OFF step: all dark, the person too');
const asFilmed = frameAt(1.01, normalizeObjectEffect({ ...reveal, appearance: { ...reveal.appearance, flash: 0 } }));
ok(px(asFilmed, ...corner)[3] === 255 && px(asFilmed, ...mid)[3] === 0, 'Flash brightness 0%: the person shows as filmed through the dark');
const holding = frameAt(2.25);
ok(px(holding, ...corner)[3] === 255 && px(holding, ...mid)[3] < 200, 'hold: the room dark, the light on the person fading');
const halfway = frameAt(3);
ok(Math.abs(px(halfway, ...corner)[3] - 128) < 6 && px(halfway, ...mid)[3] === 0, 'halfway through the reveal: the room half dark, the person as filmed');
ok(px(frameAt(3.6), ...corner)[3] === 0 && px(frameAt(0.9), ...corner)[3] === 0, 'before and after: nothing drawn');
{
  const dim = frameAt(1.06, normalizeObjectEffect({ ...reveal, appearance: { ...reveal.appearance, darkness: 0.5 } }));
  ok(Math.abs(px(dim, ...corner)[3] - 128) < 4, 'Background darkness 50%: the room half covered');
  const blue = frameAt(1.06, normalizeObjectEffect({ ...reveal, appearance: { ...reveal.appearance, backColor: '#0000FF' } }));
  ok(px(blue, ...corner)[2] > 240 && px(blue, ...corner)[0] < 10, 'Background colour: the cover in that colour');
}

// --- 4. A real export --------------------------------------------------------------------
{
  setExportGpu(false);
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = path.join(here, '..', 'tests', 'fixtures', 'objects', 'crossing.mp4');
  const VW = 640;
  const VH = 360;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-reveal-'));
  const params = {
    preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke',
    objectEffects: [normalizeObjectEffect({ ...reveal, start: 0.5, end: 3 })], objectEffectTracks: { person: track }
  };
  const out = path.join(work, 'reveal.mp4');
  ok(await tryRenderCaptionsWithGraphics(src, [], params, out, path.join(work, 'frames')) === true, 'the export renders on the graphics path');
  const frame = (t) => {
    const r = spawnSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
    const buf = r.stdout;
    return (x, y) => { const i = (y * VW + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; };
  };
  const dark = (c) => c[0] < 24 && c[1] < 24 && c[2] < 24;
  const white = (c) => c[0] > 220 && c[1] > 220 && c[2] > 220;
  const c = [20, 20];
  const m = [VW / 2, Math.round(VH * 0.6)];
  ok(!dark(frame(3.2)(...c)), 'the shot itself is not dark there (so the checks mean something)');
  const onF = frame(0.52);
  ok(dark(onF(...c)) && white(onF(...m)), 'ON step in the file: the room dark, the person white');
  const offF = frame(0.57);
  ok(dark(offF(...c)) && dark(offF(...m)), 'OFF step in the file: all dark');
  const revealing = frame(2.5);
  ok(!dark(revealing(...c)) && revealing(...c)[0] < frame(3.2)(...c)[0], 'during the reveal in the file: the room coming up, still dimmer');
  ok(!dark(frame(3.2)(...c)) && !white(frame(3.2)(...m)), 'after: the whole shot');
  fs.rmSync(work, { recursive: true, force: true });
}

console.log(`All ${checks} flicker reveal checks passed.`);
