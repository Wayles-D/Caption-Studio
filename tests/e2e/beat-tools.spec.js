import { test, expect } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { drums, toWav } from '../fixtures/rhythmSynth.js';
import { showTool } from './helpers/dock.js';

// EDIT TO THE BEAT (V2.9.67) in the real editor: a clip whose own sound is a
// 120 bpm drum track, its beats found, then the "Edit to the beat" card in
// the Audio panel: zoom, shake and flash on the beats (keyframes / a layer),
// a sound on each beat, keywords said on a beat slamming in, and pictures cut
// beat to beat; each one Undo; and the flash in a real export.
const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-beat-tools-'));
const PICTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'test-image.png');

function drumClip() {
  const { samples, sr, truth } = drums({ bpm: 120, seconds: 8 });
  const wav = path.join(work, 'drums.wav');
  fs.writeFileSync(wav, toWav(samples, sr));
  const clip = path.join(work, 'grey-drums.mp4');
  if (!fs.existsSync(clip)) {
    execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x303030:size=360x640:rate=25:duration=8',
      '-i', wav, '-t', '8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
  }
  return { clip, truth };
}

async function openWithBeats(page) {
  const { clip } = drumClip();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(0); });
  await page.waitForFunction(() => window.__rhythm.describeRhythm().state === 'ready', null, { timeout: 60000 });
  await showTool(page, 'Audio');
  await expect(page.locator('#beat-tools')).toBeVisible();
  await expect(page.locator('#beat-zoom')).toBeEnabled();
}

const beatsIn = (page) => page.evaluate(() => window.__rhythm.getTimelineBeats().map((b) => b.time));
const undo = async (page) => { await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {}); await page.keyboard.press('Control+z'); };

test('zoom, shake and flash land on the beats, and one Undo takes each away', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openWithBeats(page);
  const beats = await beatsIn(page);
  expect(beats.length).toBeGreaterThan(10);
  await expect(page.locator("#beat-count")).toContainText(`${beats.length} beats in this part`);

  // Zoom, every beat: three keys a beat, in on the beat.
  await page.locator('#beat-zoom').click();
  await expect(page.locator('#beat-status')).toHaveText(`Added ${beats.length} zooms. Undo takes them all away.`);
  const keys = await page.evaluate(() => window.__appState.videoTransform.keyframes);
  expect(keys.length).toBe(beats.length * 3);
  const peaks = keys.filter((k) => k.values.scale > 1.05).map((k) => k.t);
  peaks.forEach((t, i) => expect(Math.abs(t - beats[i])).toBeLessThan(0.001));
  await undo(page);
  expect(await page.evaluate(() => (window.__appState.videoTransform?.keyframes || []).length)).toBe(0);

  // Every 2nd beat, strong shake: half as many hits, and it moves.
  await page.locator('#beat-every-two').click();
  await page.locator('#beat-strength-strong').click();
  await page.locator('#beat-shake').click();
  await expect(page.locator('#beat-status')).toContainText(`Added ${Math.ceil(beats.length / 2)} shakes`);
  const moved = await page.evaluate(() => Math.max(...window.__appState.videoTransform.keyframes.map((k) => Math.abs(k.values.positionX || 0))));
  expect(moved).toBeGreaterThan(3);
  await undo(page);
  expect(await page.evaluate(() => (window.__appState.videoTransform?.keyframes || []).length)).toBe(0);

  // Flash: one white layer over the frame, bright on each picked beat.
  const shapesBefore = await page.evaluate(() => (window.__appState.shapeLayers || []).length);
  await page.locator('#beat-flash').click();
  await expect(page.locator('#beat-status')).toContainText('flashes');
  const flash = await page.evaluate(() => window.__appState.shapeLayers.at(-1));
  expect(await page.evaluate(() => window.__appState.shapeLayers.length)).toBe(shapesBefore + 1);
  expect(flash.keyframes.filter((k) => k.values.opacity === 100).length).toBe(Math.ceil(beats.length / 2));
  await undo(page);
  expect(await page.evaluate(() => (window.__appState.shapeLayers || []).length)).toBe(shapesBefore);
  expect(errors).toEqual([]);
});

test('a sound on each beat, and keywords said on a beat slam in', async ({ page }) => {
  await openWithBeats(page);
  const beats = await beatsIn(page);
  await page.locator('#beat-every-bar').click();
  await page.locator('#beat-sound').selectOption('impact-punch');
  await page.locator('#beat-sounds').click();
  const bars = await page.evaluate(() => window.__rhythm.getTimelineBeats().filter((b) => b.type === 'downbeat').map((b) => b.time));
  await expect(page.locator('#beat-status')).toContainText(`Added ${bars.length} sound`);
  const sounds = await page.evaluate(() => window.__appState.soundEvents.map((e) => e.startTime));
  expect(sounds.length).toBe(bars.length);
  sounds.forEach((t, i) => expect(Math.abs(t - bars[i])).toBeLessThan(0.01));
  await undo(page);
  expect(await page.evaluate(() => window.__appState.soundEvents.length)).toBe(0);

  // No keywords yet: said plainly, nothing changes.
  await page.locator('#beat-every-beat').click();
  await page.evaluate(() => window.__updateState({ words: [{ word: 'Hello', start: 0.1, end: 0.3 }] }));
  await page.locator('#beat-pops').click();
  await expect(page.locator('#beat-status')).toHaveText(/There are no keywords yet/);

  // Two keywords on beats, one off the beat, one plain word on a beat.
  await page.evaluate((b) => window.__updateState({ words: [
    { word: 'Faster', start: b[2], end: b[2] + 0.3, isKeyword: true },
    { word: 'than', start: b[3] + 0.25, end: b[3] + 0.4, isKeyword: true },
    { word: 'ever', start: b[4] + 0.02, end: b[4] + 0.3 },
    { word: 'Now', start: b[6] - 0.03, end: b[6] + 0.3, isKeyword: true }
  ] }), beats);
  await page.locator('#beat-pops').click();
  await expect(page.locator('#beat-status')).toHaveText('Added 2 keyword pops. Undo takes them all away.');
  const motions = await page.evaluate(() => [0, 1, 2, 3].map((i) => window.__appState.captionTransforms?.[`w${i}`]?.style?.textMotion ?? null));
  expect(motions).toEqual(['slam', null, null, 'slam']);
  expect(await page.evaluate(() => window.__appState.words.map((w) => w.start))).toEqual([beats[2], beats[3] + 0.25, beats[4] + 0.02, beats[6] - 0.03]);
  await undo(page);
  expect(await page.evaluate(() => JSON.stringify(window.__appState.captionTransforms || {}).includes('slam'))).toBe(false);
});

test('pictures cut beat to beat, in the order picked, one Undo; the flash is in the export', async ({ page }) => {
  test.setTimeout(300000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openWithBeats(page);
  const beats = await beatsIn(page);
  const pics = ['one', 'two', 'three'].map((n) => { const f = path.join(work, `${n}.png`); fs.copyFileSync(PICTURE, f); return f; });
  await page.locator('#beat-pictures-file').setInputFiles(pics);
  await expect(page.locator('#beat-status')).toHaveText('Added 3 pictures. Undo takes them all away.', { timeout: 30000 });
  const layers = await page.evaluate(() => window.__appState.imageLayers.map((l) => ({ start: l.start, end: l.end, x: l.transform.x, w: l.transform.width, entrance: l.motion?.entrance?.preset ?? l.entrance?.preset ?? null })));
  expect(layers.length).toBe(3);
  layers.forEach((l, i) => {
    expect(Math.abs(l.start - beats[i])).toBeLessThan(0.001);
    expect(Math.abs(l.end - beats[i + 1])).toBeLessThan(0.001);
    expect(l.w).toBeGreaterThanOrEqual(100);
  });
  await undo(page);
  expect(await page.evaluate(() => (window.__appState.imageLayers || []).length)).toBe(0);

  // Repeat to the end of the part: one per beat, all the way.
  await page.locator('#beat-loop-on').click();
  await page.locator('#beat-pictures-file').setInputFiles(pics.slice(0, 2));
  await expect(page.locator('#beat-status')).toHaveText(`Added ${beats.length} pictures. Undo takes them all away.`, { timeout: 30000 });
  await undo(page);

  // Strong flash on each bar start, then a real export.
  await page.locator('#beat-every-bar').click();
  await page.locator('#beat-strength-strong').click();
  await page.locator('#beat-flash').click();
  await expect(page.locator('#beat-status')).toContainText('flashes');
  const bars = await page.evaluate(() => window.__rhythm.getTimelineBeats().filter((b) => b.type === 'downbeat').map((b) => b.time));
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/upload/regenerate'), { timeout: 280000 }),
    (async () => {
      await page.locator('#btn-toolbar-export').click();
      const go = page.locator('#export-dialog-go');
      if (await go.isVisible({ timeout: 1500 }).catch(() => false)) await go.click();
    })()
  ]);
  const body = await response.json();
  expect(body.success).toBe(true);
  const file = path.join('backend', 'output', path.basename(body.renderedVideoPath.split('?')[0]));
  const brightness = (t) => {
    const raw = execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=90:160', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
    return raw.reduce((a, v) => a + v, 0) / raw.length;
  };
  const hit = brightness(bars[1] + 0.02);
  const between = brightness(bars[1] + 0.9);
  expect(hit, `white on the bar start (${hit})`).toBeGreaterThan(200);
  expect(between, `the grey clip between (${between})`).toBeLessThan(80);
  expect(errors).toEqual([]);
});
