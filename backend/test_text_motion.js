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
import { TEXT_MOTION_STYLES, evaluateTextMotion, evaluateTextMotionLetters, evaluateTextMotionExtras } from '../shared/motion/textMotion.js';
import { keywordMarkSpans, MARK_DRAW_SECONDS } from '../shared/motion/keywordMarks.js';
import { annotationStroke } from '../shared/annotationStrokes.js';

registerBackendCanvasFonts();
const W = 1080, H = 1920;
const said = "it's a software".split(' ');
const words = said.map((word, i) => ({ word, start: 1 + i * 0.4, end: 1.35 + i * 0.4, wordIndex: i, isKeyword: word === 'software' }));
const phrase = { start: 1, end: 2.6, words, breakAfterIndices: [] };
const SOFTWARE = words[2].start; // 1.8

/** Ink in the frame at `t` with style `motion`: painted pixels, soft (part-alpha) ones, and summed alpha. */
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

// 4b. Letter by letter (V2.6.1).
{
  const mid = SOFTWARE + 0.12;
  const typed = frame('type-on', mid);
  assert.ok(typed.count > frame('type-on', SOFTWARE - 0.05).count && typed.count < frame('type-on', 2.4).count * 0.95, 'type on: part of "software" typed, part still to come');
  for (const id of ['type-on', 'letter-cascade', 'letter-pop', 'bounce', 'soft-type', 'decode']) {
    assert.ok(Math.abs(frame(id, 2.5).count - still.count) < still.count * 0.01, `${id}: the word at rest is the still word`);
    assert.ok(frame(id, SOFTWARE - 0.05).count < still.count * 0.85, `${id}: "software" not there before it is said`);
  }
  const decoding = evaluateTextMotionLetters('decode', words[2], 2, phrase, SOFTWARE + 0.05, 'SOFTWARE');
  assert.ok(decoding.active && decoding.letters.map((l) => l.glyph).join('') !== 'SOFTWARE', 'decode: scrambled while it decodes');
  assert.deepStrictEqual(evaluateTextMotionLetters('decode', words[2], 2, phrase, SOFTWARE + 0.05, 'SOFTWARE'), decoding, 'decode: the same scramble every time (export = preview)');
  assert.deepStrictEqual(evaluateTextMotionLetters('decode', words[2], 2, phrase, 2.5, 'SOFTWARE'), { active: false });
  assert.strictEqual(evaluateTextMotionLetters('pop', words[2], 2, phrase, 1.9, 'SOFTWARE'), null, 'word styles are not letter styles');
  console.log('✓ Letter by letter: builds letter by letter, decodes, settles to the still word');
}

// 4c. Exits and loops (V2.6.2), with no entrance style or with one.
{
  const END = phrase.end; // 2.6
  const atRest = frame('none', END - 0.5, { textMotionExit: 'fade-out' });
  assert.ok(Math.abs(atRest.alpha - frame('none', END - 0.5).alpha) < 1, 'exit: still at rest before its last moments');
  const leaving = frame('none', END - 0.05, { textMotionExit: 'fade-out' }); // ease-in: most of the fade is at the end
  assert.ok(leaving.alpha < atRest.alpha * 0.7, `exit: fading out as the caption ends (${leaving.alpha} vs ${atRest.alpha})`);
  const flying = frame('none', END - 0.05, { textMotionExit: 'fly-up' });
  assert.ok(flying.alpha < atRest.alpha * 0.8, 'fly up: words leaving');
  // Fly Up's stagger: the first word has gone before the last.
  assert.ok(evaluateTextMotionExtras('fly-up', 'none', words[0], 0, phrase, END - 0.11).opacity < evaluateTextMotionExtras('fly-up', 'none', words[2], 2, phrase, END - 0.11).opacity, 'fly up: the first word leaves first');
  // A loop moves the words while the caption is up, every one at rest at the start of a cycle, in a wave.
  const f1 = evaluateTextMotionExtras('none', 'float', words[0], 0, phrase, 1.45);
  const f2 = evaluateTextMotionExtras('none', 'float', words[1], 1, phrase, 1.45);
  assert.ok(f1.offsetY !== 0 && f1.offsetY !== f2.offsetY, 'float: words drift, each a little behind the last');
  assert.strictEqual(evaluateTextMotionExtras('none', 'pulse', words[0], 0, phrase, phrase.start).scale, 1, 'pulse: starts at rest');
  // Combined with an entrance style: both apply.
  const both = frame('pop', SOFTWARE - 0.05, { textMotionLoop: 'pulse', textMotionExit: 'sink' });
  assert.ok(both.count < still.count * 0.85, 'pop + pulse + sink: the entrance still hides "software" before it is said');
  for (const id of ['fade-out', 'sink', 'fly-up', 'shrink', 'blur-out']) frame('none', END - 0.1, { textMotionExit: id });
  for (const id of ['float', 'pulse', 'sway', 'shake']) frame('none', 2, { textMotionLoop: id });
  console.log('✓ Exits leave as the caption ends; loops move it while it is up, in a wave; both combine with any style');
}

// 4d. Keyword marks (V2.6.4): drawn on as the keyword is said, then held.
{
  const before = frame('none', SOFTWARE - 0.05, { keywordMark: 'underline' });
  assert.ok(Math.abs(before.alpha - frame('none', SOFTWARE - 0.05).alpha) < 1, 'mark: nothing before its keyword is said');
  for (const mark of ['underline', 'circle', 'highlight', 'box', 'arrow']) {
    const half = frame('none', SOFTWARE + 0.2, { keywordMark: mark });
    const done = frame('none', 2.4, { keywordMark: mark });
    const plain = frame('none', 2.4);
    assert.ok(done.count > plain.count + 50, `${mark}: drawn once its keyword is said (${done.count - plain.count} px)`);
    assert.ok(half.count < done.count, `${mark}: still drawing itself on part way`);
  }
  assert.deepStrictEqual(keywordMarkSpans({ keywordMark: 'circle' }, phrase), [{ start: SOFTWARE, end: SOFTWARE + MARK_DRAW_SECONDS }], 'sampled while it draws itself on, keywords only');
  assert.deepStrictEqual(keywordMarkSpans({ keywordMark: 'none' }, phrase), []);
  console.log('✓ Keyword marks: drawn on as the keyword is said, held after, keywords only');
}

// 4e. Straight or hand-drawn (V2.6.6): a ruler's line by default, a marker's by choice.
{
  const spread = (values) => Math.max(...values) - Math.min(...values);
  const under = annotationStroke('underline-annotation', 200, 20, 'x');
  assert.strictEqual(spread(under.points.map((p) => p.y)), 0, 'straight underline: perfectly level (the default)');
  const handUnder = annotationStroke('underline-annotation', 200, 20, 'x', 'forward', 'hand');
  assert.ok(spread(handUnder.points.map((p) => p.y)) > 1, 'hand-drawn underline: it sags and wobbles');
  const arrow = annotationStroke('arrow-annotation', 120, 90, 'x').points;
  const slope = (a, b) => (b.y - a.y) / (b.x - a.x);
  assert.ok(arrow.every((p, i) => i < 2 || Math.abs(slope(arrow[0], p) - slope(arrow[0], arrow[1])) < 1e-9), 'straight arrow: a straight shaft');
  const ring = annotationStroke('circle-annotation', 100, 100, 'x').points;
  const radii = ring.map((p) => Math.hypot(p.x - 50, p.y - 50));
  assert.ok(spread(radii) < 1e-6, 'straight circle: one radius all round');
  // The marks follow the choice, and thickness thickens them.
  const thin = frame('none', 2.4, { keywordMark: 'underline', keywordMarkThickness: 'thin' });
  const bold = frame('none', 2.4, { keywordMark: 'underline', keywordMarkThickness: 'bold' });
  const bare = frame('none', 2.4).count; // the caption alone: what the mark adds is the difference
  assert.ok(bold.count - bare > (thin.count - bare) * 1.5, `bold marks are thicker (${bold.count - bare} vs ${thin.count - bare} px of mark)`);
  const straightMark = frame('none', 2.4, { keywordMark: 'circle' });
  const handMark = frame('none', 2.4, { keywordMark: 'circle', keywordMarkStyle: 'hand' });
  assert.notStrictEqual(straightMark.alpha, handMark.alpha, 'hand-drawn draws a different line');
  console.log('✓ Straight by default (level, straight, round); hand-drawn on request; thickness');
}

// 5. The export samples densely while words move.
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-motion-'));
const baseParams = { preset: 'bold-yellow', animationMode: 'karaoke', fontSize: 14 };
const build = (textMotion, dir) => buildFullTimelineSegments([phrase], { ...baseParams, textMotion }, 540, 960, 3, path.join(out, dir), { frameRate: '30' });
const plain = (await build('none', 'a')).captions;
const moving = (await build('pop', 'b')).captions;
assert.ok(moving.length > plain.length * 3, `the export samples the motion (${moving.length} frames vs ${plain.length})`);
console.log(`✓ export samples the motion densely (${moving.length} slices vs ${plain.length})`);
{
  const exiting = (await buildFullTimelineSegments([phrase], { ...baseParams, textMotionExit: 'sink' }, 540, 960, 3, path.join(out, 'c'), { frameRate: '30' })).captions;
  assert.ok(exiting.length > plain.length + 5, `…and the exit (${exiting.length} vs ${plain.length})`);
}
fs.rmSync(out, { recursive: true, force: true });

// 6. Overlays keep their own motion.
assert.strictEqual(resolveTextElementParams({ textMotion: 'pop' }, { style: {} }).textMotion, 'none', 'an overlay does not inherit the captions\' style');
assert.strictEqual(resolveTextElementParams({ keywordMark: 'circle' }, { style: {} }).keywordMark, 'none', '…nor their keyword marks');
assert.ok(TEXT_MOTION_STYLES.length === 15 && TEXT_MOTION_STYLES[0].id === 'none');
console.log('✓ overlays keep their own motion');

console.log('\nAll text motion checks passed.');
