// AN INSTALLED COPY HEARS OF A NEW VERSION (V2.9.49): a phone keeps an
// installed app open in the background for days and pauses its timers, so
// "look when opened, then every 30 minutes" could never look at all. Coming
// back to the app looks too. A real production build, its own server and its
// own service worker: the dev server has none.
import { test, expect } from '@playwright/test';
import { build, preview } from 'vite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('brought back from the background, the app offers the new version, and Update loads it', async ({ page }) => {
  test.setTimeout(120000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-update-'));
  await build({ logLevel: 'silent', build: { outDir: dir, emptyOutDir: true } });
  const server = await preview({ logLevel: 'silent', build: { outDir: dir }, preview: { port: 4790, strictPort: false } });
  try {
    await page.goto(`${server.resolvedUrls.local[0]}?splash=0`);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    // The browser's own look on opening finishes first, or it would find the new version by itself.
    await page.waitForTimeout(5000);
    await expect(page.locator('#pwa-update')).toHaveCount(0);

    // A newer version goes online: its page is marked, so it can be told apart.
    const edit = (file, change) => fs.writeFileSync(path.join(dir, file), change(fs.readFileSync(path.join(dir, file), 'utf8')));
    edit('index.html', (s) => s.replace('<head>', '<head><meta name="newer" content="yes">'));
    edit('sw.js', (s) => s.replace(/(url:"index\.html",revision:")[^"]+/, '$1newer'));
    fs.writeFileSync(path.join(dir, 'version.json'), '{"version":"9.9.9"}');

    // Left alone, the open app does not know.
    await page.waitForTimeout(4000);
    await expect(page.locator('#pwa-update')).toHaveCount(0);

    // The person leaves the app and comes back; the page itself never reloads.
    await page.evaluate(() => {
      const be = (state) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state }); document.dispatchEvent(new Event('visibilitychange')); };
      be('hidden'); be('visible');
    });
    await expect(page.locator('#pwa-update-title')).toContainText('v9.9.9', { timeout: 15000 });

    await page.locator('#pwa-reload').click();
    await expect(page.locator('meta[name="newer"]')).toHaveCount(1, { timeout: 15000 });
    await expect(page.locator('#pwa-update')).toHaveCount(0);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
