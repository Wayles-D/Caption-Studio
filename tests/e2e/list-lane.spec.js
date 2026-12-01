// LISTS, FULLY IN HAND (V2.9.5): a list has its own lane on the timeline (only
// while there is one) — one clip, a numbered mark for each card at the moment
// it is said; a mark taps to that card (its look opens) and drags to retime
// it, one Undo. Each card can have its own SHAPE; several ticked cards change
// together; a card tapped on the video is selected; the List panel's sliders
// change the cards LIVE while they move, one Undo per drag; Delete removes a
// selected list.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';
import { cardBoxes, normalizeList, listAtTime, cardAtTime } from '../../shared/listCards.js';

const APP_URL = 'http://localhost:5173/?splash=0';
const SCRIPT = 'Here are five home office hacks to work better. The first one is a monitor stand. The second one is good lighting. My next one is a standing desk. Another one is plants. And the last one, a clear desk.';

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate((text) => {
    let t = 0.2;
    const words = text.split(' ').map((word, wordIndex) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.18).toFixed(2), wordIndex }; t += 0.2; return w; });
    window.__updateState({ words, phrases: [] }, { recordHistory: false });
  }, SCRIPT);
  await showTool(page, 'List');
  await page.locator('[data-add-found="0"]').click();
}

const list = (page) => page.evaluate(() => (window.__appState.lists || [])[0] || null);
const seek = (page, t) => page.evaluate((x) => new Promise((r) => { const v = document.getElementById('preview-video'); v.pause(); v.addEventListener('seeked', () => setTimeout(r, 300), { once: true }); v.currentTime = x; }), t);

test('the Lists lane: one clip, a mark per card; a mark opens that card and drags to retime it (one Undo); Delete removes the list', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const lane = page.locator('.timeline-audio-lane[data-lane="lists"]');
  await expect(lane).toBeVisible();
  await expect(lane.locator('.timeline-text-clip.is-list')).toHaveCount(1);
  await expect(lane.locator('.timeline-list-card-mark')).toHaveCount(5);

  // Tap card 3's mark: that card's look opens in the List panel.
  await lane.locator('[data-list-card="2"]').click();
  await expect(page.locator('[data-card-look="2"]')).toBeVisible();
  await expect(lane.locator('[data-list-card="2"]')).toHaveClass(/selected/);

  // Drag card 2's mark later: it lights up later; one Undo puts it back.
  const before = (await list(page)).items[1].at;
  const mark = await lane.locator('[data-list-card="1"]').boundingBox();
  await page.mouse.move(mark.x + mark.width / 2, mark.y + mark.height / 2);
  await page.mouse.down();
  await page.mouse.move(mark.x + mark.width / 2 + 25, mark.y + mark.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await list(page)).items[1].at).toBeGreaterThan(before + 0.05);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await list(page)).items[1].at).toBeCloseTo(before, 3);

  // The list's clip selected: Delete removes the list (and the lane goes); Undo brings it back.
  await lane.locator('.timeline-text-clip.is-list').click({ position: { x: 4, y: 4 } });
  await expect(page.locator('#timeline-delete-btn')).toHaveAttribute('aria-label', 'Delete the selected list');
  await page.locator('#timeline-delete-btn').click();
  await expect.poll(() => list(page)).toBeNull();
  await expect(lane).toBeHidden();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await list(page))?.count).toBe(5);
  expect(errs).toEqual([]);
});

test('each card its own shape; several ticked cards change together; a card tapped on the video is selected', async ({ page }) => {
  await setup(page);
  const t = (await list(page)).t;
  // Card 3 alone a hexagon.
  await page.locator('[data-card-look-toggle="2"]').click();
  await page.locator('[data-card-look="2"] [data-card-shape="hexagon"]').click();
  await expect.poll(async () => (await list(page)).items.map((it) => it.shape ?? null)).toEqual([null, null, 'hexagon', null, null]);

  // Cards 1 and 2 ticked: their opacity together, card 3 untouched — one write.
  await page.locator('[data-card-select="0"]').check();
  await page.locator('[data-card-select="1"]').check();
  await expect(page.locator('#list-selected-cards')).toContainText('2 cards selected');
  const opacity = page.locator('#card-selected-opacity');
  await opacity.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await list(page)).items.map((it) => it.opacity)).toEqual([96, 96, 100, 100, 100]);

  // A card tapped on the video: that card is selected, its look open.
  await seek(page, t.items[4] + 0.6);
  const frame = await page.locator('#preview-video').boundingBox();
  const l = await list(page);
  const shown = listAtTime(normalizeList(l), t.items[4] + 0.6);
  const boxes = cardBoxes({ ...shown, items: shown.items.map((it) => cardAtTime(shown, it, t.items[4] + 0.6)) }, frame.width, frame.height);
  await page.mouse.click(frame.x + boxes[3].cx, frame.y + boxes[3].cy);
  await expect.poll(() => page.evaluate(() => window.__listSelection?.() ?? null)).toEqual({ listId: l.id, itemIds: [l.items[3].id] });
  await expect(page.locator('[data-card-look="3"]')).toBeVisible();
});

test('the List panel sliders change the cards live while they move; one Undo per drag', async ({ page }) => {
  await setup(page);
  const size0 = (await list(page)).layout.size;
  const slider = page.locator('#list-size');
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 6 });
  // Still held: the cards have already changed.
  const live = (await list(page)).layout.size;
  expect(live).not.toBe(size0);
  await page.mouse.up();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await list(page)).layout.size).toBe(size0);
});
