/**
 * CAPTIONS: FASTER TO EXPORT, BETTER HEARD (V2.9.136).
 *  1. a soft letter or word blurs only where it can reach (shared/blurClip.js):
 *     the same picture as blurring the whole frame, for every text motion, in
 *     every layout, with marks, outlines, turns and sizes;
 *  2. a caption track drawn by helpers is the same, file for file;
 *  3. what the speech service hears: soft parts brought up, silence left
 *     quiet, nothing moved, the recording untouched, no file left behind.
 *
 *   node backend/test_faster_captions.js
 */
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { createCanvas } from '@napi-rs/canvas';
import { buildFullTimelineSegments, createCaptionPainter } from './utils/graphicsFrameGenerator.js';
import { transcribeAudio, evenOut } from './services/whisperService.js';
import { blurClip } from '../shared/blurClip.js';
import { TEXT_MOTION_STYLES, TEXT_MOTION_EXITS } from '../shared/motion/textMotion.js';
import { drawMotionLayer, normalizeMotionLayer } from '../shared/motionLayer.js';
import * as studio from '../shared/motionStudio/edit.js';
import { normalizeScene } from '../shared/motionStudio/scene.js';
import { exportGlyphs, loadMotionGlyphs } from './utils/motionGlyphs.js';

const { addNode, updateNode, setTextAnim } = studio;
let failures = 0; let passes = 0;
const check = (ok, label) => { if (ok) passes += 1; else { failures += 1; console.log(`FAIL  ${label}`); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-captions-'));
const W = 360; const H = 640;
const words = ['Looking', 'for', 'fjord', 'ways'].map((word, i) => ({ word, start: i * 0.4, end: i * 0.4 + 0.4, wordIndex: i, isKeyword: i === 2 }));
const phrase = { start: 0, end: 1.6, words, breakAfterIndices: [1] };
const base = { currentPreset: 'wayles-poppins', preset: 'wayles-poppins', captionMode: 'sentence', fontFamily: 'Poppins', fontSize: 14, captionScale: 1.35, animationMode: 'typewriter', enableKeywordHighlighting: true, keywordColor: '#FFC27A', shadowMode: 'unified', unifiedShadowOpacity: 70, unifiedShadowBlur: 12, unifiedShadowOffsetY: 3 };
const pixels = (canvas) => Buffer.from(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
/** Both ways, and the largest difference of any pixel; null when nothing was blurred. */
async function apart(paint) {
  const at = async (on) => { blurClip.on = on; blurClip.used = 0; const c = createCanvas(W, H); await paint(c); return { px: pixels(c), used: blurClip.used }; };
  const now = await at(true); if (!now.used) return null;
  const whole = await at(false); blurClip.on = true;
  let most = 0; if (!now.px.equals(whole.px)) for (let i = 0; i < now.px.length; i += 1) {
    // As seen: a colour counts as much as it shows.
    const seen = (px) => (i % 4 === 3 ? px[i] : (px[i] * px[i - (i % 4) + 3]) / 255);
    most = Math.max(most, Math.abs(seen(now.px) - seen(whole.px)));
  }
  return most;
}

// 1. the same picture
let looked = 0;
const looks = {
  plain: {}, 'own shadow': { shadowMode: 'individual', shadowBlur: 10, shadowOffsetX: 8, shadowOffsetY: 8, shadowOpacity: 90 }, 'outlined, no shadow': { shadowMode: 'none', outlineWidth: 4 },
  'marked and turned': { keywordMark: 'circle', rotation: 25 }, hierarchy: { captionLayout: 'hierarchy', emphasisSize: 'large' }, stacked: { captionLayout: 'stacked', keywordMark: 'highlight' },
  small: { captionScale: 0.4 }, 'line by line': { captionMode: 'rolling-stack' }
};
for (const [name, look] of Object.entries(looks)) {
  for (const [key, list] of [['textMotion', TEXT_MOTION_STYLES], ['textMotionExit', TEXT_MOTION_EXITS]]) {
    for (const { id } of list) {
      const rolling = look.captionMode === 'rolling-stack';
      const own = rolling ? { captionTransforms: Object.fromEntries(words.map((w) => [`w${w.wordIndex}`, { [key]: id }])) } : { [key]: id };
      const painter = createCaptionPainter({ params: { ...base, ...look, ...own }, canvasWidth: W, canvasHeight: H });
      for (const t of key === 'textMotion' ? [0.06, 0.86] : [1.4, 1.5]) {
        const most = await apart((c) => painter.paint(c, rolling ? { start: t, key: phrase, chunks: [{ start: 0, end: 1.6, isKeyword: false, text: words.map((w) => w.word).join(' '), words }] } : { start: t, phrase, key: phrase }));
        if (most === null) continue;
        looked += 1; check(most <= 1.5, `${name}, ${id} at ${t}: ${most} apart`);
      }
    }
  }
}
check(looked > 30, `soft captions looked at: ${looked}`);
let soft = 0;
for (const by of ['letter', 'word']) {
  for (const more of [{}, { stroke: '#FF0000', strokeWidth: 6 }, { effects: { shadowOpacity: 0.8, shadowBlur: 20, shadowX: 14, shadowY: 14 } }]) {
    const { effects, ...text } = more;
    const added = addNode(normalizeScene({ width: W, height: H, nodes: [] }), { kind: 'text' });
    let scene = updateNode(added.scene, added.id, (n) => ({ ...n, ...(effects ? { effects } : {}), text: { ...n.text, content: 'Soft fjord', size: 60, ...text } }));
    scene = setTextAnim(scene, added.id, 'in', { style: 'blur', by });
    const layer = normalizeMotionLayer({ id: 'm', start: 0, end: 3, scene }); loadMotionGlyphs([layer]);
    for (const t of [0.1, 0.25, 0.4]) {
      const most = await apart(async (c) => drawMotionLayer(c.getContext('2d'), layer, { canvasWidth: W, canvasHeight: H, time: t, glyphs: exportGlyphs, createCanvas, media: () => null }));
      if (most === null) continue;
      soft += 1; check(most <= 1.5, `scene text by ${by} ${JSON.stringify(more)} at ${t}: ${most} apart`);
    }
  }
}
check(soft >= 9, `soft scenes looked at: ${soft}`);

// 2. shared out or not, the same files
const phrases = Array.from({ length: 6 }, (_, k) => ({ ...phrase, start: k * 2, end: k * 2 + 1.6, words: words.map((w) => ({ ...w, start: w.start + k * 2, end: w.end + k * 2, wordIndex: w.wordIndex + k * 4 })) }));
const track = async (helpers, params) => {
  process.env.BHYND_DRAW_HELPERS = String(helpers); const out = path.join(dir, `track-${helpers}-${params.captionMode}`); fs.mkdirSync(out, { recursive: true });
  const { captions } = await buildFullTimelineSegments(phrases, params, 1080, 1920, 12, out, { frameRate: '30/1' });
  return captions.map((s) => `${s.start.toFixed(4)} ${s.end.toFixed(4)} ${path.basename(s.file)} ${crypto.createHash('md5').update(fs.readFileSync(s.file)).digest('hex')}`);
};
for (const captionMode of ['sentence', 'rolling-stack']) {
  const params = { ...base, captionMode, textMotion: 'soft-type', captionAnimationType: 'fade-in' };
  const [alone, shared] = [await track(0, params), await track(3, params)];
  check(alone.length > (captionMode === 'sentence' ? 150 : 10) && JSON.stringify(alone) === JSON.stringify(shared), `${captionMode}: ${alone.length} pieces, the same shared out`);
}

// 3. what the service hears
const RATE = 16000; const seconds = 12; const pcm = Buffer.alloc(RATE * seconds * 2);
for (let i = 0; i < RATE * seconds; i += 1) { // loud, soft, silent: 4 s each, a beep every half second
  const t = i / RATE; const level = t < 4 ? 0.4 : t < 8 ? 0.03 : 0.0002;
  pcm.writeInt16LE(Math.round(32000 * level * (t % 0.5 < 0.2 ? Math.sin(t * 2 * Math.PI * 300) : 0)), i * 2);
}
const head = Buffer.alloc(44); head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
const wav = path.join(dir, 'said.wav'); const original = Buffer.concat([head, pcm]); fs.writeFileSync(wav, original);
let got = null; let answer = 200;
const service = http.createServer((req, res) => { const parts = []; req.on('data', (d) => parts.push(d)); req.on('end', () => {
  got = Buffer.concat(parts); res.writeHead(answer, { 'content-type': 'application/json' });
  res.end(JSON.stringify(answer === 200 ? { text: 'a word', segments: [{ start: 0, end: 1, text: 'a word' }], words: [{ word: 'a', start: 0, end: 0.4 }, { word: 'word', start: 0.4, end: 1 }] } : { error: { message: 'no' } }));
}); });
await new Promise((r) => { service.listen(0, '127.0.0.1', r); });
Object.assign(process.env, { WHISPER_API_URL: `http://127.0.0.1:${service.address().port}/`, WHISPER_API_KEY: 'x', WHISPER_MAX_RETRIES: '0' });
const said = await transcribeAudio(wav);
const riff = got.indexOf('RIFF'); const data = got.indexOf('data', riff) + 8; const heard = got.subarray(data, data + pcm.length);
const level = (buf, from, to) => { let sum = 0; for (let i = from * RATE; i < to * RATE; i += 1) sum += (buf.readInt16LE(i * 2) / 32768) ** 2; return 20 * Math.log10(Math.sqrt(sum / ((to - from) * RATE)) + 1e-9); };
check(said.words.length === 2, 'the words come back');
check(level(pcm, 1, 3) - level(pcm, 5, 7) > 20 && level(heard, 1, 3) - level(heard, 5.5, 7) < 8, `soft is near loud: ${(level(heard, 1, 3) - level(heard, 5.5, 7)).toFixed(1)} dB apart`);
check(level(heard, 9.5, 11.5) < -45, 'silence stays quiet');
const starts = (buf) => { const out = []; for (let k = 0; k < 14; k += 1) { let i = Math.max(0, Math.round((k * 0.5 - 0.1) * RATE)); const near = Math.max(1, ...Array.from({ length: 1600 }, (_, j) => Math.abs(buf.readInt16LE((k * 0.5 * RATE + j) * 2)))) * 0.3; while (Math.abs(buf.readInt16LE(i * 2)) < near) i += 1; out.push(i); } return out; };
const moved = Math.max(...starts(heard).map((v, i) => Math.abs(v - starts(pcm)[i])));
check(moved < RATE * 0.005, `nothing moved: ${moved} samples`);
check(fs.readFileSync(wav).equals(original), 'the recording is as it was');
answer = 500; await transcribeAudio(wav).then(() => check(false, 'a refusal is told'), () => check(true, ''));
check(fs.readdirSync(dir).filter((f) => /listen|flac/.test(f)).length === 0, 'no copy left behind, also after a refusal');
check(await evenOut(path.join(dir, 'missing.wav')) === null, 'no copy to be had: the recording itself is sent');
service.close();

fs.rmSync(dir, { recursive: true, force: true });
console.log(`Faster captions: ${passes} checks passed (${looked} soft captions, ${soft} soft scenes looked at)${failures ? `, ${failures} FAILED` : ''}`);
process.exit(failures ? 1 : 0);
