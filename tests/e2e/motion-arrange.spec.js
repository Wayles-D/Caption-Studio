/**
 * SEVERAL PARTS, PIECES AND CURVES, by hand (V2.9.118): picking on the video,
 * lining up, spacing, grouping, ready-made pieces, your own, the pointer's
 * click, and shaping speed on the graph. Backend rules: backend/test_motion_arrange.js.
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
const nodes = async (page) => (await scene(page)).nodes;
const picked = (page) => page.evaluate(async () => (await import('/src/js/components/motionLayers.js')).pickedMotionNodes());
const setScene = (page, list) => page.evaluate(async (list) => {
  const ml = await import('/src/js/components/motionLayers.js'); const { normalizeScene } = await import('/shared/motionStudio/scene.js');
  const l = window.__appState.motionLayers[0]; ml.selectMotionNode(null);
  ml.editMotionScene(l.id, (s) => normalizeScene({ ...s, nodes: list.map((n) => ({ kind: 'shape', name: n.id, fill: { color: '#7C5CFF' }, ...n, transform: { x: s.width * n.at[0], y: s.height * n.at[1], ...n.transform }, ...(n.size ? { shape: { type: 'rect', w: n.size[0], h: n.size[1] } } : {}) })) }));
}, list);
/** A place on the video, as a share of the frame. */
const spot = async (page, x, y) => { const b = await page.locator('#motion-part-overlay').boundingBox(); return [b.x + b.width * x, b.y + b.height * y]; };
const press = async (page, x, y, o = {}) => { const p = await spot(page, x, y); if (o.shift) await page.keyboard.down('Shift'); await page.mouse.click(...p); if (o.shift) await page.keyboard.up('Shift'); };
const dragOn = async (page, from, to) => { await page.mouse.move(...await spot(page, ...from)); await page.mouse.down(); await page.mouse.move(...await spot(page, ...to), { steps: 8 }); await page.mouse.up(); };
const type = async (page, id, v) => { await page.locator(id).fill(String(v)); await page.locator(id).press('Enter'); };
const undo = async (page) => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); };

const THREE = [{ id: 'a', at: [0.25, 0.3], size: [160, 160] }, { id: 'b', at: [0.45, 0.45], size: [160, 160] }, { id: 'c', at: [0.8, 0.6], size: [160, 160] }];

test('picked on the video, moved together, lined up, spaced, grouped, taken apart; one Undo each', async ({ page }) => {
  test.setTimeout(90000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await setScene(page, THREE);
  await press(page, 0.25, 0.3); expect(await picked(page)).toEqual(['a']);
  await press(page, 0.45, 0.45, { shift: true }); expect(await picked(page)).toEqual(['a', 'b']);
  await expect(page.locator('#motion-several')).toContainText('2 parts picked');
  await press(page, 0.5, 0.95); expect(await picked(page)).toEqual([]);
  await dragOn(page, [0.03, 0.15], [0.97, 0.75]); expect(await picked(page)).toEqual(['a', 'b', 'c']);
  const before = await nodes(page);
  await dragOn(page, [0.45, 0.45], [0.45, 0.33]);
  const after = await nodes(page);
  const moved = after.map((n, i) => n.transform.y - before[i].transform.y);
  expect(moved[0]).toBeLessThan(-40); expect(Math.max(...moved) - Math.min(...moved)).toBeLessThan(0.2);
  await undo(page); expect((await nodes(page)).map((n) => n.transform.y)).toEqual(before.map((n) => n.transform.y));
  await page.locator('#motion-align-middle').click();
  expect(new Set((await nodes(page)).map((n) => Math.round(n.transform.y))).size).toBe(1);
  await page.locator('#motion-space-across').click();
  const xs = (await nodes(page)).map((n) => n.transform.x); expect(Math.abs((xs[1] - xs[0]) - (xs[2] - xs[1]))).toBeLessThan(0.1);
  await type(page, '#motion-space-gap', 40);
  const near = (await nodes(page)).map((n) => n.transform.x); expect(Math.round(near[1] - near[0])).toBe(200);
  await page.locator('#motion-several-move').selectOption('pop-in');
  const starts = (await nodes(page)).map((n) => n.transform.scale.k[0].t); expect(Math.round((starts[2] - starts[0]) * 100)).toBe(20);
  await undo(page); expect((await nodes(page))[0].transform.scale).toBe(1);
  await page.locator('#motion-several-group').click();
  const g = (await nodes(page)).find((n) => n.kind === 'group'); expect(await picked(page)).toEqual([g.id]);
  // Pressed again, what is inside is meant; then its neighbour.
  const at = await page.evaluate(() => { const s = window.__appState.motionLayers[0].scene; const grp = s.nodes.find((n) => n.kind === 'group'); return ['a', 'b'].map((id) => { const n = s.nodes.find((x) => x.id === id); return [(grp.transform.x + n.transform.x) / s.width, (grp.transform.y + n.transform.y) / s.height]; }); });
  await press(page, ...at[0]); expect(await picked(page)).toEqual(['a']);
  await press(page, ...at[1]); expect(await picked(page)).toEqual(['b']);
  await page.locator(`[data-part-id="${g.id}"]`).click();
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+Shift+G'); expect((await nodes(page)).some((n) => n.kind === 'group')).toBe(false); expect((await picked(page)).length).toBe(3);
  await page.keyboard.press('Control+d'); expect((await nodes(page)).length).toBe(6);
  await page.keyboard.press('Delete'); expect((await nodes(page)).length).toBe(3);
  expect(errors).toEqual([]);
});

test('a dragged part catches the middle of the frame', async ({ page }) => {
  await start(page);
  await setScene(page, [{ id: 'a', at: [0.3, 0.3], size: [200, 200] }]);
  await page.mouse.move(...await spot(page, 0.3, 0.3)); await page.mouse.down();
  const [x, y] = await spot(page, 0.5, 0.42);
  await page.mouse.move(x - 20, y, { steps: 4 }); await page.mouse.move(x + 3, y, { steps: 3 });
  await expect(page.locator('.cs-motion-snap').first()).toBeAttached();
  await page.mouse.up();
  const s = await scene(page); expect(s.nodes[0].transform.x).toBe(s.width / 2);
  await expect(page.locator('.cs-motion-snap')).toHaveCount(0);
});

test('ready-made pieces, a pointer that clicks, and a piece of your own kept for later', async ({ page }) => {
  test.setTimeout(90000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  for (const id of ['bubble', 'chat', 'phone', 'card', 'search']) { await page.locator(`[data-block="${id}"]`).click(); await undo(page); await expect.poll(async () => (await nodes(page)).length).toBe(0); }
  await page.locator('[data-block="button"]').click();
  const button = (await picked(page))[0];
  await page.locator('[data-block="cursor"]').click();
  await page.locator('#motion-pointer-click').selectOption(button);
  await expect.poll(async () => (await nodes(page)).find((n) => n.id === button).transform.scale.k?.length).toBe(3);
  await page.locator(`[data-part-id="${button}"]`).click();
  await page.locator('#motion-piece-name').fill('My button'); await page.locator('#motion-piece-save').click();
  await expect(page.locator('[data-my-piece="My button"]')).toBeVisible();
  // Still there after a reload, in a new motion.
  await start(page);
  await page.locator('[data-my-piece="My button"] button').first().click();
  await expect.poll(async () => (await nodes(page)).length).toBe(2);
  expect((await nodes(page))[0].transform.scale.k.length).toBe(3);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v');
  await expect.poll(async () => (await nodes(page)).length).toBe(4);
  expect(errors).toEqual([]);
});

test('speed shaped by hand on the curve: a handle, a point, a new point, one Undo each', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await setScene(page, [{ id: 'a', at: [0.3, 0.3], size: [200, 200], transform: { x: { k: [{ t: 0.5, v: 100 }, { t: 3, v: 600 }] } } }]);
  await page.locator('[data-part-id="a"]').click();
  await page.locator('#motion-tl-curves').click();
  await expect(page.locator('#motion-graph')).toBeVisible();
  const x = async () => (await nodes(page))[0].transform.x.k;
  const pull = async (q, dx, dy) => { const b = await page.locator(q).boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 6 }); await page.mouse.up(); };
  await expect(page.locator('#motion-graph svg')).toContainText('0.0 s to 3.6 s');
  await pull('[data-graph-handle="0-0"]', 90, 0);
  expect((await x())[1].e).toMatch(/^cubic-bezier\(0\.[7-9]/);
  await undo(page); expect((await x())[1].e).toBeUndefined();
  await pull('[data-graph-key="3.00"]', -60, 20);
  const k = (await x())[1]; expect(k.t).toBeLessThan(2.95); expect(k.v).toBeLessThan(590);
  await undo(page); expect((await x())[1]).toMatchObject({ t: 3, v: 600 });
  const line = await page.locator('#motion-graph svg').boundingBox();
  await page.mouse.dblclick(line.x + line.width * 0.35, line.y + 12);
  expect((await x()).length).toBe(3);
  await page.locator('#motion-key-hold').click(); expect((await x())[1].e).toBe('steps(1)');
  await page.locator('#motion-tl-curves').click(); await expect(page.locator('[data-tl-row="a"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the exported file is what the preview shows: every ready-made piece, and a pointer that clicked', async ({ page }) => {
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
    const { addPiece, BLOCKS } = await import('/shared/motionStudio/pieces.js'); const { clickOn } = await import('/shared/motionStudio/arrange.js');
    ml.editMotionScene(id, (s) => {
      let next = normalizeScene({ ...s, nodes: [] }); const ids = {};
      [['phone', 0.3, 0.5], ['card', 0.55, 0.12], ['chat', 0.5, 0.42], ['search', 0.5, 0.7], ['button', 0.5, 0.85], ['cursor', 0.8, 0.6]].forEach(([block, x, y]) => {
        const r = addPiece(next, BLOCKS.find((k) => k.id === block), { t: 0, x: s.width * x, y: s.height * y }); next = r.scene; ids[block] = r.id;
      });
      return clickOn(next, ids.cursor, ids.button, 1, { length: 5 });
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

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('several picked with taps, lined up; the curve; nothing off the side', async ({ page }) => {
    await start(page, { width: 390, height: 844 });
    await setScene(page, THREE);
    await page.locator('#motion-pick-many').click();
    await page.locator('[data-part-id="a"]').click(); await page.locator('[data-part-id="b"]').click();
    expect(await picked(page)).toEqual(['a', 'b']);
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.locator('#motion-align-left').click();
    expect(new Set((await nodes(page)).slice(0, 2).map((n) => n.transform.x)).size).toBe(1);
    await page.locator('#motion-several-move').selectOption('rise-in');
    await page.getByRole('tab', { name: 'Keys' }).click(); await page.locator('#motion-tl-curves').click();
    await expect(page.locator('#motion-graph svg')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
