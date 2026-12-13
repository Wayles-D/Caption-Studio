/**
 * SEGMENTING A PART OF A TRACK (V2.9.37): a talking head that sits there the
 * whole video needs its few seconds segmented, not every frame. Checks the
 * part's rules (shared/objects/segmentation.js normalizeSegmentSpan,
 * trackWithin, the cache key), that segmentTrack runs keyframes ONLY inside
 * the part, that the stored masks answer only inside it, and the panel's
 * From / To defaults (src/store/segmentSpanStore.js).
 *
 * The model is stood in for (a mask filling its crop): what is under test is
 * WHERE it is asked to run, not what it sees.
 *
 * Run: node test_segment_span.js
 */
import {
  normalizeSegmentSpan, trackWithin, segmentationCacheKey, segmentTrack,
  createMaskReader, getMaskAtTime, encodeRLE, normalizeSegmentation, MIN_SEGMENT_SPAN
} from '../shared/objects/segmentation.js';
import { resolveSegmentSpan, DEFAULT_PART_SECONDS, WHOLE_BY_DEFAULT_SECONDS } from '../src/store/segmentSpanStore.js';

let passed = 0;
function check(name, ok, detail = '') {
  if (!ok) { console.error(`✗ ${name}${detail ? ` — ${detail}` : ''}`); process.exit(1); }
  passed++;
  console.log(`  ✓ ${name}`);
}

const BOX = { x: 0.4, y: 0.25, width: 0.2, height: 0.5 };
// A talking head: one person, the whole minute, one short gap (they lean out).
const track = {
  startTime: 0, endTime: 60,
  gaps: [{ start: 12, end: 13 }, { start: 40, end: 41 }],
  samples: [0, 30, 60].map((time) => ({ time, box: BOX, state: 'tracked' })),
  class: 'person'
};

console.log('\n[1] The part: kept inside the track, a hundredth, null when it is all of it');
{
  check('a part inside the track is kept', JSON.stringify(normalizeSegmentSpan({ start: 10, end: 15 }, track)) === '{"start":10,"end":15}');
  check('it is cut to the track', JSON.stringify(normalizeSegmentSpan({ start: -3, end: 4.567 }, track)) === '{"start":0,"end":4.57}');
  check('the whole track is no part', normalizeSegmentSpan({ start: 0, end: 60 }, track) === null);
  check('too short is no part', normalizeSegmentSpan({ start: 10, end: 10 + MIN_SEGMENT_SPAN / 2 }, track) === null);
  check('backwards is no part', normalizeSegmentSpan({ start: 15, end: 10 }, track) === null);
  check('none given is no part', normalizeSegmentSpan(null, track) === null);
  const within = trackWithin(track, { start: 10, end: 15 });
  check('the track seen over the part: its ends moved in', within.startTime === 10 && within.endTime === 15);
  check('...its gaps cut to fit, the others dropped', within.gaps.length === 1 && within.gaps[0].start === 12 && within.gaps[0].end === 13);
  const edge = trackWithin(track, { start: 12.5, end: 20 });
  check('a gap the part starts inside is cut at the part', edge.gaps[0].start === 12.5 && edge.gaps[0].end === 13);
}

console.log('\n[2] The cache key: a part is its own, and still goes stale with the track');
{
  const whole = segmentationCacheKey('t1', track, {});
  const part = segmentationCacheKey('t1', track, { span: { start: 10, end: 15 } });
  const other = segmentationCacheKey('t1', track, { span: { start: 20, end: 25 } });
  check('a part has another key than the whole track', whole !== part && part.endsWith('|w10-15'));
  check('two parts have two keys', part !== other);
  const retracked = { ...track, samples: [...track.samples, { time: 45, box: { ...BOX, x: 0.41 }, state: 'tracked' }] };
  check('re-tracking changes a part\'s key too', segmentationCacheKey('t1', retracked, { span: { start: 10, end: 15 } }) !== part);
}

console.log('\n[3] segmentTrack: keyframes only inside the part');
{
  const asked = [];
  const { record, masks } = await segmentTrack({
    track, trackKey: 't1', frameSize: { width: 640, height: 360 },
    config: { span: { start: 10, end: 15 }, refineMotion: false },
    boxAt: (t) => (t >= track.startTime && t <= track.endTime ? { box: BOX, state: 'tracked' } : null),
    grab: async (t, crop) => { asked.push(t); return { data: new Float32Array(crop.inputWidth * crop.inputHeight * 3) }; },
    // A mask that fills its crop.
    segment: async (input) => ({ logits: new Float32Array(input.origWidth * input.origHeight).fill(10), lowRes: new Float32Array(256 * 256).fill(10), iou: 0.95 })
  });
  const times = record.keyframes.map((k) => k.time);
  check('the model ran only inside 10–15s', asked.length > 0 && asked.every((t) => t >= 10 - 1e-6 && t <= 15 + 1e-6), `asked ${asked.map((t) => t.toFixed(2)).join(',')}`);
  check('a keyframe at each end of the part', Math.abs(times[0] - 10) < 1e-6 && Math.abs(times[times.length - 1] - 15) < 1e-6, times.join(','));
  check('none inside its gap (12–13s)', !times.some((t) => t > 12 + 1e-6 && t < 13 - 1e-6), times.join(','));
  check(`a few keyframes, not the minute's (${times.length})`, times.length <= Math.ceil(5 / 0.4) + 3);
  check('the record keeps its part', record.config.span.start === 10 && record.config.span.end === 15);
  check('...and its key is the part\'s', record.key === segmentationCacheKey('t1', track, { span: { start: 10, end: 15 }, refineMotion: false }));
  check('...through normalizing (a project reopening)', normalizeSegmentation(JSON.parse(JSON.stringify(record)))?.config?.span?.end === 15);

  const reader = createMaskReader(record, masks.map(encodeRLE));
  const boxAt = () => ({ box: BOX, state: 'tracked' });
  check('a mask inside the part', !!getMaskAtTime(reader, boxAt, 11));
  check('no mask before it (effects follow the box there)', getMaskAtTime(reader, boxAt, 5) === null);
  check('no mask after it', getMaskAtTime(reader, boxAt, 30) === null);
}

console.log('\n[4] The whole track still runs end to end');
{
  const asked = [];
  const short = { ...track, endTime: 3, gaps: [] };
  const { record } = await segmentTrack({
    track: short, trackKey: 't2', frameSize: { width: 640, height: 360 }, config: { refineMotion: false },
    boxAt: () => ({ box: BOX, state: 'tracked' }),
    grab: async (t, crop) => { asked.push(t); return { data: new Float32Array(crop.inputWidth * crop.inputHeight * 3) }; },
    segment: async (input) => ({ logits: new Float32Array(input.origWidth * input.origHeight).fill(10), lowRes: new Float32Array(256 * 256).fill(10), iou: 0.95 })
  });
  check('from its start to its end', record.keyframes[0].time === 0 && record.keyframes[record.keyframes.length - 1].time === 3);
  check('no part on the record', !record.config.span);
  check('the same key as before parts existed', record.key === segmentationCacheKey('t2', short, { refineMotion: false }) && !record.key.includes('|w'));
}

console.log('\n[5] The panel\'s From / To');
{
  const r = resolveSegmentSpan(null, track, 20);
  check(`a long track: a part by default, from the playhead for ${DEFAULT_PART_SECONDS}s`, !r.whole && r.start === 20 && r.end === 20 + DEFAULT_PART_SECONDS && !r.error);
  const short = { ...track, endTime: WHOLE_BY_DEFAULT_SECONDS };
  check(`a track of ${WHOLE_BY_DEFAULT_SECONDS}s or less: the whole track by default`, resolveSegmentSpan(null, short, 2).whole);
  check('the choice wins over the default', !resolveSegmentSpan({ whole: false }, short, 2).whole && resolveSegmentSpan({ whole: true }, track, 2).whole);
  check('a part near the end stops at the track\'s end', resolveSegmentSpan(null, track, 58).end === 60);
  check('From pinned, To follows it', resolveSegmentSpan({ start: 30 }, track, 2).end === 30 + DEFAULT_PART_SECONDS);
  check('both pinned: the playhead does not move them', JSON.stringify((({ start, end }) => [start, end])(resolveSegmentSpan({ start: 30, end: 33 }, track, 2))) === '[30,33]');
  const bad = resolveSegmentSpan({ start: 30, end: 25 }, track, 2);
  check('To before From: a plain-words error', !!bad.error && /later than From/.test(bad.error));
  check('...and none for the whole track', !resolveSegmentSpan({ whole: true, start: 30, end: 25 }, track, 2).error);
}

console.log(`\n✓ Segmenting a part: ${passed} checks passed`);
