// MOVE A CAPTION WORD WITH YOUR FINGER (V2.9.147), in the real editor: press one
// button, drag the word, and it makes that journey at that speed and plays by
// itself; slower, redo, remove, Undo; behind the person where the drag crossed
// them. With a mouse, and with a finger on a phone. The path itself, and the
// export: backend/test_word_path.js.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';
import { serveVideo } from './serveVideo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ffmpeg = createRequire(path.join(here, '..', '..', 'backend', 'package.json'))('ffmpeg-static');
const fx = (f) => path.join(here, '..', 'fixtures', 'objects', f);
let dir;
let talk; // one person in the middle of a street

test.beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'word-move-'));
  talk = path.join(dir, 'talk.mp4');
  const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-loop', '1', '-i', fx('street-bg.jpg'), '-loop', '1', '-i', fx('person-olive.png'),
    '-filter_complex', '[0]scale=360:640:force_original_aspect_ratio=increase,crop=360:640[b];[1]scale=-1:400[p];[b][p]overlay=(W-w)/2:60',
    '-t', '6', '-r', '15', '-g', '15', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', talk]);
  expect(r.status, String(r.stderr)).toBe(0);
});
test.afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

// The follow's model is stood in for: it answers with the whole box it was given.
const FAKE_WORKER = `
self.onmessage = (e) => {
  const { id, op, box, width, height, gridWidth, gridHeight } = e.data;
  if (op === 'reset') return self.postMessage({ id, ok: true });
  if (op === 'matte') return self.postMessage({ id, alpha: new Uint8Array(width * height).fill(255) });
  if (op === 'prompt') self.box = box;
  self.postMessage({ id, box: self.box, alpha: new Uint8Array(gridWidth * gridHeight).fill(255), iou: 0.95, score: 5, pointInside: true });
};`;

const WORDS = [['make', 1, 1.3], ['it', 1.3, 1.5], ['FLY', 1.5, 1.9], ['now', 3.6, 4]];

async function open(page) {
  await page.route('**/tamWorker.js*', (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE_WORKER }));
  await serveVideo(page, talk);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.evaluate((list) => {
    const words = list.map(([word, start, end], wordIndex) => ({ word, start, end, wordIndex }));
    const phrases = [{ start: 1, end: 4, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
    window.__timelineClock.seekTimeline(1.7);
  }, WORDS);
  await page.waitForFunction(() => window.__debugWordScreenRect?.(2) != null);
}
/** The word's centre on the page. */
const wordAt = (page, i = 2) => page.evaluate((n) => {
  const r = window.__debugWordScreenRect(n); const f = document.getElementById('state-video').getBoundingClientRect();
  return { x: f.left + r.centerX, y: f.top + r.centerY };
}, i);
const frameOf = (page) => page.evaluate(() => { const f = document.getElementById('state-video').getBoundingClientRect(); return { left: f.left, top: f.top, width: f.width, height: f.height }; });
const pathOf = (page, i = 2) => page.evaluate((n) => window.__appState.captionTransforms?.[`w${n}`]?.path || null, i);
const undoBlur = (page) => page.evaluate(() => document.activeElement?.blur());

/** A drag through the points, taking about `ms`. */
async function drag(page, points, ms, touch = null) {
  const send = touch
    ? (type, p) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y }] })
    : (type, p) => (type === 'touchStart' ? page.mouse.move(p.x, p.y).then(() => page.mouse.down()) : type === 'touchEnd' ? page.mouse.up() : page.mouse.move(p.x, p.y));
  await send('touchStart', points[0]);
  const began = Date.now();
  while (Date.now() - began < ms) {
    const u = ((Date.now() - began) / ms) * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(u)); const f = u - i;
    await send('touchMove', { x: points[i].x + (points[i + 1].x - points[i].x) * f, y: points[i].y + (points[i + 1].y - points[i].y) * f });
    await page.waitForTimeout(12);
  }
  await send('touchMove', points.at(-1));
  await send('touchEnd', points.at(-1));
}

/** Two taps: the caption, then the word. */
async function pick(page, tap) {
  const p = await wordAt(page);
  await tap(p); await page.waitForTimeout(60); await tap(p);
}

test('drag a word: it makes that journey, plays back, slower, one Undo each, Escape and Remove', async ({ page }) => {
  test.setTimeout(90000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page);
  await expect(page.locator('#word-move-start')).toHaveCount(0);
  await pick(page, (p) => page.mouse.click(p.x, p.y));
  await page.locator('#word-move-start').click();
  await expect(page.locator('#word-move-hint')).toContainText('FLY');

  // Escape: as if nothing happened.
  await page.keyboard.press('Escape');
  await expect(page.locator('#word-move-start')).toBeVisible();
  expect(await pathOf(page)).toBeNull();

  await page.locator('#word-move-start').click();
  const home = await wordAt(page); const f = await frameOf(page);
  const to = { x: f.left + f.width * 0.25, y: f.top + f.height * 0.2 };
  await drag(page, [home, to], 700);
  const path = await pathOf(page);
  expect(path.dur).toBeGreaterThan(0.4); expect(path.dur).toBeLessThan(1.4);
  // It plays by itself, and ends up where the finger let go.
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').paused), { timeout: 15000 }).toBe(false);
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').paused), { timeout: 20000 }).toBe(true);
  await expect(page.locator('#word-move-bar')).toBeVisible();
  const box = await page.locator('#caption-transform-box').boundingBox();
  expect(Math.abs(box.x + box.width / 2 - to.x), 'the selection follows the word').toBeLessThan(14);
  expect(Math.abs(box.y + box.height / 2 - to.y)).toBeLessThan(14);
  // Before it is said it is at home, in its caption.
  const at = (t) => page.evaluate((x) => { const a = window.__wordMove.wordPathNow(2, x); return a && [a.x, a.y]; }, t);
  expect(await at(1.2)).toEqual([0, 0]);

  await page.locator('#word-move-slower').click();
  const slow = await pathOf(page);
  expect(slow.speed).toBeCloseTo(path.speed * 0.75, 2);
  await undoBlur(page); await page.keyboard.press('Control+z');
  expect((await pathOf(page)).speed).toBe(path.speed);
  await undoBlur(page); await page.keyboard.press('Control+z');
  expect(await pathOf(page), 'the whole drag is one Undo').toBeNull();
  await page.keyboard.press('Control+Shift+z');
  expect(await pathOf(page)).not.toBeNull();
  if (await page.locator('#word-move-remove').count()) { await page.locator('#word-move-remove').click(); expect(await pathOf(page)).toBeNull(); }
  expect(errors).toEqual([]);
});

test('on a phone, with a finger: across the person, then behind them', async ({ browser }) => {
  test.setTimeout(100000);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, storageState: 'tests/e2e/auth-state/signed-in.json' });
  const page = await ctx.newPage(); const touch = await ctx.newCDPSession(page);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await pick(page, (p) => page.touchscreen.tap(p.x, p.y));
  await expect(page.locator('#word-move-start')).toBeVisible(); if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-a.png') });
  await page.locator('#word-move-start').tap();
  await page.waitForTimeout(500);
  const f = await frameOf(page);
  const spot = (x, y) => ({ x: f.left + f.width * x, y: f.top + f.height * y });
  await drag(page, [await wordAt(page), spot(0.12, 0.6), spot(0.12, 0.35), spot(0.9, 0.35)], 1400, touch);
  expect(await pathOf(page)).toMatchObject({ behind: 'auto', spans: [], rest: false });
  await page.locator('#word-move-behind').tap();
  await expect(page.locator('#word-move-behind')).toHaveAttribute('aria-pressed', 'true', { timeout: 90000 });
  const path = await pathOf(page);
  expect(path.trackKey).toBeTruthy();
  expect(path.spans.length).toBeGreaterThan(0);
  // While it is back there: on its own canvas, with the person over it.
  await page.evaluate(() => document.getElementById('preview-video').pause());
  const middle = await page.evaluate((p) => window.__wordMove.timeOfShare(2, (p.spans[0][0] + p.spans[0][1]) / 2), path);
  await page.evaluate((t) => window.__timelineClock.seekTimeline(t), middle);
  await expect.poll(() => page.evaluate((t) => window.__occlusion.debugOcclusionAt(t).filter((o) => o.hasMask).length, middle)).toBe(1);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.locator('#word-move-behind').tap();
  expect(await pathOf(page)).toMatchObject({ behind: 'none', spans: [], rest: false });
  expect(errors).toEqual([]);
  await ctx.close();
});
