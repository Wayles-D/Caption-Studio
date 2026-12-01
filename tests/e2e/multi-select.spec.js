// SEVERAL AT ONCE (V2.9.8): Shift/Ctrl-click picks several objects of any
// kind on the video; they move, size and turn together around their shared
// centre (one Undo per gesture); Ctrl+G groups them so a click on one picks
// them all; ◆ keyframes every one; Lock stops them being picked; a drag box
// on empty video picks everything it touches; Delete removes them all (one Undo).
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function openDemo(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.evaluate(() => new Promise((r) => {
    const v = document.getElementById('preview-video');
    if (v.duration > 0) return r();
    v.addEventListener('loadedmetadata', r, { once: true });
  }));
}

const seek = (page, t) => page.evaluate((time) => new Promise((resolve) => {
  const v = document.getElementById('preview-video');
  v.pause();
  v.addEventListener('seeked', () => setTimeout(resolve, 300), { once: true });
  v.currentTime = time;
}), t);

async function addShape(page, kind) {
  const n = await page.evaluate(() => (window.__appState.shapeLayers || []).length);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator(`#timeline-shape-menu [data-shape-kind="${kind}"]`).click();
  await page.waitForFunction((k) => window.__appState.shapeLayers.length === k + 1, n);
  return page.evaluate(() => window.__appState.shapeLayers.at(-1).id);
}

/** Two shapes and a text, apart from each other, on screen at 1.5 s. */
async function setup(page) {
  await openDemo(page);
  await seek(page, 1);
  const a = await addShape(page, 'rectangle');
  const b = await addShape(page, 'ellipse');
  const text = await page.evaluate(({ a, b }) => {
    window.__shapeLayers.patchShapeLayer(a, 'transform', { x: 30, y: 40, scale: 0.6 }, { recordHistory: false });
    window.__shapeLayers.patchShapeLayer(b, 'transform', { x: 70, y: 62, scale: 0.6 }, { recordHistory: false });
    const el = window.__textElements.addTextElement({ text: 'GROUP ME', start: 0.5 });
    window.__textElements.updateTextElementStyle(el.id, { position: 'manual', customPosX: 50, customPosY: 18 }, { recordHistory: false });
    return el.id;
  }, { a, b });
  await seek(page, 1.5);
  await page.keyboard.press('Escape');
  return { a, b, text, refs: [`shape:${a}`, `shape:${b}`, `text:${text}`] };
}

const frame = (page) => page.locator('#preview-video').boundingBox();
async function centreOf(page, ref) {
  const f = await frame(page);
  const b = await page.evaluate((r) => window.__debugRefBox(r), ref);
  return { x: f.x + b.centerX, y: f.y + b.centerY };
}
const shapeT = (page, id) => page.evaluate((i) => window.__appState.shapeLayers.find((s) => s.id === i).transform, id);
const textStyle = (page, id) => page.evaluate((i) => window.__appState.textElements.find((t) => t.id === i).style, id);
const multi = (page) => page.evaluate(() => window.__debugMultiRefs());

async function pick(page, refs) {
  const first = await centreOf(page, refs[0]);
  await page.mouse.click(first.x, first.y);
  for (const ref of refs.slice(1)) {
    const c = await centreOf(page, ref);
    await page.keyboard.down('Shift');
    await page.mouse.click(c.x, c.y);
    await page.keyboard.up('Shift');
  }
}

async function dragFrom(page, from, dx, dy) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
  await page.mouse.up();
}

test('Shift-click picks several kinds; they move and turn together, one Undo each', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const { a, b, text, refs } = await setup(page);
  await pick(page, refs);
  await expect.poll(() => multi(page)).toEqual(refs);
  await expect(page.locator('#multi-select-bar')).toBeVisible();
  await expect(page.locator('#multi-select-bar [data-multi="count"]')).toHaveText('3 selected');

  // Move: every one by the same amount.
  const a0 = await shapeT(page, a); const b0 = await shapeT(page, b); const t0 = await textStyle(page, text);
  await dragFrom(page, await centreOf(page, refs[0]), 40, 20);
  const a1 = await shapeT(page, a); const b1 = await shapeT(page, b); const t1 = await textStyle(page, text);
  expect(a1.x - a0.x).toBeGreaterThan(5);
  expect(b1.x - b0.x).toBeCloseTo(a1.x - a0.x, 4);
  expect(t1.customPosX - t0.customPosX).toBeCloseTo(a1.x - a0.x, 1);
  expect(b1.y - b0.y).toBeCloseTo(a1.y - a0.y, 4);

  // Turn: each turns by the same angle and swings around the shared centre.
  const rot = await page.locator('#caption-transform-handle-rotate').boundingBox();
  await dragFrom(page, { x: rot.x + rot.width / 2, y: rot.y + rot.height / 2 }, 260, 120);
  const a2 = await shapeT(page, a); const b2 = await shapeT(page, b);
  expect(Math.abs(a2.rotation)).toBeGreaterThan(3);
  expect(b2.rotation).toBeCloseTo(a2.rotation, 4);
  expect(Math.hypot(a2.x - a1.x, a2.y - a1.y)).toBeGreaterThan(1);

  // One Undo per gesture.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await shapeT(page, a)).rotation).toBe(a1.rotation);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await shapeT(page, a)).x).toBeCloseTo(a0.x, 4);
  expect((await shapeT(page, b)).x).toBeCloseTo(b0.x, 4);
  expect((await textStyle(page, text)).customPosX).toBeCloseTo(t0.customPosX, 4);
  expect(errs).toEqual([]);
});

test('Ctrl+G groups them: a click on one picks them all; ◆ keyframes each; Lock stops picking; one Undo each', async ({ page }) => {
  const { a, b, text, refs } = await setup(page);
  await pick(page, refs);
  await page.keyboard.press('Control+g');
  await expect.poll(() => page.evaluate(() => window.__appState.objectGroups.length)).toBe(1);
  await expect(page.locator('#multi-select-bar [data-multi="group"]')).toHaveText('Ungroup');

  // Let go, then a plain click on just one of them: the whole group.
  await page.keyboard.press('Escape');
  await expect.poll(() => multi(page)).toEqual([]);
  const c = await centreOf(page, refs[1]);
  await page.mouse.click(c.x, c.y);
  await expect.poll(async () => (await multi(page)).sort()).toEqual([...refs].sort());

  // ◆ from the bar: a keyframe on every member, one Undo.
  await page.locator('#multi-select-bar [data-multi="keyframe"]').click();
  const keyed = () => page.evaluate(({ a, b, text }) => [
    window.__appState.shapeLayers.find((s) => s.id === a).keyframes?.length || 0,
    window.__appState.shapeLayers.find((s) => s.id === b).keyframes?.length || 0,
    window.__appState.textElements.find((t) => t.id === text).keyframes?.length || 0
  ], { a, b, text });
  await expect.poll(keyed).toEqual([1, 1, 1]);
  await page.keyboard.press('Control+z');
  await expect.poll(keyed).toEqual([0, 0, 0]);

  // Lock: nothing of the group can be picked on the video any more.
  await page.mouse.click(c.x, c.y);
  await expect.poll(async () => (await multi(page)).length).toBe(3);
  await page.keyboard.press('Control+Shift+L');
  await expect.poll(() => page.evaluate(() => window.__appState.lockedObjects.length)).toBe(3);
  await page.mouse.click(c.x, c.y);
  await page.waitForTimeout(200);
  expect(await multi(page)).toEqual([]);
  expect(await page.evaluate(() => window.__debugSelectedShapeId())).toBeNull();
  // Unlocked again by Undo; Ungroup is one Undo too.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.lockedObjects.length)).toBe(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.objectGroups.length)).toBe(0);
});

test('a drag box on empty video picks everything it touches; Delete removes them all, one Undo', async ({ page }) => {
  const { refs } = await setup(page);
  const f = await frame(page);
  // From a corner of the frame that has nothing on it, across everything.
  await page.mouse.move(f.x + 4, f.y + f.height - 4);
  await page.mouse.down();
  await page.mouse.move(f.x + f.width - 4, f.y + 4, { steps: 10 });
  await expect(page.locator('#canvas-marquee')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('#canvas-marquee')).toBeHidden();
  const picked = await multi(page);
  refs.forEach((r) => expect(picked).toContain(r));

  await expect(page.locator('#timeline-delete-btn')).toHaveAttribute('aria-label', 'Delete the selected objects');
  await page.keyboard.press('Delete');
  await expect.poll(() => page.evaluate(() => [window.__appState.shapeLayers.length, window.__appState.textElements.length])).toEqual([0, 0]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => [window.__appState.shapeLayers.length, window.__appState.textElements.length])).toEqual([2, 1]);
});

test('a caption, a list card and a shape move together; one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await openDemo(page);
  const SCRIPT = 'Here are five home office hacks to work better. The first one is a monitor stand. The second one is good lighting. My next one is a standing desk. Another one is plants. And the last one, a clear desk.';
  const ids = await page.evaluate((text) => {
    let t = 0.2;
    const words = text.split(' ').map((word, wordIndex) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.18).toFixed(2), wordIndex }; t += 0.2; return w; });
    const phrase = { start: 6.6, end: 8, words: words.filter((w) => w.start >= 6.6 && w.end <= 8), breakAfterIndices: [] };
    window.__updateState({ words, phrases: [phrase], captionTransforms: {} }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases([phrase], { force: true });
    const list = window.__listCards.addFoundList(window.__listCards.findListsInTranscript()[0]);
    const shape = window.__shapeLayers.addShapeLayer('rectangle', { start: 6 });
    window.__shapeLayers.patchShapeLayer(shape.id, 'transform', { x: 50, y: 15, scale: 0.4 }, { recordHistory: false });
    return { list: list.id, item: list.items[1].id, shape: shape.id };
  }, SCRIPT);
  await seek(page, 7.2);
  const captionId = await page.evaluate(() => window.__appState.phrases[0].captionEventId);
  const refs = [`caption:${captionId}`, `listcard:${ids.list}|${ids.item}`, `shape:${ids.shape}`];
  for (const r of refs) expect([r, await page.evaluate((x) => window.__debugRefBox(x), r)]).not.toEqual([r, null]);
  await pick(page, refs);
  await expect.poll(() => multi(page)).toEqual(refs);

  const caption = () => page.evaluate(() => Object.values(window.__appState.captionTransforms).find((o) => o && o.customPosX != null) || null);
  const card = () => page.evaluate(({ list, item }) => window.__appState.lists.find((l) => l.id === list).items.find((i) => i.id === item), ids);
  const s0 = await shapeT(page, ids.shape);
  const capBox0 = await page.evaluate((r) => window.__debugRefBox(r), refs[0]);
  await dragFrom(page, await centreOf(page, refs[2]), 30, 25);
  const s1 = await shapeT(page, ids.shape);
  const dx = s1.x - s0.x;
  expect(dx).toBeGreaterThan(3);
  expect((await card()).dx).toBeCloseTo(dx, 3);
  const cap = await caption();
  expect(cap).not.toBeNull();
  const frameW = (await frame(page)).width;
  expect(cap.customPosX).toBeCloseTo((capBox0.centerX / frameW) * 100 + dx, 0);

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await shapeT(page, ids.shape)).x).toBeCloseTo(s0.x, 4);
  expect((await card()).dx).toBe(0);
  expect(await caption()).toBeNull();
  expect(errs).toEqual([]);
});

test('Shift-click on timeline clips picks several; Lock marks their clips and blocks the video; Unlock from the header', async ({ page }) => {
  const { a, b, refs } = await setup(page);
  const clip = (id) => page.locator(`.timeline-text-clip.is-shape[data-clip-id="${id}"]`);
  await clip(a).click();
  await clip(b).click({ modifiers: ['Shift'] });
  await expect.poll(() => multi(page)).toEqual([refs[0], refs[1]]);
  await expect(clip(a)).toHaveClass(/is-multi-selected/);
  await expect(clip(b)).toHaveClass(/is-multi-selected/);

  // Lock from the header button: both clips show the lock; the video no longer picks them.
  const lockBtn = page.locator('#timeline-lock-btn');
  await expect(lockBtn).toHaveAttribute('aria-pressed', 'false');
  await lockBtn.click();
  await expect(clip(a)).toHaveClass(/is-locked/);
  await expect(clip(b)).toHaveClass(/is-locked/);
  const f = await frame(page);
  const box = await page.evaluate((r) => window.__debugRefBox(r), refs[0]);
  await page.mouse.click(f.x + box.centerX, f.y + box.centerY);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__debugSelectedShapeId())).toBeNull();

  // Its clip still selects it, and the header button now unlocks it.
  await clip(a).click();
  await expect(lockBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(lockBtn).toContainText('Unlock');
  await lockBtn.click();
  await expect(clip(a)).not.toHaveClass(/is-locked/);
  await expect(clip(b)).toHaveClass(/is-locked/);
});

test('on a phone: press and hold adds an object to the selection; a finger then drags them together', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, storageState: 'tests/e2e/auth-state/signed-in.json' });
  const page = await ctx.newPage();
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  const [a, b] = await page.evaluate(() => {
    const s1 = window.__shapeLayers.addShapeLayer('rectangle', { start: 0 });
    const s2 = window.__shapeLayers.addShapeLayer('ellipse', { start: 0 });
    window.__shapeLayers.patchShapeLayer(s1.id, 'transform', { x: 30, y: 35, scale: 0.6 }, { recordHistory: false });
    window.__shapeLayers.patchShapeLayer(s2.id, 'transform', { x: 70, y: 60, scale: 0.6 }, { recordHistory: false });
    return [s1.id, s2.id];
  });
  await seek(page, 1);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const at = async (id) => { const f = await frame(page); const r = await page.evaluate((x) => window.__debugRefBox(x), `shape:${id}`); return { x: f.x + r.centerX, y: f.y + r.centerY }; };
  const hold = async (id) => { const p = await at(id); await touch('touchStart', p.x, p.y); await page.waitForTimeout(1000); await touch('touchEnd'); await page.waitForTimeout(150); };
  await hold(a);
  await hold(b);
  await expect.poll(async () => (await multi(page)).sort()).toEqual([`shape:${a}`, `shape:${b}`].sort());
  // On a phone the video stays clear: only the Options button; its sheet holds the actions.
  await expect(page.locator('#caption-transform-box #multi-select-bar')).toHaveCount(0);
  const options = page.locator('#mobile-selection-options-btn');
  await expect(options).toBeVisible();
  await options.click();
  await expect(page.locator('#mobile-selection-options [data-multi="group"]')).toBeVisible();
  await expect(page.locator('#mobile-selection-options [data-multi="count"]')).toHaveText('2 selected');
  await page.getByRole('button', { name: 'Close options' }).click();
  // A finger drag on one moves both.
  const a0 = await shapeT(page, a); const b0 = await shapeT(page, b);
  const p = await at(a);
  await touch('touchStart', p.x, p.y);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', p.x + i * 4, p.y + i * 3); await page.waitForTimeout(20); }
  await touch('touchEnd');
  await page.waitForTimeout(200);
  const a1 = await shapeT(page, a); const b1 = await shapeT(page, b);
  expect(a1.x - a0.x).toBeGreaterThan(3);
  expect(b1.x - b0.x).toBeCloseTo(a1.x - a0.x, 4);
  await ctx.close();
});

test('several clips picked on the timeline move together in time; the gaps stay; one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await openDemo(page);
  const [a, b, t] = await page.evaluate(() => {
    const s1 = window.__shapeLayers.addShapeLayer('rectangle', { start: 1 });
    const s2 = window.__shapeLayers.addShapeLayer('ellipse', { start: 3 });
    const tx = window.__textElements.addTextElement({ text: 'GROUP', start: 2 });
    return [s1.id, s2.id, tx.id];
  });
  await page.keyboard.press('Escape');
  const shapeClip = (id) => page.locator(`.timeline-text-clip.is-shape[data-clip-id="${id}"]`);
  const textClip = page.locator(`.timeline-text-clip[data-clip-id="${t}"]`);
  await shapeClip(a).click();
  await shapeClip(b).click({ modifiers: ['Shift'] });
  await textClip.click({ modifiers: ['Shift'] });
  await expect.poll(async () => (await multi(page)).length).toBe(3);

  const starts = () => page.evaluate(({ a, b, t }) => [
    window.__appState.shapeLayers.find((s) => s.id === a).start,
    window.__appState.shapeLayers.find((s) => s.id === b).start,
    window.__appState.textElements.find((x) => x.id === t).start
  ], { a, b, t });
  const s0 = await starts();
  const box = await shapeClip(a).boundingBox();
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();
  const s1 = await starts();
  const d = s1[0] - s0[0];
  expect(d).toBeGreaterThan(0.2);
  expect(s1[1] - s0[1]).toBeCloseTo(d, 3);
  expect(s1[2] - s0[2]).toBeCloseTo(d, 3);
  // Still all three selected.
  expect((await multi(page)).length).toBe(3);

  await page.keyboard.press('Control+z');
  await expect.poll(starts).toEqual(s0);
  expect(errs).toEqual([]);
});
