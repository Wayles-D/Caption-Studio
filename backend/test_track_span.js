/**
 * TRACKING ONLY A PART (V2.9.38): on a long talking head, following the
 * person through the whole video is slow and usually not needed. Checks the
 * part's rules (shared/objects/tracking.js normalizeTrackSpan: inside the
 * video, always holding the moment the object was picked), the panel's From /
 * To (src/store/spanStore.js resolveTrackSpan), and the REAL tracker on real
 * footage (crossing.mp4, known paths) following a person only through the
 * part — fewer frames, ends marked as the part's edges, still on the person,
 * and the same cache key as a whole-video track (effects keep their object).
 *
 * Run: node test_track_span.js
 */
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';
import { trackObject, normalizeTrackSpan, trackCacheKey, normalizeTrack, MIN_TRACK_SPAN, DEFAULT_TRACK_CONFIG } from '../shared/objects/tracking.js';
import { resolveTrackSpan, DEFAULT_PART_SECONDS, WHOLE_BY_DEFAULT_SECONDS } from '../src/store/spanStore.js';
import { observe, probe } from './trackingHarness.js';
import { truth } from '../tests/fixtures/objects/make-crossing.mjs';

let passed = 0;
const ok = (cond, name) => { assert.ok(cond, name); passed++; console.log(`  ✓ ${name}`); };
const iou = (a, b) => {
  const x1 = Math.max(a.x, b.x); const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width); const y2 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a.width * a.height + b.width * b.height - inter);
};

console.log('\n[1] The part: inside the video, holding the moment the object was picked');
ok(JSON.stringify(normalizeTrackSpan({ start: 2, end: 8 }, 3, 60)) === '{"start":2,"end":8}', 'a part inside the video is kept');
ok(normalizeTrackSpan({ start: -4, end: 70 }, 3, 20) === null, 'all of the video is no part');
ok(JSON.stringify(normalizeTrackSpan({ start: 5, end: 9 }, 3, 60)) === '{"start":3,"end":9}', 'a part that starts after the pick is widened back to it');
ok(JSON.stringify(normalizeTrackSpan({ start: 1, end: 2 }, 3, 60)) === '{"start":1,"end":3}', 'a part that ends before the pick is widened on to it');
ok(normalizeTrackSpan({ start: 3, end: 3 + MIN_TRACK_SPAN / 2 }, 3, 60) === null, 'too short is no part');
ok(normalizeTrackSpan(null, 3, 60) === null, 'none given is no part');

console.log('\n[2] The panel\'s From / To');
{
  const r = resolveTrackSpan(null, 12, 120);
  ok(!r.whole && r.start === 12 && r.end === 12 + DEFAULT_PART_SECONDS && !r.error, `a long video: a part by default, from where it was picked for ${DEFAULT_PART_SECONDS}s`);
  ok(resolveTrackSpan(null, 2, WHOLE_BY_DEFAULT_SECONDS).whole, `a video of ${WHOLE_BY_DEFAULT_SECONDS}s or less: the whole video by default`);
  ok(resolveTrackSpan({ start: 8 }, 12, 120).end === 8 + DEFAULT_PART_SECONDS, 'From moved back, To follows it');
  const missing = resolveTrackSpan({ start: 20, end: 30 }, 12, 120);
  ok(!!missing.error && /has to include 12\.0s/.test(missing.error), 'a part without the pick: a plain-words error naming the moment');
  ok(/later than From/.test(resolveTrackSpan({ start: 12, end: 11 }, 12, 120).error || ''), 'To before From: a plain-words error');
  ok(!resolveTrackSpan({ whole: true, start: 20, end: 30 }, 12, 120).error, 'no error for the whole video');
  ok(resolveTrackSpan(null, 118, 120).end === 120, 'a part near the end stops at the video\'s end');
}

console.log('\n[3] The real tracker on real footage, only through the part (crossing.mp4)');
{
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = path.join(here, '..', 'tests', 'fixtures', 'objects', 'crossing.mp4');
  const info = probe(file);
  const start = await observe(file, 1.0, info);
  const d = start.candidates.filter((c) => c.class === 'person').sort((a, b) => iou(b.box, truth('white', 1.0)) - iou(a.box, truth('white', 1.0)))[0];
  ok(iou(d.box, truth('white', 1.0)) > 0.6, 'the person in white found to start from at 1.0s');
  const run = async (span) => {
    let frames = 0;
    const t = await trackObject({
      detection: d, appearance: d.appearance, startThumb: start.thumb,
      frameSize: { width: info.width, height: info.height }, duration: info.duration,
      observe: (tt, look) => observe(file, tt, info, look), span, onProgress: (n) => { frames = n; }
    });
    return { track: normalizeTrack(t), frames };
  };
  const part = await run({ start: 0.6, end: 2.0 });
  const whole = await run(null);
  const t = part.track;
  console.log(`    part: ${part.frames} frames, ${t.startTime.toFixed(2)}–${t.endTime.toFixed(2)}s, ends ${t.ends.backward.reason}/${t.ends.forward.reason}; whole: ${whole.frames} frames, ${whole.track.startTime.toFixed(2)}–${whole.track.endTime.toFixed(2)}s`);
  ok(t.startTime >= 0.6 - 1e-6 && t.endTime <= 2.0 + 1e-6, 'followed only inside 0.6–2.0s');
  ok(Math.abs(t.startTime - 0.6) < 0.05 && Math.abs(t.endTime - 2.0) < 0.05, 'right up to both edges of the part');
  ok(t.ends.backward.reason === 'span' && t.ends.forward.reason === 'span', 'both ends marked as the part\'s edges');
  ok(t.span?.start === 0.6 && t.span?.end === 2.0, 'the track keeps its part (through normalizing: a project reopening)');
  ok(part.frames < whole.frames, `fewer frames looked at than the whole video (${part.frames} < ${whole.frames})`);
  ok(t.samples.filter((s) => s.state === 'tracked').every((s) => iou(s.box, truth('white', s.time)) >= 0.5), 'every tracked frame is on the person');
  ok(whole.track.ends.backward.reason === 'video-start' && !whole.track.span, 'the whole video still runs end to end, with no part');
  ok(trackCacheKey('v1', d.id, t.config) === trackCacheKey('v1', d.id, DEFAULT_TRACK_CONFIG), 'the same cache key as a whole-video track: effects and text behind keep their object');

  const fromPick = await run({ start: 1.0, end: 1.8 });
  ok(fromPick.track.startTime >= 1.0 - 1e-6 && fromPick.track.ends.backward.reason === 'span', 'a part starting where it was picked: nothing followed backwards');
}

console.log(`\n✓ Tracking a part: ${passed} checks passed`);
