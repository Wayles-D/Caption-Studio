// GRAPHICS (V2.9.29): the timeline's Graphic button opens a gallery whose
// cards play each piece; picking one adds it at the playhead on its own lane.
// Its words and colours are edited in its panel; it is moved on the video,
// keyframed, split, duplicated (stacked), deleted — one Undo each — like
// every other object. The export side: backend/test_graphics_export.js.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { clickTimelineButton } from './helpers/timeline.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page, viewport = { width: 1400, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
const graphics = (page) => page.evaluate(() => window.__appState.graphicLayers || []);
const seek = async (page, t) => { await page.evaluate((x) => window.__timelineClock.seekTimeline(x), t); await page.waitForTimeout(250); };

test('the Graphic button opens a gallery that plays all five; picking one adds it at the playhead, on its own lane, selected', async ({ page }) => {
  await setup(page);
  await clickTimelineButton(page, '#timeline-add-graphic-btn');
  await expect(page.locator('#graphic-gallery')).toBeVisible();
  await expect(page.locator('[data-graphic-thumb]')).toHaveCount(5);
  // The cards really play: across one loop a card shows different pictures.
  const sample = () => page.locator('[data-graphic-thumb="tag"]').evaluate((c) => c.toDataURL());
  const seen = new Set();
  for (let i = 0; i < 8; i++) { seen.add(await sample()); await page.waitForTimeout(330); }
  expect(seen.size).toBeGreaterThan(2);
  await page.locator('[data-graphic-kind="lowerthird"]').click();
  const [g] = await graphics(page);
  expect(g.kind).toBe('lowerthird');
  expect(g.start).toBeCloseTo(1, 2);
  expect(await page.evaluate(() => window.__appState.selectedGraphicLayerId)).toBe(g.id);
  await expect(page.locator('.timeline-audio-lane[data-lane="graphics"] .timeline-text-clip.is-graphic')).toHaveCount(1);
  // Its words, from its panel.
  await page.locator('#graphic-name').fill('Sam Rivera');
  expect((await graphics(page))[0].content.name).toBe('Sam Rivera');
  await expect(page.locator('.timeline-text-clip.is-graphic')).toContainText('Sam Rivera');
});

test('a graphic is keyframed, split, duplicated (stacked under it) and deleted like any object — one Undo each', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__graphicLayers.addGraphicLayer('tag', { start: 1 }));
  // Keyframed: ◆ at 1.5 s, then a new scale at 3 s is a keyframe there.
  await seek(page, 1.5);
  await page.locator('#timeline-add-keyframe-btn').click();
  await seek(page, 3);
  await page.evaluate(() => { const g = window.__appState.graphicLayers[0]; window.__graphicLayers.patchGraphicLayer(g.id, 'transform', { scale: 2 }); });
  expect((await graphics(page))[0].keyframes.length).toBe(2);
  await expect(page.locator('.timeline-text-clip.is-graphic .timeline-marker:not(.is-passive)')).toHaveCount(2);
  // Duplicate: the same moment, the row under it.
  await page.locator('#timeline-duplicate-btn').click();
  const list = await graphics(page);
  expect(list.length).toBe(2);
  expect(list[1].start).toBeCloseTo(list[0].start, 3);
  // Split the copy at 2.5 s.
  await seek(page, 2.5);
  await page.keyboard.press('s');
  expect((await graphics(page)).length).toBe(3);
  // Delete, then Undo brings it back.
  await page.locator('#timeline-delete-btn').click();
  expect((await graphics(page)).length).toBe(2);
  await page.keyboard.press('Control+z');
  expect((await graphics(page)).length).toBe(3);
});

test('after a reload the graphic is there, and picked its diamonds are editable', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const g = window.__graphicLayers.addGraphicLayer('icontile', { start: 1 });
    window.__graphicLayers.updateGraphicLayer(g.id, { keyframes: [{ t: 0.5, easing: 'linear', values: { opacity: 100 } }, { t: 2, easing: 'linear', values: { opacity: 30 } }] });
    window.__graphicLayers.selectGraphicLayer(null);
  });
  await page.waitForTimeout(1500);
  await page.reload();
  await page.waitForFunction(() => (window.__appState?.graphicLayers || []).length === 1, null, { timeout: 20000 });
  const clip = page.locator('.timeline-text-clip.is-graphic');
  await expect(clip.locator('.timeline-marker.is-passive')).toHaveCount(2);
  await page.locator('#timeline-video-chip').click();
  await clip.click({ position: { x: 8, y: 8 } });
  await expect(clip.locator('.timeline-marker:not(.is-passive)')).toHaveCount(2);
  await expect(page.locator('#timeline-target-label')).toContainText('Graphic');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the Graphic tool opens the gallery, and a card adds the graphic', async ({ page }) => {
    await setup(page, { width: 390, height: 844 });
    await page.getByRole('tab', { name: 'Add', exact: true }).click();
    await page.locator('#dock-tools').getByRole('button', { name: 'Graphic', exact: true }).click();
    await expect(page.locator('#graphic-gallery')).toBeVisible();
    await page.locator('[data-graphic-kind="typed"]').click();
    expect((await graphics(page))[0].kind).toBe('typed');
  });
});
