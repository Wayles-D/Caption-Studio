/**
 * WHAT THE EDITOR SAYS (V2.9.145): messages and the ring of the smoother copy
 * never cover the video; the ring shows how far it is; a press closes a message.
 * The server's answers are made up here, so each state can be looked at.
 */
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const ffmpeg = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
const APP_URL = 'http://localhost:5173/?splash=0';
const clip = (testInfo, codec) => {
  const file = testInfo.outputPath(`${codec}.mp4`); fs.mkdirSync(path.dirname(file), { recursive: true });
  execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=30:d=4', '-f', 'lavfi', '-i', 'sine=440:d=4', '-c:v', codec, '-preset', 'ultrafast', ...(codec === 'libx265' ? ['-tag:v', 'hvc1'] : []), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file], { stdio: 'ignore' });
  return file;
};
const clear = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

for (const [name, viewport] of [['computer', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  test(`on a ${name} the message and the ring leave the video clear`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    let answer = { status: 'pending', share: 0.4 };
    await page.route('**/api/upload/proxy/*', (r) => r.fulfill({ json: { success: true, ...answer } }));
    await page.goto(APP_URL);
    await page.locator('#video-file-input').setInputFiles(clip(testInfo, 'libx264'));
    const shown = page.locator('[data-shown="true"] #app-toast');
    await expect(shown).toContainText('Your video is in');
    await expect(page.locator('#preview-notice')).toContainText('40%');
    await expect(page.locator('#preview-wait'), 'the picture is there: nothing in its place').toHaveCount(0);
    await page.waitForTimeout(700);
    const video = await page.locator('#preview-video').boundingBox();
    expect(clear(await shown.boundingBox(), video), 'the message is off the video').toBe(true);
    expect(clear(await page.locator('#preview-notice').boundingBox(), video), 'so is the ring').toBe(true);

    await shown.click();
    await expect(shown, 'a press closes it').toHaveCount(0);
    await page.locator('#preview-notice').click();
    await expect(shown).toContainText('Keep editing');

    answer = { status: 'failed', error: 'x' };
    await expect(shown).toContainText('could not be made', { timeout: 8000 });
    await expect(page.locator('#preview-notice')).toHaveCount(0);
  });
}

test('a video the browser cannot show has the ring in its place until the copy comes', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let held = true;
  await page.route('**/api/upload/proxy/*', (r) => (held ? r.fulfill({ json: { success: true, status: 'pending', share: 0.5 } }) : r.continue()));
  await page.goto(APP_URL);
  await page.locator('#video-file-input').setInputFiles(clip(testInfo, 'libx265'));
  await expect(page.locator('#preview-wait')).toContainText('50%', { timeout: 20000 });
  held = false;
  await expect(page.locator('#preview-wait')).toHaveCount(0, { timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0, null, { timeout: 20000 });
  await expect(page.locator('#preview-notice')).toHaveCount(0, { timeout: 8000 });
});
