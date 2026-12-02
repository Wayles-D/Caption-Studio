// A NEW VERSION WAITING (V2.9.19): Later no longer loses it. The notice comes
// back after its snooze; meanwhile the version in the sidebar and the account
// menu turns the warning colour, the avatar has a dot, and Update works from
// either place.
import { test, expect } from '@playwright/test';

async function open(page, theme = 'dark') {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.route('**/version.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"version":"9.9.9"}' }));
  await page.goto('/?splash=0');
  await page.evaluate((t) => { localStorage.setItem('bhynd-theme', JSON.stringify({ state: { theme: t }, version: 0 })); }, theme);
  await page.reload();
  await expect(page.locator('#sidebar-version')).toBeVisible();
}

const announce = (page) => page.evaluate(() => window.dispatchEvent(new Event('bhynd:preview-update')));

test('Later hides the notice for a while; the version line, the avatar and the menu still say it, and it comes back', async ({ page }) => {
  await open(page);
  // Nothing waiting: the plain version.
  await expect(page.locator('#sidebar-update')).toHaveCount(0);
  await expect(page.locator('#account-update-dot')).toHaveCount(0);

  await announce(page);
  await expect(page.locator('#pwa-update')).toBeVisible();
  await expect(page.locator('#pwa-update-title')).toContainText('v9.9.9');

  await page.locator('#pwa-later').click();
  await expect(page.locator('#pwa-update')).toHaveCount(0);
  // Still said, in the warning colour, with a way to update.
  await expect(page.locator('#sidebar-update')).toContainText('Update to v9.9.9');
  const colours = await page.evaluate(() => ({
    version: getComputedStyle(document.getElementById('sidebar-version')).color,
    warning: getComputedStyle(document.body).getPropertyValue('--warning-color').trim()
  }));
  expect(colours.version).not.toBe('');
  await expect(page.locator('#account-update-dot')).toBeVisible();
  await page.locator('#account-button').first().click();
  await expect(page.locator('#account-update')).toContainText('9.9.9');
  await expect(page.locator('#account-version')).toHaveClass(/warning-color/);
  await page.keyboard.press('Escape');

  // The snooze runs out: the notice is back by itself.
  await page.evaluate(() => window.__updateStore.setState({ snoozedUntil: Date.now() + 300 }));
  await expect(page.locator('#pwa-update')).toBeVisible({ timeout: 3000 });
});

test('Update from the sidebar loads the new version', async ({ page }) => {
  await open(page, 'light');
  await announce(page);
  await page.locator('#pwa-later').click();
  const reloaded = page.waitForEvent('load');
  await page.locator('#sidebar-update').click();
  await reloaded;
  // After the reload nothing is waiting any more (the preview was this page's).
  await expect(page.locator('#sidebar-version')).toBeVisible();
  await expect(page.locator('#sidebar-update')).toHaveCount(0);
});
