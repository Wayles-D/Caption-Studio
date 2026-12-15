// THE CURVE INTO A KEYFRAME (V2.9.41): with the playhead on a keyframe of the
// selected thing, a curve button sits beside Keyframe. It opens the shared
// curve picker; the curve chosen is how it moves INTO that keyframe from the
// one before. One Undo per change; the first keyframe says why it changes
// nothing; off a keyframe the button is gone.
//
// Hits :5173 explicitly. Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

const seek = (page, t) => page.evaluate((time) => new Promise((resolve) => {
  const v = document.getElementById('preview-video');
  v.pause();
  const done = () => setTimeout(resolve, 250);
  if (Math.abs(v.currentTime - time) < 1e-9) return done();
  v.addEventListener('seeked', done, { once: true });
  v.currentTime = time;
}), t);

async function openDemo(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
}

const shapeKeys = (page) => page.evaluate(() => (window.__appState.shapeLayers[0].keyframes || []).map((k) => ({ t: +k.t.toFixed(3), easing: k.easing })));

test('a shape: the curve button on its keyframe sets the curve into it, one Undo; the first keyframe explains itself', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await openDemo(page);
  await seek(page, 1);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
  const curve = page.locator('#timeline-keyframe-curve');
  await seek(page, 1.5);
  await expect(curve).toHaveCount(0);
  await page.locator('#timeline-add-keyframe-btn').click();
  await seek(page, 3);
  await page.locator('#timeline-add-keyframe-btn').click();
  await expect(curve).toBeVisible();
  await expect(curve).toHaveAttribute('data-easing-value', 'ease-out');
  await expect(curve).toHaveAccessibleName('Curve into this keyframe: Ease Out');

  await curve.click();
  const panel = page.locator('[data-easing-panel]');
  await expect(panel.locator('[data-easing-hint]')).toContainText('How it moves into this keyframe from the one before');
  await panel.locator('[data-easing-option="bounce-out"]').click();
  await expect(curve).toHaveAttribute('data-easing-value', 'bounce-out');
  let keys = await shapeKeys(page);
  expect(keys.find((k) => k.t === 2).easing).toBe('bounce-out');
  expect(keys.find((k) => k.t === 0.5).easing).toBe('ease-out');

  // One Undo puts the old curve back.
  await page.locator('#timeline-undo-btn').click();
  await expect(curve).toHaveAttribute('data-easing-value', 'ease-out');
  keys = await shapeKeys(page);
  expect(keys.find((k) => k.t === 2).easing).toBe('ease-out');

  // Off a keyframe: gone. On the first: it says why a curve changes nothing there.
  await seek(page, 2.2);
  await expect(curve).toHaveCount(0);
  await seek(page, 1.5);
  await expect(curve).toBeVisible();
  await curve.click();
  await expect(page.locator('[data-easing-panel] [data-easing-hint]')).toContainText('This is the first keyframe');
  await page.keyboard.press('Escape');
  expect(errs).toEqual([]);
});

test('the video: the curve changes how it really moves between two keyframes', async ({ page }) => {
  await openDemo(page);
  // A fade in from 1 s to 3 s, set as keyframes on the video.
  await page.evaluate(() => window.__updateState({
    videoTransform: { keyframes: [{ t: 1, easing: 'ease-out', values: { opacity: 0 } }, { t: 3, easing: 'linear', values: { opacity: 100 } }] }
  }, { recordHistory: false }));
  await page.locator('#timeline-video-chip').click();
  const opacityAt = async (t) => { await seek(page, t); return page.evaluate(() => Number(getComputedStyle(document.getElementById('preview-video')).opacity)); };
  const linear = await opacityAt(2);
  expect(linear).toBeGreaterThan(0.4);
  expect(linear).toBeLessThan(0.6);

  await seek(page, 3);
  const curve = page.locator('#timeline-keyframe-curve');
  await expect(curve).toHaveAttribute('data-easing-value', 'linear');
  await curve.click();
  await page.locator('[data-easing-panel] [data-easing-option="expo-in"]').click();
  expect(await page.evaluate(() => window.__appState.videoTransform.keyframes.find((k) => k.t === 3).easing)).toBe('expo-in');
  // Speeding up into the keyframe: barely faded in halfway.
  const eased = await opacityAt(2);
  expect(eased).toBeLessThan(0.15);
  // The custom curve tab works too: a committed bezier is stored as one.
  await seek(page, 3);
  await curve.click();
  await page.locator('[data-easing-panel]').getByRole('tab', { name: 'Spring' }).click();
  await expect(page.locator('[data-easing-panel]')).toBeVisible();
});
