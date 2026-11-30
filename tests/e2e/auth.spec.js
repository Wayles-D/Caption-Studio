// ACCOUNTS (V2.8.8, simulated — src/js/auth.js): the app asks for an account
// first; log in with email or username (the built-in @wayles test account),
// create one, "Continue with Google", "Forgot password?", log out. Every field
// is checked as you go and nothing is sent while one is wrong; what was typed
// (never a password) survives a reload; each account sees only its projects.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';
const TEST_PASSWORD = 'Bhynd-Test-2026';

test.use({ storageState: { cookies: [], origins: [] } });

async function fresh(page) {
  await page.goto(APP_URL);
  await page.evaluate(() => new Promise((r) => { try { localStorage.clear(); } catch { /* */ } document.cookie = 'bhynd_session=; Max-Age=0; Path=/'; const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  await expect(page.locator('#auth-screen')).toBeVisible();
}

test('signed out, the app asks to log in; fields are checked before anything is sent; the test account logs in and stays in', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await fresh(page);
  await expect(page.locator('#projects-home')).toHaveCount(0);

  // Nothing typed: the problems show, nothing is sent.
  await page.locator('#auth-login-submit').click();
  await expect(page.locator('#identifier-error')).toHaveText('Enter your email or username.');
  await expect(page.locator('#password-error')).toHaveText('Enter your password.');
  await expect(page.locator('#identifier')).toBeFocused();
  // Live once shown: typing clears it.
  await page.locator('#identifier').fill('wayles');
  await expect(page.locator('#identifier-error')).toHaveCount(0);

  // The eye shows and hides the password.
  const pw = page.locator('#password');
  await pw.fill('nope-123');
  await expect(pw).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(pw).toHaveAttribute('type', 'text');
  await expect(page.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(pw).toHaveAttribute('type', 'password');

  // A wrong password: said in plain words.
  await page.locator('#auth-login-submit').click();
  await expect(page.locator('#auth-problem')).toHaveText('That password isn’t right. Try again, or reset it.');

  await pw.fill(TEST_PASSWORD);
  await page.locator('#auth-login-submit').click();
  await expect(page.locator('#projects-home')).toBeVisible();
  await expect(page.locator('#auth-screen')).toHaveCount(0);
  await page.locator('#account-button').click();
  await expect(page.locator('#account-menu')).toContainText('@wayles');
  await expect(page.locator('#account-plan')).toHaveText('Free');

  // Still signed in after a reload.
  await page.reload();
  await expect(page.locator('#projects-home')).toBeVisible();
  expect(errs).toEqual([]);
});

test('create an account: checked as you type, nothing sent while wrong; answers (never passwords) survive a reload; start over', async ({ page }) => {
  await fresh(page);
  await page.locator('#auth-to-signup').click();

  // Checked on leaving a field, in plain words.
  await page.locator('#email').fill('sam@example');
  await page.locator('#email').blur();
  await expect(page.locator('#email-error')).toContainText('doesn’t look right');
  await page.locator('#email').fill('sam@example.com');
  await expect(page.locator('#email-error')).toHaveCount(0);
  await page.locator('#username').fill('wayles');
  await page.locator('#username').blur();
  await expect(page.locator('#username-error')).toHaveText('That username is taken. Try another.');
  await page.locator('#username').fill('sam.edits');
  await page.locator('#name').fill('Sam Okafor');

  // Saved as typed: a reload brings back the name, username and email — not the passwords.
  await page.locator('#password').fill('short');
  await page.reload();
  await page.locator('#auth-to-signup').click();
  await expect(page.locator('#name')).toHaveValue('Sam Okafor');
  await expect(page.locator('#username')).toHaveValue('sam.edits');
  await expect(page.locator('#email')).toHaveValue('sam@example.com');
  await expect(page.locator('#password')).toHaveValue('');

  // Weak password, mismatched confirm, terms unticked: all shown, nothing sent.
  await page.locator('#password').fill('short');
  await page.locator('#confirmPassword').fill('different');
  await page.locator('#auth-signup-submit').click();
  await expect(page.locator('#password-error')).toContainText('at least 8 characters');
  await expect(page.locator('#confirmPassword-error')).toHaveText('The passwords don’t match.');
  await expect(page.locator('#terms-error')).toHaveText('Please agree to the terms to create your account.');
  await expect(page.locator('#auth-screen')).toBeVisible();

  await page.locator('#password').fill('editing4life');
  await page.locator('#confirmPassword').fill('editing4life');
  await page.locator('#terms').check();
  await page.locator('#auth-signup-submit').click();
  await expect(page.locator('#projects-home')).toBeVisible();
  await page.locator('#account-button').click();
  await expect(page.locator('#account-menu')).toContainText('Sam Okafor');
  await expect(page.locator('#account-menu')).toContainText('@sam.edits');
  // The draft is gone once the account is made.
  expect(await page.evaluate(() => localStorage.getItem('bhynd-draft:signup'))).toBeNull();

  // Log out, and back in with the new account's email.
  await page.locator('#account-logout').click();
  await expect(page.locator('#auth-screen')).toBeVisible();
  await page.locator('#identifier').fill('sam@example.com');
  await page.locator('#password').fill('editing4life');
  await page.locator('#auth-login-submit').click();
  await expect(page.locator('#projects-home')).toBeVisible();

  // "Start over" empties the saved answers.
  await page.locator('#account-button').click();
  await page.locator('#account-logout').click();
  await page.locator('#auth-to-signup').click();
  await page.locator('#name').fill('Draft Person');
  await expect(page.locator('#auth-start-over')).toBeVisible();
  await page.locator('#auth-start-over').click();
  await expect(page.locator('#name')).toHaveValue('');
  expect(await page.evaluate(() => localStorage.getItem('bhynd-draft:signup'))).toBeNull();
});

test('Continue with Google (simulated), Forgot password, the test account button; each account sees only its own projects', async ({ page }) => {
  test.setTimeout(60000);
  await fresh(page);
  // The test account, straight in; a demo project is now @wayles's.
  await page.locator('#auth-test-account').click();
  await expect(page.locator('#projects-home')).toBeVisible();
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.waitForTimeout(1500);
  await page.goto(APP_URL);
  await expect(page.locator('#projects-home')).toBeVisible();
  await expect(page.locator('[data-project-card]').first()).toBeVisible();

  await page.locator('#account-button').click();
  await page.locator('#account-logout').click();

  // Forgot password: the email is checked; the answer never says whether an account exists.
  await page.locator('#auth-forgot-link').click();
  await page.locator('#auth-forgot-submit').click();
  await expect(page.locator('#email-error')).toHaveText('Enter your email address.');
  await page.locator('#email').fill('nobody@example.com');
  await page.locator('#auth-forgot-submit').click();
  await expect(page.locator('#auth-reset-sent')).toContainText('If there’s an account for nobody@example.com');
  await page.getByRole('button', { name: 'Back to log in' }).click();

  // Google, simulated: a new account from the name and email given — with no projects.
  await page.locator('#auth-google').click();
  const dialog = page.locator('#auth-google-dialog');
  await expect(dialog).toContainText('Simulated');
  await dialog.locator('#auth-google-continue').click();
  await expect(dialog.locator('#name-error')).toHaveText('Enter your name.');
  await dialog.locator('#name').fill('Ada Lovelace');
  await dialog.locator('#email').fill('ada@gmail.com');
  await dialog.locator('#auth-google-continue').click();
  await expect(page.locator('#projects-home')).toBeVisible();
  await expect(page.locator('#projects-empty')).toBeVisible();
  await page.locator('#account-button').click();
  await expect(page.locator('#account-menu')).toContainText('@ada');
});
