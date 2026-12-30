// IDEAS, SHOWN (V2.9.133) in the real editor, and "Will people stay?". The scenes themselves: backend/test_ideas.js.
import { test, expect } from '@playwright/test';

async function demo(page, size) {
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
const layer = (page) => page.evaluate(() => window.__appState.motionLayers.at(-1));

test('blocks: from the gallery, their words changed, then opened as parts', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await demo(page, { width: 1440, height: 1000 });
  await page.locator('#timeline-add-motion-btn').click();
  await expect(page.locator('#motion-idea-scenes [data-motion-recipe]')).toHaveCount(9);
  await page.locator('[data-motion-recipe="stackUp"]').click();
  await page.locator('#motion-items').fill('Hook; Story; Proof'); await page.locator('#motion-items').press('Enter');
  await expect.poll(async () => (await layer(page)).params.items).toBe('Hook; Story; Proof');
  await page.locator('#motion-top-none').click();
  await expect.poll(async () => (await layer(page)).params.top).toBe('none');
  await page.locator('#motion-edit-parts').click();
  await expect.poll(async () => (await layer(page)).scene?.nodes.filter((n) => /^block-\d+$/.test(n.id)).length).toBe(3);
  expect(errors).toEqual([]);
});

test('a line with a pill in it, and drops that melt together', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await demo(page, { width: 1440, height: 1000 });
  await page.locator('#timeline-add-motion-btn').click(); await page.locator('[data-motion-recipe="wordsAndPictures"]').click();
  await page.locator('#motion-pills').fill('people finish'); await page.locator('#motion-pills').press('Enter');
  await expect.poll(async () => (await layer(page)).params.pills).toBe('people finish');
  await page.locator('#motion-edit-parts').click();
  await expect.poll(async () => (await layer(page)).scene?.nodes.filter((n) => /-pill$/.test(n.id)).length).toBe(1);
  expect(errors).toEqual([]);
});

test('on a phone: labels round a middle, and nothing wider than the screen', async ({ page }) => {
  test.setTimeout(120000);
  await demo(page, { width: 390, height: 844 });
  await page.locator('#timeline-add-motion-btn').click();
  const card = page.locator('[data-motion-recipe="ideaWeb"]'); await card.scrollIntoViewIfNeeded(); await card.click();
  await page.locator('#motion-middle').fill('One app'); await page.locator('#motion-middle').press('Enter');
  await expect.poll(async () => (await layer(page)).params.middle).toBe('One app');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('will people stay: says what loses them, and says when it is mended', async ({ page }) => {
  await demo(page, { width: 1300, height: 950 });
  await page.locator('#timeline-add-motion-btn').click(); await page.locator('#motion-make-story').click();
  const box = page.locator('#story-script'); await box.fill('Too short'); await expect(page.locator('#story-stay')).toHaveCount(0);
  await box.fill('Hey guys, welcome back to my channel. Today we look at colour in short videos.');
  await page.locator('#story-stay summary').click();
  await expect(page.locator('[data-stay="open"]')).toHaveAttribute('data-good', 'false');
  await expect(page.locator('[data-stay="ask"]')).toHaveAttribute('data-good', 'false');
  await box.fill('Most videos use too many colours. Pick one and stay with it. Save this for your next edit.');
  await expect(page.locator('#story-stay summary')).toContainText('Looks good');
});
