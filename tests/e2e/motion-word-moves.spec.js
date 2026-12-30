/** MOVE A WORD (V2.9.120): tap a word, tap what it does; timed to the voice; the same in the exported file. */
import { test, expect } from '@playwright/test';

async function start(page, size = { width: 1440, height: 1000 }) {
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="text"]').click();
}
const layer = (page) => page.evaluate(() => window.__appState.motionLayers[0]);
const moves = async (page) => (await layer(page)).scene.nodes.find((n) => n.kind === 'text').wordMoves;
const type = async (page, id, v) => { await page.locator(id).fill(String(v)); await page.locator(id).press('Enter'); };
/** How far the drawn words reach, in preview pixels. */
const reach = (page) => page.evaluate(() => { const c = document.getElementById('text-elements-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let a = 1e9; let b = -1; for (let i = 3; i < d.length; i += 4) if (d[i] > 100) { const x = ((i - 3) / 4) % c.width; a = Math.min(a, x); b = Math.max(b, x); } return b - a; });

test('tap a word, tap a move: it is set, plays, changes and comes off', async ({ page }) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));

  await start(page);
  await type(page, '#motion-part-words', 'the long part');

  await page.locator('[data-move-word="long"]').click();
  await page.locator('[data-word-move="stretch"]').click();
  await expect(page.locator('[data-word-move="stretch"]')).toHaveAttribute('aria-pressed', 'true');
  const [first] = await moves(page);
  expect(first).toMatchObject({ words: 'long', kind: 'stretch' });
  expect(first.times).toBeGreaterThanOrEqual(3);
  await type(page, '#motion-word-move-times', 4);
  await expect.poll(async () => (await moves(page))[0].times).toBe(4);
  if (first.said) await page.locator('#motion-word-move-said-off').click();
  await expect.poll(async () => !!(await moves(page))[0].said).toBe(false);
  await type(page, '#motion-word-move-start', 0.5);
  const start0 = (await layer(page)).start;
  await page.evaluate((t) => window.__timelineClock.seekTimeline(t), start0 + 0.3);
  await page.waitForTimeout(300); const before = await reach(page);
  await page.evaluate((t) => window.__timelineClock.seekTimeline(t), start0 + 2);
  await expect.poll(() => reach(page)).toBeGreaterThan(before * 1.1);
  await page.locator('[data-word-move="turn"]').click();
  await type(page, '#motion-word-move-to', 'short');
  await expect.poll(async () => await moves(page)).toMatchObject([{ kind: 'turn', to: 'short', start: 0.5 }]);
  await page.locator('[data-move-word="*"]').click();
  await page.locator('[data-word-move="wave"]').click();
  await expect.poll(async () => (await moves(page)).length).toBe(2);
  await page.locator('[data-word-move="wave"]').click();
  await expect.poll(async () => (await moves(page)).length).toBe(1);
  await type(page, '#motion-part-words', 'the tall part');
  await expect(page.locator('[data-lost-move="long"]')).toBeVisible();
  await page.locator('[data-lost-move="long"] button').click();
  await expect.poll(async () => await moves(page)).toBeUndefined();
  expect(errors).toEqual([]);
});

test('with a voice: one tap waits for the word, and the words come in as they are said', async ({ page }) => {
  test.setTimeout(60000);
  await start(page);
  await page.evaluate(async () => {
    const { updateState } = await import('/src/js/state.js');
    const at = window.__appState.motionLayers[0].start;
    updateState({ words: [['the', 0.4], ['long', 1], ['part', 1.8]].map(([word, t]) => ({ word, start: at + t, end: at + t + 0.4 })) }, { recordHistory: false });
  });
  await type(page, '#motion-part-words', 'the long part');
  await page.locator('[data-move-word="long"]').click();
  await page.locator('[data-word-move="slice"]').click();
  await expect.poll(async () => (await moves(page))[0].said).toBe(true);
  expect((await layer(page)).follow).toBe(true);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => { const l = await layer(page); return [l.follow, l.scene.nodes.find((n) => n.kind === 'text').wordMoves]; }).toEqual([undefined, undefined]);
  await page.locator('#motion-words-with-voice-on').click();
  await expect.poll(async () => { const l = await layer(page); return [l.follow, l.heard?.length]; }).toEqual([true, 3]);
  const times = await page.evaluate(async () => { const { motionLayerScene } = await import('/shared/motionLayer.js'); return motionLayerScene(window.__appState.motionLayers[0], {}).nodes.find((n) => n.kind === 'text').textAnim.in.at; });
  [0.3, 0.9, 1.7].forEach((t, i) => expect(Math.abs(times[i] - t)).toBeLessThan(0.02));
});

test('on a phone the card fits', async ({ page }) => {
  test.setTimeout(60000);
  await start(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.locator('[data-word-move="float"]').click();
  await expect(page.locator('#motion-word-move-settings')).toBeVisible();
  const over = await page.evaluate(() => { const c = document.getElementById('motion-part-word-moves'); return c.scrollWidth - c.clientWidth; });
  expect(over).toBeLessThanOrEqual(1);
});

test('the exported file does what the preview does', async ({ page }) => {
  test.setTimeout(240000);
  const { execFileSync } = await import('child_process'); const path = await import('path'); const os = await import('os'); const fs = await import('fs');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-moves-')), 'black.mp4');
  execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:size=360x640:rate=25:duration=3', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(async () => {
    const ml = await import('/src/js/components/motionLayers.js'); const { normalizeScene } = await import('/shared/motionStudio/scene.js');
    const id = ml.addBlankMotion({ start: 0 })?.id || window.__appState.motionLayers[0].id;
    const line = (n, y, color, move) => ({ id: n, name: n, kind: 'text', transform: { x: 540, y: 1920 * y }, text: { content: 'so long', size: 110, color }, wordMoves: [{ words: 'long', start: 0.5, each: 0.8, ...move }] });
    ml.editMotionScene(id, (s) => normalizeScene({ ...s, nodes: [line('a', 0.25, '#FF0000', { kind: 'stretch', times: 5 }), line('b', 0.5, '#00FF00', { kind: 'turn', to: 'short' }), line('c', 0.75, '#0000FF', { kind: 'slice', stay: true })] }));
  });
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/upload/regenerate'), { timeout: 220000 }),
    (async () => { await page.locator('#btn-toolbar-export').click(); const go = page.locator('#export-dialog-go'); if (await go.isVisible({ timeout: 1500 }).catch(() => false)) await go.click(); })()
  ]);
  const body = await response.json(); expect(body.success).toBe(true);
  const file = path.join('backend', 'output', path.basename(body.renderedVideoPath.split('?')[0]));
  const COLOURS = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255] };
  const boxes = (data, step) => Object.fromEntries(Object.entries(COLOURS).map(([name, c]) => { let a = 1e9; let b = -1; for (let i = 0; i < data.length; i += step) if (Math.abs(data[i] - c[0]) + Math.abs(data[i + 1] - c[1]) + Math.abs(data[i + 2] - c[2]) < 150) { const x = (i / step) % 360; a = Math.min(a, x); b = Math.max(b, x); } return [name, [a, b]]; }));
  for (const t of [0.3, 0.9, 2]) {
    const made = boxes(execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=360:640', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']), 3);
    await page.evaluate((x) => window.__timelineClock.seekTimeline(x), t); await page.waitForTimeout(400);
    const shown = boxes(await page.evaluate(() => { const o = document.createElement('canvas'); o.width = 360; o.height = 640; const x = o.getContext('2d'); x.fillRect(0, 0, 360, 640); x.drawImage(document.getElementById('text-elements-canvas'), 0, 0, 360, 640); return [...x.getImageData(0, 0, 360, 640).data]; }), 4);
    Object.keys(COLOURS).forEach((n) => made[n].forEach((v, i) => expect(Math.abs(v - shown[n][i]), `${n} at ${t}: ${made[n]} vs ${shown[n]}`).toBeLessThanOrEqual(t === 0.9 ? 12 : 5)));
  }
});
