// THE VOICE (V2.9.128), in the real editor and the real server: Rich plays the
// video with its finished voice at the same moment, the original one press
// away, one Undo, kept after a reload; a mic recording made separately and
// started earlier is lined up by itself, a wrong one refused; and the export
// carries the very sound the editor played. The sound itself is measured in
// backend/test_voice.js. Needs `npm run dev:all`.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { execFileSync, spawnSync } from 'child_process';
import { showTool } from './helpers/dock.js';
import { madeUpVoice, acrossTheRoom, wavOf, VOICE_RATE } from '../helpers/madeUpVoice.js';

const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
test.describe.configure({ timeout: 5 * 60 * 1000 });

/** A talking video 10 s long (its voice across the room), its mic recording started 4 s before, and one of something else. */
function recordings(dir) {
  const voice = madeUpVoice(20, 31);
  const part = (a, b) => voice.subarray(a * VOICE_RATE, b * VOICE_RATE);
  fs.writeFileSync(path.join(dir, 'cam.wav'), wavOf(acrossTheRoom(part(6, 16))));
  fs.writeFileSync(path.join(dir, 'My mic.wav'), wavOf(part(2, 19)));
  fs.writeFileSync(path.join(dir, 'Another day.wav'), wavOf(madeUpVoice(15, 77, 180)));
  const video = path.join(dir, 'talking.mp4');
  execFileSync(ffmpegPath, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=320x568:r=25:d=10', '-i', path.join(dir, 'cam.wav'), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video]);
  return { video, mic: path.join(dir, 'My mic.wav'), other: path.join(dir, 'Another day.wav') };
}
async function upload(page, file) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(file);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 60000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await showTool(page, 'Audio');
}
const state = (page) => page.evaluate(async () => {
  const { useVoiceStore } = await import('/src/store/voiceStore.js');
  const v = document.getElementById('preview-video');
  return { ...useVoiceStore.getState(), src: v.currentSrc, at: v.currentTime, voice: window.__appState.videoVoice };
});
const loudness = (file) => +/I:\s*(-?[\d.]+) LUFS/.exec(spawnSync(ffmpegPath, ['-nostats', '-i', file, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-']).stderr.toString())[1];

test('Rich: the finished voice plays at the same moment; the original, Undo, a reload', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  fs.mkdirSync(info.outputPath('r'), { recursive: true });
  const { video } = recordings(info.outputPath('r'));
  await upload(page, video);
  await page.evaluate(() => window.__timelineClock.seekTimeline(5));
  await expect.poll(async () => (await state(page)).at).toBeCloseTo(5, 1);
  const recorded = (await state(page)).src;

  await page.locator('#voice-look-rich').click();
  await expect(page.locator('#voice-look-rich')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#voice-compare')).toBeVisible({ timeout: 40000 });
  await expect.poll(async () => { const s = await state(page); return s.src === s.videoUrl && Math.abs(s.at - 5) < 0.1; }).toBe(true);

  await page.locator('#voice-compare').click();
  await expect.poll(async () => (await state(page)).src).toBe(recorded);
  await expect(page.locator('#voice-status')).toContainText('original');
  await page.locator('#voice-compare').click();
  await expect.poll(async () => { const s = await state(page); return s.src === s.videoUrl; }).toBe(true);

  await page.locator('#preview-video').focus().catch(() => {});
  await page.keyboard.press('Control+z');
  await expect(page.locator('#voice-look-off')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await state(page)).src).toBe(recorded);

  await page.locator('#voice-look-radio').click();
  await expect(page.locator('#voice-compare')).toBeVisible({ timeout: 40000 });
  await page.waitForTimeout(1500); // saved
  await page.reload();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await expect.poll(async () => { const s = await state(page); return s.voice?.look === 'radio' && s.status === 'ready' && s.src === s.videoUrl; }, { timeout: 40000 }).toBe(true);
  expect(errors).toEqual([]);
});

test('Only my voice: on its own and with a look, for the video and for a recording on the Audio lane', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  fs.mkdirSync(info.outputPath('r'), { recursive: true });
  const { video, mic } = recordings(info.outputPath('r'));
  await upload(page, video);
  const recorded = (await state(page)).src;
  const playing = (want) => expect.poll(async () => { const s = await state(page); return s.status === 'ready' && s.src === s.videoUrl && s.voice; }, { timeout: 40000 }).toEqual(want);

  await page.locator('label:has(#voice-look-alone)').click();
  await playing({ look: null, mic: null, alone: true });
  const alone = (await state(page)).src;
  await page.locator('#voice-look-rich').click();
  await expect.poll(async () => (await state(page)).src, { timeout: 40000 }).not.toBe(alone);
  await playing({ look: 'rich', mic: null, alone: true });
  await page.locator('#voice-look-off').click();
  await page.locator('label:has(#voice-look-alone)').click();
  await expect.poll(async () => (await state(page)).src).toBe(recorded);
  expect((await state(page)).voice).toBeNull();

  // A voice recorded on its own.
  const id = await page.evaluate(async (bytes) => {
    const { importAudioFile } = await import('/src/js/components/audioImport.js');
    return (await importAudioFile(new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], 'voiceover.wav', { type: 'audio/wav' }), { startTime: 0 })).id;
  }, fs.readFileSync(mic).toString('base64'));
  await page.locator(`[data-audio-row="${id}"]`).click();
  await page.locator('label:has(#track-voice-alone)').click();
  await expect.poll(() => page.evaluate(async () => {
    const { trackPlayUrl } = await import('/src/js/components/voice.js');
    const [track] = window.__appState.audioTracks;
    return !!track.voiceAlone && trackPlayUrl(track) !== track.url;
  }), { timeout: 40000 }).toBe(true);
  expect(errors).toEqual([]);
});

test('a mic recording is lined up by itself, a wrong one refused, and the export carries it', async ({ page }, info) => {
  fs.mkdirSync(info.outputPath('r'), { recursive: true });
  const { video, mic, other } = recordings(info.outputPath('r'));
  await upload(page, video);

  await page.locator('#voice-mic-file').setInputFiles(other);
  await expect(page.getByText('does not sound like this video')).toBeVisible({ timeout: 40000 });
  expect((await state(page)).voice).toBeNull();

  await page.locator('#voice-mic-file').setInputFiles(mic);
  await expect(page.locator('#voice-mic-name')).toHaveText('My mic.wav', { timeout: 40000 });
  await expect(page.locator('#voice-mic-where')).toContainText('it started 4.0 s before the video');
  const { voice } = await state(page);
  expect(Math.abs(voice.mic.offset - 4)).toBeLessThan(0.02);
  await page.locator('#voice-look-rich').click();
  await expect.poll(async () => { const s = await state(page); return s.status === 'ready' && s.voice?.look === 'rich' && s.src === s.videoUrl; }, { timeout: 40000 }).toBe(true);
  const played = info.outputPath('played.mp4');
  fs.writeFileSync(played, Buffer.from(await page.evaluate(async () => {
    const bytes = new Uint8Array(await (await fetch(document.getElementById('preview-video').currentSrc)).arrayBuffer());
    let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  }), 'base64'));

  // One taken from the other leaves next to nothing: the same sound.
  const measure = (...args) => +/mean_volume: (-?[\d.]+)/.exec(spawnSync(ffmpegPath, [...args, '-f', 'null', '-']).stderr.toString())[1];
  const isWhatPlayed = (file, cut) => {
    const rest = measure('-i', played, '-i', file, '-filter_complex', `[0:a]aresample=48000,${cut}volume=-1[a];[1:a]aresample=48000[b];[a][b]amix=inputs=2:normalize=0:duration=shortest,volumedetect`);
    expect(rest).toBeLessThan(measure('-i', file, '-af', 'volumedetect') - 15);
  };
  const exportTo = async (name) => {
    const saving = page.waitForEvent('download', { timeout: 90000 });
    await page.locator('#btn-toolbar-export').click();
    if (await page.locator('#export-dialog').isVisible().catch(() => false)) await page.locator('#export-dialog-go').click();
    const file = info.outputPath(name);
    await (await saving).saveAs(file);
    await page.locator('#export-progress-close').click();
    return file;
  };
  const exported = await exportTo('exported.mp4');
  isWhatPlayed(exported, '');
  expect(loudness(exported)).toBeGreaterThan(-17.5);
  expect(loudness(video)).toBeLessThan(-28);

  // Cut, with something drawn on it (the other way an export is made): still that sound, cut the same.
  await page.evaluate(() => {
    window.__textElements.addTextElement({ text: 'HELLO', start: 1 });
    window.__updateState({ videoEdits: { segments: [{ id: 'a', sourceIn: 0, sourceOut: 3 }, { id: 'b', sourceIn: 5, sourceOut: 10 }] } });
  });
  isWhatPlayed(await exportTo('cut.mp4'), 'asplit[x][y];[x]atrim=end=3,asetpts=PTS-STARTPTS[p];[y]atrim=start=5,asetpts=PTS-STARTPTS[q];[p][q]concat=n=2:v=0:a=1,');

  await showTool(page, 'Audio');
  await page.locator('#voice-mic-remove').click({ timeout: 15000 });
  await expect(page.locator('#voice-mic-add')).toBeVisible();
});

test('a voice on the Audio lane gets the same looks', async ({ page }, info) => {
  fs.mkdirSync(info.outputPath('r'), { recursive: true });
  const { video, mic } = recordings(info.outputPath('r'));
  await upload(page, video);
  const id = await page.evaluate(async (bytes) => {
    const { importAudioFile } = await import('/src/js/components/audioImport.js');
    const track = await importAudioFile(new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], 'voiceover.wav', { type: 'audio/wav' }), { startTime: 0 });
    return track.id;
  }, fs.readFileSync(mic).toString('base64'));
  await page.locator(`[data-audio-row="${id}"]`).click();
  await page.locator('#track-voice-natural').click();
  await expect.poll(async () => Object.values((await state(page)).tracks)[0]?.status, { timeout: 40000 }).toBe('ready');
  const url = await page.evaluate(async (tid) => {
    const { trackPlayUrl } = await import('/src/js/components/voice.js');
    const t = window.__appState.audioTracks.find((x) => x.id === tid);
    return { play: trackPlayUrl(t), own: t.url, voice: t.voice };
  }, id);
  expect(url.voice).toBe('natural');
  expect(url.play).not.toBe(url.own);
});
