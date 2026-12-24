// 3D IN MOTION STUDIO (V2.9.65), in the real editor: a part turned sideways
// and pushed back from its card (narrower, its far side shorter, smaller),
// a Camera added from the Add menu (one only, no handles, its own card and
// moves), Push in making everything bigger over time, one Undo each, kept
// after a reload; and a real export where the turned part and the camera
// push show in the file. The maths and pixels: backend/test_motion_3d.js.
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
const nodes = (page) => page.evaluate(() => window.__appState.motionLayers[0].scene.nodes);
/** The violet part on the objects canvas: its box, and the height of its leftmost and rightmost columns. */
const violet = (page) => page.evaluate(() => {
  const cv = document.getElementById('text-elements-canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const isV = (i) => d[i + 3] > 200 && d[i + 2] > 180 && d[i + 1] < 140 && d[i] > 80 && d[i] < 180;
  let x0 = cv.width, x1 = -1, y0 = cv.height, y1 = -1, n = 0;
  for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
    if (!isV((y * cv.width + x) * 4)) continue;
    n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const col = (x) => { let h = 0; for (let y = 0; y < cv.height; y++) if (isV((y * cv.width + x) * 4)) h++; return h; };
  return { n, w: x1 - x0 + 1, h: y1 - y0 + 1, left: n ? col(x0 + 3) : 0, right: n ? col(x1 - 3) : 0 };
});
const fill = async (page, sel, v) => { await page.locator(sel).fill(String(v)); await page.locator(sel).press('Enter'); };

async function squarePart(page) {
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="rect"]').click();
  await expect(page.locator('#motion-part')).toBeVisible();
  // Big enough for its perspective to be measured on a small canvas.
  await fill(page, '#motion-part-transform-scale', 300);
  await expect.poll(async () => (await nodes(page)).find((n) => n.kind === 'shape').transform.scale).toBe(3);
}

test('3D: turned and pushed back from the card; a camera that pushes in; one Undo each; kept after a reload', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
  await squarePart(page);
  const start = await page.evaluate(() => window.__appState.motionLayers[0].start);
  await seek(page, start + 0.2);
  const flat = await violet(page);
  expect(flat.n).toBeGreaterThan(1000);
  expect(Math.abs(flat.left - flat.right)).toBeLessThan(4);

  // Turned sideways.
  await fill(page, '#motion-part-transform-rotateY', 60);
  await expect.poll(async () => (await nodes(page)).find((n) => n.kind === 'shape').transform.rotateY).toBe(60);
  await seek(page, start + 0.2);
  const turned = await violet(page);
  expect(turned.w / flat.w, 'about half as wide').toBeLessThan(0.65);
  expect(turned.w / flat.w).toBeGreaterThan(0.35);
  expect(turned.right, 'its right side swings away: shorter').toBeLessThan(turned.left - 4);

  // Pushed back.
  await fill(page, '#motion-part-transform-z', 1500);
  await seek(page, start + 0.2);
  const back = await violet(page);
  expect(back.h, 'pushed back: smaller').toBeLessThan(turned.h * 0.8);
  // One Undo puts it where it was.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await nodes(page)).find((n) => n.kind === 'shape').transform.z ?? 0).toBe(0);
  await fill(page, '#motion-part-transform-rotateY', 0);

  // A camera.
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="camera"]').click();
  await expect(page.locator('#motion-part')).toContainText('Camera: Camera');
  await expect(page.locator('#motion-part-transform-z')).toBeVisible();
  await expect(page.locator('#motion-part-effects')).toHaveCount(0);
  await expect(page.locator('#motion-part-repeat')).toHaveCount(0);
  // Nothing on the video to grab for a camera.
  await expect(page.locator('#motion-part-overlay .cs-motion-box')).toHaveCount(0);
  // Only one camera a motion.
  await page.locator('#motion-add-part').click();
  await expect(page.locator('[data-add-part="camera"]')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await seek(page, start + 0.2);
  const before = await violet(page);
  await page.locator('[data-preset="cam-push"]').click();
  await expect.poll(async () => (await nodes(page)).find((n) => n.kind === 'camera').transform.z?.k?.length).toBe(2);
  await seek(page, start + 2.8);
  const pushed = await violet(page);
  expect(pushed.w, 'the camera pushed in: the part is bigger').toBeGreaterThan(before.w * 1.25);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => typeof (await nodes(page)).find((n) => n.kind === 'camera').transform.z).not.toBe('object');
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await nodes(page)).find((n) => n.kind === 'camera').transform.z?.k?.length).toBe(2);

  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForFunction(() => window.__appState?.motionLayers?.length > 0);
  const kept = await nodes(page);
  expect(kept.find((n) => n.kind === 'camera')).toMatchObject({ name: 'Camera', camera: { perspective: 50 } });
  expect(errors).toEqual([]);
});

/** A 6 s clip of plain dark grey, with silence. */
async function greyClip() {
  const { execFileSync } = await import('child_process');
  const path = await import('path');
  const os = await import('os');
  const fs = await import('fs');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-3d-')), 'grey.mp4');
  execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x303030:size=360x640:rate=25:duration=6',
    '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '6',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
  return { clip, ffmpegPath, path };
}

test('the export has the turned part in perspective and the camera push', async ({ page }) => {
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
  await squarePart(page);
  const layer = await page.evaluate(() => { const l = window.__appState.motionLayers[0]; return { start: l.start, end: l.end }; });
  await fill(page, '#motion-part-transform-rotateY', 55);
  await expect.poll(async () => (await nodes(page)).find((n) => n.kind === 'shape').transform.rotateY).toBe(55);
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="camera"]').click();
  await seek(page, layer.start + 0.5);
  await page.locator('[data-preset="cam-push"]').click();
  await expect.poll(async () => (await nodes(page)).find((n) => n.kind === 'camera').transform.z?.k?.length).toBe(2);

  const back = page.locator('#motion-studio-back');
  if (await back.isVisible().catch(() => false)) await back.click();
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
  const measure = (t) => {
    const raw = execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    const isV = (p) => raw[p * 3 + 2] > 170 && raw[p * 3 + 1] < 140 && raw[p * 3] > 70;
    let x0 = W, x1 = -1;
    for (let p = 0; p < W * H; p++) if (isV(p)) { const x = p % W; if (x < x0) x0 = x; if (x > x1) x1 = x; }
    const col = (x) => { let h = 0; for (let y = 0; y < H; y++) if (isV(y * W + x)) h++; return h; };
    return { w: x1 - x0 + 1, left: x1 >= 0 ? col(x0 + 2) : 0, right: x1 >= 0 ? col(x1 - 2) : 0 };
  };
  const first = measure(layer.start + 0.3);
  expect(first.w, 'the part is in the export').toBeGreaterThan(10);
  expect(first.right, 'in perspective: its far side shorter').toBeLessThan(first.left - 2);
  const last = measure(layer.start + 3.2);
  expect(last.w, 'the camera pushed in: bigger in the export').toBeGreaterThan(first.w * 1.25);
  expect(errors).toEqual([]);
});
