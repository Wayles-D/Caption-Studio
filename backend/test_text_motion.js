/**
 * TEXT MOTION (V2.6.0) in the EXPORT — the Motion tool's styles drawn by the
 * export's own renderer (the same code as the preview):
 *
 *  1. a word with an entrance is not there before it is said, moves while it
 *     arrives, and is at rest after;
 *  2. Keyword First: the keyword is on screen, faint, before it is said, and
 *     lit after; Light Up: every word is faint until said;
 *  3. Focus blurs a word as it arrives (soft edges), sharp at rest;
 *  4. Keyword Punch moves only the keyword, as it is said;
 *  5. the export samples densely while words move (more frames than without);
 *  6. overlays (text elements) never inherit the captions' style.
 *
 *   node backend/test_text_motion.js
 */
import assert from 'assert';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { createCanvas } from '@napi-rs/canvas';
import { getCSSPreviewFromConfig } from '../shared/captionConfig.js';
import { drawCaptionFrameForExport } from '../shared/captionGraphics.js';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { resolveTextElementParams } from '../shared/textElement.js';
import { TEXT_MOTION_STYLES, evaluateTextMotion } from '../shared/motion/textMotion.js';

registerBackendCanvasFonts();
const W = 1080, H = 1920;
const said = "it's a software".split(' ');
const words = said.map((word, i) => ({ word, start: 1 + i * 0.4, end: 1.35 + i * 0.4, wordIndex: i, isKeyword: word === 'software' }));
const phrase = { start: 1, end: 2.6, words, breakAfterIndices: [] };
const SOFTWARE = words[2].start; // 1.8

/** Ink in the frame at `t` with style `motion`: painted pixels, soft (part-alpha) ones, and per third of the line. */
function frame(motion, t, extra = {}) {
  const params = { preset: 'bold-yellow', enableKeywordHighlighting: true, animationMode: 'karaoke', fontSize: 14, textMotion: motion, ...extra };
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawCaptionFrameForExport(ctx, { canvasWidth: W, canvasHeight: H, activePhrase: phrase, currentTime: t, cssConfig: getCSSPreviewFromConfig(params), params, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
  const d = ctx.getImageData(0, 0, W, H).data;
  let count = 0, soft = 0, alpha = 0;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] > 0) { count++; alpha += d[i]; if (d[i] < 200) soft++; }
  }
  return { count, soft, alpha };
}

const still = frame('none', 2.4);
assert.ok(still.count > 1000, 'the caption draws');

// 1. Pop: "software" absent before it is said, moving while it arrives, at rest after.
const popBefore = frame('pop', SOFTWARE - 0.05);
const popMid = frame('pop', SOFTWARE + 0.12);
const popAfter = frame('pop', 2.4);
assert.ok(popBefore.count < still.count * 0.85, `pop: "software" is not there before it is said (${popBefore.count} vs ${still.count})`);
assert.ok(Math.abs(popMid.count - still.count) > still.count * 0.05, 'pop: it is moving (scaled) as it arrives');
assert.ok(Math.abs(popAfter.count - still.count) < still.count * 0.01, 'pop: at rest once arrived');
console.log('✓ Pop: hidden before said, moving while it arrives, at rest after');

// 2. Keyword First / Light Up: faint before said.
const kfBefore = frame('keyword-preview', SOFTWARE - 0.05);
const riseBefore = frame('rise', SOFTWARE - 0.05);
assert.ok(kfBefore.alpha > riseBefore.alpha * 1.1, 'keyword first: the keyword is already on screen before it is said');
const ghostAlpha = (kfBefore.alpha - riseBefore.alpha) / Math.max(1, kfBefore.count - riseBefore.count);
assert.ok(ghostAlpha < 255 * 0.5, `keyword first: …faint (${ghostAlpha.toFixed(0)}/255)`);
const lightEarly = frame('light-up', 1.05);
assert.ok(lightEarly.count > still.count * 0.8 && lightEarly.alpha < still.alpha * 0.6, 'light up: the whole caption is there, faint, at its start');
assert.ok(Math.abs(frame('light-up', 2.4).alpha - still.alpha) < still.alpha * 0.02, 'light up: fully lit once said');
console.log('✓ Keyword First / Light Up: words wait faint, then light up');

// 3. Focus: soft edges while arriving, sharp at rest.
const focusMid = frame('focus', SOFTWARE + 0.06);
const focusAfter = frame('focus', 2.4);
assert.ok(focusMid.soft > focusAfter.soft * 1.3, `focus: blurred as it arrives (${focusMid.soft} soft px vs ${focusAfter.soft})`);
console.log('✓ Focus: blurred while arriving, sharp at rest');

// 4. Keyword Punch: only the keyword moves, as it is said.
assert.ok(Math.abs(frame('keyword-punch', SOFTWARE - 0.05).count - still.count) < still.count * 0.01, 'punch: still before the keyword is said');
assert.ok(frame('keyword-punch', SOFTWARE + 0.2).count > still.count * 1.05, 'punch: the keyword is bigger as it is said');
assert.strictEqual(evaluateTextMotion('keyword-punch', words[0], 0, phrase, 1.1).scale, 1, 'punch: other words never move');
console.log('✓ Keyword Punch: only the keyword, as it is said');

// 5. The export samples densely while words move.
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-motion-'));
const baseParams = { preset: 'bold-yellow', animationMode: 'karaoke', fontSize: 14 };
const build = (textMotion, dir) => buildFullTimelineSegments([phrase], { ...baseParams, textMotion }, 540, 960, 3, path.join(out, dir), { frameRate: '30' });
const plain = (await build('none', 'a')).captions;
const moving = (await build('pop', 'b')).captions;
assert.ok(moving.length > plain.length * 3, `the export samples the motion (${moving.length} frames vs ${plain.length})`);
fs.rmSync(out, { recursive: true, force: true });
console.log(`✓ export samples the motion densely (${moving.length} slices vs ${plain.length})`);

// 6. Overlays keep their own motion.
assert.strictEqual(resolveTextElementParams({ textMotion: 'pop' }, { style: {} }).textMotion, 'none', 'an overlay does not inherit the captions\' style');
assert.ok(TEXT_MOTION_STYLES.length >= 9 && TEXT_MOTION_STYLES[0].id === 'none');
console.log('✓ overlays keep their own motion');

console.log('\nAll text motion checks passed.');
