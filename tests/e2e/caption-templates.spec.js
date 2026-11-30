// CAPTION TEMPLATES (V2.7.1), in the real editor: Captions > Templates. One
// click styles every caption — layout, type, motion, keyword marks and gentle
// sounds (with a whoosh into the big keyword) — in one Undo; everything stays
// an ordinary setting. Cards play live.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const SCRIPT = "If the prospects have to meet you. You know content matters. Being on camera stresses you out.";

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://localhost:5173/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate(async (text) => {
    document.getElementById('preview-video').muted = true;
    let t = 0.3;
    const words = text.split(' ').map((word, wordIndex) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.22).toFixed(2), wordIndex, isKeyword: /prospects|content|camera/i.test(word) }; t += 0.28; return w; });
    const { groupWordsToPhrases } = await import('/shared/phraseGrouper.js');
    const { createSoundEvent } = await import('/shared/audioTimeline.js');
    const phrases = groupWordsToPhrases({ words });
    window.__updateState({ words, phrases, soundEvents: [createSoundEvent('chime-soft', 0.1)] }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  }, SCRIPT);
}

const settings = (page) => page.evaluate(() => {
  const s = window.__appState;
  return { template: s.captionTemplate, preset: s.currentPreset, layout: s.captionLayout, keywordColor: s.keywordColor, motion: s.textMotion, mode: s.animationMode, whoosh: s.motionWhoosh };
});

test('Spotlight: one click styles every caption, with ticks and a whoosh into each keyword; your sounds stay; one Undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  // Earlier per-caption motion, to be replaced by the template.
  await page.evaluate(() => { const id = window.__appState.phrases[0].captionEventId; window.__updateState({ captionTransforms: { [`event:${id}`]: { textMotion: 'drop', autoMotion: 'balanced' } } }, { recordHistory: false }); });
  const before = await settings(page);
  await showTool(page, 'Templates');
  await expect(page.locator('[data-template]')).toHaveCount(6);

  // Every card is playing its template.
  const frames = [];
  for (let k = 0; k < 16; k++) { frames.push(await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('canvas[data-template-thumb]')].map((c) => [c.dataset.templateThumb, c.toDataURL()])))); await page.waitForTimeout(170); }
  Object.keys(frames[0]).forEach((id) => expect(new Set(frames.map((f) => f[id])).size, `${id} card plays`).toBeGreaterThan(2));

  await page.locator('[data-template="spotlight"]').click();
  expect(await settings(page)).toEqual({ template: 'spotlight', preset: 'wayles-poppins', layout: 'hierarchy', keywordColor: '#C8FF3D', motion: 'pop', mode: 'karaoke', whoosh: true });
  await expect(page.locator('[data-template="spotlight"]')).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => Object.values(window.__appState.captionTransforms || {}).some((o) => o.textMotion)), 'per-caption motion cleared').toBe(false);

  const sounds = await page.evaluate(() => window.__appState.soundEvents.map((e) => ({ id: e.soundId, t: +e.startTime.toFixed(2), end: +(e.startTime + (e.duration ?? 0)).toFixed(2), source: e.source })));
  const keywords = await page.evaluate(() => window.__appState.words.filter((w) => w.isKeyword).map((w) => w.start));
  console.log('sounds:', JSON.stringify(sounds), ' keywords at', JSON.stringify(keywords));
  expect(sounds.find((s) => s.source === 'manual')).toMatchObject({ id: 'chime-soft', t: 0.1 });
  keywords.forEach((k) => {
    expect(sounds.some((s) => s.source === 'motion' && s.id === 'micro-tick-sharp' && Math.abs(s.t - k) < 0.01), `a tick as "${k}" lands`).toBe(true);
  });
  const whooshes = sounds.filter((s) => s.id === 'whoosh-airy');
  expect(whooshes.length).toBeGreaterThan(0);
  // Each whoosh starts BEFORE its keyword, so it swells into it.
  whooshes.forEach((w) => expect(keywords.some((k) => k > w.t && k - w.t < 1), 'a whoosh leads into a keyword').toBe(true));

  // One Undo: everything back.
  await page.keyboard.press('Control+z');
  await expect.poll(() => settings(page)).toEqual(before);
  expect(await page.evaluate(() => window.__appState.soundEvents.filter((e) => e.source === 'motion').length)).toBe(0);
  expect(errors).toEqual([]);
});

test('after a template: its sounds are changed right in Templates; the small words align where you choose', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showTool(page, 'Templates');
  await expect(page.locator('#template-sounds')).toHaveCount(0);
  await page.locator('[data-template="spotlight"]').click();
  await expect(page.locator('#template-sounds')).toBeVisible();
  const motion = () => page.evaluate(() => window.__appState.soundEvents.filter((e) => e.source === 'motion').map((e) => e.soundId));
  expect(await motion()).toContain('whoosh-airy');
  // Whoosh off: the whooshes go, the ticks stay.
  await expect(page.locator('#template-sounds #toggle-motion-whoosh')).toBeChecked();
  await page.locator('#template-sounds label:has(#toggle-motion-whoosh)').click();
  await expect.poll(async () => (await motion()).includes('whoosh-airy')).toBe(false);
  expect((await motion()).length).toBeGreaterThan(0);
  // Another sound: ticks become soft pops.
  await page.locator('#template-sounds #motion-sounds-choose').click();
  // (At least one stays chosen, so pick the new one before letting the old one go.)
  await page.locator('#template-sounds [data-gentle-sound="pop-soft"] input').check();
  await page.locator('#template-sounds [data-gentle-sound="micro-tick-sharp"] input').uncheck();
  await expect.poll(async () => [...new Set(await motion())]).toEqual(['pop-soft']);
  expect((await page.evaluate(() => window.__appState.soundEvents.filter((e) => e.source === 'manual').length))).toBe(1);

  // Position > Words above / below: centre and left move the small lines.
  await showTool(page, 'Position');
  await expect(page.locator('#hierarchy-align')).toBeVisible();
  await expect(page.locator('input[name="hierarchy-lead-align"][value="left"]')).toBeChecked();
  await expect(page.locator('input[name="hierarchy-trail-align"][value="right"]')).toBeChecked();
  await page.locator('label', { has: page.locator('input[name="hierarchy-lead-align"][value="center"]') }).click();
  await page.locator('label', { has: page.locator('input[name="hierarchy-trail-align"][value="left"]') }).click();
  expect(await page.evaluate(() => [window.__appState.hierarchyLeadAlign, window.__appState.hierarchyTrailAlign])).toEqual(['center', 'left']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.hierarchyTrailAlign)).toBe('right');
  expect(errors).toEqual([]);
});

test('Build Up regroups the captions into sentences in the same Undo; Headline loads its condensed font', async ({ page }) => {
  await setup(page);
  const count = () => page.evaluate(() => window.__appState.captionEvents.length);
  const short = await count();
  await showTool(page, 'Templates');
  await page.locator('[data-template="build"]').click();
  expect((await settings(page)).mode).toBe('typewriter');
  expect(await count(), 'whole sentences now').toBeLessThan(short);
  await page.keyboard.press('Control+z');
  await expect.poll(count).toBe(short);
  expect((await settings(page)).mode).toBe('karaoke');
  // Headline's keyword font (Anton) is loaded for its card.
  await expect.poll(() => page.evaluate(() => [...document.fonts].some((f) => /anton/i.test(f.family) && f.status === 'loaded')), { timeout: 8000 }).toBe(true);
});
