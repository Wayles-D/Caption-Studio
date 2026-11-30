/**
 * V2.5.0 — the video's edit list and the source/timeline mapping
 * (shared/timelineMap.js), checked against hand-worked edits.
 *
 *   node backend/test_timeline_map.js
 */
import assert from 'assert';
import {
  normalizeVideoEdits, resolveSegments, isIdentityEdits, timelineDuration, timelineToSource,
  sourceToTimeline, sourceSpanToTimeline, cutTimes, MIN_SEGMENT_SECONDS,
  splitEditsAt, trimSegmentEdge, setSegmentBlank, rippleDeleteSegment, simplifyEdits, sourcePiecesForRange, rippleTime, rippleSpan, removeTimelineRanges,
  setSegmentSpeed, moveSegment, SPEED_RANGE
} from '../shared/timelineMap.js';

const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const D = 30; // a 30-second source

// --- No edits: the identity --------------------------------------------------------
{
  assert.strictEqual(normalizeVideoEdits(null, D), null);
  assert.strictEqual(normalizeVideoEdits({}, D), null);
  const segs = resolveSegments(null, D);
  assert.strictEqual(segs.length, 1);
  assert.ok(isIdentityEdits(null, D));
  assert.strictEqual(timelineDuration(null, D), D);
  [0, 7.25, 29.99].forEach((t) => {
    assert.ok(near(timelineToSource(segs, t).source, t));
    assert.ok(near(sourceToTimeline(segs, t), t));
  });
  console.log('✓ no edits: timeline time is source time');
}

// --- A cut: 10–14s removed (ripple) ----------------------------------------------------
{
  const edits = normalizeVideoEdits({ segments: [{ id: 'a', sourceIn: 0, sourceOut: 10 }, { id: 'b', sourceIn: 14, sourceOut: 30 }] }, D);
  const segs = resolveSegments(edits, D);
  assert.strictEqual(timelineDuration(edits, D), 26);
  assert.deepStrictEqual(cutTimes(segs), [10]);
  assert.ok(near(timelineToSource(segs, 9.5).source, 9.5));
  assert.ok(near(timelineToSource(segs, 10).source, 14), 'the cut instant belongs to the later piece');
  assert.ok(near(timelineToSource(segs, 20).source, 24));
  assert.strictEqual(sourceToTimeline(segs, 12), null, 'a removed moment has no place on the timeline');
  assert.ok(near(sourceToTimeline(segs, 24), 20));
  // A caption spoken 8–16s crosses the cut: two pieces, 8–10 and 10–12.
  assert.deepStrictEqual(sourceSpanToTimeline(segs, 8, 16).map((p) => [p.start, p.end]), [[8, 10], [10, 12]]);
  assert.deepStrictEqual(sourceSpanToTimeline(segs, 11, 13), [], 'a caption wholly inside the cut is not on the timeline');
  console.log('✓ a cut: the timeline closes up; the removed moments vanish; a caption across it splits in two');
}

// --- Trim, reorder, duplicate --------------------------------------------------------------
{
  const edits = normalizeVideoEdits({ segments: [{ id: 'b', sourceIn: 20, sourceOut: 25 }, { id: 'a', sourceIn: 2, sourceOut: 6 }, { id: 'c', sourceIn: 20, sourceOut: 22 }] }, D);
  const segs = resolveSegments(edits, D);
  assert.deepStrictEqual(segs.map((s) => [s.timelineStart, s.timelineEnd]), [[0, 5], [5, 9], [9, 11]]);
  assert.ok(near(sourceToTimeline(segs, 21), 1), 'a duplicated moment: the first by default');
  assert.ok(near(sourceToTimeline(segs, 21, 2), 10), '...or the one asked for');
  assert.ok(near(timelineToSource(segs, 10).source, 21));
  assert.strictEqual(timelineToSource(segs, 999).index, 2, 'past the end: the last piece');
  console.log('✓ trimmed, reordered and duplicated pieces map both ways');
}

// --- Speed (reserved in the model) --------------------------------------------------------
{
  const segs = resolveSegments(normalizeVideoEdits({ segments: [{ id: 'f', sourceIn: 0, sourceOut: 10, speed: 2 }] }, D), D);
  assert.strictEqual(segs[0].timelineEnd, 5);
  assert.ok(near(timelineToSource(segs, 2.5).source, 5));
  assert.ok(near(sourceToTimeline(segs, 5), 2.5));
  console.log('✓ speed is part of the mapping (2× plays 10s in 5s)');
}

// --- Malformed lists -------------------------------------------------------------------------
{
  const edits = normalizeVideoEdits({ segments: [null, { sourceIn: 'x', sourceOut: 3 }, { sourceIn: 5, sourceOut: 5.01 }, { sourceIn: -4, sourceOut: 99 }] }, D);
  assert.strictEqual(edits.segments.length, 1);
  assert.deepStrictEqual([edits.segments[0].sourceIn, edits.segments[0].sourceOut], [0, D], 'clamped to the file');
  assert.ok(edits.segments[0].id, 'a segment always has an id');
  assert.strictEqual(normalizeVideoEdits({ segments: [{ sourceIn: 3, sourceOut: 3 + MIN_SEGMENT_SECONDS / 2 }] }, D), null, 'nothing usable: no edits');
  console.log('✓ malformed lists are repaired or dropped, never crash');
}

// --- Editing: split, trim, restore, delete, ripple delete -----------------------------
{
  // Split twice, uncut video to three pieces; nothing moves.
  const a = splitEditsAt(null, D, 10);
  assert.ok(a && a.edits.segments.length === 2);
  const b = splitEditsAt(a.edits, D, 20);
  const segs = resolveSegments(b.edits, D);
  assert.deepStrictEqual(segs.map((s) => [s.sourceIn, s.sourceOut, s.timelineStart]), [[0, 10, 0], [10, 20, 10], [20, 30, 20]]);
  assert.strictEqual(segs[1].id, b.leftId, 'the left half keeps the id');
  assert.strictEqual(splitEditsAt(b.edits, D, 10 + MIN_SEGMENT_SECONDS / 2), null, 'no sliver pieces');
  assert.ok(near(timelineToSource(segs, 15).source, 15), 'a split changes no mapping');

  // Trim the middle piece's start in by 2s: the timeline closes up by 2s there.
  const t = trimSegmentEdge(b.edits, D, segs[1].id, 'in', 12);
  assert.deepStrictEqual(t.ripple, { at: 10, delta: -2 });
  const trimmed = resolveSegments(t.edits, D);
  assert.strictEqual(timelineDuration(t.edits, D), 28);
  assert.ok(near(timelineToSource(trimmed, 10).source, 12));
  // ...and dragged back out past where it was, footage returns up to the file's start.
  const back = trimSegmentEdge(t.edits, D, segs[1].id, 'in', 10);
  assert.deepStrictEqual(back.ripple, { at: 10, delta: 2 }, 'restoring footage reopens the timeline');
  assert.strictEqual(timelineDuration(back.edits, D), 30);
  const clamp = trimSegmentEdge(b.edits, D, segs[2].id, 'out', 99);
  assert.strictEqual(clamp, null, 'an end already at the file end cannot grow');
  const outTrim = trimSegmentEdge(b.edits, D, segs[2].id, 'out', 27);
  assert.deepStrictEqual(outTrim.ripple, { at: 27, delta: -3 });

  // Delete leaves a blank gap: same length, nothing moves, its speech hidden.
  const gap = setSegmentBlank(b.edits, D, segs[1].id, true);
  const gapSegs = resolveSegments(gap.edits, D);
  assert.strictEqual(timelineDuration(gap.edits, D), 30);
  assert.strictEqual(gapSegs[1].blank, true);
  assert.strictEqual(sourceToTimeline(gapSegs, 15), null, 'speech in a deleted piece has no place on screen');
  assert.deepStrictEqual(sourceSpanToTimeline(gapSegs, 8, 22).map((p) => [p.start, p.end]), [[8, 10], [20, 22]]);
  assert.deepStrictEqual(sourcePiecesForRange(gapSegs, 0, 30).map((p) => p.blank), [false, true, false], 'the export renders the gap as its own (black) piece');
  const restored = setSegmentBlank(gap.edits, D, segs[1].id, false);
  assert.strictEqual(simplifyEdits(restored.edits, D) && resolveSegments(restored.edits, D).every((s) => !s.blank), true, 'restore');
  assert.strictEqual(setSegmentBlank(gap.edits, D, segs[1].id, true), null, 'deleting twice changes nothing');

  // Ripple delete: gone, and the rest closes up.
  const rip = rippleDeleteSegment(b.edits, D, segs[1].id);
  assert.deepStrictEqual(rip.ripple, { at: 10, delta: -10 });
  assert.strictEqual(timelineDuration(rip.edits, D), 20);
  assert.ok(near(timelineToSource(resolveSegments(rip.edits, D), 10).source, 20));
  assert.strictEqual(rippleDeleteSegment({ segments: [{ id: 'only', sourceIn: 0, sourceOut: D }] }, D, 'only'), null, 'the last piece stays');

  // Splitting and restoring everything back gives the untouched video: nothing stored.
  const sp = splitEditsAt(null, D, 5);
  const whole = trimSegmentEdge(sp.edits, D, sp.leftId, 'out', 30);
  assert.ok(whole && near(resolveSegments(whole.edits, D)[0].sourceOut, 30), 'a piece can be dragged out over footage its neighbour also shows');
  assert.strictEqual(simplifyEdits({ segments: [{ id: 'x', sourceIn: 0, sourceOut: D }] }, D), null);
  console.log('✓ split, trim (in, out, back out), delete to a gap, restore, ripple delete');
}

// --- Ripple: moving what lives in timeline time ----------------------------------------
{
  const removed = { at: 10, delta: -4 }; // [10, 14) removed
  assert.strictEqual(rippleTime(5, removed), 5);
  assert.strictEqual(rippleTime(16, removed), 12);
  assert.strictEqual(rippleTime(12, removed), 10, 'inside the removed stretch: the edit point');
  assert.deepStrictEqual(rippleSpan(8, 16, removed), { start: 8, end: 12 }, 'spanning: shortened by the removed part');
  assert.deepStrictEqual(rippleSpan(15, 18, removed), { start: 11, end: 14 }, 'after: slides left');
  assert.deepStrictEqual(rippleSpan(11, 13, removed), { start: 10, end: 12 }, 'wholly inside: kept, at the edit point');
  const inserted = { at: 10, delta: 2 };
  assert.deepStrictEqual(rippleSpan(12, 15, inserted), { start: 14, end: 17 }, 'restored footage pushes later items right');
  assert.deepStrictEqual(rippleSpan(8, 12, inserted), { start: 8, end: 14 }, 'and lengthens one that spans it');
  console.log('✓ ripple: before stays, after slides, spanning shortens, inside is kept');
}

// --- Removing several stretches at once (silence removal) ------------------------------
{
  const r = removeTimelineRanges(null, D, [[5, 7], [20, 23], [12, 12.5]]);
  const segs = resolveSegments(r.edits, D);
  assert.deepStrictEqual(segs.map((s) => [s.sourceIn, s.sourceOut]), [[0, 5], [7, 12], [12.5, 20], [23, 30]]);
  assert.strictEqual(timelineDuration(r.edits, D), 30 - 5.5);
  // Last first: each ripple is where it was measured.
  assert.deepStrictEqual(r.ripples, [{ at: 20, delta: -3 }, { at: 12, delta: -0.5 }, { at: 5, delta: -2 }]);
  // Applied in order, a moment after all three moves up by all three.
  assert.ok(near(r.ripples.reduce((t, rp) => rippleTime(t, rp), 26), 20.5));
  assert.ok(near(r.ripples.reduce((t, rp) => rippleTime(t, rp), 10), 8));
  assert.strictEqual(removeTimelineRanges(null, D, [[0, 30]]), null, 'never everything');
  console.log('✓ several stretches removed at once, last first; ripples applied in order move everything correctly');
}

// --- Speed and reorder ----------------------------------------------------------------
{
  const three = { segments: [{ id: 'a', sourceIn: 0, sourceOut: 10 }, { id: 'b', sourceIn: 10, sourceOut: 20 }, { id: 'c', sourceIn: 20, sourceOut: 30 }] };
  // 2×: the middle piece takes 5s; what follows moves up by 5 from where it now ends.
  const fast = setSegmentSpeed(three, D, 'b', 2);
  assert.deepStrictEqual(fast.ripple, { at: 15, delta: -5, from: 10, to: 20, scale: 0.5 });
  const fastSegs = resolveSegments(fast.edits, D);
  assert.deepStrictEqual(fastSegs.map((s) => [s.timelineStart, s.timelineEnd]), [[0, 10], [10, 15], [15, 25]]);
  assert.ok(near(timelineToSource(fastSegs, 12.5).source, 15), 'the middle of the sped-up piece is the middle of its footage');
  assert.strictEqual(fastSegs[1].keepPitch, true, 'the voice keeps its pitch by default');
  // 0.5×: 20s long; what follows moves 10 later, from where the piece ended.
  const slow = setSegmentSpeed(three, D, 'b', 0.5, false);
  assert.deepStrictEqual(slow.ripple, { at: 20, delta: 10, from: 10, to: 20, scale: 2 });
  assert.strictEqual(slow.edits.segments[1].keepPitch, false, 'pitch follows the speed when asked');
  // Inside the piece, timeline moments stretch with its footage (a sound on a
  // word stays on it); after it they slide; and 1× → 2× → 1× is exact.
  assert.strictEqual(rippleTime(14, fast.ripple), 12, 'on the 4s-in word: now 2s in');
  assert.strictEqual(rippleTime(5, fast.ripple), 5);
  assert.strictEqual(rippleTime(26, fast.ripple), 21);
  const back = setSegmentSpeed(fast.edits, D, 'b', 1);
  for (const t of [5, 10, 13.7, 19.9, 20, 26]) assert.ok(near(rippleTime(rippleTime(t, fast.ripple), back.ripple), t), `${t} returns after 2× and back`);
  assert.deepStrictEqual(rippleSpan(14, 18, fast.ripple), { start: 12, end: 14 }, 'an item inside is stretched, not squashed');
  // Clamped; unchanged is null; 1× never stores keepPitch.
  assert.strictEqual(setSegmentSpeed(three, D, 'b', 99).edits.segments[1].speed, SPEED_RANGE[1]);
  assert.strictEqual(setSegmentSpeed(three, D, 'b', 1), null);
  assert.strictEqual(setSegmentSpeed(fast.edits, D, 'b', 1, false).edits.segments[1].keepPitch, undefined);
  // The export sees each speed as its own piece (never merged into its neighbour).
  assert.deepStrictEqual(sourcePiecesForRange(fastSegs, 0, 25).map((p) => p.speed), [1, 2, 1]);
  console.log('✓ speed: the piece lengthens or shortens, what follows ripples, what is inside stretches, pitch kept unless asked');

  // Move the last piece to the front: same length, footage in its new order.
  const moved = moveSegment(three, D, 'c', 0);
  assert.deepStrictEqual(moved.edits.segments.map((s) => s.id), ['c', 'a', 'b']);
  const movedSegs = resolveSegments(moved.edits, D);
  assert.strictEqual(timelineDuration(moved.edits, D), 30);
  assert.ok(near(sourceToTimeline(movedSegs, 25), 5), 'its words go with it');
  assert.ok(near(sourceToTimeline(movedSegs, 5), 15));
  assert.strictEqual(moveSegment(three, D, 'c', 2), null, 'to where it already is: nothing');
  assert.strictEqual(moveSegment(null, D, 'x', 0), null, 'an uncut video has nothing to reorder');
  console.log('✓ reorder: same length, footage (and its captions) in the new order');
}

console.log('\nAll timeline map checks passed.');
