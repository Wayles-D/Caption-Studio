/**
 * REAL ACCOUNTS (V2.9.140), kept by Supabase Auth: passwords, Google, and the
 * confirmation and reset emails are its job; none of them ever reach our code
 * or server. Same calls and same answers as ./authSimulated.js.
 *
 * The key here is the PUBLIC one, meant to be seen in a web page. The secret
 * ("service_role") key must never be given to the site.
 */
import { AuthClient } from '@supabase/auth-js';

const URL_ = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const KEY = String(import.meta.env.VITE_SUPABASE_KEY || '').trim();
export const configured = !!(URL_ && KEY);
const STORAGE_KEY = 'bhynd-session';

// A link in an email may be opened on another device than the one that asked
// for it: that needs the answer in the link itself ("implicit").
const client = configured ? new AuthClient({
  url: `${URL_}/auth/v1`, headers: { apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}) },
  storageKey: STORAGE_KEY, autoRefreshToken: true, persistSession: true, detectSessionInUrl: true, flowType: 'implicit'
}) : null;

const appUser = (u) => (u?.id ? {
  id: u.id, email: u.email || '',
  name: String(u.user_metadata?.full_name || u.user_metadata?.name || u.email || 'You').trim(),
  username: String(u.email || '').split('@')[0], provider: u.app_metadata?.provider === 'google' ? 'google' : 'password',
  // Set by our own side only (app_metadata), never by the person's browser.
  plan: u.app_metadata?.plan || 'Free', createdAt: Date.parse(u.created_at) || Date.now()
} : null);

const SAY = {
  invalid_credentials: 'That email and password don’t match. Try again, or reset the password.',
  email_not_confirmed: 'Check your email first: we sent you a link to confirm your address.',
  user_already_exists: 'There’s already an account with this email. Log in instead.',
  email_exists: 'There’s already an account with this email. Log in instead.',
  weak_password: 'That password is too easy to guess. Try a longer one.',
  same_password: 'That’s the password you already have. Choose a new one.',
  email_address_invalid: 'That email address doesn’t look right.',
  signup_disabled: 'New accounts are closed at the moment.',
  user_banned: 'This account has been closed.',
  over_email_send_rate_limit: 'Too many emails were asked for. Wait a few minutes, then try again.',
  over_request_rate_limit: 'Too many tries. Wait a minute, then try again.'
};
function failed(error) {
  const code = error?.code || (error?.name === 'AuthRetryableFetchError' ? 'offline' : error?.status === 429 ? 'over_request_rate_limit' : 'unknown');
  if (code === 'unknown') console.error('[Accounts]', error);
  return { error: { code, message: code === 'offline' ? 'We couldn’t reach the account service. Check your connection, then try again.' : SAY[code] || 'Something went wrong. Please try again.' } };
}
const home = () => `${window.location.origin}/`;

/** The signed-in user or null, at once: what was kept from last time, so the login screen never flashes. watchSession corrects it if it is no longer good. */
export function getSessionUser() {
  try { return appUser(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')?.user); } catch { return null; }
}
export const usernameAvailable = () => true;

export async function signIn({ identifier, password }) {
  const { data, error } = await client.signInWithPassword({ email: String(identifier).trim(), password });
  return error ? failed(error) : { user: appUser(data.user) };
}

/** Resolves to { user }, or { confirm: email } when the address has to be confirmed first. */
export async function signUp({ name, email, password }) {
  const address = String(email).trim().toLowerCase();
  const { data, error } = await client.signUp({ email: address, password, options: { data: { full_name: String(name).trim() }, emailRedirectTo: home() } });
  if (error) return failed(error);
  // An address that has an account is answered with a made-up user that has no way to sign in.
  if (data.user && !data.session && data.user.identities?.length === 0) return failed({ code: 'user_already_exists' });
  return data.session ? { user: appUser(data.user) } : { confirm: address };
}
export async function resendConfirmation(email) {
  const { error } = await client.resend({ type: 'signup', email, options: { emailRedirectTo: home() } });
  return error ? failed(error) : { ok: true };
}

/** Leaves for Google's own page and comes back signed in. */
export async function signInWithGoogle() {
  const { error } = await client.signInWithOAuth({ provider: 'google', options: { redirectTo: home() } });
  return error ? failed(error) : { leaving: true };
}
export const signInAsTestAccount = async () => failed({ code: 'invalid_credentials' });

/** The same answer whether or not the email has an account. */
export async function requestPasswordReset(email) {
  const { error } = await client.resetPasswordForEmail(String(email).trim(), { redirectTo: home() });
  return error ? failed(error) : { ok: true };
}
export async function setNewPassword(password) {
  const { data, error } = await client.updateUser({ password });
  return error ? failed(error) : { user: appUser(data.user) };
}

export function signOut() {
  // This device only; also with no connection.
  client.signOut({ scope: 'local' }).catch(() => {});
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* blocked storage: nothing was kept */ }
}

/** `on({ user, recovery, problem })` at every change: a Google return, a confirmed email, a reset link, signed out elsewhere. */
export function watchSession(on) {
  if (!client) return () => {};
  // A link that was used already, or is too old, says so in the address.
  const said = new URLSearchParams(window.location.hash.slice(1));
  if (said.get('error')) {
    on({ problem: said.get('error_code') === 'otp_expired' ? 'That link has expired or was already used. Ask for a new one.' : 'Signing in was not finished. Please try again.' });
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  const { data } = client.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') on({ user: appUser(session?.user), recovery: true });
    // No connection as the page opens: still whoever it was.
    else if (event === 'INITIAL_SESSION' && !session && getSessionUser()) return;
    else on({ user: appUser(session?.user) });
  });
  return () => data.subscription.unsubscribe();
}

/** Whether Google is switched on for these accounts (asked once): a button that leads nowhere is not shown. */
let google = null;
export const googleOffered = () => (google ??= fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY } }).then((r) => r.json()).then((s) => !!s?.external?.google).catch(() => { google = null; return false; }));

export async function accessToken() {
  const { data } = await client.getSession();
  return data?.session?.access_token || null;
}
