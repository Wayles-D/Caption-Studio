// MOTION BLUR AND COLOUR INSIDE SCENES (V2.9.64), in the real editor: a part
// moving fast gets motion blur from its card (a wider, softer streak on the
// video; sharp again when it stands still; Extra blurs more; one Undo each;
// kept after a reload); the video shown inside a motion wears the video's
// colour grade in the preview; and a real export with both, measured in the
// file. The maths and pixels: backend/test_motion_blur_colour.js.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const VIOLET = [0x7C, 0x5C, 0xFF];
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
const nodeOf = (page, kind) => page.evaluate((k) => window.__appState.motionLayers[0].scene.nodes.find((n) => n.kind === k), kind);
/** The violet part on the objects canvas: columns it touches at all, and solid violet pixels. */
const streak = (page) => page.evaluate((c) => {
  const cv = document.getElementById('text-elements-canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const cols = new Set(); let solid = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 12) continue;
    // Its hue whatever its strength (premultiplied away by the canvas read): blue well above green.
    if (!(d[i + 2] > d[i + 1] + 40 && d[i] > d[i + 1])) continue;
    cols.add((i >> 2) % cv.width);
    if (d[i + 3] > 240 && Math.abs(d[i] - c[0]) < 30 && Math.abs(d[i + 2] - c[2]) < 30) solid++;
  }
  return { cols: cols.size, solid, width: cv.width };
}, VIOLET);
const fill = async (page, sel, v) => { await page.locator(sel).fill(String(v)); await page.locator(sel).press('Enter'); };

async function blankMotion(page) {
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
}
async function addPart(page, kind) {
  await page.locator('#motion-add-part').click();
  await page.locator(`[data-add-part="${kind}"]`).click();
  await expect(page.locator('#motion-part')).toBeVisible();
}
/** The selected part crosses the frame in `length` seconds from t0 (scene x 100 → 980). */
async function crossFast(page, t0, length) {
  await seek(page, t0);
  await fill(page, '#motion-part-transform-x', 100);
  await page.locator('#motion-part [data-key-path="transform.x"]').click();
  await seek(page, t0 + length);
  await fill(page, '#motion-part-transform-x', 980);
}

test('motion blur: a streak while it moves, sharp when still, Extra blurs more, one Undo each, kept after a reload', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
  await blankMotion(page);
  await addPart(page, 'ellipse');
  const start = await page.evaluate(() => window.__appState.motionLayers[0].start);
  await crossFast(page, start + 0.5, 0.5);
  await expect.poll(async () => (await nodeOf(page, 'shape')).transform.x.k?.length).toBe(2);
  const mid = start + 0.75; const after = start + 1.5;
  await seek(page, mid);
  const sharp = await streak(page);
  await seek(page, after);
  const stillSharp = await streak(page);
  expect(sharp.cols).toBeGreaterThan(20);

  await expect(page.locator('#motion-part-blur')).toBeVisible();
  await page.locator('#motion-blur-on').click();
  await expect.poll(async () => (await nodeOf(page, 'shape')).motionBlur).toEqual({ shutter: 180, samples: 32 });
  await expect(page.locator('#motion-blur-amount-normal')).toHaveAttribute('aria-checked', 'true');
  await seek(page, mid);
  const normal = await streak(page);
  expect(normal.cols, 'a streak: wider').toBeGreaterThan(sharp.cols * 1.15);
  expect(normal.solid, 'and softer').toBeLessThan(sharp.solid);
  await seek(page, after);
  const still = await streak(page);
  expect(still.cols, 'standing still it stays sharp').toBe(stillSharp.cols);
  expect(still.solid).toBe(stillSharp.solid);

  await page.locator('#motion-blur-amount-extra').click();
  await expect.poll(async () => (await nodeOf(page, 'shape')).motionBlur.shutter).toBe(720);
  await seek(page, mid);
  const extra = await streak(page);
  expect(extra.cols, 'Extra blurs more').toBeGreaterThan(normal.cols * 1.15);
  await page.locator('#motion-blur-quality-quick').click();
  await expect.poll(async () => (await nodeOf(page, 'shape')).motionBlur.samples).toBe(8);

  // One Undo each.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await nodeOf(page, 'shape')).motionBlur.samples).toBe(32);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await nodeOf(page, 'shape')).motionBlur.shutter).toBe(180);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await nodeOf(page, 'shape')).motionBlur.shutter).toBe(720);

  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForFunction(() => window.__appState?.motionLayers?.length > 0);
  expect((await nodeOf(page, 'shape')).motionBlur).toEqual({ shutter: 720, samples: 32 });
  expect(errors).toEqual([]);
});

/** A 6 s clip of plain light grey, with silence. */
async function greyClip() {
  const { execFileSync } = await import('child_process');
  const path = await import('path');
  const os = await import('os');
  const fs = await import('fs');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-grey-')), 'grey.mp4');
  execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xB4B4B4:size=360x640:rate=25:duration=6',
    '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '6',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
  return { clip, ffmpegPath, path };
}

test('the video inside a motion wears the grade in the preview and the export; motion blur in the export', async ({ page }) => {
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

  // The video inside the motion, in the middle.
  await blankMotion(page);
  await addPart(page, 'media');
  const layer = await page.evaluate(() => { const l = window.__appState.motionLayers[0]; return { start: l.start, end: l.end }; });
  /** Warmth (red minus blue) of the motion's video at the middle of the objects canvas. */
  const insideWarmth = () => page.evaluate(() => {
    const cv = document.getElementById('text-elements-canvas');
    const d = cv.getContext('2d').getImageData(Math.floor(cv.width / 2) - 4, Math.floor(cv.height / 2) - 4, 8, 8).data;
    let w = 0; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { w += d[i] - d[i + 2]; n++; }
    return n ? w / n : null;
  });
  await seek(page, layer.start + 0.5);
  const before = await insideWarmth();
  expect(before, 'the video is drawn in the motion').not.toBeNull();
  expect(Math.abs(before)).toBeLessThan(8);

  // A warm grade on the video.
  await page.locator('#motion-studio-back').click({ timeout: 3000 }).catch(() => {});
  await showTool(page, 'Colour');
  await expect(page.locator('#color-grade-panel')).toBeVisible();
  await page.locator('#color-grade-temperature').evaluate((el) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, '80'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect.poll(() => page.evaluate(() => window.__appState.videoTransform?.grade?.basic?.temperature)).toBe(80);
  await seek(page, layer.start + 0.6);
  await expect.poll(insideWarmth, { message: 'the video inside the motion is warm too' }).toBeGreaterThan(15);

  // A fast part with Extra motion blur, in the same motion.
  await page.evaluate(async () => { const m = await import('/src/js/motionStudioRoute.js'); m.openMotionStudio(window.__appState.motionLayers[0].id); });
  await addPart(page, 'ellipse');
  await crossFast(page, layer.start + 1, 0.5);
  await page.locator('#motion-blur-on').click();
  await page.locator('#motion-blur-amount-extra').click();
  await expect.poll(async () => (await nodeOf(page, 'shape'))?.motionBlur?.shutter).toBe(720);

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
  const W = 180; const H = 320;
  const frame = (t) => execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  const warmthAt = (raw, x, y) => { const i = (y * W + x) * 3; return raw[i] - raw[i + 2]; };
  // Before the fast part comes in: the middle is the motion's video, the corner the main video.
  const still = frame(layer.start + 0.6);
  const inside = warmthAt(still, W / 2, H / 2); const outside = warmthAt(still, 6, 6);
  expect(outside, 'the main video is warm in the export').toBeGreaterThan(15);
  expect(inside, 'the video inside the motion is graded the same').toBeGreaterThan(outside - 8);
  /** Columns the violet part touches along its row. */
  const violetCols = (raw) => {
    const cols = new Set();
    for (let p = 0; p < W * H; p += 1) { const i = p * 3; if (raw[i + 2] > raw[i + 1] + 45 && raw[i] > raw[i + 1] + 10) cols.add(p % W); }
    return cols.size;
  };
  const moving = violetCols(frame(layer.start + 1.25));
  const stopped = violetCols(frame(layer.start + 2));
  expect(stopped, 'the part is in the export').toBeGreaterThan(5);
  expect(moving, 'and streaks while it moves').toBeGreaterThan(stopped * 1.3);
  expect(errors).toEqual([]);
});
