// NOTHING LOCKED IN MOTION STUDIO (V2.9.33, beta): a ready-made motion opens
// in the Studio as its parts (one Undo brings the ready-made version back);
// the motion gets a background colour (on the video, under every part); any
// part turns into another kind, keeping where it is and how it moves; a shape
// morphs into another in one click. The badge says Beta wherever the Studio
// is offered. The maths: backend/test_motion_studio_edit.js.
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
const layer = (page) => page.evaluate(() => window.__appState.motionLayers[0]);
const node = (page, id) => page.evaluate((nid) => window.__appState.motionLayers[0].scene.nodes.find((n) => n.id === nid), id);

/** Average colour of the motion's canvas over the middle of the frame. */
const canvasAverage = (page) => page.evaluate(() => {
  const c = document.getElementById('text-elements-canvas');
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(Math.round(c.width * 0.1), Math.round(c.height * 0.05), Math.round(c.width * 0.8), Math.round(c.height * 0.08)).data;
  let r = 0; let g = 0; let b = 0; let a = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; a += d[i + 3]; }
  const n = d.length / 4;
  return { r: r / n, g: g / n, b: b / n, a: a / n };
});

test('a ready-made motion opens as its parts; background, turn into, morph; Undo; Beta badges', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);

  // Beta wherever the Studio is offered (decoration: names stay as they were).
  await expect(page.locator('#btn-toolbar-motion-studio .cs-beta')).toBeVisible();
  await expect(page.locator('#btn-toolbar-motion-studio')).toHaveAccessibleName('Motion Studio');

  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="reveal"]').click();
  expect((await layer(page)).recipe).toBe('reveal');
  await page.locator('#motion-open-studio').click();
  await expect(page.locator('#motion-studio-left')).toBeVisible();
  await expect(page.locator('#motion-studio-left .cs-beta, header .cs-beta').first()).toBeVisible();

  // Opened as its parts: nothing locked.
  await expect.poll(async () => (await layer(page)).scene?.nodes?.length || 0).toBeGreaterThan(1);
  expect((await layer(page)).recipe).toBeNull();
  await expect(page.locator('#motion-studio-opening')).toHaveCount(0);

  // Background: off, then a colour behind every part, at an opacity.
  await expect(page.locator('#motion-background')).toBeVisible();
  expect((await layer(page)).scene.background).toBeUndefined();
  await page.locator('#motion-background-fill-on').click();
  await expect.poll(async () => (await layer(page)).scene.background?.opacity).toBe(1);
  const lid = (await layer(page)).id;
  // A strong red through the same action the colour picker uses, then check the frame.
  await page.evaluate((id) => window.__motionLayers.setMotionBackground(id, { color: '#E01010' }), lid);
  await page.evaluate(() => window.__timelineClock.seekTimeline(window.__appState.motionLayers[0].start + 0.05));
  await expect.poll(async () => { const a = await canvasAverage(page); return a.r > 150 && a.g < 80 && a.b < 80 && a.a > 200; }).toBe(true);
  await page.locator('#motion-background-opacity').fill('40');
  await expect.poll(async () => (await layer(page)).scene.background.opacity).toBeCloseTo(0.4, 2);

  // Turn a shape into text, then into a star: same place, same animation, same colour.
  const shapeId = (await layer(page)).scene.nodes.find((n) => n.kind === 'shape' && n.visible !== false && n.id !== 'backdrop').id;
  const before = await node(page, shapeId);
  await page.evaluate((id) => window.__motionLayers.selectMotionNode(id), shapeId);
  await expect(page.locator('#motion-part-turn-into')).toBeVisible();
  await page.locator('#motion-part-turn-into').selectOption('text');
  await expect.poll(async () => (await node(page, shapeId)).kind).toBe('text');
  const asText = await node(page, shapeId);
  expect(asText.transform).toEqual(before.transform);
  await page.locator('#motion-part-turn-into').selectOption('shape:star');
  await expect.poll(async () => (await node(page, shapeId)).shape?.type).toBe('star');

  // Morph into a hexagon in one click: two shape keys from the playhead.
  await page.locator('[data-morph-into="polygon"]').click();
  await expect.poll(async () => (await node(page, shapeId)).shape?.k?.map((k) => k.v.type).join(',')).toBe('star,polygon');

  // Undo walks it all back, one step at a time, to the ready-made motion.
  for (let i = 0; i < 12 && (await layer(page)).recipe !== 'reveal'; i++) await page.locator('#motion-studio-undo').click();
  expect((await layer(page)).recipe).toBe('reveal');

  expect(errors).toEqual([]);
});
