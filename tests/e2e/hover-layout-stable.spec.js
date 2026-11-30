// HOVER PREVIEW MUST NOT MOVE THE PANEL (the "right panel issue", 29/11/2026).
// Hovering Shadow Mode > None previewed "no shadow", which hid the Shadow
// colour swatch ABOVE the options; the options moved up, the pointer was now
// over Unified, which brought the swatch back — and the panel flickered
// between the two for as long as the pointer rested there. Panels now lay
// themselves out by the committed setting while a hover previews another.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

test('resting on Shadow Mode > None previews it on the video without moving the panel', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://localhost:5173/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate(() => window.__updateState({ shadowMode: 'individual' }, { recordHistory: false }));
  await showTool(page, 'Style');
  const none = page.locator('label', { has: page.locator('input[name="shadow-mode"][value="none"]') });
  await none.scrollIntoViewIfNeeded();
  const swatch = page.locator('#shadow-color-item');
  await expect(swatch).toBeVisible();
  const at = await none.boundingBox();

  // Rest the pointer on None, as in the recording, and watch for a second.
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  const seen = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(80);
    const box = await none.boundingBox();
    seen.push({ y: Math.round(box.y), preview: await page.evaluate(() => window.__appState.shadowMode), swatch: await swatch.isVisible() });
  }
  console.log(JSON.stringify(seen.map((s) => `${s.y}/${s.preview}/${s.swatch ? 'swatch' : '-'}`)));
  // The option stays under the pointer, the preview stays on None, the swatch keeps its place.
  expect(new Set(seen.map((s) => s.y)).size, 'the None option never moves').toBe(1);
  expect(seen.every((s) => s.preview === 'none'), 'the video previews None throughout').toBe(true);
  expect(seen.every((s) => s.swatch), 'the panel keeps its layout').toBe(true);

  // Leaving puts the real setting back; clicking commits None, and THEN the panel updates.
  await page.mouse.move(10, 10);
  await expect.poll(() => page.evaluate(() => window.__appState.shadowMode)).toBe('individual');
  await none.click();
  await expect.poll(() => page.evaluate(() => window.__appState.shadowMode)).toBe('none');
  await expect(swatch).toBeHidden();
});
