// ICONS, DRAWINGS, THE POINTER-AND-WINDOW PIECE AND "ANIMATE THIS" (V2.9.66),
// in the real editor: an icon part found by search and drawn on the video, a
// shape drawn by hand becoming a part, the "Pointer clicks in a window"
// ready-made lighting its items in turn, a shape turned into a Motion Studio
// part that looks the same (one Undo back), and a real export with the
// window and the animated part in the file. The maths: backend/test_motion_icons.js.
import { test, expect } from '@playwright/test';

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
/** Pixels of a colour on the objects canvases: how many, and their box (canvas pixels). */
const colourBox = (page, rgb, tol = 40) => page.evaluate(([c, tol]) => {
  let n = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
  document.querySelectorAll('#text-elements-canvas, canvas[id^="layer-run-"], #images-under-canvas').forEach((cv) => {
    if (!cv.width || !cv.classList.contains('active')) return;
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
      const i = (y * cv.width + x) * 4;
      if (d[i + 3] > 200 && Math.abs(d[i] - c[0]) < tol && Math.abs(d[i + 1] - c[1]) < tol && Math.abs(d[i + 2] - c[2]) < tol) {
        n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  });
  return { n, x0, x1, y0, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}, [rgb, tol]);
const VIOLET = [0x7C, 0x5C, 0xFF];
const RED = [0xFF, 0x20, 0x20];

async function demo(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
const leaveStudio = async (page) => {
  const back = page.locator('#motion-studio-back');
  if (await back.isVisible().catch(() => false)) await back.click();
};
/** A red rectangle through the timeline's Shape menu, at the playhead; selected. */
async function redShape(page, at) {
  await seek(page, at);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => window.__appState.shapeLayers?.length === 1);
  const id = await page.evaluate(() => window.__appState.shapeLayers[0].id);
  await page.evaluate((x) => window.__shapeLayers.patchShapeLayer(x, 'appearance', { fill: { enabled: true, color: '#FF2020' } }), id);
  await seek(page, at + 0.3);
  await expect(page.locator('#animate-this')).toBeVisible();
  return id;
}

test('an icon part from the search, and a shape drawn by hand', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await demo(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="icon"]').click();
  await expect(page.locator('#motion-icon-search')).toBeVisible();
  await page.locator('#motion-icon-search').fill('rocket');
  await page.locator('#motion-icon-grid [data-motion-icon="Rocket"]').click();
  const nodes = () => page.evaluate(() => window.__appState.motionLayers[0].scene.nodes);
  await expect.poll(async () => (await nodes()).find((n) => n.kind === 'shape')?.shape?.name).toBe('Rocket');
  const icon = (await nodes()).find((n) => n.kind === 'shape');
  expect(icon.fill, 'an outline, no fill').toBeFalsy();
  expect(icon.stroke.width).toBeGreaterThan(4);
  const start = await page.evaluate(() => window.__appState.motionLayers[0].start);
  await seek(page, start + 0.3);
  const drawn = await colourBox(page, VIOLET);
  expect(drawn.n, 'the rocket is on the video').toBeGreaterThan(300);
  // An outline: far fewer pixels than its box would hold if it were filled.
  expect(drawn.n).toBeLessThan(drawn.w * drawn.h * 0.6);
  // One Undo takes the icon choice back.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await nodes()).find((n) => n.kind === 'shape')?.shape?.name).toBe('Heart');

  // Draw: the next drag on the video is a new part.
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="draw"]').click();
  await expect(page.locator('#motion-drawing-shape')).toBeVisible();
  const area = await page.locator('.cs-motion-draw-area').boundingBox();
  await page.mouse.move(area.x + area.width * 0.3, area.y + area.height * 0.3);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(area.x + area.width * (0.3 + i * 0.03), area.y + area.height * (0.3 + (i % 2) * 0.05));
  await page.mouse.up();
  await expect.poll(async () => (await nodes()).some((n) => n.name === 'Drawing' && n.shape?.type === 'svg' && n.visible !== false)).toBe(true);
  await expect(page.locator('#motion-drawing-shape')).toHaveCount(0);
  await expect(page.locator('#motion-part')).toContainText('Drawing');
  expect(errors).toEqual([]);
});

test('the pointer-and-window ready-made, and Animate this on a shape (one Undo back)', async ({ page }) => {
  test.setTimeout(150000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await demo(page);
  await page.locator('#timeline-add-motion-btn').click();
  await expect(page.locator('[data-motion-recipe="clicks"]')).toBeVisible();
  await page.locator('[data-motion-recipe="clicks"]').click();
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers?.[0]?.recipe)).toBe('clicks');
  const start = await page.evaluate(() => window.__appState.motionLayers[0].start);
  await seek(page, start + 0.9);
  const before = await colourBox(page, VIOLET, 30);
  await seek(page, start + 1.5);
  const lit = await colourBox(page, VIOLET, 30);
  expect(lit.n, 'the clicked item lights up').toBeGreaterThan(before.n + 2000);
  await seek(page, start + 2.3);
  const next = await colourBox(page, VIOLET, 30);
  expect(next.y0, 'the light moves down to the next item').toBeGreaterThan(lit.y0 + 10);
  // Animate this: a red shape becomes a motion part that looks the same.
  await leaveStudio(page);
  // At the top of the frame, clear of the window.
  const shapeAt = start + 0.2;
  const sid = await redShape(page, shapeAt);
  await page.evaluate((x) => window.__shapeLayers.patchShapeLayer(x, 'transform', { y: 12, width: 30, height: 12 }), sid);
  await seek(page, shapeAt + 0.3);
  const was = await colourBox(page, RED);
  expect(was.n).toBeGreaterThan(1000);
  const motionsBefore = await page.evaluate(() => window.__appState.motionLayers.length);
  await page.locator('#animate-this').click();
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers.length), { timeout: 20000 }).toBe(motionsBefore + 1);
  const made = await page.evaluate(() => { const m = window.__appState.motionLayers.at(-1); return { start: m.start, end: m.end, nodes: m.scene.nodes, shapes: window.__appState.shapeLayers.length }; });
  expect(made.shapes, 'the original goes').toBe(0);
  expect(made.nodes).toHaveLength(1);
  expect(made.nodes[0].kind).toBe('media');
  expect(made.nodes[0].media.source).toMatch(/^image:/);
  await seek(page, shapeAt + 0.3);
  await expect.poll(async () => (await colourBox(page, RED)).n, { timeout: 10000 }).toBeGreaterThan(was.n * 0.9);
  const now = await colourBox(page, RED);
  expect(Math.abs(now.x0 - was.x0), 'at the same place').toBeLessThan(4);
  expect(Math.abs(now.w - was.w), 'the same size').toBeLessThan(5);
  expect(Math.abs(now.n - was.n) / was.n, 'the same look').toBeLessThan(0.05);
  // One Undo: the shape is back and the motion gone.
  await leaveStudio(page);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => [window.__appState.shapeLayers.length, window.__appState.motionLayers.length])).toEqual([1, motionsBefore]);
  expect(errors).toEqual([]);
});

async function greyClip() {
  const { execFileSync } = await import('child_process');
  const path = await import('path');
  const os = await import('os');
  const fs = await import('fs');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-icons-')), 'grey.mp4');
  execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x303030:size=360x640:rate=25:duration=6',
    '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '6',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
  return { clip, ffmpegPath, path };
}

test('the export has the window with its lit item and the animated shape', async ({ page }) => {
  test.setTimeout(300000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { clip, ffmpegPath, path } = await greyClip();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(0); });
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="clicks"]').click();
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers?.[0]?.recipe)).toBe('clicks');
  await leaveStudio(page);
  await redShape(page, 0);
  await page.evaluate((id) => window.__shapeLayers.patchShapeLayer(id, 'transform', { y: 12, width: 20, height: 10 }), await page.evaluate(() => window.__appState.shapeLayers[0].id));
  await seek(page, 0.5);
  await page.locator('#animate-this').click();
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers.length), { timeout: 20000 }).toBe(2);
  await leaveStudio(page);
  await expect(page.locator('#btn-toolbar-export')).toBeVisible();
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
  const { execFileSync } = await import('child_process');
  const file = path.join('backend', 'output', path.basename(body.renderedVideoPath.split('?')[0]));
  const W = 270; const H = 480;
  const count = (t, test) => {
    const raw = execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    let n = 0; let y0 = H;
    for (let p = 0; p < W * H; p++) if (test(raw[p * 3], raw[p * 3 + 1], raw[p * 3 + 2])) { n++; y0 = Math.min(y0, Math.floor(p / W)); }
    return { n, y0 };
  };
  const violet = (r, g, b) => b > 200 && r > 90 && r < 160 && g < 120;
  const red = (r, g, b) => r > 200 && g < 80 && b < 80;
  const early = count(0.9, violet);
  const lit = count(1.6, violet);
  expect(lit.n, 'an item is lit in the export').toBeGreaterThan(early.n + 300);
  expect(count(1.6, red).n, 'the animated shape is in the export').toBeGreaterThan(200);
  expect(errors).toEqual([]);
});
