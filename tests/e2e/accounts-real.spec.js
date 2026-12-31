// REAL ACCOUNTS (V2.9.140): the site and the server set up with an account
// service, here a stand-in (helpers/accountServer.js). Starts its own copies:
// the site on 5174, the server on 5001.
import { test, expect } from '@playwright/test';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { startAccountServer } from './helpers/accountServer.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = 'http://localhost:5174'; const HOME = `${SITE}/?splash=0`; const API = 'http://localhost:5001';
let accounts; const started = [];
test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1200, height: 800 }, actionTimeout: 15000 });
test.describe.configure({ mode: 'serial', timeout: 90000 });

test.beforeAll(async () => {
  test.setTimeout(90000);
  accounts = await startAccountServer();
  const env = { ...process.env, VITE_API_URL: API, VITE_SUPABASE_URL: accounts.url, VITE_SUPABASE_KEY: 'public', SUPABASE_URL: accounts.url, SUPABASE_KEY: 'public', FRONTEND_URL: SITE, PORT: '5001' };
  started.push(spawn(process.execPath, ['server.js'], { cwd: path.join(root, 'backend'), env, stdio: 'ignore' }), spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', '5174', '--strictPort'], { cwd: root, env, stdio: 'ignore' }));
  await expect.poll(async () => (await Promise.all([`${API}/api/health`, SITE].map((u) => fetch(u).then((r) => r.ok, () => false)))).every(Boolean), { timeout: 60000 }).toBe(true);
});
test.afterAll(async () => { started.forEach((p) => p.kill()); await accounts?.close(); });

const home = (page) => expect(page.locator('#projects-home')).toBeVisible({ timeout: 30000 });
const mailTo = (to, type) => accounts.mail.filter((m) => m.to === to && m.type === type).at(-1).link.replace('/#', '/?splash=0#');
const logIn = async (page, email, password) => { await page.locator('#identifier').fill(email); await page.locator('#password').fill(password); await page.locator('#auth-login-submit').click(); };

test('create an account, confirm it from the email, and it is there on another device', async ({ page, browser }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(HOME);
  await expect(page.locator('#auth-login')).toBeVisible({ timeout: 40000 });
  // A crashed page must never put a password in the address.
  await expect(page.locator('#auth-login')).toHaveAttribute('method', 'post');
  await expect(page.locator('#auth-google')).toHaveCount(1);
  // Nothing pretend is left on the screen.
  await expect(page.locator('#auth-test-account')).toHaveCount(0);
  await expect(page.locator('#auth-screen')).not.toContainText(/simulated/i);
  await page.locator('#auth-to-signup').click();
  await expect(page.locator('#username')).toHaveCount(0); await expect(page.locator('#confirmPassword')).toHaveCount(0);
  await page.locator('#name').fill('Ada Obi'); await page.locator('#email').fill('ada@example.com'); await page.locator('#password').fill('Sunrise-2026'); await page.locator('#terms').check();
  await page.locator('#auth-signup-submit').click();
  await expect(page.locator('#auth-confirm-sent')).toContainText('ada@example.com');
  await page.locator('#auth-resend').click(); await expect(page.locator('#auth-confirm-sent')).toContainText('Sent again');
  // Not before the email is opened.
  await page.getByRole('button', { name: 'Back to log in' }).click();
  await logIn(page, 'ada@example.com', 'Sunrise-2026');
  await expect(page.locator('#auth-problem')).toContainText('Check your email first');
  // The link, opened on a phone that never saw the sign-up.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: { cookies: [], origins: [] } })).newPage();
  await phone.goto(mailTo('ada@example.com', 'signup'));
  await home(phone); expect(phone.url()).not.toContain('access_token');
  await phone.context().close();
  // And now with the password, here; still in after a reload.
  await page.locator('#auth-login-submit').click(); await home(page);
  await page.reload(); await home(page);
  await page.locator('#account-button').click();
  await expect(page.locator('#account-menu')).toContainText('Ada Obi'); await expect(page.locator('#account-menu')).toContainText('ada@example.com');
  await page.locator('#account-logout').click();
  await expect(page.locator('#auth-login')).toBeVisible();
  await page.reload(); await expect(page.locator('#auth-login')).toBeVisible();
  expect(errors).toEqual([]);
});

test('wrong password, an email already used, Google, and a link that is too old, each in plain words', async ({ page }) => {
  await page.goto(HOME);
  await logIn(page, 'ada@example.com', 'nope-nope-1');
  await expect(page.locator('#auth-problem')).toContainText('don’t match');
  await page.locator('#auth-to-signup').click();
  await page.locator('#name').fill('Ada Again'); await page.locator('#email').fill('ada@example.com'); await page.locator('#password').fill('Sunrise-2027'); await page.locator('#terms').check();
  await page.locator('#auth-signup-submit').click();
  await expect(page.locator('#auth-problem')).toContainText('already an account');
  await page.goto('about:blank'); await page.goto(`${HOME}#error=access_denied&error_code=otp_expired&error_description=x`);
  await expect(page.locator('#auth-problem')).toContainText('expired');
  await page.locator('#auth-google').click();
  await home(page);
  await page.locator('#account-button').click(); await expect(page.locator('#account-menu')).toContainText('google@example.com');
});

test('a forgotten password: a link, a new one, straight in, and it is the one that works', async ({ page }) => {
  await page.goto(HOME);
  await page.locator('#auth-forgot-link').click();
  await page.locator('#email').fill('ada@example.com'); await page.locator('#auth-forgot-submit').click();
  await expect(page.locator('#auth-reset-sent')).not.toContainText(/simulated/i);
  await page.goto('about:blank'); await page.goto(mailTo('ada@example.com', 'recovery'));
  await expect(page.locator('#auth-new-password')).toBeVisible({ timeout: 20000 });
  await page.locator('#password').fill('short'); await page.locator('#auth-new-password-submit').click();
  await expect(page.locator('#password-error')).toBeVisible();
  await page.locator('#password').fill('Moonlight-2026'); await page.locator('#auth-new-password-submit').click();
  await home(page); await expect(page.locator('#auth-screen')).toHaveCount(0);
  expect(accounts.people.get('ada@example.com').password).toBe('Moonlight-2026');
});

test('projects made before accounts were real come along; the server knows who is asking, and refuses anyone else', async ({ page }) => {
  await page.goto(HOME);
  await logIn(page, 'ada@example.com', 'Moonlight-2026'); await home(page);
  await page.locator('#video-file-input').setInputFiles(path.join(root, 'public/demo-video.mp4'));
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 60000 });
  await page.waitForTimeout(2500);
  // As if it had been made under the old, pretend account.
  const mine = () => page.evaluate(async () => { const { listProjects } = await import('/src/js/projectPersistence.js'); return (await listProjects()).map((c) => c.ownerId); });
  const [me] = await mine();
  expect(me).toMatch(/^[0-9a-f-]{36}$/);
  await page.evaluate(() => new Promise((done) => { const open = indexedDB.open('bhynd'); open.onsuccess = () => { const names = [...open.result.objectStoreNames]; const tx = open.result.transaction(names, 'readwrite'); names.forEach((n) => { tx.objectStore(n).openCursor().onsuccess = (e) => { const c = e.target.result; if (!c) return; if (c.value?.ownerId) c.update({ ...c.value, ownerId: 'usr_old' }); c.continue(); }; }); tx.oncomplete = done; }; }));
  expect(await mine()).toEqual([me]);
  // The server: nothing without an account; anything the app itself sends is let in.
  const ask = (headers) => fetch(`${API}/api/upload/transcribe`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}' }).then((r) => r.status);
  expect(await ask({})).toBe(401); expect(await ask({ Authorization: `Bearer ${'z'.repeat(60)}` })).toBe(401);
  expect(await page.evaluate((api) => fetch(`${api}/api/upload/transcribe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status), API)).toBe(400);
});
