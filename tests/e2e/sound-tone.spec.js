// A SOUND'S TONE AND DREAM / FLASHBACK (V2.9.61), in the real editor: the
// Tone card on a part of the video's sound sets the filters the video plays
// through (read from the audio engine while it plays), one Undo, kept after a
// reload, As recorded takes it away; a sound effect's tone keyframed with ◆
// and changed at another moment; Dream / flashback changes the picture and
// the voice together in one Undo; and a real export whose voice really is
// muffled inside the stretch and black and white there. The filter maths vs
// FFmpeg is measured sample by sample in backend/test_sound_tone.js.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => document.getElementById('preview-video').pause());
}
async function seek(page, t) {
  await page.evaluate((time) => window.__timelineClock.seekTimeline(time), t);
  await page.waitForTimeout(350);
}
async function setSlider(page, selector, value) {
  await page.locator(selector).evaluate((el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}
const parts = (page) => page.evaluate(() => window.__appState.videoSoundClips || null);
const engine = (page, fn) => page.evaluate(async (name) => (await import('/src/js/components/audioEngine.js'))[name](), fn);

test('the video\'s sound: a starting point sets the filters it plays through; Undo, reload, As recorded', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showTool(page, 'Audio');
  await expect(page.locator('#video-sound-tone-summary')).toHaveText('As recorded');
  await page.locator('#video-sound-tone-toggle').click();
  await expect(page.locator('#video-sound-tone-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#video-sound-tone-phone').click();
  await expect(page.locator('#video-sound-tone-summary')).toHaveText('Phone call');
  await expect(page.locator('#video-sound-tone-phone')).toHaveAttribute('aria-pressed', 'true');
  expect((await parts(page))[0].tone).toEqual({ muffle: 42, thin: 67, bass: -30, treble: 0 });

  // Playing: the video's sound goes through the phone band.
  await page.locator('#preview-video').evaluate((v) => v.play());
  await expect.poll(() => engine(page, 'videoToneLevel'), { timeout: 8000 }).not.toBeNull();
  const live = await engine(page, 'videoToneLevel');
  expect(live.highpass).toBeGreaterThan(300);
  expect(live.lowpass).toBeLessThan(4000);
  await page.locator('#preview-video').evaluate((v) => v.pause());

  // Fine-tune one control: the summary says it is no longer the preset.
  await setSlider(page, '#video-sound-tone-bass', 40);
  await expect(page.locator('#video-sound-tone-summary')).toHaveText('Changed');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#video-sound-tone-summary')).toHaveText('Phone call');

  // Kept in the project.
  await page.waitForTimeout(1500);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await showTool(page, 'Audio');
  await expect(page.locator('#video-sound-tone-summary')).toHaveText('Phone call');

  // As recorded: nothing left.
  await page.locator('#video-sound-tone-toggle').click();
  await page.locator('#video-sound-tone-reset').click();
  await expect(page.locator('#video-sound-tone-summary')).toHaveText('As recorded');
  expect(await parts(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('a sound effect\'s tone keyframed with ◆, changed at another moment, eased between; it plays through a tone', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await seek(page, 1);
  const id = await page.evaluate(() => window.__audioTimeline.addSoundEvent('whoosh-soft', 1, { duration: 4 }).id);
  await showTool(page, 'Audio');
  const sound = () => page.evaluate((i) => window.__appState.soundEvents.find((e) => e.id === i), id);
  await page.locator('#sfx-tone-toggle').click();
  await page.locator('#sfx-tone-underwater').click();
  await expect(page.locator('#sfx-tone-summary')).toHaveText('Underwater');
  expect((await sound()).tone.muffle).toBe(88);

  // ◆ at 1.5 s keeps it underwater there…
  await seek(page, 1.5);
  await page.locator('#timeline-add-keyframe-btn').click();
  await expect.poll(async () => (await sound()).keyframes?.[0]?.values.muffle).toBe(88);
  await expect(page.locator('#sfx-tone-summary')).toContainText('Changes over time');
  // …and at 4 s, opened up: a second keyframe; the first keeps 88.
  await seek(page, 4);
  await setSlider(page, '#sfx-tone-muffle', 0);
  await expect.poll(async () => (await sound()).keyframes?.length).toBe(2);
  const s = await sound();
  expect(s.keyframes.map((k) => k.values.muffle)).toEqual([88, 0]);
  expect(s.tone.muffle).toBe(88);
  await seek(page, 2.75);
  const between = Number(await page.locator('#sfx-tone-muffle').inputValue());
  expect(between).toBeGreaterThan(0);
  expect(between).toBeLessThan(88);

  // Played, the effect goes through its tone.
  await seek(page, 0.9);
  await page.locator('#preview-video').evaluate((v) => v.play());
  await expect.poll(() => engine(page, 'playingTonedSounds'), { timeout: 8000 }).toBeGreaterThan(0);
  await page.locator('#preview-video').evaluate((v) => v.pause());
  expect(errors).toEqual([]);
});

/** How colourful the picture on screen is: the average spread between red, green and blue. */
const colourfulness = (page) => page.evaluate(() => {
  const graded = document.getElementById('state-video').classList.contains('is-graded');
  const src = graded ? document.getElementById('preview-grade-canvas') : document.getElementById('preview-video');
  const c = document.createElement('canvas'); c.width = 64; c.height = 36;
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, 0, 64, 36);
  const d = ctx.getImageData(0, 0, 64, 36).data;
  let spread = 0;
  for (let i = 0; i < d.length; i += 4) spread += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
  return spread / (d.length / 4);
});

test('Dream / flashback: picture and voice change together over the stretch, in one Undo', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showTool(page, 'Colour');
  await seek(page, 2);
  await page.locator('#color-dream-5s').click();
  await page.locator('#color-dream-mono').click();
  await expect(page.locator('#color-dream-where')).toContainText('From 0:02 to 0:07');
  await page.locator('#color-dream-add').click();
  await expect(page.getByText('Dream / flashback added from 0:02 to 0:07')).toBeVisible();

  const keys = await page.evaluate(() => (window.__appState.videoTransform?.keyframes || []).filter((k) => k.values?.grade).map((k) => Math.round(k.t * 100) / 100));
  expect(keys).toEqual([2, 2.5, 6.5, 7]);
  const voice = await parts(page);
  const inside = voice.filter((p) => p.start >= 2 - 1e-3 && p.end <= 7 + 1e-3);
  expect(inside.length).toBe(1);
  expect(inside[0].keyframes.map((k) => k.values.muffle)).toEqual([0, 70, 70, 0]);

  await seek(page, 3.5);
  await expect.poll(() => colourfulness(page)).toBeLessThan(4);
  await seek(page, 1);
  await expect.poll(() => colourfulness(page)).toBeGreaterThan(60);

  // The voice: muffled inside, as recorded outside (the filters it plays through).
  // Listened to from the Audio panel (the Colour panel's live scopes are slow in a test browser),
  // played the way a person does (the Play button): a real click lets the browser start its sound.
  await showTool(page, 'Audio');
  await seek(page, 3);
  await page.locator('#timeline-play-btn').click();
  await expect.poll(async () => (await engine(page, 'videoToneLevel'))?.lowpass ?? 99999, { timeout: 4000 }).toBeLessThan(2000);
  await page.locator('#preview-video').evaluate((v) => v.pause());

  // One Undo takes both away.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => (window.__appState.videoTransform?.keyframes || []).filter((k) => k.values?.grade).length)).toBe(0);
  expect(await parts(page)).toBeNull();
  expect(errors).toEqual([]);
});

// A REAL EXPORT (needs the backend): inside the stretch the voice has lost its
// top end and the picture is black and white; outside, neither.
test('the exported file is muffled and black and white inside the dream, as recorded outside', async ({ page }) => {
  test.setTimeout(300000);
  const { execFileSync, spawnSync } = await import('child_process');
  const path = await import('path');
  const { createRequire } = await import('module');
  const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
  // A colourful 10 s clip whose sound is two pure tones, 100 Hz and 8 kHz:
  // muffling shows as the 8 kHz tone going, the 100 Hz one staying.
  const os = await import('os');
  const fs = await import('fs');
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-tone-')), 'tones.mp4');
  execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=25:duration=10',
    '-f', 'lavfi', '-i', 'aevalsrc=0.2*sin(2*PI*100*t)+0.2*sin(2*PI*8000*t):s=48000:d=10',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', clip]);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.locator('#video-file-input').setInputFiles(clip);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0 && window.__appState.baseName);
  await page.evaluate(async () => {
    const { addDreamFlashback } = await import('/src/js/components/dreamFlashback.js');
    addDreamFlashback({ start: 3, end: 7, lookId: 'mono' });
  });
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

  /** The mean level in dB over [from, to), after `filter` (one tone picked out). */
  const meanDb = (input, from, to, filter) => {
    const r = spawnSync(ffmpegPath, ['-hide_banner', '-ss', String(from), '-t', String(to - from), '-i', input, '-vn', '-af', `${filter},volumedetect`, '-f', 'null', '-'], { encoding: 'utf8' });
    return Number(/mean_volume: (-?[\d.]+) dB/.exec(r.stderr)?.[1]);
  };
  const high = 'highpass=f=4000,highpass=f=4000,highpass=f=4000';
  const low = 'lowpass=f=300,lowpass=f=300,lowpass=f=300';
  // Inside, past the ease-in: the 8 kHz tone has gone; the 100 Hz one stays.
  const highDrop = meanDb(clip, 4, 6, high) - meanDb(file, 4, 6, high);
  const lowDrop = meanDb(clip, 4, 6, low) - meanDb(file, 4, 6, low);
  expect(highDrop, 'the top end is muffled inside').toBeGreaterThan(25);
  expect(Math.abs(lowDrop), 'the low end stays').toBeLessThan(4);
  // Outside: as recorded.
  expect(Math.abs(meanDb(clip, 0.5, 2.5, high) - meanDb(file, 0.5, 2.5, high)), 'top end outside').toBeLessThan(4);
  expect(Math.abs(meanDb(clip, 8, 9.5, high) - meanDb(file, 8, 9.5, high)), 'top end after').toBeLessThan(4);

  // The picture: black and white inside, colourful outside.
  const spread = (t) => {
    const raw = execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=64:36', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    let s = 0;
    for (let i = 0; i < raw.length; i += 3) s += Math.max(raw[i], raw[i + 1], raw[i + 2]) - Math.min(raw[i], raw[i + 1], raw[i + 2]);
    return s / (raw.length / 3);
  };
  expect(spread(5)).toBeLessThan(6);
  expect(spread(1)).toBeGreaterThan(40);
});
