// WORDS ALREADY SAID, PICKED IN MOTION STUDIO (V2.9.148): press one, or drag
// across a few, and they are on the picture as they are said; moved with a
// finger at its own speed. From a video's captions, and from a voiceover alone.
// The rules: backend/test_spoken_words.js.
import { test, expect } from '@playwright/test';

const layer = (page) => page.evaluate(() => window.__appState.motionLayers.at(-1));
const texts = async (page) => (await layer(page)).scene.nodes.filter((n) => n.kind === 'text');
const LINE = ['Anybody', 'who', 'is', 'creative', 'can', 'make', 'this.'];
const said = LINE.map((word, i) => ({ word, start: 1.5 + i * 0.4, end: 1.8 + i * 0.4, wordIndex: i }));

async function demo(page) {
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
}
async function blank(page) {
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
  await page.locator('#timeline-add-motion-btn').click();
}
const middle = async (page, i) => { const b = await page.locator(`[data-said="${i}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

test('one word with a press, a phrase with a drag, each as it is said; then moved by hand', async ({ page }) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await demo(page);
  await page.evaluate((words) => window.__updateState({ words, phrases: [] }), said);
  await blank(page);
  await page.locator('[data-motion-recipe="blank"]').click();
  await expect(page.locator('#motion-spoken [data-said]')).toHaveCount(7);

  await page.locator('[data-said="3"]').click();
  let [one] = await texts(page);
  expect(one.text.content).toBe('creative');
  expect(one.textAnim.in.at).toEqual([1.6]); // said at 2.7 s, the motion starts at 1 s, in a tenth early
  await expect(page.locator('[data-said="3"]')).toHaveAttribute('data-used', '');
  // Pressed again it is picked, not put in twice.
  await page.locator('[data-said="3"]').click();
  expect(await texts(page)).toHaveLength(1);

  const [a, b] = [await middle(page, 4), await middle(page, 6)];
  await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move(...b, { steps: 6 }); await page.mouse.up();
  const all = await texts(page);
  expect(all).toHaveLength(2);
  const phrase = all.find((n) => n.id !== one.id);
  expect(phrase.text.content).toBe('can make this');
  expect(phrase.textAnim.in.at).toEqual([2, 2.4, 2.8]);
  expect(Math.abs(phrase.transform.y - one.transform.y), 'on a line of its own').toBeGreaterThan(phrase.text.size);

  // Moved by hand: the time it takes is the time the hand took, and it plays.
  await page.locator('#motion-spoken-move').click();
  const f = await page.locator('#motion-part-overlay').boundingBox();
  const began = Date.now();
  await page.mouse.move(f.x + f.width * 0.5, f.y + f.height * 0.55); await page.mouse.down();
  for (let i = 1; i <= 30; i++) { await page.mouse.move(f.x + f.width * (0.5 + 0.2 * (i / 30)), f.y + f.height * (0.55 - 0.3 * (i / 30))); await page.waitForTimeout(20); }
  const took = (Date.now() - began) / 1000;
  await page.mouse.up();
  const keys = (await texts(page)).find((n) => n.id === phrase.id).follow.progress.k;
  const long = keys.at(-1).t - keys[0].t;
  expect(long).toBeGreaterThan(0.45); expect(long).toBeLessThan(took + 0.1);
  expect(keys[0].v).toBe(0); expect(keys.at(-1).v).toBe(1);
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').paused), { timeout: 8000, intervals: [30] }).toBe(false);

  // One Undo each.
  await page.evaluate(() => { document.getElementById('preview-video').pause(); document.activeElement?.blur(); });
  await page.keyboard.press('Control+z'); expect((await texts(page)).every((n) => !n.follow)).toBe(true);
  await page.keyboard.press('Control+z'); expect(await texts(page)).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a voiceover alone, on a phone: its words are fetched once, then picked with a finger', async ({ browser }) => {
  test.setTimeout(60000);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: 'tests/e2e/auth-state/signed-in.json' });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const asked = [];
  await page.route('**/api/upload/transcribe', (route) => {
    asked.push(route.request().postDataJSON());
    const words = said.map((w) => ({ ...w, start: w.start - 1, end: w.end - 1 }));
    return route.fulfill({ json: { success: true, words, phrases: [{ start: 0.5, end: 3.2, words }] } });
  });
  await demo(page);
  await page.evaluate(() => window.__updateState({ words: [], phrases: [] }));
  await blank(page);
  await page.locator('[data-motion-recipe="blank"]').click();
  await page.locator('#motion-studio-phone-tab-parts').tap();
  await expect(page.locator('#motion-spoken'), 'nothing said: not there').toHaveCount(0);
  await page.evaluate(() => window.__updateState({
    audioTracks: [{ id: 'vo', name: 'My voice', assetId: 'vo.mp3', url: '', startTime: 2, trimStart: 0, duration: 4, enabled: true, volume: 1 }],
    mediaLibrary: [{ id: 'm', kind: 'audio', role: 'music', name: 'My voice', assetId: 'vo.mp3', duration: 4 }]
  }));
  await page.locator('#motion-spoken-hear').tap();
  await expect(page.locator('#motion-spoken [data-said]')).toHaveCount(7);
  expect(asked).toHaveLength(1); expect(asked[0].audio).toBe('vo.mp3'); expect(asked[0].baseName).toBeUndefined();
  expect(await page.evaluate(() => (window.__appState.words || []).length), 'no captions appeared by themselves').toBe(0);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.locator('[data-said="0"]').tap();
  const [first] = await texts(page);
  expect(first.text.content).toBe('Anybody');
  expect(first.textAnim.in.at).toEqual([1.4]); // half a second into a voice that starts at 2 s
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-b.png') });
  expect(errors).toEqual([]);
  await ctx.close();
});

test('a silent video with a voiceover: captions are made from the voiceover, where it is heard', async ({ page }) => {
  test.setTimeout(60000);
  await page.route('**/api/upload/transcribe', (route) => {
    const { audio } = route.request().postDataJSON();
    const words = audio ? said.map((w) => ({ ...w, start: w.start - 1, end: w.end - 1 })) : [];
    return route.fulfill({ json: { success: true, words, phrases: audio ? [{ start: 0.5, end: 3.2, words, breakAfterIndices: [] }] : [] } });
  });
  await page.route('**/api/upload/session-status', (route) => route.fulfill({ json: { success: true, hasVideo: true, video: true, audio: {}, missingAudio: [], missingImages: [], missingClips: [] } }));
  await demo(page);
  // The clip plays from a second into the recording, two seconds into the video.
  await page.evaluate(() => window.__updateState({
    baseName: '11111111-1111-4111-8111-111111111111', words: [], phrases: [],
    audioTracks: [{ id: 'vo', name: 'My voice', assetId: 'vo.mp3', url: '', startTime: 2, trimStart: 1, duration: 4, enabled: true, volume: 1 }],
    mediaLibrary: [{ id: 'm', kind: 'audio', role: 'music', name: 'My voice', assetId: 'vo.mp3', duration: 4 }]
  }));
  await page.evaluate(() => window.__captionGeneration.getState().generate());
  const made = await page.evaluate(() => ({ words: window.__appState.words, phrases: window.__appState.phrases }));
  // "Anybody" and "who" start before the part that is played.
  expect(made.words.map((w) => w.word)).toEqual(['is', 'creative', 'can', 'make', 'this.']);
  const creative = made.words.find((w) => w.word === 'creative');
  expect(creative.start).toBeCloseTo(2.7, 2);
  expect(made.phrases[0].words.map((w) => w.wordIndex)).toEqual(made.words.map((_, i) => i));
  expect(made.phrases[0].start).toBeCloseTo(made.words[0].start, 2);
});
