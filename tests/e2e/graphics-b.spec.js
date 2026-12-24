// GRAPHICS PART B (V2.9.44): counter, bar chart, line chart, photo card,
// logo outro — added from the gallery, their numbers and rows checked as they
// are typed, the bars growing on the video, the photo card showing its
// picture, the logo outro going back to its first letter. Export side:
// backend/test_graphics_export.js; model: backend/test_graphics_b.js.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { clickTimelineButton } from './helpers/timeline.js';
import { twoColourPng } from './helpers/png.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
const graphics = (page) => page.evaluate(() => window.__appState.graphicLayers || []);
const seek = async (page, t) => { await page.evaluate((x) => window.__timelineClock.seekTimeline(x), t); await page.waitForTimeout(350); };

async function addFromGallery(page, kind) {
  await clickTimelineButton(page, '#timeline-add-graphic-btn');
  await expect(page.locator('#graphic-gallery')).toBeVisible();
  await page.locator(`[data-graphic-kind="${kind}"]`).click();
  await page.waitForFunction((k) => (window.__appState.graphicLayers || []).some((g) => g.kind === k), kind);
}

/** Pixels near `rgb` inside the graphic's box, over every active preview canvas. */
const countInGraphic = (page, rgb, tol = 45) => page.evaluate(([c, t]) => {
  const [box] = window.__debugGraphicRects();
  if (!box) return -1;
  const frame = document.getElementById('preview-video').getBoundingClientRect();
  let n = 0;
  document.querySelectorAll('#state-video canvas.active').forEach((cv) => {
    const r = cv.getBoundingClientRect();
    const s = cv.width / r.width;
    const x0 = Math.max(0, Math.round((frame.x + box.centerX - box.width / 2 - r.left) * s));
    const y0 = Math.max(0, Math.round((frame.y + box.centerY - box.height / 2 - r.top) * s));
    const w = Math.round(box.width * s); const h = Math.round(box.height * s);
    if (w < 1 || h < 1) return;
    const d = cv.getContext('2d').getImageData(x0, y0, w, h).data;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - c[0]) <= t && Math.abs(d[i + 1] - c[1]) <= t && Math.abs(d[i + 2] - c[2]) <= t) n++;
  });
  return n;
}, [rgb, tol]);

test('the counter: a number that is not one is pointed out as it is typed, and fixed it counts', async ({ page }) => {
  await setup(page);
  await addFromGallery(page, 'counter');
  const field = page.locator('#graphic-value');
  await field.fill('lots');
  await field.blur();
  await expect(page.locator('#graphic-value-problem')).toContainText('Type a number, like 1,000 or 4.5');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  // Live once it shows: fixed, the message goes.
  await field.fill('2,500');
  await expect(page.locator('#graphic-value-problem')).toHaveCount(0);
  expect((await graphics(page))[0].content.value).toBe('2,500');
  // It counts: less green early than at the end.
  const green = [48, 209, 88];
  await seek(page, 1.4);
  const early = await countInGraphic(page, green);
  await seek(page, 4);
  await expect.poll(() => countInGraphic(page, green), 'counted up, and drawn').not.toBe(early);
  const done = await countInGraphic(page, green);
  expect(done).toBeGreaterThan(50);
  // Different digits; the final number is never fewer pixels than "0".
  expect(early).not.toBe(done);
  // Its build time slider exists, with its own words.
  await expect(page.locator('#graphic-build-for')).toBeAttached();
  await expect(page.locator('#graphic-animation')).toContainText('Counting time');
});

test('the bar chart: rows checked as typed; on the video the bars grow', async ({ page }) => {
  await setup(page);
  await addFromGallery(page, 'barchart');
  const field = page.locator('#graphic-data');
  await field.fill('Jan 5');
  await field.blur();
  await expect(page.locator('#graphic-data-problem')).toContainText('a name and then its number');
  await field.fill('A 10, B 20, oops, C 40');
  await expect(page.locator('#graphic-data-problem')).toContainText('“oops” has no number');
  await field.fill('A 10, B 20, C 40');
  await expect(page.locator('#graphic-data-problem')).toHaveCount(0);
  await expect(page.locator('#graphic-data-hint')).toBeVisible();
  const blue = [10, 132, 255];
  await seek(page, 1.35);
  const growing = await countInGraphic(page, blue);
  await seek(page, 4.2);
  await expect.poll(() => countInGraphic(page, blue), 'grown, and drawn').toBeGreaterThan(300);
  const grown = await countInGraphic(page, blue);
  console.log('bar pixels growing / grown:', growing, grown);
  expect(grown).toBeGreaterThan(300);
  expect(growing).toBeLessThan(grown * 0.8);
});

test('the photo card shows its picture; the logo outro goes back to its first letter, one Undo', async ({ page }) => {
  await setup(page);
  await addFromGallery(page, 'photocard');
  await expect(page.locator('#graphic-picture')).toContainText('Pick the picture');
  await page.locator('#graphic-picture-file').setInputFiles({ name: 'halves.png', mimeType: 'image/png', buffer: twoColourPng(200, 200, [220, 30, 30], [30, 60, 220]) });
  await page.waitForFunction(() => !!window.__appState.graphicLayers[0].picture?.assetId);
  await expect(page.locator('#graphic-picture-choose')).toHaveText('Replace picture');
  await seek(page, 3);
  await expect.poll(() => countInGraphic(page, [220, 30, 30])).toBeGreaterThan(300);
  expect(await countInGraphic(page, [30, 60, 220])).toBeGreaterThan(300);

  await page.evaluate(() => window.__graphicLayers.selectGraphicLayer(null));
  await addFromGallery(page, 'logooutro');
  await expect(page.locator('#graphic-picture')).toContainText('first letter of the name');
  await page.locator('#graphic-picture-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: twoColourPng(120, 120, [220, 30, 30], [220, 30, 30]) });
  const logo = () => page.evaluate(() => window.__appState.graphicLayers.find((g) => g.kind === 'logooutro'));
  await page.waitForFunction(() => !!window.__appState.graphicLayers.find((g) => g.kind === 'logooutro')?.picture);
  await page.locator('#graphic-picture-remove').click();
  expect((await logo()).picture).toBeUndefined();
  await page.keyboard.press('Control+z');
  expect((await logo()).picture?.assetId).toBeTruthy();
});
