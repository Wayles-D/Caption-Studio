// V2.5.0 stage 5 — fades and effects at cuts, in the real editor.
//
//  - Splitting a sound effect, a music track or an object effect: the halves
//    play back like the whole — the left keeps the fade in, the right the fade
//    out, and there is no fade (no dip) at the cut.
//  - Cutting the video: a sound the transcript analysis put on a word goes
//    with the word when that footage is removed, and regenerating the sounds
//    later puts each one where its word now plays. A sound placed by hand is
//    never dropped.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function open(page) {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => {
    const v = document.getElementById('preview-video');
    return v && v.duration > 0 && v.readyState >= 2;
  }, null, { timeout: 20000 });
  await page.evaluate(() => { document.getElementById('preview-video').muted = true; });
}

const seek = (page, t) => page.evaluate((t) => new Promise((r) => {
  const v = document.getElementById('preview-video');
  v.addEventListener('seeked', () => setTimeout(r, 150), { once: true });
  window.__timelineClock.seekTimeline(t);
}), t);

test('a split sound effect, music track and object effect keep their fades on the outer edges only', async ({ page }) => {
  await open(page);
  const ids = await page.evaluate(() => {
    const sound = window.__audioTimeline.addSoundEvent('impact-boom', 2.5, { duration: 1, fadeIn: 0.2, fadeOut: 0.3 });
    window.__updateState({
      audioTracks: [{ id: 'aud_music', type: 'audio', name: 'Music', url: '/demo-video.mp4', startTime: 1, trimStart: 0, trimEnd: null, sourceDuration: 10, volume: 1, fadeIn: 0.5, fadeOut: 0.6, enabled: true }],
      objectEffects: [{ id: 'ofx_glow', type: 'glow', trackKey: 'none', start: 1, end: 5, fade: 0.4 }]
    }, { recordHistory: false });
    // Normalized the way every stored effect is — one made before V2.5.0 has `fade` alone.
    window.__objectEffects.updateObjectEffect('ofx_glow', {}, { recordHistory: false });
    return { sound: sound.id };
  });
  await seek(page, 3);

  // The scissors button: selecting an effect opens its panel, which may hold the keyboard focus.
  const cut = () => page.locator('#timeline-split-btn').click();
  await page.evaluate((id) => window.__audioTimeline.selectClip(id), ids.sound);
  await cut();
  await page.evaluate(() => window.__audioTimeline.selectClip('aud_music'));
  await cut();
  await page.evaluate(() => { window.__audioTimeline.selectClip(null); window.__updateState({ selectedObjectEffectId: 'ofx_glow' }, { recordHistory: false }); });
  await cut();
  await page.waitForTimeout(200);

  const halves = await page.evaluate(() => ({
    sounds: window.__appState.soundEvents.map((e) => [e.startTime, e.fadeIn, e.fadeOut]),
    music: window.__appState.audioTracks.map((t) => [t.startTime, t.fadeIn, t.fadeOut]),
    effects: window.__appState.objectEffects.map((e) => [e.start, e.end, e.fadeIn, e.fadeOut])
  }));
  console.log(JSON.stringify(halves));
  expect(halves.sounds).toEqual([[2.5, 0.2, 0], [3, 0, 0.3]]);
  expect(halves.music).toEqual([[1, 0.5, 0], [3, 0, 0.6]]);
  expect(halves.effects).toEqual([[1, 3, 0.4, 0], [3, 5, 0, 0.4]]);
});

const WORDS = [['Here', 0.2], ['are', 0.6], ['the', 4.3], ['cut', 4.4], ['words', 4.55], ['and', 8.0], ['after', 8.4]]
  .map(([word, start]) => ({ word, start, end: start + 0.15 }));
const at = (i) => ({ wordIndex: i, word: WORDS[i].word, timestamp: WORDS[i].start });
const ANALYSIS = [
  { type: 'entity', timestamp: 4.3, intensity: 0.8, soundCategory: 'impact', words: [at(2), at(3), at(4)] },
  { type: 'entity', timestamp: 8.0, intensity: 0.8, soundCategory: 'impact', words: [at(5), at(6)] }
];

test('cutting the video takes a word\'s sound with the word; regenerating places sounds where their words now play', async ({ page }) => {
  await open(page);
  await page.evaluate(({ words, analysis }) => {
    window.__updateState({ words, soundEvents: [], dismissedEventKeys: [], soundEventMapping: {}, soundProfileId: 'default' }, { recordHistory: false });
    window.__audioTimeline.setSfxSensitivity(0.5);
    window.__audioTimeline.applySemanticEvents(analysis);
    window.__audioTimeline.addSoundEvent('micro-tick-bright', 4.35, { duration: 0.2 }); // placed by hand
  }, { words: WORDS, analysis: ANALYSIS });
  const sounds = () => page.evaluate(() => window.__appState.soundEvents
    .map((e) => [e.source, +e.startTime.toFixed(2)]).sort((a, b) => a[1] - b[1]));
  const before = await sounds();
  console.log('before:', JSON.stringify(before));
  expect(before.filter((s) => s[0] === 'ai').map((s) => s[1])).toEqual([4.3, 4.4, 4.55, 8, 8.4]);

  // Cut 4.0–5.0 out: split twice, select the middle, Shift+Delete (closes the gap, voice and all — V2.9.24).
  await page.keyboard.press('Escape');
  await seek(page, 4);
  await page.keyboard.press('s');
  await seek(page, 5);
  await page.keyboard.press('s');
  const strip = await page.locator('#timeline-filmstrip-track').boundingBox();
  await page.mouse.click(strip.x + strip.width * (4.5 / 12), strip.y + strip.height / 2);
  await page.keyboard.press('Shift+Delete');
  await expect.poll(() => page.evaluate(() => +window.__timelineClock.getTimelineDuration().toFixed(2))).toBe(11);

  const after = await sounds();
  console.log('after the cut:', JSON.stringify(after));
  // The cut words' sounds are gone; the hand-placed one is kept, at the cut; the rest moved up 1s.
  expect(after).toEqual([['manual', 4], ['ai', 7], ['ai', 7.4]]);

  // Regenerating (as changing the sound profile does) puts them where their words play now.
  await page.evaluate(() => window.__audioTimeline.regenerateAutoSoundEffects());
  const regenerated = await sounds();
  console.log('regenerated:', JSON.stringify(regenerated));
  expect(regenerated.filter((s) => s[0] === 'ai').map((s) => s[1])).toEqual([7, 7.4]);
});
