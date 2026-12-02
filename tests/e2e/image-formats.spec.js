import { test, expect } from '@playwright/test';
import { makeTestImage, COLOURS } from './helpers/imageFixtures.js';

// ANY PICTURE FORMAT, through the real picker and the real server
// (shared/imageFormats.js, backend/utils/imageNormalize.js): BMP, TIFF, SVG,
// AVIF, ICO and JPEG 2000 are converted on upload and drawn from the
// server's copy; a moving GIF / WebP / APNG plays on the video — while
// paused-scrubbing and while playing — and its panel's Loop / Play once /
// Still choice is honoured. Files that are not pictures are turned away in
// plain words, a non-picture before any request is made.
//
// Hits :5173 explicitly (the backend's CORS allowlist covers :5173 only).
// Requires `npm run dev:all`.
const APP_URL = 'http://localhost:5173/?splash=0';

async function openDemo(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.evaluate(() => new Promise((r) => {
    const v = document.getElementById('preview-video');
    if (v.duration > 0) return r();
    v.addEventListener('loadedmetadata', r, { once: true });
  }));
}

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    v.pause();
    const done = () => requestAnimationFrame(() => requestAnimationFrame(resolve));
    if (Math.abs(v.currentTime - time) < 1e-9) return done();
    v.addEventListener('seeked', done, { once: true });
    v.currentTime = time;
  }), t);
}

/** Picks `file` through the timeline's "+ Image" button at `at`; resolves with the new layer once its picture has decoded. */
async function addPicture(page, file, at = 1) {
  await seek(page, at);
  const count = await page.evaluate(() => (window.__appState.imageLayers || []).length);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#timeline-add-image-btn').click();
  await (await chooser).setFiles(file);
  await page.waitForFunction((n) => (window.__appState.imageLayers || []).length === n + 1, count, { timeout: 15000 });
  await page.waitForTimeout(500);
  await seek(page, at + 0.1);
  return page.evaluate(() => window.__appState.imageLayers.at(-1));
}

const rect = async (page, id) => (await page.evaluate(() => window.__debugImageRects())).find((r) => r.id === id);

/** The colour the preview shows at a frame-relative CSS point, across its canvases (top first). */
const colourAt = (page, x, y) => page.evaluate(([px, py]) => {
  const frame = document.getElementById('preview-video').getBoundingClientRect();
  for (const id of ['text-elements-canvas', 'captions-canvas', 'images-under-canvas']) {
    const c = document.getElementById(id);
    if (!c || !c.classList.contains('active')) continue;
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const d = c.getContext('2d').getImageData(Math.round((frame.x + px - r.left) * s), Math.round((frame.y + py - r.top) * s), 1, 1).data;
    if (d[3] > 200) return { canvas: id, rgb: [d[0], d[1], d[2]] };
  }
  return null;
}, [x, y]);

/** The picture's colour on the video (a point in its upper half, clear of the captions). */
async function pictureColour(page, id, box = null) {
  const r = box || await rect(page, id);
  const c = await colourAt(page, r.centerX, r.centerY - r.height / 4);
  return c?.canvas === 'images-under-canvas' ? c.rgb : null;
}

const near = (rgb, want, tol = 40) => !!rgb && rgb.every((v, i) => Math.abs(v - want[i]) <= tol);
const nameOf = (rgb) => Object.keys(COLOURS).find((k) => near(rgb, COLOURS[k])) || `other(${rgb})`;

for (const kind of ['bmp', 'tiff', 'svg', 'avif', 'ico', 'jp2']) {
  test(`a ${kind.toUpperCase()} picture is accepted, converted, and shown on the video`, async ({ page }) => {
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    const file = await makeTestImage(kind);
    await openDemo(page);
    const img = await addPicture(page, file);
    // Stored as a picture both sides draw, measured by the server.
    expect(img.assetId).toMatch(/\.(png|jpg)$/);
    expect(img.naturalWidth).toBeGreaterThan(0);
    expect(img.naturalWidth / img.naturalHeight).toBeCloseTo(kind === 'ico' || kind === 'jp2' ? 128 / 120 : 160 / 120, 1);
    expect(img.animation).toBeUndefined();
    await expect.poll(() => pictureColour(page, img.id).then(nameOf)).toBe('red');
    expect(errs).toEqual([]);
  });
}

test('a moving GIF plays on the video: frames follow the time (scrubbing and playing); Still stops it, Play once holds the last frame', async ({ page }, testInfo) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const file = await makeTestImage('gif', { delay: 400 });
  await openDemo(page);
  const img = await addPicture(page, file, 1);
  expect(img.animation.frameCount).toBe(3);
  expect(img.animation.delays).toEqual([400, 400, 400]);
  expect(img.playback).toBe('loop');

  // Paused, scrubbing: red, green, blue, then round again.
  const at = async (t) => { await seek(page, t); return nameOf(await pictureColour(page, img.id)); };
  await expect.poll(() => at(1.2)).toBe('red');
  expect(await at(1.6)).toBe('green');
  expect(await at(2.0)).toBe('blue');
  expect(await at(2.4)).toBe('red');

  // Playing: the drawn colour changes over time. (Where it sits is read while
  // paused — the on-video handles are not laid out during playback.)
  const box = await rect(page, img.id);
  const whilePlaying = async () => {
    await seek(page, 1.05);
    await page.evaluate(() => document.getElementById('preview-video').play());
    const seen = new Set();
    for (let i = 0; i < 10; i++) {
      seen.add(nameOf(await pictureColour(page, img.id, box)));
      await page.waitForTimeout(100);
    }
    await page.evaluate(() => document.getElementById('preview-video').pause());
    return seen;
  };
  const moving = await whilePlaying();
  expect(moving.size).toBeGreaterThanOrEqual(2);

  // Its panel: the choice, shown because it moves — in both colour themes.
  const card = page.locator('#img-playback');
  await expect(card).toBeVisible();
  await expect(card.getByRole('radio', { name: 'Loop' })).toHaveAttribute('aria-checked', 'true');
  await card.screenshot({ path: testInfo.outputPath('playback-dark.png') });
  await page.evaluate(() => document.body.classList.add('light-theme'));
  await card.screenshot({ path: testInfo.outputPath('playback-light.png') });
  await page.evaluate(() => document.body.classList.remove('light-theme'));

  // Still: the first frame, scrubbing or playing.
  await page.locator('#img-playback-still').click();
  expect((await page.evaluate((id) => window.__appState.imageLayers.find((l) => l.id === id), img.id)).playback).toBe('still');
  expect(await at(1.6)).toBe('red');
  expect(await at(2.0)).toBe('red');
  expect([...(await whilePlaying())]).toEqual(['red']);

  // Play once: plays, then holds the last frame.
  await page.locator('#img-playback-once').click();
  expect(await at(1.6)).toBe('green');
  expect(await at(2.4)).toBe('blue');
  expect(img.end).toBeGreaterThan(2.4);
  expect(await at(img.end - 0.05)).toBe('blue');

  // One undo puts Still back.
  await page.keyboard.press('Control+z');
  expect((await page.evaluate((id) => window.__appState.imageLayers.find((l) => l.id === id), img.id)).playback).toBe('still');
  expect(errs).toEqual([]);
});

for (const kind of ['animated-webp', 'apng']) {
  test(`a moving ${kind === 'apng' ? 'APNG' : 'WebP'} plays too`, async ({ page }) => {
    const file = await makeTestImage(kind, { delay: 400 });
    await openDemo(page);
    const img = await addPicture(page, file, 1);
    expect(img.animation?.frameCount).toBe(3);
    const at = async (t) => { await seek(page, t); return nameOf(await pictureColour(page, img.id)); };
    await expect.poll(() => at(1.2)).toBe('red');
    expect(await at(1.6)).toBe('green');
    expect(await at(2.0)).toBe('blue');
  });
}

test('a still picture shows no playback choice', async ({ page }) => {
  const file = await makeTestImage('png');
  await openDemo(page);
  const img = await addPicture(page, file, 1);
  expect(img.animation).toBeUndefined();
  await expect(page.locator('#image-editor')).toBeVisible();
  await expect(page.locator('#img-playback')).toHaveCount(0);
});

test('a file that is not a picture is turned away in plain words — before any upload', async ({ page }) => {
  const uploads = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/upload/image')) uploads.push(r.url()); });
  await openDemo(page);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#timeline-add-image-btn').click();
  await (await chooser).setFiles(await makeTestImage('text'));
  await expect(page.locator('#app-toast')).toContainText('That file is not a picture');
  expect(uploads).toEqual([]);
  expect(await page.evaluate(() => (window.__appState.imageLayers || []).length)).toBe(0);
});

test('a damaged picture is turned away by the server, in plain words', async ({ page }) => {
  await openDemo(page);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#timeline-add-image-btn').click();
  await (await chooser).setFiles(await makeTestImage('fake-png'));
  await expect(page.locator('#app-toast')).toContainText('could not be opened', { timeout: 10000 });
  expect(await page.evaluate(() => (window.__appState.imageLayers || []).length)).toBe(0);
});
