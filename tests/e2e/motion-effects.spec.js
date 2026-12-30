// PARTICLES, SPECIAL EFFECTS AND BREAKING APART (V2.9.85), in the real
// editor: added and changed with their own buttons (one Undo each), the
// ready-made ones added from the gallery, the same on a phone, how fast a
// playing preview stays, and a real export compared with the preview. The
// drawing itself: backend/test_particles_effects.js. Needs the backend.
import { test, expect } from '@playwright/test';
import path from 'path';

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
const part = async (page, kind) => (await layer(page)).scene.nodes.find((n) => n.kind === kind);
/** How many of the motion canvas's pixels are drawn on. */
const lit = (page) => page.evaluate(() => {
  const c = document.getElementById('text-elements-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++; return n;
});
const undo = async (page) => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); };
const type = async (page, id, v) => { await page.locator(id).fill(String(v)); await page.locator(id).press('Enter'); };
const blank = async (page) => { await page.locator('#timeline-add-motion-btn').click(); await page.locator('[data-motion-recipe="blank"]').click(); };
const add = async (page, what) => { await page.locator('#motion-add-part').click(); await page.locator(`[data-add-part="${what}"]`).click(); };

test('particles by hand: looks, colours, settings, one Undo each', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await demo(page);
  await blank(page);
  await add(page, 'particles');
  await expect(page.locator('#motion-part-particles')).toBeVisible();
  await expect(page.locator('[data-particle-look="confetti"]')).toHaveAttribute('aria-pressed', 'true');
  const start = (await layer(page)).start;
  await seek(page, start + 0.7);
  await expect.poll(() => lit(page)).toBeGreaterThan(300);

  await page.locator('[data-particle-look="snow"]').click();
  await expect.poll(async () => (await part(page, 'particles')).particles.shape).toBe('soft');
  await expect(page.locator('[data-particle-look="snow"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-particle-look="confetti"]')).toHaveAttribute('aria-pressed', 'false');
  await undo(page);
  await expect.poll(async () => (await part(page, 'particles')).particles.shape).toBe('paper');

  await type(page, '#motion-particles-count', 40);
  await expect.poll(async () => (await part(page, 'particles')).particles.count).toBe(40);
  await page.locator('#motion-particles-count').fill('99999');
  await expect(page.locator('#motion-particles-count-error')).toHaveText('Use 500 or less.');
  await page.locator('#motion-particles-count').press('Escape');
  await page.locator('#motion-particles-mode-stream').click();
  await expect.poll(async () => (await part(page, 'particles')).particles).toMatchObject({ mode: 'stream', count: 10 });
  await page.locator('#motion-particles-remove-1').click();
  await expect.poll(async () => (await part(page, 'particles')).particles.colors.length).toBe(4);
  await expect(page.locator('#motion-particles-spin')).toHaveCount(0);
  await page.locator('#motion-particles-more').click();
  await type(page, '#motion-particles-spin', 0);
  await page.locator('#motion-particles-shape-heart').click();
  await expect.poll(async () => (await part(page, 'particles')).particles).toMatchObject({ spin: 0, shape: 'heart' });
  expect(errors).toEqual([]);
});

test('special effects and breaking apart: on, changed, animated, off', async ({ page }) => {
  test.setTimeout(150000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await demo(page);
  await blank(page);
  await add(page, 'text');
  const start = (await layer(page)).start;
  await seek(page, start + 1);
  const plain = await lit(page);

  await page.locator('[data-look="outline"]').click();
  await expect(page.locator('[data-look="outline"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#motion-part-looks-outline')).toHaveValue('14');
  await expect(page.locator('#motion-part-looks-outlineColor')).toBeVisible();
  await expect.poll(() => lit(page)).toBeGreaterThan(plain * 1.2);
  await page.locator('[data-look="glitch"]').click();
  await page.locator('#motion-look-glitch [data-key-path="looks.glitch"]').click();
  await expect.poll(async () => (await part(page, 'text')).looks.glitch.k?.length).toBe(1);
  await page.locator('[data-look="glitch"]').click();
  await expect.poll(async () => Object.keys((await part(page, 'text')).looks)).toEqual(['outline']);
  await undo(page);
  await expect.poll(async () => (await part(page, 'text')).looks.glitch?.k?.length).toBe(1);
  // Every effect puts itself on and takes itself off, with no fault.
  await page.locator('[data-look="glitch"]').click();
  for (const id of ['split', 'liquid', 'ripple', 'pixels', 'dots', 'neon', 'rays', 'grain', 'lines', 'dissolve']) {
    await page.locator(`[data-look="${id}"]`).click();
    await expect(page.locator(`#motion-look-${id}`)).toBeVisible();
    await expect.poll(() => lit(page)).toBeGreaterThan(20);
    await page.locator(`[data-look="${id}"]`).click();
    await expect(page.locator(`#motion-look-${id}`)).toHaveCount(0);
  }

  await page.locator('#motion-shatter-style-squares').click();
  await expect(page.locator('#motion-part-shatter-amount')).toHaveValue('30');
  await page.locator('#motion-shatter-style-none').click();
  await expect.poll(async () => (await part(page, 'text')).shatter).toBeUndefined();
  // One click: whole, then gone.
  await page.locator('[data-preset="shards-out"]').click();
  await expect.poll(async () => (await part(page, 'text')).shatter?.amount.k.length).toBe(2);
  await expect(page.locator('#motion-shatter-style-shards')).toHaveAttribute('aria-checked', 'true');
  await seek(page, start + 0.5);
  expect(await lit(page)).toBeGreaterThan(plain);
  await seek(page, start + 2.6);
  expect(await lit(page)).toBe(0);
  await undo(page);
  await expect.poll(async () => (await part(page, 'text')).shatter).toBeUndefined();
  expect(errors).toEqual([]);
});

test('the ready-made ones: a card shows its effect, words change, it opens as parts', async ({ page }) => {
  test.setTimeout(120000);
  await demo(page);
  await page.locator('#timeline-add-motion-btn').click();
  await expect(page.locator('#motion-effect-scenes [data-motion-recipe]')).toHaveCount(13); // the voice's own are in their gallery (V2.9.132)
  // The neon card is drawn with its effect: pink, not plain words.
  const neon = page.locator('[data-motion-thumb="neonSign"]');
  await neon.scrollIntoViewIfNeeded();
  await expect.poll(() => neon.evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 60 && d[i] > d[i + 1] + 60) n++; return n; }), { timeout: 15000 }).toBeGreaterThan(50);
  await page.locator('[data-motion-recipe="burstWord"]').click();
  await expect.poll(async () => (await layer(page))?.recipe).toBe('burstWord');
  await type(page, '#motion-word', 'WOW');
  await expect.poll(async () => (await layer(page)).params.word).toBe('WOW');
  await page.locator('#motion-edit-parts').click();
  await expect.poll(async () => (await layer(page)).scene?.nodes.map((n) => n.kind)).toEqual(['particles', 'text']);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('particles and effects are reached and nothing goes off the side', async ({ page }) => {
    test.setTimeout(120000);
    await demo(page, { width: 390, height: 844 });
    await page.evaluate(() => document.getElementById('timeline-add-motion-btn').click());
    const card = page.locator('[data-motion-recipe="celebrate"]');
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await expect(page.locator('#motion-editor')).toBeInViewport();
    await type(page, '#motion-word', 'Yes!');
    await expect.poll(async () => (await layer(page)).params.word).toBe('Yes!');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test('the export draws effects as the preview does', async ({ page }) => {
  test.setTimeout(240000);
  const { execFileSync } = await import('child_process');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  const clip = test.info().outputPath('wide.mp4');
  execFileSync(ffmpegPath, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=#103060:s=1280x720:r=30:d=4', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(0); });
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="burstWord"]').click();
  await expect.poll(async () => (await layer(page))?.recipe).toBe('burstWord');
  await page.locator('#motion-edit-parts').click();
  // The words also wear a sticker edge and neon light, so all of it is in one frame.
  await page.evaluate(() => window.__motionLayers.editMotionScene(window.__appState.motionLayers[0].id, (s) => ({ ...s, nodes: s.nodes.map((n) => (n.kind === 'text' ? { ...n, looks: { outline: 14, outlineColor: '#FF0000', split: 10 } } : n)) })));
  const W = 160; const H = 90;
  const start = (await layer(page)).start;
  const times = [start + 1.5, start + 2.5];
  const seen = [];
  for (const at of times) {
    await seek(page, at);
    seen.push(await page.evaluate(([w, h]) => { const s = document.getElementById('text-elements-canvas'); const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#103060'; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, w, h); return Array.from(x.getImageData(0, 0, w, h).data).filter((_, i) => i % 4 < 3); }, [W, H]));
  }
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
  times.forEach((at, n) => {
    const raw = execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    let off = 0; let changed = 0;
    for (let i = 0; i < raw.length; i++) { off += Math.abs(raw[i] - seen[n][i]); changed += Math.abs(raw[i] - [16, 48, 96][i % 3]); }
    expect(changed / raw.length, `the motion is in the exported frame at ${at} s`).toBeGreaterThan(4);
    expect(off / raw.length, `the same picture at ${at} s`).toBeLessThan(6);
  });
});
