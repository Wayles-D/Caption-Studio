// LIST CARDS (V2.8.6): "here are five home office hacks… the first one… my
// next one… another one… the last one" is found in the transcript; adding it
// pops five cards up on "five", each waiting (dimmed) until it is said, then
// lit and titled. Shape, layout, looks, sounds and connectors are the list's;
// titles, moments and pictures are each card's; every change is one Undo;
// removing asks first in the app's own dialog; it is saved with the project.
// Driven through the real List tool.
import { test, expect } from '@playwright/test';
import zlib from 'zlib';
import { showTool } from './helpers/dock.js';
import { cardBoxes, normalizeList } from '../../shared/listCards.js';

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
}

const state = (page) => page.evaluate(() => {
  const list = (window.__appState.lists || [])[0];
  return {
    list: list || null,
    pops: (window.__appState.soundEvents || []).filter((e) => e.source === 'list' && e.eventKey?.includes(':pop:')).map((e) => [e.soundId, +e.startTime.toFixed(2)]),
    reveals: (window.__appState.soundEvents || []).filter((e) => e.source === 'list' && e.eventKey?.includes(':reveal:')).length
  };
});

/** How opaque the preview is just inside card `i` (its lower-left area, clear of the title), 0–255. */
async function cardAlpha(page, list, i) {
  const frame = await page.locator('#preview-video').boundingBox();
  const b = cardBoxes(normalizeList(list), frame.width, frame.height)[i];
  return page.evaluate(([px, py]) => {
    const f = document.getElementById('preview-video').getBoundingClientRect();
    let best = 0;
    for (const c of document.querySelectorAll('#state-video canvas')) {
      const r = c.getBoundingClientRect();
      if (!r.width) continue;
      const s = c.width / r.width;
      const d = c.getContext('2d').getImageData(Math.round((f.x + px - r.left) * s), Math.round((f.y + py - r.top) * s), 1, 1).data;
      best = Math.max(best, d[3]);
    }
    return best;
  }, [b.cx - b.w * 0.3, b.cy + b.h * 0.36]);
}

const seek = (page, time) => page.evaluate((t) => new Promise((r) => {
  const v = document.getElementById('preview-video');
  v.pause();
  v.addEventListener('seeked', () => setTimeout(r, 400), { once: true });
  v.currentTime = t;
}), time);

/** A small solid PNG, made here, for "Picture". */
function png(w, h, rgb) {
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('a list said in the video becomes cards that pop up on the count and light up as each is said; one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const found = page.locator('[data-found-list="0"]');
  await expect(found).toContainText('five home office hacks');
  await expect(found).toContainText('5 cards · 5 found: MONITOR STAND · GOOD LIGHTING · STANDING DESK · PLANTS · CLEAR DESK');
  await page.locator('[data-add-found="0"]').click();

  const added = await state(page);
  expect(added.list.items.map((it) => it.title)).toEqual(['MONITOR STAND', 'GOOD LIGHTING', 'STANDING DESK', 'PLANTS', 'CLEAR DESK']);
  // A pop for each card, one after another from the announcement.
  expect(added.pops.length).toBe(5);
  expect(added.pops.every(([, at], i) => i === 0 || at > added.pops[i - 1][1])).toBe(true);
  // Already cards: no longer offered.
  await expect(page.locator('[data-found-list]')).toHaveCount(0);

  // On the video: card 3 waits dimmed while card 1 is talked about, then lights up when it is said.
  const t = added.list.t;
  await seek(page, t.items[0] + 0.6);
  const waiting = await cardAlpha(page, added.list, 2);
  await seek(page, t.items[2] + 0.6);
  const said = await cardAlpha(page, added.list, 2);
  console.log('card 3 alpha: waiting', waiting, 'said', said);
  expect(waiting).toBeGreaterThan(40);
  expect(waiting).toBeLessThan(170);
  expect(said).toBeGreaterThan(230);

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).list).toBeNull();
  expect((await state(page)).pops.length).toBe(0);
  expect(errs).toEqual([]);
});

test('shape, layout, looks, sounds and connectors are the list\'s; titles, moments and pictures each card\'s; removing asks; saved with the project', async ({ page }) => {
  test.setTimeout(90000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  await page.locator('[data-add-found="0"]').click();
  const list = async () => (await state(page)).list;

  // Hexagons in a 3-column grid; each change is its own Undo.
  await page.locator('[data-list-shape="hexagon"]').click();
  await page.locator('label', { has: page.locator('input[name="list-arrangement"][value="grid"]') }).click();
  expect((await list()).shape).toBe('hexagon');
  expect((await list()).layout.arrangement).toBe('grid');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await list()).layout.arrangement).toBe('row');
  expect((await list()).shape).toBe('hexagon');

  // How many: one more waits unsaid; one fewer drops the last.
  await page.locator('#list-more').click();
  await expect(page.locator('#list-count')).toHaveText('6');
  expect((await list()).items[5].at).toBeNull();
  await page.locator('#list-fewer').click();
  await page.locator('#list-fewer').click();
  expect((await list()).items.map((it) => it.title)).toEqual(['MONITOR STAND', 'GOOD LIGHTING', 'STANDING DESK', 'PLANTS']);

  // Looks: blurred while waiting, done cards leave after 2 s.
  await page.locator('label', { has: page.locator('input[name="list-upcoming"][value="blur"]') }).click();
  await page.locator('label', { has: page.locator('input[name="list-done"][value="leave"]') }).click();
  await expect(page.locator('#list-done-after')).toBeVisible();
  expect((await list()).states).toMatchObject({ upcoming: 'blur', done: 'leave' });

  // Sounds: no pop, a reveal sound from the library.
  await page.locator('#list-pop-sound').selectOption('');
  await page.locator('#list-reveal-sound').selectOption('micro-tick-sharp');
  await expect.poll(async () => { const s = await state(page); return [s.pops.length, s.reveals]; }).toEqual([0, 4]);

  // Connectors: dotted, in front, with arrows.
  await page.locator('label[title="Join the cards in order"]').click();
  await page.locator('label', { has: page.locator('input[name="list-connector-style"][value="dotted"]') }).click();
  await page.locator('label', { has: page.locator('input[name="list-connector-place"][value="front"]') }).click();
  await page.locator('label[title="Arrows"]').click();
  expect((await list()).connectors).toMatchObject({ enabled: true, style: 'dotted', place: 'front', arrows: true });

  // Any colour, from the colour picker: a dark navy card gets light titles; then your own glow.
  const pick = async (id, hex) => {
    await page.locator(`#${id}`).click();
    const input = page.locator('[data-radix-popper-content-wrapper] input').first();
    await input.fill(hex);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
  };
  await pick('list-card-colour', '1B2A4A');
  await expect.poll(async () => (await list()).cardColour.toUpperCase()).toBe('#1B2A4A');
  expect((await list()).textColour).toBe('#FFFFFF');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await list()).cardColour.toUpperCase()).toBe('#FFFFFF');
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await list()).cardColour.toUpperCase()).toBe('#1B2A4A');
  await page.locator('label', { has: page.locator('input[name="list-current"][value="glow"]') }).click();
  await pick('list-glow-colour', 'FF2D95');
  await expect.poll(async () => (await list()).states.glowColour.toUpperCase()).toBe('#FF2D95');

  // A title is saved on leaving the field; a card can be marked "not said".
  const title = page.locator('#list-title-1');
  await title.fill('Ring light');
  await title.press('Enter');
  await expect.poll(async () => (await list()).items[1].title).toBe('Ring light');
  await page.locator('[data-list-unsay="3"]').click();
  expect((await list()).items[3].at).toBeNull();

  // A picture in the first card, an icon in the second; "Colour only" takes it back.
  await page.locator('[data-list-item="0"] input[type="file"]').setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: png(80, 40, [220, 40, 40]) });
  await expect.poll(async () => (await list()).items[0].imageAssetId, { timeout: 15000 }).toBeTruthy();
  await page.locator('[data-list-icon="1"]').click();
  await page.locator('[data-list-icon-choice="Lightbulb"]').click();
  expect((await list()).items[1].icon).toBe('Lightbulb');
  await page.locator('[data-list-fill-clear="0"]').click();
  await expect.poll(async () => (await list()).items[0].imageAssetId).toBeFalsy();

  // Removing asks first, in the app's own dialog; Undo brings it back.
  await page.locator('#list-remove').click();
  await expect(page.locator('#list-remove-dialog')).toContainText('Remove this list?');
  await page.locator('#list-remove-dialog-confirm').click();
  await expect.poll(async () => (await state(page)).list).toBeNull();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await list())?.items.length).toBe(4);

  // Saved with the project: a reload brings the list back as it was.
  await page.waitForTimeout(1500);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await expect.poll(async () => { const l = await list(); return l && [l.shape, l.items[1].title, l.items[1].icon, l.connectors.style]; })
    .toEqual(['hexagon', 'Ring light', 'Lightbulb', 'dotted']);
  expect(errs).toEqual([]);
});

test('a list keyframed in the List panel: ◆, then moving the set later is a second keyframe; the panel follows the playhead; stop animating', async ({ page }) => {
  await setup(page);
  await page.locator('[data-add-found="0"]').click();
  const list = async () => (await state(page)).list;
  const t = (await list()).t;
  await seek(page, t.announce + 0.3);
  await page.locator('#list-keyframe').click();
  await expect(page.locator('#list-animation-state')).toHaveText('Animated · 1 keyframe');
  const x0 = (await list()).layout.x;

  // Later, nudge "Across" with the keyboard: a second keyframe, the resting place unchanged.
  await seek(page, t.items[3]);
  const across = page.locator('#list-x');
  await across.focus();
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('#list-animation-state')).toHaveText('Animated · 2 keyframes');
  const l = await list();
  expect(l.layout.x).toBe(x0);
  expect(l.keyframes[1].values.positionX).toBe(x0 + 15);

  // The panel shows where the set is at the playhead: back at the start, its first place.
  await seek(page, t.announce + 0.1);
  await expect(across).toHaveValue(String(x0));
  await page.locator('#list-keyframes-clear').click();
  await expect(page.locator('#list-animation-state')).toHaveText('Animate position and size');
  expect((await list()).keyframes).toBeUndefined();
});

test('one card animated on its own: ◆ on the card, later a new colour — a keyframe for that card only; back to the list look; the list can go behind someone', async ({ page }) => {
  await setup(page);
  await page.locator('[data-add-found="0"]').click();
  const list = async () => (await state(page)).list;
  const t = (await list()).t;
  // The list has its layer order and "Behind a subject", like any layer.
  await expect(page.locator('#list-behind-pick, #list-behind-repick').first()).toBeVisible();

  await page.locator('[data-card-look-toggle="0"]').click();
  await seek(page, t.items[0] + 0.2);
  await page.locator('[data-card-keyframe="0"]').click();
  await expect(page.locator('#card-0-animation')).toHaveText('Animated · 1 keyframe');
  await seek(page, t.items[2]);
  await page.locator('#card-0-colour').click();
  await page.locator('[data-radix-popper-content-wrapper] input').first().fill('FF2D2D');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(async () => (await list()).items[0].keyframes?.length).toBe(2);
  const card = (await list()).items[0];
  expect(card.keyframes[1].values.fillColor).toBe('#FF2D2D');
  expect(card.cardColour).toBeUndefined();
  expect((await list()).items[1].keyframes).toBeUndefined();

  // Back to the list's look: its own colour, size and animation gone.
  await page.locator('[data-card-reset="0"]').click();
  await expect.poll(async () => (await list()).items[0].keyframes).toBeUndefined();
  expect((await list()).items[0].cardColour).toBeUndefined();
});
