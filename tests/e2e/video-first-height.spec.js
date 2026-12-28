// THE VIDEO COMES FIRST (V2.9.107): the timeline was 288px on every screen, so
// on a short phone the video was about 100px tall. It now keeps a usable size
// on any phone, however far the timeline's edge is dragged, when a dragged
// height comes back on a shorter screen, and with a tool's panel open.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

async function open(browser, width, height, stored = null) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, storageState: 'tests/e2e/auth-state/signed-in.json' });
  const page = await ctx.newPage();
  if (stored) await page.addInitScript((h) => localStorage.setItem('bhynd.timeline.height', h), String(stored));
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.waitForTimeout(400);
  return { ctx, page };
}
const tall = (page, s) => page.locator(s).first().evaluate((e) => e.getBoundingClientRect().height);

test('a short phone: a real-sized video, whatever the edge is dragged to; double-click puts it back', async ({ browser }) => {
  const { ctx, page } = await open(browser, 375, 667);
  const [stage, timeline] = [await tall(page, '.bhynd-stage'), await tall(page, '#timeline-panel-container')];
  expect(stage).toBeGreaterThan(240);
  expect(timeline).toBeGreaterThanOrEqual(140);
  const edge = await page.locator('#timeline-resize-handle').boundingBox();
  // Right of the middle: the play bar's buttons are above the edge, never over it.
  await page.mouse.move(edge.x + 187, edge.y + 4); await page.mouse.down(); await page.mouse.move(187, 60, { steps: 8 }); await page.mouse.up();
  expect(await tall(page, '#timeline-panel-container'), 'it does grow').toBeGreaterThan(timeline + 10);
  expect(await tall(page, '.bhynd-stage'), 'and stops in time').toBeGreaterThanOrEqual(205);
  await page.locator('#timeline-resize-handle').dispatchEvent('dblclick');
  expect(await tall(page, '#timeline-panel-container')).toBeCloseTo(timeline, 0);
  // A tool's panel covers the timeline, not the video.
  await showTool(page, 'Text');
  await page.waitForTimeout(500);
  const sheet = await page.getByRole('slider', { name: 'Resize panel' }).boundingBox();
  const frame = await page.locator('.phone-frame').boundingBox();
  expect(sheet.y).toBeGreaterThanOrEqual(frame.y + frame.height);
  await ctx.close();
});

test('a tall height kept from before, then a shorter screen: the video still has its room', async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844, 480);
  expect(await tall(page, '.bhynd-stage')).toBeGreaterThanOrEqual(205);
  await page.setViewportSize({ width: 390, height: 664 });
  await expect.poll(() => tall(page, '.bhynd-stage')).toBeGreaterThanOrEqual(205);
  await ctx.close();
});
