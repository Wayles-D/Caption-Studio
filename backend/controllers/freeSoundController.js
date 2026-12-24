/**
 * Hands the page one file from the free sound library (shared/freeSounds.js).
 * The page searches the library itself; the sound files sit on hosts a web
 * page may not read from, so they come through here.
 *
 * Fetches only from the library's own file hosts, follows no redirects, and
 * caps size, time and requests per visitor.
 */
import { isFreeSoundFile } from '../../shared/freeSounds.js';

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
