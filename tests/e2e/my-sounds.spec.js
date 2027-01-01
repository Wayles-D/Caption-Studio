// MY SOUNDS (V2.9.143): kept for every project. One made with ElevenLabs is
// kept by itself, another with its star; both are there in a new project, and
// one taken out stays out. Needs the backend for its uploads.
import { test, expect } from '@playwright/test';
import fs from 'fs';

const wav = (name) => ({ name, mimeType: 'audio/wav', buffer: fs.readFileSync(new URL(`../../public/sounds/${name === 'Hen.wav' ? 'bh-camera-shutter' : 'bh-ui-open'}.wav`, import.meta.url)) });
const ready = (page) => page.waitForFunction(() => document.getElementById('preview-video')?.duration > 5);
const bring = (page, file, details) => page.evaluate(async ([name, bytes, d]) => {
  const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/js/components/mediaLibrary.js')) || '/src/js/components/mediaLibrary.js';
  const m = await import(url);
  await m.importMediaFiles([new File([Uint8Array.from(bytes)], name, { type: 'audio/wav' })], { details: d });
}, [file.name, [...file.buffer], details]);

test('a made sound is kept by itself, another with its star, in every project; taken out stays out', async ({ page }) => {
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await ready(page);
  await page.locator('#media-filter-sfx').click();
  await expect(page.locator('#my-sounds')).toContainText('are kept here, for every project');
  await bring(page, wav('Hen.wav'), { role: 'sfx', madeWith: 'elevenlabs' });
  await bring(page, wav('Door.wav'), { role: 'sfx' });
  const rows = page.locator('.my-sound');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Hen');
  await page.getByRole('button', { name: 'Keep Door.wav in My sounds' }).click();
  await expect(rows).toHaveCount(2);
  await page.waitForTimeout(1200);

  // Another project: both are there, and one goes on the video from here.
  await Promise.all([page.waitForEvent('load'), page.locator('#btn-toolbar-projects').click()]);
  await page.getByText('Try Demo Video').click();
  await ready(page);
  await expect(page.locator('.media-tile[data-kind="audio"]')).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(2); });
  const effects = () => page.evaluate(() => window.__appState.soundEvents.filter((e) => e.userSound).map((e) => [e.userSound.name, Math.round(e.startTime)]));
  await page.getByRole('button', { name: 'Add Hen at the playhead' }).click();
  await expect.poll(effects).toEqual([['Hen.wav', 2]]);
  await expect(page.getByRole('button', { name: 'Take Hen.wav out of My sounds' })).toHaveAttribute('aria-pressed', 'true');
  // Used again, it is not brought in twice.
  await page.getByRole('button', { name: 'Add Hen at the playhead' }).click();
  await expect.poll(async () => (await effects()).length).toBe(2);
  expect(await page.evaluate(() => window.__appState.mediaLibrary.length)).toBe(1);

  await page.getByRole('button', { name: 'Take Hen out of My sounds' }).click();
  await expect(rows).toHaveCount(1);
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Door');
  expect(errs).toEqual([]);
});
