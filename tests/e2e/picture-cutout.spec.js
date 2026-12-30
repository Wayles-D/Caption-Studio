// CUT OUT THE BACKGROUND (V2.9.90): one press on a picture in Media, on the
// video or in a motion scene finds the subject by itself; taps add and take
// away; the cut-out goes into Media and takes the picture's place, and the
// background can be put back. Runs the real models on the CPU, so it is slow.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

test.describe.configure({ timeout: 240000 });

async function setup(page, viewport = { width: 1400, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.goto('http://localhost:5173/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => document.getElementById('preview-video').pause());
}

/** A red mug on a plain blue table, brought into Media. */
const bringPicture = (page) => page.evaluate(async () => {
  const c = document.createElement('canvas'); c.width = 640; c.height = 480; const g = c.getContext('2d');
  g.fillStyle = '#88a8c4'; g.fillRect(0, 0, 640, 480); g.fillStyle = '#c23a26'; g.fillRect(220, 120, 200, 250);
  g.strokeStyle = '#a62c1c'; g.lineWidth = 26; g.beginPath(); g.arc(425, 240, 52, 0, 7); g.stroke();
  const blob = await new Promise((r) => { c.toBlob(r, 'image/png'); });
  const { importMediaFiles } = await import('/src/js/components/mediaLibrary.js');
  const [item] = await importMediaFiles([new File([blob], 'mug.png', { type: 'image/png' })]);
  return item;
});
const ready = (page) => expect(page.locator('#cutout-sheet')).toHaveAttribute('data-state', 'ready', { timeout: 150000 });
const media = (page) => page.evaluate(() => window.__appState.mediaLibrary);
/** The see-through-ness of an asset's picture at a point (0-1 of it). */
const alphaAt = (page, assetId, x, y) => page.evaluate(async ([id, px, py]) => {
  const { getImagePicture } = await import('/src/js/components/imageLayers.js');
  const img = getImagePicture(id); const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight).getContext('2d'); c.drawImage(img, 0, 0);
  return c.getImageData(Math.floor(px * img.naturalWidth), Math.floor(py * img.naturalHeight), 1, 1).data[3];
}, [assetId, x, y]);

test('from Media: it finds the subject; a tap takes it away, Undo brings it back; Use it adds a trimmed cut-out and keeps the original', async ({ page }) => {
  await setup(page);
  const original = await bringPicture(page);
  const tile = page.locator(`.media-tile[data-asset-id="${original.assetId}"]`);
  await tile.hover();
  await tile.getByRole('button', { name: 'Cut out the background of mug.png' }).click();
  await expect(page.getByRole('dialog', { name: 'Cut out the background' })).toBeVisible();
  await ready(page);
  await expect(page.locator('#cutout-use')).toBeEnabled();
  await page.locator('#cutout-picture').click();
  await ready(page);
  await expect(page.locator('#cutout-says')).toHaveText('Tap what you want to keep, or draw round it.');
  await expect(page.locator('#cutout-use')).toBeDisabled();
  // Ctrl+Z here is the sheet's own.
  await page.keyboard.press('Control+z');
  await expect(page.locator('#cutout-use')).toBeEnabled();
  await page.locator('#cutout-use').click();
  await expect(page.locator('#cutout-sheet')).toHaveCount(0, { timeout: 90000 });
  const list = await media(page);
  expect(list).toHaveLength(2);
  expect(list[0].name).toBe('mug (cut out).png');
  expect(list[0].cutFrom.assetId).toBe(original.assetId);
  // Trimmed: smaller than the picture it came from.
  expect(list[0].width).toBeLessThan(320); expect(list[0].height).toBeLessThan(300);
  await page.waitForFunction(async (id) => (await import('/src/js/components/imageLayers.js')).getImagePicture(id), list[0].assetId);
  expect(await alphaAt(page, list[0].assetId, 0.4, 0.5)).toBe(255);
  // Already cut out: it is not offered again.
  await expect(page.locator(`.media-tile[data-asset-id="${list[0].assetId}"] .media-cut`)).toHaveCount(0);
});

test('on the video, from the phone: it stays where it is, one Undo, and the background can be put back', async ({ page }) => {
  await setup(page, { width: 390, height: 844 });
  const original = await bringPicture(page);
  await page.evaluate(async (item) => { const m = await import('/src/js/components/mediaLibrary.js'); await m.placeMediaItem(item); }, original);
  const layer = () => page.evaluate(() => window.__appState.imageLayers[0]);
  const before = await layer();
  // On a phone the picture's settings are a tool away, not over the video.
  await showTool(page, 'Image');
  await page.locator('#img-cutout').click();
  const sheet = page.locator('#cutout-sheet');
  await expect(sheet).toBeVisible();
  await ready(page);
  // All of it fits a phone: nothing runs off the sides.
  const box = await sheet.boundingBox(); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390);
  await expect(page.locator('#cutout-use')).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('phone-sheet.png') });
  await page.locator('#cutout-edge-paper').click();
  await page.locator('#cutout-use').click();
  await expect(sheet).toHaveCount(0, { timeout: 90000 });
  const after = await layer();
  expect(after.assetId).not.toBe(original.assetId);
  expect(after.transform).toEqual(before.transform);
  expect([after.naturalWidth, after.naturalHeight]).toEqual([640, 480]);
  await page.waitForFunction(async (id) => (await import('/src/js/components/imageLayers.js')).getImagePicture(id), after.assetId);
  expect(await alphaAt(page, after.assetId, 0.05, 0.05)).toBe(0);
  expect(await alphaAt(page, after.assetId, 0.5, 0.5)).toBe(255);
  await showTool(page, 'Image');
  await page.locator('#img-background-back').click();
  expect((await layer()).assetId).toBe(original.assetId);
  // Each was one step: Undo gives the cut-out again, then the picture as it was.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  expect((await layer()).assetId).toBe(after.assetId);
  await page.keyboard.press('Control+z');
  expect((await layer()).assetId).toBe(original.assetId);
  await showTool(page, 'Image');
  await expect(page.locator('#img-cutout')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('phone.png') });
});

test('the picture panel offers it, and a picker in a motion scene swaps the cut-out in; Cancel changes nothing', async ({ page }) => {
  await setup(page);
  const original = await bringPicture(page);
  await page.evaluate(async (item) => { const m = await import('/src/js/components/mediaLibrary.js'); await m.placeMediaItem(item); }, original);
  await page.locator('#img-cutout').click();
  await expect(page.locator('#cutout-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#cutout-sheet')).toHaveCount(0);
  expect((await media(page))).toHaveLength(1);

  await page.evaluate(async (item) => {
    const { createMotionLayer } = await import('/shared/motionLayer.js');
    const layer = createMotionLayer({ recipe: 'intoPicture', start: 0, params: { front: `image:${item.assetId}` } });
    window.__updateState({ motionLayers: [layer] }); window.__motionLayers.selectMotionLayer(layer.id);
  }, original);
  await page.getByRole('button', { name: 'Cut out its background' }).first().click();
  await ready(page);
  await page.locator('#cutout-use').click();
  await expect(page.locator('#cutout-sheet')).toHaveCount(0, { timeout: 90000 });
  const [cut] = await media(page);
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers[0].params.front)).toBe(`image:${cut.assetId}`);
});

test('drawing round something keeps it as drawn, and Undo takes it back', async ({ page }) => {
  await setup(page);
  const original = await bringPicture(page);
  const tile = page.locator(`.media-tile[data-asset-id="${original.assetId}"]`); await tile.hover(); await tile.locator('.media-cut').click();
  await ready(page);
  // What goes is faded, what stays is solid.
  const kept = (x, y) => page.locator('#cutout-picture').evaluate((c, [a, b]) => c.getContext('2d').getImageData(Math.floor(a * c.width), Math.floor(b * c.height), 1, 1).data[3] > 200, [x, y]);
  expect(await kept(0.08, 0.1)).toBe(false);
  const box = await page.locator('#cutout-picture').boundingBox(); const to = (x, y) => page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 4 });
  await to(0.03, 0.03); await page.mouse.down(); await to(0.15, 0.03); await expect(page.locator('#cutout-line')).toBeVisible(); await to(0.15, 0.2); await to(0.03, 0.2); await page.mouse.up();
  await expect(page.locator('#cutout-line')).toHaveCount(0);
  await expect.poll(() => kept(0.08, 0.1)).toBe(true); expect(await kept(0.08, 0.3)).toBe(false);
  await ready(page); await page.locator('#cutout-undo').click(); await expect.poll(() => kept(0.08, 0.1)).toBe(false);
});
