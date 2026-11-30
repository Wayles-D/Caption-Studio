/**
 * ACCOUNTS (V2.8.8) — SIMULATED. There is no server yet, so accounts live in
 * this browser (localStorage) and the session in a cookie; nothing leaves the
 * device and "Continue with Google" contacts no one. One account is built in:
 * the test account, @wayles.
 *
 * The functions below are the whole of it, shaped like a real auth client
 * (Supabase's signUp / signInWithPassword / signInWithOAuth / signOut /
 * resetPasswordForEmail), so going live replaces this file and nothing that
 * calls it. Each resolves to { user } or { error: { code, message } }, the
 * message in plain words for the screen.
 *
 * Passwords are never stored: only a salted SHA-256 hash (Web Crypto), so
 * even the test account's password is not in the site's code.
 */

const ACCOUNTS_KEY = 'bhynd-accounts';
const SESSION_COOKIE = 'bhynd_session';
const SESSION_DAYS = 30;

/** The built-in test account. Its password: see the project handoff (never in code). */
export const TEST_ACCOUNT = Object.freeze({
  id: 'usr_wayles',
  name: 'Wayles',
  username: 'wayles',
  email: 'wayles@bhynd.app',
  provider: 'password',
  plan: 'Free',
  createdAt: Date.UTC(2026, 10, 30),
  salt: 'bhynd-wayles',
  passwordHash: '89c3d2fbd46cbf6f834f6ed41f278a0070de6023370ad48c098c44d0e5772b62'
});

// ── Storage (blocked storage — private mode — must never crash the app) ──

function readAccounts() {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]'); } catch { saved = []; }
  const list = Array.isArray(saved) ? saved.filter((a) => a && a.id && a.id !== TEST_ACCOUNT.id) : [];
  return [TEST_ACCOUNT, ...list];
}
function writeAccounts(accounts) {
  try { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts.filter((a) => a.id !== TEST_ACCOUNT.id))); return true; } catch { return false; }
}

function readSessionId() {
  try {
    const hit = document.cookie.split('; ').find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    return hit ? decodeURIComponent(hit.slice(SESSION_COOKIE.length + 1)) : null;
  } catch { return null; }
}
function writeSession(id) {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = id
    ? `${SESSION_COOKIE}=${encodeURIComponent(id)}; Max-Age=${SESSION_DAYS * 86400}; Path=/; SameSite=Lax${secure}`
    : `${SESSION_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secure}`;
}

// ── Helpers ──────────────────────────────────────────────────────────────

/** What the app may know about an account (never its hash or salt). */
const publicUser = (a) => (a ? { id: a.id, name: a.name, username: a.username, email: a.email, provider: a.provider, plan: a.plan || 'Free', createdAt: a.createdAt } : null);
const norm = (s) => String(s || '').trim().toLowerCase();
const normUsername = (s) => norm(s).replace(/^@/, '');
const fail = (code, message) => ({ error: { code, message } });
// A real server takes a moment; so does this, so the busy states are honest.
const pause = () => new Promise((r) => setTimeout(r, 350));

async function hash(salt, password) {
  const bytes = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const newSalt = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
const newId = () => `usr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const findByEmail = (email) => readAccounts().find((a) => norm(a.email) === norm(email)) || null;
const findByUsername = (username) => readAccounts().find((a) => normUsername(a.username) === normUsername(username)) || null;

/** A free username like the one wanted: "wayles", "wayles2", … */
function freeUsername(wanted) {
  const base = normUsername(wanted).replace(/[^a-z0-9._]/g, '').replace(/^\.+/, '').slice(0, 16) || 'user';
  let name = base.length >= 3 ? base : `${base}user`.slice(0, 16);
  for (let n = 2; findByUsername(name); n++) name = `${base}${n}`.slice(0, 20);
  return name;
}

function addAccount(account) {
  const others = readAccounts().filter((a) => a.id !== TEST_ACCOUNT.id);
  if (!writeAccounts([...others, account])) return fail('storage', 'Your browser is blocking saved data, so an account can’t be made here. Try a normal (not private) window.');
  return null;
}

// ── The API ──────────────────────────────────────────────────────────────

/** The signed-in user, or null. Synchronous, so the app never flashes the login screen. */
export function getSessionUser() {
  const id = readSessionId();
  return id ? publicUser(readAccounts().find((a) => a.id === id)) : null;
}

/** Whether a username is still free (for the sign-up form, as you type). */
export const usernameAvailable = (username) => !findByUsername(username);

export async function signIn({ identifier, password }) {
  await pause();
  const id = String(identifier || '').trim();
  const account = id.includes('@') && !id.startsWith('@') ? findByEmail(id) : findByUsername(id);
  if (!account) return fail('no_account', 'There’s no account with that email or username. Check it, or create an account.');
  if (!account.passwordHash) return fail('google_only', 'This account signs in with Google. Use “Continue with Google”.');
  if ((await hash(account.salt, password)) !== account.passwordHash) return fail('wrong_password', 'That password isn’t right. Try again, or reset it.');
  writeSession(account.id);
  return { user: publicUser(account) };
}

/** The login screen's "Use the test account": straight in as @wayles (a simulation-only shortcut). */
export async function signInAsTestAccount() {
  await pause();
  writeSession(TEST_ACCOUNT.id);
  return { user: publicUser(TEST_ACCOUNT) };
}

export async function signUp({ name, username, email, password }) {
  await pause();
  if (findByEmail(email)) return fail('email_taken', 'There’s already an account with this email. Log in instead.');
  if (findByUsername(username)) return fail('username_taken', 'That username is taken. Try another.');
  const salt = newSalt();
  const account = {
    id: newId(), name: String(name).trim(), username: normUsername(username), email: norm(email),
    provider: 'password', plan: 'Free', createdAt: Date.now(), salt, passwordHash: await hash(salt, password)
  };
  const problem = addAccount(account);
  if (problem) return problem;
  writeSession(account.id);
  return { user: publicUser(account) };
}

/** "Continue with Google", simulated: the Google account is the name and email given. */
export async function signInWithGoogle({ name, email }) {
  await pause();
  const existing = findByEmail(email);
  if (existing) {
    writeSession(existing.id);
    return { user: publicUser(existing) };
  }
  const account = {
    id: newId(), name: String(name).trim(), username: freeUsername(String(email).split('@')[0]), email: norm(email),
    provider: 'google', plan: 'Free', createdAt: Date.now(), salt: null, passwordHash: null
  };
  const problem = addAccount(account);
  if (problem) return problem;
  writeSession(account.id);
  return { user: publicUser(account) };
}

/** Simulated: says the same whether or not the email has an account (as a real one must). */
export async function requestPasswordReset() {
  await pause();
  return { ok: true };
}

export function signOut() {
  writeSession(null);
}
