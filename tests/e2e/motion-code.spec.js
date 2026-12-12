// MOTION AS CODE (Motion Studio, Stage 4), in the real editor:
//   - "Write it in code" adds a motion built by code, drawn on the video;
//   - changing the code and running it rebuilds the parts (one Undo); a typo
//     or an endless loop is reported in plain words and changes nothing;
//   - running again after a hand edit asks first (the app's own dialog);
//   - code on a part's setting moves it on every frame, is tried before it is
//     saved, and is marked beside the setting;
//   - what is being typed survives a reload (a draft), and the saved code
//     survives with the project.
// The engine itself: backend/test_motion_code.js.
//
// Hits :5173 explicitly. Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';
const GREEN = [0x22, 0xC5, 0x5E];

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

/** Where a colour is on the objects canvas (share of the frame, 0..1). */
const colourAt = (page, rgb, tol = 40) => page.evaluate(({ c, k }) => {
  const cv = document.getElementById('text-elements-canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0; let sx = 0; let sy = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200 || Math.abs(d[i] - c[0]) > k || Math.abs(d[i + 1] - c[1]) > k || Math.abs(d[i + 2] - c[2]) > k) continue;
    const p = i >> 2; n++; sx += p % cv.width; sy += (p / cv.width) | 0;
  }
  return { n, x: n ? sx / n / cv.width : null, y: n ? sy / n / cv.height : null };
}, { c: rgb, k: tol });
/** Pixels drawn in strong colour (the orbiting dots), anywhere. */
const colourful = (page) => page.evaluate(() => {
  const cv = document.getElementById('text-elements-canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 80) n++;
  return n;
});
const typeCode = async (page, selector, code) => {
  const box = page.locator(selector);
  await box.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await box.fill(code);
};

const SQUARE = `shape({ name: 'Square', shape: rect(300), color: '#22C55E', x: width / 2, y: height / 2 });`;

test('write a motion in code: add, run, typo, endless loop, rebuild after a hand edit, undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="code"]').click();
  await expect(page.locator('#motion-script-code')).toBeVisible();
  const made = await layer(page);
  expect(made.script).toContain('const count = 12');
  expect(made.scene.nodes.length).toBe(13);
  await seek(page, made.start + 1.5);
  expect(await colourful(page)).toBeGreaterThan(2000);

  // New code, run with Ctrl+Enter: one green square in the middle.
  await typeCode(page, '#motion-script-code', SQUARE);
  await expect(page.locator('#motion-script-unsaved')).toBeVisible();
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('#motion-script-status')).toContainText('Built 1 part.');
  expect((await layer(page)).scene.nodes.length).toBe(1);
  await seek(page, made.start + 1);
  const sq = await colourAt(page, GREEN);
  expect(sq.n).toBeGreaterThan(1000);
  expect(Math.abs(sq.x - 0.5)).toBeLessThan(0.02);
  expect(Math.abs(sq.y - 0.5)).toBeLessThan(0.02);

  // A typo: said in plain words with its line; the parts stay.
  await typeCode(page, '#motion-script-code', `${SQUARE}\n\nshpe({})`);
  await page.locator('#motion-script-run').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Line 3' })).toContainText('"shpe" is not something the code knows');
  expect((await layer(page)).scene.nodes.length).toBe(1);
  await expect(page.locator('#motion-script-code')).toHaveAttribute('aria-invalid', 'true');

  // An endless loop: stopped, the app stays responsive.
  await typeCode(page, '#motion-script-code', 'while (true) {}');
  await page.locator('#motion-script-run').click();
  await expect(page.locator('#motion-script-status')).toContainText('took too long', { timeout: 8000 });
  expect((await layer(page)).scene.nodes.length).toBe(1);

  // Change a part by hand, then run: asked first, in the app's own dialog.
  await page.evaluate(() => {
    const l = window.__appState.motionLayers[0];
    window.__motionLayers.editMotionScene(l.id, (s) => ({ ...s, nodes: s.nodes.map((n) => ({ ...n, transform: { ...n.transform, x: 200 } })) }));
  });
  await typeCode(page, '#motion-script-code', `${SQUARE}\nshape({ name: 'Dot', shape: circle(80), color: '#FFFFFF', x: 100, y: 100 });`);
  await page.locator('#motion-script-run').click();
  await expect(page.locator('#motion-script-confirm')).toBeVisible();
  await expect(page.locator('#motion-script-confirm-cancel')).toBeFocused();
  await page.locator('#motion-script-confirm-cancel').click();
  expect((await layer(page)).scene.nodes.length).toBe(1);
  await page.locator('#motion-script-run').click();
  await page.locator('#motion-script-confirm-confirm').click();
  await expect(page.locator('#motion-script-status')).toContainText('Built 2 parts.');
  await expect(page.locator('#motion-script-unsaved')).toHaveCount(0);

  // One Undo puts the hand-edited square back.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await layer(page)).scene.nodes.length).toBe(1);
  expect((await layer(page)).scene.nodes[0].transform.x).toBe(200);
  expect(errors).toEqual([]);
});

test('code on a setting: checked before saving, moves the part every frame, marked, kept through a reload with its draft', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="code"]').click();
  await expect(page.locator('#motion-script-code')).toBeVisible();
  await typeCode(page, '#motion-script-code', SQUARE);
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('#motion-script-status')).toContainText('Built 1 part.');
  const l = await layer(page);
  await page.locator('#motion-studio-tab-parts').click();
  await page.locator('[data-part-id]').first().click();
  await expect(page.locator('#motion-part-code')).toBeVisible();

  // Add code to "Across": a nonsense answer is refused before saving.
  await page.locator('#motion-code-add').selectOption('transform.x');
  const box = page.locator('#motion-code-transform-x');
  await expect(box).toBeVisible();
  await typeCode(page, '#motion-code-transform-x', '"left"');
  await page.locator('#motion-code-transform-x-save').click();
  await expect(page.locator('[data-code-block="transform.x"] [role="alert"]')).toContainText('not a number');
  expect((await layer(page)).scene.nodes[0].code).toBeUndefined();
  // Fixed as it is typed (checked live once a problem shows).
  await typeCode(page, '#motion-code-transform-x', 'value + time * 100');
  await expect(page.locator('[data-code-block="transform.x"] [role="alert"]')).toHaveCount(0, { timeout: 3000 });
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('[data-code-block="transform.x"]')).toContainText('Saved. It runs on every frame.');
  expect((await layer(page)).scene.nodes[0].code['transform.x']).toBe('value + time * 100');
  await expect(page.locator('#motion-part [data-code-mark="transform.x"]')).toBeVisible();

  // It moves on its own: 100 scene px a second to the right (1080 wide).
  await seek(page, l.start + 0.5);
  const a = await colourAt(page, GREEN);
  await seek(page, l.start + 2.5);
  const b = await colourAt(page, GREEN);
  expect(b.x - a.x).toBeGreaterThan(0.17);
  expect(b.x - a.x).toBeLessThan(0.20);

  // A draft on another setting, never saved: still there after a reload.
  await page.locator('#motion-code-add').selectOption('transform.rotation');
  await typeCode(page, '#motion-code-transform-rotation', 'time * 45');
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForFunction(() => (window.__appState?.motionLayers || []).length === 1, null, { timeout: 20000 });
  const saved = await layer(page);
  expect(saved.script).toContain("name: 'Square'");
  expect(saved.scene.nodes[0].code['transform.x']).toBe('value + time * 100');
  // The reload stays on the Motion Studio page (its own address, V2.9.33).
  await expect(page.locator('#motion-studio-back')).toBeVisible();
  await page.evaluate((ids) => { window.__motionLayers.selectMotionLayer(ids.layer); window.__motionLayers.selectMotionNode(ids.node); }, { layer: saved.id, node: saved.scene.nodes[0].id });
  await expect(page.locator('#motion-code-transform-rotation')).toHaveValue('time * 45');
  await expect(page.locator('[data-code-block="transform.rotation"]')).toContainText('Not saved yet');
  // Cancel throws the draft away.
  await page.locator('#motion-code-transform-rotation-remove').click();
  await expect(page.locator('#motion-code-transform-rotation')).toHaveCount(0);
  // Remove takes the code off; the part stands still again.
  await page.locator('#motion-code-transform-x-remove').click();
  await expect.poll(async () => (await layer(page)).scene.nodes[0].code).toBeUndefined();
  await expect(page.locator('#motion-part [data-code-mark="transform.x"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
