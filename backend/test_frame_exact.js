/**
 * EVERY FRAME WHERE IT BELONGS (V2.9.47): real exports of a clip whose frames
 * carry their own numbers (testClip.js), read back one by one. Plain, cut,
 * zoomed, and cut and zoomed; in one pass and from background-rendered chunks;
 * at 30, 29.97 and 60 frames a second. None lost, repeated or moved, and the
 * rate the video was filmed at.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { countingFrames, readFrameNumbers } from './testClip.js';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { renderFromChunks } from './utils/renderCache.js';
import { getVideoInfo, frameRateValue, setExportGpu } from './utils/graphicsCompositor.js';
import { normalizeVideoEdits, snapEditsToFrames, resolveSegments, timelineToSource } from '../shared/timelineMap.js';

setExportGpu(false);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-frames-'));
const words = Array.from({ length: 12 }, (_, i) => ({ word: 'word', start: 0.2 + i * 1.1, end: 1 + i * 1.1, wordIndex: i }));
const styles = { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '14', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke' };
// Starts at 2 s and is still going at the end, so both chunks have it.
const zoom = { videoTransform: { keyframes: [{ t: 2, easing: 'linear', values: { scale: 1 } }, { t: 12, easing: 'linear', values: { scale: 1.02 } }] } };
const cuts = { videoEdits: { segments: [{ id: 'a', sourceIn: 0, sourceOut: 5 }, { id: 'b', sourceIn: 6, sourceOut: 14 }] } };
let checks = 0;

try {
  for (const rate of ['30', '30000/1001', '60']) {
    const seconds = 14;
    const count = Math.floor(seconds * frameRateValue(rate));
    const clip = path.join(work, `clip-${rate.replace('/', '_')}.mp4`);
    const made = countingFrames(count, rate);
    const r = spawnSync(ffmpegPath, ['-y', '-v', 'error', ...made.args, '-f', 'lavfi', '-i', `sine=d=${seconds}`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-shortest', clip], { input: made.frames, maxBuffer: 1 << 28 });
    assert.strictEqual(r.status, 0, String(r.stderr));
    const { frameRate, duration } = await getVideoInfo(clip);
    const fps = frameRateValue(frameRate);
    for (const [name, extra] of [['plain', {}], ['cut', cuts], ['zoom', zoom], ['cut and zoom', { ...cuts, ...zoom }]]) {
      const edits = extra.videoEdits ? snapEditsToFrames(normalizeVideoEdits(extra.videoEdits, duration), fps, duration) : null;
      const segments = edits ? resolveSegments(edits, duration) : null;
      const length = segments ? Math.round(segments[segments.length - 1].timelineEnd * fps) : count;
      const want = Array.from({ length }, (_, k) => (segments ? Math.floor(timelineToSource(segments, (k + 0.5) / fps).source * fps + 1e-6) : k));
      const id = `${name}-${Math.round(fps)}-${rate.length}`.replace(/ /g, '_');
      const onePass = path.join(work, `${id}.mp4`);
      const chunked = path.join(work, `${id}-chunks.mp4`);
      const options = { ...styles, ...extra };
      const done = await Promise.all([
        tryRenderCaptionsWithGraphics(clip, words, options, onePass, path.join(work, `f-${id}`)),
        renderFromChunks(`job_${id}`, { videoPath: clip, words, styles: options, exportSize: 'original', dir: path.join(work, `c-${id}`), outputPath: chunked })
      ]);
      assert.deepStrictEqual(done, [true, true], `${rate} ${name}: renders`);
      for (const [way, file] of [['one pass', onePass], ['from chunks', chunked]]) {
        const got = readFrameNumbers(file);
        const wrong = want.findIndex((n, i) => n !== got[i]);
        console.log(`  ${rate} fps, ${name}, ${way}: ${got.length} of ${want.length} frames${wrong < 0 ? '' : `, WRONG from ${wrong} (source ${want[wrong]}, got ${got[wrong]})`}`);
        assert.ok(wrong < 0 && got.length === want.length, `${rate} ${name}, ${way}: every frame in its place`);
        assert.strictEqual((await getVideoInfo(file)).frameRate, frameRate, `${rate} ${name}, ${way}: at the video's own rate`);
        checks += 2;
      }
    }
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
console.log(`test_frame_exact: ${checks} checks passed`);
