// V2.5.0 stage 4 — editing the video itself in the real editor: split, ripple
// delete, delete to a gap, restore, trim (and trim back out), with undo and a
// reload — and what each does to the captions and the objects around it.
//
// The demo video is 12s long and shows the second it is at. Speech is seeded
// at 1–2s ("KEEP ONE"), 4–5s ("CUT AWAY") and 7–8s ("KEEP TWO"); the piece
// 3–6s is what gets cut.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => {
    const v = document.getElementById('preview-video');
    return v && v.duration > 0 && v.readyState >= 2;
  }, null, { timeout: 20000 });
  await page.evaluate(() => {
    document.getElementById('preview-video').muted = true;
    const said = [['KEEP', 1.0, 1.5], ['ONE', 1.5, 2.0], ['CUT', 4.0, 4.5], ['AWAY', 4.5, 5.0], ['KEEP', 7.0, 7.5], ['TWO', 7.5, 8.0]];
    const words = said.map(([word, start, end], wordIndex) => ({ word, start, end, wordIndex }));
    const phrases = [0, 2, 4].map((i) => ({ start: words[i].start, end: words[i + 1].end, breakAfterIndices: [], words: words.slice(i, i + 2) }));
    window.__updateState({ words, phrases }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
    // Two shapes in timeline time: one after the cut, one spanning it.
    const after = window.__shapeLayers.addShapeLayer('rectangle', { start: 0 });
    window.__shapeLayers.updateShapeLayer(after.id, { start: 7, end: 8 });
    const across = window.__shapeLayers.addShapeLayer('ellipse', { start: 0 });
    window.__shapeLayers.updateShapeLayer(across.id, { start: 2, end: 5 });
    window.__updateState({ selectedShapeLayerId: null }, { recordHistory: false });
  });
  await page.waitForTimeout(500);
}

const seek = (page, t) => page.evaluate((t) => new Promise((r) => {
  const v = document.getElementById('preview-video');
  v.addEventListener('seeked', () => setTimeout(r, 150), { once: true });
  window.__timelineClock.seekTimeline(t);
}), t);

const state = (page) => page.evaluate(() => {
  const clock = window.__timelineClock;
  return {
    length: +clock.getTimelineDuration().toFixed(3),
    pieces: clock.getSegments().map((s) => [+s.sourceIn.toFixed(3), +s.sourceOut.toFixed(3), s.blank]),
    // The strip's pieces: the PICTURE's (V2.9.24 — the same as the sound's until it is cut on its own).
    picture: clock.getPictureSegments().map((s) => [+s.sourceIn.toFixed(3), +s.sourceOut.toFixed(3), s.blank]),
    shapes: window.__appState.shapeLayers.map((s) => [s.start, s.end].map((x) => +x.toFixed(3))),
    boxes: document.querySelectorAll('#timeline-video-pieces .timeline-video-piece').length
  };
});

/** Splits the video at 3s and 6s with S, nothing selected — the video is the main track. */
async function splitAt3And6(page) {
  await page.keyboard.press('Escape');
  await seek(page, 3);
  await page.keyboard.press('s');
  await seek(page, 6);
  await page.keyboard.press('s');
  await expect.poll(async () => (await state(page)).boxes).toBe(3);
}

/** Clicks the filmstrip at timeline time t (selecting the piece there). */
async function clickStripAt(page, t) {
  const box = await page.locator('#timeline-filmstrip-track').boundingBox();
  const length = (await state(page)).length;
  await page.mouse.click(box.x + (t / length) * box.width, box.y + box.height / 2);
}

/** Where the transcript caption saying `text` is drawn on the timeline, in seconds (null: not drawn). */
const captionAt = (page, text) => page.evaluate((text) => {
  const track = document.getElementById('timeline-captions-track');
  const clip = [...track.querySelectorAll('.timeline-text-clip.is-transcript')].find((c) => c.textContent.includes(text));
  if (!clip) return null;
  const length = window.__timelineClock.getTimelineDuration();
  return +((parseFloat(clip.style.left) / 100) * length).toFixed(2);
}, text);

test('split twice, ripple delete the middle: everything after moves up, one Undo puts it all back', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const before = await state(page);
  expect(before.length).toBe(12);
  await splitAt3And6(page);
  const split = await state(page);
  expect(split.pieces).toEqual([[0, 3, false], [3, 6, false], [6, 12, false]]);
  expect(split.length).toBe(12);
  expect(split.shapes).toEqual(before.shapes);

  await clickStripAt(page, 4.5);
  await expect(page.locator('#timeline-video-pieces .timeline-video-piece.selected')).toHaveCount(1);
  // V2.9.24: Shift+Delete removes picture and voice and closes the gap (Delete leaves a picture gap).
  await page.keyboard.press('Shift+Delete');
  await expect.poll(async () => (await state(page)).length).toBe(9);
  const cut = await state(page);
  console.log('after the ripple delete:', JSON.stringify(cut));
  expect(cut.pieces).toEqual([[0, 3, false], [6, 12, false]]);
  expect(cut.shapes).toEqual([[4, 5], [2, 3]]); // after: slid up 3s; spanning: shortened by the cut
  // The speech follows: "KEEP TWO" (7s in the original) is now at 4s; "CUT AWAY" is gone; "KEEP ONE" stays.
  await expect.poll(() => captionAt(page, 'KEEP TWO')).toBe(4);
  expect(await captionAt(page, 'CUT AWAY')).toBeNull();
  expect(await captionAt(page, 'KEEP ONE')).toBe(1);
  // The picture at 3.5s on the timeline is the original's 6.5s.
  await seek(page, 3.5);
  expect(await page.evaluate(() => +document.getElementById('preview-video').currentTime.toFixed(2))).toBe(6.5);

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).length).toBe(12);
  const undone = await state(page);
  expect(undone.pieces).toEqual(split.pieces);
  expect(undone.shapes).toEqual(before.shapes);
  await expect.poll(() => captionAt(page, 'CUT AWAY')).toBe(4);
  expect(errors).toEqual([]);
});

test('Delete leaves a black gap in the PICTURE the voice plays through, captions and all; again brings it back; Shift+Delete closes it', async ({ page }) => {
  await setup(page);
  await splitAt3And6(page);
  await clickStripAt(page, 4.5);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await state(page)).picture[1][2]).toBe(true);
  const gap = await state(page);
  expect(gap.length).toBe(12);
  expect(gap.shapes).toEqual([[7, 8], [2, 5]]); // nothing moves
  // The voice's list is untouched — its words and captions are still there.
  expect(gap.pieces.some((p) => p[2])).toBe(false);
  await expect(page.locator('#timeline-video-pieces .timeline-video-piece.is-blank')).toHaveCount(1);
  expect(await captionAt(page, 'CUT AWAY')).toBe(4);

  await seek(page, 4.5);
  const inGap = await page.evaluate(() => ({
    blank: document.getElementById('state-video').classList.contains('is-picture-blank'),
    filter: getComputedStyle(document.getElementById('preview-video')).filter,
    muted: document.getElementById('preview-video').muted
  }));
  expect(inGap.blank).toBe(true);
  expect(inGap.filter).toContain('brightness(0)');
  expect(inGap.muted).toBe(false);
  await seek(page, 7.5);
  expect(await page.evaluate(() => document.getElementById('state-video').classList.contains('is-picture-blank'))).toBe(false);

  // Delete on the gap brings the footage back: the picture follows the voice again.
  await clickStripAt(page, 4.5);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await state(page)).picture[1][2]).toBe(false);
  expect(await page.evaluate(() => window.__appState.pictureEdits)).toBeNull();

  // Shift+Delete on a gap closes it, voice and all.
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await state(page)).picture[1][2]).toBe(true);
  await page.keyboard.press('Shift+Delete');
  await expect.poll(async () => (await state(page)).length).toBe(9);
  expect((await state(page)).pieces).toEqual([[0, 3, false], [6, 12, false]]);
  expect((await state(page)).picture).toEqual([[0, 3, false], [6, 12, false]]);
});

test('trimming a piece hides footage and ripples what follows; dragging back out restores it', async ({ page }) => {
  await setup(page);
  await page.keyboard.press('Escape');
  await seek(page, 6);
  await page.keyboard.press('s');
  await expect.poll(async () => (await state(page)).boxes).toBe(2);
  await clickStripAt(page, 2);

  // Drag the first piece's END handle from 6s to 5s.
  const strip = await page.locator('#timeline-filmstrip-track').boundingBox();
  const handle = page.locator('#timeline-video-pieces .timeline-video-piece').first().locator('.timeline-video-piece-handle.end');
  const hb = await handle.boundingBox();
  const pxPerSecond = strip.width / 12;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 - pxPerSecond, hb.y + hb.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).length).toBeLessThan(11.2);
  const trimmed = await state(page);
  console.log('after trimming 1s off the first piece:', JSON.stringify(trimmed));
  expect(trimmed.length).toBeGreaterThan(10.8);
  expect(trimmed.pieces[0][1]).toBeCloseTo(5, 0);
  expect(trimmed.shapes[0][0]).toBeCloseTo(6, 0); // the shape after the edit slid up with it

  // Undo is one step for the whole drag.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).length).toBe(12);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await state(page)).length).toBeLessThan(11.2);

  // Dragging the edge back out past where it was brings the footage back.
  const strip2 = await page.locator('#timeline-filmstrip-track').boundingBox();
  const hb2 = await page.locator('#timeline-video-pieces .timeline-video-piece').first().locator('.timeline-video-piece-handle.end').boundingBox();
  const px2 = strip2.width / (await state(page)).length;
  await page.mouse.move(hb2.x + hb2.width / 2, hb2.y + hb2.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb2.x + hb2.width / 2 + px2 * 1.0, hb2.y + hb2.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).length).toBeGreaterThan(11.8);
  expect((await state(page)).shapes[0][0]).toBeCloseTo(7, 0);
});

test('the edits survive a reload', async ({ page }) => {
  await setup(page);
  await splitAt3And6(page);
  await clickStripAt(page, 4.5);
  await page.keyboard.press('Shift+Delete');
  await expect.poll(async () => (await state(page)).length).toBe(9);
  await page.waitForTimeout(1500); // the autosave is debounced
  await page.reload();
  await expect(page.locator('#state-video.active')).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0, null, { timeout: 20000 });
  await expect.poll(async () => (await state(page)).length, { timeout: 10000 }).toBe(9);
  const restored = await state(page);
  expect(restored.pieces).toEqual([[0, 3, false], [6, 12, false]]);
  expect(restored.shapes).toEqual([[4, 5], [2, 3]]);
  await expect.poll(() => captionAt(page, 'KEEP TWO')).toBe(4);
});

test('trimming zoomed in: the edge stays under the cursor and the timeline does not jump', async ({ page }) => {
  await setup(page);
  await page.keyboard.press('Escape');
  await seek(page, 6);
  await page.keyboard.press('s');
  await expect.poll(async () => (await state(page)).boxes).toBe(2);
  // Zoom in (Ctrl+wheel over the timeline) and bring the cut at 6s into the middle.
  const scroll = page.locator('#timeline-scroll');
  const sb = await scroll.boundingBox();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + 40);
  await page.keyboard.down('Control');
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const scroller = document.getElementById('timeline-scroll');
    const box = document.querySelector('#timeline-video-pieces .timeline-video-piece').getBoundingClientRect();
    scroller.scrollLeft += box.right - (scroller.getBoundingClientRect().left + scroller.clientWidth / 2);
  });
  await page.waitForTimeout(300);
  await clickStripAt(page, 5); // on screen (2s is scrolled away): selected, its edges are for trimming
  const startScroll = await page.evaluate(() => document.getElementById('timeline-scroll').scrollLeft);
  const handle = page.locator('#timeline-video-pieces .timeline-video-piece').first().locator('.timeline-video-piece-handle.end');
  const hb = await handle.boundingBox();
  const y = hb.y + hb.height / 2;
  let x = hb.x + hb.width / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const drift = [];
  for (let i = 0; i < 10; i++) {
    x -= 12;
    await page.mouse.move(x, y);
    await page.waitForTimeout(80);
    const edge = await page.evaluate(() => document.querySelector('#timeline-video-pieces .timeline-video-piece').getBoundingClientRect().right);
    drift.push(Math.round(edge - x));
  }
  const midScroll = await page.evaluate(() => document.getElementById('timeline-scroll').scrollLeft);
  await page.mouse.up();
  console.log(`edge minus cursor at each step (px): ${drift.join(', ')}; scroll ${startScroll} -> ${midScroll}`);
  expect(Math.abs(midScroll - startScroll)).toBeLessThan(2);
  expect(drift.every((d) => Math.abs(d) <= 8)).toBe(true);
  expect((await state(page)).length).toBeLessThan(12);
});

test('caption keyframe diamonds sit on their moment after a cut through the caption; one in cut footage is hidden', async ({ page }) => {
  await setup(page);
  // Keyframes on "KEEP ONE" (1–2s in the original): at 1.6s and 1.9s.
  await page.evaluate(() => {
    const ev = window.__appState.captionEvents.find((e) => e.start === 1);
    window.__updateState({ captionTransforms: { ...window.__appState.captionTransforms, [`event:${ev.id}`]: { keyframes: [{ t: 1.6, values: { scale: 1.2 } }, { t: 1.9, values: { scale: 1 } }] } } }, { recordHistory: false });
  });
  // Cut 1.5–1.7 out of it: split twice, ripple delete the middle.
  await page.keyboard.press('Escape');
  await seek(page, 1.5);
  await page.keyboard.press('s');
  await seek(page, 1.7);
  await page.keyboard.press('s');
  await clickStripAt(page, 1.6);
  await page.keyboard.press('Shift+Delete');
  await expect.poll(async () => (await state(page)).length).toBeCloseTo(11.8, 2);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const placed = await page.evaluate(() => {
    const track = document.getElementById('timeline-filmstrip-track').getBoundingClientRect();
    const length = window.__timelineClock.getTimelineDuration();
    const xOf = (t) => track.left + (t / length) * track.width;
    const clip = [...document.querySelectorAll('#timeline-captions-track .timeline-text-clip.is-transcript')].find((c) => c.textContent.includes('KEEP ONE'));
    const markers = [...clip.querySelectorAll('.timeline-marker')];
    return {
      shown: markers.filter((m) => !m.hidden).map((m) => { const r = m.getBoundingClientRect(); return Math.round(r.left + r.width / 2 - xOf(1.7)); }),
      hidden: markers.filter((m) => m.hidden).length
    };
  });
  console.log('diamond offset from timeline 1.7s (px):', JSON.stringify(placed));
  // 1.9s in the original plays at 1.7s now; 1.6s was cut away.
  expect(placed.shown.length).toBe(1);
  expect(Math.abs(placed.shown[0])).toBeLessThanOrEqual(3);
  expect(placed.hidden).toBe(1);
});

test('both edges follow the pointer while trimming, the preview shows the frame at the edge, and the left trim closes up on release', async ({ page }) => {
  await setup(page);
  await page.keyboard.press('Escape');
  await seek(page, 6);
  await page.keyboard.press('s');
  await expect.poll(async () => (await state(page)).boxes).toBe(2);
  await clickStripAt(page, 9);
  const strip = await page.locator('#timeline-filmstrip-track').boundingBox();
  const pxPerSecond = strip.width / 12;
  const pieceBox = (i) => page.evaluate((i) => {
    const r = document.querySelectorAll('#timeline-video-pieces .timeline-video-piece')[i].getBoundingClientRect();
    return { left: r.left, right: r.right };
  }, i);

  // LEFT edge of the second piece (6s), dragged 1s to the right in steps.
  const lh = await page.locator('#timeline-video-pieces .timeline-video-piece').nth(1).locator('.timeline-video-piece-handle.start').boundingBox();
  const y = lh.y + lh.height / 2;
  const grab = lh.x + lh.width / 2;
  const offset = (await pieceBox(1)).left - grab; // the edge relative to where it was grabbed
  await page.mouse.move(grab, y);
  await page.mouse.down();
  const leftDrift = [];
  let x = grab;
  for (let i = 0; i < 6; i++) {
    x += pxPerSecond / 6;
    await page.mouse.move(x, y);
    await page.waitForTimeout(120);
    leftDrift.push(Math.round((await pieceBox(1)).left - offset - x));
  }
  const during = await state(page);
  const frame = await page.evaluate(() => +document.getElementById('preview-video').currentTime.toFixed(2));
  await expect(page.locator('.timeline-video-trim-ghost')).toBeVisible();
  await page.mouse.up();
  console.log(`left edge minus pointer (px): ${leftDrift.join(', ')}; preview frame during the drag ${frame}s`);
  expect(leftDrift.every((d) => Math.abs(d) <= 3)).toBe(true);
  expect(during.length).toBe(12); // nothing moved while dragging
  expect(frame).toBeGreaterThan(6.8); // the frame at the edge (about 7s in the original)
  expect(frame).toBeLessThan(7.2);
  await expect.poll(async () => (await state(page)).length).toBeLessThan(11.2);
  const trimmed = await state(page);
  expect(trimmed.pieces[1][0]).toBeCloseTo(7, 0);
  expect(trimmed.shapes[0][0]).toBeCloseTo(6, 0); // the shape after the edit closed up with it
  await expect(page.locator('.timeline-video-trim-ghost')).toHaveCount(0);
  const playhead = await page.evaluate(() => window.__timelineClock.getTimelineTime());
  expect(Math.abs(playhead - 6)).toBeLessThan(0.05); // on the cut
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).length).toBe(12);

  // RIGHT edge of the first piece (6s), dragged 1s to the left in steps.
  await clickStripAt(page, 3);
  const rh = await page.locator('#timeline-video-pieces .timeline-video-piece').first().locator('.timeline-video-piece-handle.end').boundingBox();
  const grabR = rh.x + rh.width / 2;
  const offsetR = (await pieceBox(0)).right - grabR;
  await page.mouse.move(grabR, y);
  await page.mouse.down();
  const rightDrift = [];
  x = grabR;
  for (let i = 0; i < 6; i++) {
    x -= pxPerSecond / 6;
    await page.mouse.move(x, y);
    await page.waitForTimeout(120);
    rightDrift.push(Math.round((await pieceBox(0)).right - offsetR - x));
  }
  await page.mouse.up();
  console.log(`right edge minus pointer (px): ${rightDrift.join(', ')}`);
  expect(rightDrift.every((d) => Math.abs(d) <= 3)).toBe(true);
  await expect.poll(async () => (await state(page)).length).toBeLessThan(11.2);
});
