/**
 * CAMERA MOVES (V2.9.46, shared/cameraMoves.js): when they happen, how far
 * they go, cuts; then REAL ffmpeg exports measured against the preview's own
 * numbers, and a long video with many of them.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { cameraZooms, cameraScaleAt, withCameraMoves } from '../shared/cameraMoves.js';
import { isIdentityVideoTransform, resolveVideoTransformAtTime } from '../shared/videoTransform.js';
import { resolveSegments, normalizeVideoEdits } from '../shared/timelineMap.js';
import { EDIT_STYLES } from '../shared/editStyles.js';
import { getCaptionTemplate } from '../shared/captionTemplates.js';
import { normalizeCutEffect } from '../shared/cutEffects.js';
import { isCameraMove } from '../shared/cameraMoves.js';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const phrase = (start, end, text, keyword = null) => {
  const list = text.split(' ');
  const step = (end - start) / list.length;
  return { start, end, words: list.map((word, i) => ({ word, start: start + i * step, end: start + (i + 1) * step, isKeyword: word.replace(/\W/g, '') === keyword })) };
};
const talk = [phrase(1, 2, 'this is money', 'money'), phrase(2, 3, 'you can keep.'), phrase(5, 6, 'so start now', 'now'), phrase(6.1, 6.9, 'right now.', 'now'), phrase(8, 9.4, 'it is worth it.')];

const punch = cameraZooms(talk, { cameraMove: 'punch' });
ok(punch.length === 2 && near(punch[0].start, 1) && near(punch[1].start, 5), 'punch: captions with a keyword; the next one too soon is left alone');
ok(near(cameraScaleAt(punch, 1), 1.18) && near(cameraScaleAt(punch, 1.9), 1.18) && cameraScaleAt(punch, 0.99) === 1 && cameraScaleAt(punch, 2) === 1, 'jumps in, holds, jumps back');
ok(cameraScaleAt(cameraZooms(talk, { cameraMove: 'punch', cameraStrength: 'strong' }), 1.5) > cameraScaleAt(cameraZooms(talk, { cameraMove: 'punch', cameraStrength: 'subtle' }), 1.5), 'strength');
const settle = cameraZooms(talk, { cameraMove: 'settle' });
ok(settle.map((z) => z.start).join() === '1,5', 'settle: a thought at a time, not each caption, not too often');
ok(near(cameraScaleAt(settle, 1), 1.14) && cameraScaleAt(settle, 1.9) < 1.07 && cameraScaleAt(settle, 2.79) < 1.001, 'opens close, eases out');
const drift = cameraZooms(talk, { cameraMove: 'drift' });
ok(drift.length === 3 && near(drift[0].end, 3) && near(drift[1].end, 6.9), 'slow push: through the whole sentence');
ok(cameraScaleAt(drift, 2.9) > cameraScaleAt(drift, 1.5) && cameraScaleAt(drift, 3) === 1, 'creeps closer, then resets');
for (const type of ['punch', 'settle', 'drift']) {
  const z = cameraZooms(talk, { cameraMove: type });
  ok(z.every((s, i) => s.end > s.start && (!i || s.start >= z[i - 1].end)), `${type}: never overlapping`);
}
ok(!cameraZooms(talk, {}).length && !cameraZooms(talk, { cameraMove: 'none' }).length && !cameraZooms(talk, { cameraMove: 'constructor' }).length, 'none, unknown: no zooms');
ok(!cameraZooms(null, { cameraMove: 'punch' }).length && !cameraZooms([{ start: 1, end: 2 }], { cameraMove: 'drift' }).length, 'no captions: none');
ok(cameraZooms(talk, { cameraMove: 'settle' }, null, 5.9).at(-1).end === 5.9, 'never past the end');
const vt = { scale: 1 };
ok(withCameraMoves(vt, []) === vt && isIdentityVideoTransform(vt) && !isIdentityVideoTransform(withCameraMoves(vt, punch)), 'an untouched video stays untouched');
ok(near(resolveVideoTransformAtTime(withCameraMoves({ scale: 1.5 }, punch), 1.5).scale, 1.5 * 1.18), 'on top of the video\'s own size');

// The first 2 s of [0, 10] cut away: 5 s is now 3 s, and the first keyword is gone.
const edits = { segments: [{ id: 'a', sourceIn: 2, sourceOut: 10, speed: 1 }] };
const segments = resolveSegments(normalizeVideoEdits(edits, 10), 10);
const cut = cameraZooms(talk, { cameraMove: 'punch' }, segments);
ok(cut.length === 1 && near(cut[0].start, 3), 'a cut moves the zoom with its caption, and drops the one it removed');

EDIT_STYLES.forEach((s) => {
  ok(getCaptionTemplate(s.template) && isCameraMove(s.settings.cameraMove), `${s.id}: a real template and camera move`);
  ok(normalizeCutEffect(s.cut).type === s.cut.type && near(normalizeCutEffect(s.cut).duration, s.cut.duration), `${s.id}: a real cut effect, kept as written`);
});

// --- Real exports: a white square on black, whose width IS the scale. -------
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-camera-'));
const run = (args) => { const r = spawnSync(ffmpegPath, args, { maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(String(r.stderr).slice(-1500)); return r.stdout; };
const W = 360; const H = 640; const BOX = 200;
const clip = (seconds) => {
  const file = path.join(work, `src${seconds}.mp4`);
  run(['-y', '-f', 'lavfi', '-i', `color=black:s=${W}x${H}:d=${seconds}:r=25`, '-vf', `drawbox=x=${(W - BOX) / 2}:y=${(H - BOX) / 2}:w=${BOX}:h=${BOX}:color=white:t=fill`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
  return file;
};
const measure = (file, t) => {
  const row = run(['-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=${W}:2:0:${H / 2 - 1}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  let lit = 0;
  for (let x = 0; x < W; x += 1) lit += row[x] > 128 ? 1 : 0;
  return lit / BOX;
};
const wordsOf = (phrases) => phrases.flatMap((p) => p.words).map((w, wordIndex) => ({ ...w, wordIndex }));
const eventsOf = (phrases) => { let i = 0; return phrases.map((p, k) => { const e = { id: `c${k}`, start: p.start, end: p.end, wordIndices: p.words.map(() => i++) }; return e; }); };
const render = async (src, phrases, extra, name) => {
  const out = path.join(work, `${name}.mp4`);
  const done = await tryRenderCaptionsWithGraphics(src, wordsOf(phrases), { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '14', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke', enableKeywordHighlighting: true, captionEvents: eventsOf(phrases), ...extra }, out, path.join(work, `f-${name}`));
  assert.strictEqual(done, true, `${name} renders`);
  return out;
};
try {
  const src = clip(10);
  for (const cameraMove of ['punch', 'settle', 'drift']) {
    const file = await render(src, talk, { cameraMove }, cameraMove);
    const zooms = cameraZooms(talk, { cameraMove });
    for (const t of [0.52, 1.08, 1.52, 1.88, 2.4, 3.6, 5.4, 9.8]) {
      const want = cameraScaleAt(zooms, t);
      const got = measure(file, t);
      ok(near(got, want, 0.02), `${cameraMove} at ${t}s: exported ${got.toFixed(3)}, previewed ${want.toFixed(3)}`);
    }
  }
  const cutFile = await render(src, talk, { cameraMove: 'punch', videoEdits: edits }, 'cut');
  ok(near(measure(cutFile, 3.4), 1.18, 0.02) && near(measure(cutFile, 1.4), 1, 0.02), 'an edited video: on the caption\'s new time');
  // 90 s, a thought every 4.5 s.
  const long = Array.from({ length: 19 }, (_, i) => phrase(1 + i * 4.5, 3 + i * 4.5, 'say this now.', 'now'));
  const longFile = await render(clip(90), long, { cameraMove: 'settle' }, 'long');
  const longZooms = cameraZooms(long, { cameraMove: 'settle' });
  ok(longZooms.length === 19, 'every thought');
  for (const t of [1.12, 41.6, 82.2]) ok(near(measure(longFile, t), cameraScaleAt(longZooms, t), 0.02), `a long video at ${t}s`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
console.log(`test_camera_moves: ${checks} checks passed`);
