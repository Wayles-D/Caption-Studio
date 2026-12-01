// A WORD'S KEYFRAME DIAMOND LANDS ON THE PLAYHEAD (V2.9.15) — zoomed in, with
// the hierarchy template and overlapping captions, with or without a cut in
// the video before the caption.
import { test, expect } from '@playwright/test';

for (const cut of [false, true]) {
  test(`the keyframe diamond sits on the playhead (cut before the caption: ${cut})`, async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('http://localhost:5173/?splash=0');
    await page.getByText('Try Demo Video').click();
    await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
    await page.evaluate(() => {
      const list = ['THINGS', 'FEEL', 'REPETITIVE', 'SO', 'I', 'WAS'];
      const words = list.map((w, i) => ({ word: w, start: 4 + i * 0.5, end: 4 + i * 0.5 + 0.45, wordIndex: i, isKeyword: i === 2 }));
      const phrase = { start: 4, end: 5.6, words: words.slice(0, 3), breakAfterIndices: [] };
      const phrase2 = { start: 5.0, end: 7, words: words.slice(3), breakAfterIndices: [] };
      window.__updateState({ words, phrases: [phrase, phrase2], captionTransforms: {}, captionLayout: 'hierarchy', emphasisSize: 'medium', textMotion: 'pop', keywordColor: '#C8FF3D', currentPreset: 'wayles-poppins', fontFamily: 'Poppins' }, { recordHistory: false });
      window.__captionEvents.captureCaptionEventsFromPhrases([phrase, phrase2], { force: true });
    });
    if (cut) await page.evaluate(async () => { const m = await import('/src/js/components/videoEditing.js'); m.removeSourceRanges([[1, 2.5]]); });
    for (let i = 0; i < 4; i++) await page.locator('#timeline-zoom-in').click();
    const seek = (t) => page.evaluate((x) => new Promise((r) => { const v = document.getElementById('preview-video'); v.pause(); v.addEventListener('seeked', () => setTimeout(r, 400), { once: true }); v.currentTime = x; }), t);
    await seek(4.2);
    const f = await page.locator('#preview-video').boundingBox();
    const r = await page.evaluate(() => window.__debugWordScreenRect(2));
    await page.mouse.click(f.x + r.centerX, f.y + r.centerY);
    await page.mouse.click(f.x + r.centerX, f.y + r.centerY);
    await seek(5.2);
    await page.locator('#timeline-add-keyframe-btn').click();
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => {
      const ph = document.getElementById('timeline-playhead').getBoundingClientRect();
      const markers = [...document.querySelectorAll('.timeline-marker')].filter((m) => !m.hidden).map((m) => { const b = m.getBoundingClientRect(); return b.x + b.width / 2; });
      return { playheadX: ph.x + ph.width / 2, markers };
    });
    expect(info.markers).toHaveLength(1);
    expect(Math.abs(info.markers[0] - info.playheadX)).toBeLessThanOrEqual(3);
  });
}
