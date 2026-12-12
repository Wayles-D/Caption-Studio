// SCENES (V2.9.20, shared/scene.js): a cinematic card's background can be a
// gradient or a picture, and it comes in and goes out over the video with a
// transition — picked from live cards in the Text panel, drawn on the video.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { openTool } from './helpers/dock.js';
import { twoColourPng } from './helpers/png.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await seek(page, 3);
  await page.locator('#timeline-add-interlude-btn').click();
  await page.waitForFunction(() => window.__appState.textElements.some((e) => e.kind === 'interlude'));
  if (!(await page.locator('#textel-content').count())) await openTool(page, 'Overlay');
  await expect(page.locator('#scene-transition-card')).toBeVisible();
}

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    v.pause();
    const done = () => requestAnimationFrame(() => requestAnimationFrame(resolve));
    if (Math.abs(v.currentTime - time) < 1e-9) return done();
    v.addEventListener('seeked', done, { once: true });
    v.currentTime = time;
  }), t);
}

const scene = (page) => page.evaluate(() => window.__appState.textElements.find((e) => e.kind === 'interlude'));

/** The text layer's pixel at (fx, fy), fractions of its size. */
const pixel = (page, fx, fy) => page.evaluate(([x, y]) => {
  const c = document.getElementById('text-elements-canvas');
  return Array.from(c.getContext('2d').getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data);
}, [fx, fy]);

test('Slide up from its live card: the scene rises over the video, then fills it; one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  // Every transition is a card playing it.
  await expect(page.locator('[data-scene-thumb^="in:"]')).toHaveCount(16);
  await page.locator('[data-scene-transition="in:slide-up"]').click();
  const el = await scene(page);
  expect(el.transition.in.type).toBe('slide-up');
  expect(el.transition.out.type).toBe('cut');
  // The Length slider shows for a moving transition.
  await expect(page.locator('#scene-in-duration')).toBeVisible();

  // A quarter of the way in: the top of the frame is still the video (clear on
  // this layer), the bottom is the white scene. Fully in: all of it.
  await seek(page, el.start + 0.1);
  expect((await pixel(page, 0.5, 0.05))[3]).toBe(0);
  expect(await pixel(page, 0.5, 0.97)).toEqual([255, 255, 255, 255]);
  await seek(page, el.start + 1);
  expect(await pixel(page, 0.5, 0.05)).toEqual([255, 255, 255, 255]);

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  expect((await scene(page)).transition?.in?.type ?? 'cut').toBe('cut');
  expect(errs).toEqual([]);
});

test('a gradient background, and a picture that fills the frame', async ({ page }) => {
  await setup(page);
  await page.locator('#scene-bg-type-gradient').click();
  expect((await scene(page)).background.type).toBe('gradient');
  const el = await scene(page);
  await seek(page, el.start + 1);
  const top = await pixel(page, 0.5, 0.02);
  const bottom = await pixel(page, 0.5, 0.98);
  // Default gradient: white at the top, soft lavender at the bottom.
  expect(top[3]).toBe(255);
  expect(top[1]).toBeGreaterThan(240);
  expect(bottom[1]).toBeLessThan(top[1] - 20);

  await page.locator('#scene-bg-file').setInputFiles({ name: 'green.png', mimeType: 'image/png', buffer: twoColourPng(120, 200, [20, 200, 40], [20, 200, 40]) });
  await page.waitForFunction(() => window.__appState.textElements.find((e) => e.kind === 'interlude').background.type === 'picture');
  await expect(page.locator('#scene-bg-dim')).toBeVisible();
  // Still and not darkened, so the picture's own green shows.
  await page.locator('#scene-bg-move-none').click();
  await page.locator('#scene-bg-dim').fill('0');
  await page.waitForTimeout(500);
  await seek(page, el.start + 1.01);
  const px = await pixel(page, 0.1, 0.1);
  expect(px[1]).toBeGreaterThan(170);
  expect(px[0]).toBeLessThan(60);
});

test('a colour wipe shows its colour band going in, and a wipe colour can be picked', async ({ page }) => {
  await setup(page);
  await page.locator('[data-scene-transition="in:wipe"]').click();
  await expect(page.locator('#scene-wipe-color')).toBeVisible();
  await page.evaluate((id) => window.__textElements.updateInterludeTransition(id, { color: '#FF0000' }), (await scene(page)).id);
  const el = await scene(page);
  await seek(page, el.start + 0.2);
  // Somewhere down the middle column the red band is on screen.
  const reds = await page.evaluate(() => {
    const c = document.getElementById('text-elements-canvas');
    const d = c.getContext('2d').getImageData(Math.floor(c.width / 2), 0, 1, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 40 && d[i + 2] < 40 && d[i + 3] > 200) n++;
    return n;
  });
  expect(reds).toBeGreaterThan(20);
});

test('Push up: the video itself moves up and away as the scene rises, then comes back after it', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  await page.locator('[data-scene-transition="in:push-up"]').click();
  await page.locator('[data-scene-transition="out:push-up"]').click();
  const el = await scene(page);
  expect(el.transition.in.type).toBe('push-up');
  const videoTop = () => page.evaluate(() => {
    const v = document.getElementById('preview-video').getBoundingClientRect();
    const f = document.getElementById('state-video').getBoundingClientRect();
    return (v.top - f.top) / f.height;
  });
  const rest = await videoTop();
  // Part-way in: the video has gone up by however much of the scene is in —
  // the scene's top edge and the video's bottom edge meet.
  await seek(page, el.start + 0.1);
  const mid = await videoTop();
  expect(mid).toBeLessThan(rest - 0.2);
  expect(mid).toBeGreaterThan(rest - 0.95);
  // The scene itself is drawn where the slide draws it: clear at the top, in at the bottom.
  expect((await pixel(page, 0.5, 0.05))[3]).toBe(0);
  expect(await pixel(page, 0.5, 0.97)).toEqual([255, 255, 255, 255]);
  // After the scene the video is back exactly where it was.
  await seek(page, el.end + 0.2);
  expect(Math.abs((await videoTop()) - rest)).toBeLessThan(0.002);
  // The push cards play a stand-in video moving with them.
  await expect(page.locator('[data-scene-thumb="in:push-up"]')).toBeVisible();
  expect(errs).toEqual([]);
});

test('Shards: part of the scene mid-way, all of it once the pieces lock', async ({ page }) => {
  await setup(page);
  await page.locator('[data-scene-transition="in:shards"]').click();
  const el = await scene(page);
  const whiteShare = () => page.evaluate(() => {
    const c = document.getElementById('text-elements-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 250 && d[i] > 250 && d[i + 1] > 250) n++;
    return n / (d.length / 16);
  });
  await seek(page, el.start + 0.2);
  const part = await whiteShare();
  expect(part).toBeGreaterThan(0.05);
  expect(part).toBeLessThan(0.9);
  await seek(page, el.start + 0.9);
  expect(await whiteShare()).toBeGreaterThan(0.9);
});

test('Page peel: the scene lies down from the top-left, the video shows at the lifted corner', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  await expect(page.locator('[data-scene-thumb="in:peel"]')).toBeVisible();
  await page.locator('[data-scene-transition="in:peel"]').click();
  await page.locator('[data-scene-transition="out:peel"]').click();
  const el = await scene(page);
  expect(el.transition.in.type).toBe('peel');
  expect(el.transition.out.type).toBe('peel');
  // Part-way in: the laid part (top-left) is the white scene, the lifted corner
  // (bottom-right) still the video (clear on this layer). Earlier than this the
  // folded flap (the paper's back) still reaches the top-left corner.
  await seek(page, el.start + el.transition.in.duration * 0.6);
  expect(await pixel(page, 0.02, 0.02)).toEqual([255, 255, 255, 255]);
  expect((await pixel(page, 0.98, 0.98))[3]).toBe(0);
  // Fully in: all of it.
  await seek(page, el.start + el.transition.in.duration + 0.1);
  expect(await pixel(page, 0.98, 0.98)).toEqual([255, 255, 255, 255]);
  expect(errs).toEqual([]);
});

/** A small real video file, made with the backend's own ffmpeg: one colour per second. */
async function colourClip(colours) {
  const { spawnSync } = await import('child_process');
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const { createRequire } = await import('module');
  const ffmpeg = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clip-')), 'clip.mp4');
  const inputs = colours.flatMap((c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=160x96:d=1:r=25`]);
  const join = colours.map((_, i) => `[${i}:v]`).join('') + `concat=n=${colours.length}:v=1[v]`;
  const r = spawnSync(ffmpeg, ['-y', ...inputs, '-filter_complex', join, '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
  if (r.status !== 0) throw new Error(String(r.stderr));
  return { name: 'broll.mp4', mimeType: 'video/mp4', buffer: fs.readFileSync(file) };
}

test('a video clip behind a scene: uploaded, re-encoded, drawn at the right moment of the clip', async ({ page }) => {
  test.setTimeout(90000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  await expect(page.locator('#scene-bg-type-clip')).toBeVisible();
  await page.locator('#scene-bg-clip-file').setInputFiles(await colourClip(['red', 'lime']));
  await page.waitForFunction(() => window.__appState.textElements.find((e) => e.kind === 'interlude').background.type === 'clip', null, { timeout: 60000 });
  const el = await scene(page);
  expect(el.background.duration).toBeGreaterThan(1.8);
  await page.locator('#scene-bg-dim').fill('0');
  // Half a second in: the clip's red second; a second and a half in: its green one.
  const colourAt = async (t) => {
    await seek(page, el.start + t);
    await page.waitForFunction(() => {
      const c = document.getElementById('text-elements-canvas');
      return c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data[3] === 255;
    });
    await page.waitForTimeout(400);
    return pixel(page, 0.5, 0.5);
  };
  const red = await colourAt(0.5);
  expect(red[0]).toBeGreaterThan(180);
  expect(red[1]).toBeLessThan(80);
  const green = await colourAt(1.5);
  expect(green[1]).toBeGreaterThan(180);
  expect(green[0]).toBeLessThan(80);
  expect(errs).toEqual([]);
});

test('you, blurred: the scene shows the talking head itself, softened; the Blur slider', async ({ page }) => {
  await setup(page);
  await page.locator('#scene-bg-type-speaker').click();
  expect((await scene(page)).background.type).toBe('speaker');
  await expect(page.locator('#scene-bg-blur')).toBeVisible();
  const el = await scene(page);
  await seek(page, el.start + 0.5);
  // Filled edge to edge (no transparent corners) and soft: neighbouring
  // pixels across the middle row barely differ.
  const read = () => page.evaluate(() => {
    const c = document.getElementById('text-elements-canvas');
    const row = c.getContext('2d').getImageData(0, Math.floor(c.height * 0.3), c.width, 1).data;
    let steps = 0;
    for (let i = 4; i < row.length; i += 4) steps += (row[i] - row[i - 4]) ** 2 + (row[i + 1] - row[i - 3]) ** 2 + (row[i + 2] - row[i - 2]) ** 2;
    return { corner: c.getContext('2d').getImageData(1, 1, 1, 1).data[3], steps: steps / (row.length / 4) };
  });
  const soft = await read();
  expect(soft.corner).toBe(255);
  await page.locator('#scene-bg-blur').fill('0');
  await page.waitForTimeout(300);
  await seek(page, el.start + 0.5);
  const sharp = await read();
  expect(sharp.steps).toBeGreaterThan(soft.steps * 2);
});
