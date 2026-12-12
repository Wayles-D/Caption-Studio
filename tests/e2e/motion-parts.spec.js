// BUILDING A MOTION BY HAND (Motion Studio, Stage 3), in the real editor:
// a ready-made motion opens into its parts; a blank motion gets a circle from
// the Add menu; typed values, the diamonds (animate, key at the playhead),
// dragging the part on the video (one Undo), picking another shape at a
// keyframe (a morph), drawing a path on the video that the part then rides,
// the keyframe strip (go to, drag to retime, curve into a key), the row
// kebab menu (duplicate, delete) — and all of it kept through a reload.
// The maths: backend/test_motion_studio_edit.js.
//
// Hits :5173 explicitly. Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';
const VIOLET = [0x7C, 0x5C, 0xFF];

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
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
const layer = (page) => page.evaluate(() => window.__appState.motionLayers[0]);
const part = (page, id) => page.evaluate((nid) => window.__appState.motionLayers[0].scene.nodes.find((n) => n.id === nid), id);

/** Where a colour is on the objects canvas (share of the frame, 0..1). */
const colourAt = (page, rgb, tol = 30) => page.evaluate(({ c, k }) => {
  const cv = document.getElementById('text-elements-canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0; let sx = 0; let sy = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200 || Math.abs(d[i] - c[0]) > k || Math.abs(d[i + 1] - c[1]) > k || Math.abs(d[i + 2] - c[2]) > k) continue;
    const p = i >> 2; n++; sx += p % cv.width; sy += (p / cv.width) | 0;
  }
  return { n, x: n ? sx / n / cv.width : null, y: n ? sy / n / cv.height : null };
}, { c: rgb, k: tol });

test('a ready-made motion opens into its parts', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="ball"]').click();
  await page.waitForTimeout(800); // its letters load
  // The Studio opens it as its parts by itself (V2.9.33): nothing to press.
  await page.locator('#motion-open-studio').click();
  await expect(page.locator('#motion-parts')).toBeVisible();
  const names = await page.locator('#motion-parts [data-part-id]').allInnerTexts();
  expect(names.join('|')).toContain('Full stop');
  expect(names.join('|')).toContain('Ball route');
  expect((await layer(page)).recipe).toBeNull();
  // Undo brings the quick settings back.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await layer(page)).recipe).toBe('ball');
  // In the Studio, one press opens its parts again.
  await page.locator('#motion-studio-unlock').click();
  await expect.poll(async () => (await layer(page)).recipe).toBeNull();
  expect(errors).toEqual([]);
});

test('build by hand: add a circle, animate it with diamonds, drag it on the video, morph it, draw its path, retime a key, duplicate and delete', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
  await expect(page.locator('#motion-parts')).toContainText('No parts yet');

  // Add a circle from the Add menu: picked, in the middle, drawn.
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="ellipse"]').click();
  await expect(page.locator('#motion-part')).toBeVisible();
  const id = await page.evaluate(() => window.__appState.selectedMotionNodeId);
  expect(id).toBeTruthy();
  await seek(page, 1);
  const centre = await colourAt(page, VIOLET);
  expect(centre.n).toBeGreaterThan(500);
  expect(Math.abs(centre.x - 0.5)).toBeLessThan(0.02);

  // A typed value: friendly error for nonsense, nothing written.
  const across = page.locator('#motion-part-transform-x');
  await across.fill('abc');
  await expect(page.locator('#motion-part-transform-x-error')).toHaveText('Enter a number.');
  await across.press('Escape');
  // Animate Across: diamond at 1 s (scene 0), then a new value at 3 s writes a key there.
  await page.locator('#motion-part [data-key-path="transform.x"]').click();
  await seek(page, 3);
  await across.fill('200');
  await across.press('Enter');
  await expect.poll(async () => (await part(page, id)).transform.x.k.length).toBe(2);
  await seek(page, 3);
  const left = await colourAt(page, VIOLET);
  expect(left.x, 'at 3 s it is over at the left').toBeLessThan(0.25);
  await seek(page, 2);
  const between = await colourAt(page, VIOLET);
  expect(between.x).toBeGreaterThan(left.x);
  expect(between.x).toBeLessThan(0.5);

  // Drag it on the video: one Undo puts it back.
  await seek(page, 3);
  await expect(page.locator('#motion-part-overlay.active .cs-motion-box')).toBeVisible();
  const box = await page.locator('#motion-part-overlay .cs-motion-box').boundingBox();
  const before = (await part(page, id)).transform.y;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 60, { steps: 6 });
  await page.mouse.up();
  const dragged = (await part(page, id)).transform.y;
  expect(dragged, 'dragging up moves it up').toBeLessThan(before - 20);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await part(page, id)).transform.y).toBe(before);

  // Morph: the shape's diamond at 3 s, then at 4 s pick Star.
  await page.locator('#motion-part-shape [data-key-path="shape"]').click();
  await seek(page, 4);
  await page.locator('#motion-shape-star').click();
  const shape = (await part(page, id)).shape;
  expect(shape.k.map((k) => k.v.type)).toEqual(['ellipse', 'star']);

  // The keyframe strip: Across has two diamonds; drag the later one to the right.
  await expect(page.locator('[data-key-track="transform.x"] [data-key-at]')).toHaveCount(2);
  const late = page.locator('[data-key-track="transform.x"] [data-key-at="2.00"]');
  await late.scrollIntoViewIfNeeded();
  const lb = await late.boundingBox();
  await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2);
  await page.mouse.down();
  await page.mouse.move(lb.x + lb.width / 2 + 40, lb.y + lb.height / 2, { steps: 5 });
  await page.mouse.up();
  const moved = (await part(page, id)).transform.x.k[1].t;
  expect(moved, 'dragged later').toBeGreaterThan(2.1);
  // Picked: the curve into it, from the shared Easing picker.
  await expect(page.locator('#motion-key-selected')).toBeVisible();
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await part(page, id)).transform.x.k[1].t).toBe(2);

  // Draw a path on the video: it rides it.
  await seek(page, 1.5);
  await page.locator('#motion-part-draw-path').click();
  await expect(page.locator('#motion-part-overlay.is-drawing')).toBeVisible();
  const frame = await page.locator('#motion-part-overlay').boundingBox();
  const sx = frame.x + frame.width * 0.2; const sy = frame.y + frame.height * 0.8;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(sx + (frame.width * 0.6 * i) / 12, sy - Math.sin((i / 12) * Math.PI) * frame.height * 0.4);
  await page.mouse.up();
  await expect.poll(async () => !!(await part(page, id)).follow?.target).toBe(true);
  const follow = (await part(page, id)).follow;
  const helper = await part(page, follow.target);
  expect(helper.visible).toBe(false);
  await expect(page.locator('#motion-parts')).toContainText('Hidden');
  await seek(page, 1.5 + 2);
  const end = await colourAt(page, VIOLET, 60);
  expect(end.n).toBeGreaterThan(100);
  expect(end.x, 'it rode to the end of the path').toBeGreaterThan(0.65);
  expect(end.y).toBeGreaterThan(0.65);

  // The row's kebab: duplicate, then delete the copy.
  const count = (await layer(page)).scene.nodes.length;
  await page.locator(`[data-part-id="${id}"] button[aria-haspopup="menu"]`).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect.poll(async () => (await layer(page)).scene.nodes.length).toBe(count + 1);
  const copy = await page.evaluate(() => window.__appState.selectedMotionNodeId);
  expect(copy).not.toBe(id);
  await page.locator(`[data-part-id="${copy}"] button[aria-haspopup="menu"]`).click();
  // By keyboard: the menu opens on its first item; End goes to the last (Delete, the danger item).
  await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await layer(page)).scene.nodes.length).toBe(count);

  // Kept through a reload.
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForFunction(() => (window.__appState?.motionLayers || []).length === 1, null, { timeout: 20000 });
  const saved = await part(page, id);
  expect(saved.follow.target).toBe(follow.target);
  expect(saved.shape.k.length).toBe(2);
  expect(errors).toEqual([]);
});
