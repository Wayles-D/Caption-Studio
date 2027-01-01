// THE FLYING CAMERA (V2.9.138) in the real editor: added, filled, put in another order by
// dragging, on a computer and a phone. The flights themselves: backend/test_flight.js.
import { test, expect } from '@playwright/test';

async function demo(page, size) {
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(0); });
  await page.locator('#timeline-add-motion-btn').click();
}
/** A plain picture of one colour, w × h. */
async function files(page, list) {
  return page.evaluate((all) => all.map(([name, color, w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h); return { name, mimeType: 'image/png', b64: c.toDataURL('image/png').split(',')[1] }; }), list)
    .then((all) => all.map(({ name, mimeType, b64 }) => ({ name, mimeType, buffer: Buffer.from(b64, 'base64') })));
}
const layer = (page) => page.evaluate(() => window.__appState.motionLayers.at(-1));
const texts = async (page) => (await layer(page)).params.stops.map((s) => s.text);
const share = (page, [r, g, b]) => page.evaluate(([R, G, B]) => {
  const c = document.getElementById('text-elements-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - R) < 22 && Math.abs(d[i + 1] - G) < 22 && Math.abs(d[i + 2] - B) < 22) n += 1;
  return n / (d.length / 4);
}, [r, g, b]);
const go = (page, share01) => page.evaluate((k) => { const l = window.__appState.motionLayers.at(-1); window.__timelineClock.seekTimeline(l.start + (l.end - l.start) * k); }, share01);

test('pictures take the examples\' place, words are typed, a row is dragged, and the camera follows the order', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await demo(page, { width: 1440, height: 1000 });
  await expect(page.locator('#motion-flights [data-motion-recipe]')).toHaveCount(5);
  await page.locator('[data-motion-recipe="flight"]').click();
  await expect.poll(async () => (await layer(page))?.recipe).toBe('flight');
  await expect(page.locator('#motion-stops [data-stop]')).toHaveCount(3);

  await page.locator('#motion-stops-pictures').click();
  await page.locator('#motion-stops-media-files').setInputFiles(await files(page, [['a.png', '#E02020', 300, 400], ['b.png', '#2060E0', 500, 300]]));
  await expect.poll(async () => (await layer(page)).params.stops.map((s) => [!!s.source, Math.round(s.ratio * 100)])).toEqual([[true, 75], [true, 167]]);
  await page.locator('#motion-stops-pictures').click();
  await page.locator('#motion-stops-text-1').fill('Red'); await page.locator('#motion-stops-text-1').press('Enter');
  await page.locator('#motion-stops-text-2').fill('Blue'); await page.locator('#motion-stops-text-2').press('Enter');
  await page.locator('#motion-stops-words').click(); await expect(page.locator('#motion-stops-text-3')).toBeFocused();
  await page.keyboard.type('The end of it'); await expect.poll(() => texts(page)).toEqual(['Red', 'Blue', 'The end of it']);
  await page.locator('#motion-stops-text-3').blur();
  await go(page, 0.1); await expect.poll(() => share(page, [224, 32, 32]), { timeout: 15000 }).toBeGreaterThan(0.1);

  // Dragged: the first to the second place, one Undo.
  const [from, to] = [await page.locator('#motion-stops-grab-1').boundingBox(), await page.locator('#motion-stops-grab-2').boundingBox()];
  await page.mouse.move(from.x + 8, from.y + 16); await page.mouse.down(); await page.mouse.move(from.x + 8, from.y + 30, { steps: 3 }); await page.mouse.move(to.x + 8, to.y + 20, { steps: 5 });
  expect(await texts(page)).toEqual(['Red', 'Blue', 'The end of it']); await page.mouse.up();
  await expect.poll(() => texts(page)).toEqual(['Blue', 'Red', 'The end of it']);
  await expect.poll(() => share(page, [32, 96, 224]), { timeout: 15000 }).toBeGreaterThan(0.1);
  await page.keyboard.press('Control+z'); await expect.poll(() => texts(page)).toEqual(['Red', 'Blue', 'The end of it']);
  // By the keyboard, all the way down; it stays on the row it moved.
  await page.locator('#motion-stops-grab-1').focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  await expect.poll(() => texts(page)).toEqual(['Blue', 'The end of it', 'Red']); await expect(page.locator('#motion-stops-grab-3')).toBeFocused();

  // Its own settings; a setting that does nothing here is not shown.
  await page.locator('#motion-stops-more-1').click(); await page.locator('#motion-stops-stay-1-long').click(); await page.locator('#motion-stops-more-1').click();
  await expect.poll(async () => (await layer(page)).params.stops[0].stay).toBe('long');
  await expect(page.locator('#motion-lines-on')).toHaveCount(0); await page.locator('#motion-style-circle').click(); await expect(page.locator('#motion-lines-on')).toBeVisible();
  await page.locator('#motion-title').fill('All three'); await page.locator('#motion-title').press('Enter');
  await go(page, 0.97); await expect.poll(async () => Math.min(await share(page, [224, 32, 32]), await share(page, [32, 96, 224])), { timeout: 15000 }).toBeGreaterThan(0.004);
  await page.locator('#motion-ending-last').click(); await expect(page.locator('#motion-title')).toHaveCount(0);

  await page.locator('#motion-stops-actions-2').click(); await page.getByRole('menuitem', { name: 'Take it out' }).click(); await expect.poll(() => texts(page)).toEqual(['Blue', 'Red']);
  await page.locator('#motion-edit-parts').click(); await expect.poll(async () => (await layer(page)).scene?.nodes?.some((n) => n.kind === 'camera')).toBe(true);
  expect(errors).toEqual([]);
});

test('on a phone: a finger drags a row, nothing goes off the side', async ({ browser }) => {
  test.setTimeout(120000);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const page = await context.newPage();
  await demo(page, { width: 390, height: 844 });
  const card = page.locator('[data-motion-recipe="flight-tower"]'); await card.scrollIntoViewIfNeeded(); await card.click();
  await expect.poll(async () => (await layer(page))?.params?.style).toBe('tower');
  const grab = page.locator('#motion-stops-grab-3'); await grab.scrollIntoViewIfNeeded(); const [a, b] = [await grab.boundingBox(), await page.locator('#motion-stops-grab-1').boundingBox()];
  const touch = await context.newCDPSession(page); const at = (type, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: a.x + 14, y }] });
  await at('touchStart', a.y + 18); for (let i = 1; i <= 6; i += 1) await at('touchMove', a.y + 18 + ((b.y - a.y) * i) / 6); await at('touchEnd');
  await expect.poll(() => texts(page)).toEqual(['And one more', 'Your first idea', 'Then the next']);
  for (const id of ['#motion-stops-text-1', '#motion-stops-more-1', '#motion-stops-actions-1']) { const box = await page.locator(id).boundingBox(); expect(box.x + box.width).toBeLessThanOrEqual(390); }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await context.close();
});
