// DESCRIBE IT (V2.9.86), in the real editor, with a stand-in for the AI's
// answer: words in the gallery's box become a motion on the video; asking
// again changes it (one Undo each); changes made by hand are asked about
// first; empty words, errors, Stop, none left and "not set up" are all said
// plainly; the same on a phone. The plans, the drawing and the server's
// limits: backend/test_describe.js. Needs the backend (its fonts).
import { test, expect } from '@playwright/test';

async function demo(page, size = { width: 1440, height: 1000 }) {
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
const layers = (page) => page.evaluate(() => window.__appState.motionLayers);
const undo = async (page) => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); };
const plan = (text, color, more = {}) => ({ note: `Your words, "${text}".`, length: 3, items: [{ kind: 'words', text, color, size: 'huge', in: 'pop', out: 'shards', start: 0, end: 3 }], ...more });
/** A stand-in for the server: `answers` in turn (the last one again and again). */
async function server(page, answers, { left = 5, available = true } = {}) {
  const sent = []; let n = left;
  await page.route('**/api/ai/describe', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { available, left: n } });
    sent.push(route.request().postDataJSON());
    const a = answers.length > 1 ? answers.shift() : answers[0];
    if (a === 'wait') return undefined;
    if (a.message) return route.fulfill({ status: a.status || 502, json: a });
    n -= 1;
    return route.fulfill({ json: { plan: a, left: n } });
  });
  return sent;
}

test('say it, it appears; say what to change, it changes; one Undo each', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const sent = await server(page, [plan('MEGA SALE', '#FF0000'), plan('MEGA SALE', '#0000FF'), { note: 'A neon sign.', ready: 'neonSign', settings: { word: 'Open' } }]);
  await demo(page);
  await page.locator('#timeline-add-motion-btn').click();
  await expect(page.locator('#motion-describe-left')).toHaveText('5 left today');
  await page.locator('#motion-describe-go').click();
  await expect(page.locator('#motion-describe-error')).toHaveText('Say what you want to see first.');
  await page.locator('#motion-describe [data-describe-idea]').first().click();
  await expect(page.locator('#motion-describe-error')).toHaveCount(0);
  await expect(page.locator('#motion-describe-text')).toHaveValue(/sale title/);
  await page.locator('#motion-describe-text').press('Enter');
  await expect.poll(async () => (await layers(page)).length).toBe(1);
  expect(sent[0]).toMatchObject({ request: expect.stringMatching(/sale title/), width: 1080, plan: null, pictures: 0 });
  expect(sent[0].room).toBeGreaterThan(1);
  const [made] = await layers(page);
  expect(made.name).toBe('MEGA SALE');
  expect(made.end - made.start).toBeCloseTo(3, 1);
  await expect(page.locator('#motion-describe-change-note')).toHaveText('Your words, "MEGA SALE".');
  await expect(page.locator('#motion-describe-text')).toHaveValue('');
  // It is on the video: red.
  await page.evaluate((t) => window.__timelineClock.seekTimeline(t), made.start + 1.5);
  const red = () => page.evaluate(() => { const c = document.getElementById('text-elements-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const n = { red: 0, blue: 0 }; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { if (d[i] > 200 && d[i + 2] < 60) n.red++; if (d[i + 2] > 200 && d[i] < 60) n.blue++; } return n; });
  await expect.poll(async () => (await red()).red).toBeGreaterThan(200);

  await page.locator('#motion-describe-change-text').fill('make it blue');
  await page.locator('#motion-describe-change-go').click();
  await expect.poll(async () => (await red()).blue).toBeGreaterThan(200);
  expect(sent[1].plan.items[0].text).toBe('MEGA SALE');
  expect((await layers(page)).map((l) => l.id)).toEqual([made.id]);
  await undo(page);
  await expect.poll(async () => (await red()).red).toBeGreaterThan(200);
  await undo(page);
  await expect.poll(async () => (await layers(page)).length).toBe(0);

  // A ready-made scene, with its own quick settings; what is changed there is kept when asking again.
  await page.locator('#motion-describe-text').fill('a neon open sign');
  await page.locator('#motion-describe-go').click();
  await expect.poll(async () => (await layers(page))[0]?.recipe).toBe('neonSign');
  await page.locator('#motion-word').fill('Closed'); await page.locator('#motion-word').press('Enter');
  await expect.poll(async () => (await layers(page))[0].params.word).toBe('Closed');
  await page.locator('#motion-describe-change-text').fill('green'); await page.locator('#motion-describe-change-go').click();
  await expect.poll(() => sent.length).toBe(4);
  expect(sent[3].plan).toMatchObject({ ready: 'neonSign', settings: { word: 'Closed' } });
  expect(errors).toEqual([]);
});

test('changes made by hand are asked about; errors, Stop and none left are said plainly', async ({ page }) => {
  test.setTimeout(90000);
  const sent = await server(page, [plan('Hello', '#FF0000'), { message: 'Lots of people are using this right now. Try again in 40 seconds.', left: 1 }, 'wait', plan('Bye', '#FF0000')], { left: 2 });
  await demo(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('#motion-describe-text').fill('hello'); await page.locator('#motion-describe-go').click();
  await expect.poll(async () => (await layers(page)).length).toBe(1);
  await page.evaluate(() => { const l = window.__appState.motionLayers[0]; window.__motionLayers.editMotionScene(l.id, (s) => ({ ...s, nodes: s.nodes.map((n) => ({ ...n, transform: { ...n.transform, x: 100 } })) })); });
  await page.locator('#motion-describe-change-text').fill('slower'); await page.locator('#motion-describe-change-go').click();
  await expect(page.locator('#motion-describe-change-confirm')).toBeVisible();
  expect(sent.length).toBe(1);
  await page.locator('#motion-describe-change-confirm').getByRole('button', { name: 'Make it again' }).click();
  await expect(page.locator('#motion-describe-change-error')).toContainText('Try again in 40 seconds');
  await expect(page.locator('#motion-describe-change-text')).toHaveValue('slower');
  expect((await layers(page))[0].scene.nodes[0].transform.x).toBe(100);

  await page.locator('#motion-describe-text').fill('another'); await page.locator('#motion-describe-go').click();
  await page.locator('#motion-describe-stop').click();
  await expect(page.locator('#motion-describe-error')).toHaveText('Stopped. Nothing was changed.');
  await page.locator('#motion-describe-go').click();
  await expect.poll(async () => (await layers(page)).length).toBe(2);
  await expect(page.locator('#motion-describe-left')).toHaveText('None left today. More tomorrow.');
  await expect(page.locator('#motion-describe-go')).toBeDisabled();
});

test('a server without it shows no box, and the rest of the gallery as before', async ({ page }) => {
  await server(page, [plan('x', '#FF0000')], { available: false });
  await demo(page);
  await page.locator('#timeline-add-motion-btn').click();
  await expect(page.locator('[data-motion-recipe="ball"]')).toBeVisible();
  await expect(page.locator('#motion-describe')).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('said and made, nothing off the side', async ({ page }) => {
    test.setTimeout(60000);
    await server(page, [plan('Hey', '#FF0000')]);
    await demo(page, { width: 390, height: 844 });
    await page.evaluate(() => document.getElementById('timeline-add-motion-btn').click());
    await page.locator('#motion-describe-text').scrollIntoViewIfNeeded();
    expect(await page.locator('#motion-describe-text').evaluate((el) => parseFloat(getComputedStyle(el).fontSize)), 'no zoom when typing').toBeGreaterThanOrEqual(16);
    await page.locator('#motion-describe-text').fill('hey'); await page.locator('#motion-describe-go').tap();
    await expect.poll(async () => (await layers(page)).length).toBe(1);
    await expect(page.locator('#motion-editor')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
