import { test, expect } from '@playwright/test';

// PICTURE BURST (V2.9.51): pictures chosen from a word's panel fly out from
// that word as it is said, as ordinary pictures in one group; one Undo; the
// shape changes for all; and one can still be moved by itself.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
const APP_URL = 'http://localhost:5173/?splash=0';
const COLOURS = ['#E4572E', '#17BEBB', '#FFC914', '#76B041', '#7A5CFA', '#FF6FB5'];

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => {
    const words = 'look at all these apps'.split(' ').map((word, i) => ({ word, start: 2 + i * 0.4, end: 2.35 + i * 0.4, wordIndex: i }));
    const phrases = [{ start: 2, end: 4.4, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases, captionEvents: [], animationMode: 'karaoke' }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
    window.__timelineClock.seekTimeline(2.9);
  });
  await page.waitForFunction(() => window.__debugWordScreenRect?.(4) != null);
}

/** Six pictures of different shapes, made here. */
const files = (page) => page.evaluate((colours) => colours.map((c, i) => {
  const el = document.createElement('canvas');
  [el.width, el.height] = [[300, 300], [300, 400], [400, 300]][i % 3];
  const x = el.getContext('2d');
  x.fillStyle = c; x.fillRect(0, 0, el.width, el.height);
  return { name: `p${i}.png`, data: el.toDataURL('image/png').split(',')[1] };
}), COLOURS).then((list) => list.map((f) => ({ name: f.name, mimeType: 'image/png', buffer: Buffer.from(f.data, 'base64') })));

const layers = (page) => page.evaluate(() => window.__appState.imageLayers || []);

async function burstFromWord(page, index = 4) {
  const frame = await page.locator('#preview-video').boundingBox();
  const r = await page.evaluate((i) => window.__debugWordScreenRect(i), index);
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await page.locator('#picture-burst-open').click();
  await expect(page.locator('#picture-burst-go')).toBeDisabled();
  await page.locator('#picture-burst input[type=file]').setInputFiles(await files(page));
  await expect(page.locator('#picture-burst-go')).toHaveText('Throw 6 pictures', { timeout: 15000 });
  await page.locator('#picture-burst-go').click();
  await expect.poll(async () => (await layers(page)).length).toBe(6);
  await expect(page.locator('#burst-card')).toBeVisible();
}

test('pictures chosen on a word fly out from it as it is said, and one Undo takes them back', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const word = await page.evaluate(() => { const r = window.__debugWordScreenRect(4); const f = document.getElementById('preview-video').getBoundingClientRect(); return { x: (r.centerX / f.width) * 100, y: (r.centerY / f.height) * 100 }; });
  await burstFromWord(page);
  const made = await layers(page);
  // On the word (said at 3.6), one after another, all leaving together.
  expect(made[0].start).toBeCloseTo(3.6, 2);
  for (let i = 1; i < made.length; i++) expect(made[i].start).toBeGreaterThan(made[i - 1].start);
  expect(new Set(made.map((l) => l.end)).size).toBe(1);
  // Thrown from the word itself.
  made.forEach((l) => {
    expect(l.transform.x + l.burst.dx).toBeCloseTo(word.x, 0);
    expect(l.transform.y + l.burst.dy).toBeCloseTo(word.y, 0);
  });
  // One group: a click takes them all.
  expect(await page.evaluate(() => window.__appState.objectGroups.map((g) => g.refs.length))).toEqual([6]);
  // Drawn: each colour is on screen once landed.
  await expect.poll(() => page.evaluate((colours) => {
    const c = document.getElementById('images-under-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const want = colours.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
    const n = want.map(() => 0);
    for (let p = 0; p < d.length; p += 16) want.forEach((w, i) => { if (Math.abs(d[p] - w[0]) < 6 && Math.abs(d[p + 1] - w[1]) < 6 && Math.abs(d[p + 2] - w[2]) < 6) n[i]++; });
    return n.filter((k) => k > 40).length;
  }, COLOURS)).toBe(6);
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect.poll(async () => (await layers(page)).length).toBe(0);
  expect(await page.evaluate(() => window.__appState.objectGroups.length)).toBe(0);
  expect(errs).toEqual([]);
});

test('another shape moves them all in one step; removing takes all of them', async ({ page }) => {
  await setup(page);
  await burstFromWord(page);
  const card = page.locator('#burst-card');
  const before = await layers(page);
  for (const shape of ['ring', 'scatter', 'pile']) {
    await card.locator(`[data-burst-shape="${shape}"]`).click();
    await expect(card.locator(`[data-burst-shape="${shape}"]`)).toHaveAttribute('aria-checked', 'true');
    const now = await layers(page);
    expect(now.map((l) => l.id)).toEqual(before.map((l) => l.id));
    expect(now[0].start).toBeCloseTo(before[0].start, 5);
    // Still from the same word.
    expect(now[3].transform.x + now[3].burst.dx).toBeCloseTo(before[3].transform.x + before[3].burst.dx, 3);
  }
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect(card.locator('[data-burst-shape="scatter"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#burst-remove').click();
  await expect.poll(async () => (await layers(page)).length).toBe(0);
});

test('without a word: from the Image panel, out of the middle at the playhead', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__timelineClock.seekTimeline(6));
  await page.getByRole('tab', { name: 'Add', exact: true }).click();
  await page.locator('#dock-tools').getByRole('button', { name: 'Image', exact: true }).click();
  await page.locator('#picture-burst-open').click();
  await page.locator('#picture-burst input[type=file]').setInputFiles((await files(page)).slice(0, 3));
  await expect(page.locator('#picture-burst-go')).toHaveText('Throw 3 pictures', { timeout: 15000 });
  await page.locator('#picture-burst-go').click();
  await expect.poll(async () => (await layers(page)).length).toBe(3);
  const made = await layers(page);
  expect(made[0].start).toBeCloseTo(6, 1);
  expect(made[0].transform.x + made[0].burst.dx).toBeCloseTo(50, 3);
});
