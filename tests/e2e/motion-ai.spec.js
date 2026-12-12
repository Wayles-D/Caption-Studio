// ASK AI (Motion Studio, Stage 5), in the real editor, with fake AI services
// answering like the real ones (no real key is needed or used):
//   - the service settings check themselves (key, model) before anything is sent;
//   - the key's eye shows and hides it; the key is never saved (gone after a reload,
//     never in storage) while the service and model are remembered;
//   - "Describe it to AI": the AI's first code is broken, BHYND sends the error
//     back, the fixed code builds the parts on the video; one Undo;
//   - a follow-up sends the code there is, so the AI changes it;
//   - a service that refuses web pages is reached through BHYND's relay;
//   - code on one setting written by the AI lands as a draft to save.
// The formats, the brief and the relay itself: backend/test_motion_ai.js.
//
// Hits :5173 explicitly. Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';
const GREEN = [0x22, 0xC5, 0x5E];

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1); });
}
const seek = async (page, t) => {
  await page.evaluate((x) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    let done = false;
    const finish = () => { if (!done) { done = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); } };
    v.addEventListener('seeked', finish, { once: true });
    window.__timelineClock.seekTimeline(x);
    setTimeout(finish, 2000);
  }), t);
  await page.waitForTimeout(300);
};
const layer = (page) => page.evaluate(() => window.__appState.motionLayers[0]);
const colourAt = (page, rgb, tol = 40) => page.evaluate(({ c, k }) => {
  const cv = document.getElementById('text-elements-canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0; let sx = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200 || Math.abs(d[i] - c[0]) > k || Math.abs(d[i + 1] - c[1]) > k || Math.abs(d[i + 2] - c[2]) > k) continue;
    n++; sx += (i >> 2) % cv.width;
  }
  return { n, x: n ? sx / n / cv.width : null };
}, { c: rgb, k: tol });
const fence = (code) => `Here is your motion.\n\`\`\`js\n${code}\n\`\`\``;
const openAiAnswer = (text) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }) });

test('describe a motion: settings checked, key never saved, broken code fixed by the AI, built on the video, follow-up, Undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  const answers = [
    fence("// Plan: one green square\nshape({ name: 'Square', shape: rect(300), colr: '#22C55E', x: width / 2, y: heigth / 2 });"),
    fence("// Plan: one green square, in the middle\nshape({ name: 'Square', shape: rect(300), color: '#22C55E', x: width / 2, y: height / 2 });"),
    fence("// Plan: the square, smaller, on the left\nshape({ name: 'Square', shape: rect(150), color: '#22C55E', x: width / 4, y: height / 2 });")
  ];
  await page.route('https://api.openai.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); return; }
    if (route.request().url().endsWith('/models')) { await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ data: [{ id: 'fake-mini' }, { id: 'fake-pro' }] }) }); return; }
    calls.push({ auth: route.request().headers().authorization, body: JSON.parse(route.request().postData()) });
    await route.fulfill(openAiAnswer(answers.shift()));
  });
  await setup(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="ai"]').click();
  await expect(page.locator('#motion-ai-request')).toBeFocused();

  // Nothing is sent until the settings and the description are complete.
  await page.locator('#motion-ai-write').click();
  await expect(page.locator('#motion-ai-request-error')).toContainText('Describe what you want first');
  await expect(page.locator('#motion-ai-key-error')).toContainText('Paste your OpenAI key');
  await expect(page.locator('#motion-ai-model-error')).toBeVisible();
  expect(calls.length).toBe(0);

  // The key: hidden, its eye shows and hides it.
  const key = page.locator('#motion-ai-key');
  await key.fill('sk-test-123');
  await expect(key).toHaveAttribute('type', 'password');
  const eye = page.getByRole('button', { name: 'Show key' }).first();
  await eye.click();
  await expect(key).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide key' }).first().click();
  await expect(key).toHaveAttribute('type', 'password');
  await expect(page.locator('#motion-ai-key-error')).toHaveCount(0);

  await page.locator('#motion-ai-load-models').click();
  await expect(page.locator('#motion-ai-settings')).toContainText('2 models found');
  await page.locator('#motion-ai-model').fill('fake-pro');
  await page.locator('[data-ai-idea="0"]').click();
  await page.locator('#motion-ai-request').fill('A green square in the middle');
  await page.locator('#motion-ai-write').click();
  await expect(page.locator('#motion-ai-status')).toContainText('Done: 1 part, written by fake-pro (it fixed its own code 1 time)', { timeout: 15000 });

  // What the AI was sent: the key, the brief, the scene; then its own broken code and the exact problem.
  expect(calls.length).toBe(2);
  expect(calls[0].auth).toBe('Bearer sk-test-123');
  expect(calls[0].body.model).toBe('fake-pro');
  expect(calls[0].body.messages[0].content).toContain('BEFORE YOU ANSWER, CHECK');
  expect(calls[0].body.messages[1].content).toContain('It is empty: build it from scratch.');
  expect(calls[0].body.messages[1].content).toContain('A green square in the middle');
  expect(calls[1].body.messages[3].content).toMatch(/is not something the code knows/);

  // On the video, in the middle; its code is in the Code card.
  const l = await layer(page);
  expect(l.script).toContain("color: '#22C55E'");
  await page.locator('#motion-studio-tab-code').click();
  await expect(page.locator('#motion-script-code')).toHaveValue(/one green square, in the middle/);
  await page.locator('#motion-studio-tab-ai').click();
  await seek(page, l.start + 1);
  const sq = await colourAt(page, GREEN);
  expect(sq.n).toBeGreaterThan(1000);
  expect(Math.abs(sq.x - 0.5)).toBeLessThan(0.02);

  // A follow-up: the AI is given the code there is, and changes it.
  await expect(page.locator('#motion-ai-write')).toHaveText('Change it');
  await page.locator('#motion-ai-request').fill('Make it smaller and move it to the left');
  await page.locator('#motion-ai-write').click();
  await expect(page.locator('#motion-ai-status')).toContainText('Done: 1 part', { timeout: 15000 });
  expect(calls[2].body.messages[1].content).toContain('ITS CODE NOW');
  expect(calls[2].body.messages[1].content).toContain('one green square, in the middle');
  await seek(page, l.start + 1);
  expect((await colourAt(page, GREEN)).x).toBeLessThan(0.3);

  // One Undo puts the first version back.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await layer(page)).script).toContain('in the middle');

  // The key is never saved; the service and model are remembered.
  await page.waitForTimeout(1200);
  const stored = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))));
  expect(stored).not.toContain('sk-test-123');
  await page.reload();
  await page.waitForFunction(() => (window.__appState?.motionLayers || []).length === 1, null, { timeout: 20000 });
  // The reload stays on the Motion Studio page (its own address, V2.9.33).
  await expect(page.locator('#motion-studio-back')).toBeVisible();
  await page.locator('#motion-ai-write').click();
  await expect(page.locator('#motion-ai-key')).toHaveValue('');
  await expect(page.locator('#motion-ai-model')).toHaveValue('fake-pro');
  expect(errors).toEqual([]);
});

test('a service that refuses web pages goes through the relay; code on one setting written by the AI', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const relayed = [];
  // The service blocks the browser (no CORS) …
  await page.route('https://api.mistral.ai/**', (route) => route.abort('failed'));
  // … so the app asks BHYND's relay, which answers as the service would.
  await page.route('**/api/ai/relay', async (route) => {
    const body = JSON.parse(route.request().postData());
    relayed.push(body);
    const code = body.system.includes('ONE setting')
      ? 'value + sin(time * 4) * 40'
      : "shape({ name: 'Dot', shape: circle(200), color: '#22C55E', x: width / 2, y: height / 2 });";
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 200, json: { choices: [{ message: { content: fence(code) } }] } }) });
  });
  await setup(page);
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="ai"]').click();
  await page.locator('#motion-ai-provider').selectOption('mistral');
  await page.locator('#motion-ai-key').fill('mk-1');
  await page.locator('#motion-ai-model').fill('mistral-large');
  await page.locator('#motion-ai-request').fill('A green dot');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('#motion-ai-status')).toContainText('Done: 1 part', { timeout: 15000 });
  expect(relayed[0]).toMatchObject({ kind: 'chat', protocol: 'openai', baseUrl: 'https://api.mistral.ai/v1', key: 'mk-1', model: 'mistral-large' });

  // The dot's up-and-down, written by the AI, tried, waiting to be saved.
  await page.locator('#motion-studio-tab-parts').click();
  await page.locator('[data-part-id]').first().click();
  await page.locator('#motion-code-add').selectOption('transform.y');
  await page.locator('#motion-code-transform-y-ai-toggle').click();
  await page.locator('#motion-code-transform-y-ai').fill('bob up and down gently');
  await page.locator('#motion-code-transform-y-ai-write').click();
  await expect(page.locator('#motion-code-transform-y-ai-panel')).toContainText('Written and tried', { timeout: 15000 });
  await expect(page.locator('#motion-code-transform-y')).toHaveValue('value + sin(time * 4) * 40');
  expect(relayed[1].messages[0].content).toContain('"Up and down" (transform.y) of the part "Dot"');
  await page.locator('#motion-code-transform-y-save').click();
  await expect.poll(async () => (await layer(page)).scene.nodes[0].code?.['transform.y']).toBe('value + sin(time * 4) * 40');
  expect(errors).toEqual([]);
});
