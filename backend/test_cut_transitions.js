/**
 * TRANSITIONS AT A CUT (V2.9.35, shared/cutEffects.js, docs/cut-transitions-plan.md):
 * the model and the drawing, without ffmpeg (the real export is
 * test_interlude_export.js Test 13b).
 *   - a transition is stored like an effect, with its own length range;
 *   - the outgoing shot plays on from its cut point at its own speed, or
 *     holds its last frame (a plain split, the end of the file);
 *   - it is a made-up scene leaving by the scene transition of the same idea;
 *   - a push moves the incoming video (scenePushes), not the outgoing shot;
 *   - the outgoing shot is drawn exactly where the video sits (a landscape
 *     video in a tall frame, scaled, with rounded corners), nothing around it.
 */
import assert from 'assert';
import { createCanvas } from '@napi-rs/canvas';
import {
  CUT_TRANSITIONS, CUT_TRANSITION_DURATION, normalizeCutEffect, cutsWithEffects, cutEffectScenes, withCutZooms, withoutCutPushes, isCutTransition
} from '../shared/cutEffects.js';
import { resolveSegments, normalizeVideoEdits, trimSegmentEdge, splitEditsAt } from '../shared/timelineMap.js';
import { paintScene, speakerSourceTime, normalizeSceneBackground } from '../shared/scene.js';
import { resolveVideoTransformAtTime } from '../shared/videoTransform.js';
import { normalizeTextElementList } from '../shared/textElement.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// 1. Stored like an effect.
ok(CUT_TRANSITIONS.length >= 15 && CUT_TRANSITIONS.every((t) => isCutTransition(t.id)), 'fifteen transitions, each one known');
ok(normalizeCutEffect({ type: 'tr-peel', duration: 9 }).duration === CUT_TRANSITION_DURATION.max, 'a transition can run up to 1.5 s');
ok(normalizeCutEffect({ type: 'flash', duration: 9 }).duration === 1, 'an effect still stops at 1 s');
ok(normalizeCutEffect({ type: 'tr-nope' }).type === 'none', 'an unknown one is a plain cut');

// 2. The outgoing shot.
const segs = resolveSegments({ segments: [{ id: 'a', sourceIn: 0, sourceOut: 1.5 }, { id: 'b', sourceIn: 2.5, sourceOut: 4 }, { id: 'c', sourceIn: 4, sourceOut: 5, speed: 2 }, { id: 'd', sourceIn: 6, sourceOut: 7 }] }, 7);
const cuts = cutsWithEffects(segs, { all: { type: 'tr-peel', duration: 0.6 } }, 7);
ok(cuts.length === 3, 'every cut gets it');
ok(cuts[0].outgoing.from === 1.5 && cuts[0].outgoing.speed === 1, 'after a removed stretch the outgoing shot plays on from its cut point');
ok(cuts[1].outgoing.speed === 0 && near(cuts[1].outgoing.from, 4 - 1 / 30), 'a plain split (the next shot IS that footage) holds the last frame instead');
ok(cuts[2].outgoing.from === 5 && cuts[2].outgoing.speed === 2, 'a sped-up shot plays on at its own speed');
const atEnd = cutsWithEffects(resolveSegments({ segments: [{ id: 'a', sourceIn: 3, sourceOut: 7 }, { id: 'b', sourceIn: 0, sourceOut: 2 }] }, 7), { all: { type: 'tr-fade', duration: 0.5 } }, 7);
ok(atEnd[0].outgoing.speed === 0, 'a shot that ends with the file holds its last frame');
{ // Several videos put together (V2.9.142): a shot never plays on into the next video of the file.
  const list = { segments: [{ id: 'a', sourceIn: 0, sourceOut: 3, clipIn: 0, clipOut: 3.2 }, { id: 'b', sourceIn: 3.6, sourceOut: 6, clipIn: 3.2, clipOut: 7 }] };
  const [c] = cutsWithEffects(resolveSegments(normalizeVideoEdits(list, 7), 7), { all: { type: 'tr-push-left', duration: 0.6 } }, 7);
  assert.ok(c.outgoing.speed === 1 && c.outgoing.end < 3.2 && c.outgoing.end > 3.1, 'plays on to the end of its own video, then holds');
  const whole = { segments: [{ ...list.segments[0], sourceOut: 3.2 }, list.segments[1]] };
  const [h] = cutsWithEffects(resolveSegments(normalizeVideoEdits(whole, 7), 7), { all: { type: 'tr-push-left', duration: 0.6 } }, 7);
  assert.ok(h.outgoing.speed === 0 && h.outgoing.from < 3.2, 'nothing left of it: its last frame held');
  assert.equal(trimSegmentEdge(list, 7, 'a', 'out', 5).edits.segments[0].sourceOut, 3.2, 'trimmed outward, it stops at its own end');
  assert.equal(trimSegmentEdge(list, 7, 'b', 'in', 1).edits.segments[1].sourceIn, 3.2, 'and at its own start');
  assert.equal(splitEditsAt(list, 7, 1).edits.segments[1].clipOut, 3.2, 'a split keeps it');
}
const effectOnly = cutsWithEffects(segs, { all: { type: 'flash', duration: 0.3 } }, 7);
ok(!effectOnly[0].outgoing, 'a one-sided effect has no outgoing shot');

// 3. The made-up scene.
const [scene] = normalizeTextElementList(cutEffectScenes([cuts[0]]));
const bg = normalizeSceneBackground(scene.background);
ok(scene.start === segs[1].timelineStart && near(scene.end, segs[1].timelineStart + 0.6), 'it starts at the cut and lasts the transition');
ok(bg.type === 'speaker' && bg.blur === 0 && bg.dim === 0 && bg.source.from === 1.5, 'it is the video itself, sharp, at its own time');
ok(scene.transition.out.type === 'peel' && scene.transition.in.type === 'cut', 'and it leaves by the page peel');
ok(near(speakerSourceTime(bg, 0.25), 1.75) && near(speakerSourceTime({ source: { from: 3, speed: 0, end: 3 } }, 0.4), 3), 'its source time runs on, or stays put when held');
ok(speakerSourceTime({ type: 'speaker' }, 1) === null, 'a plain speaker scene follows the edit');
const slideLeft = cutEffectScenes([{ ...cuts[0], type: 'tr-slide-left' }])[0];
ok(slideLeft.transition.out.type === 'slide-right', 'slide left leaves by drawing it moving left (the scene slide-right going out)');

// 4. Push: the incoming video moves, the outgoing shot does not move twice.
const pushCuts = cutsWithEffects(segs, { all: { type: 'tr-push-left', duration: 0.8 } }, 7);
const vt = withCutZooms({ scale: 1 }, pushCuts);
const at = segs[1].timelineStart + 0.1;
ok(resolveVideoTransformAtTime(vt, at).offsetXPct > 50, 'mid-push the incoming video is still coming in from the right');
ok(near(resolveVideoTransformAtTime(vt, segs[1].timelineStart + 0.79).offsetXPct, 0, 5), 'and is in place as it ends');
ok(resolveVideoTransformAtTime(withoutCutPushes(vt), at).offsetXPct === 0, 'the outgoing shot sees the video without the push');

// 5. Drawn where the video sits: a landscape video in a tall frame, at 80%, with rounded corners.
{
  const W = 90; const H = 160;
  const frame = createCanvas(160, 90); const fx = frame.getContext('2d'); fx.fillStyle = '#00FF00'; fx.fillRect(0, 0, 160, 90);
  const placement = { canvasWidth: W, canvasHeight: H, boxWidth: W, boxHeight: W * 9 / 16, transform: { offsetXPct: 0, offsetYPct: 0, scale: 0.8, rotation: 0, opacity: 100 } };
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  const held = { ...scene, transition: { in: { type: 'cut' }, out: { type: 'cut' } } };
  paintScene(ctx, held, scene.start + 0.1, {
    canvasWidth: W, canvasHeight: H, getVideoFrame: () => frame, createOffscreenCanvas: (w, h) => createCanvas(w, h),
    videoPlacementAt: () => placement, videoCornerRadius: 20
  }, () => null);
  const px = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
  ok(px(45, 80)[1] > 240 && px(45, 80)[3] === 255, 'the middle of the video box is the outgoing shot');
  ok(px(45, 10)[3] === 0 && px(45, 150)[3] === 0, 'above and below the letterboxed video nothing is drawn (the canvas background shows)');
  ok(px(6, 80)[3] === 0, 'nor beside it, now that it is scaled to 80%');
  // The box is 72 × 40.5 centred at (45, 80); its top-left corner (9, 59.75) is rounded away.
  ok(px(10, 61)[3] === 0, 'its rounded corner is cut away like the video\'s');
}

// 6. Mid-transition, it leaves INSIDE the video's box: a page peel on a video
// at 60% draws nothing (no paper flap, no shadow) outside that box.
{
  const W = 100; const H = 100;
  const frame = createCanvas(100, 100); const fx = frame.getContext('2d'); fx.fillStyle = '#00FF00'; fx.fillRect(0, 0, 100, 100);
  const placement = { canvasWidth: W, canvasHeight: H, boxWidth: W, boxHeight: H, transform: { offsetXPct: 0, offsetYPct: 0, scale: 0.6, rotation: 0, opacity: 100 } };
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  paintScene(ctx, scene, scene.start + 0.3, {
    canvasWidth: W, canvasHeight: H, getVideoFrame: () => frame, createOffscreenCanvas: (w, h) => createCanvas(w, h),
    videoPlacementAt: () => placement, videoCornerRadius: 0
  }, () => null);
  const d = ctx.getImageData(0, 0, W, H).data;
  let outside = 0; let inside = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = d[(y * W + x) * 4 + 3];
    const inBox = x >= 20 && x < 80 && y >= 20 && y < 80;
    if (!inBox && a > 0) outside++;
    if (inBox && a > 0) inside++;
  }
  ok(outside === 0, `mid-peel nothing is drawn outside the video's box (${outside} px)`);
  ok(inside > 600 && inside < 3600, `inside it, part of the shot is still there and part has peeled away (${inside} of 3600 px)`);
}

console.log(`✓ Transitions at a cut: ${checks} checks passed`);
