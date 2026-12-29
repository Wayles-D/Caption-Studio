/**
 * COLOUR, GLASS AND LINES, by hand (V2.9.117): a swirl, frosted glass, a
 * gradient along a line, pointed ends, two colours; and the export the same
 * as the preview. Backend rules: backend/test_motion_paint.js.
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

test('swirl, glass, a gradient line with points, two colours: on, changed, animated, undone', async ({ page }) => {
  test.setTimeout(90000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await add(page, 'rect');
  await page.locator('#motion-fill-kind-gradient').click();
  await page.locator('#motion-gradient-type-conic').click();
  await expect.poll(async () => (await part(page, 'shape')).fill.gradient).toMatchObject({ type: 'conic', turns: 1 });
  await page.locator('#motion-gradient-turns').focus(); await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await part(page, 'shape')).fill.gradient.turns).toBe(2);
  await expect(page.locator('#motion-gradient-fade-on')).toHaveCount(0);
  await page.locator('#motion-glass-on').click();
  await expect.poll(async () => (await part(page, 'shape')).glass).toEqual({ blur: 28, tint: 0.25, edge: 0.5 });
  await type(page, '#motion-part-glass-blur', 60);
  await expect.poll(async () => (await part(page, 'shape')).glass.blur).toBe(60);
  await page.locator('[data-key-path="glass.blur"]').click();
  await expect.poll(async () => (await part(page, 'shape')).glass.blur.k?.length).toBe(1);
  await page.locator('#motion-glass-off').click();
  await expect.poll(async () => (await part(page, 'shape')).glass).toBeUndefined();
  await undo(page);
  await expect.poll(async () => !!(await part(page, 'shape')).glass).toBe(true);
  await page.locator('#motion-line-fill-gradient').click();
  await expect.poll(async () => (await part(page, 'shape')).stroke.gradient?.along).toBe(true);
  await expect(page.locator('#motion-line-gradient-type-conic')).toHaveCount(0);
  await page.locator('#motion-line-along-off').click();
  await expect(page.locator('#motion-line-gradient-type-conic')).toBeVisible();
  await type(page, '#motion-part-stroke-taperEnd', 100);
  await expect.poll(async () => (await part(page, 'shape')).stroke.taperEnd).toBe(1);
  await page.locator('[data-look="duotone"]').click();
  await expect.poll(async () => (await part(page, 'shape')).looks.duotone).toBe(1);
  await expect(page.locator('#motion-part-looks-duoDark')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the exported file is what the preview shows: a swirl, glass over the video, two colours, shaped lines', async ({ page }) => {
  test.setTimeout(300000);
  const { execFileSync } = await import('child_process');
  const path = await import('path');
  const os = await import('os');
  const fs = await import('fs');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  // Red on the left, blue on the right, so glass across the middle has something to soften.
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-text-')), 'black.mp4');
  execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:size=360x640:rate=25:duration=6',
    '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-vf', 'drawbox=x=180:y=0:w=180:h=640:color=blue:t=fill', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(async () => {
    const ml = await import('/src/js/components/motionLayers.js');
    const { normalizeScene } = await import('/shared/motionStudio/scene.js');
    const id = ml.addBlankMotion({ start: 0 })?.id || window.__appState.motionLayers[0].id;
    const { width: w, height: h } = window.__appState.motionLayers[0].scene;
    const swirl = (angle) => ({ type: 'conic', angle, cx: 0.4, cy: 0.5, turns: 1, colors: ['#FF0000', '#FFFF00', '#00FF00', '#0000FF'] });
    ml.editMotionScene(id, (s) => normalizeScene({ ...s, nodes: [
      { id: 'a', name: 'A', kind: 'shape', transform: { x: w / 2, y: h * 0.17 }, shape: { type: 'rect', w: w * 0.8, h: h * 0.22 }, fill: { gradient: { k: [{ t: 0, v: swirl(0) }, { t: 4, v: swirl(240), e: 'linear' }] } } },
      { id: 'b', name: 'B', kind: 'shape', transform: { x: w / 2, y: h * 0.45 }, shape: { type: 'rect', w: w * 0.7, h: h * 0.2, r: 60 }, fill: { color: '#FFFFFF' }, glass: { blur: 60, tint: 0.3, edge: 0.5 } },
      { id: 'c', name: 'C', kind: 'shape', transform: { x: w / 2, y: h * 0.68 }, shape: { type: 'line', x1: -w * 0.4, y1: 0, x2: w * 0.4, y2: 0 }, stroke: { width: 90, taperEnd: 0.8, gradient: { along: true, colors: ['#FFFFFF', '#00FF00'] } } },
      { id: 'd', name: 'D', kind: 'media', transform: { x: w / 2, y: h * 0.87 }, media: { source: 'video', w: w * 0.8, h: h * 0.18, fit: 'stretch' }, looks: { duotone: 1, duoDark: '#101010', duoLight: '#00FFFF' } }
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
  const raw = (t) => execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=360:640', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 4e6 });
  // Both pictures are averaged by the same sum: ffmpeg's own shrinking smears colour sideways.
  const cells = (d) => {
    const out = [];
    for (let r = 0; r < 64; r++) for (let c = 0; c < 36; c++) { const s = [0, 0, 0]; for (let y = 0; y < 10; y++) for (let q = 0; q < 10; q++) for (let k = 0; k < 3; k++) s[k] += d[((r * 10 + y) * 360 + c * 10 + q) * 4 + k]; out.push(...s.map((v) => v / 100)); }
    return out;
  };
  await page.evaluate(() => window.__timelineClock.seekTimeline(3));
  await page.waitForTimeout(900);
  const shown = cells(await page.evaluate(() => {
    const o = document.createElement('canvas'); o.width = 360; o.height = 640; const x = o.getContext('2d');
    x.drawImage(document.getElementById('preview-video'), 0, 0, 360, 640); x.drawImage(document.getElementById('text-elements-canvas'), 0, 0, 360, 640);
    return [...x.getImageData(0, 0, 360, 640).data];
  }));
  const made = cells(raw(3)); let sum = 0; let far = 0; let where = '';
  shown.forEach((v, i) => { const e = Math.abs(v - made[i]); sum += e; if (e > far) { far = e; where = `row ${Math.floor(i / 108)}, column ${Math.floor((i % 108) / 3)}`; } });
  console.log(`preview against export: ${(sum / shown.length).toFixed(1)} apart on average, ${far.toFixed(0)} at most (${where})`);
  expect(sum / shown.length).toBeLessThan(4);
  expect(far, where).toBeLessThan(40);
});
