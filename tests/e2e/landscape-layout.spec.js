// A PHONE OR FOLDABLE ON ITS SIDE (V2.9.15): the video and the timeline side
// by side — the video used to shrink to nothing under a full-height timeline.
// Every control in reach, at an iPhone Pro Max, a small phone and an unfolded
// foldable turned sideways.
import { test, expect } from '@playwright/test';

const SIZES = [['iPhone 12 Pro Max', 926, 428], ['small phone', 740, 360], ['unfolded foldable', 1100, 520]];

for (const [name, width, height] of SIZES) {
  test(`landscape on a ${name}: the video beside the timeline, controls in reach`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, storageState: 'tests/e2e/auth-state/signed-in.json' });
    const page = await ctx.newPage();
    await page.goto('http://localhost:5173/?splash=0');
    await page.getByText('Try Demo Video').click();
    await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
    await page.waitForTimeout(800);
    const box = (s) => page.locator(s).first().boundingBox();
    const frame = await box('.phone-frame');
    const timeline = await box('#timeline-panel-container');
    // The video is a real size, and the timeline sits to its right.
    expect(frame.height).toBeGreaterThan(height * 0.45);
    expect(timeline.x).toBeGreaterThanOrEqual(frame.x + frame.width - 1);
    expect(timeline.height).toBeGreaterThan(150);
    // The controls are on screen and not under anything.
    for (const s of ['.timeline-play-btn', '#timeline-add-keyframe-btn', '#timeline-video-chip']) {
      const b = await box(s);
      expect(b, s).not.toBeNull();
      const onTop = await page.evaluate(({ sel, x, y }) => !!document.elementFromPoint(x, y)?.closest(sel), { sel: s, x: b.x + b.width / 2, y: b.y + b.height / 2 });
      expect(onTop, `${s} reachable`).toBe(true);
    }
    await ctx.close();
  });
}
