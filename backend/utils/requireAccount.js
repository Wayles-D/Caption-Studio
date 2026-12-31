/**
 * SIGNED IN PEOPLE ONLY (V2.9.140), once SUPABASE_URL and SUPABASE_KEY (the public
 * key) are set: making captions, joining and exporting cost money, so they need
 * an account. Without them the server is open, as before.
 *
 * The proof sent by the app (src/js/accountFetch.js) is checked with the account
 * service itself, and remembered for a few minutes. `req.account` = { id, email, plan }.
 * What only reads by an unguessable id stays open: <video> and <img> cannot send
 * a proof, and stopping or tidying up must work as a page closes.
 */
import crypto from 'crypto';

const KEEP_MS = 5 * 60 * 1000;
const OPEN = /^\/(upload\/)?(cleanup|cancel\/[^/]+|join\/[^/]+\/stop)\/?$/;
const known = new Map(); // hash of the proof -> { until, account: Promise }

export const accountsConfigured = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_KEY);

/** The account behind a proof, null when it is not (or no longer) good. Throws when that cannot be found out. */
export function accountOf(token, now = Date.now()) {
  const id = crypto.createHash('sha256').update(token).digest('hex');
  const hit = known.get(id);
  if (hit && hit.until > now) return hit.account;
  for (const [k, v] of known) if (v.until <= now) known.delete(k);
  const account = (async () => {
    const res = await fetch(`${process.env.SUPABASE_URL.trim().replace(/\/+$/, '')}/auth/v1/user`, { headers: { apikey: process.env.SUPABASE_KEY.trim(), Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
    if (res.status === 401 || res.status === 403) return null;
    if (!res.ok) throw new Error(`The account service answered ${res.status}`);
    const u = await res.json();
    return u?.id ? { id: u.id, email: u.email || '', plan: u.app_metadata?.plan || 'Free' } : null;
  })();
  known.set(id, { until: now + KEEP_MS, account });
  // Only a good answer is worth remembering.
  account.then((a) => { if (!a) known.delete(id); }, () => known.delete(id));
  return account;
}

export async function requireAccount(req, res, next) {
  if (!accountsConfigured() || req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' || OPEN.test(req.path)) return next();
  const token = /^Bearer\s+(\S{20,4096})$/i.exec(req.headers.authorization || '')?.[1];
  try {
    const account = token ? await accountOf(token) : null;
    if (!account) return res.status(401).json({ success: false, code: 'sign_in', message: 'Please log in again to carry on. Your project is safe on this device.' });
    req.account = account;
    return next();
  } catch (err) {
    console.error('[Accounts] Could not check who is asking:', err.message);
    return res.status(503).json({ success: false, code: 'accounts_unreachable', message: 'We could not check your account just now. Please try again in a moment.' });
  }
}
