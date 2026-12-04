// UNIVERSAL KEYFRAMES on shapes and images (V2.9.0), through the real UI:
// select a shape, ◆ at one moment, change it in the Shape panel at another —
// it animates between them in the preview; the panel shows the value at the
// playhead; its diamonds sit on its own clip; moving the clip takes the
// animation along; one Undo each.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function openDemo(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.evaluate(() => new Promise((r) => {
    const v = document.getElementById('preview-video');
    if (v.duration > 0) return r();
    v.addEventListener('loadedmetadata', r, { once: true });
  }));
}

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    v.pause();
    const done = () => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 60)));
    if (Math.abs(v.currentTime - time) < 1e-9) return done();
    v.addEventListener('seeked', done, { once: true });
    v.currentTime = time;
  }), t);
}

const shape = (page) => page.evaluate(() => window.__appState.shapeLayers.at(-1));
const drawnX = async (page, id) => (await page.evaluate(() => window.__debugShapeRects())).find((r) => r.id === id)?.centerX;

/** Sets a range slider the way a hand does: the value changes and React hears it. */
async function setSlider(page, selector, value) {
  await page.locator(selector).evaluate((el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

test('a shape keyframed with ◆ and the Shape panel animates between its keyframes; diamonds on its clip; a move takes it along; undo', async ({ page }) => {
  test.setTimeout(60000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await openDemo(page);
  await seek(page, 1);
  await page.evaluate(() => window.__shapeLayers.addShapeLayer('rectangle', { start: 1 }));
  const s0 = await shape(page);
  await showTool(page, 'Shape');
  await expect(page.locator('#shape-x')).toBeVisible();

  // ◆ at 1.5s (0.5s into the shape): the first keyframe, holding how it looks now.
  await seek(page, 1.5);
  await expect(page.locator('#timeline-target-label')).toContainText('Shape');
  await page.locator('#timeline-add-keyframe-btn').click();
  await expect.poll(async () => (await shape(page)).keyframes?.length).toBe(1);
  const k0 = (await shape(page)).keyframes[0];
  expect(k0.t).toBeCloseTo(0.5, 2);
  expect(k0.values.positionX).toBe(s0.transform.x);

  // At 3.5s, move it to 80% in the Shape panel: a second keyframe, the resting value unchanged.
  await seek(page, 3.5);
  await setSlider(page, '#shape-x', 80);
  await expect.poll(async () => (await shape(page)).keyframes?.length).toBe(2);
  const keyed = await shape(page);
  expect(keyed.keyframes[1].t).toBeCloseTo(2.5, 2);
  expect(keyed.keyframes[1].values.positionX).toBe(80);
  expect(keyed.transform.x).toBe(s0.transform.x);

  // In the preview: at its start value before, half way at 2.5s, at 80% after — and the panel follows the playhead.
  await seek(page, 1.2);
  const before = await drawnX(page, keyed.id);
  await seek(page, 3.8);
  const after = await drawnX(page, keyed.id);
  await seek(page, 2.5);
  const mid = await drawnX(page, keyed.id);
  console.log('drawn x (css px): before', before, 'mid', mid, 'after', after);
  expect(after).toBeGreaterThan(before + 20);
  expect(mid).toBeGreaterThan(before + 5);
  expect(mid).toBeLessThan(after - 5);
  const shownMid = Number(await page.locator('#shape-x').inputValue());
  expect(shownMid).toBeGreaterThan(s0.transform.x);
  expect(shownMid).toBeLessThan(80);

  // Its two diamonds are on its own clip.
  await expect(page.locator(`[data-clip-id="${keyed.id}"] .timeline-marker`)).toHaveCount(2);

  // Moving the clip 1s later takes the animation along: the same place, 1s later.
  await page.evaluate((id) => window.__shapeLayers.moveShapeLayer(id, 2), keyed.id);
  await seek(page, 3.5);
  const movedMid = await drawnX(page, keyed.id);
  expect(Math.abs(movedMid - mid)).toBeLessThan(1.5);
  expect((await shape(page)).keyframes.map((k) => +k.t.toFixed(2))).toEqual([0.5, 2.5]);

  // Undo: the move, then the second keyframe.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await shape(page)).start).toBe(1);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await shape(page)).keyframes?.length).toBe(1);
  expect(errs).toEqual([]);
});

test('trimming the start and splitting keep a shape\'s keyframes where they are on the timeline', async ({ page }) => {
  await openDemo(page);
  await seek(page, 1);
  const id = await page.evaluate(() => {
    const s = window.__shapeLayers.addShapeLayer('rectangle', { start: 1 });
    window.__shapeLayers.updateShapeLayer(s.id, { keyframes: [{ t: 0.5, easing: 'linear', values: { positionX: 20 } }, { t: 2.5, easing: 'linear', values: { positionX: 80 } }] });
    return s.id;
  });
  await seek(page, 2.5);
  const mid = await drawnX(page, id);
  await page.evaluate((i) => window.__shapeLayers.trimShapeLayer(i, 'start', 2), id);
  await seek(page, 2.5);
  expect(Math.abs((await drawnX(page, id)) - mid)).toBeLessThan(1.5);
  // Split at 2.2s: the later half carries on from the same place.
  await seek(page, 2.2);
  await page.keyboard.press('s');
  await expect.poll(() => page.evaluate(() => window.__appState.shapeLayers.length)).toBe(2);
  const right = await page.evaluate(() => window.__appState.shapeLayers.find((s) => s.start > 2.1));
  await seek(page, 2.5);
  expect(Math.abs((await drawnX(page, right.id)) - mid)).toBeLessThan(1.5);
});

test('a sound\'s volume keyframed with ◆ and the Audio panel; the panel shows the level at the playhead; one Undo per drag', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await openDemo(page);
  await seek(page, 1);
  const id = await page.evaluate(() => window.__audioTimeline.addSoundEvent('whoosh-soft', 1, { duration: 4 }).id);
  await showTool(page, 'Audio');
  const sound = () => page.evaluate((i) => window.__appState.soundEvents.find((e) => e.id === i), id);
  await expect(page.locator('#timeline-target-label')).toContainText('Sound · volume');

  // ◆ at 1.5s, then at 4s set the level to 20% in the panel.
  await seek(page, 1.5);
  await page.locator('#timeline-add-keyframe-btn').click();
  await expect.poll(async () => (await sound()).keyframes?.length).toBe(1);
  const level = (await sound()).volume;
  await seek(page, 4);
  // The sound's own Volume (the Video sound card above has one too).
  const VOLUME = 'input[aria-label="Volume"]:not(#video-sound-part input)';
  const slider = page.locator(VOLUME).first();
  await setSlider(page, VOLUME, 20);
  await expect.poll(async () => (await sound()).keyframes?.length).toBe(2);
  const s = await sound();
  expect(s.volume).toBe(level);
  expect(s.keyframes[1].t).toBeCloseTo(3, 2);
  expect(s.keyframes[1].values.volume).toBeCloseTo(0.2, 3);
  await expect(page.locator(`[data-clip-id="${id}"] .timeline-marker`)).toHaveCount(2);

  // The panel shows the level at the playhead: between the two half way.
  await seek(page, 2.75);
  const shown = Number(await slider.inputValue());
  expect(shown).toBeLessThan(Math.round(level * 100));
  expect(shown).toBeGreaterThan(20);

  // A drag of the slider (pointer down, moves, up) is one Undo.
  await seek(page, 4);
  const before = JSON.stringify((await sound()).keyframes);
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => JSON.stringify((await sound()).keyframes)).not.toBe(before);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => JSON.stringify((await sound()).keyframes)).toBe(before);
  expect(errs).toEqual([]);
});
