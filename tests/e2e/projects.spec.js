import { test, expect } from '@playwright/test';

// PROJECTS (V2.8.0): every video is its own project, kept in this browser
// (src/js/projectPersistence.js), listed on the projects home
// (src/components/ProjectsHome.jsx). Open any of them, rename, duplicate,
// delete (asked first, undoable); the open one is in the address, so a
// reload reopens it and Back returns home. Version 1's single saved project
// moves into the library untouched.

const db = (page, fn, arg) => page.evaluate(([src, a]) => new Promise((resolve) => {
  const open = indexedDB.open('bhynd');
  open.onsuccess = () => {
    const d = open.result;
    // eslint-disable-next-line no-new-func
    Promise.resolve(new Function('db', 'arg', src)(d, a)).then((r) => { d.close(); resolve(r); });
  };
  open.onerror = () => resolve(null);
}), [fn, arg]);
const req = `const get = (store, op, ...args) => new Promise((r) => { const q = db.transaction(store).objectStore(store)[op](...args); q.onsuccess = () => r(q.result); q.onerror = () => r(null); });`;
const savedDoc = (page, id) => db(page, `${req} return get('docs', 'get', arg);`, id);
const fileKeys = (page) => db(page, `${req} return get('files', 'getAllKeys');`);
const cards = (page) => db(page, `${req} return get('projects', 'getAll').then((all) => all.map((c) => ({ id: c.id, name: c.name, deletedAt: c.deletedAt || null })));`);

/** Stores an analysis file in the OPEN project, through the very module instance the app uses. */
const putAnalysis = (page, key, text) => page.evaluate(async ([k, t]) => {
  const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/js/projectPersistence.js')) || '/src/js/projectPersistence.js';
  const m = await import(url);
  await m.putAnalysisFile(k, new Blob([t]));
}, [key, text]);

const projectId = (page) => new URL(page.url()).searchParams.get('project');
const home = (page) => page.locator('#projects-home');
const cardNames = (page) => page.locator('[data-project-card] [data-project-name]').allTextContents();
const ready = (page) => page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);

async function fresh(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
}

/** A demo project with one text, named `name`. Returns its id. */
async function demoProject(page, name, text) {
  await page.getByText('Try Demo Video').click();
  await ready(page);
  await expect.poll(() => projectId(page)).not.toBeNull();
  const id = projectId(page);
  await page.evaluate((t) => window.__textElements.addTextElement({ kind: 'overlay', start: 0.5, text: t }), text);
  const title = page.locator('#project-title-input');
  await expect(title).toHaveValue('Demo video');
  await title.fill(name);
  await title.press('Enter');
  await expect.poll(async () => (await savedDoc(page, id))?.textElements?.[0]?.text).toBe(text);
  return id;
}

async function toHome(page) {
  await Promise.all([page.waitForEvent('load'), page.locator('#btn-toolbar-projects').click()]);
  await expect(home(page)).toBeVisible();
}

test('two projects stay separate: each reopens with its own edits, from the home, a reload, and Back', async ({ page }) => {
  test.setTimeout(90000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await fresh(page);

  // Nothing yet: the welcome, with New project and the demo.
  await expect(home(page)).toBeVisible();
  await expect(page.locator('#projects-empty')).toBeVisible();
  await expect(page.locator('#btn-toolbar-projects')).toHaveCount(0);

  const a = await demoProject(page, 'Video A', 'from A');
  // An empty name is refused, in plain words, and the old name stays.
  await page.locator('#project-title-input').fill('');
  await expect(page.locator('#project-title-error')).toContainText('Give your project a name');
  await page.locator('#project-title-input').blur();
  await expect(page.locator('#project-title-input')).toHaveValue('Video A');

  await toHome(page);
  expect(await cardNames(page)).toEqual(['Video A']);
  await expect(page.locator('[data-project-card]').first()).toContainText(/Edited \d{2}\/\d{2}\/\d{4}/);
  // Its picture was taken on the way out.
  await expect.poll(() => page.locator(`[data-project-card="${a}"] img`).count()).toBe(1);

  const b = await demoProject(page, 'Video B', 'from B');
  expect(b).not.toBe(a);

  // A reload reopens THIS project.
  await page.reload();
  await ready(page);
  await expect.poll(() => page.evaluate(() => window.__appState.textElements.map((t) => t.text))).toEqual(['from B']);
  await expect(page.locator('#project-title-input')).toHaveValue('Video B');

  // Home: both, the last edited first. Open A: A's edits only.
  await toHome(page);
  expect(await cardNames(page)).toEqual(['Video B', 'Video A']);
  await page.locator(`[data-project-card="${a}"] [data-open-project]`).click();
  await ready(page);
  await expect(home(page)).toHaveCount(0);
  expect(projectId(page)).toBe(a);
  expect(await page.evaluate(() => window.__appState.textElements.map((t) => t.text))).toEqual(['from A']);
  await expect(page.locator('#project-title-input')).toHaveValue('Video A');

  // Back: home again. Forward: A again.
  await Promise.all([page.waitForEvent('load'), page.goBack()]);
  await expect(home(page)).toBeVisible();
  await Promise.all([page.waitForEvent('load'), page.goForward()]);
  await ready(page);
  expect(await page.evaluate(() => window.__appState.textElements.map((t) => t.text))).toEqual(['from A']);

  // "New project" no longer throws anything away: it saves and goes home.
  await Promise.all([page.waitForEvent('load'), page.locator('#btn-toolbar-new').click()]);
  await expect(home(page)).toBeVisible();
  expect((await cardNames(page)).sort()).toEqual(['Video A', 'Video B']);
  expect(errs).toEqual([]);
});

test('rename, duplicate, delete (asked first, undoable) — deleting removes only that project and its files', async ({ page }) => {
  test.setTimeout(90000);
  await fresh(page);
  const a = await demoProject(page, 'Keep me', 'keep');
  await putAnalysis(page, 'mask-a', 'a');
  await toHome(page);
  const b = await demoProject(page, 'Delete me', 'gone');
  await putAnalysis(page, 'mask-b', 'b');
  await toHome(page);
  expect((await fileKeys(page)).sort()).toEqual([`${a}|analysis:mask-a`, `${b}|analysis:mask-b`].sort());

  const card = (id) => page.locator(`[data-project-card="${id}"]`);
  const menu = async (id, action) => {
    await card(id).locator('[data-project-menu]').click();
    await page.locator(`[role="menu"] [data-action="${action}"]`).click();
  };

  // Rename on the card: empty is refused in plain words; Enter saves.
  await menu(a, 'rename');
  const field = card(a).locator('[data-rename-input]');
  await field.fill('');
  await field.press('Enter');
  await expect(card(a).locator('[role="alert"]')).toHaveText('Give your project a name.');
  await field.fill('Kept project');
  await field.press('Enter');
  await expect(card(a).locator('[data-project-name]')).toHaveText('Kept project');
  await expect.poll(async () => (await cards(page)).find((c) => c.id === a)?.name).toBe('Kept project');

  // Duplicate: a third card, with its own copy of the document and files.
  await menu(a, 'duplicate');
  await expect(page.locator('[data-project-card]')).toHaveCount(3);
  const copy = (await cards(page)).find((c) => c.name === 'Kept project copy');
  expect(copy).toBeTruthy();
  expect((await savedDoc(page, copy.id))?.textElements?.[0]?.text).toBe('keep');
  expect(await fileKeys(page)).toContain(`${copy.id}|analysis:mask-a`);

  // Delete asks first, in the app's own dialog; Cancel keeps it.
  await menu(b, 'delete');
  const dialog = page.locator('#delete-project-dialog');
  await expect(dialog).toContainText('Delete “Delete me”?');
  await page.locator('#delete-project-dialog-cancel').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-project-card]')).toHaveCount(3);

  // Delete, then Undo: back as it was.
  await menu(b, 'delete');
  await page.locator('#delete-project-dialog-confirm').click();
  await expect(page.locator('[data-project-card]')).toHaveCount(2);
  await expect(page.locator('#home-toast')).toContainText('Deleted “Delete me”.');
  await page.locator('#home-undo').click();
  await expect(card(b)).toBeVisible();
  expect((await cards(page)).find((c) => c.id === b)?.deletedAt).toBeNull();

  // Delete for real: once the toast is gone, its document and files are too — and only its.
  await menu(b, 'delete');
  await page.locator('#delete-project-dialog-confirm').click();
  await expect.poll(async () => (await cards(page)).some((c) => c.id === b), { timeout: 10000 }).toBe(false);
  expect(await savedDoc(page, b)).toBeFalsy();
  expect((await fileKeys(page)).sort()).toEqual([`${a}|analysis:mask-a`, `${copy.id}|analysis:mask-a`].sort());
  expect(await savedDoc(page, a)).toBeTruthy();

  // Search and sort.
  await page.locator('#projects-search').fill('copy');
  expect(await cardNames(page)).toEqual(['Kept project copy']);
  await page.locator('#projects-search').fill('zzz');
  await expect(page.getByText('No projects match')).toBeVisible();
  await page.locator('#projects-search').fill('');
  await page.locator('#projects-sort').click();
  await page.locator('[data-sort="name"]').click();
  expect(await cardNames(page)).toEqual(['Kept project', 'Kept project copy']);
});

test('every way to start asks for a video: New project, the feature tiles, a template; the list view lists the same projects', async ({ page }) => {
  test.setTimeout(90000);
  await fresh(page);
  await expect(page.locator('#projects-empty')).toBeVisible();
  for (const target of ['#btn-home-new', '[data-start-tile="captions"]', '[data-start-tile="behind"]', '[data-start-tile="pauses"]']) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator(target).click()]);
    expect(chooser.isMultiple()).toBe(false);
  }
  await page.locator('#home-nav-templates').click();
  await expect(page.locator('[data-home-template]')).toHaveCount(6);
  await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-home-template="spotlight"]').click()]);

  await page.locator('#home-nav-home').click();
  await demoProject(page, 'Listed', 'x');
  await toHome(page);
  await page.locator('[data-layout="list"]').click();
  expect(await cardNames(page)).toEqual(['Listed']);
  await expect(page.locator('[role="table"]')).toContainText(/\d{2}\/\d{2}\/\d{4} · \d{2}:\d{2}/);
  await page.locator('[data-layout="grid"]').click();
});

test('the one project saved before V2.8.0 moves into the library, edits and files intact', async ({ page }) => {
  test.setTimeout(90000);
  // A real saved document, made by the app itself.
  await fresh(page);
  const id = await demoProject(page, 'whatever', 'saved in v1');
  const doc = await savedDoc(page, id);

  // Rebuild the database exactly as version 1 left it: one project, its files unprefixed.
  await page.goto('/favicon.svg');
  await page.evaluate((d) => new Promise((resolve) => {
    const del = indexedDB.deleteDatabase('bhynd');
    del.onsuccess = del.onerror = del.onblocked = () => {
      const open = indexedDB.open('bhynd', 1);
      open.onupgradeneeded = () => { open.result.createObjectStore('project'); open.result.createObjectStore('files'); };
      open.onsuccess = () => {
        const tx = open.result.transaction(['project', 'files'], 'readwrite');
        tx.objectStore('project').put({ ...d, uploadedFile: { name: 'My old video.mp4', demo: true } }, 'current');
        tx.objectStore('files').put(new Blob(['mask']), 'analysis:old-mask');
        tx.oncomplete = () => { open.result.close(); resolve(); };
      };
    };
  }), doc);

  await page.goto('/?splash=0');
  await expect(home(page)).toBeVisible();
  await expect.poll(() => cardNames(page)).toEqual(['My old video']); // moved over as the page opens
  const [moved] = await cards(page);
  expect(await fileKeys(page)).toEqual([`${moved.id}|analysis:old-mask`]);
  expect(await db(page, 'return [...db.objectStoreNames].sort();')).toEqual(['docs', 'files', 'projects']);

  await page.locator('[data-open-project]').click();
  await ready(page);
  expect(await page.evaluate(() => window.__appState.textElements.map((t) => t.text))).toEqual(['saved in v1']);
});
