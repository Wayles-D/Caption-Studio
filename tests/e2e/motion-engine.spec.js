// MOTION ENGINE V2 (V2.9.31), in the real editor: graphics get the shared
// motion gallery (entrance, emphasis with a delay, exit, loop) and the
// preview moves them; the shared Easing picker sets any named curve, a custom
// cubic-bezier dragged by its handles, or a spring by its bounce — each one
// Undo, and kept through a reload; the caption easing list offers every curve.
// The maths: backend/test_motion_engine.js.
//
// Hits :5173 explicitly. Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { clickTimelineButton } from './helpers/timeline.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
// There, and drawn: a fixed wait measured the previous picture on a busy machine.
const seek = async (page, t) => {
  await page.evaluate((x) => window.__timelineClock.seekTimeline(x), t);
  await page.waitForFunction((x) => {
    const v = document.getElementById('preview-video');
    return !v.seeking && v.readyState >= 2 && Math.abs(window.__timelineClock.getTimelineTime() - x) < 0.05;
  }, t);
  await page.evaluate(() => new Promise((r) => { let n = 6; const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); }));
  await page.waitForTimeout(100);
};
const card = (page, group, preset) => page.locator(`[data-object-motion-group="${group}"] [data-motion-preset="${preset}"]`);

/**
 * The bounding box of what is drawn on the objects canvas in a band around
 * the graphic's own height (the demo's captions share the canvas, lower down).
 */
const drawnBox = (page) => page.evaluate(() => {
  const g = window.__appState.graphicLayers[0];
  const c = document.getElementById('text-elements-canvas');
  const band = Math.round(c.height * 0.12);
  const top = Math.max(0, Math.round(c.height * (g.transform.y / 100)) - band);
  const rows = Math.min(c.height - top, band * 2);
  const d = c.getContext('2d').getImageData(0, top, c.width, rows).data;
  let x0 = c.width; let x1 = -1; let y0 = c.height; let y1 = -1;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] < 60) continue;
    const p = i >> 2; const x = p % c.width; const y = top + ((p / c.width) | 0);
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0 };
});

test('a graphic gets the motion gallery; an emphasis waits for its delay, a loop moves it; one Undo each', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await clickTimelineButton(page, '#timeline-add-graphic-btn');
  await page.locator('[data-graphic-kind="tag"]').click();
  const g = (await page.evaluate(() => window.__appState.graphicLayers))[0];
  await expect(page.locator('#gfx-motion')).toBeVisible();
  for (const kind of ['entrance', 'emphasis', 'exit', 'loop']) {
    await expect(page.locator(`#gfx-motion [data-object-motion-group="${kind}"]`)).toBeVisible();
  }
  // The cards play on the graphic itself.
  const thumb = page.locator('[data-object-motion-thumb="emphasis:jello"]');
  const seen = new Set();
  for (let i = 0; i < 10; i++) { seen.add(await thumb.evaluate((c) => c.toDataURL())); await page.waitForTimeout(260); }
  expect(seen.size, 'the Jello card plays').toBeGreaterThan(2);

  // Emphasis: Rubber Band, 0.6 s after it appears (the default), with its delay control.
  await card(page, 'emphasis', 'rubber-band').click();
  const motions = await page.evaluate(() => window.__appState.graphicLayers[0].motions);
  expect(motions).toEqual([expect.objectContaining({ kind: 'emphasis', preset: 'rubber-band', delay: 0.6, easing: 'linear' })]);
  await expect(page.locator('#gfx-emphasis-delay')).toBeVisible();
  // Moved to 1.5 s after it appears — after its own way in has finished.
  await page.locator('#gfx-emphasis-delay').fill('1.5');
  await expect.poll(() => page.evaluate(() => window.__appState.graphicLayers[0].motions[0].delay)).toBe(1.5);
  await seek(page, g.start + 3);
  await expect.poll(() => drawnBox(page), { message: 'the graphic is drawn' }).not.toBeNull();
  const rest = await drawnBox(page);
  await seek(page, g.start + 1.5 + 0.1); // a first swing at its widest (1/8 of its 0.8 s)
  await expect.poll(() => drawnBox(page), { message: 'the graphic is drawn' }).not.toBeNull();
  const stretched = await drawnBox(page);
  console.log('graphic width at rest', rest.w, 'during the rubber band', stretched.w);
  expect(Math.abs(stretched.w - rest.w), 'the emphasis changes its width').toBeGreaterThan(4);
  await seek(page, g.start + 1.2);
  const before = await drawnBox(page);
  expect(Math.abs(before.w - rest.w), 'at rest before its delay').toBeLessThanOrEqual(2);

  // Loop: Spin — the graphic turns while it is up.
  await page.locator('[data-motion-show-all="loop"]').click();
  await card(page, 'loop', 'spin').click();
  await seek(page, g.start + 1.875); // a quarter turn into the second cycle (2.5 s a turn)
  const turned = await drawnBox(page);
  expect(Math.abs(turned.h - rest.h), 'spun: its box changes shape').toBeGreaterThan(8);

  // One Undo each: the loop, the delay, the emphasis.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.graphicLayers[0].motions.map((m) => m.kind))).toEqual(['emphasis']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.graphicLayers[0].motions[0].delay)).toBe(0.6);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.graphicLayers[0].motions || [])).toEqual([]);
  expect(errors).toEqual([]);
});

test('the Easing picker: a named curve, a dragged custom curve and a spring — each one Undo, kept through a reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
  await card(page, 'entrance', 'pop').click();
  const easing = () => page.evaluate(() => window.__appState.shapeLayers[0].motions.find((m) => m.kind === 'entrance').easing);
  await expect(page.locator('#shape-entrance-easing')).toContainText('Ease Out');

  // A named curve, from its group.
  await page.locator('#shape-entrance-easing').click();
  await expect(page.locator('[data-easing-panel]')).toBeVisible();
  await expect(page.locator('[data-easing-option]')).toHaveCount(35);
  await page.locator('[data-easing-option="elastic-out"]').click();
  expect(await easing()).toBe('elastic-out');
  await expect(page.locator('#shape-entrance-easing')).toContainText('Elastic Out');

  // Custom: drag the first handle; one commit on release.
  await page.locator('#shape-entrance-easing').click();
  await page.getByRole('tab', { name: 'Custom' }).click();
  const handle = page.locator('[data-bezier-handle="1"]');
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y - 40, { steps: 6 });
  await page.mouse.up();
  const custom = await easing();
  expect(custom).toMatch(/^cubic-bezier\(/);
  await expect(page.locator('#shape-entrance-easing')).toContainText('Custom curve');
  // Arrow keys nudge a handle.
  await handle.focus();
  await page.keyboard.press('ArrowUp');
  const nudged = await easing();
  expect(nudged).not.toBe(custom);
  await page.keyboard.press('Escape');

  // Spring: the bounce slider.
  await page.locator('#shape-entrance-easing').click();
  await page.getByRole('tab', { name: 'Spring' }).click();
  const slider = page.locator('[data-spring-bounce]');
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  expect(await easing()).toMatch(/^spring\(0\.(35|4)\)$/);
  await page.keyboard.press('Escape');

  // Undo walks back through them; a reload keeps the curve.
  await page.keyboard.press('Control+z');
  await expect.poll(easing).not.toMatch(/^spring\(0\.4\)$/);
  await page.locator('#shape-entrance-easing').click();
  await page.getByRole('tab', { name: 'Presets' }).click();
  await page.locator('[data-easing-option="spring-wobbly"]').click();
  expect(await easing()).toBe('spring-wobbly');
  await page.waitForTimeout(1500); // the project autosave
  await page.reload();
  await page.waitForFunction(() => (window.__appState?.shapeLayers || []).length === 1);
  expect(await page.evaluate(() => window.__appState.shapeLayers[0].motions.find((m) => m.kind === 'entrance').easing)).toBe('spring-wobbly');
  expect(errors).toEqual([]);
});

test('the caption easing list offers every curve, grouped', async ({ page }) => {
  await setup(page);
  await page.locator('#dock-tab-captions').click();
  await page.locator('#dock-tools button[title="Caption entrance"]').click();
  await expect(page.locator('#caption-animation-easing-group')).toBeVisible();
  const options = await page.evaluate(() => [...document.querySelectorAll('#caption-animation-easing-select option')].map((o) => o.value));
  expect(options).toContain('elastic-out');
  expect(options).toContain('spring-bouncy');
  expect(options.length).toBe(35);
  const groups = await page.evaluate(() => [...document.querySelectorAll('#caption-animation-easing-select optgroup')].map((g) => g.label));
  expect(groups).toEqual(['Basic', 'Smooth', 'Sharp', 'Playful', 'Springs']);
});
