// ON A PHONE (V2.9.9): arrows beside the video move what is selected a pixel
// per tap (faster when held, one Undo per press), so a thumb never covers the
// text it is placing; and a sideways swipe on the timeline moves only the
// lanes sideways — the lane names stay put and nothing drifts up or down — while
// a swipe on the names never scrolls the timeline sideways.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function phone(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, storageState: 'tests/e2e/auth-state/signed-in.json' });
  const page = await ctx.newPage();
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  return { ctx, page, touch };
}

const seek = (page, t) => page.evaluate((time) => new Promise((r) => { const v = document.getElementById('preview-video'); v.pause(); v.addEventListener('seeked', () => setTimeout(r, 300), { once: true }); v.currentTime = time; }), t);

test('the arrows move the selected text a pixel at a time; holding speeds up; one Undo per press', async ({ browser }) => {
  const { ctx, page, touch } = await phone(browser);
  const pad = page.locator('.nudge-pad');
  await expect(pad).toBeVisible();
  // Nothing selected: the arrows are off.
  await expect(page.locator('.nudge-pad-right')).toBeDisabled();

  const id = await page.evaluate(() => {
    const el = window.__textElements.addTextElement({ text: 'working', start: 0 });
    window.__textElements.updateTextElementStyle(el.id, { position: 'manual', customPosX: 50, customPosY: 40 }, { recordHistory: false });
    return el.id;
  });
  await seek(page, 1);
  // Tap it on the video to select it.
  const f = await page.locator('#preview-video').boundingBox();
  const b = await page.evaluate((r) => window.__debugRefBox(r), `text:${id}`);
  await touch('touchStart', f.x + b.centerX, f.y + b.centerY);
  await touch('touchEnd');
  await expect(page.locator('.nudge-pad-right')).toBeEnabled();

  const pos = () => page.evaluate((i) => window.__appState.textElements.find((t) => t.id === i).style, id);
  const p0 = await pos();
  const right = await page.locator('.nudge-pad-right').boundingBox();
  const tap = async (box) => { await touch('touchStart', box.x + box.width / 2, box.y + box.height / 2); await touch('touchEnd'); };
  for (let i = 0; i < 5; i++) await tap(right);
  const p1 = await pos();
  // 5 taps = 5 screen pixels of the frame.
  expect((p1.customPosX - p0.customPosX) * (f.width / 100)).toBeCloseTo(5, 0);
  expect(p1.customPosY).toBeCloseTo(p0.customPosY, 5);

  // Held: it keeps going.
  const down = await page.locator('.nudge-pad-down').boundingBox();
  await touch('touchStart', down.x + down.width / 2, down.y + down.height / 2);
  await page.waitForTimeout(900);
  await touch('touchEnd');
  const p2 = await pos();
  expect((p2.customPosY - p1.customPosY) * (f.height / 100)).toBeGreaterThan(8);

  // One Undo takes back the whole hold; the next, the last tap.
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect.poll(async () => (await pos()).customPosY).toBeCloseTo(p1.customPosY, 4);
  await ctx.close();
});

test('a sideways swipe moves the lanes only: the names stay put, nothing drifts; a swipe on the names does not scroll sideways', async ({ browser }) => {
  const { ctx, page, touch } = await phone(browser);
  for (let i = 0; i < 4; i++) await page.locator('#timeline-zoom-in').click();
  const scroll = page.locator('.timeline-scroll');
  const state = () => scroll.evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop }));
  // The Video row's name cell (on a phone the names fold to icons).
  const name = page.locator('.timeline-filmstrip-gutter');
  const nameX0 = (await name.boundingBox()).x;

  // A swipe across empty lane space, wobbling up and down as a thumb does.
  // An empty lane (the Captions one): a finger on the video strip moves the playhead instead (V2.9.1),
  // and since V2.9.23 the strip's row holds a lane track (its scenes) too.
  const lane = await page.evaluate(() => { const t = [...document.querySelectorAll('.timeline-audio-lane[data-lane="captions"] .timeline-lane-track')].map((e) => e.getBoundingClientRect()).find((r) => r.width > 0 && r.height > 0); return { x: t.x, y: t.y, width: t.width, height: t.height }; });
  const s0 = await state();
  const x = 340; const y = lane.y + lane.height / 2;
  await touch('touchStart', x, y);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', x - i * 18, y + (i % 2 ? 6 : -4));
    // Mid-swipe, the names have not moved.
    if (i === 5) expect((await name.boundingBox()).x).toBeCloseTo(nameX0, 0);
    await page.waitForTimeout(16);
  }
  await touch('touchEnd');
  // The glide after letting go settles.
  await page.waitForTimeout(2000);
  const s1 = await state();
  expect(s1.left).toBeGreaterThan(s0.left + 100);
  expect(s1.top).toBe(s0.top);
  expect((await name.boundingBox()).x).toBeCloseTo(nameX0, 0);

  // A sideways swipe on the names: the timeline stays where it is.
  const nb = await name.boundingBox();
  await touch('touchStart', nb.x + nb.width / 2, nb.y + nb.height / 2);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', nb.x + nb.width / 2 + i * 15, nb.y + nb.height / 2); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(400);
  expect((await state()).left).toBe(s1.left);
  await ctx.close();
});

test('the arrows also move ONE WORD inside a text (the inner selection), not only the whole', async ({ browser }) => {
  const { ctx, page, touch } = await phone(browser);
  const id = await page.evaluate(() => {
    const el = window.__textElements.addTextElement({ text: 'working together', start: 0 });
    window.__textElements.updateTextElementStyle(el.id, { position: 'manual', customPosX: 50, customPosY: 40, fontSize: 40 }, { recordHistory: false });
    return el.id;
  });
  await seek(page, 1);
  const f = await page.locator('#preview-video').boundingBox();
  const b = await page.evaluate((r) => window.__debugRefBox(r), `text:${id}`);
  // First tap: the whole text. Second tap, on its first word: that word.
  const wx = f.x + b.centerX - b.width * 0.3; const wy = f.y + b.centerY;
  await touch('touchStart', wx, wy); await touch('touchEnd'); await page.waitForTimeout(250);
  await touch('touchStart', wx, wy); await touch('touchEnd'); await page.waitForTimeout(250);
  const right = page.locator('.nudge-pad-right');
  await expect(right).toBeEnabled();
  const word = () => page.evaluate((i) => Object.values(window.__appState.textElements.find((t) => t.id === i).wordTransforms || {})[0] || null, id);
  const pos0 = await page.evaluate((i) => window.__appState.textElements.find((t) => t.id === i).style.customPosX, id);
  const rb = await right.boundingBox();
  for (let i = 0; i < 4; i++) { await touch('touchStart', rb.x + rb.width / 2, rb.y + rb.height / 2); await touch('touchEnd'); }
  const w = await word();
  expect(w?.offsetXPx).toBeGreaterThan(0);
  // The whole text stayed where it was.
  expect(await page.evaluate((i) => window.__appState.textElements.find((t) => t.id === i).style.customPosX, id)).toBe(pos0);
  await ctx.close();
});

test('the controls row shows an arrow where there is more to see, and hides it at that end', async ({ browser }) => {
  const { ctx, page } = await phone(browser);
  const row = page.locator('.timeline-header-row--controls');
  // The controls row's own arrows (the play row above has its own since V2.9.25).
  const right = page.locator('.timeline-controls-wrap:not(.timeline-playback-wrap) > .timeline-scroll-hint.is-right');
  const left = page.locator('.timeline-controls-wrap:not(.timeline-playback-wrap) > .timeline-scroll-hint.is-left');
  await expect(right).toBeVisible();
  await expect(left).toBeHidden();
  // Scrolled to the end: the right arrow goes, the left one comes.
  await row.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  await expect(right).toBeHidden();
  await expect(left).toBeVisible();
  // Tapping the left arrow scrolls back.
  const before = await row.evaluate((el) => el.scrollLeft);
  await left.click();
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeLessThan(before);
  // The buttons that say enough with an icon show only the icon here.
  await expect(page.locator('#timeline-video-chip .timeline-btn-label')).toBeHidden();
  await expect(page.locator('#timeline-add-keyframe-btn .timeline-btn-label')).toBeHidden();
  await ctx.close();
});

// V2.9.24: Left / Right are the PLAYHEAD's, always — to reach the next moment
// for a keyframe — selected or not; Up / Down move what is selected.
test('on a computer Up / Down move what is selected (Shift: 10 px); Left / Right step frames even then', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  const id = await page.evaluate(() => {
    const el = window.__textElements.addTextElement({ text: 'working', start: 0 });
    window.__textElements.updateTextElementStyle(el.id, { position: 'manual', customPosX: 50, customPosY: 40 }, { recordHistory: false });
    return el.id;
  });
  await seek(page, 1);
  // Nothing selected (a new text arrives selected — let it go): → steps a frame.
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 300);
  const t0 = await page.evaluate(() => document.getElementById('preview-video').currentTime);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').currentTime)).toBeGreaterThan(t0);
  await seek(page, 1);
  const f = await page.locator('#preview-video').boundingBox();
  const b = await page.evaluate((r) => window.__debugRefBox(r), `text:${id}`);
  await page.mouse.click(f.x + b.centerX, f.y + b.centerY);
  const style = () => page.evaluate((i) => window.__appState.textElements.find((t) => t.id === i).style, id);
  const s0 = await style();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  const sUp = await style();
  await page.keyboard.press('Shift+ArrowDown');
  const s1 = await style();
  expect(s1.customPosX).toBeCloseTo(s0.customPosX, 4);
  // Up 3 px, then down 10.
  expect((s1.customPosY - s0.customPosY) * (f.height / 100)).toBeCloseTo(7, 0);
  // The playhead did not move while nudging.
  expect(await page.evaluate(() => document.getElementById('preview-video').currentTime)).toBeCloseTo(1, 2);
  // → with the text still selected: a frame on, and the text stays put.
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').currentTime)).toBeGreaterThan(1.01);
  expect((await style()).customPosX).toBeCloseTo(s1.customPosX, 4);
  await seek(page, 1);
  // Each key press is one Undo: the last one (Shift+Down) goes back.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await style()).customPosY).toBeCloseTo(sUp.customPosY, 4);
});

// V2.9.75: the playhead is dragged by its HEAD on the ruler; its line down the
// lanes lets a swipe through to scroll (it used to catch the swipe).
test('on a packed caption row a swipe scrolls and trims nothing; the playhead drags by its head, and its line lets a swipe through', async ({ browser }) => {
  const { ctx, page, touch } = await phone(browser);
  await page.evaluate(() => {
    const words = Array.from({ length: 24 }, (_, i) => ({ word: `W${i}`, start: i * 0.45, end: i * 0.45 + 0.4, wordIndex: i }));
    const phrases = words.map((w) => ({ start: w.start, end: w.end, words: [w], breakAfterIndices: [] }));
    window.__updateState({ words, phrases }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
  for (let i = 0; i < 3; i++) await page.locator('#timeline-zoom-in').click();
  await page.waitForTimeout(400);
  const events0 = await page.evaluate(() => JSON.stringify(window.__appState.captionEvents.map((e) => [e.start, e.end])));
  const scroll = page.locator('.timeline-scroll');
  const left0 = await scroll.evaluate((el) => el.scrollLeft);
  // A swipe that starts ON a caption clip, near its edge.
  // A caption clip that is on screen, right of the lane names.
  const clip = await page.evaluate(() => [...document.querySelectorAll('.timeline-text-clip.is-transcript')].map((c) => c.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })).find((r) => r.x > 150 && r.x + r.width < 380));
  const x = Math.min(360, clip.x + clip.width - 3); const y = clip.y + clip.height / 2;
  await touch('touchStart', x, y);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', x - i * 18, y + (i % 2 ? 3 : -3)); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(1800);
  expect(await scroll.evaluate((el) => el.scrollLeft)).toBeGreaterThan(left0 + 80);
  expect(await page.evaluate(() => JSON.stringify(window.__appState.captionEvents.map((e) => [e.start, e.end])))).toBe(events0);

  // The playhead's line on the caption row: a swipe there scrolls, the playhead stays.
  await seek(page, 2);
  await page.waitForTimeout(600);
  const t0 = await page.evaluate(() => document.getElementById('preview-video').currentTime);
  const ph = await page.locator('#timeline-playhead').boundingBox();
  const row = await page.locator('.timeline-text-clip.is-transcript').first().boundingBox();
  const left1 = await scroll.evaluate((el) => el.scrollLeft);
  {
    const lx = ph.x + ph.width / 2; const ly = row.y + row.height / 2;
    await touch('touchStart', lx, ly);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', lx - i * 15, ly); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await page.waitForTimeout(1200);
  }
  expect(Math.abs(await scroll.evaluate((el) => el.scrollLeft) - left1)).toBeGreaterThan(60);
  expect(await page.evaluate(() => document.getElementById('preview-video').currentTime)).toBeCloseTo(t0, 1);
  // Its head, on the ruler, dragged right: the playhead follows.
  await seek(page, 2);
  await page.waitForTimeout(600);
  const ph2 = await page.locator('#timeline-playhead').boundingBox();
  const ruler = await page.locator('#timeline-ruler').boundingBox();
  const py = ruler.y + 10; const px = ph2.x + ph2.width / 2;
  await touch('touchStart', px, py);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', px + i * 12, py); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(300);
  const t1 = await page.evaluate(() => document.getElementById('preview-video').currentTime);
  expect(t1).toBeGreaterThan(t0 + 0.2);
  await ctx.close();
});
