/** REAL 3D (V2.9.121): added in a tap, changed, made from flat words, ready-made ones, on a phone, and the same in the exported file. */
import { test, expect } from '@playwright/test';

async function start(page, size = { width: 1440, height: 1000 }) {
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
  await page.locator('#timeline-add-motion-btn').click();
}
const node = (page) => page.evaluate(() => window.__appState.motionLayers[0].scene?.nodes.find((n) => n.kind === 'solid'));
/** How much is drawn over the video, and a mark of how it looks. */
const drawn = (page) => page.evaluate(() => { const c = document.getElementById('text-elements-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; let sum = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { n += 1; sum = (sum * 31 + d[i] + d[i + 1] * 3 + i) % 1e9; } return { n: n / (d.length / 4), sum }; });

test('add 3D words, change them, undo; flat words made 3D', async ({ page }) => {
  test.setTimeout(90000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await page.locator('[data-motion-recipe="blank"]').click();
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-solid="text"]').click();
  await expect(page.locator('#motion-part-solid')).toBeVisible();
  await expect.poll(async () => (await drawn(page)).n, { timeout: 20000 }).toBeGreaterThan(0.02);
  const first = await drawn(page);
  await page.locator('[data-solid="look-metal"]').click();
  await expect.poll(async () => (await node(page)).solid.look).toBe('metal');
  await expect.poll(async () => (await drawn(page)).sum, { timeout: 15000 }).not.toBe(first.sum);
  await page.locator('[data-solid="enter-stand"]').click();
  await expect.poll(async () => (await node(page)).solid.enter).toBe('stand');
  await page.locator('[data-solid="stay-swing"]').click();
  await expect(page.locator('#motion-solid-sway')).toBeVisible();
  await page.locator('#motion-solid-words').fill('WOW'); await page.locator('#motion-solid-words').blur();
  await expect.poll(async () => (await node(page)).solid.content).toBe('WOW');
  await page.locator('#motion-solid-turn').fill('40');
  await expect.poll(async () => (await node(page)).solid.turn).toBe(40);
  await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z');
  await expect.poll(async () => (await node(page)).solid.turn).toBe(-24);
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="text"]').click();
  await page.locator('#motion-make-solid').click();
  await expect.poll(() => page.evaluate(() => window.__appState.motionLayers[0].scene.nodes.map((n) => n.kind))).toEqual(['solid', 'solid']);
  expect(errors).toEqual([]);
});

test('a ready-made one plays, and opens as parts', async ({ page }) => {
  test.setTimeout(90000);
  await start(page);
  await page.locator('[data-motion-recipe="phone3d"]').click();
  await page.evaluate(() => window.__timelineClock.seekTimeline(window.__appState.motionLayers[0].start + 2.5));
  await expect.poll(async () => (await drawn(page)).n, { timeout: 20000 }).toBeGreaterThan(0.03);
  await page.locator('#motion-edit-parts').click();
  await expect.poll(async () => (await node(page))?.solid.type).toBe('phone');
});

test('on a phone the card fits', async ({ page }) => {
  test.setTimeout(90000);
  await start(page);
  await page.locator('[data-motion-recipe="blank"]').click();
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-solid="shape"]').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.locator('#motion-solid-shape-heart').click();
  await expect.poll(async () => (await node(page)).solid.shape).toBe('heart');
  for (const id of ['', '-stand', '-moves']) expect(await page.evaluate((q) => { const c = document.getElementById(`motion-part-solid${q}`); return c.scrollWidth - c.clientWidth; }, id)).toBeLessThanOrEqual(1);
});

test('the exported file shows what the preview shows', async ({ page }) => {
  test.setTimeout(240000);
  const { execFileSync } = await import('child_process'); const path = await import('path'); const os = await import('os'); const fs = await import('fs');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-solid-')), 'grey.mp4');
  execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x808080:size=360x640:rate=25:duration=2', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(async () => {
    const ml = await import('/src/js/components/motionLayers.js'); const { normalizeScene } = await import('/shared/motionStudio/scene.js');
    const id = ml.addBlankMotion({ start: 0 })?.id || window.__appState.motionLayers[0].id;
    ml.editMotionScene(id, (s) => normalizeScene({ ...s, nodes: [
      { id: 'w', name: 'W', kind: 'solid', transform: { x: 540, y: 520 }, solid: { content: 'WOW', size: 330, color: '#FFFFFF', side: '#D01010', enter: 'spin', enterTime: 0.8, stay: 'swing', pace: 4 } },
      { id: 'd', name: 'D', kind: 'solid', transform: { x: 540, y: 1350, opacity: 0.6 }, solid: { type: 'shape', shape: 'donut', size: 520, color: '#1040F0', turn: 30 } }] }));
  });
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/upload/regenerate'), { timeout: 220000 }),
    (async () => { await page.locator('#btn-toolbar-export').click(); const go = page.locator('#export-dialog-go'); if (await go.isVisible({ timeout: 1500 }).catch(() => false)) await go.click(); })()
  ]);
  const body = await response.json(); expect(body.success, JSON.stringify(body)).toBe(true);
  const file = path.join('backend', 'output', path.basename(body.renderedVideoPath.split('?')[0]));
  for (const t of [0.4, 1, 1.72]) {
    const made = execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=180:320:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    await page.evaluate((x) => window.__timelineClock.seekTimeline(x), t); await page.waitForTimeout(700);
    const shown = await page.evaluate(() => { const o = document.createElement('canvas'); o.width = 180; o.height = 320; const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.fillStyle = '#808080'; x.fillRect(0, 0, 180, 320); x.drawImage(document.getElementById('text-elements-canvas'), 0, 0, 180, 320); return [...x.getImageData(0, 0, 180, 320).data]; });
    let off = 0; let far = 0; let there = 0;
    for (let i = 0; i < 180 * 320; i++) { const d = Math.max(...[0, 1, 2].map((c) => Math.abs(made[i * 3 + c] - shown[i * 4 + c]))); off += d; if (d > 60) far += 1; if (Math.abs(shown[i * 4] - 128) > 30) there += 1; }
    expect(there, `something is there at ${t}`).toBeGreaterThan(1500);
    expect(off / (180 * 320), `how far off at ${t}`).toBeLessThan(4);
    expect(far / there, `places plainly different at ${t}`).toBeLessThan(0.03);
  }
});
