// MOMENTS (V2.9.135) in the real editor: place, press Next moment, change it, and it moves there.
// The rules: backend/test_moments.js. Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const layer = (page) => page.evaluate(() => window.__appState.motionLayers.at(-1));
const node = async (page, name) => (await layer(page)).scene.nodes.find((n) => n.name === name);
const at = (page) => page.evaluate(() => document.getElementById('preview-video').currentTime);
async function start(page, size = { width: 1440, height: 1000 }, card = '#motion-make-moments') {
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator(card).click();
  if (card === '#motion-make-moments') await expect(page.locator('#motion-moments')).toBeVisible();
}
async function add(page, what, menu = '#motion-add-part') { await page.locator(menu).click(); await page.locator(`[data-add-part="${what}"]`).click(); }
async function type(page, field, value) { const f = page.locator(`#motion-part-${field}`); await f.fill(String(value)); await f.press('Enter'); }

test('placed, dragged in the next moment, and it moves; a new thing comes in, Delete makes it leave; one Undo each', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await expect(page.locator('#moment-next')).toBeDisabled();
  await add(page, 'ellipse'); await page.locator('#moment-next').click();
  await expect(page.locator('#moment-2')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => at(page)).toBeCloseTo(2.7, 1);

  // Dragged on the video: the place it had stays the first moment's.
  const box = await page.locator('#text-elements-canvas').boundingBox(); const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 20, y - 50, { steps: 5 }); await page.mouse.move(x + 60, y - 120, { steps: 5 }); await page.mouse.up();
  let c = await node(page, 'Circle'); expect(c.transform.y.k.map((k) => k.t)).toEqual([1, 1.7]); expect(c.transform.y.k[1].v).toBeLessThan(c.transform.y.k[0].v - 200);
  await expect(page.locator('#moment-count')).toContainText('1 thing changes');
  await page.keyboard.press('Control+z'); expect((await node(page, 'Circle')).transform.y.k).toBeUndefined();
  await page.keyboard.press('Control+Shift+z'); expect((await node(page, 'Circle')).transform.y.k).toHaveLength(2);

  // How it moves, and how long for.
  await page.locator('#moment-ease').selectOption('spring'); expect((await node(page, 'Circle')).transform.y.k[1].e).toBe('spring(0.35)');
  await page.locator('#moment-move').focus(); for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await layer(page)).scene.moments[1]).toMatchObject({ at: 2, move: 1 });

  // Words that come in here, and leave in the next.
  await add(page, 'text'); await page.locator('#motion-part-words').fill('One idea'); await page.locator('#motion-part-words').press('Tab');
  let w = await node(page, 'Text'); expect([w.in, w.text.content]).toEqual([1, 'One idea']);
  await page.locator('#moment-in').selectOption('left'); w = await node(page, 'Text'); expect(w.transform.x.k[0].v).toBeLessThan(w.transform.x.k[1].v - 200);
  await page.locator('#moment-next').click(); await expect(page.locator('#moment-3')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#moment-3').focus(); await page.keyboard.press('Delete');
  await expect.poll(async () => (await node(page, 'Text'))?.out).toBeGreaterThan(3);
  await page.locator('#moment-present-on').click(); await expect.poll(async () => (await node(page, 'Text')).out).toBeUndefined();

  // Back to the first: a change there is the first's alone.
  await page.locator('#moment-1').click(); await page.locator('#motion-studio-left').getByText('Circle', { exact: true }).click(); await type(page, 'transform-y', 1200);
  c = await node(page, 'Circle'); expect(c.transform.y.k[0].v).toBe(1200); expect(c.transform.y.k[1].v).toBeLessThan(900);

  // The same motion on the keyframe timeline, and back.
  await page.locator('#motion-dock-keys').click(); await expect(page.locator('#motion-timeline')).toBeVisible(); await expect(page.locator('#motion-moments')).toHaveCount(0);
  await page.locator('#motion-dock-moments').click(); await expect(page.locator('#moment-3')).toBeVisible();
  await page.locator('#moment-3').click(); await page.locator('#moment-delete').click(); await expect(page.locator('#moment-3')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('lands on a spoken word; paused half way, it goes on to a moment; several move as one or one after another', async ({ page }) => {
  test.setTimeout(120000);
  await start(page);
  await page.evaluate(() => { const v = ['Most', 'people', 'use', 'five']; window.__updateState ? window.__updateState({ words: v.map((word, i) => ({ word, start: 1.2 + i, end: 1.6 + i })) }) : Object.assign(window.__appState, { words: v.map((word, i) => ({ word, start: 1.2 + i, end: 1.6 + i })) }); });
  await add(page, 'ellipse'); await add(page, 'rect'); await page.locator('#moment-next').click();
  await type(page, 'transform-x', 200); await page.locator('#motion-studio-left').getByText('Circle', { exact: true }).click(); await type(page, 'transform-x', 900);
  await page.locator('#moment-word').selectOption({ label: 'five (4.2 s)' });
  await expect.poll(async () => (await layer(page)).scene.moments[1]).toMatchObject({ at: 3.55, said: 'five' }); await expect(page.locator('#moment-2')).toContainText('"five"');
  await page.locator('#moment-apart-on').click();
  const [a, b] = [await node(page, 'Circle'), await node(page, 'Square')].map((n) => n.transform.x.k); expect(b[0].t).toBeGreaterThan(a[0].t); expect(b[1].t).toBeCloseTo(3.55, 2);
  await page.locator('#moments-play').click(); await page.waitForFunction(() => { const v = document.getElementById('preview-video'); return !v.paused && v.currentTime > 4 && v.currentTime < 4.5; }, null, { timeout: 20000 });
  await page.evaluate(() => document.getElementById('preview-video').pause()); await expect.poll(() => at(page)).toBeCloseTo(4.55, 1);
});

test('on a phone: the whole of it in one tab, nothing wider than the screen', async ({ page }) => {
  test.setTimeout(120000);
  await start(page, { width: 390, height: 844 });
  await add(page, 'ellipse', '#moments-add-part'); await page.locator('#moment-next').click(); await expect(page.locator('#moment-2')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#motion-studio-phone-tab-settings').click(); await type(page, 'transform-x', 900); expect((await node(page, 'Circle')).transform.x.k).toHaveLength(2);
  await page.locator('#motion-studio-phone-tab-moments').click(); await expect(page.locator('#moment-count')).toContainText('1 thing changes');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a ready-made motion can go on with moments, and the timeline is still what it opens on', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page, undefined, '[data-motion-recipe="stackUp"]');
  await page.locator('#motion-open-studio').click(); await expect(page.locator('#motion-timeline')).toBeVisible(); const { id } = await layer(page);
  await expect.poll(async () => (await layer(page)).scene?.nodes.length || 0).toBeGreaterThan(3);
  const before = (await layer(page)).scene.nodes.length;
  await page.locator('#motion-dock-moments').click(); await page.locator('#moments-start').click(); await expect(page.locator('#moment-1')).toBeVisible(); await page.locator('#moment-next').click();
  await expect(page.locator('#moment-2')).toHaveAttribute('aria-checked', 'true');
  const l = await layer(page); expect(l.id).toBe(id); expect(l.scene.nodes).toHaveLength(before); expect(l.scene.moments).toHaveLength(2); expect(errors).toEqual([]);
});
