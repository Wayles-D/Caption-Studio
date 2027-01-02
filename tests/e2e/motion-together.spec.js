// PARTS THAT DEAL WITH EACH OTHER (V2.9.150), made from an empty motion with
// the real buttons and a real drag: words, a ball, the ball jumps to be their
// full stop, a finger takes it back through them and they get out of its way,
// then it fills the screen. The rules: backend/test_parts_together.js.
import { test, expect } from '@playwright/test';

const layer = (page) => page.evaluate(() => window.__appState.motionLayers[0]);
const part = async (page, kind) => (await layer(page)).scene.nodes.find((n) => n.kind === kind && n.visible !== false);
const undo = async (page) => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); };
const add = async (page, what) => { await page.locator('#motion-add-part').click(); await page.locator(`[data-add-part="${what}"]`).click(); };
const now = (page) => page.evaluate(() => document.getElementById('preview-video').currentTime);
const stopped = (page) => expect.poll(() => page.evaluate(() => document.getElementById('preview-video').paused), { timeout: 15000 }).toBe(true);
const seek = async (page, t) => { await page.evaluate((x) => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(x); }, t); await page.waitForTimeout(400); };
/** Draws one frame's letters as the engine has them: how far each has been moved. */
const moved = (page, t) => page.evaluate(async (time) => {
  const { evaluateScene, normalizeScene } = await import('/shared/motionStudio/index.js');
  const s = normalizeScene(window.__appState.motionLayers[0].scene); const text = s.nodes.find((n) => n.kind === 'text');
  return evaluateScene(s, time).resolved.get(text.id).set.letters.map((l) => Math.hypot(l.mv?.dx || 0, l.mv?.dy || 0));
}, t);

async function start(page) {
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
  await page.evaluate(() => document.getElementById('timeline-add-motion-btn').click());
  await page.locator('[data-motion-recipe="blank"]').click();
  await add(page, 'text');
  await add(page, 'ellipse');
}

test('a full stop by hand: it jumps, the letters move, it fills the screen', async ({ page }) => {
  test.setTimeout(45000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await start(page);
  const from = (await layer(page)).start;
  await seek(page, from + 0.3);
  await page.locator('#motion-jump-end').click();
  await expect.poll(async () => (await part(page, 'shape')).transform.y?.k?.length).toBe(3);
  // It plays, and waits where the ball landed, for what comes next.
  await stopped(page); await expect.poll(async () => Math.abs((await now(page)) - from - 0.85), { timeout: 15000 }).toBeLessThan(0.1);

  // The words feel it. Pressed again they do not.
  const words = (await part(page, 'text')).id; const ball = (await part(page, 'shape')).id;
  await page.evaluate((id) => window.__updateState({ selectedMotionNodeId: id }), words);
  await page.locator('#motion-react-away').click();
  await expect.poll(async () => (await part(page, 'text')).react?.target).toBe(ball);
  await page.locator('#motion-react-strong').click();
  await expect.poll(async () => (await part(page, 'text')).react.reach).toBeGreaterThan(200);
  await expect(page.locator('#motion-react-strong')).toHaveAttribute('aria-pressed', 'true');
  await undo(page);
  await expect(page.locator('#motion-react-normal')).toHaveAttribute('aria-pressed', 'true');

  // A finger takes it back through the words; the jump before stays.
  await page.evaluate((id) => window.__updateState({ selectedMotionNodeId: id }), ball);
  const jump = JSON.stringify((await part(page, 'shape')).transform.y);
  await page.locator('#motion-part-draw-path').click();
  const f = await page.locator('#motion-part-overlay').boundingBox();
  await page.mouse.move(f.x + f.width * 0.75, f.y + f.height * 0.5); await page.mouse.down();
  for (let i = 1; i <= 25; i++) { await page.mouse.move(f.x + f.width * (0.75 - 0.5 * (i / 25)), f.y + f.height * 0.49); await page.waitForTimeout(25); }
  await page.mouse.up();
  await expect.poll(async () => (await part(page, 'shape')).follow?.progress.k.length).toBeGreaterThan(2);
  expect(JSON.stringify((await part(page, 'shape')).transform.y)).toBe(jump);
  const k = (await part(page, 'shape')).follow.progress.k; const mid = (k[2].t + k.at(-1).t) / 2;
  const most = async (t) => Math.max(...await moved(page, t));
  expect(await most(mid), 'the letters it passes').toBeGreaterThan(10);
  expect(await most(0.1)).toBeLessThan(1);
  await stopped(page);
  await page.locator('#motion-part-leave-line').click();
  await expect.poll(async () => (await layer(page)).scene.nodes.filter((n) => n.stroke?.trimEnd?.k).length).toBe(1);

  await seek(page, from + k.at(-1).t + 0.1);
  await page.locator('[data-preset="flood"]').click();
  await expect.poll(async () => (await layer(page)).scene.background?.opacity?.k?.at(-1).v).toBe(1);
  expect((await part(page, 'text')).out).toBeGreaterThan(k.at(-1).t);
  await undo(page);
  await expect.poll(async () => (await layer(page)).scene.background).toBeFalsy();
  await page.locator('[data-preset="little-back"]').click();
  await expect.poll(async () => (await layer(page)).scene.nodes.find((n) => n.id === ball).shatter?.style).toBe('little');
  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('the same buttons, big enough, nothing off the side', async ({ page }) => {
    test.setTimeout(120000);
    await start(page);
    // Moving it is right there under the parts.
    await expect(page.locator('#motion-parts-move')).toHaveText('Move Circle with your finger');
    await page.locator('#motion-studio-phone-tab-settings').tap();
    const jump = page.locator('#motion-jump-end');
    await jump.scrollIntoViewIfNeeded();
    expect((await jump.boundingBox()).height).toBeGreaterThanOrEqual(36);
    await jump.tap();
    await expect.poll(async () => (await part(page, 'shape')).transform.y?.k?.length).toBe(3);
    await stopped(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
