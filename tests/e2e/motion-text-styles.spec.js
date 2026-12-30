/**
 * TEXT THAT KNOWS ITS SIZE, by hand (V2.9.116): a word's own look, a curve,
 * words along a drawn line, a box that fits its words, a group in a row.
 * Backend rules: backend/test_motion_typeset.js.
 */
import { test, expect } from '@playwright/test';

async function start(page, size = { width: 1440, height: 1000 }) {
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
}
const scene = (page) => page.evaluate(() => window.__appState.motionLayers[0].scene);
const part = async (page, kind) => (await scene(page)).nodes.find((n) => n.kind === kind);
const add = async (page, what) => { await page.locator('#motion-add-part').click(); await page.locator(`[data-add-part="${what}"]`).click(); };
const pick = (page, id) => page.locator(`[data-part-id="${id}"]`).click();
const type = async (page, id, v) => { await page.locator(id).fill(String(v)); await page.locator(id).press('Enter'); };
const undo = async (page) => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); };
/** How many preview pixels are close to a colour. */
const near = (page, rgb) => page.evaluate(([r, g, b]) => {
  const c = document.getElementById('text-elements-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - r) + Math.abs(d[i + 1] - g) + Math.abs(d[i + 2] - b) < 40) n++; return n;
}, rgb);

test('a word of its own: tapped, coloured, marked, made a phrase, taken away', async ({ page }) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await add(page, 'text');
  await type(page, '#motion-part-words', 'made by hand');
  expect(await near(page, [255, 51, 102])).toBe(0);
  await page.locator('[data-word="hand"]').click();
  await expect.poll(async () => (await part(page, 'text')).wordStyles).toEqual([{ words: 'hand', color: '#FF3366' }]);
  await expect.poll(() => near(page, [255, 51, 102])).toBeGreaterThan(50);
  await type(page, '#motion-word-words', 'by hand');
  await expect.poll(async () => (await part(page, 'text')).wordStyles[0].words).toBe('by hand');
  await expect(page.locator('[data-word="by"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#motion-word-marker-highlight').click();
  await expect.poll(() => near(page, [123, 227, 92])).toBeGreaterThan(200);
  await page.locator('#motion-word-marker-timed-on').click();
  await expect.poll(async () => typeof (await part(page, 'text')).wordStyles[0].marker.start).toBe('number');
  await page.locator('#motion-word-fill-gradient').click();
  await expect(page.locator('#motion-word-gradient')).toBeVisible();
  await expect.poll(async () => (await part(page, 'text')).wordStyles[0].gradient.colors.length).toBeGreaterThan(1);
  await undo(page);
  await expect.poll(async () => (await part(page, 'text')).wordStyles[0].color).toBe('#FF3366');
  await type(page, '#motion-word-words', 'by foot');
  await expect(page.locator('#motion-word-missing')).toBeVisible();
  await page.locator('#motion-word-remove').click();
  await expect.poll(async () => (await part(page, 'text')).wordStyles).toBeUndefined();
  expect(errors).toEqual([]);
});

test('curved, along a shape, growing, and a gradient over it all', async ({ page }) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await add(page, 'ellipse');
  await add(page, 'text');
  await page.locator('#motion-part-text-bend').focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await part(page, 'text')).text.bend).toBeGreaterThan(0);
  const ring = await part(page, 'shape');
  await page.locator('#motion-part-text-on-path').selectOption(ring.id);
  await expect.poll(async () => (await part(page, 'text')).onPath).toEqual({ target: ring.id, start: 0.5, offset: 0 });
  await type(page, '#motion-part-onPath-start', 75);
  await expect.poll(async () => (await part(page, 'text')).onPath.start).toBe(0.75);
  await page.locator('[data-key-path="onPath.start"]').click();
  await expect.poll(async () => (await part(page, 'text')).onPath.start.k?.length).toBe(1);
  await page.locator('#motion-part-text-gradient-on').click();
  await expect.poll(async () => !!(await part(page, 'text')).text.gradient).toBe(true);
  await page.locator('#motion-text-anim-in-on').click();
  await page.locator('#motion-text-anim-grow-on').click();
  await page.locator('#motion-text-anim-tint-on').click();
  await expect.poll(async () => (await part(page, 'text')).textAnim.in).toMatchObject({ grow: true, color: '#FF3366' });
  expect(errors).toEqual([]);
});

test('a box that fits its words, and a group in a row', async ({ page }) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await add(page, 'group');
  const group = await part(page, 'group');
  await add(page, 'rect');
  const box = await part(page, 'shape');
  expect(box.parent).toBe(group.id);
  await pick(page, group.id);
  await add(page, 'text');
  const words = await part(page, 'text');
  await pick(page, box.id);
  await page.locator('#motion-part-hug').selectOption(words.id);
  await expect.poll(async () => (await part(page, 'shape')).hug).toMatchObject({ target: words.id, padX: 40 });
  const colour = await page.evaluate(() => { const c = window.__appState.motionLayers[0].scene.nodes.find((n) => n.kind === 'shape').fill.color; return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); });
  const small = await near(page, colour);
  await type(page, '#motion-part-hug-padX', 160);
  await expect.poll(() => near(page, colour)).toBeGreaterThan(small * 1.2);
  await page.locator('#motion-part-hug').selectOption('off');
  await expect.poll(async () => (await part(page, 'shape')).hug).toBeUndefined();
  await pick(page, group.id);
  await page.locator('#motion-flow-row').click();
  await expect.poll(async () => (await part(page, 'group')).flow.dir).toBe('row');
  await type(page, '#motion-part-flow-gap', 60);
  await expect.poll(async () => (await part(page, 'group')).flow.gap).toBe(60);
  await page.locator('#motion-flow-free').click();
  await expect.poll(async () => (await part(page, 'group')).flow).toBeUndefined();
  expect(errors).toEqual([]);
});

test('on a phone the cards fit', async ({ page }) => {
  test.setTimeout(60000);
  await start(page);
  await add(page, 'text');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.locator('[data-word="Your"]').click();
  await expect(page.locator('#motion-word-words')).toBeVisible();
  const over = await page.evaluate(() => { const c = document.getElementById('motion-part-words-card'); return c.scrollWidth - c.clientWidth; });
  expect(over).toBeLessThanOrEqual(1);
});

test('the exported file is what the preview shows: marker, words on a curve, a box that fits', async ({ page }) => {
  test.setTimeout(300000);
  const { execFileSync } = await import('child_process');
  const path = await import('path');
  const os = await import('os');
  const fs = await import('fs');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  // A plain black 6 s clip: whatever is white in the export is the text.
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-text-')), 'black.mp4');
  execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:size=360x640:rate=25:duration=6',
    '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(async () => {
    const ml = await import('/src/js/components/motionLayers.js');
    const { normalizeScene } = await import('/shared/motionStudio/scene.js');
    const id = ml.addBlankMotion({ start: 0 })?.id || window.__appState.motionLayers[0].id;
    ml.editMotionScene(id, (s) => normalizeScene({ ...s, nodes: [
      { id: 'a', name: 'A', kind: 'text', transform: { x: s.width / 2, y: s.height * 0.2 }, text: { content: 'made by hand', size: 90, color: '#FFFFFF' }, wordStyles: [{ words: 'by hand', marker: { color: '#FF0000', start: 1, each: 0.6 } }] },
      { id: 'b', name: 'B', kind: 'shape', transform: { x: s.width / 2, y: s.height * 0.45 }, shape: { type: 'rect', w: 10, h: 10, r: 20 }, fill: { color: '#0000FF' }, hug: { padX: 40, padY: 30 } },
      { id: 'c', name: 'C', kind: 'text', parent: 'b', transform: { x: 0, y: 0 }, text: { content: 'fits its words', size: 70, color: '#FFFFFF' } },
      { id: 'd', name: 'D', kind: 'text', transform: { x: s.width / 2, y: s.height * 0.8 }, text: { content: 'round and round', size: 90, color: '#00FF00', bend: 140 } }
    ] }));
  });
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/upload/regenerate'), { timeout: 280000 }),
    (async () => {
      await page.locator('#btn-toolbar-export').click();
      const go = page.locator('#export-dialog-go');
      if (await go.isVisible({ timeout: 1500 }).catch(() => false)) await go.click();
    })()
  ]);
  const body = await response.json();
  expect(body.success).toBe(true);
  const file = path.join('backend', 'output', path.basename(body.renderedVideoPath.split('?')[0]));
  const COLOURS = { red: [255, 0, 0], blue: [0, 0, 255], green: [0, 255, 0] };
  const boxes = (data, w, step) => Object.fromEntries(Object.entries(COLOURS).map(([name, c]) => {
    let x0 = 1e9; let x1 = -1; let y0 = 1e9; let y1 = -1;
    for (let i = 0; i < data.length; i += step) if (Math.abs(data[i] - c[0]) + Math.abs(data[i + 1] - c[1]) + Math.abs(data[i + 2] - c[2]) < 150) { const p = i / step; const x = p % w; const y = (p - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return [name, x1 < 0 ? null : [x0, y0, x1, y1]];
  }));
  const exported = (t) => boxes(execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=360:640', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']), 360, 3);
  expect(exported(0.5).red, 'no marker yet').toBeNull();
  await page.evaluate(() => window.__timelineClock.seekTimeline(3));
  await page.waitForTimeout(500);
  const shown = boxes(await page.evaluate(() => { const o = document.createElement('canvas'); o.width = 360; o.height = 640; const x = o.getContext('2d'); x.fillRect(0, 0, 360, 640); x.drawImage(document.getElementById('text-elements-canvas'), 0, 0, 360, 640); return [...x.getImageData(0, 0, 360, 640).data]; }), 360, 4);
  const made = exported(3);
  Object.keys(COLOURS).forEach((name) => {
    expect(made[name], name).not.toBeNull();
    made[name].forEach((v, i) => expect(Math.abs(v - shown[name][i]), `${name} edge ${i}: ${made[name]} vs ${shown[name]}`).toBeLessThanOrEqual(5));
  });
});
