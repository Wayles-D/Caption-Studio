// COPIES AND MOTION THAT FOLLOWS THE SOUND (V2.9.63), in the real editor:
// a part turned into copies (a circle, then fewer, one Undo each, kept after a
// reload); a part's size made to pulse on the beats of a click track (keys on
// the beats, bigger on the video at a beat), its opacity made to follow the
// loudness, taken off again; and a real export with both, measured in the file.
// The maths and pixels: backend/test_repeat_sound.js.
import { test, expect } from '@playwright/test';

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
const part = (page) => page.evaluate(() => window.__appState.motionLayers[0].scene.nodes.find((n) => n.kind === 'shape'));
/** Violet on the objects canvas: how much, and how much in each quarter round the middle. */
const violet = (page) => page.evaluate((c) => {
  const cv = document.getElementById('text-elements-canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0; const q = { top: 0, right: 0, bottom: 0, left: 0 };
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200 || Math.abs(d[i] - c[0]) > 30 || Math.abs(d[i + 1] - c[1]) > 30 || Math.abs(d[i + 2] - c[2]) > 30) continue;
    n++;
    const p = i >> 2; const x = (p % cv.width) / cv.width - 0.5; const y = ((p / cv.width) | 0) / cv.height - 0.5;
    if (Math.abs(x) * cv.width > Math.abs(y) * cv.height) q[x > 0 ? 'right' : 'left']++; else q[y > 0 ? 'bottom' : 'top']++;
  }
  return { n, ...q };
}, VIOLET);
const fill = async (page, sel, v) => { await page.locator(sel).fill(String(v)); await page.locator(sel).press('Enter'); };

async function circlePart(page) {
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="ellipse"]').click();
  await expect(page.locator('#motion-part')).toBeVisible();
}

test('copies: in a circle, then fewer, one Undo each, kept after a reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
  await circlePart(page);
  await seek(page, 1.5);
  const one = await violet(page);
  expect(one.n).toBeGreaterThan(500);

  await page.locator('#motion-repeat-on').click();
  await expect.poll(async () => (await part(page)).repeat?.count).toBe(5);
  await page.locator('#motion-repeat-layout-circle').click();
  await fill(page, '#motion-repeat-count', 4);
  await fill(page, '#motion-repeat-radius', 300);
  await expect.poll(async () => (await part(page)).repeat.radius).toBe(300);
  await seek(page, 1.5);
  const four = await violet(page);
  expect(four.n / one.n, 'four circles').toBeGreaterThan(3.5);
  expect(four.n / one.n).toBeLessThan(4.5);
  for (const side of ['top', 'right', 'bottom', 'left']) expect(four[side], `one ${side}`).toBeGreaterThan(one.n * 0.7);

  // Fewer: one Undo brings four back.
  await fill(page, '#motion-repeat-count', 2);
  await seek(page, 1.5);
  expect((await violet(page)).n / one.n).toBeLessThan(2.5);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await part(page)).repeat.count).toBe(4);

  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForFunction(() => window.__appState?.motionLayers?.length > 0);
  expect((await part(page)).repeat).toMatchObject({ count: 4, layout: 'circle', radius: 300 });
  expect(errors).toEqual([]);
});

/** A 6 s clip: colour bars, and a click every half second for its sound (120 beats a minute). */
async function clickClip() {
  const { execFileSync } = await import('child_process');
  const path = await import('path');
  const os = await import('os');
  const fs = await import('fs');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-beats-')), 'clicks.mp4');
  execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:size=360x640:rate=25:duration=6',
    '-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t,0.5),0.03),0.8*sin(2*PI*1200*t)*exp(-60*mod(t,0.5)),0)':s=44100:d=6",
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', clip]);
  return { clip, ffmpegPath, path };
}

test('size pulses on the beats, opacity follows the loudness, taken off; and the export has copies and pulses', async ({ page }) => {
  test.setTimeout(300000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { clip, ffmpegPath, path } = await clickClip();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(0); });
  await circlePart(page);
  const layer = await page.evaluate(() => { const l = window.__appState.motionLayers[0]; return { start: l.start, end: l.end }; });

  // Size on the beats.
  await expect(page.locator('#motion-sound-source')).toContainText('Video sound');
  await page.locator('#motion-sound-what-transform\\.scale').click();
  await page.locator('#motion-sound-mode-beats').click();
  await page.locator('#motion-sound-go').click();
  await expect(page.locator('#motion-sound-status')).toContainText('Done: it moves on', { timeout: 60000 });
  const keyed = await part(page);
  const peaks = keyed.transform.scale.k.filter((k) => k.v > 1.05).map((k) => k.t + layer.start);
  expect(peaks.length).toBeGreaterThanOrEqual(8);
  // Every peak sits on a click (every half second), within a frame or two.
  for (const t of peaks) expect(Math.abs(t * 2 - Math.round(t * 2)) / 2, `peak at ${t}`).toBeLessThan(0.05);
  expect(keyed.soundBase['transform.scale']).toBe(1);
  const beat = peaks[2];
  await seek(page, beat);
  const onBeat = await violet(page);
  await seek(page, beat + 0.3);
  const between = await violet(page);
  expect(onBeat.n, 'bigger on the beat').toBeGreaterThan(between.n * 1.3);
  // One Undo takes it off again.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => typeof (await part(page)).transform.scale).toBe('number');
  await page.keyboard.press('Control+y');
  await expect.poll(async () => Array.isArray((await part(page)).transform.scale?.k)).toBe(true);

  // Opacity with the loudness; then taken off.
  await page.locator('#motion-sound-what-transform\\.opacity').click();
  await page.locator('#motion-sound-mode-loudness').click();
  await page.locator('#motion-sound-go').click();
  await expect(page.locator('#motion-sound-status')).toHaveText('Done: it follows how loud the sound is.', { timeout: 60000 });
  expect((await part(page)).transform.opacity.k.length).toBeGreaterThan(5);
  await page.locator('#motion-sound-off-transform-opacity').click();
  await expect.poll(async () => (await part(page)).transform.opacity).toBe(1);
  expect((await part(page)).soundBase).toEqual({ 'transform.scale': 1 });

  // Copies in a circle, then export.
  await page.locator('#motion-repeat-on').click();
  await page.locator('#motion-repeat-layout-circle').click();
  await fill(page, '#motion-repeat-count', 4);
  await expect.poll(async () => (await part(page)).repeat?.count).toBe(4);
  // Back to the editor to export (Motion Studio has no Export button).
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
  /** Violet-ish pixels in the exported frame at t, per quarter round the middle. */
  const frame = (t) => {
    const raw = execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=180:320', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    const q = { n: 0, top: 0, right: 0, bottom: 0, left: 0 };
    for (let i = 0; i < raw.length; i += 3) {
      if (!(raw[i + 2] > 180 && raw[i] > 80 && raw[i] < 170 && raw[i + 1] < 130)) continue;
      q.n++;
      const p = i / 3; const x = (p % 180) / 180 - 0.5; const y = Math.floor(p / 180) / 320 - 0.5;
      if (Math.abs(x) * 180 > Math.abs(y) * 320) q[x > 0 ? 'right' : 'left']++; else q[y > 0 ? 'bottom' : 'top']++;
    }
    return q;
  };
  const exportedBeat = frame(beat);
  const exportedBetween = frame(beat + 0.3);
  for (const side of ['top', 'right', 'bottom', 'left']) expect(exportedBetween[side], `a copy ${side} in the export`).toBeGreaterThan(20);
  expect(exportedBeat.n, 'the export pulses on the beat too').toBeGreaterThan(exportedBetween.n * 1.3);
  expect(errors).toEqual([]);
});
