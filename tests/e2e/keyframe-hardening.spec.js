import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// KEYFRAME CORRECTNESS HARDENING, in the real editor:
//  A. moving a caption keeps its edits and keyframes (they are keyed by the
//     caption's stable id) — the picture at the new time is the picture at
//     the old one — and one Undo puts the caption back, edits and all;
//  B. deleting a caption takes its edits with it, Undo brings them back, and
//     a new caption starting at the same instant inherits nothing;
//  C. moving a text element moves its animation with it;
//  D. splitting a picture does not replay its entrance on the second half;
//  E. a project with malformed keyframes, and one saved with old start-time
//     caption keys, both reopen — repaired and migrated, nothing broken.

const PICTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'test-image.png');

// Pictures upload to the backend, which accepts the dev server's origin — the
// image tests use it too (image-layers.spec.js).
const DEV_APP_URL = 'http://localhost:5173/?splash=0';

async function openDemo(page, { clear = true, url = '/?splash=0' } = {}) {
  await page.setViewportSize({ width: 1400, height: 900 });
  // Carrying on (clear: false) stays on the open project's own address
  // (?project=…, V2.8.0); the plain address is the projects home.
  if (clear) await page.goto(url);
  if (clear) {
    await page.evaluate(() => new Promise((r) => { localStorage.clear(); const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
    await page.reload();
    await page.getByText('Try Demo Video').click();
  }
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.waitForTimeout(400);
}

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    v.pause();
    const done = () => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (Math.abs(v.currentTime - time) < 1e-6) return done();
    v.addEventListener('seeked', done, { once: true });
    v.currentTime = time;
  }), t);
  await page.waitForTimeout(250);
}

/** A canvas's solid pixels, read until two reads in a row agree (the paused preview redraws on its own tick). */
async function mask(page, id) {
  await page.waitForTimeout(600);
  let last = await readMask(page, id);
  let same = 0;
  for (let i = 0; i < 15 && same < 2; i++) {
    await page.waitForTimeout(200);
    const next = await readMask(page, id);
    same = next.size === last.size && next.px.length === last.px.length && next.px.every((v, k) => v === last.px[k]) ? same + 1 : 0;
    last = next;
  }
  return last;
}

function readMask(page, id) {
  return page.evaluate((cid) => {
    const c = document.getElementById(cid);
    if (!c || !c.classList.contains('active')) return { size: '0x0', px: [] };
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const px = [];
    for (let i = 3; i < d.length; i += 4) if (d[i] > 120) px.push((i - 3) / 4);
    return { size: `${c.width}x${c.height}`, px };
  }, id);
}
/** Overlap of two masks — of the SAME canvas size (a resized preview would compare nothing). */
function iou(ma, mb) {
  expect(mb.size, 'the preview canvas kept its size between the two captures').toBe(ma.size);
  const a = ma.px, b = mb.px;
  const A = new Set(a);
  let inter = 0;
  b.forEach((i) => { if (A.has(i)) inter += 1; });
  const uni = A.size + b.length - inter;
  return uni ? inter / uni : 1;
}

/** One caption of four words, 0–2.35s, with a rotation animated across it. */
async function captionWithAnimation(page) {
  return page.evaluate(() => {
    const words = ['ONE', 'TWO', 'THREE', 'FOUR'].map((w, i) => ({ word: w, start: 0.5 + i * 0.6, end: 0.5 + i * 0.6 + 0.55, wordIndex: i }));
    const phrases = [{ start: 0.5, end: 2.85, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
    const id = window.__appState.captionEvents[0].id;
    window.__updateState({
      captionTransforms: {
        [`event:${id}`]: { rotation: 0, keyframes: [{ t: 0.6, easing: 'linear', values: { rotation: 0 } }, { t: 2.6, easing: 'linear', values: { rotation: 60 } }] },
        w1: { fontScale: 1.6, keyframes: [{ t: 1.0, easing: 'linear', values: { opacity: 30 } }, { t: 1.8, easing: 'linear', values: { opacity: 100 } }] }
      }
    }, { recordHistory: false });
    return id;
  });
}

test('A: a moved caption keeps its edits and keyframes, looks the same at its new time, and one Undo puts it back', async ({ page }) => {
  await openDemo(page);
  const id = await captionWithAnimation(page);
  await seek(page, 1.6);
  const before = await mask(page, 'captions-canvas');
  expect(before.px.length).toBeGreaterThan(200);

  // Drag its clip on the timeline, as a person does.
  const clip = page.locator(`.timeline-text-clip.is-transcript[data-clip-id="${id}"]`);
  const box = await clip.boundingBox();
  const track = await page.locator('#timeline-captions-track').boundingBox();
  const duration = await page.evaluate(() => document.getElementById('preview-video').duration);
  const pxPerSecond = track.width / duration;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + pxPerSecond * 2, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();
  const after = await page.evaluate((i) => ({
    event: window.__appState.captionEvents.find((e) => e.id === i),
    edit: window.__appState.captionTransforms[`event:${i}`],
    word: window.__appState.captionTransforms.w1
  }), id);
  const delta = after.event.start - 0.5;
  expect(delta).toBeGreaterThan(1.5);
  expect(after.edit?.keyframes.map((k) => +(k.t - delta).toFixed(4))).toEqual([0.6, 2.6]);
  expect(after.word.keyframes.map((k) => +(k.t - delta).toFixed(4))).toEqual([1.0, 1.8]);
  // The same picture, `delta` later.
  await seek(page, 1.6 + delta);
  const moved = await mask(page, 'captions-canvas');
  console.log(`caption moved ${delta.toFixed(2)}s: IoU with the original picture ${iou(before, moved).toFixed(3)}`);
  expect(iou(before, moved)).toBeGreaterThan(0.95);

  // One Undo: the caption, its words and its keyframes are back.
  await page.keyboard.press('Control+z');
  const undone = await page.evaluate((i) => ({
    start: window.__appState.captionEvents.find((e) => e.id === i).start,
    kf: window.__appState.captionTransforms[`event:${i}`].keyframes.map((k) => k.t)
  }), id);
  expect(undone.start).toBeCloseTo(0.5, 5);
  expect(undone.kf).toEqual([0.6, 2.6]);
});

test('B: deleting a caption takes its edits with it; Undo restores them; a new caption at the same time inherits nothing', async ({ page }) => {
  await openDemo(page);
  const id = await captionWithAnimation(page);
  await page.evaluate((i) => window.__captionEvents.removeCaptionEvent(i), id);
  expect(await page.evaluate((i) => `event:${i}` in window.__appState.captionTransforms, id)).toBe(false);
  // Word edits belong to the words, not the caption: kept.
  expect(await page.evaluate(() => !!window.__appState.captionTransforms.w1)).toBe(true);

  await page.keyboard.press('Control+z');
  expect(await page.evaluate((i) => window.__appState.captionTransforms[`event:${i}`]?.keyframes.length, id)).toBe(2);

  // Delete again, then a NEW caption over the same words, at the same instant.
  await page.evaluate((i) => window.__captionEvents.removeCaptionEvent(i), id);
  const fresh = await page.evaluate(() => {
    const phrases = window.__appState.phrases.length ? window.__appState.phrases : [{ start: 0.5, end: 2.85, words: window.__appState.words, breakAfterIndices: [] }];
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
    const e = window.__appState.captionEvents[0];
    return { id: e.id, start: e.start, inherited: window.__appState.captionTransforms[`event:${e.id}`] || null };
  });
  expect(fresh.id).not.toBe(id);
  expect(fresh.inherited).toBeNull();
});

test('C: moving a text element moves its animation with it', async ({ page }) => {
  await openDemo(page);
  const id = await page.evaluate(() => {
    const el = window.__textElements.addTextElement({ kind: 'overlay', start: 1, text: 'SPIN' });
    window.__textElements.updateTextElement(el.id, {
      keyframes: [{ t: 1.2, easing: 'linear', values: { rotation: 0, scale: 1 } }, { t: 3.5, easing: 'linear', values: { rotation: 80, scale: 1.8 } }]
    }, { recordHistory: false });
    return el.id;
  });
  await page.waitForTimeout(800); // the Text panel opens; the preview settles
  // The caption font must have loaded before the picture is captured: a
  // paused preview's first paint can use a fallback font until the next redraw
  // (a separate, pre-existing issue — see the hardening report).
  await page.evaluate(() => document.fonts.ready);
  await seek(page, 2.1);
  await seek(page, 2.2);
  const before = await mask(page, 'text-elements-canvas');
  expect(before.px.length).toBeGreaterThan(100);
  await page.evaluate((i) => window.__textElements.moveTextElement(i, 4), id);
  const el = await page.evaluate((i) => window.__textElements.getTextElement(i), id);
  expect(el.keyframes.map((k) => k.t)).toEqual([4.2, 6.5]);
  await seek(page, 5.2);
  const after = await mask(page, 'text-elements-canvas');
  console.log(`text moved 3s: IoU with the original picture ${iou(before, after).toFixed(3)}`);
  expect(iou(before, after)).toBeGreaterThan(0.97);
});

test('D: splitting a picture does not replay its entrance on the second half', async ({ page }) => {
  await openDemo(page, { url: DEV_APP_URL });
  await seek(page, 1);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#timeline-add-image-btn').click();
  await (await chooser).setFiles(PICTURE);
  await page.waitForFunction(() => (window.__appState.imageLayers || []).length === 1);
  const id = await page.evaluate(() => {
    const img = window.__appState.imageLayers[0];
    window.__imageLayers.updateImageLayer(img.id, { start: 1, end: 5, motions: [{ kind: 'entrance', preset: 'slide-up', duration: 0.8, easing: 'linear' }] }, { recordHistory: false });
    return img.id;
  });
  await page.waitForTimeout(400);
  const canvasOf = () => page.evaluate(() => (document.getElementById('images-under-canvas')?.classList.contains('active') ? 'images-under-canvas' : 'text-elements-canvas'));
  // Before any split: the picture at rest at 2.6, and mid-entrance at 1.45.
  await seek(page, 2.6);
  const restBefore = await mask(page, await canvasOf());
  await seek(page, 1.45);
  const midBefore = await mask(page, await canvasOf());
  expect(restBefore.px.length).toBeGreaterThan(500);

  // Cut at 2.5, after the entrance: the second half is at rest from its first frame.
  await page.evaluate((i) => window.__imageLayers.selectImageLayer(i), id);
  await seek(page, 2.5);
  await page.keyboard.press('s');
  await expect.poll(() => page.evaluate(() => window.__appState.imageLayers.length)).toBe(2);
  const right = await page.evaluate(() => window.__appState.imageLayers.find((l) => l.start > 2));
  expect(right.timeOrigin).toBeCloseTo(1, 5);
  await seek(page, 2.6);
  const restAfter = await mask(page, await canvasOf());
  console.log(`split after the entrance: IoU at 2.6s ${iou(restBefore, restAfter).toFixed(3)}`);
  expect(iou(restBefore, restAfter)).toBeGreaterThan(0.98);

  // Cut mid-entrance (1.3): the second half carries on from where it was.
  await page.keyboard.press('Control+z');
  await page.evaluate((i) => window.__imageLayers.selectImageLayer(i), id);
  await seek(page, 1.3);
  await page.keyboard.press('s');
  await expect.poll(() => page.evaluate(() => window.__appState.imageLayers.length)).toBe(2);
  await seek(page, 1.45);
  const midAfter = await mask(page, await canvasOf());
  console.log(`split mid-entrance: IoU at 1.45s ${iou(midBefore, midAfter).toFixed(3)}`);
  expect(iou(midBefore, midAfter)).toBeGreaterThan(0.98);
});

test('E: a project with malformed keyframes and old caption keys reopens — repaired, migrated, nothing broken', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`${e.message} @ ${(e.stack || '').split('\n').slice(1, 4).join(' | ')}`));
  await openDemo(page);
  const id = await captionWithAnimation(page);
  // Write it the OLD way (a start-time key) plus damaged keyframes elsewhere,
  // straight into the state — what an old or corrupted save would hold.
  await page.evaluate((i) => {
    const t = window.__appState.captionTransforms;
    const old = { ...t };
    old['50'] = old[`event:${i}`];
    delete old[`event:${i}`];
    const el = window.__textElements.addTextElement({ kind: 'overlay', start: 0, text: 'BROKEN' });
    window.__updateState({
      captionTransforms: old,
      videoTransform: { keyframes: [{ t: 'soon', values: { scale: 2 } }, { t: 1, easing: 'zigzag', values: { scale: 1.2, opacity: 'half' } }] },
      textElements: window.__appState.textElements.map((e) => (e.id === el.id ? { ...e, keyframes: [null, { t: 2, values: { rotation: 'x' } }, { t: 1, values: { rotation: 10 } }] } : e))
    });
  }, id);
  await page.waitForTimeout(2000); // the autosave
  await page.reload();
  await openDemo(page, { clear: false });
  await page.waitForFunction(() => (window.__appState.captionEvents || []).length > 0, null, { timeout: 15000 });
  await page.waitForTimeout(500);
  const state = await page.evaluate((i) => ({
    migrated: window.__appState.captionTransforms[`event:${i}`]?.keyframes?.map((k) => k.t) || null,
    oldKeyLeft: '50' in window.__appState.captionTransforms,
    video: window.__appState.videoTransform.keyframes,
    text: window.__appState.textElements.find((e) => e.text === 'BROKEN')?.keyframes
  }), id);
  expect(state.migrated).toEqual([0.6, 2.6]);
  expect(state.oldKeyLeft).toBe(false);
  expect(state.video).toEqual([{ t: 1, easing: 'ease-out', values: { scale: 1.2 } }]);
  expect(state.text).toEqual([{ t: 1, values: { rotation: 10 } }]);
  // And it plays: the editor renders across the animated range without error.
  for (const t of [0.4, 1.2, 2.0]) await seek(page, t);
  expect((await mask(page, 'captions-canvas')).px.length).toBeGreaterThan(0);
  expect(errors, errors.join(' | ')).toEqual([]);
});
