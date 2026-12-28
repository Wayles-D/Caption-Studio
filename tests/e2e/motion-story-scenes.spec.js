// STORY SCENES (V2.9.87) in the real editor: added from the gallery, their
// words and pictures changed, on a computer and a phone, and a real export
// compared with the preview. The scenes: backend/test_story_scenes.js.
// Needs the backend (its fonts).
import { test, expect } from '@playwright/test';
import path from 'path';
import { twoColourPng } from './helpers/png.js';

const seek = async (page, t) => {
  await page.evaluate((x) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    const finish = () => requestAnimationFrame(() => requestAnimationFrame(resolve));
    v.addEventListener('seeked', finish, { once: true });
    window.__timelineClock.seekTimeline(x);
    setTimeout(finish, 2000);
  }), t);
  await page.waitForTimeout(300);
};
async function demo(page, size) {
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
const layer = (page) => page.evaluate(() => window.__appState.motionLayers[0]);
const blue = (page) => page.evaluate(() => {
  const c = document.getElementById('text-elements-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i + 2] > 110 && d[i] < d[i + 2] * 0.5 && d[i + 1] < d[i + 2] * 0.5) n += 1;
  return n / (d.length / 4);
});
const bluePng = { name: 'photo.png', mimeType: 'image/png', buffer: twoColourPng(80, 100, [0, 0, 255], [0, 0, 255]) };

test('a photo on a desk: its words and picture change, one Undo each, then it opens as parts', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await demo(page, { width: 1440, height: 1000 });
  await page.locator('#timeline-add-motion-btn').click();
  await expect(page.locator('#motion-story-scenes [data-motion-recipe]')).toHaveCount(6);
  await page.locator('[data-motion-recipe="photoDesk"]').click();
  await expect.poll(async () => (await layer(page))?.recipe).toBe('photoDesk');
  await page.locator('#motion-date').fill('1994'); await page.locator('#motion-date').press('Enter');
  await expect.poll(async () => (await layer(page)).params.date).toBe('1994');
  await page.locator('#motion-surface-wood').click();
  await expect.poll(async () => (await layer(page)).params.surface).toBe('wood');
  const start = (await layer(page)).start;
  await seek(page, start + 3);
  expect(await blue(page)).toBe(0);
  await page.locator('#motion-picture input[type="file"]').setInputFiles(bluePng);
  await expect.poll(async () => (await layer(page)).params.picture, { timeout: 20000 }).toMatch(/^image:/);
  await expect.poll(() => blue(page), { timeout: 10000 }).toBeGreaterThan(0.1);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(() => blue(page)).toBe(0);
  expect((await layer(page)).params.surface).toBe('wood');
  await page.locator('#motion-edit-parts').click();
  await expect.poll(async () => (await layer(page)).scene?.nodes?.some((n) => n.name === 'Window light')).toBe(true);
  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('two pictures go into one scene, with nothing off the side of the screen', async ({ page }) => {
    test.setTimeout(120000);
    await demo(page, { width: 390, height: 844 });
    await page.locator('#timeline-add-motion-btn').click();
    const card = page.locator('[data-motion-recipe="intoPicture"]');
    await card.scrollIntoViewIfNeeded(); await card.click();
    await expect.poll(async () => (await layer(page))?.recipe).toBe('intoPicture');
    await expect(page.locator('#motion-editor')).toBeInViewport();
    for (const key of ['back', 'front']) {
      await page.locator(`#motion-${key} input[type="file"]`).setInputFiles({ ...bluePng, name: `${key}.png` });
      await expect.poll(async () => (await layer(page)).params[key], { timeout: 20000 }).toMatch(/^image:/);
    }
    expect((await layer(page)).params.backRatio).toBeCloseTo(0.8, 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test('the export draws a story scene as the preview does, the video on its TV', async ({ page }) => {
  test.setTimeout(240000);
  const { execFileSync } = await import('child_process');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  const clip = test.info().outputPath('wide.mp4');
  execFileSync(ffmpegPath, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=#00A000:s=1280x720:r=30:d=6', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(0); });
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="oldTv"]').click();
  await expect.poll(async () => (await layer(page))?.recipe).toBe('oldTv');
  const at = (await layer(page)).start + 3;
  await seek(page, at);
  const W = 160; const H = 90;
  const seen = await page.evaluate(([w, h]) => {
    const s = document.getElementById('text-elements-canvas'); const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data; const out = [];
    for (let i = 0; i < d.length; i += 4) out.push(d[i], d[i + 1], d[i + 2]);
    return out;
  }, [W, H]);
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
  const mid = ((H * 0.55 | 0) * W + (W * 0.47 | 0)) * 3;
  expect(raw[mid + 1], 'the video plays on the TV').toBeGreaterThan(raw[mid] + 50);
});

test('a mirrored picture on a tilted table is mirrored in the browser too, turned or not', async ({ page }) => {
  await page.goto('/?splash=0');
  const seen = await page.evaluate(async () => {
    const M = await import('/shared/motionStudio/index.js'); const make = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    // Red on its left, blue on its right.
    const pic = make(200, 100); const g = pic.getContext('2d'); g.fillStyle = '#f00'; g.fillRect(0, 0, 100, 100); g.fillStyle = '#00f'; g.fillRect(100, 0, 100, 100);
    return [0, 8].flatMap((rotation) => [1, -1].map((scaleX) => {
      const scene = M.normalizeScene({ width: 640, height: 360, duration: 2, nodes: [{ id: 'c', kind: 'camera', camera: { perspective: 58 }, transform: { x: 320, y: 180 } }, { id: 't', kind: 'group', transform: { x: 320, y: 180, rotateX: 38, rotation } }, { id: 'p', kind: 'media', parent: 't', transform: { scaleX }, media: { source: 's', w: 400, h: 200, fit: 'cover' } }] });
      const c = make(640, 360); const x = c.getContext('2d'); M.drawMotionScene(x, scene, { width: 640, height: 360, time: 1, sources: { media: () => ({ image: pic, width: 200, height: 100 }), canvas: make } });
      return [220, 420].map((at) => { const d = x.getImageData(at, 180, 1, 1).data; return d[0] > 200 ? 'red' : d[2] > 200 ? 'blue' : 'none'; }).join(' ');
    }));
  });
  expect(seen).toEqual(['red blue', 'blue red', 'red blue', 'blue red']);
});
