// ANYTHING INTO ANYTHING, PART 1 (V2.9.34): a Motion Studio background as a
// gradient or a picture from Media; a picture brought in from the Studio
// (it lands in Media, marked used); a shape filled with a picture; the video
// part switched to show a picture; a shape morphed into a letter, the letter
// checked as it is typed. The maths: backend/test_motion_studio_edit.js
// section 9; the export: backend/test_motion_export.js test 4.
//
// Hits :5173 explicitly. Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { twoColourPng } from './helpers/png.js';

const APP_URL = 'http://localhost:5173/?splash=0';
const YELLOW = [255, 220, 0];

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="reveal"]').click();
  await page.locator('#motion-open-studio').click();
  await expect(page.locator('#motion-background')).toBeVisible();
  await expect.poll(async () => (await layer(page)).scene?.nodes?.length || 0).toBeGreaterThan(1);
}
const layer = (page) => page.evaluate(() => window.__appState.motionLayers[0]);
const node = (page, id) => page.evaluate((nid) => window.__appState.motionLayers[0].scene.nodes.find((n) => n.id === nid), id);

/** The motion canvas's colour at (fx, fy), fractions of its size. */
const pixel = (page, fx, fy) => page.evaluate(([x, y]) => {
  const c = document.getElementById('text-elements-canvas');
  return Array.from(c.getContext('2d').getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data);
}, [fx, fy]);
// The reveal's dark backdrop part lies over the background, so colours are
// read by which channel leads, not by exact value.
const reddish = (px) => px[0] > 60 && px[0] > 3 * px[2];
const bluish = (px) => px[2] > 60 && px[2] > 3 * px[0];
const yellowish = (px) => px[0] > 60 && px[1] > 0.6 * px[0] && px[2] < px[0] / 3;

test('background gradient and picture, a picture in a shape and in the video part, morph into a letter', async ({ page }) => {
  // A real upload and several redraws: more than the default 30 s on a busy machine.
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const lid = (await layer(page)).id;
  // The reveal opens on its dark backdrop; a moment where the backdrop covers the frame.
  await page.evaluate(() => window.__timelineClock.seekTimeline(window.__appState.motionLayers[0].start + 0.05));

  // ── Background: a gradient, red to blue down the frame.
  await page.locator('#motion-background-fill-on').click();
  await page.locator('#motion-background-kind-gradient').click();
  await expect.poll(async () => !!(await layer(page)).scene.background?.color2).toBe(true);
  await expect(page.locator('#motion-background-color2')).toBeVisible();
  await expect(page.locator('#motion-background-angle')).toBeVisible();
  await page.evaluate((id) => window.__motionLayers.setMotionBackground(id, { color: '#FF0000', color2: '#0000FF', angle: 180 }), lid);
  await expect.poll(async () => reddish(await pixel(page, 0.5, 0.01)) && bluish(await pixel(page, 0.5, 0.99))).toBe(true);
  // Back to one colour drops the second.
  await page.locator('#motion-background-kind-colour').click();
  await expect.poll(async () => (await layer(page)).scene.background.color2).toBeUndefined();

  // ── Background: a picture, brought in from the Studio itself.
  await page.locator('#motion-background-kind-picture').click();
  await expect(page.locator('#motion-background-picture')).toBeVisible();
  await page.locator('#motion-background-picture input[type="file"]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: twoColourPng(64, 32, YELLOW, YELLOW) });
  await expect.poll(async () => (await layer(page)).scene.background?.picture || '', { timeout: 20000 }).toMatch(/^image:/);
  const assetId = (await layer(page)).scene.background.picture.slice('image:'.length);
  // In Media now, like any import.
  expect(await page.evaluate((a) => window.__appState.mediaLibrary.some((i) => i.assetId === a && i.kind === 'image'), assetId)).toBe(true);
  await expect.poll(async () => yellowish(await pixel(page, 0.5, 0.01)) && yellowish(await pixel(page, 0.5, 0.99))).toBe(true);
  await expect(page.locator(`#motion-background-picture [data-motion-picture="${assetId}"]`)).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#motion-background-fit-cover')).toBeVisible();

  // ── A shape filled with the same picture, picked from its tile.
  const shapeId = (await layer(page)).scene.nodes.find((n) => n.kind === 'shape' && n.visible !== false && n.id !== 'backdrop').id;
  await page.evaluate((id) => window.__motionLayers.selectMotionNode(id), shapeId);
  await expect(page.locator('#motion-fill-kind-picture')).toBeVisible();
  await page.locator('#motion-fill-kind-picture').click();
  await page.locator(`#motion-fill-picture [data-motion-picture="${assetId}"]`).click();
  await expect.poll(async () => JSON.stringify((await node(page, shapeId)).fill?.media)).toContain(`image:${assetId}`);
  await page.locator('#motion-fill-kind-colour').click();
  await expect.poll(async () => (await node(page, shapeId)).fill?.media || '').toBe('');

  // ── Morph into a letter: checked as it is typed, nothing changes until it is valid.
  await page.locator('#motion-morph-letter-go').click();
  await expect(page.locator('#motion-morph-letter-error')).toHaveText('Type the letter or number it should become.');
  expect(JSON.stringify((await node(page, shapeId)).shape)).not.toContain('glyph');
  await page.locator('#motion-morph-letter').fill('B');
  await expect(page.locator('#motion-morph-letter-error')).toHaveCount(0);
  await page.locator('#motion-morph-letter-go').click();
  await expect.poll(async () => (await node(page, shapeId)).shape?.k?.some((k) => k.v?.type === 'glyph' && k.v.char === 'B')).toBe(true);

  // ── The video part shows the picture instead.
  const mediaNode = (await layer(page)).scene.nodes.find((n) => n.kind === 'media');
  if (mediaNode) {
    await page.evaluate((id) => window.__motionLayers.selectMotionNode(id), mediaNode.id);
    await page.locator('#motion-media-source-picture').click();
    await page.locator(`#motion-media-picture [data-motion-picture="${assetId}"]`).click();
    await expect.poll(async () => JSON.stringify((await node(page, mediaNode.id)).media?.source)).toContain(`image:${assetId}`);
  }

  expect(errors).toEqual([]);
});
