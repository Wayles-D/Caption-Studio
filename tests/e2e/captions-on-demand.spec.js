// CAPTIONS ON DEMAND (V2.9.36). Importing a video brings in the video only,
// with no captions; they are made later from the Captions tools, the way
// CapCut works: plain, or in a template picked in Templates.
//
// The import is real (the real server stores the video without transcribing
// it). The transcription itself is answered by a stand-in, so the test is
// the same every run and costs no transcription call.
//
// Needs `npm run dev:all` (backend + :5173).
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';
test.describe.configure({ timeout: 3 * 60 * 1000 });

const SAID = 'so I am using this caption tool to cut my video first'.split(' ');
const WORDS = SAID.map((word, i) => ({ word, wordIndex: i, start: 0.4 + i * 0.35, end: 0.4 + i * 0.35 + 0.3 }));
const PHRASES = [
  { start: WORDS[0].start, end: WORDS[5].end, words: WORDS.slice(0, 6) },
  { start: WORDS[6].start, end: WORDS[11].end, words: WORDS.slice(6) }
];

async function importVideo(page, { transcribeBody = null, uploadSeen = [] } = {}) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.route('**/api/upload', async (route) => {
    uploadSeen.push(route.request().postData() || '');
    await route.continue();
  });
  await page.route('**/api/upload/transcribe', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    if (transcribeBody) transcribeBody.push(body);
    await new Promise((r) => setTimeout(r, 400));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, baseName: body.baseName, words: WORDS, phrases: PHRASES, contentEvents: [], visualSuggestions: [], analysisError: null }) });
  });
  await page.goto(APP_URL);
  await page.locator('#video-file-input').setInputFiles('public/demo-video.mp4');
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 60 * 1000 });
}

const wordCount = (page) => page.evaluate(() => (window.__appState?.words || []).length);

test('an import brings the video in with no captions, and says where to add them', async ({ page }) => {
  const uploadSeen = [];
  const started = Date.now();
  await importVideo(page, { uploadSeen });
  expect(uploadSeen[0]).toContain('name="transcribe"');
  expect(Date.now() - started).toBeLessThan(60 * 1000);
  await expect(page.getByText('Video imported. Watch it and cut it, then add captions from Captions when you are ready.')).toBeVisible();
  expect(await wordCount(page)).toBe(0);
  // Text tool: the card is there, plain or a template.
  await showTool(page, 'Text');
  const card = page.locator('#generate-captions');
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: 'Plain captions' })).toBeVisible();
  await card.getByRole('button', { name: 'Choose a template' }).click();
  await expect(page.locator('#generate-captions-templates')).toBeVisible();
});

test('plain captions: one click makes them in the current style', async ({ page }) => {
  const sent = [];
  await importVideo(page, { transcribeBody: sent });
  await showTool(page, 'Text');
  await page.locator('#generate-captions').getByRole('button', { name: 'Plain captions' }).click();
  await expect(page.locator('#generate-captions-status')).toContainText('Making your captions');
  await expect(page.locator('#generate-captions')).toHaveCount(0, { timeout: 10000 });
  expect(sent[0].baseName).toMatch(/^[0-9a-f-]{36}$/);
  expect(await wordCount(page)).toBe(WORDS.length);
  expect(await page.evaluate(() => (window.__captionEvents.getCaptionEvents() || []).length)).toBe(2);
  await expect(page.getByText('Captions added.')).toBeVisible();
});

test('a template click only chooses it; the button makes the captions in it', async ({ page }) => {
  const sent = [];
  await importVideo(page, { transcribeBody: sent });
  await showTool(page, 'Templates');
  await expect(page.locator('#generate-captions-templates')).toBeVisible();
  // Browsing looks makes nothing (V2.9.80): the person may just be watching.
  await page.locator('[data-template="headline"]').click();
  await expect(page.locator('[data-template="headline"]')).toHaveAttribute('aria-checked', 'true');
  await page.waitForTimeout(800);
  expect(sent.length).toBe(0);
  expect(await wordCount(page)).toBe(0);
  // Tapping the chosen look again un-chooses it.
  await page.locator('[data-template="headline"]').click();
  await expect(page.locator('[data-template="headline"]')).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#generate-captions-chosen-t')).toHaveCount(0);
  await page.locator('[data-template="headline"]').click();
  const make = page.locator('#generate-captions-chosen-t');
  await expect(make).toContainText('Make captions in Headline');
  expect(sent.length).toBe(0);
  await make.click();
  await expect(page.locator('#generate-captions-status')).toContainText('Making your captions in Headline');
  await expect(page.locator('#generate-captions-templates')).toHaveCount(0, { timeout: 10000 });
  expect(await wordCount(page)).toBe(WORDS.length);
  await expect(page.locator('[data-template="headline"]')).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => window.__appState.captionTemplate)).toBe('headline');
});

test('a failed transcription keeps the video and says so in plain words', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.route('**/api/upload/transcribe', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false,"message":"Whisper exploded"}' }));
  await page.goto(APP_URL);
  await page.locator('#video-file-input').setInputFiles('public/demo-video.mp4');
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 60 * 1000 });
  await showTool(page, 'Text');
  await page.locator('#generate-captions').getByRole('button', { name: 'Plain captions' }).click();
  const error = page.locator('#generate-captions-error');
  await expect(error).toContainText('Something went wrong while listening to the video. Please try again.');
  await expect(error).not.toContainText('Whisper');
  await expect(page.locator('#generate-captions').getByRole('button', { name: 'Plain captions' })).toBeVisible();
  expect(await wordCount(page)).toBe(0);
});
