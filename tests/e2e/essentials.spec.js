// THE EVERYDAY THINGS (V2.9.139): several videos in one, your voice recorded in
// the app, music under talk, a word fixed everywhere, the language spoken, the
// subtitle file and the cover picture. Everything goes to the real server except
// what is said in the video, which is answered here.
//
// Needs `npm run dev:all` (backend + :5173).
import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { showTool } from './helpers/dock.js';

// A microphone that plays beeps, already allowed.
test.use({ launchOptions: async ({ launchOptions }, use) => use({ ...launchOptions, args: [...(launchOptions?.args || []), '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }) });
const APP_URL = 'http://localhost:5173/?splash=0';
const here = path.dirname(fileURLToPath(import.meta.url));
const ffmpeg = createRequire(path.join(here, '../../backend/package.json'))('ffmpeg-static');
test.describe.configure({ timeout: 90 * 1000 });
test.use({ actionTimeout: 15000 });

let dir;
const ff = (...a) => { const r = spawnSync(ffmpeg, ['-v', 'error', '-y', ...a]); if (r.status) throw new Error(r.stderr.toString()); };
test.beforeAll(async ({}, info) => {
  dir = info.outputPath('clips'); fs.mkdirSync(dir, { recursive: true });
  const clip = (name, color, size, d) => ff('-f', 'lavfi', '-i', `color=${color}:s=${size}:r=30:d=${d}`, '-f', 'lavfi', '-i', `sine=440:d=${d}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(dir, name));
  clip('red.mp4', 'red', '180x320', 4); clip('blue.mp4', 'blue', '320x180', 3); clip('green.mp4', 'lime', '180x320', 2);
  ff('-f', 'lavfi', '-i', 'sine=200:d=20', path.join(dir, 'song.mp3'));
  fs.writeFileSync(path.join(dir, 'broken.mp4'), 'this is not a video');
});
const clip = (n) => path.join(dir, n);

const SAID = 'Hello, I am Shivon. My friends call me Shivon too.'.split(' ');
const wordsFrom = (from) => SAID.map((word, i) => ({ word, wordIndex: i, start: +(from + 0.2 + i * 0.25).toFixed(3), end: +(from + 0.4 + i * 0.25).toFixed(3) }));
async function open(page, files, { size = { width: 1400, height: 900 }, asked = [] } = {}) {
  await page.setViewportSize(size);
  await page.route('**/api/upload/transcribe', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}'); asked.push(body);
    const words = wordsFrom(body.from || 0);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, baseName: body.baseName, words, phrases: [{ start: words[0].start, end: words[3].end, words: words.slice(0, 4) }, { start: words[4].start, end: words[9].end, words: words.slice(4) }], contentEvents: [], visualSuggestions: [], analysisError: null }) });
  });
  await page.goto(APP_URL);
  await page.locator('#video-file-input').setInputFiles(files);
  if (!Array.isArray(files)) await ready(page);
}
const ready = (page) => expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 60000 });
const captions = async (page) => { await showTool(page, 'Text'); await page.locator('#generate-captions').getByRole('button', { name: 'Plain captions' }).click(); await expect(page.locator('#generate-captions')).toHaveCount(0, { timeout: 15000 }); };
const pieces = (page) => page.evaluate(() => (window.__appState.videoEdits?.segments || []).map((s) => [s.sourceIn, s.sourceOut].map((v) => +v.toFixed(1))));
const words = (page) => page.evaluate(() => window.__appState.words.map((w) => w.word));
const music = async (page) => { const [f] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Import audio file' }).click()]); await f.setFiles(clip('song.mp3')); };
const save = async (page, press) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), press()]); const to = path.join(dir, `${Date.now()}-${d.suggestedFilename()}`); await d.saveAs(to); return { name: d.suggestedFilename(), to }; };

test('several videos chosen at once: put in order, joined, each a piece of its own', async ({ page }) => {
  await open(page, [clip('red.mp4'), clip('blue.mp4'), clip('green.mp4')]);
  const rows = page.locator('[data-join-item]');
  await expect(rows).toHaveCount(3);
  await rows.nth(2).getByRole('button', { name: /up|earlier/i }).click();
  await expect(rows.nth(1)).toContainText('green');
  await page.locator('#join-go').click();
  await ready(page);
  await expect(page.locator('#join-sheet')).toHaveCount(0, { timeout: 30000 });
  await expect.poll(() => pieces(page)).toEqual([[0, 4], [4, 6], [6, 9]]);
  // Still there after a reload.
  await page.waitForTimeout(2500);
  await page.reload(); await page.waitForTimeout(1500);
  if (!(await page.locator('#state-video.active').count())) await page.locator('[data-project-id], .project-card').first().click();
  await ready(page);
  await expect.poll(() => pieces(page)).toEqual([[0, 4], [4, 6], [6, 9]]);
});

test('the shape can be chosen, and videos can fill it; all of it is in view afterwards', async ({ page }) => {
  await open(page, [clip('red.mp4'), clip('blue.mp4')]);
  await page.locator('#join-shape [data-value="1:1"]').click();
  await page.locator('#join-fill [data-value="fill"]').click();
  await page.locator('#join-go').click();
  await ready(page);
  await expect(page.locator('#join-sheet')).toHaveCount(0, { timeout: 30000 });
  await expect.poll(() => page.evaluate(() => { const v = document.getElementById('preview-video'); return v.videoWidth / v.videoHeight; })).toBeCloseTo(1, 1);
  // Both videos and the join between them, and the "+" for the next one.
  await expect(page.locator('.timeline-cut-join')).toBeInViewport();
  const room = await page.evaluate(() => { const s = document.querySelector('.timeline-scroll'); return s.scrollWidth - s.clientWidth; });
  expect(room).toBeLessThan(3);
  await expect(page.locator('#timeline-next-video-btn')).toBeInViewport();
});

test('a video brought into Media: asked where it goes, and "after" makes it the next part', async ({ page }) => {
  await open(page, clip('red.mp4'));
  const pick = async () => { const [c] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#media-import').click()]); await c.setFiles(clip('green.mp4')); };
  await pick();
  await page.locator('#where-cancel').click();
  await expect(page.locator('.media-tile')).toHaveCount(0);
  await pick();
  await page.locator('#where-next').click();
  await expect.poll(() => pieces(page), { timeout: 60000 }).toEqual([[0, 4], [4, 6]]);
  // The white "+" stays in view when the timeline is zoomed in and scrolled.
  for (let i = 0; i < 4; i += 1) await page.locator('.timeline-zoom-btn').last().click();
  await page.evaluate(() => { document.querySelector('.timeline-scroll').scrollLeft = 300; });
  const at = await page.evaluate(() => { const b = document.getElementById('timeline-next-video-btn').getBoundingClientRect(); const s = document.querySelector('.timeline-scroll').getBoundingClientRect(); return s.right - b.right; });
  expect(at).toBeGreaterThan(0); expect(at).toBeLessThan(40);
  const [again] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#timeline-next-video-btn').click()]);
  await again.setFiles(clip('blue.mp4'));
  await expect.poll(() => pieces(page), { timeout: 60000 }).toEqual([[0, 4], [4, 6], [6, 9]]);
});

test('a video that cannot be read is named, and the rest still works', async ({ page }) => {
  await open(page, [clip('red.mp4'), clip('broken.mp4')]);
  await page.locator('#join-go').click();
  await expect(page.locator('#join-error')).toContainText('broken.mp4', { timeout: 30000 });
  await page.locator('#join-cancel').click();
  await expect(page.locator('#join-sheet')).toHaveCount(0);
});

test('another video added to a project: captions stay, the new part gets its own, one undo takes it off', async ({ page }) => {
  const asked = [];
  await open(page, clip('red.mp4'), { asked });
  await captions(page);
  const before = await words(page);
  await showTool(page, 'Video');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#add-video').click()]);
  await chooser.setFiles(clip('blue.mp4'));
  await expect.poll(() => pieces(page), { timeout: 60000 }).toEqual([[0, 4], [4, 7]]);
  await expect.poll(() => words(page), { timeout: 20000 }).toHaveLength(before.length * 2);
  expect(asked[1].from).toBeCloseTo(4, 1);
  const state = await page.evaluate(() => ({ later: window.__appState.words[10].start, events: window.__captionEvents.getCaptionEvents().map((e) => [e.start, (e.wordIndices || e.words?.map((w) => w.wordIndex))?.[0]]), length: document.getElementById('preview-video').duration }));
  expect(state.later).toBeCloseTo(4.2, 1); expect(state.length).toBeGreaterThan(6.8);
  expect(state.events).toHaveLength(4);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await pieces(page)).length).toBeLessThan(2);
  expect((await words(page)).slice(0, before.length)).toEqual(before);
});

test('the language chosen is sent and remembered; a word is fixed everywhere, remembered, and used next time', async ({ page }) => {
  const asked = [];
  await open(page, clip('red.mp4'), { asked });
  await showTool(page, 'Text');
  await page.locator('#caption-language').selectOption('yo');
  await captions(page);
  expect(asked[0].language).toBe('yo');
  await showTool(page, 'Transcript');
  const chip = page.locator('#transcript-words-container [data-word-index="3"] [contenteditable]');
  await chip.click(); await page.keyboard.press('Control+a'); await page.keyboard.type('Siobhan.');
  await page.evaluate(() => document.activeElement.blur());
  await expect(page.locator('#spelling-offer')).toContainText('1 more place');
  await page.locator('#spelling-fix').click();
  await expect(page.locator('#spelling-offer')).toHaveCount(0);
  expect((await words(page)).filter((w) => /Siobhan/.test(w))).toHaveLength(2);
  await expect(page.locator('#spelling-list')).toContainText('1');
  // A new video, after a reload: the language is still chosen, the name already right.
  await open(page, clip('green.mp4'), { asked });
  await captions(page);
  expect(asked.at(-1).language).toBe('yo'); expect(asked.at(-1).spellings).toEqual([{ from: 'Shivon', to: 'Siobhan' }]);
  expect(await words(page)).toEqual(SAID.map((w) => w.replace('Shivon', 'Siobhan')));
  expect(await page.evaluate(() => JSON.stringify(window.__captionEvents.getCaptionEvents()))).not.toContain('Shivon');
});

test('subtitle files and the cover picture are saved, named after the video', async ({ page }) => {
  await open(page, clip('red.mp4'));
  await captions(page);
  await showTool(page, 'Transcript');
  const srt = await save(page, () => page.locator('#subtitles-srt').click());
  expect(srt.name).toBe('red.srt');
  expect(fs.readFileSync(srt.to, 'utf8')).toMatch(/^1\r\n00:00:00,200 --> 00:00:0\d,\d{3}\r\nHello, I am Shivon\.\r\n\r\n2\r\n/);
  expect(fs.readFileSync((await save(page, () => page.locator('#subtitles-vtt').click())).to, 'utf8')).toMatch(/^WEBVTT\n\n/);
  expect(fs.readFileSync((await save(page, () => page.locator('#subtitles-txt').click())).to, 'utf8')).toBe(`${SAID.join(' ')}\n`);
  await showTool(page, 'Video');
  const cover = await save(page, () => page.locator('#cover-save').click());
  expect(cover.name).toBe('red cover.jpg');
  const raw = spawnSync(ffmpeg, ['-v', 'error', '-i', cover.to, '-vf', 'crop=4:4:20:20,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout;
  expect(raw[0]).toBeGreaterThan(230); expect(raw[1]).toBeLessThan(30);
  await expect(page.locator('#cover-picture')).toBeVisible();
});

test('your voice lands where you started talking, and music drops under it', async ({ page }) => {
  await open(page, clip('red.mp4'));
  await showTool(page, 'Audio');
  await music(page);
  await expect.poll(() => page.evaluate(() => window.__appState.audioTracks.length), { timeout: 20000 }).toBe(1);
  expect(await page.evaluate(() => window.__getStyleParams().audio.duck)).toBeNull();
  await page.evaluate(() => { document.getElementById('preview-video').currentTime = 1; });
  await page.waitForTimeout(400);
  await page.locator('#record-voice').click();
  const bar = page.locator('#recording-bar');
  await expect(bar).toHaveAttribute('data-status', 'recording', { timeout: 15000 });
  expect(await page.evaluate(() => document.getElementById('preview-video').muted)).toBe(true);
  await page.waitForTimeout(1500);
  await page.locator('#recording-stop').click();
  await expect(bar).toHaveAttribute('data-status', 'done', { timeout: 20000 });
  const { voice, duck, muted } = await page.evaluate(() => ({ voice: window.__appState.audioTracks.find((t) => t.recorded), duck: window.__getStyleParams().audio.duck, muted: document.getElementById('preview-video').muted }));
  expect(muted).toBe(false);
  expect(voice.startTime).toBeCloseTo(1, 1); expect(voice.trimStart).toBeLessThan(1);
  expect((voice.trimEnd ?? voice.sourceDuration) - voice.trimStart).toBeGreaterThan(1.1);
  expect(duck.tracks).toHaveLength(1); expect(duck.tracks[0]).not.toBe(voice.id); expect(duck.spans[0][0]).toBeCloseTo(1, 1);
  await page.locator('#recording-again').click();
  await expect(bar).toHaveAttribute('data-status', /countdown|recording/, { timeout: 15000 });
  expect(await page.evaluate(() => window.__appState.audioTracks.length)).toBe(1);
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await showTool(page, 'Audio');
  await expect(page.locator('#auto-duck-card')).toBeVisible();
});

test('music goes down under the words, as much as chosen, or not at all', async ({ page }) => {
  await open(page, clip('red.mp4'));
  await captions(page);
  await showTool(page, 'Audio');
  await music(page);
  const duck = () => page.evaluate(() => window.__getStyleParams().audio.duck);
  await expect.poll(async () => (await duck())?.level, { timeout: 20000 }).toBe(0.35);
  await page.locator('#auto-duck-card').getByText('A lot').click();
  await expect.poll(async () => (await duck())?.level).toBe(0.18);
  await page.locator('#auto-duck').evaluate((el) => el.click());
  await expect.poll(duck).toBeNull();
});

test('a phone: the sheet, the cards and the recording bar all fit', async ({ browser }) => {
  // A touch screen: its buttons are bigger. And a phone's long file names.
  const context = await browser.newContext({ storageState: test.info().project.use.storageState, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  const long = clip('a very long name straight from the camera roll 2026-12-31.mp4'); fs.copyFileSync(clip('green.mp4'), long);
  const size = { width: 390, height: 844 };
  await open(page, [clip('red.mp4'), long], { size });
  const fits = async (sel) => { const b = await page.locator(sel).boundingBox(); expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(391); expect(b.y + b.height).toBeLessThanOrEqual(845); };
  await fits('#join-sheet'); await fits('#join-go'); await fits('[data-join-item]:last-child button:last-of-type');
  await page.locator('#join-go').click(); await ready(page);
  await expect(page.locator('#join-sheet')).toHaveCount(0, { timeout: 30000 });
  await showTool(page, 'Audio');
  await page.locator('#record-voice').scrollIntoViewIfNeeded();
  await page.locator('#record-voice').click();
  await expect(page.locator('#recording-bar')).toHaveAttribute('data-status', 'recording', { timeout: 15000 });
  await fits('#recording-bar'); await fits('#recording-stop');
  await page.locator('#recording-cancel').click();
  await showTool(page, 'Video');
  await page.locator('#cover-save').scrollIntoViewIfNeeded();
  await fits('#add-video-card');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await context.close();
});

test('the finished file: both videos, and the music really is lower under the words', async ({ page }) => {
  await open(page, [clip('red.mp4'), clip('green.mp4')]);
  await page.locator('#join-go').click(); await ready(page);
  await expect(page.locator('#join-sheet')).toHaveCount(0, { timeout: 30000 });
  await captions(page);
  await showTool(page, 'Audio');
  await music(page);
  await expect.poll(() => page.evaluate(() => window.__getStyleParams().audio.duck?.level), { timeout: 20000 }).toBe(0.35);
  const { to } = await save(page, async () => {
    await page.locator('#btn-toolbar-export').click();
    if (await page.locator('#export-dialog').isVisible().catch(() => false)) await page.locator('#export-dialog-go').click();
  });
  // The song is a 200 Hz note, the videos' own sound 440.
  const song = (from) => { const s = spawnSync(ffmpeg, ['-v', 'error', '-i', to, '-ac', '1', '-ar', '48000', '-ss', String(from), '-t', '0.5', '-f', 's16le', '-']).stdout; let a = 0; let b = 0; for (let i = 0; i + 1 < s.length; i += 2) { const w = (i / 2 / 48000) * 2 * Math.PI * 200; a += s.readInt16LE(i) * Math.cos(w); b += s.readInt16LE(i) * Math.sin(w); } return Math.hypot(a, b); };
  expect(song(1.2) / song(4.5)).toBeGreaterThan(0.25); expect(song(1.2) / song(4.5)).toBeLessThan(0.45);
  const colour = (at) => [...spawnSync(ffmpeg, ['-v', 'error', '-ss', String(at), '-i', to, '-frames:v', '1', '-vf', 'crop=4:4:20:20,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout];
  expect(colour(3)[0]).toBeGreaterThan(200); expect(colour(3)[1]).toBeLessThan(60);
  expect(colour(5)[1]).toBeGreaterThan(200); expect(colour(5)[0]).toBeLessThan(60);
});
