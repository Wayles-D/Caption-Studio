// MAKE A STORY (V2.9.91): from Home with no video, a script and a recording
// become scenes that follow the voice; then each can be changed like anything
// else. The rules: backend/test_story.js. Needs `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { twoColourPng } from './helpers/png.js';

test.describe.configure({ timeout: 150000 });

const SCRIPT = 'A small red boat left the harbour.\n\nNobody knew where it would go.\n\nThen the wind changed, and everything changed with it.';

/** A "voice": a hum for each sentence, with quiet between, as a WAV. */
function recording(parts = [[0.4, 2.4], [3.2, 5.2], [6.0, 7.0], [7.4, 9.2]], total = 9.8) {
  const rate = 16000; const n = Math.round(total * rate); const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / rate; b.writeInt16LE(parts.some(([s, e]) => t >= s && t < e) ? Math.round(9000 * Math.sin(t * 1400)) : 0, 44 + i * 2); }
  return b;
}
const app = (page, key) => page.evaluate((k) => window.__appState[k], key);
const length = (page) => page.evaluate(() => window.__timelineClock.getTimelineDuration());
async function start(page, shape = 'wide', size = { width: 1440, height: 1000 }) {
  await page.setViewportSize(size); await page.goto('http://localhost:5173/?splash=0');
  await page.locator('[data-start-tile="story"]').click(); await page.locator(`#blank-${shape}`).click(); await page.locator('#blank-story').click();
  await expect(page.locator('#story-sheet')).toBeVisible({ timeout: 60000 });
}

test('a script, a recording and a picture become a video that follows the voice; one Undo; scenes can be changed', async ({ page }) => {
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await start(page);
  // Nothing typed yet: said plainly.
  await page.locator('#story-plan').click();
  await expect(page.locator('#story-problem')).toContainText('script first');
  await page.locator('#story-script').fill(SCRIPT);
  await expect(page.locator('#story-problem')).toHaveCount(0);
  await page.locator('#story-voice-file').setInputFiles({ name: 'me reading.wav', mimeType: 'audio/wav', buffer: recording() });
  await expect(page.locator('#story-voice option:checked')).toContainText('me reading');
  await page.locator('#story-pictures-files').setInputFiles({ name: 'red boat.png', mimeType: 'image/png', buffer: twoColourPng(300, 200, [200, 30, 30], [240, 240, 240]) });
  await expect(page.locator('[data-story-picture][aria-pressed="true"]')).toHaveCount(1);
  await page.locator('#story-ending').fill('Made by me');
  await page.getByRole('radio', { name: '3D rooms' }).or(page.getByText('3D rooms', { exact: true })).first().click();
  await page.locator('#story-plan').click();
  const first = page.locator('[data-story-scene="0"]');
  await expect(first).toContainText('A small red boat left the harbour.');
  // The picture named for the boat is where the boat is said.
  await expect(first).toContainText('red boat');
  await expect(first.getByLabel('Scene', { exact: true })).toHaveValue('photoSlide');
  await page.locator('[data-story-scene="1"]').getByLabel('Words on screen').fill('Nobody knew');
  await page.locator('#story-build').click();
  await expect(page.locator('#story-sheet')).toHaveCount(0, { timeout: 60000 });

  const layers = await app(page, 'motionLayers');
  expect(layers.at(-1).recipe).toBe('quietEnd');
  layers.slice(1).forEach((l, i) => expect(l.start).toBeCloseTo(layers[i].end, 3));
  // The empty canvas ends with the story, in the shape asked for.
  expect(Math.abs((await length(page)) - layers.at(-1).end)).toBeLessThan(0.1);
  await expect(page.getByText('1920 × 1080')).toBeVisible();
  // "Nobody" is the second hum, 3.2 seconds in.
  const second = layers.find((l) => l.params.line === 'Nobody knew');
  expect(second.start + second.heard[0].t).toBeGreaterThan(3.0); expect(second.start + second.heard[0].t).toBeLessThan(3.45);

  // The voice moved later: the words follow it, with no Undo step of their own.
  const track = (await app(page, 'audioTracks'))[0];
  await page.evaluate((id) => window.__audioTimeline.moveAudioTrack(id, 0.5), track.id);
  await expect.poll(async () => (await app(page, 'motionLayers')).find((l) => l.id === second.id).heard.find((w) => /^nobody$/i.test(w.w))?.t).toBeCloseTo(second.heard[0].t + 0.5, 2);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await app(page, 'motionLayers')).find((l) => l.id === second.id).heard[0].t).toBeCloseTo(second.heard[0].t, 2);

  // A scene, picked and turned into another kind: its words and picture stay.
  await page.evaluate((id) => window.__motionLayers.selectMotionLayer(id), layers[0].id);
  await expect(page.locator('#motion-follow')).toBeChecked();
  await page.locator('#motion-scene-kind').selectOption('screenShow');
  const changed = (await app(page, 'motionLayers'))[0];
  expect(changed.recipe).toBe('screenShow'); expect(changed.params.line).toBe(layers[0].params.line); expect(changed.params.picture).toBe(layers[0].params.picture); expect(changed.follow).toBe(true);
  // One room for all of them.
  await page.locator('#motion-look-night').click(); await page.locator('#motion-look-all').click();
  expect((await app(page, 'motionLayers')).every((l) => l.params.look === 'night')).toBe(true);
  expect(errs).toEqual([]);
});

test('on a phone it fits, and an empty tall canvas can be started too', async ({ page }) => {
  await start(page, 'tall', { width: 390, height: 844 });
  const box = await page.locator('#story-sheet').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390); expect(box.y + box.height).toBeLessThanOrEqual(844);
  const wide = await page.locator('#story-sheet').evaluate((el) => [...el.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > 391 && !x.closest('.sr-only')).length);
  expect(wide).toBe(0);
  await page.locator('#story-script').fill(SCRIPT); await page.locator('#story-voice').selectOption('none');
  await page.locator('#story-plan').click(); await expect(page.locator('#story-scenes li')).not.toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('phone-scenes.png') });
  await page.locator('#story-back').click(); await expect(page.locator('#story-script')).toHaveValue(SCRIPT);
  await page.keyboard.press('Escape'); await expect(page.locator('#story-sheet')).toHaveCount(0);

  await page.goto('http://localhost:5173/?splash=0');
  await page.locator('[data-start-tile="story"]').click(); await page.locator('#blank-tall').click(); await page.locator('#blank-empty').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoHeight === 1920, null, { timeout: 60000 });
  await expect(page.locator('#story-sheet')).toHaveCount(0);
});

// MOVING COLLAGE (V2.9.92). The rules: backend/test_collage.js.
test('as a moving collage: places become a map, numbers roll, each scene covers the last; dots are placed on a picture', async ({ page }) => {
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await start(page);
  await page.locator('#story-script').fill('A red boat left the harbour.\n\nLagos, Cairo, Paris, Rome.\n\nIt took ninety days.\n\nOne sail. One rope.\n\nNobody believed it.');
  await page.locator('#story-voice').selectOption('none');
  await page.locator('#story-pictures-files').setInputFiles([{ name: 'red boat.png', mimeType: 'image/png', buffer: twoColourPng(300, 200, [200, 30, 30], [240, 240, 240]) }, { name: 'sail.png', mimeType: 'image/png', buffer: twoColourPng(300, 200, [30, 30, 200], [240, 240, 240]) }]);
  await expect(page.locator('[data-story-picture][aria-pressed="true"]')).toHaveCount(2);
  await page.locator('#story-ending').fill('Made by me');
  await page.locator('#story-plan').click();
  const kind = (i) => page.locator(`[data-story-scene="${i}"]`).getByLabel('Scene', { exact: true });
  await expect(kind(0)).toHaveValue('throughWord'); await expect(kind(1)).toHaveValue('travelMap'); await expect(kind(2)).toHaveValue('countRoll'); await expect(kind(3)).toHaveValue('pointOut'); await expect(kind(4)).toHaveValue('turnWords');
  await page.locator('[data-story-scene="4"]').getByLabel('How it takes over').selectOption('circle');
  await page.locator('[data-story-scene="4"]').getByLabel('Colour').selectOption('blue');
  await page.locator('#story-build').click(); await expect(page.locator('#story-sheet')).toHaveCount(0, { timeout: 60000 });
  const layers = await app(page, 'motionLayers');
  expect(layers.map((l) => l.recipe)).toEqual(['throughWord', 'travelMap', 'countRoll', 'pointOut', 'turnWords', 'fullStop']);
  layers.slice(1).forEach((l, i) => { expect(layers[i].end).toBeGreaterThan(l.start + 0.4); expect(l.params.look).not.toBe(layers[i].params.look); });
  expect(layers[2].params.to).toBe('90'); expect(layers[4].params.arrive).toBe('circle'); expect(layers[4].params.look).toBe('blue');
  // While a scene takes over, it is on top of the one before.
  const colourAt = (t, x, y) => page.evaluate(async ([time, u, v]) => { window.__timelineClock.seekTimeline(time); await new Promise((r) => { setTimeout(r, 400); }); const c = document.getElementById('text-elements-canvas'); return [...c.getContext('2d').getImageData(Math.round(c.width * u), Math.round(c.height * v), 1, 1).data]; }, [t, x, y]);
  const last = layers[4]; expect(await colourAt(last.start + 0.49, 0.02, 0.04)).toEqual([31, 67, 255, 255]);

  // A place it does not know is said under the box.
  await page.evaluate((id) => window.__motionLayers.selectMotionLayer(id), layers[1].id);
  await page.locator('#motion-places').fill('Lagos, Nowhereville'); await page.locator('#motion-places').press('Tab');
  await expect(page.locator('#motion-places-note')).toContainText('Nowhereville');
  // Dots: pick the thing, press the picture; the arrow keys move it.
  await page.evaluate((id) => window.__motionLayers.selectMotionLayer(id), layers[3].id);
  const spots = page.locator('#motion-spots-picture'); await spots.scrollIntoViewIfNeeded(); const box = await spots.boundingBox();
  await spots.click({ position: { x: box.width * 0.25, y: box.height * 0.5 } });
  const kept = async () => (await app(page, 'motionLayers')).find((l) => l.id === layers[3].id).params.spots;
  expect((await kept())[0][0]).toBeCloseTo(0.25, 1);
  await expect(page.locator('#motion-spots [data-spot="1"]')).toHaveAttribute('aria-checked', 'true');
  await spots.press('ArrowRight'); expect((await kept())[1][0]).toBeCloseTo(0.52, 2);
  // Turned into another scene of its own set.
  await page.locator('#motion-scene-kind').selectOption('pictureArrives');
  const changed = (await app(page, 'motionLayers')).find((l) => l.id === layers[3].id); expect(changed.recipe).toBe('pictureArrives'); expect(changed.params.arrive).toBe(layers[3].params.arrive); expect(changed.params.picture).toBe(layers[3].params.picture);
  expect(errs).toEqual([]);
});
