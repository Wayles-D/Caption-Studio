import { test, expect } from '@playwright/test';

// LAYOUTS (V2.9.52): one tap puts the video in a card, half of a split screen
// or the corner; another tap changes it; captions stay on top; one Undo.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page, size = { width: 1400, height: 900 }) {
  await page.setViewportSize(size);
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  // A caption on screen throughout: it stays on top of every layout.
  await page.evaluate(() => {
    const words = 'look at all these apps'.split(' ').map((word, i) => ({ word, start: 1.5 + i, end: 2.4 + i, wordIndex: i }));
    const phrases = [{ start: 1.5, end: 6.4, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases, captionEvents: [] }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
    window.__timelineClock.seekTimeline(2);
  });
  await page.locator('#dock-tab-scene').click();
  await page.locator('.bhynd-dock-btn', { hasText: 'Layout' }).click();
  await expect(page.locator('#layouts-panel')).toBeVisible();
}
const layouts = (page) => page.evaluate(() => (window.__appState.textElements || []).filter((e) => e.layout));
// There, and drawn: a fixed wait measured the previous picture on a busy machine.
const seek = async (page, t) => {
  await page.evaluate((x) => window.__timelineClock.seekTimeline(x), t);
  await page.waitForFunction((x) => {
    const v = document.getElementById('preview-video');
    return !v.seeking && v.readyState >= 2 && Math.abs(window.__timelineClock.getTimelineTime() - x) < 0.05;
  }, t);
  await page.evaluate(() => new Promise((r) => { let n = 6; const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); }));
  await page.waitForTimeout(100);
};
/** The picture's alpha at a place on the frame (0–1), and where the video's own box is, in % of the frame. */
const at = (page, x, y) => page.evaluate(([fx, fy]) => {
  const c = document.getElementById('images-under-canvas');
  if (!c.classList.contains('active')) return null;
  return [...c.getContext('2d').getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data];
}, [x, y]);
const videoBox = (page) => page.evaluate(() => {
  const f = document.getElementById('state-video').getBoundingClientRect();
  const v = document.getElementById('preview-video').getBoundingClientRect();
  return { x: (100 * (v.left - f.left)) / f.width, y: (100 * (v.top - f.top)) / f.height, w: (100 * v.width) / f.width };
});

test('one tap: the video goes into a card and back; another tap makes it a split; one Undo each', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  await page.locator('#layout-card').click();
  await expect.poll(async () => (await layouts(page)).length).toBe(1);
  const [el] = await layouts(page);
  expect(el.start).toBeCloseTo(2, 1);
  // Its own panel stays open, and it is shown arrived.
  await expect(page.locator('#layouts-panel')).toBeVisible();
  await expect.poll(async () => (await at(page, 0.5, 0.5))?.[3]).toBe(0);
  expect((await at(page, 0.03, 0.03)).slice(0, 3)).toEqual([0x15, 0x16, 0x1b]);
  expect((await videoBox(page)).w).toBeCloseTo(78.6, 0);
  // No words on it, so no text handles on the video.
  await expect(page.locator('#caption-transform-box')).toBeHidden();
  // Part way in it is on its way, and before and after it fills the frame.
  await seek(page, el.start + 0.25);
  const half = await videoBox(page);
  expect(half.w).toBeGreaterThan(80); expect(half.w).toBeLessThan(98);
  await seek(page, el.start - 0.3);
  expect((await videoBox(page)).w).toBeCloseTo(100, 1);
  await seek(page, el.end + 0.1);
  expect((await videoBox(page)).w).toBeCloseTo(100, 1);
  await expect.poll(() => at(page, 0.03, 0.03)).toBeNull();

  // Another tap changes this one.
  await seek(page, el.start + 1);
  await page.locator('#layout-top').click();
  expect((await layouts(page)).map((l) => l.layout.type)).toEqual(['top']);
  await expect.poll(async () => (await at(page, 0.5, 0.25))?.[3]).toBe(0);
  expect((await at(page, 0.5, 0.75))[3]).toBe(255);
  expect(errs).toEqual([]);
});

test('Undo takes it away in one step, and Remove too', async ({ page }) => {
  await setup(page);
  await page.locator('#layout-bottom').click();
  await expect.poll(async () => (await layouts(page)).length).toBe(1);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await layouts(page)).length).toBe(0);
  await page.locator('#layout-corner').click();
  await expect.poll(async () => (await layouts(page)).length).toBe(1);
  await page.locator('#layout-remove').click();
  await expect.poll(async () => (await layouts(page)).length).toBe(0);
});

test('the other half: a colour or a picture; the size and the headline; captions stay on top', async ({ page }) => {
  await setup(page);
  await page.locator('#layout-top').click();
  await expect.poll(async () => (await layouts(page)).length).toBe(1);
  await page.locator('#scene-bg-file').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = c.height = 200;
    const x = c.getContext('2d'); x.fillStyle = '#00C853'; x.fillRect(0, 0, 200, 200);
    return c.toDataURL('image/png').split(',')[1];
  }), 'base64') });
  await expect.poll(async () => (await layouts(page))[0].background.type, { timeout: 15000 }).toBe('picture');
  await expect.poll(async () => { const p = await at(page, 0.5, 0.8); return p && p[1] > p[0] + 40 && p[1] > p[2] + 20; }).toBe(true);
  await page.locator('#layout-set-size').fill('65');
  await expect.poll(async () => (await at(page, 0.5, 0.6))?.[3]).toBe(0);
  // A headline card brings its words; back to a split they go again.
  await page.locator('#layout-headline').click();
  await expect.poll(async () => (await layouts(page))[0].text).toBe('YOUR HEADLINE');
  await page.locator('#layout-left').click();
  await expect.poll(async () => (await layouts(page))[0].text).toBe('');
  await expect(page.locator('#caption-transform-box')).toBeHidden();
  // It is drawn beneath the captions' canvas.
  expect(await page.evaluate(() => {
    const below = document.getElementById('images-under-canvas'); const caps = document.getElementById('captions-canvas');
    return Number(getComputedStyle(below).zIndex) < Number(getComputedStyle(caps).zIndex) || !!(below.compareDocumentPosition(caps) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);
});

test('on a phone: one tap, and every choice reachable without sideways scrolling', async ({ page }) => {
  await setup(page, { width: 390, height: 844 });
  await page.locator('#layout-card').click();
  await expect.poll(async () => (await layouts(page)).length).toBe(1);
  expect((await videoBox(page)).w).toBeCloseTo(78.6, 0);
  const wide = await page.evaluate(() => { const p = document.getElementById('layouts-panel'); return p.scrollWidth - p.clientWidth; });
  expect(wide).toBeLessThanOrEqual(1);
  const dock = await page.evaluate(() => { const d = document.getElementById('dock-tools'); return d.scrollWidth - d.clientWidth; });
  expect(dock).toBeLessThanOrEqual(1);
});
