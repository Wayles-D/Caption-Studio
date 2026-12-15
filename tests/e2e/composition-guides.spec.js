// COMPOSITION GUIDES AND SNAPPING (V2.9.42): a Guides button on the preview
// shows centre lines, thirds, the safe area and a grid (editor only, kept in
// this browser); a dragged object snaps to the centre, the edges and the lines
// shown, a pink line marking where; Alt moves freely.
//
// Requires `npm run dev:all` (hits :5173).
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function openWithShape(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
  await expect(page.locator('#caption-transform-box')).toBeVisible();
}

const shapeX = (page) => page.evaluate(() => window.__appState.shapeLayers[0].transform.x);
const boxCentre = async (page) => {
  const b = await page.locator('#caption-transform-box').boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

// Pink lines across the frame's width position (vertical lines: x1 equals x2).
const snapLinesShown = (page) => page.evaluate(() => [...document.querySelectorAll('#composition-guides line[stroke="#FF2D95"]')].filter((l) => l.getAttribute('x1') === l.getAttribute('x2')).length);

// One gesture: out 40 px, then back to 3 px short of where it started (the middle).
async function outAndBack(page, { altOnTheWayBack = false } = {}) {
  const c = await boxCentre(page);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(c.x + 5 * i, c.y);
  await page.waitForTimeout(120);
  const away = { x: await shapeX(page), lines: await snapLinesShown(page) };
  if (altOnTheWayBack) await page.keyboard.down('Alt');
  for (let i = 1; i <= 8; i++) await page.mouse.move(c.x + 40 - (37 * i) / 8, c.y);
  await page.waitForTimeout(120);
  const back = { lines: await snapLinesShown(page) };
  await page.mouse.up();
  if (altOnTheWayBack) await page.keyboard.up('Alt');
  await page.waitForTimeout(150);
  return { away, back, x: await shapeX(page), after: await snapLinesShown(page) };
}

test('a dragged shape snaps to the centre with a pink line, gone when the drag ends', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await openWithShape(page);
  expect(Math.abs((await shapeX(page)) - 50)).toBeLessThan(0.5);
  const r = await outAndBack(page);
  // Well away from every line: moved, no line.
  expect(Math.abs(r.away.x - 50)).toBeGreaterThan(5);
  expect(r.away.lines).toBe(0);
  // 3 px short of the middle: it lands exactly on it, the line showing.
  expect(r.back.lines).toBeGreaterThan(0);
  expect(Math.abs(r.x - 50)).toBeLessThan(0.01);
  expect(r.after).toBe(0);
  expect(errs).toEqual([]);
});

test('holding Alt moves it freely', async ({ page }) => {
  await openWithShape(page);
  const r = await outAndBack(page, { altOnTheWayBack: true });
  expect(r.back.lines).toBe(0);
  expect(Math.abs(r.x - 50)).toBeGreaterThan(0.5);
});

test('the Guides menu shows the guides, remembers them, and Snap can be switched off', async ({ page }) => {
  await openWithShape(page);
  await expect(page.locator('#composition-guides line')).toHaveCount(0);
  await page.locator('#guides-menu-btn').click();
  await expect(page.locator('#guides-menu')).toContainText('never in the exported video');
  await page.locator('#guides-thirds').check();
  await page.locator('#guides-safe').check();
  // Four thirds lines (each drawn as a light line on a dark one).
  await expect(page.locator('#composition-guides line')).toHaveCount(8);
  await expect(page.locator('#composition-guides [data-guide="safe"]')).toHaveCount(1);
  await expect(page.locator('.composition-guides-label')).toHaveText('Safe from app buttons');
  await expect(page.locator('#guides-menu-btn')).toHaveAttribute('aria-pressed', 'true');

  // Snap off: a drag to 3 px from the middle stays where it was put.
  await page.locator('#guides-snap').uncheck();
  await page.locator('#guides-menu-btn').click();
  await expect(page.locator('#guides-menu')).toHaveCount(0);
  const r = await outAndBack(page);
  expect(r.back.lines).toBe(0);
  expect(Math.abs(r.x - 50)).toBeGreaterThan(0.5);

  // Kept after a reload (this browser only).
  await page.reload();
  const demo = page.getByText('Try Demo Video');
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 || /Try Demo Video/.test(document.body.innerText));
  if (await demo.isVisible()) await demo.click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await expect(page.locator('#composition-guides [data-guide="safe"]')).toHaveCount(1);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bhynd-guides')).state);
  expect(saved).toMatchObject({ thirds: true, safe: true, snap: false, centre: false, grid: false });
});
