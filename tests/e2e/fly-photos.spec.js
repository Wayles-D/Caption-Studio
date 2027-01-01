// PHOTOS THAT FLY (V2.9.144): from Home, photos in, a finished flight out; each in
// front of its own colour; what is in a photo can stand out of it.
import { test, expect } from '@playwright/test';

test.describe.configure({ timeout: 120000 });
const layer = (page) => page.evaluate(() => window.__appState.motionLayers.at(-1));
/** A plain picture: a colour, with a dark round thing low in it. */
const photos = (page, list) => page.evaluate((all) => all.map(([name, color, w, h]) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h); x.fillStyle = '#222'; x.beginPath(); x.arc(w / 2, h * 0.7, w * 0.16, 0, 7); x.fill();
  return { name, mimeType: 'image/png', b64: c.toDataURL('image/png').split(',')[1] };
}), list).then((all) => all.map(({ name, mimeType, b64 }) => ({ name, mimeType, buffer: Buffer.from(b64, 'base64') })));
async function fly(page) {
  await page.goto('/?splash=0');
  await page.locator('[data-start-tile="fly"]').click();
  await expect(page.locator('#blank-tall')).toHaveAttribute('aria-checked', 'true');
  // Out of order on purpose: 2, 10, 1. They fly as 1, 2, 10.
  await page.locator('#fly-files').setInputFiles(await photos(page, [['2.png', '#2060E0', 600, 800], ['10.png', '#20B040', 800, 600], ['1.png', '#E8C020', 600, 800]]));
  await expect.poll(async () => (await layer(page))?.recipe, { timeout: 60000 }).toBe('flight');
}

test('three photos from Home become a flight, each in its own colour', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 }); await fly(page);
  const made = await layer(page); const hue = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [y, b, g] = made.params.stops.map((s) => hue(s.tone));
  expect(y[0] > 150 && y[1] > 120 && y[2] < 110).toBe(true); expect(b[2] > b[0] + 80).toBe(true); expect(g[1] > g[0] + 60 && g[1] > g[2] + 40).toBe(true);
  expect([made.start, made.params.behind, made.params.stops.length]).toEqual([0, 'own', 3]);
  await expect.poll(() => page.evaluate(() => window.__timelineClock.getTimelineDuration())).toBeCloseTo(made.end, 0);
  // Nothing about captions or a slow copy gets in its way.
  await expect(page.locator('#motion-stops [data-stop]')).toHaveCount(3);
  // The corner of the frame, behind the photo, is the photo's colour; at the end it is pale.
  const corner = (t) => page.evaluate((at) => { const v = document.getElementById('preview-video'); v.pause(); window.__timelineClock.seekTimeline(at); return new Promise((r) => setTimeout(() => { const c = document.getElementById('text-elements-canvas'); r([...c.getContext('2d').getImageData(Math.round(c.width / 2), 6, 1, 1).data]); }, 400)); }, t);
  const first = await corner(0.3); expect(first[0] > 180 && first[2] < 140).toBe(true);
  const end = await corner(made.end - 0.1); expect(Math.min(...end.slice(0, 3))).toBeGreaterThan(225);
  // Another picture, another colour; the colours are not Undo steps.
  await page.locator('#motion-stops-more-1').click(); await page.locator('#motion-stops-no-picture-1').click();
  await expect.poll(async () => (await layer(page)).params.stops[0].tone).toBe('');
  expect(errors).toEqual([]);
});

test('on a phone its photos open under it, and one can stand out of its photo', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const page = await context.newPage();
  await fly(page);
  await expect(page.locator('#motion-stops-grab-1')).toBeInViewport();
  await page.locator('#motion-stops-more-1').click(); await page.locator('#motion-stops-out-1-out').click();
  await expect(page.locator('#cutout-sheet')).toHaveAttribute('data-state', /ready|choosing/, { timeout: 60000 });
  await page.evaluate(async () => { const m = await import('/src/js/components/pictureCutout.js'); m.drawCutout([[0.3, 0.55], [0.7, 0.55], [0.7, 0.85], [0.3, 0.85]].map(([x, y]) => ({ x, y }))); });
  await expect(page.locator('#cutout-use')).toBeEnabled({ timeout: 60000 }); await page.locator('#cutout-use').click();
  await expect.poll(async () => !!(await layer(page)).params.stops[0].front, { timeout: 30000 }).toBe(true);
  expect((await layer(page)).params.stops[0].lift).toBeGreaterThan(0.1);
  // The settings are still there, and it goes back in.
  await page.locator('#motion-stops-out-1-in').click(); await expect.poll(async () => (await layer(page)).params.stops[0].front).toBe('');
  await context.close();
});
