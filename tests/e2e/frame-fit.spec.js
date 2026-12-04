// THE FRAME FILLS THE ROOM IT HAS (V2.9.24): with a side panel open on a
// tablet or an unfolded phone, the video's frame is as big as the space left
// of the panel allows — for every canvas shape. (It used to count the panel
// twice and shrink a 9:16 frame to 40px wide at 1024 × 768.)
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { openTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });

test('with the Project panel open, the frame fills the height left of it, for 9:16, 16:9, 1:1 and 4:5', async ({ page }) => {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await openTool(page, 'Video');
  const panel = page.locator('#desktop-side-panel');
  await expect(panel).toBeVisible();
  for (const ratio of ['9:16', '16:9', '1:1', '4:5']) {
    await page.evaluate((r) => window.__updateState({ composition: { ...(window.__appState.composition || {}), aspectRatio: r } }, { recordHistory: false }), ratio);
    await page.waitForTimeout(700);
    const { frame, panelLeft, stage } = await page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const main = document.querySelector('.phone-frame').parentElement.parentElement;
      const cs = getComputedStyle(main);
      return {
        frame: box(document.getElementById('state-video')),
        panelLeft: box(document.getElementById('desktop-side-panel')).left,
        stage: box(main).height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
      };
    });
    // Never under the panel, and as tall as the room allows (or as wide, for a wide canvas).
    expect(frame.right, `${ratio} clear of the panel`).toBeLessThanOrEqual(panelLeft);
    const tallEnough = frame.height >= stage - 12;
    const wideEnough = frame.width >= panelLeft - 60;
    expect(tallEnough || wideEnough, `${ratio} fills the room (${Math.round(frame.width)} × ${Math.round(frame.height)})`).toBe(true);
  }
});
