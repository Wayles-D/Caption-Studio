/**
 * The free sound library (shared/freeSounds.js) for the page: searches it
 * with the server's own key, and hands over the files, which sit on a host a
 * web page may not read from.
 *
 * The key is free: register at api.openverse.org/v1/#tag/auth, open the link
 * they email, and set OPENVERSE_CLIENT_ID and OPENVERSE_CLIENT_SECRET.
 *
 * Fetches files only from the library's own file hosts, follows no redirects, and
 * caps size, time and requests per visitor.
 */
import { isFreeSoundFile, freeSoundSearchUrl, readFreeSounds } from '../../shared/freeSounds.js';

const MAX_BYTES = 12 * 1024 * 1024;
const TIMEOUT_MS = 15000;
const RATE_WINDOW_MS = 60000;
const RATE_MAX = 60;

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > RATE_MAX;
}

// ── Searching ───────────────────────────────────────────────────────────────
const TOKEN_URL = 'https://api.openverse.org/v1/auth_tokens/token/';
const KEEP_MS = 24 * 60 * 60 * 1000;
const KEEP_MAX = 2000;
let token = null; // { value, until }
const answers = new Map(); // query -> { sounds, until }

async function openverseToken(id, secret, ask) {
  if (token && token.until > Date.now()) return token.value;
  const response = await ask(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`sign-in refused (HTTP ${response.status})`);
  const { access_token: value, expires_in: seconds } = await response.json();
  if (!value) throw new Error('sign-in gave no token');
  token = { value, until: Date.now() + Math.max(60, (Number(seconds) || 3600) - 300) * 1000 };
  return value;
}

const failure = (code, message) => Object.assign(new Error(message), { code });

/** Whether this server has a key for the free library. */
export const hasFreeSoundKey = () => !!(process.env.OPENVERSE_CLIENT_ID && process.env.OPENVERSE_CLIENT_SECRET);

/**
 * The free library's sounds for `query`, with the server's key, remembered for
 * a day. Throws an Error whose `code` is 'no_key', 'rate_limited' or 'failed'.
 * Used by the page's search below and by the automatic choice
 * (soundChoiceService.js, V2.9.57).
 */
export async function findFreeSounds(rawQuery, ask = fetch) {
  const id = process.env.OPENVERSE_CLIENT_ID;
  const secret = process.env.OPENVERSE_CLIENT_SECRET;
  if (!id || !secret) throw failure('no_key', 'This server has no key for the free library.');
  const query = String(rawQuery || '').trim().toLowerCase().slice(0, 100);
  if (!query) return [];
  const known = answers.get(query);
  if (known && known.until > Date.now()) return known.sounds;
  let response;
  try {
    const search = async () => ask(freeSoundSearchUrl(query), {
      headers: { Authorization: `Bearer ${await openverseToken(id, secret, ask)}` },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    response = await search();
    if (response.status === 401) { token = null; response = await search(); } // it expired early
  } catch (err) {
    throw failure('failed', err.message);
  }
  if (response.status === 429) throw failure('rate_limited', 'The free library has had all the searches it allows for now.');
  if (!response.ok) throw failure('failed', `HTTP ${response.status}`);
  const sounds = readFreeSounds(await response.json());
  if (answers.size >= KEEP_MAX) answers.delete(answers.keys().next().value);
  answers.set(query, { sounds, until: Date.now() + KEEP_MS });
  return sounds;
}

/** { sounds } for ?q=, or { noKey: true } when this server has no key: the page then asks Openverse itself. */
export async function searchFreeSound(req, res, _next, ask = fetch) {
  if (!hasFreeSoundKey()) return res.json({ noKey: true });
  const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 100) : '';
  if (!query) return res.json({ sounds: [] });
  const known = answers.get(query);
  if (known && known.until > Date.now()) return res.json({ sounds: known.sounds });
  if (rateLimited(req.ip || 'unknown')) return res.status(429).json({ message: 'Too many searches at once. Wait a moment and try again.' });
  try {
    return res.json({ sounds: await findFreeSounds(query, ask) });
  } catch (err) {
    if (err.code === 'rate_limited') return res.status(429).json({ message: 'The free library has had all the searches it allows for now. Try again later.' });
    console.warn(`[FreeSounds] Search failed: ${err.message}`);
    return res.status(502).json({ message: 'The free library is not answering right now. Try again in a moment.' });
  }
}

// ── The files ───────────────────────────────────────────────────────────────
export async function serveFreeSound(req, res, _next, fetchFile = fetch) {
  const address = typeof req.query.url === 'string' ? req.query.url : '';
  if (!isFreeSoundFile(address)) return res.status(400).json({ message: 'That sound is not from the free library.' });
  if (rateLimited(req.ip || 'unknown')) return res.status(429).json({ message: 'Too many sounds at once. Wait a moment and try again.' });
  try {
    const upstream = await fetchFile(address, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'CaptionStudio/2 (sound library)' } });
    const type = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const isSound = type.startsWith('audio/') || type === 'application/ogg';
    if (upstream.status !== 200 || !isSound || Number(upstream.headers.get('content-length')) > MAX_BYTES) {
      await upstream.body?.cancel();
      return res.status(502).json({ message: 'That sound could not be fetched. Try another one.' });
    }
    // Counted as it arrives: the declared length is only what the host claims.
    const chunks = [];
    let size = 0;
    for await (const chunk of upstream.body) {
      size += chunk.length;
      if (size > MAX_BYTES) return res.status(502).json({ message: 'That sound is too large. Try another one.' });
      chunks.push(chunk);
    }
    res.set({ 'Content-Type': type, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return res.send(Buffer.concat(chunks));
  } catch (err) {
    console.warn(`[FreeSounds] ${new URL(address).host}: ${err.message}`);
    return res.status(502).json({ message: 'The free library did not answer. Try again in a moment.' });
  }
}
