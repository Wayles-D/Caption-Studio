// A PICTURE INSIDE A SHAPE (V2.9.18): Fill or Fit, zoom, move and turn it —
// from the Shape panel, or by dragging it on the video in Adjust mode, where
// the shape itself stays put. One Undo per gesture.
//
// Hits :5173 explicitly (see shape-layers.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import zlib from 'zlib';

const APP_URL = 'http://localhost:5173/?splash=0';

/** A PNG: left half `left`, right half `right` (RGB). */
function twoColourPng(w, h, left, right) {
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(x < w / 2 ? left : right, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const seek = (page, t) => page.evaluate((time) => new Promise((resolve) => {
  const v = document.getElementById('preview-video');
  v.pause();
  const done = () => requestAnimationFrame(() => requestAnimationFrame(resolve));
  if (Math.abs(v.currentTime - time) < 1e-9) return done();
  v.addEventListener('seeked', done, { once: true });
  v.currentTime = time;
}), t);

async function setSlider(page, id, value) {
  await page.locator(`#${id}`).evaluate((el, v) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await page.waitForTimeout(350);
}

/** The colour the preview shows at a frame point (topmost active canvas). */
const colourAt = (page, x, y) => page.evaluate(([px, py]) => {
  const frame = document.getElementById('preview-video').getBoundingClientRect();
  const canvases = Array.from(document.querySelectorAll('#state-video canvas')).filter((c) => c.classList.contains('active'));
  canvases.sort((a, b) => (Number(getComputedStyle(b).zIndex) || 0) - (Number(getComputedStyle(a).zIndex) || 0));
  for (const c of canvases) {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const d = c.getContext('2d').getImageData(Math.round((frame.x + px - r.left) * s), Math.round((frame.y + py - r.top) * s), 1, 1).data;
    if (d[3] > 200) return [d[0], d[1], d[2]];
  }
  return null;
}, [x, y]);
const isRed = (c) => c && c[0] > 180 && c[2] < 90;
const isBlue = (c) => c && c[2] > 180 && c[0] < 90;

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await seek(page, 1);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
  await seek(page, 1.5);
  await page.locator('#shape-fill-file').setInputFiles({ name: 'halves.png', mimeType: 'image/png', buffer: twoColourPng(200, 200, [220, 30, 30], [30, 60, 220]) });
  await page.waitForFunction(() => window.__appState.shapeLayers[0].appearance.fill.kind === 'image');
  await page.waitForTimeout(800);
  const id = await page.evaluate(() => window.__appState.shapeLayers[0].id);
  const rect = (await page.evaluate(() => window.__debugShapeRects())).find((r) => r.id === id);
  return { id, rect };
}

const fillOf = (page) => page.evaluate(() => window.__appState.shapeLayers[0].appearance.fill);

test('the Shape panel moves and zooms the picture inside the shape', async ({ page }) => {
  const { rect } = await setup(page);
  const leftQ = [rect.centerX - rect.width * 0.25, rect.centerY];
  const rightQ = [rect.centerX + rect.width * 0.25, rect.centerY];
  expect(isRed(await colourAt(page, ...leftQ))).toBe(true);
  expect(isBlue(await colourAt(page, ...rightQ))).toBe(true);

  // Moved right by half the shape: the red half now covers the right quarter.
  await setSlider(page, 'shape-picture-x', 50);
  expect((await fillOf(page)).panX).toBe(50);
  expect(isRed(await colourAt(page, ...rightQ))).toBe(true);

  // Back, then zoomed in 3x: the centre's sides are each one colour still, the edge moved out of view.
  await setSlider(page, 'shape-picture-x', 0);
  await setSlider(page, 'shape-picture-zoom', 300);
  expect((await fillOf(page)).zoom).toBe(3);
  expect(isRed(await colourAt(page, rect.centerX - rect.width * 0.1, rect.centerY))).toBe(true);

  // Fit: the whole picture inside the shape, the shape's colour around it.
  await page.locator('#shape-picture-reset').click();
  await page.locator('#shape-picture-fit').click();
  expect((await fillOf(page)).fit).toBe('fit');
});

test('Adjust on the video: dragging moves the picture, not the shape — one Undo', async ({ page }) => {
  const { rect } = await setup(page);
  const frame = await page.locator('#preview-video').boundingBox();
  const before = await page.evaluate(() => window.__appState.shapeLayers[0].transform);
  await page.locator('#shape-picture-adjust').click();
  await expect(page.locator('#caption-transform-box')).toHaveClass(/adjusting-picture/);
  const x = frame.x + rect.centerX - rect.width * 0.25;
  const y = frame.y + rect.centerY;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + rect.width * 0.25, y, { steps: 6 });
  await page.mouse.move(x + rect.width * 0.5, y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const fill = await fillOf(page);
  expect(fill.panX).toBeGreaterThan(40);
  expect(fill.panX).toBeLessThan(60);
  // The shape did not move.
  expect(await page.evaluate(() => window.__appState.shapeLayers[0].transform)).toEqual(before);
  expect(isRed(await colourAt(page, rect.centerX + rect.width * 0.25, rect.centerY))).toBe(true);
  // One Undo: the picture is back.
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  expect((await fillOf(page)).panX || 0).toBe(0);
  // Esc ends the mode.
  await page.keyboard.press('Escape');
  await expect(page.locator('#caption-transform-box')).not.toHaveClass(/adjusting-picture/);
});
