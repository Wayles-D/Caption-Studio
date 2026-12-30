// GRADIENT FILLS AND THE FULL SCENES (V2.9.84), in the real editor: a shape's
// gradient made and changed in its card (one Undo each); a full scene added
// from the gallery (its card plays to its end), its words, colours and logo
// changed, then opened as parts and one of its gradients changed; the same on
// a phone; and a real export compared with the preview. The scenes and the
// drawing: backend/test_full_scenes.js. Needs the backend (its fonts).
import { test, expect } from '@playwright/test';
import path from 'path';
import { twoColourPng } from './helpers/png.js';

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
async function demo(page, size = { width: 1440, height: 1000 }) {
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
const layer = (page) => page.evaluate(() => window.__appState.motionLayers[0]);
/** The motion canvas's colour at fractions of its size. */
const pixel = (page, fx, fy) => page.evaluate(([x, y]) => {
  const c = document.getElementById('text-elements-canvas');
  return Array.from(c.getContext('2d').getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data);
}, [fx, fy]);
const undo = async (page) => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); };
const range = (page, id, v) => page.locator(id).evaluate((el, value) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(value));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, v);

test('a shape filled with a gradient: looks, direction, colours, round, fade; one Undo each', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await demo(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="rect"]').click();
  const fill = async () => (await layer(page)).scene.nodes.find((n) => n.kind === 'shape').fill;
  await page.locator('#motion-fill-kind-gradient').click();
  await expect(page.locator('#motion-gradient')).toBeVisible();
  await expect.poll(async () => (await fill()).gradient?.colors.length).toBe(2);
  await page.locator('[data-gradient-look="dawn"]').click();
  await expect(page.locator('[data-gradient-look="dawn"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await fill()).gradient.colors.length).toBe(4);
  // On the video: dark blue at its top, peach at its bottom.
  const start = (await layer(page)).start;
  await seek(page, start + 0.5);
  const top = await pixel(page, 0.5, 0.445); const bottom = await pixel(page, 0.5, 0.555);
  expect(top[2], 'blue at the top').toBeGreaterThan(top[0] + 60);
  expect(bottom[0], 'peach at the bottom').toBeGreaterThan(bottom[2]);

  await range(page, '#motion-gradient-angle', 270);
  await expect.poll(async () => (await fill()).gradient.angle).toBe(270);
  await expect.poll(async () => { const p = await pixel(page, 0.5, 0.445); return p[0] > p[2]; }).toBe(true);
  await undo(page);
  await expect.poll(async () => (await fill()).gradient.angle).toBe(90);

  await page.locator('#motion-gradient-add').click();
  await expect(page.locator('#motion-gradient-colour-5')).toBeVisible();
  await expect(page.locator('#motion-gradient-remove-1 svg *').first(), 'the button shows its icon').toBeAttached();
  await page.locator('#motion-gradient-remove-1').click();
  await expect.poll(async () => (await fill()).gradient.colors.length).toBe(4);
  // A colour picked by its hex.
  await page.locator('#motion-gradient-colour-1').click();
  const hex = page.locator('[role="dialog"] input[type="text"], .react-colorful ~ * input').first();
  await hex.fill('#00FF00'); await hex.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await fill()).gradient.colors[0]).toBe('#00FF00');

  await page.locator('#motion-gradient-type-radial').click();
  await expect(page.locator('#motion-gradient-radius')).toBeVisible();
  await page.locator('#motion-gradient-fade-on').click();
  await expect.poll(async () => (await fill()).gradient.fade).toBe(true);
  // Its diamond keyframes the whole gradient.
  await page.locator('#motion-gradient [data-key-path="fill.gradient"]').click();
  await expect.poll(async () => (await fill()).gradient.k?.length).toBe(1);
  await undo(page);
  // Back to one colour.
  await page.locator('#motion-fill-kind-colour').click();
  await expect.poll(async () => (await fill()).gradient).toBeUndefined();
  await undo(page);
  await expect.poll(async () => (await fill()).gradient?.type).toBe('radial');
  expect(errors).toEqual([]);
});

test('a full scene: its card plays to the end, words, colours and logo change, then its parts', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await demo(page);
  await page.locator('#timeline-add-motion-btn').click();
  await expect(page.locator('#motion-full-scenes [data-motion-recipe]')).toHaveCount(12);
  // The sign-off's line comes in after two seconds; a card that loops too soon never shows it.
  const card = page.locator('[data-motion-thumb="signOff"]');
  await card.scrollIntoViewIfNeeded();
  const lineRow = () => card.evaluate((c) => { const d = c.getContext('2d').getImageData(0, Math.floor(c.height * 0.55), c.width, Math.ceil(c.height * 0.12)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 170) n++; return n; });
  await expect.poll(lineRow, { timeout: 12000, intervals: [100] }).toBeGreaterThan(20);

  await page.locator('[data-motion-recipe="signOff"]').click();
  await expect.poll(async () => (await layer(page))?.recipe).toBe('signOff');
  await page.locator('#motion-name').fill('Wide Bakery'); await page.locator('#motion-name').press('Enter');
  await expect.poll(async () => (await layer(page)).params.name).toBe('Wide Bakery');
  await page.locator('#motion-picture input[type="file"]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: twoColourPng(64, 32, [255, 255, 0], [255, 255, 0]) });
  await expect.poll(async () => (await layer(page)).params.picture, { timeout: 20000 }).toMatch(/^image:/);
  expect((await layer(page)).params.pictureRatio).toBeCloseTo(2, 1);
  const start = (await layer(page)).start;
  await seek(page, start + 3);
  const yellow = () => page.evaluate(() => { const c = document.getElementById('text-elements-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 230 && d[i + 1] > 230 && d[i + 2] < 60) n++; return n; });
  await expect.poll(yellow, { timeout: 10000 }).toBeGreaterThan(500);
  // It covers the screen, edge to edge.
  for (const [x, y] of [[0.001, 0.5], [0.998, 0.5], [0.5, 0.001], [0.5, 0.998]]) expect((await pixel(page, x, y))[3], `${x},${y}`).toBeGreaterThan(250);
  await page.locator('#motion-picture-none').click();
  await expect.poll(yellow).toBe(0);

  // As parts: the horizon is a gradient the card can change.
  await page.locator('#motion-open-studio').click();
  await expect.poll(async () => (await layer(page)).scene?.nodes?.length || 0, { timeout: 15000 }).toBeGreaterThan(3);
  await page.evaluate(() => window.__motionLayers.selectMotionNode('horizon'));
  await expect(page.locator('#motion-gradient')).toBeVisible();
  // Going from part to part never leaves a control behind.
  for (const id of ['horizon-core', 'sky', 'horizon']) await page.evaluate((x) => window.__motionLayers.selectMotionNode(x), id);
  await expect(page.locator('#motion-morph-letter-go')).toHaveCount(1);
  await expect(page.locator('#motion-gradient')).toHaveCount(1);
  await page.locator('[data-gradient-look="lagoon"]').click();
  await expect.poll(async () => (await layer(page)).scene.nodes.find((n) => n.id === 'horizon').fill.gradient.colors[1]).toBe('#0FA3A3');
  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('a full scene is added and its word changed, with nothing off the side of the screen', async ({ page }) => {
    test.setTimeout(120000);
    await demo(page, { width: 390, height: 844 });
    await page.locator('#timeline-add-motion-btn').click();
    const card = page.locator('[data-motion-recipe="bouncingWord"]');
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await expect.poll(async () => (await layer(page))?.recipe).toBe('bouncingWord');
    const word = page.locator('#motion-word');
    // Its settings come into view by themselves.
    await expect(page.locator('#motion-editor')).toBeInViewport();
    await word.fill('hello'); await word.press('Enter');
    await expect.poll(async () => (await layer(page)).params.word).toBe('hello');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test('the export draws a full scene as the preview does', async ({ page }) => {
  test.setTimeout(240000);
  const { execFileSync } = await import('child_process');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  const clip = test.info().outputPath('wide.mp4');
  execFileSync(ffmpegPath, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=#00A000:s=1280x720:r=30:d=5', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(0); });
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="stepBack"]').click();
  await expect.poll(async () => (await layer(page))?.recipe).toBe('stepBack');
  const at = (await layer(page)).start + 3;
  await seek(page, at);
  const W = 160; const H = 90;
  const seen = await page.evaluate(([w, h]) => { const s = document.getElementById('text-elements-canvas'); const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, w, h); return Array.from(x.getImageData(0, 0, w, h).data).filter((_, i) => i % 4 < 3); }, [W, H]);
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/upload/regenerate'), { timeout: 220000 }),
    (async () => {
      await page.locator('#btn-toolbar-export').click();
      const go = page.locator('#export-dialog-go');
      if (await go.isVisible({ timeout: 1500 }).catch(() => false)) await go.click();
    })()
  ]);
  const body = await response.json();
  expect(body.success).toBe(true);
  const file = path.join('backend', 'output', path.basename(body.renderedVideoPath.split('?')[0]));
  const raw = execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  let off = 0; for (let i = 0; i < raw.length; i++) off += Math.abs(raw[i] - seen[i]);
  expect(off / raw.length, 'the same picture, on average').toBeLessThan(9);
  const mid = ((H * 0.4 | 0) * W + (W / 2 | 0)) * 3;
  expect(raw[mid + 1], 'the video is in the card').toBeGreaterThan(raw[mid] + 60);
});
