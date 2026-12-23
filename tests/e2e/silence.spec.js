// V2.5.0 stage 6 — silence detection, in the real editor: found, reviewed,
// previewed, applied as one edit and undone.
//
// The server's copy of the upload is a 12s video whose sound is made to a
// known layout: "speech" (tones) over a quiet room, with a 1s pause at 6–7s
// and 2.5s of dead air at 8.5–11s (and a short gap and a breath that must not
// be proposed at the default settings). The editor plays the demo video.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';
const API = process.env.VITE_API_URL || 'http://localhost:5050';
const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const ID = '6f1c2d3e-4a5b-4c6d-8e7f-00000000b501';

const SPEECH = [[0, 2], [2.2, 4], [4.5, 6], [7, 8.5], [11, 12]];

test.beforeAll(async ({ request }) => {
  const up = await request.get(`${API}/api/upload/info/x`).then(() => true, () => false);
  test.skip(!up, 'needs the backend running (npm run dev:backend)');
  const ffmpeg = spawnSync('node', ['-e', "import('ffmpeg-static').then(m=>console.log(m.default))"], { cwd: path.join(ROOT, 'backend'), encoding: 'utf8' }).stdout.trim();
  const between = (a, b) => `between(t\\,${a}\\,${b - 0.001})`;
  const expr = `(${SPEECH.map(([a, b]) => between(a, b)).join('+')})*0.07*sin(2*PI*220*t)`;
  const out = path.join(ROOT, 'backend', 'uploads', `${ID}.mp4`);
  const r = spawnSync(ffmpeg, ['-y', '-v', 'error', '-i', path.join(ROOT, 'public', 'demo-video.mp4'),
    '-f', 'lavfi', '-i', `aevalsrc=${expr}:s=48000:d=12`,
    '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.0007:sample_rate=48000:duration=12:seed=3',
    '-filter_complex', '[1:a][2:a]amix=inputs=2:normalize=0[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-shortest', out]);
  if (r.status !== 0) throw new Error(r.stderr.toString());
});

async function open(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL);
  await page.evaluate(() => localStorage.removeItem('bhynd-silence'));
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate(({ id, speech }) => {
    document.getElementById('preview-video').muted = true;
    const words = speech.map(([a, b], i) => ({ word: `word${i}`, start: a + 0.05, end: b - 0.05 }));
    window.__updateState({ words, baseName: id }, { recordHistory: false });
  }, { id: ID, speech: SPEECH });
}

const length = (page) => page.evaluate(() => +window.__timelineClock.getTimelineDuration().toFixed(2));
const rows = (page) => page.locator('#silence-list li');

test('pauses are found and listed for review; untick, nudge, preview, remove in one edit, undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await showTool(page, 'Pauses');
  await expect(page.locator('#silence-panel')).toBeVisible();
  await page.locator('#silence-find').click();
  await expect(rows(page)).toHaveCount(2, { timeout: 20000 });
  await expect(rows(page).nth(0)).toContainText('Pause');
  await expect(rows(page).nth(1)).toContainText('Dead air');
  await expect(page.locator('#silence-summary')).toContainText('2 found · 2 ticked');
  // Marked on the video strip while the panel is open.
  await expect(page.locator('.timeline-silence-mark.is-ticked')).toHaveCount(2);

  // Untick the pause: only the dead air is left to remove, and the decision is kept.
  await rows(page).nth(0).getByRole('checkbox').uncheck();
  await expect(page.locator('#silence-summary')).toContainText('1 ticked');
  await expect(page.locator('.timeline-silence-mark.is-ticked')).toHaveCount(1);
  const kept = await page.evaluate((id) => JSON.parse(localStorage.getItem('bhynd-silence')).state.reviews[id], ID);
  expect(Object.values(kept.decisions).some((d) => d.ticked === false)).toBe(true);

  // Nudge the dead air's end 0.05s earlier.
  const before = await rows(page).nth(1).textContent();
  await rows(page).nth(1).getByRole('button', { name: 'Move the end earlier' }).click();
  const after = await rows(page).nth(1).textContent();
  console.log('dead air before/after nudge:', before, '|', after);
  expect(after).not.toBe(before);
  const deadAir = await page.evaluate(() => {
    const text = document.querySelectorAll('#silence-list li')[1].textContent;
    const m = text.match(/(\d+):(\d+\.\d+) – (\d+):(\d+\.\d+)/);
    return { start: +m[1] * 60 + +m[2], end: +m[3] * 60 + +m[4] };
  });
  console.log('dead air to remove:', JSON.stringify(deadAir));
  expect(deadAir.start).toBeGreaterThan(8.5);
  expect(deadAir.end).toBeLessThan(11);
  const cutLength = +(deadAir.end - deadAir.start).toFixed(2);

  // Preview: the result plays; stopping puts it all back.
  await page.locator('#silence-preview').click();
  await expect.poll(() => length(page)).toBeCloseTo(12 - cutLength, 1);
  await expect(page.locator('#silence-preview')).toHaveText('Stop preview');
  await page.locator('#silence-preview').click();
  await expect.poll(() => length(page)).toBe(12);

  // Remove: one edit; the row says removed; one Undo brings it back.
  await page.locator('#silence-apply').click();
  await expect.poll(() => length(page)).toBeCloseTo(12 - cutLength, 1);
  await expect(rows(page).nth(1)).toContainText('removed');
  await expect(page.getByText(/Removed 1 pause/)).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(() => length(page)).toBe(12);
  await expect(rows(page).nth(1)).not.toContainText('removed');
  expect(errors).toEqual([]);
});

test('Start over forgets the decisions and the settings', async ({ page }) => {
  await open(page);
  await showTool(page, 'Pauses');
  await page.locator('#silence-find').click();
  await expect(rows(page)).toHaveCount(2, { timeout: 20000 });
  await rows(page).nth(0).getByRole('checkbox').uncheck();
  await page.locator('#silence-min').fill('2');
  await expect(rows(page)).toHaveCount(1); // only the dead air is 2s+
  await page.locator('#silence-reset').click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('#silence-summary')).toContainText('2 ticked');
});
