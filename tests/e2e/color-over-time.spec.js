// COLOUR OVER TIME, PER PART, AND SCOPES (V2.9.60), in the real editor: colour
// keyframes made from the Colour panel flow from one look to the next on
// screen (measured on the graded canvas), step and remove, survive a reload;
// a part coloured on its own keeps it (and both halves keep it after a
// split); the waveform and vectorscope draw the graded frame. The export side
// is measured frame by frame in backend/test_grade_timeline.js.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => document.getElementById('preview-video').pause());
}
async function seek(page, t) {
  await page.evaluate((time) => window.__timelineClock.seekTimeline(time), t);
  await page.waitForTimeout(350);
}
/** How colourful the picture on screen is: the average spread between red, green and blue. */
const colourfulness = (page) => page.evaluate(() => {
  const graded = document.getElementById('state-video').classList.contains('is-graded');
  const src = graded ? document.getElementById('preview-grade-canvas') : document.getElementById('preview-video');
  const c = document.createElement('canvas'); c.width = 64; c.height = 36;
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, 0, 64, 36);
  const d = ctx.getImageData(0, 0, 64, 36).data;
  let spread = 0;
  for (let i = 0; i < d.length; i += 4) spread += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
  return spread / (d.length / 4);
});
const gradeKeys = (page) => page.evaluate(() => (window.__appState.videoTransform?.keyframes || []).filter((k) => k.values?.grade).map((k) => Math.round(k.t * 10) / 10));

test('colour keyframes: the picture flows from one look to the next; step, remove, Undo, reload', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showTool(page, 'Colour');
  await expect(page.locator('#color-grade-time')).toContainText('To make the colour change during the video');

  // As shot at 1 s, black and white at 5 s.
  await seek(page, 1);
  await page.locator('#color-key-add').click();
  await expect(page.locator('#color-key-remove')).toBeVisible();
  await seek(page, 5);
  await expect(page.locator('#color-key-add')).toBeVisible();
  await page.locator('#color-look-mono').click();
  expect(await gradeKeys(page)).toEqual([1, 5]);
  await expect(page.locator('#color-time-hint')).toContainText('2 colour keyframes');

  await expect.poll(() => colourfulness(page)).toBeLessThan(4);
  await seek(page, 1);
  await expect.poll(() => colourfulness(page), { message: 'as shot at the first keyframe' }).toBeGreaterThan(60);
  const shot = await colourfulness(page);
  await seek(page, 3);
  await expect.poll(() => colourfulness(page), { message: 'part way between the two' }).toBeLessThan(shot - 20);
  expect(await colourfulness(page)).toBeGreaterThan(8);
  await seek(page, 8);
  await expect.poll(() => colourfulness(page), { message: 'after the last keyframe it holds' }).toBeLessThan(4);

  // Changing the colour between two keyframes makes a third there, starting from what is seen.
  await seek(page, 3);
  await page.locator('#color-grade-exposure').evaluate((el) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, '20'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(await gradeKeys(page)).toEqual([1, 3, 5]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => gradeKeys(page)).toEqual([1, 5]);

  // Step between them.
  await page.locator('#color-key-prev').click();
  await expect.poll(() => page.evaluate(() => Math.round(window.__timelineClock.getTimelineTime() * 10) / 10)).toBe(1);
  await page.locator('#color-key-next').click();
  await expect.poll(() => page.evaluate(() => Math.round(window.__timelineClock.getTimelineTime() * 10) / 10)).toBe(5);

  // Kept with the project.
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  expect(await gradeKeys(page)).toEqual([1, 5]);
  await page.evaluate(() => document.getElementById('preview-video').pause());
  await seek(page, 6);
  await expect.poll(() => colourfulness(page)).toBeLessThan(4);

  // Remove all asks first; the colour at the playhead stays on the whole video.
  await showTool(page, 'Colour');
  await page.locator('#color-key-clear').click();
  await expect(page.locator('#color-key-clear-dialog')).toContainText('Remove every colour keyframe?');
  await page.locator('#color-key-clear-dialog-confirm').click();
  expect(await gradeKeys(page)).toEqual([]);
  expect(await page.evaluate(() => window.__appState.videoTransform.grade?.look)).toBe('mono');
  await seek(page, 1);
  await expect.poll(() => colourfulness(page)).toBeLessThan(4);
  expect(errors).toEqual([]);
});

test('a part coloured on its own keeps it; a split keeps it on both halves; back to the whole video', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showTool(page, 'Colour');
  // No parts yet: no part choice.
  await expect(page.locator('#color-scope-part')).toHaveCount(0);
  const { right } = await page.evaluate(() => { const r = window.__videoEditing.splitVideoAt(4); return { right: r.rightId }; });
  await expect(page.locator('#color-parts-hint')).toContainText('select it on the timeline');
  await page.evaluate((id) => window.__updateState({ selectedVideoSegmentId: id }), right);
  await expect(page.locator('#color-scope-whole')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#color-scope-part').click();
  await expect(page.locator('#color-part-hint')).toContainText('this part only');
  await page.locator('#color-look-mono').click();
  expect(await page.evaluate((id) => window.__appState.videoTransform.gradeParts?.[id]?.look, right)).toBe('mono');
  expect(await page.evaluate(() => window.__appState.videoTransform.grade || null)).toBe(null);

  await seek(page, 6);
  await expect.poll(() => colourfulness(page)).toBeLessThan(4);
  await seek(page, 2);
  await expect.poll(() => colourfulness(page), { message: 'the rest keeps its colour' }).toBeGreaterThan(60);

  // Split the coloured part: both halves keep it.
  const halves = await page.evaluate(() => window.__videoEditing.splitVideoAt(7));
  expect(await page.evaluate(({ leftId, rightId }) => [leftId, rightId].map((id) => window.__appState.videoTransform.gradeParts?.[id]?.look), halves)).toEqual(['mono', 'mono']);
  await seek(page, 8);
  await expect.poll(() => colourfulness(page)).toBeLessThan(4);

  // Selected again: it opens on its own colour; back to the whole video.
  await page.evaluate((id) => window.__updateState({ selectedVideoSegmentId: id }), halves.leftId);
  await expect(page.locator('#color-scope-part')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#color-part-clear').click();
  expect(await page.evaluate((id) => !!window.__appState.videoTransform.gradeParts?.[id], halves.leftId)).toBe(false);
  await seek(page, 5);
  await expect.poll(() => colourfulness(page)).toBeGreaterThan(60);
  await expect(page.locator('#color-scope-whole')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate((id) => !!window.__appState.videoTransform.gradeParts?.[id], halves.leftId)).toBe(true);
  expect(errors).toEqual([]);
});

test('the waveform and vectorscope draw the graded frame, with a plain sentence each', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await seek(page, 2);
  await showTool(page, 'Colour');
  await expect(page.locator('#color-grade-scope')).toBeVisible();
  await page.locator('#color-scope-waveform').click();
  await expect(page.locator('#color-grade-waveform img')).toBeVisible();
  await expect(page.locator('#color-scope-hint')).toContainText('Brightness across the picture');
  await page.locator('#color-scope-vectorscope').click();
  const vector = page.locator('#color-grade-vectorscope img');
  await expect(vector).toBeVisible();
  const colourful = await vector.getAttribute('src');
  // Black and white: every point at the centre, so the picture changes.
  await page.locator('#color-look-mono').click();
  await expect.poll(() => vector.getAttribute('src')).not.toBe(colourful);
  await expect(page.locator('#color-scope-hint')).toContainText('Skin of every shade');
  // The choice is remembered.
  await page.reload();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await showTool(page, 'Colour');
  await expect(page.locator('#color-scope-vectorscope')).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

// A REAL EXPORT (needs the backend: `node server.js` in backend/): the file
// flows from as shot to black and white like the preview, and the part from
// 8 s keeps its own colour.
test('the exported file changes colour where the preview does', async ({ page }) => {
  test.setTimeout(300000);
  const { execFileSync } = await import('child_process');
  const path = await import('path');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles('public/demo-video.mp4');
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(async () => {
    const { defaultGrade, normalizeGrade } = await import('/shared/grade.js');
    const r = window.__videoEditing.splitVideoAt(8);
    window.__updateState({ videoTransform: { ...(window.__appState.videoTransform || {}),
      keyframes: [{ t: 1, easing: 'linear', values: { grade: defaultGrade() } }, { t: 5, easing: 'linear', values: { grade: normalizeGrade({ look: 'mono', basic: { saturation: -100 } }) } }],
      gradeParts: { [r.rightId]: normalizeGrade({ basic: { exposure: 30 } }) } } });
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
  expect(body.renderedWithEffects, 'a graded video with no captions uses the full renderer').toBe(true);
  const file = path.join('backend', 'output', path.basename(body.renderedVideoPath.split('?')[0]));
  const colourfulAt = (t) => {
    const rgb = execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=64:36', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    let s = 0;
    for (let i = 0; i < rgb.length; i += 3) s += Math.max(rgb[i], rgb[i + 1], rgb[i + 2]) - Math.min(rgb[i], rgb[i + 1], rgb[i + 2]);
    return s / (rgb.length / 3);
  };
  const [shot, early, middle, late, mono, part] = [0.5, 2, 3, 4, 6, 9].map(colourfulAt);
  expect(shot).toBeGreaterThan(150);
  expect(early).toBeLessThan(shot - 25);
  expect(middle).toBeLessThan(early - 25);
  expect(late).toBeLessThan(middle - 25);
  expect(mono).toBeLessThan(4);
  expect(part, 'the part keeps its own colour').toBeGreaterThan(150);
});
