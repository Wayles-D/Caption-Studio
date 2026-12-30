// MOTION LAYERS (V2.10, Motion Studio), in the real editor: the timeline's
// Motion button opens the Motion panel, whose cards PLAY their scenes; a card
// adds the motion at the playhead, on its own Motion lane, selected. The
// preview draws it (the full stop grows into a ball and rolls; the reveal
// opens a dark screen onto the playing video), its settings change it (text,
// colours, starting shape — with friendly inline errors), the clip moves and
// trims, Delete removes it, Undo brings it back, and it survives a reload.
// The maths: backend/test_motion_studio.js; the export: backend/test_motion_export.js.
//
// Hits :5173 explicitly. Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
// Waits for the video's own seek to land (the preview repaints on it), then a moment more.
const seek = async (page, t) => {
  await page.evaluate((x) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    let done = false;
    const finish = () => { if (!done) { done = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); } };
    v.addEventListener('seeked', finish, { once: true });
    window.__timelineClock.seekTimeline(x);
    setTimeout(finish, 2000);
  }), t);
  await page.waitForTimeout(300);
};

/** Pixels on the objects canvas near a colour, and their middle — read straight off the canvas the preview draws. */
const colourOnCanvas = (page, rgb, tol = 40) => page.evaluate(({ rgb: c, tol: k }) => {
  const canvases = [document.getElementById('text-elements-canvas'), ...document.querySelectorAll('canvas[id^="layer-run-a"]')].filter(Boolean);
  let n = 0; let sx = 0; let sy = 0; let w = 0; let h = 0;
  canvases.forEach((cv) => {
    if (!cv.classList.contains('active')) return;
    w = cv.width; h = cv.height;
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue;
      if (Math.abs(d[i] - c[0]) > k || Math.abs(d[i + 1] - c[1]) > k || Math.abs(d[i + 2] - c[2]) > k) continue;
      const p = i >> 2; n++; sx += p % cv.width; sy += (p / cv.width) | 0;
    }
  });
  return { n, cx: n ? sx / n / w : null, cy: n ? sy / n / h : null, share: w ? n / (w * h) : 0 };
}, { rgb, tol });

test('the full stop becomes a rolling ball: added from the gallery, drawn, edited, moved, deleted, undone, kept on reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);

  await page.locator('#timeline-add-motion-btn').click();
  await expect(page.locator('#motion-gallery')).toBeVisible();
  // The cards play their scenes, while they can be seen.
  const thumb = page.locator('[data-motion-thumb="ball"]'); await thumb.scrollIntoViewIfNeeded();
  const seen = new Set();
  for (let i = 0; i < 10; i++) { seen.add(await thumb.evaluate((c) => c.toDataURL())); await page.waitForTimeout(300); }
  expect(seen.size, 'the ball card plays').toBeGreaterThan(2);

  await page.locator('[data-motion-recipe="ball"]').click();
  const layer = (await page.evaluate(() => window.__appState.motionLayers))[0];
  expect(layer).toEqual(expect.objectContaining({ kind: 'motion', recipe: 'ball', start: 1, end: 6 }));
  await expect(page.locator('#motion-editor')).toBeVisible();
  await expect(page.locator('.timeline-text-clip.is-motion')).toHaveCount(1);
  await expect(page.locator('.timeline-text-clip.is-motion')).toHaveClass(/selected/);

  // Drawn: the ball, in its colour, rolling to the right once grown.
  const ball = [0xFF, 0x4D, 0x6D];
  await seek(page, 0.5);
  expect((await colourOnCanvas(page, ball)).n, 'nothing before it starts').toBeLessThan(10);
  await seek(page, 1 + 3.0);
  const a = await colourOnCanvas(page, ball);
  await seek(page, 1 + 3.6);
  const b = await colourOnCanvas(page, ball);
  console.log('ball at', a.cx?.toFixed(3), '→', b.cx?.toFixed(3), 'pixels', a.n);
  expect(a.n, 'the ball is drawn').toBeGreaterThan(200);
  expect(b.cx - a.cx, 'and rolls to the right').toBeGreaterThan(0.04);

  // Quick settings, in the sidebar (V2.9.33: the Studio opens a ready-made motion as its parts):
  // an empty text is refused with a friendly message and nothing is written.
  const text = page.locator('#motion-text');
  // The words change on the video as they are typed: Escape puts them back, and all of it is one Undo step.
  const words = () => page.evaluate(() => window.__appState.motionLayers[0].params.text);
  const wordsBefore = await words();
  await text.fill('Live'); await text.press('End'); await page.keyboard.type(' now');
  expect(await words()).toBe('Live now');
  await text.press('Escape');
  expect(await words()).toBe(wordsBefore);
  await text.fill('');
  await expect(page.locator('#motion-text-error')).toHaveText('Type at least one word.');
  await text.blur();
  expect(await page.evaluate(() => window.__appState.motionLayers[0].params.text)).toBe('That is the whole idea.');
  await text.fill('Small steps.');
  await text.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers[0].params.text)).toBe('Small steps.');
  await expect(page.locator('.timeline-text-clip.is-motion')).toContainText('Small steps.');
  // One Undo puts the words back.
  await text.blur();
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers[0].params.text)).toBe('That is the whole idea.');

  // Move and trim through the model the clip's gestures call.
  await page.evaluate((id) => window.__motionLayers.moveMotionLayer(id, 2), layer.id);
  await page.evaluate((id) => window.__motionLayers.trimMotionLayer(id, 'end', 6.5), layer.id);
  const moved = (await page.evaluate(() => window.__appState.motionLayers))[0];
  expect([moved.start, moved.end]).toEqual([2, 6.5]);
  // Trimming cuts, it does not stretch: the scene keeps its own timing from the start.
  await seek(page, 2 + 3.0);
  const c = await colourOnCanvas(page, ball);
  expect(Math.abs(c.cx - a.cx), 'the same moment of the motion, 1 s later').toBeLessThan(0.01);

  // Kept through a reload.
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForFunction(() => (window.__appState?.motionLayers || []).length === 1, null, { timeout: 20000 });
  await page.waitForTimeout(1200);
  await expect(page.locator('.timeline-text-clip.is-motion')).toHaveCount(1);

  // Delete removes it; Undo brings it back.
  await page.locator('.timeline-text-clip.is-motion').click();
  await page.keyboard.press('Delete');
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers.length)).toBe(0);
  await expect(page.locator('.timeline-text-clip.is-motion')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers.length)).toBe(1);

  expect(errors).toEqual([]);
});

test('the shape reveal opens a dark screen onto the playing video, then fills the frame; its shape and colours change it', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="reveal"]').click();
  // Its quick settings sit in the sidebar, under the open card.
  await expect(page.locator('#motion-settings')).toBeVisible();

  const dark = [0x0A, 0x0A, 0x0F];
  await seek(page, 1 + 1.5);
  const opening = await colourOnCanvas(page, dark, 8);
  console.log('dark share while opening', opening.share.toFixed(2));
  expect(opening.share, 'a dark screen around the shape').toBeGreaterThan(0.6);
  // Late on, the shape covers the screen: no backdrop left, the video playing inside the scene.
  await seek(page, 1 + 3.8);
  const open = await colourOnCanvas(page, dark, 8);
  expect(open.share, 'then the video fills the frame').toBeLessThan(0.05);
  const frameA = await page.evaluate(() => document.getElementById('text-elements-canvas').toDataURL());
  await page.evaluate(() => document.getElementById('preview-video').play());
  await page.waitForTimeout(500);
  await page.evaluate(() => document.getElementById('preview-video').pause());
  // Playing past the end of the layer is fine: the frame just has to have changed.
  const frameB = await page.evaluate(() => document.getElementById('text-elements-canvas').toDataURL());
  expect(frameB, 'the video plays inside the scene').not.toBe(frameA);

  // Settings: a star, and a white backdrop instead of the dark one.
  await page.locator('#motion-shape-star').click();
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers[0].params.shape)).toBe('star');
  await page.evaluate(() => window.__motionLayers.patchMotionLayerParams(window.__appState.motionLayers[0].id, { backdrop: '#FFFFFF' }));
  await seek(page, 1 + 1.5);
  expect((await colourOnCanvas(page, dark, 8)).share, 'the dark backdrop is gone').toBeLessThan(0.05);
  expect((await colourOnCanvas(page, [255, 255, 255], 6)).share, 'the backdrop is now white').toBeGreaterThan(0.5);

  // In the Layers stack, under a readable name.
  expect(await page.evaluate(() => window.__layerStack.describeLayerEntry(window.__layerStack.getLayerStack().find((e) => e.type === 'motion')))).toEqual({ badge: 'MOT', label: 'Shape reveal' });
  expect(errors).toEqual([]);
});
