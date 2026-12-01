// THE VIDEO'S FRAME ON A PHONE (V2.9.14): zoomed in, its handles used to grow
// with it and land on the play bar and timeline, out of reach. Now they stay
// their size and inside the preview; a corner pulled in still resizes; and two
// fingers pinch to zoom (and twist to turn), one Undo per gesture.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function phone(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, storageState: 'tests/e2e/auth-state/signed-in.json' });
  const page = await ctx.newPage();
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.locator('#timeline-video-chip').click();
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp };
}

const scale = (page) => page.evaluate(() => window.__composition.getCurrentVideoValue('scale'));

test('zoomed in, the frame keeps its handles small, inside the preview and clear of the play bar', async ({ browser }) => {
  const { ctx, page } = await phone(browser);
  await page.evaluate(() => window.__composition.setVideoValues({ scale: 2.4, positionY: 8 }, { recordHistory: true }));
  await page.waitForTimeout(300);
  const stage = await page.locator('.bhynd-stage').boundingBox();
  const play = await page.locator('.timeline-play-btn').first().boundingBox();
  for (const c of ['tl', 'tr', 'bl', 'br']) {
    const h = await page.locator(`#video-transform-box .caption-transform-handle[data-handle="${c}"]`).boundingBox();
    expect(h.width).toBeLessThan(24);
    expect(h.x).toBeGreaterThanOrEqual(stage.x);
    expect(h.x + h.width).toBeLessThanOrEqual(stage.x + stage.width);
    expect(h.y).toBeGreaterThanOrEqual(stage.y);
    expect(h.y + h.height).toBeLessThanOrEqual(stage.y + stage.height);
    expect(h.y + h.height).toBeLessThan(play.y);
  }
  const rot = await page.locator('#video-transform-handle-rotate').boundingBox();
  expect(rot.width).toBeLessThan(40);
  expect(rot.y).toBeGreaterThanOrEqual(stage.y);

  // A corner pulled inward still resizes: dragged toward the centre, it shrinks.
  const s0 = await scale(page);
  const br = await page.locator('#video-transform-box .caption-transform-handle[data-handle="br"]').boundingBox();
  const cx = br.x + br.width / 2; const cy = br.y + br.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 40, cy - 40, { steps: 8 });
  await page.mouse.up();
  expect(await scale(page)).toBeLessThan(s0 - 0.1);
  await ctx.close();
});

test('two fingers pinch the video bigger; one Undo puts it back', async ({ browser }) => {
  const { ctx, page, cdp } = await phone(browser);
  const box = await page.locator('#video-transform-box').boundingBox();
  const cx = box.x + box.width / 2; const cy = box.y + box.height / 2;
  const s0 = await scale(page);
  const pts = (d) => [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(30) });
  for (let d = 35; d <= 75; d += 5) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(d) }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(200);
  const s1 = await scale(page);
  expect(s1).toBeGreaterThan(s0 * 2);
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect.poll(() => scale(page)).toBeCloseTo(s0, 3);
  await ctx.close();
});
