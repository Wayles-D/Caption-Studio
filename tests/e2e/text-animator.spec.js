// THE TEXT ANIMATOR (V2.9.62), in the real editor: a text part in a motion
// gets "Letters and words": turned on at the playhead, the letters come in one
// after another on the video (counted on the objects canvas), the settings
// change it as one Undo each, word by word and going out work, everything is
// kept after a reload; and a real export draws the letters arriving in turn.
// The maths and the pixels per style and order: backend/test_text_animator.js.
import { test, expect } from '@playwright/test';

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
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
const textPart = (page) => page.evaluate(() => window.__appState.motionLayers[0].scene.nodes.find((n) => n.kind === 'text'));
/** Drawn pixels on the objects canvas, left half and right half (the text is all that is on it). */
const drawn = (page) => page.evaluate(() => {
  const cv = document.getElementById('text-elements-canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let left = 0; let right = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200) continue;
    if (((i >> 2) % cv.width) < cv.width / 2) left++; else right++;
  }
  return { left, right, all: left + right };
});
const fill = async (page, sel, v) => { await page.locator(sel).fill(String(v)); await page.locator(sel).press('Enter'); };

test('letters come in one after another, word by word, going out, one Undo each, kept after a reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="text"]').click();
  await fill(page, '#motion-part-words', 'HELLO THERE');
  const start = await page.evaluate(() => window.__appState.motionLayers[0].start);
  await seek(page, start + 0.5);
  const whole = await drawn(page);
  expect(whole.left).toBeGreaterThan(300);
  expect(whole.right).toBeGreaterThan(300);

  // Coming in, from the playhead (0.5 s into the motion).
  const card = page.locator('#motion-part-text-anim');
  await expect(card).toBeVisible();
  await page.locator('#motion-text-anim-in-on').click();
  await expect.poll(async () => (await textPart(page)).textAnim?.in?.start).toBe(0.5);
  expect((await textPart(page)).textAnim.in.style).toBe('rise');
  // A clear pace to see: each letter 0.3 s, the next 0.15 s after.
  await fill(page, '#motion-text-anim-in-each', 0.3);
  await fill(page, '#motion-text-anim-in-gap', 0.15);
  await expect.poll(async () => (await textPart(page)).textAnim.in.gap).toBe(0.15);
  await page.locator('#motion-text-anim-in-style-fade').click();
  await expect(page.locator('#motion-text-anim-in-summary')).toHaveText('From 0.5 s to 2.15 s.');

  await seek(page, start + 0.3);
  expect((await drawn(page)).all, 'nothing before it starts').toBe(0);
  await seek(page, start + 1.0);
  const early = await drawn(page);
  expect(early.left, 'the first letters are in').toBeGreaterThan(100);
  expect(early.right, 'the last ones are not yet').toBe(0);
  await seek(page, start + 2.4);
  const settled = await drawn(page);
  expect(Math.abs(settled.all - whole.all), 'then the whole text, as before').toBeLessThan(whole.all * 0.02);

  // Last to first: now the right side comes first.
  await page.locator('#motion-text-anim-in-order').selectOption('end');
  await seek(page, start + 1.0);
  const reversed = await drawn(page);
  expect(reversed.right).toBeGreaterThan(100);
  expect(reversed.left).toBe(0);
  // One Undo takes back only that.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await textPart(page)).textAnim.in.order).toBe('start');
  expect((await textPart(page)).textAnim.in.style).toBe('fade');

  // Word by word: the gap that suits words.
  await page.locator('#motion-text-anim-by-word').click();
  await expect.poll(async () => (await textPart(page)).textAnim.in.by).toBe('word');
  expect((await textPart(page)).textAnim.in.gap).toBe(0.15);
  await page.locator('#motion-text-anim-in-style-type').click();
  await fill(page, '#motion-text-anim-in-gap', 1);
  await seek(page, start + 0.7);
  const oneWord = await drawn(page);
  expect(oneWord.left).toBeGreaterThan(100);
  expect(oneWord.right, 'the second word waits').toBeLessThan(oneWord.left * 0.15);

  // Going out: ends with the motion.
  await page.locator('#motion-text-anim-out-on').click();
  const after = await textPart(page);
  const length = await page.evaluate(() => { const l = window.__appState.motionLayers[0]; return l.end - l.start; });
  expect(after.textAnim.out.by).toBe('word');
  expect(after.textAnim.out.style).toBe('fade');
  expect(after.textAnim.out.start).toBeGreaterThan(1.5);
  expect(after.textAnim.out.start).toBeLessThan(length);
  await seek(page, start + length - 0.05);
  expect((await drawn(page)).all, 'gone by the end').toBeLessThan(whole.all * 0.05);

  // Kept after a reload.
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForFunction(() => window.__appState?.motionLayers?.length > 0);
  const kept = await textPart(page);
  expect(kept.textAnim.in).toMatchObject({ by: 'word', style: 'type', gap: 1 });
  expect(kept.textAnim.out.style).toBe('fade');
  expect(errors).toEqual([]);
});

test('the exported file has the letters arriving in turn', async ({ page }) => {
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
    const ed = await import('/shared/motionStudio/edit.js');
    const layer = ml.addBlankMotion({ start: 0 });
    const id = (layer?.id) || window.__appState.motionLayers[0].id;
    ml.editMotionScene(id, (s) => {
      const { scene, id: nid } = ed.addNode(s, { kind: 'text' });
      let next = ed.setValue(scene, nid, 'text.content', 'HELLO THERE', 0);
      next = ed.setTextAnim(next, nid, 'in', { style: 'fade', order: 'start', start: 1, each: 0.2, gap: 0.2 });
      return next;
    });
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
  /** Bright pixels in the left and right half of the frame at t. */
  const halves = (t) => {
    const raw = execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=180:320', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
    let left = 0; let right = 0;
    for (let i = 0; i < raw.length; i += 1) if (raw[i] > 128) { if (i % 180 < 90) left++; else right++; }
    return { left, right };
  };
  const before = halves(0.6); const early = halves(1.9); const done = halves(4);
  expect(before.left + before.right, 'nothing before 1 s').toBe(0);
  expect(early.left, 'first letters in by 1.9 s').toBeGreaterThan(20);
  expect(early.right, 'last letters not yet').toBeLessThan(early.left * 0.2);
  expect(done.right, 'all in by 4 s').toBeGreaterThan(20);
  expect(Math.abs(done.left - done.right) / (done.left + done.right)).toBeLessThan(0.4);
});
