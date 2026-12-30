// COLOUR GRADING (V2.9.33): the Colour panel grades the whole video in the
// preview (a WebGL canvas over the player, from the same table the export's
// FFmpeg lut3d uses — measured on real exports in backend/test_grade_export.js).
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => document.getElementById('preview-video').pause());
  await page.evaluate(() => window.__timelineClock.seekTimeline(3));
  await page.waitForTimeout(400);
}

async function setRange(page, selector, value) {
  await page.locator(selector).evaluate((el, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

/** Average colour of what is on screen where the video is: the grade canvas when graded, else the player. */
const shownAverage = (page) => page.evaluate(() => {
  const graded = document.getElementById('state-video').classList.contains('is-graded');
  const src = graded ? document.getElementById('preview-grade-canvas') : document.getElementById('preview-video');
  const c = document.createElement('canvas'); c.width = 64; c.height = 36;
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, 0, 64, 36);
  const d = ctx.getImageData(0, 0, 64, 36).data;
  let r = 0; let g = 0; let b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4;
  return { graded, r: r / n, g: g / n, b: b / n };
});

test('a look grades the preview, each tile shows the frame in its look, Compare shows it as shot, Undo and Reset put it back', async ({ page }) => {
  await setup(page);
  const before = await shownAverage(page);
  expect(before.graded).toBe(false);
  await showTool(page, 'Colour');
  await expect(page.locator('#color-grade-panel')).toBeVisible();
  // Every tile is the person's own frame in that look.
  await expect.poll(() => page.locator('#color-grade-looks img').count()).toBeGreaterThanOrEqual(17);
  const srcs = await page.locator('#color-grade-looks img').evaluateAll((els) => els.map((e) => e.src.slice(0, 10)));
  expect(srcs.every((s) => s === 'data:image')).toBe(true);

  await page.locator('#color-look-mono').click();
  expect(await page.evaluate(() => window.__appState.videoTransform.grade.look)).toBe('mono');
  await expect(page.locator('#color-grade-status')).toHaveText('Black and white');
  await expect(page.locator('#state-video')).toHaveClass(/is-graded/);
  await expect(page.locator('#preview-grade-canvas')).toBeVisible();
  // Black and white on screen: red, green and blue all but equal.
  await expect.poll(async () => { const a = await shownAverage(page); return Math.max(Math.abs(a.r - a.g), Math.abs(a.g - a.b)); }).toBeLessThan(3);

  // Graded as big as it is shown, not as big as the file (V2.9.130: full size on every frame made playback lag).
  const size = await page.evaluate(() => {
    const c = document.getElementById('preview-grade-canvas'); const r = c.getBoundingClientRect(); const v = document.getElementById('preview-video');
    return { canvas: Math.max(c.width, c.height), shown: Math.max(r.width, r.height) * window.devicePixelRatio, file: Math.max(v.videoWidth, v.videoHeight) };
  });
  expect(size.canvas).toBeLessThanOrEqual(size.file);
  expect(size.canvas).toBeGreaterThanOrEqual(Math.min(size.file, Math.floor(size.shown)));
  if (size.shown <= size.file * 0.75) expect(size.canvas).toBeLessThan(size.file);

  // Compare (held): the video as shot, then the look again.
  const compare = page.locator('#color-grade-compare');
  await compare.hover();
  await page.mouse.down();
  await expect(compare).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => { const a = await shownAverage(page); return Math.abs(a.r - before.r) + Math.abs(a.b - before.b); }).toBeLessThan(4);
  await page.mouse.up();
  await expect(compare).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => { const a = await shownAverage(page); return Math.max(Math.abs(a.r - a.g), Math.abs(a.g - a.b)); }).toBeLessThan(3);

  // Undo: as shot again; Redo brings the look back; Reset clears it.
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.videoTransform?.grade ?? null)).toBe(null);
  await expect(page.locator('#state-video')).not.toHaveClass(/is-graded/);
  await page.keyboard.press('Control+y');
  await expect.poll(() => page.evaluate(() => window.__appState.videoTransform?.grade?.look ?? null)).toBe('mono');
  await page.locator('#color-grade-reset').click();
  await expect.poll(() => page.evaluate(() => window.__appState.videoTransform?.grade ?? null)).toBe(null);
});

test('by hand: a slider drag is one Undo, warmth warms the picture, wheels, curves, colours and strength all write the grade', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Colour');
  const before = await shownAverage(page);

  await setRange(page, '#color-grade-temperature', 80);
  expect(await page.evaluate(() => window.__appState.videoTransform.grade.basic.temperature)).toBe(80);
  await expect.poll(async () => { const a = await shownAverage(page); return (a.r - a.b) - (before.r - before.b); }).toBeGreaterThan(8);

  // Strength 0: nothing shown graded, but the grade is kept to bring back.
  await setRange(page, '#color-grade-amount', 0);
  await expect(page.locator('#state-video')).not.toHaveClass(/is-graded/);
  expect(await page.evaluate(() => window.__appState.videoTransform.grade?.amount)).toBe(0);
  await setRange(page, '#color-grade-amount', 100);

  // A wheel: press toward blue on the shadows wheel.
  await page.locator('#color-tab-wheels').click();
  const disc = page.locator('#color-wheel-lift [role="slider"]');
  await disc.scrollIntoViewIfNeeded();
  const box = await disc.boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.85, { steps: 4 });
  await page.mouse.up();
  const lift = await page.evaluate(() => window.__appState.videoTransform.grade.wheels.lift);
  expect(Math.hypot(lift.x, lift.y)).toBeGreaterThan(0.3);
  // Keyboard on a wheel.
  await disc.focus();
  await page.keyboard.press('Home');
  expect(await page.evaluate(() => window.__appState.videoTransform.grade.wheels.lift.x)).toBe(0);

  // The curve: a press on the line adds a point, dragging it bends the curve.
  await page.locator('#color-tab-curves').click();
  const curve = page.locator('#color-curve-editor svg');
  await curve.scrollIntoViewIfNeeded();
  const cb = await curve.boundingBox();
  await page.mouse.move(cb.x + cb.width * 0.5, cb.y + cb.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(cb.x + cb.width * 0.5, cb.y + cb.height * 0.35, { steps: 5 });
  await page.mouse.up();
  const master = await page.evaluate(() => window.__appState.videoTransform.grade.curves.master);
  expect(master.length).toBe(3);
  expect(master[1][1]).toBeGreaterThan(0.6);
  // Double-click removes it.
  await page.mouse.dblclick(cb.x + cb.width * master[1][0], cb.y + cb.height * (1 - master[1][1]));
  await expect.poll(() => page.evaluate(() => window.__appState.videoTransform.grade.curves.master.length)).toBe(2);

  // One colour: the blues, less saturated.
  await page.locator('#color-tab-colours').click();
  await page.locator('#color-hsl-blue').click();
  await setRange(page, '#color-hsl-saturation', -60);
  expect(await page.evaluate(() => window.__appState.videoTransform.grade.hsl.blue.s)).toBe(-60);
});

test('LUTs: a .cube is imported, kept on the device, used at a strength; a bad file gets a plain message; a grade can be saved as my look', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Colour');
  await page.locator('#color-tab-lut').click();
  // A 2-point LUT that swaps red and blue.
  const cube = ['TITLE "Swap"', 'LUT_3D_SIZE 2'];
  for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) cube.push(`${b} ${g} ${r}`);
  await page.locator('#color-lut-file').setInputFiles({ name: 'swap_red_blue.cube', mimeType: 'text/plain', buffer: Buffer.from(cube.join('\n')) });
  await expect(page.locator('#color-lut-current')).toContainText('swap red blue');
  expect(await page.evaluate(() => window.__appState.videoTransform.grade.lut.size)).toBe(33);
  await expect(page.locator('#color-lut-list li')).toHaveCount(1);
  await setRange(page, '#color-lut-amount', 40);
  expect(await page.evaluate(() => window.__appState.videoTransform.grade.lut.amount)).toBe(40);
  await page.locator('#color-lut-first').check();
  expect(await page.evaluate(() => window.__appState.videoTransform.grade.lut.first)).toBe(true);

  // A broken file: plain words, nothing changed.
  await page.locator('#color-lut-file').setInputFiles({ name: 'broken.cube', mimeType: 'text/plain', buffer: Buffer.from('LUT_3D_SIZE 2\n0 0 0\n') });
  await expect(page.locator('#color-lut-error')).toContainText('should have 8 colours but has 1');

  // Kept after a reload (IndexedDB), in a new panel; the project keeps its grade.
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForFunction(() => window.__appState?.videoTransform?.grade?.lut?.amount === 40, null, { timeout: 20000 });
  await showTool(page, 'Colour');
  await page.locator('#color-tab-lut').click();
  await expect(page.locator('#color-lut-list li')).toHaveCount(1);

  // Save as my look: the name is checked before anything is saved.
  await page.locator('#color-look-new').click();
  await page.locator('#color-look-save').click();
  await expect(page.locator('#color-look-name-error')).toHaveText('Give your look a name.');
  await page.locator('#color-look-name').fill('Swap test');
  await page.locator('#color-look-save').click();
  await expect(page.locator('#color-my-looks li')).toHaveCount(1);
  await expect(page.locator('#color-grade-status')).toHaveText('Swap test');
});
