// THE MEDIA PANEL (V2.9.26): beside the video on a computer or a big tablet,
// never on a phone. Pictures, clips and sounds come in through Import (or a
// drop), and go onto the video (at the playhead, where dropped) or the
// timeline (at that moment) by dragging, or at the playhead with their +.
// A clip becomes a b-roll scene. Swap and Fold are remembered; it folds by
// itself when a wide canvas needs the room. The list is kept with the project.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';
const PICTURE = 'public/icon-192.png';
const SOUND = 'public/sounds/a-few-moments-later-sponge-bob-meme.mp3';

async function setup(page, viewport = { width: 1400, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => document.getElementById('preview-video').pause());
}

async function importFiles(page, files) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#media-import').click()]);
  await chooser.setFiles(files);
  await page.waitForFunction((n) => (window.__appState.mediaLibrary || []).length === n, files.length, { timeout: 90000 });
}

/** Drags a Media tile with the mouse to a point on screen. */
async function dragTile(page, kind, x, y) {
  // Grabbed by its picture (a sound's tile has its Music / SFX switch below).
  const t = await page.locator(`.media-tile[data-kind="${kind}"] .media-thumb`).first().boundingBox();
  await page.mouse.move(t.x + 12, t.y + t.height - 12);
  await page.mouse.down();
  await page.mouse.move(t.x + 40, t.y + t.height - 12, { steps: 4 });
  await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.up();
}

test('import a picture and a sound; drag the picture onto the video, the sound onto the timeline; both marked Used', async ({ page }) => {
  await setup(page);
  await expect(page.locator('#media-panel')).toBeVisible();
  await importFiles(page, [PICTURE, SOUND]);
  await expect(page.locator('.media-tile')).toHaveCount(2);
  await expect(page.locator('#media-filter-image')).toContainText('1');

  const frame = await page.locator('#state-video').boundingBox();
  await dragTile(page, 'image', frame.x + frame.width * 0.3, frame.y + frame.height * 0.25);
  const layer = await page.evaluate(() => window.__appState.imageLayers[0]);
  expect(layer.transform.x).toBeCloseTo(30, 0);
  expect(layer.transform.y).toBeCloseTo(25, 0);

  const axis = await page.evaluate(() => {
    const r = [...document.querySelectorAll('.timeline-lane-track')].map((e) => e.getBoundingClientRect()).find((b) => b.width > 0);
    const s = document.getElementById('timeline-scroll').getBoundingClientRect();
    return { left: r.left, width: r.width, y: s.top + s.height * 0.7, total: window.__timelineClock.getTimelineDuration() };
  });
  // A 2 s sound comes in as a sound effect (V2.9.28): on the SFX lane, at 4 s.
  await dragTile(page, 'audio', axis.left + (4 / axis.total) * axis.width, axis.y);
  await expect.poll(() => page.evaluate(() => (window.__appState.soundEvents || []).length)).toBe(1);
  expect(await page.evaluate(() => window.__appState.soundEvents[0].soundId)).toMatch(/^user:/);
  expect(await page.evaluate(() => window.__appState.soundEvents[0].startTime)).toBeCloseTo(4, 1);
  await expect(page.locator('.media-tile .media-used')).toHaveCount(2);
  // One Undo takes the sound back off; it stays in Media.
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => (window.__appState.soundEvents || []).length)).toBe(0);
  await expect(page.locator('.media-tile')).toHaveCount(2);
});

test('a video clip goes in as a b-roll scene at the playhead with its +', async ({ page }) => {
  test.setTimeout(150000);
  await setup(page);
  await importFiles(page, ['C:/Users/User/OneDrive/Videos/Captures/VID_20260730_132313~2.mp4']);
  await page.evaluate(() => window.__timelineClock.seekTimeline(6));
  const tile = page.locator('.media-tile[data-kind="video"]');
  await tile.hover();
  await tile.locator('.media-add').click();
  const scene = await page.evaluate(() => window.__appState.textElements.find((e) => e.kind === 'interlude'));
  expect(scene.start).toBeCloseTo(6, 1);
  expect(scene.background.type).toBe('clip');
});

test('Swap and Fold are remembered; the list is kept with the project', async ({ page }) => {
  await setup(page);
  await importFiles(page, [PICTURE]);
  await page.locator('#media-swap').click();
  await expect(page.locator('#media-panel')).toHaveAttribute('data-side', 'right');
  // The video sits clear of the panel.
  const [frame, panel] = await Promise.all([page.locator('#state-video').boundingBox(), page.locator('#media-panel').boundingBox()]);
  expect(frame.x + frame.width).toBeLessThanOrEqual(panel.x);
  await page.locator('#media-fold').click();
  await expect(page.locator('#media-panel')).toHaveClass(/is-rail/);
  await page.waitForTimeout(1500);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0, null, { timeout: 20000 });
  await expect(page.locator('#media-panel')).toHaveClass(/is-rail/);
  await expect(page.locator('#media-panel')).toHaveAttribute('data-side', 'right');
  await page.locator('#media-unfold').click();
  await expect(page.locator('.media-tile[data-kind="image"]')).toHaveCount(1);
  // Back as it was for the other tests.
  await page.locator('#media-swap').click();
});

test('on a tablet a wide canvas folds it to a strip, and a tall one opens it again', async ({ page }) => {
  await setup(page, { width: 900, height: 1100 });
  await expect(page.locator('#media-panel')).not.toHaveClass(/is-rail/);
  await page.evaluate(() => window.__updateState({ composition: { ...(window.__appState.composition || {}), aspectRatio: '16:9' } }, { recordHistory: false }));
  await expect(page.locator('#media-panel')).toHaveClass(/is-rail/);
  await page.evaluate(() => window.__updateState({ composition: { ...(window.__appState.composition || {}), aspectRatio: '9:16' } }, { recordHistory: false }));
  await expect(page.locator('#media-panel')).not.toHaveClass(/is-rail/);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('there is no Media panel', async ({ page }) => {
    await setup(page, { width: 390, height: 844 });
    await expect(page.locator('#media-panel')).toHaveCount(0);
  });
});

test('a sound is Music or SFX: short ones start as SFX, the switch changes it, and the lane it is dropped on decides', async ({ page }) => {
  await setup(page);
  await importFiles(page, [SOUND]);
  const tile = page.locator('.media-tile[data-kind="audio"]');
  await expect(tile.locator('.media-role button', { hasText: 'SFX' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#media-filter-sfx')).toContainText('1');
  // Switched to Music: + puts it on the Audio lane.
  await tile.locator('.media-role button', { hasText: 'Music' }).click();
  await expect(page.locator('#media-filter-music')).toContainText('1');
  await page.evaluate(() => window.__timelineClock.seekTimeline(1));
  await tile.hover();
  await tile.locator('.media-add').click();
  await expect.poll(() => page.evaluate(() => window.__appState.audioTracks.length)).toBe(1);
  // Dropped on the SFX lane, it is a sound effect whatever the switch says.
  const lane = await page.locator('.timeline-audio-lane[data-lane="sfx"] .timeline-lane-track').boundingBox();
  const total = await page.evaluate(() => window.__timelineClock.getTimelineDuration());
  await dragTile(page, 'audio', lane.x + (7 / total) * lane.width, lane.y + lane.height / 2);
  await expect.poll(() => page.evaluate(() => (window.__appState.soundEvents || []).length)).toBe(1);
  expect(await page.evaluate(() => window.__appState.soundEvents[0].startTime)).toBeCloseTo(7, 1);
});
