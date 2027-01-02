// BEHIND THE SPEAKER, NOBODY MARKED (V2.9.54), in the real editor: one tap on a
// word finds who is talking (the real detector) and puts it behind them, on a
// video with a cut, where the word's time is not the original's; a second word
// uses the same person; two people make it a question.
//
// The follow's model is stood in for (its worker answers with the box it was
// given): what is under test is who is followed and through which footage. The
// real model: tam-occlusion.spec.js (needs a GPU). The rules: test_follow.js.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';
import { serveVideo } from './serveVideo.js';
import { showTool } from './helpers/dock.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ffmpeg = createRequire(path.join(here, '..', '..', 'backend', 'package.json'))('ffmpeg-static');
const fx = (f) => path.join(here, '..', 'fixtures', 'objects', f);
let dir;
let talk; // an empty street for 3 s, then one person until 8 s

test.beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'behind-'));
  talk = path.join(dir, 'talk.mp4');
  const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-loop', '1', '-i', fx('street-bg.jpg'), '-loop', '1', '-i', fx('person-olive.png'),
    '-filter_complex', "[0]scale=360:640:force_original_aspect_ratio=increase,crop=360:640[b];[1]scale=-1:560[p];[b][p]overlay=(W-w)/2:H-h:enable='gte(t,3)'",
    '-t', '8', '-r', '15', '-g', '15', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', talk]);
  expect(r.status, String(r.stderr)).toBe(0);
});
test.afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const FAKE_WORKER = `
self.onmessage = (e) => {
  const { id, op, box, width, height, gridWidth, gridHeight } = e.data;
  if (op === 'reset') return self.postMessage({ id, ok: true });
  if (op === 'matte') return self.postMessage({ id, alpha: new Uint8Array(width * height).fill(255) });
  if (op === 'prompt') self.box = box;
  self.postMessage({ id, box: self.box, alpha: new Uint8Array(gridWidth * gridHeight).fill(255), iou: 0.95, score: 5, pointInside: true });
};`;

/** The editor on `video`, its caption said at `words` ([word, start, end] in the original's seconds). */
async function open(page, video, { words, videoEdits = null }) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.route('**/tamWorker.js*', (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE_WORKER }));
  await serveVideo(page, video);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.evaluate(([list, edits]) => {
    const said = list.map(([word, start, end], wordIndex) => ({ word, start, end, wordIndex }));
    const phrases = [{ start: said[0].start, end: said.at(-1).end, words: said, breakAfterIndices: [] }];
    window.__updateState({ words: said, phrases, ...(edits ? { videoEdits: edits } : {}) }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  }, [words, videoEdits]);
}
const big = (page, index) => page.evaluate((i) => window.__bigWordBehind.bigWordBehind(i), index);
const relationOf = (page, id) => page.evaluate((i) => window.__occlusion.occlusionForLayer(i), id);

const CUT = { segments: [{ id: 'kept', sourceIn: 3, sourceOut: 8, speed: 1 }] };
const WORDS = [['this', 3.6, 3.9], ['is', 3.9, 4.2], ['BIG', 4.2, 4.6], ['and', 5.9, 6.1], ['NEW', 6.1, 6.5]];

test('one tap on a cut video: the speaker is found, followed through the footage shown, one Undo', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, talk, { words: WORDS, videoEdits: CUT });

  const first = await big(page, 2);
  expect(first).toMatchObject({ ok: true, picking: false });
  expect(first.notBehind).toBeUndefined();
  const relation = await relationOf(page, first.id);
  // The word's time on the timeline (3 s earlier than in the original)...
  expect(relation).toMatchObject({ mode: 'behind', followsLayer: true });
  expect(relation.start).toBeCloseTo(1.2, 1);
  // ...the person's in the original, where they are really there.
  const track = await page.evaluate((k) => window.__appState.objectTracks[k], relation.trackKey);
  expect(track.startTime).toBeCloseTo(relation.start + 3, 1);
  expect(track.endTime).toBeCloseTo(relation.end + 3, 1);
  const { x, width } = track.samples[0].box;
  expect(Math.abs(x + width / 2 - 0.5), 'the person in the middle').toBeLessThan(0.08);
  // Drawn: the preview reads a mask while the word is up.
  expect(await page.evaluate((t) => window.__occlusion.debugOcclusionAt(t), relation.start + 0.5)).toMatchObject([{ hasMask: true }]);

  // The person is drawn over the word, and the captions over the person: none of them vanish behind them.
  const order = await page.evaluate(() => window.__layerStack.getLayerStack().map((e) => e.id));
  expect(order.indexOf(first.id)).toBeLessThan(order.indexOf('captions'));

  // One Undo: the word back in its caption, behind nobody.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => [window.__appState.textElements.length, (window.__appState.occlusions || []).length])).toEqual([0, 0]);
  expect(errors).toEqual([]);
});

test('a second word: the same person, only its own footage, and the first keeps its time', async ({ page }) => {
  test.setTimeout(120000);
  await open(page, talk, { words: WORDS.map(([w, s, e], i) => (i < 3 ? [w, s - 0.4, e - 0.4] : [w, s + 0.3, e + 0.3])), videoEdits: CUT });
  // Two sentences, so the first word is gone well before the second is said.
  await page.evaluate(() => {
    const w = window.__appState.words;
    const phrases = [w.slice(0, 3), w.slice(3)].map((words) => ({ start: words[0].start, end: words.at(-1).end, words, breakAfterIndices: [] }));
    window.__updateState({ phrases }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
  const a = await big(page, 2);
  const before = await relationOf(page, a.id);
  const b = await big(page, 4);
  expect(b).toMatchObject({ ok: true, picking: false });
  const [ra, rb] = [await relationOf(page, a.id), await relationOf(page, b.id)];
  expect(rb.trackKey).toBe(ra.trackKey);
  expect([ra.start, ra.end]).toEqual([before.start, before.end]);
  expect(rb.start).toBeGreaterThan(ra.end);
  // What is between the two was stepped over, and claims no person.
  const gaps = await page.evaluate((k) => window.__appState.objectTracks[k].gaps, ra.trackKey);
  expect(gaps).toHaveLength(1);
  expect(gaps[0].start).toBeCloseTo(ra.end + 3, 1);
  expect(gaps[0].end).toBeCloseTo(rb.start + 3, 1);
  for (const r of [ra, rb]) expect(await page.evaluate((t) => window.__occlusion.debugOcclusionAt(t), (r.start + r.end) / 2)).toMatchObject([{ hasMask: true }]);
});

test('two people: it asks, saying why, from the layer’s own panel', async ({ page }) => {
  test.setTimeout(120000);
  await open(page, fx('segment.mp4'), { words: [['one', 0.2, 0.5], ['word', 0.5, 0.9]] });
  await page.evaluate(() => {
    const s = window.__shapeLayers.addShapeLayer('rectangle', { start: 0.1 });
    window.__shapeLayers.updateShapeLayer(s.id, { start: 0.1, end: 1 });
    window.__shapeLayers.selectShapeLayer(s.id);
  });
  await page.locator('#shape-behind-auto').click();
  await expect(page.locator('#shape-behind-picking')).toContainText('more than one person', { timeout: 60000 });
  await page.locator('#shape-behind-pick-cancel').click();
  await expect(page.locator('#shape-behind-auto')).toBeVisible();
});

test('from the word’s own panel on a phone: it stays with the word, and asks there', async ({ page }) => {
  test.setTimeout(120000);
  await open(page, fx('segment.mp4'), { words: [['one', 0.2, 0.5], ['BIG', 0.5, 0.9]] });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__timelineClock.seekTimeline(0.7));
  await page.waitForFunction(() => window.__debugWordScreenRect?.(1) != null);
  const frame = await page.locator('#preview-video').boundingBox();
  const r = await page.evaluate(() => window.__debugWordScreenRect(1));
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  const button = page.locator('#word-big-behind:visible');
  // The sheet opens by itself a moment after the tap; pressing Word then would close it again.
  await button.waitFor({ timeout: 4000 }).catch(() => {});
  if (!(await button.count())) await page.locator('.bhynd-dock-btn', { hasText: 'Word' }).last().click();
  await button.click();
  await expect(page.locator('#word-lifted-behind-picking:visible')).toContainText('more than one person', { timeout: 60000 });
  // Tapping a person is all that is left to do.
  await page.waitForFunction(() => window.__objects.getDetectionsAt(document.getElementById('preview-video').currentTime)?.detections.length > 1, null, { timeout: 60000 });
  await page.evaluate(() => {
    const d = window.__objects.getDetectionsAt(document.getElementById('preview-video').currentTime).detections.find((x) => x.class === 'person');
    window.__objects.selectObject(d);
  });
  await expect(page.locator('#word-lifted-behind-note:visible')).toContainText('Behind', { timeout: 60000 });
});

test('captions behind the person: all, every other one, the ones picked; still captions; Undo', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, talk, { words: [['this', 3.6, 3.9], ['goes', 3.9, 4.4], ['behind', 5, 5.4], ['them', 5.4, 5.8]] });
  await page.evaluate(() => {
    const w = window.__appState.words;
    const phrases = [w.slice(0, 2), w.slice(2)].map((words) => ({ start: words[0].start, end: words.at(-1).end, words, breakAfterIndices: [] }));
    window.__updateState({ phrases }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
  await showTool(page, 'Position');
  await expect(page.locator('#caption-behind-card')).toBeVisible();
  await expect(page.locator('#caption-behind-which')).toHaveCount(0);
  const shown = (t) => page.evaluate((x) => window.__occlusion.debugOcclusionAt(x).length, t);
  await page.evaluate(() => window.__tamSegmentation.putBehindSpeaker('captions'));
  const relation = await relationOf(page, 'captions');
  expect(relation).toMatchObject({ mode: 'behind', which: 'all' });
  expect([relation.start, relation.end]).toEqual([3.6, 5.8]);
  expect([await shown(4), await shown(5.2)]).toEqual([1, 1]);
  await page.locator('#caption-behind-alternate').click();
  expect([await shown(4), await shown(5.2)], 'the first, not the second').toEqual([1, 0]);
  await page.locator('#caption-behind-picked').click();
  expect([await shown(4), await shown(5.2)], 'none picked yet').toEqual([0, 0]);
  const second = await page.evaluate(() => window.__appState.phrases[1].captionEventId);
  await page.evaluate((id) => window.__occlusion.setCaptionBehind(id, true), second);
  expect([await shown(4), await shown(5.2)]).toEqual([0, 1]);
  await page.keyboard.press('Control+z');
  expect(await shown(5.2)).toBe(0);
  expect(errors).toEqual([]);
});
