// YOUR STYLES AND FAVOURITES (V2.9.59), in the real editor: save the video's
// look as your own style (captions, sounds, cuts and camera, colour), put it
// back in one click and one Undo, rename / replace / delete it (deleting asks
// in the app's own dialog), star cards of every kind into a Favourites row,
// start a new project already wearing a style, and the saved motions of
// V2.9.45 moved from localStorage into the device library.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const GRADE = { look: null, amount: 100, basic: { exposure: 0, contrast: 30, highlights: 0, shadows: 0, whites: 0, blacks: 0, temperature: 40, tint: 0, saturation: 20, vibrance: 0 } };

async function fresh(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.evaluate(() => new Promise((r) => {
    localStorage.clear();
    const q = indexedDB.deleteDatabase('bhynd');
    q.onsuccess = q.onerror = q.onblocked = () => r();
  }));
  await page.reload();
}
async function demo(page) {
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate(async () => {
    document.getElementById('preview-video').muted = true;
    const say = [['this', 1], ['is', 1.3], ['money', 1.6, true], ['now.', 1.9], ['Keep', 5], ['going', 5.3], ['please.', 5.6]];
    const words = say.map(([word, start, isKeyword], wordIndex) => ({ word, start, end: start + 0.25, wordIndex, isKeyword: !!isKeyword }));
    const { groupWordsToPhrases } = await import('/shared/phraseGrouper.js');
    const phrases = groupWordsToPhrases({ words });
    window.__updateState({ words, phrases }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
}
const look = (page) => page.evaluate(() => {
  const s = window.__appState;
  return {
    template: s.captionTemplate, mine: s.myStyle, cut: s.cutEffects?.all?.type || null,
    move: s.cameraMove, contrast: s.videoTransform?.grade?.basic?.contrast ?? null, gentle: s.gentleSounds
  };
});
const card = (page, name) => page.locator(`#my-styles [data-my-style="${name}"]`);

test('a style is saved from the video, checked as it is typed, and put back in one click and one Undo', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fresh(page);
  await demo(page);
  await showTool(page, 'Templates');
  await expect(page.locator('#my-styles')).toContainText('save it here');

  // The look: a template, glitches at the cuts, a camera move and a grade.
  await page.locator('[data-template="stack"]').click();
  await page.evaluate((grade) => window.__updateState({
    cutEffects: { all: { type: 'glitch', duration: 0.3 }, bySegment: {} }, cameraMove: 'punch', cameraStrength: 'strong',
    videoTransform: { ...(window.__appState.videoTransform || {}), grade }
  }), GRADE);
  const dressed = await look(page);
  expect(dressed).toMatchObject({ template: 'stack', cut: 'glitch', move: 'punch', contrast: 30 });

  // Nothing is saved without a name, or with no part ticked; the words are plain.
  await page.locator('#my-style-save-open').click();
  await page.locator('#my-style-name').focus();
  await page.locator('#my-style-name').blur();
  await expect(page.locator('#my-style-name-note')).toHaveText('Give your style a name, for example "My reels".');
  for (const part of ['captions', 'sounds', 'cuts', 'colour']) await page.locator(`#my-style-part-${part}`).uncheck();
  await expect(page.locator('#my-style-parts-note')).toHaveText('Tick at least one part to keep.');
  await page.locator('#my-style-save').click();
  await expect(page.locator('#my-styles [data-my-style]')).toHaveCount(0);
  for (const part of ['captions', 'sounds', 'cuts', 'colour']) await page.locator(`#my-style-part-${part}`).check();
  await page.locator('#my-style-name').fill('  My   reels ');
  await expect(page.locator('#my-style-name-note')).toHaveText('Kept on this device, for every project.');
  await page.locator('#my-style-save').click();
  await expect(card(page, 'My reels')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#my-style-save-form')).toHaveCount(0);

  // Another look entirely, then the style back: one click, one Undo.
  await page.locator('[data-template="editorial"]').click();
  await page.evaluate(() => window.__updateState({
    cutEffects: { all: null, bySegment: {} }, cameraMove: 'none',
    videoTransform: { ...window.__appState.videoTransform, grade: undefined }
  }));
  await expect(card(page, 'My reels')).toHaveAttribute('aria-checked', 'false');
  const other = await look(page);
  await card(page, 'My reels').click();
  await expect.poll(() => look(page)).toEqual({ ...dressed, mine: (await look(page)).mine });
  expect((await look(page)).mine).toBeTruthy();
  await expect(card(page, 'My reels')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Control+z');
  await expect.poll(() => look(page)).toEqual(other);

  // A name already used replaces that style, and says so before saving.
  await page.locator('#my-style-save-open').click();
  await page.locator('#my-style-name').fill('MY REELS');
  await expect(page.locator('#my-style-name-note')).toHaveText('You already have "My reels". Saving replaces it.');
  await expect(page.locator('#my-style-save')).toHaveText('Replace');
  await page.locator('#my-style-save').click();
  await expect(page.locator('#my-styles [data-my-style]')).toHaveCount(1);

  // Kept on the device: there after a reload, in a new project too.
  await page.reload();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await showTool(page, 'Templates');
  await expect(page.locator('#my-styles [data-my-style]')).toHaveCount(1);
  await expect(page.locator('#my-styles [data-my-style="MY REELS"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('rename, delete (asked first) and favourites; the half-filled form survives a reload', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fresh(page);
  await demo(page);
  await showTool(page, 'Templates');
  for (const name of ['Calm', 'Loud']) {
    await page.locator('#my-style-save-open').click();
    await page.locator('#my-style-name').fill(name);
    await page.locator('#my-style-save').click();
    await expect(card(page, name)).toBeVisible();
  }

  // Rename: a name in use is refused in plain words, as it is typed.
  await page.getByRole('button', { name: 'More actions for Calm' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.locator('#my-style-rename').fill('loud');
  await page.locator('#my-style-rename').blur();
  await expect(page.locator('#my-style-rename-note')).toHaveText('You already have a style called "Loud". Choose another name.');
  await expect(page.locator('#my-style-rename-save')).toBeDisabled();
  await page.locator('#my-style-rename').fill('Quiet');
  await page.locator('#my-style-rename-save').click();
  await expect(card(page, 'Quiet')).toBeVisible();
  await expect(card(page, 'Calm')).toHaveCount(0);

  // Favourites: a star on your style, an edit style and a template; all three on top.
  await expect(page.locator('#templates-favourites')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Quiet to favourites' }).click();
  await page.locator('[data-favourite="edit-style:creator"]').click();
  await page.locator('[data-favourite="template:stack"]').click();
  const favs = page.locator('#templates-favourites [data-favourite-card]');
  await expect(favs).toHaveCount(3);
  await expect(favs.first()).toHaveAttribute('data-favourite-card', /^my-style:/);
  // A favourite works like its card, and it is still a favourite after a reload.
  await page.locator('#templates-favourites [data-favourite-card^="template:stack"]').click();
  expect(await page.evaluate(() => window.__appState.captionTemplate)).toBe('stack');
  await page.reload();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await showTool(page, 'Templates');
  await expect(favs).toHaveCount(3);

  // Delete asks in the app's own dialog; Cancel keeps it; deleting un-stars it.
  await page.getByRole('button', { name: 'More actions for Quiet' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.locator('#my-style-delete-dialog')).toContainText('Delete this style?');
  await page.locator('#my-style-delete-dialog-cancel').click();
  await expect(card(page, 'Quiet')).toBeVisible();
  await page.getByRole('button', { name: 'More actions for Quiet' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.locator('#my-style-delete-dialog-confirm').click();
  await expect(card(page, 'Quiet')).toHaveCount(0);
  await expect(favs).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bhynd-favourites')).state.keys.some((k) => k.startsWith('my-style:')))).toBe(false);

  // The save form, half filled, comes back after a reload; Cancel empties it.
  await page.locator('#my-style-save-open').click();
  await page.locator('#my-style-name').fill('Half done');
  await page.locator('#my-style-part-colour').uncheck();
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await showTool(page, 'Templates');
  await expect(page.locator('#my-style-name')).toHaveValue('Half done');
  await expect(page.locator('#my-style-part-colour')).not.toBeChecked();
  await expect(page.locator('#my-style-part-captions')).toBeChecked();
  await page.locator('#my-style-save-cancel').click();
  await expect(page.locator('#my-style-save-form')).toHaveCount(0);
  await page.locator('#my-style-save-open').click();
  await expect(page.locator('#my-style-name')).toHaveValue('');
  expect(errors).toEqual([]);
});

test('a new project from the home starts in your style', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fresh(page);
  await demo(page);
  await showTool(page, 'Templates');
  await page.locator('[data-template="stack"]').click();
  await page.evaluate((grade) => window.__updateState({ cutEffects: { all: { type: 'flash', duration: 0.25 }, bySegment: {} }, videoTransform: { ...(window.__appState.videoTransform || {}), grade } }), GRADE);
  await page.locator('#my-style-save-open').click();
  await page.locator('#my-style-name').fill('Reels');
  await page.locator('#my-style-save').click();
  await expect(card(page, 'Reels')).toBeVisible();

  await Promise.all([page.waitForEvent('load'), page.locator('#btn-toolbar-projects').click()]);
  await page.locator('#home-nav-templates').click();
  await expect(page.locator('#home-my-styles [data-home-my-style]')).toHaveCount(1);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#home-my-styles [data-home-my-style]').click()]);
  await chooser.setFiles('public/demo-video.mp4');
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 60 * 1000 });
  await expect.poll(() => look(page)).toMatchObject({ template: 'stack', cut: 'flash', contrast: 30 });
  await expect(card(page, 'Reels')).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

test('saved motions move into the device library; motion cards, cuts and colour looks take a star', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fresh(page);
  // A motion saved by an earlier version, in localStorage.
  await page.evaluate(() => localStorage.setItem('bhynd.motionPresets.v1', JSON.stringify([
    { id: 'mp_old', name: 'Old favourite', created: 1, motions: [{ kind: 'entrance', preset: 'pop', duration: 0.5, easing: 'easeOut' }] }
  ])));
  await page.reload();
  await demo(page);
  await page.evaluate(() => window.__updateState({ currentTime: 3 }, { recordHistory: false }));
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await expect(page.locator('#shape-motion')).toBeVisible();
  await expect(page.locator('[data-saved-motion="Old favourite"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('bhynd.motionPresets.v1'))).toBeNull();
  expect(await page.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('bhynd');
    open.onsuccess = () => {
      const db = open.result;
      const stores = Array.from(db.objectStoreNames);
      const tx = db.transaction(stores, 'readonly');
      const found = [];
      stores.forEach((s) => { tx.objectStore(s).getAllKeys().onsuccess = (e) => found.push(...e.target.result.map(String)); });
      tx.oncomplete = () => resolve(found.some((k) => k.includes('motion') && k.includes('mp_old')));
    };
  })), 'kept in IndexedDB').toBe(true);

  // A motion card's star puts it on top; picking it there sets its own slot.
  await expect(page.locator('#shape-motion-favourites')).toHaveCount(0);
  await page.locator('#shape-motion [data-favourite="motion:entrance:pop"]').click();
  await expect(page.locator('#shape-motion-favourites [data-favourite-motion="entrance:pop"]')).toBeVisible();
  await page.locator('#shape-motion-favourites [data-favourite-motion="entrance:pop"]').click();
  expect(await page.evaluate(() => window.__appState.shapeLayers[0].motions.map((m) => `${m.kind}:${m.preset}`))).toContain('entrance:pop');

  // A transition's star.
  await showTool(page, 'Pauses');
  await page.locator('#cut-effect-every-card [data-favourite="cut:glitch"]').click();
  await page.locator('#cut-effect-every-favourites [data-favourite-cut="glitch"]').click();
  expect(await page.evaluate(() => window.__appState.cutEffects?.all?.type)).toBe('glitch');

  // A colour look's star.
  await showTool(page, 'Colour');
  const firstLook = page.locator('#color-grade-looks [data-favourite^="look:"]').first();
  const lookId = (await firstLook.getAttribute('data-favourite')).slice('look:'.length);
  await firstLook.click();
  // (The star's 44px touch area covers the tile's top corner: pick by the name.)
  await page.locator(`#color-look-fav-${lookId} > span`).last().click();
  expect(await page.evaluate(() => window.__appState.videoTransform?.grade?.look)).toBe(lookId);
  expect(errors).toEqual([]);
});
