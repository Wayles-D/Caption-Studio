// STRETCH (V2.9.10): a text made wider without growing taller — the side
// handles on the video, or the Text panel's Stretch slider. One Undo per drag.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

test('a side handle stretches a text wider without making it taller; one Undo; the panel shows it', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  const id = await page.evaluate(() => {
    const el = window.__textElements.addTextElement({ text: 'working', start: 0 });
    window.__textElements.updateTextElementStyle(el.id, { position: 'manual', customPosX: 50, customPosY: 40 }, { recordHistory: false });
    return el.id;
  });
  await page.evaluate(() => new Promise((r) => { const v = document.getElementById('preview-video'); v.pause(); v.addEventListener('seeked', () => setTimeout(r, 300), { once: true }); v.currentTime = 1; }));
  const f = await page.locator('#preview-video').boundingBox();
  const box = () => page.evaluate((r) => window.__debugRefBox(r), `text:${id}`);
  const b0 = await box();
  await page.mouse.click(f.x + b0.centerX, f.y + b0.centerY);

  const right = page.locator('#caption-transform-box .caption-transform-handle[data-stretch="mr"]');
  await expect(right).toBeVisible();
  const h = await right.boundingBox();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2 + 40, h.y + h.height / 2, { steps: 8 });
  await page.mouse.up();

  const stretch = () => page.evaluate((i) => window.__appState.textElements.find((t) => t.id === i).style.textStretch ?? null, id);
  expect(await stretch()).toBeGreaterThan(1.2);
  const b1 = await box();
  expect(b1.width / b0.width).toBeGreaterThan(1.2);
  expect(b1.height).toBeCloseTo(b0.height, 0);
  expect(b1.centerX).toBeCloseTo(b0.centerX, 0);

  // The Text panel's Stretch slider shows the same value.
  await showTool(page, 'Overlay');
  // (The Basic card's Stretch slider holds the stretch itself; it reads it as a percentage.)
  await expect(page.locator('#textel-stretch')).toHaveValue(String(Math.round((await stretch()) * 100) / 100));

  // One Undo puts it back.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect.poll(stretch).toBeNull();
  // (The panel opened beside the video resized it: compare widths to the frame's.)
  const f2 = await page.locator('#preview-video').boundingBox();
  await expect.poll(async () => (await box()).width / f2.width).toBeCloseTo(b0.width / f.width, 2);
  expect(errs).toEqual([]);
});

test('stretch animates: ◆ holds it, a stretch later on is a keyframe there, and in between it eases', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  const id = await page.evaluate(() => {
    const el = window.__textElements.addTextElement({ text: 'working', start: 0 });
    window.__textElements.updateTextElement(el.id, { end: 6 }, { recordHistory: false });
    window.__textElements.updateTextElementStyle(el.id, { position: 'manual', customPosX: 50, customPosY: 40 }, { recordHistory: false });
    return el.id;
  });
  const seek = (t) => page.evaluate((x) => new Promise((r) => { const v = document.getElementById('preview-video'); v.pause(); v.addEventListener('seeked', () => setTimeout(r, 300), { once: true }); v.currentTime = x; }), t);
  const box = () => page.evaluate((r) => window.__debugRefBox(r), `text:${id}`);
  await seek(1);
  const f = await page.locator('#preview-video').boundingBox();
  let b = await box();
  await page.mouse.click(f.x + b.centerX, f.y + b.centerY);
  // ◆ at 1 s: a keyframe holding its stretch (100%).
  await page.locator('#timeline-add-keyframe-btn').click();
  const kfs = () => page.evaluate((i) => window.__appState.textElements.find((t) => t.id === i).keyframes || [], id);
  await expect.poll(async () => (await kfs()).map((k) => k.values.stretch)).toEqual([1]);
  const w1 = (await box()).width;

  // At 3 s, a stretch by its side handle: a second keyframe there.
  await seek(3);
  const right = page.locator('#caption-transform-box .caption-transform-handle[data-stretch="mr"]');
  const h = await right.boundingBox();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2 + 50, h.y + h.height / 2, { steps: 8 });
  await page.mouse.up();
  const list = await kfs();
  expect(list).toHaveLength(2);
  expect(list[1].values.stretch).toBeGreaterThan(1.3);
  // The resting stretch is untouched — the change lives in the keyframe.
  expect(await page.evaluate((i) => window.__appState.textElements.find((t) => t.id === i).style.textStretch ?? null, id)).toBeNull();
  const w3 = (await box()).width;

  // In between, it is in between.
  await seek(2);
  const w2 = (await box()).width;
  expect(w2).toBeGreaterThan(w1 + 2);
  expect(w2).toBeLessThan(w3 - 2);
  expect(errs).toEqual([]);
});
