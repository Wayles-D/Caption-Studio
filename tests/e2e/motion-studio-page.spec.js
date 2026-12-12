// MOTION STUDIO ON ITS OWN PAGE (V2.9.33), in the real editor: the sidebar's
// open card, the header entry and a double-click on the clip all open it at
// its own address; the browser's Back returns to the editor and Forward goes
// back in, with nothing reloaded; a reload stays on it; Esc leaves it. On the
// page, the wide timeline: a diamond picked and dragged (one Undo), a box
// dragged across many, Ease / Hold onto the picked, Delete removing keys and
// never the motion, copy and paste at the playhead, the zoom.
// The maths: backend/test_motion_studio_edit.js (section 6).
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
const seek = async (page, t) => {
  await page.evaluate((x) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    let done = false;
    const finish = () => { if (!done) { done = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); } };
    v.addEventListener('seeked', finish, { once: true });
    window.__timelineClock.seekTimeline(x);
    setTimeout(finish, 2000);
  }), t);
  await page.waitForTimeout(200);
};
const layer = (page) => page.evaluate(() => window.__appState.motionLayers[0]);
const studioParam = (page) => page.evaluate(() => new URL(location.href).searchParams.get('studio'));

/** A blank motion with a circle whose Across is keyed at 0, 1 and 2 seconds into it. */
async function animatedCircle(page) {
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
  await expect(page.locator('#motion-studio-left')).toBeVisible();
  await page.locator('#motion-add-part').click();
  await page.getByRole('menuitem', { name: 'Circle' }).click();
  const l = await layer(page);
  const id = l.scene.nodes[0].id;
  await page.evaluate(({ lid, nid }) => {
    const { editMotionScene } = window.__motionLayers;
    editMotionScene(lid, (s) => ({ ...s, nodes: s.nodes.map((n) => (n.id === nid ? { ...n, transform: { ...n.transform, x: { k: [{ t: 0, v: 0 }, { t: 1, v: 200 }, { t: 2, v: 0 }] } } } : n)) }));
  }, { lid: l.id, nid: id });
  return { layerId: l.id, nodeId: id };
}

test('ways in and out: open card, address, Back / Forward, reload, Esc, double-click, header', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="ball"]').click();
  // The sidebar keeps the open card for the picked motion.
  await expect(page.locator('#motion-open-studio')).toBeVisible();
  await page.locator('#motion-open-studio').click();
  const { id } = await layer(page);
  await expect(page.locator('#motion-studio-back')).toBeVisible();
  expect(await studioParam(page)).toBe(id);
  await expect(page.locator('#btn-toolbar-export')).toHaveCount(0);
  // A ready-made motion opens as its parts (V2.9.33).
  await expect(page.locator('#motion-parts')).toBeVisible();
  // Nothing is reloaded by Back / Forward: a marker on the window survives.
  await page.evaluate(() => { window.__stillHere = true; });
  await page.goBack();
  await expect(page.locator('#motion-studio-back')).toHaveCount(0);
  await expect(page.locator('#btn-toolbar-export')).toBeVisible();
  expect(await studioParam(page)).toBe(null);
  await page.goForward();
  await expect(page.locator('#motion-studio-back')).toBeVisible();
  expect(await page.evaluate(() => window.__stillHere)).toBe(true);
  // Esc leaves.
  await page.locator('#motion-studio-name').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#motion-studio-back')).toHaveCount(0);
  // The header entry opens the picked motion.
  await page.locator('#btn-toolbar-motion-studio').click();
  await expect(page.locator('#motion-studio-back')).toBeVisible();
  // Back to editor, then a double-click on the clip.
  await page.locator('#motion-studio-back').click();
  await expect(page.locator('#motion-studio-back')).toHaveCount(0);
  const clip = page.locator(`.timeline-text-clip.is-motion[data-clip-id="${id}"]`);
  await clip.dblclick();
  await expect(page.locator('#motion-studio-back')).toBeVisible();
  // A reload stays on the page, on the same motion.
  await page.waitForTimeout(1200); // the project saves
  await page.reload();
  await expect(page.locator('#motion-studio-back')).toBeVisible({ timeout: 20000 });
  expect(await studioParam(page)).toBe(id);
  // Leaving a page opened by a reload: no editor step behind it, the address just drops it.
  await page.locator('#motion-studio-back').click();
  await expect(page.locator('#btn-toolbar-export')).toBeVisible();
  expect(await studioParam(page)).toBe(null);
  expect(errors).toEqual([]);
});

test('the wide timeline: pick, drag, box, ease, hold, delete, copy, paste, zoom', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const { nodeId } = await animatedCircle(page);
  await page.locator(`#motion-parts [data-part-id="${nodeId}"]`).click();
  const track = page.locator('[data-key-track="transform.x"]');
  await expect(track.locator('[data-key-at]')).toHaveCount(3);
  const keys = async () => (await layer(page)).scene.nodes[0].transform.x.k.map((k) => k.t);

  // Drag the middle key right: one Undo puts it back.
  const mid = track.locator('[data-key-at="1.00"]');
  const box = await mid.boundingBox();
  const zoom = await page.evaluate(() => JSON.parse(localStorage.getItem('bhynd-motion-studio-view')).state.zoom);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + zoom * 0.5, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  let k = await keys();
  expect(k.some((t) => Math.abs(t - 1.5) < 0.03)).toBe(true);
  await page.locator('#motion-studio-undo').click();
  k = await keys();
  expect(k.some((t) => Math.abs(t - 1) < 0.001)).toBe(true);

  // A box across the part's row picks all three keys.
  const row = await track.boundingBox();
  await page.mouse.move(row.x + 2, row.y - 2);
  await page.mouse.down();
  await page.mouse.move(row.x + zoom * 2 + 20, row.y + row.height + 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('#motion-key-selected')).toContainText('keyframes');
  // Hold onto all of them.
  await page.locator('#motion-key-hold').click();
  const eases = (await layer(page)).scene.nodes[0].transform.x.k.map((x) => x.e);
  expect(eases.every((e) => e === 'steps(1)')).toBe(true);
  await expect(track.locator('[data-key-at] rect')).toHaveCount(3);

  // Copy, then paste at the playhead (2.5 s into the motion) adds keys there.
  await page.locator('#motion-key-copy').click();
  const l = await layer(page);
  await seek(page, l.start + 2.5);
  await page.locator('#motion-key-paste').click();
  k = await keys();
  expect(k.length).toBe(6); // three copied, pasted from 2.5 s

  // Delete (the key) removes the picked keys, never the motion.
  await page.locator('#motion-timeline [aria-label^="Keyframes of every part"]').focus();
  await page.keyboard.press('Delete');
  expect((await page.evaluate(() => window.__appState.motionLayers.length))).toBe(1);
  k = await keys();
  expect(k.length).toBe(3);

  // Zoom in widens the track.
  const before = (await track.boundingBox()).width;
  await page.getByRole('button', { name: 'Zoom in' }).click();
  expect((await track.boundingBox()).width).toBeGreaterThan(before);
  await page.locator('#motion-tl-fit').click();
  expect(errors).toEqual([]);
});

test('one-click animations and effects on a part', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const { nodeId } = await animatedCircle(page);
  await page.locator(`#motion-parts [data-part-id="${nodeId}"]`).click();
  const l = await layer(page);
  await seek(page, l.start + 1);
  // Pop in: from nothing at the playhead to its size 0.6 s later; the timeline shows the new keys.
  await page.locator('[data-preset="pop-in"]').click();
  const node = async () => (await layer(page)).scene.nodes[0];
  const scale = (await node()).transform.scale.k;
  expect(scale[0]).toMatchObject({ t: 1, v: 0 });
  expect(scale[1].v).toBe(1);
  await expect(page.locator('[data-key-track="transform.scale"] [data-key-at]')).toHaveCount(2);
  // A blur, typed in: the circle's edge goes soft on the video.
  const edge = () => page.evaluate(() => {
    const cv = document.getElementById('text-elements-canvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let soft = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 10 && d[i] < 200) soft++;
    return soft;
  });
  await seek(page, l.start + 2);
  const before = await edge();
  await page.locator('#motion-part-effects-blur').fill('30');
  await page.locator('#motion-part-effects-blur').press('Enter');
  await expect.poll(async () => (await node()).effects?.blur).toBe(30);
  await page.waitForTimeout(300);
  expect(await edge()).toBeGreaterThan(before * 3);
  // Blend: chosen from the list, kept on the part.
  await page.locator('#motion-part-blend').selectOption('screen');
  await expect.poll(async () => (await node()).blend).toBe('screen');
  expect(errors).toEqual([]);
});
