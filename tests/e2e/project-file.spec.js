// A PROJECT AS ONE FILE (V2.9.129): saved from its menu, opened on another
// computer (a browser with nothing in it), everything there: the edits, the
// video, the cut-out person. A wrong or broken file says so and adds nothing.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { execFileSync } from 'child_process';

const ffmpeg = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
const ready = (page) => page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0, null, { timeout: 60000 });

test('saved on one computer, opened on another, whole; a wrong file is refused', async ({ page, browser }, info) => {
  test.setTimeout(120000);
  const video = info.outputPath('clip.mp4');
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=180x320:r=25:d=3', '-f', 'lavfi', '-i', 'sine=d=3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video]);
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(video);
  await ready(page);
  const inApp = (p, fn, arg) => p.evaluate(async ([src, a]) => {
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/js/projectPersistence.js')) || '/src/js/projectPersistence.js';
    // eslint-disable-next-line no-new-func
    return new Function('m', 'a', `return (${src})(m, a)`)(await import(url), a);
  }, [fn.toString(), arg]);
  await page.evaluate(() => window.__textElements.addTextElement({ text: 'KEPT', start: 0.5 }));
  await inApp(page, (m) => m.putAnalysisFile('mask', new Blob(['the cut-out'])));
  await page.locator('#project-title-input').fill('My edit: one');
  await page.locator('#project-title-input').press('Enter');
  await page.waitForTimeout(1200);
  await Promise.all([page.waitForEvent('load'), page.locator('#btn-toolbar-projects').click()]);
  await page.locator('[data-project-menu]').first().click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="save-file"]').click()]);
  expect(download.suggestedFilename()).toBe('My edit one.bhynd');
  const file = info.outputPath('My edit one.bhynd');
  await download.saveAs(file);
  expect(fs.readFileSync(file).includes('@')).toBe(fs.readFileSync(video).includes('@')); // no account in it

  const other = await browser.newContext({ storageState: info.project.use.storageState, baseURL: info.project.use.baseURL, viewport: { width: 1400, height: 900 } });
  const there = await other.newPage();
  await there.goto('/?splash=0');
  // The wrong ones first.
  const broken = info.outputPath('broken.bhynd');
  fs.writeFileSync(broken, fs.readFileSync(file).subarray(0, 3000));
  await there.locator('#open-project-file').setInputFiles(video);
  await expect(there.locator('#project-file-problem')).toContainText('not a bhYnd project file');
  await there.getByRole('button', { name: 'OK' }).click();
  await there.locator('#open-project-file').setInputFiles(broken);
  await expect(there.locator('#project-file-problem')).toContainText('incomplete');
  await there.getByRole('button', { name: 'OK' }).click();
  await expect(there.locator('[data-project-card]')).toHaveCount(0);

  await there.locator('#open-project-file').setInputFiles(file);
  await ready(there);
  await expect(there.locator('#project-title-input')).toHaveValue('My edit: one');
  expect(await there.evaluate(() => window.__appState.textElements.map((t) => t.text))).toEqual(['KEPT']);
  expect(await inApp(there, async (m) => (await m.getAnalysisFile('mask')).text())).toBe('the cut-out');
  await other.close();
});
