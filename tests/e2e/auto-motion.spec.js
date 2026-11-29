// AUTO-MOTION (V2.6.5), in the real editor: one click animates every caption
// to fit what it says; any caption can then be changed on its own ("This
// caption"); Clear and Undo put things back. Checked on the captions the
// preview draws, with the export's own renderer.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';
const SCRIPT = "It's a software I created. Do you know how long it takes? Way too long! So I built this.";

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate(async (text) => {
    document.getElementById('preview-video').muted = true;
    let t = 0.4;
    const words = text.split(' ').map((word, wordIndex) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.24).toFixed(2), wordIndex, isKeyword: /software|built/.test(word) }; t += 0.3; return w; });
    const { groupWordsToPhrases } = await import('/shared/phraseGrouper.js');
    const phrases = groupWordsToPhrases({ words });
    window.__updateState({ words, phrases, currentPreset: 'bold-yellow', animationMode: 'karaoke', enableKeywordHighlighting: true }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  }, SCRIPT);
}

const own = (page) => page.evaluate(() => Object.fromEntries(
  window.__appState.phrases.map((p) => {
    const o = window.__appState.captionTransforms?.[`event:${p.captionEventId}`] || {};
    return [p.words.map((w) => w.word).join(' '), [o.textMotion ?? null, o.keywordMark ?? null]];
  })
));

/** Caption ink at source time t (paused). */
const inkAt = (page, t) => page.evaluate((time) => new Promise((resolve) => {
  const v = document.getElementById('preview-video');
  v.pause();
  const read = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    const c = document.getElementById('captions-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++;
    resolve(n);
  }));
  if (Math.abs(v.currentTime - time) < 1e-6) read(); else { v.addEventListener('seeked', read, { once: true }); v.currentTime = time; }
}), t);

test('auto motion: one click animates every caption to fit it; "This caption" changes one; Clear and Undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showTool(page, 'Motion');
  await expect(page.locator('#auto-motion')).toBeVisible();
  await expect(page.locator('#auto-motion-count')).toHaveCount(0);

  // Just before the opening caption's second word is said, with no motion: the whole caption is there.
  const secondWord = await page.evaluate(() => window.__appState.phrases[0].words[1]);
  const stillEarly = await inkAt(page, secondWord.start - 0.03);

  // Balanced, one click: every caption has motion of its own, as planned.
  await page.locator('[data-auto-energy="balanced"]').click();
  await page.locator('#auto-motion-apply').click();
  const plan = await page.evaluate(async () => {
    const { planAutoMotion } = await import('/shared/motion/autoMotion.js');
    return planAutoMotion(window.__appState.phrases, { energy: 'balanced' });
  });
  const applied = await own(page);
  const captions = Object.keys(applied);
  console.log('auto:', JSON.stringify(applied));
  expect(captions.length).toBeGreaterThan(4);
  captions.forEach((c, i) => expect(applied[c], c).toEqual([plan[i].textMotion, plan[i].keywordMark]));
  await expect(page.locator('#auto-motion-count')).toContainText(`${captions.length} captions`);
  // …and the preview draws it: the hook pops word by word, so its later words are not there yet.
  expect(await inkAt(page, secondWord.start - 0.03)).toBeLessThan(stillEarly * 0.7);

  // One caption changed on its own: select it, "This caption" is the scope.
  const second = await page.evaluate(() => window.__appState.phrases[1].captionEventId);
  await page.evaluate((id) => window.__captionEvents.selectCaptionEvent(id), second);
  await expect(page.locator('[data-motion-scope="this"]')).toHaveAttribute('aria-pressed', 'true');
  // (One the plan did not give it, so the change is real.)
  const pick = plan[1].textMotion === 'bounce' ? 'decode' : 'bounce';
  await page.locator(`[data-motion-style="${pick}"]`).first().click();
  const afterOne = await own(page);
  expect(afterOne[captions[1]][0]).toBe(pick);
  captions.filter((_, i) => i !== 1).forEach((c) => expect(afterOne[c]).toEqual(applied[c]));
  expect(await page.evaluate(() => window.__appState.textMotion)).toBe('none');

  // "All captions": the project-wide choice; captions with their own keep it.
  await page.locator('[data-motion-scope="all"]').click();
  await expect(page.locator('input[name="text-motion"][value="none"]')).toBeChecked();

  // Undo puts that caption back; Clear removes every caption's own motion; Undo brings it all back.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await own(page))[captions[1]][0]).toBe(plan[1].textMotion);
  await page.locator('#auto-motion-clear').click();
  await expect.poll(async () => Object.values(await own(page)).every(([m, k]) => m === null && k === null)).toBe(true);
  await expect(page.locator('#auto-motion-count')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await own(page))[captions[0]][0]).toBe(plan[0].textMotion);

  // Build up regroups the captions into new ones: auto motion is planned
  // again for them in the same step, not lost; one Undo puts both back.
  await page.evaluate(() => window.__captionEvents.selectCaptionEvent(null));
  await showTool(page, 'Animate');
  await page.locator('label', { has: page.locator('input[name="anim-mode"][value="typewriter"]') }).click();
  const regrouped = await own(page);
  console.log('after build up:', JSON.stringify(regrouped));
  expect(Object.keys(regrouped).length).toBeLessThan(captions.length);
  Object.entries(regrouped).forEach(([c, [m]]) => expect(m, c).not.toBeNull());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Object.keys(await own(page)).length).toBe(captions.length);
  expect(errors).toEqual([]);
});

test('sounds with motion: gentle sounds land on the keywords with auto motion; your own sounds untouched; choose, turn off, clear', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  // A sound the creator placed themselves, before anything automatic.
  await page.evaluate(async () => {
    const { createSoundEvent } = await import('/shared/audioTimeline.js');
    window.__updateState({ soundEvents: [createSoundEvent('chime-soft', 0.2)] }, { recordHistory: false });
  });
  const sounds = () => page.evaluate(() => window.__appState.soundEvents.map((e) => ({ id: e.soundId, t: +e.startTime.toFixed(2), source: e.source })));
  const motionSounds = async () => (await sounds()).filter((s) => s.source === 'motion');

  await showTool(page, 'Motion');
  await expect(page.locator('#toggle-motion-sounds')).toBeChecked(); // on by default
  await page.locator('#auto-motion-apply').click();
  const placed = await motionSounds();
  const keywordStarts = await page.evaluate(() => window.__appState.phrases.flatMap((p) => p.words).filter((w) => w.isKeyword).map((w) => +w.start.toFixed(2)));
  console.log('motion sounds:', JSON.stringify(placed), ' keywords at', JSON.stringify(keywordStarts));
  expect(placed.length).toBeGreaterThanOrEqual(keywordStarts.length);
  keywordStarts.forEach((t) => expect(placed.some((s) => Math.abs(s.t - t) < 0.01), `a sound at the keyword said at ${t}s`).toBe(true));
  expect(placed.every((s) => s.id === 'micro-tick-sharp'), 'Sharp Tick by default').toBe(true);
  expect((await sounds()).find((s) => s.source === 'manual')).toEqual({ id: 'chime-soft', t: 0.2, source: 'manual' });
  await expect(page.locator('#motion-sounds')).toContainText(`${placed.length} on the timeline`);

  // One Undo takes the motion AND its sounds back together.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await motionSounds()).length).toBe(0);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await motionSounds()).length).toBe(placed.length);

  // Choose another gentle sound: the sounds are placed again, rotating the set.
  await page.locator('#motion-sounds-choose').click();
  await expect(page.locator('#motion-sounds-list [data-gentle-sound]')).toHaveCount(await page.evaluate(async () => (await import('/shared/motion/motionSounds.js')).GENTLE_SOUNDS.length));
  await page.locator('[data-gentle-sound="pop-soft"] input[type="checkbox"]').check();
  expect(await page.evaluate(() => window.__appState.gentleSounds)).toEqual(['micro-tick-sharp', 'pop-soft']);
  const rotated = await motionSounds();
  expect(new Set(rotated.map((s) => s.id))).toEqual(new Set(['micro-tick-sharp', 'pop-soft']));
  expect((await sounds()).filter((s) => s.source === 'manual')).toHaveLength(1);

  // Off: the motion sounds go (yours stay); on again: they come back.
  await page.locator('label:has(#toggle-motion-sounds)').click();
  await expect.poll(async () => (await motionSounds()).length).toBe(0);
  expect((await sounds()).filter((s) => s.source === 'manual')).toHaveLength(1);
  await page.locator('label:has(#toggle-motion-sounds)').click();
  await expect.poll(async () => (await motionSounds()).length).toBe(rotated.length);

  // Clear auto motion clears its sounds too.
  await page.locator('#auto-motion-clear').click();
  await expect.poll(async () => (await motionSounds()).length).toBe(0);
  expect((await sounds()).filter((s) => s.source === 'manual')).toHaveLength(1);
  expect(errors).toEqual([]);
});
