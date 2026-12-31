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

/** The captions' own findings come first (V2.9.137); pauses by sound are one tap further. */
async function openBySound(page) {
  await page.locator('#clean-up-by-sound').click();
  // The loudness was already asked for when the tool opened.
  await expect(page.locator('#silence-list')).toBeVisible({ timeout: 20000 });
}

const length = (page) => page.evaluate(() => +window.__timelineClock.getTimelineDuration().toFixed(2));
const rows = (page) => page.locator('#silence-list li');

test('pauses are found and listed for review; untick, nudge, preview, remove in one edit, undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await showTool(page, 'Pauses');
  await expect(page.locator('#clean-up')).toBeVisible();
  await openBySound(page);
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
  await openBySound(page);
  await expect(rows(page)).toHaveCount(2, { timeout: 20000 });
  await rows(page).nth(0).getByRole('checkbox').uncheck();
  await page.locator('#silence-min').fill('2');
  await expect(rows(page)).toHaveCount(1); // only the dead air is 2s+
  await page.locator('#silence-reset').click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('#silence-summary')).toContainText('2 ticked');
});

// V2.9.137 — pauses AND things said twice, found from the captions on their own.
test('clean up: found without asking, one tap from Captions, blended cuts, one Undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  // "We had a very good day. / We had a very long day." is one thing said twice; then two pauses.
  await page.evaluate(() => {
    const words = [];
    const say = (text, from, to) => { const list = text.split(' '); const step = (to - from) / list.length; list.forEach((word, i) => words.push({ word, start: from + i * step, end: from + (i + 1) * step - 0.03 })); };
    say('We had a very good day.', 0.05, 1.9);
    say('We had a very long day.', 2.25, 3.95);
    say('Then we went home', 4.55, 5.95);
    say('and slept for hours.', 7.05, 8.45);
    say('Good night.', 11.05, 11.95);
    window.__updateState({ words }, { recordHistory: false });
  });
  await showTool(page, 'Text');
  await expect(page.locator('#clean-up-hint')).toContainText('repeat');
  await page.locator('#clean-up-hint').getByRole('button', { name: 'Clean up' }).click();
  const list = page.locator('#clean-up-list li');
  await expect(page.locator('#clean-up-list')).toContainText('We had a very good day.');
  await expect(page.locator('[data-clean-up="repeat"]')).toHaveCount(1);
  await expect(page.locator('#clean-up-summary')).toContainText('1 repeat found');

  // Kept: a pause unticked stays.
  const n = await list.count();
  await list.nth(n - 1).getByRole('checkbox').uncheck();
  await expect(page.locator('#clean-up-summary')).toContainText(`${n - 1} ticked`);
  await list.nth(n - 1).getByRole('checkbox').check();

  await page.locator('#clean-up-preview').click();
  await expect(page.locator('#clean-up-preview')).toHaveText('Stop preview');
  expect(await length(page)).toBeLessThan(9.5);
  await page.locator('#clean-up-preview').click();
  await expect.poll(() => length(page)).toBe(12);

  await page.locator('#clean-up-apply').click();
  await expect(page.getByText(/^Took out .*1 repeat/)).toBeVisible({ timeout: 20000 });
  expect(await length(page)).toBeLessThan(9.5);
  // Only what was left alone (a cut that would be seen) is still listed.
  await expect(page.locator('[data-clean-up="repeat"]')).toHaveCount(0);
  const joins = await page.evaluate(() => Object.values(window.__appState.cutEffects?.bySegment || {}).map((f) => [f.type, !!f.warp]));
  expect(joins.length).toBeGreaterThanOrEqual(1);
  expect(joins.every(([type, bend]) => type === 'tr-smooth' && bend)).toBe(true);
  await page.keyboard.press('Control+z');
  await expect.poll(() => length(page)).toBe(12);
  expect(await page.evaluate(() => window.__appState.cutEffects)).toBeFalsy();
  expect(errors).toEqual([]);
});

test('clean up still works when the server cannot match the pictures, and says so', async ({ page }) => {
  await page.route('**/api/upload/joins/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: 'Cannot POST' }));
  await open(page);
  await showTool(page, 'Pauses');
  await expect(page.locator('#clean-up-list')).toBeVisible();
  await page.locator('#clean-up-apply').click();
  await expect(page.getByText(/could not be smoothed right now/)).toBeVisible();
  expect(await length(page)).toBeLessThan(10);
});
