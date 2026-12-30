// EXPLAINER SCENES (V2.9.122) in the real editor: added from the gallery, changed,
// blanked and opened as parts, on a computer and a phone. The scenes: backend/test_explainer.js.
import { test, expect } from '@playwright/test';

async function demo(page, size) {
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
const layer = (page) => page.evaluate(() => window.__appState.motionLayers[0]);
const yellow = (page) => page.evaluate(() => {
  const c = document.getElementById('text-elements-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 230 && d[i + 1] > 170 && d[i + 1] < 225 && d[i + 2] < 90) n += 1;
  return n / (d.length / 4);
});

test('a chart: its bars and line change, a blank stays blank, its colour is drawn, then it opens as parts', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await demo(page, { width: 1440, height: 1000 });
  await page.locator('#timeline-add-motion-btn').click();
  await expect(page.locator('#motion-explainer-scenes [data-motion-recipe]')).toHaveCount(9);
  await page.locator('[data-motion-recipe="paperBars"]').click();
  await expect.poll(async () => (await layer(page))?.recipe).toBe('paperBars');
  await page.locator('#motion-bars').fill('Then: 5; Now: 50'); await page.locator('#motion-bars').press('Enter');
  await expect.poll(async () => (await layer(page)).params.bars).toBe('Then: 5; Now: 50');
  await page.locator('#motion-line').fill(''); await page.locator('#motion-line').press('Enter');
  await expect.poll(async () => (await layer(page)).params.line).toBe('');
  await page.evaluate(() => { const l = window.__appState.motionLayers[0]; window.__timelineClock.seekTimeline(l.end - 0.2); });
  await expect.poll(() => yellow(page), { timeout: 15000 }).toBeGreaterThan(0.03);
  await page.locator('#motion-edit-parts').click();
  await expect.poll(async () => (await layer(page)).scene?.handmade?.fps).toBe(12);
  expect(errors).toEqual([]);
});

test('on a phone: the empty wall and its crowd', async ({ page }) => {
  test.setTimeout(120000);
  await demo(page, { width: 390, height: 844 });
  await page.locator('#timeline-add-motion-btn').click();
  const card = page.locator('[data-motion-recipe="emptyFrame"]'); await card.scrollIntoViewIfNeeded(); await card.click();
  await expect.poll(async () => (await layer(page))?.recipe).toBe('emptyFrame');
  await page.locator('#motion-crowd-on').scrollIntoViewIfNeeded(); await page.locator('#motion-crowd-on').click();
  await expect.poll(async () => (await layer(page)).params.crowd).toBe('on');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a paper collage: its words and what is behind them change', async ({ page }) => {
  await demo(page, { width: 1500, height: 1000 });
  await page.evaluate(async () => { const m = await import('/src/js/components/motionLayers.js'); m.addMotionLayer('paperCollage'); });
  const now = () => page.evaluate(() => { const l = window.__appState.motionLayers.at(-1); return { recipe: l.recipe, ...l.params }; });
  expect((await now()).recipe).toBe('paperCollage');
  await page.locator('#motion-title').fill('Stolen'); await page.locator('#motion-title').blur();
  await page.locator('#motion-behind-round').click();
  await expect.poll(async () => { const p = await now(); return [p.title, p.behind]; }).toEqual(['Stolen', 'round']);
});

test('pieces land and the pin board: added, changed, lit', async ({ page }) => {
  await demo(page, { width: 1500, height: 1000 });
  const add = (id) => page.evaluate(async (r) => { const m = await import('/src/js/components/motionLayers.js'); m.addMotionLayer(r); }, id);
  const now = () => page.evaluate(() => { const l = window.__appState.motionLayers.at(-1); return { recipe: l.recipe, ...l.params }; });
  await add('pinBoard'); expect((await now()).light).toBe('window');
  await page.locator('#motion-light-off').click(); await expect.poll(async () => (await now()).light).toBe('off');
  await add('piecesLand'); await page.locator('#motion-notes').fill('Paris; Florence'); await page.locator('#motion-notes').blur();
  await expect.poll(async () => { const p = await now(); return [p.recipe, p.notes]; }).toEqual(['piecesLand', 'Paris; Florence']);
});
