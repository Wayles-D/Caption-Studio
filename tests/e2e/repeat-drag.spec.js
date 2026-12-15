// DRAGGING THE SAME OBJECT AGAIN (V2.9.43 fix): a drag on the video used to
// leave the browser's own text selection on the selection box; the next press
// inside it began the browser's drag of that "selection", which cancelled the
// pointer, so the second drag moved the object one step and stopped. Now the
// editing overlay never selects text, and every drag follows the pointer.
//
// Requires `npm run dev:all` (hits :5173).
import { test, expect } from '@playwright/test';

test('a shape dragged out and back three times follows the pointer every time; nothing gets text-selected', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('http://localhost:5173/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
  const x = () => page.evaluate(() => window.__appState.shapeLayers[0].transform.x);
  const b = await page.locator('#caption-transform-box').boundingBox();
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 + 30 };
  const stroke = async (from, dx) => {
    await page.mouse.move(from, c.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(from + (dx * i) / 8, c.y); await page.waitForTimeout(20); }
    await page.mouse.up();
    await page.waitForTimeout(300);
  };
  for (let round = 1; round <= 3; round++) {
    await stroke(c.x, 40);
    expect(await x(), `round ${round}: out`).toBeGreaterThan(64);
    await stroke(c.x + 40, -40);
    // Back where it started (the middle, where it also snaps).
    expect(Math.abs((await x()) - 50), `round ${round}: back`).toBeLessThan(0.01);
    expect(await page.evaluate(() => window.getSelection().type)).not.toBe('Range');
  }
});
