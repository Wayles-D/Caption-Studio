// YOUR MOTIONS (V2.9.45): save a shape's whole motion, put it on another kind
// of object in one Undo, see it move there, keep it over a reload, delete it.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';
const motionsOf = (page, list) => page.evaluate((k) => window.__appState[k][0].motions, list);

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
const ink = (page) => page.evaluate(() => {
  const c = document.getElementById('text-elements-canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let a = 0;
  for (let i = 3; i < d.length; i += 4) a += d[i];
  return a;
});
async function addShape(page, kind, at) {
  await seek(page, at);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator(`#timeline-shape-menu [data-shape-kind="${kind}"]`).click();
  await expect(page.locator('#shape-motion')).toBeVisible();
}

test('a motion saved from a shape is reused on a graphic, in one Undo, and survives a reload', async ({ page }) => {
  test.setTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await addShape(page, 'rectangle', 3);

  // Nothing to save until it moves.
  await expect(page.locator('#shape-motion-preset-name')).toHaveCount(0);
  await page.locator('[data-object-motion-group="entrance"] [data-motion-preset="pop"]').click();
  await page.locator('[data-motion-show-all="exit"]').click();
  await page.locator('[data-object-motion-group="exit"] [data-motion-preset="sink"]').click();
  const saved = await motionsOf(page, 'shapeLayers');
  expect(saved.map((m) => m.preset)).toEqual(['pop', 'sink']);
  await page.locator('#shape-motion-preset-name').fill('House style');
  await page.locator('#shape-motion-preset-save').click();
  const mine = page.locator('[data-saved-motion="House style"]');
  await expect(mine.getByRole('button', { name: 'Use motion House style' })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#shape-motion-preset-name').fill('house STYLE');
  await expect(page.locator('#shape-motion-preset-save')).toHaveText('Replace');

  // On a graphic, which has a loop of its own: replaced whole, one Undo.
  await page.evaluate(async () => {
    const g = await import('/shared/graphicLayer.js');
    const layer = g.normalizeGraphicLayer({ kind: 'tag', start: 9, end: 12, animIn: 0, animOut: 0, motions: [{ preset: 'pulse', duration: 1 }] });
    window.__updateState({ shapeLayers: [], selectedShapeLayerId: null, graphicLayers: [layer], selectedGraphicLayerId: layer.id });
  });
  await expect(page.locator('#gfx-motion')).toBeVisible();
  const before = await motionsOf(page, 'graphicLayers');
  await page.getByRole('button', { name: 'Use motion House style' }).click();
  expect(await motionsOf(page, 'graphicLayers')).toEqual(saved);
  await seek(page, 10.5);
  const rest = await ink(page);
  await seek(page, 11.95);
  expect(rest).toBeGreaterThan(0);
  expect(await ink(page), 'it leaves with the saved exit').toBeLessThan(rest * 0.6);
  await page.keyboard.press('Control+z');
  await expect.poll(() => motionsOf(page, 'graphicLayers')).toEqual(before);

  await page.waitForTimeout(1200); // the autosave
  await page.reload();
  await page.waitForFunction(() => window.__appState?.graphicLayers?.length === 1);
  await page.evaluate(() => window.__updateState({ selectedGraphicLayerId: window.__appState.graphicLayers[0].id }));
  await expect(mine).toBeVisible();
  // Deleting asks first, in the app's own dialog (V2.9.59).
  await page.getByRole('button', { name: 'More actions for House style' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.locator('#gfx-motion-delete-dialog')).toBeVisible();
  await page.locator('#gfx-motion-delete-dialog-cancel').click();
  await expect(mine).toBeVisible();
  await page.getByRole('button', { name: 'More actions for House style' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.locator('#gfx-motion-delete-dialog-confirm').click();
  await expect(mine).toHaveCount(0);
  expect(await motionsOf(page, 'graphicLayers'), 'deleting it leaves the object alone').toEqual(before);
  expect(errors).toEqual([]);
});
