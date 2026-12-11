/**
 * THE AI RELAY (Motion Studio, Stage 5) — some AI services refuse requests
 * straight from a web page. For those, the page sends its request here and
 * this server sends it on, unchanged, and returns the answer.
 *
 * Safe by construction:
 *   - the request is BUILT here from the same shared code the page uses
 *     (shared/motionStudio/ai/providers.js): only the three known formats and
 *     their fixed paths — never a URL path, header or method chosen by the caller;
 *   - the address must be https (http only to this computer, and only in
 *     development) and must not lead into a private network (checked by
 *     resolving its name), and redirects are not followed;
 *   - sizes, time and the number of requests per visitor are capped;
 *   - the key is used for this one request and never stored or logged.
 */
import dns from 'dns/promises';
import net from 'net';
import { PROTOCOLS, AI_TIMEOUT_MS, checkBaseUrl, buildChatRequest, buildModelsRequest } from '../../shared/motionStudio/ai/providers.js';

const MAX_PROMPT_CHARS = 400000;
const MAX_ANSWER_BYTES = 4 * 1024 * 1024;
const RATE_WINDOW_MS = 60000;
const RATE_MAX = 40;
const isProduction = () => process.env.NODE_ENV === 'production';

// Requests per visitor per minute (in memory: one server).
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > RATE_MAX;
}

/** Whether an IP address is inside a private, local or reserved network. */
export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    if (s === '::1' || s === '::') return true;
    if (s.startsWith('::ffff:')) return isPrivateAddress(s.slice(7));
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith('ff');
  }
  return true;
}

/** Whether the relay may send to this address. { ok } or { ok: false, error }. */
export async function checkRelayTarget(baseUrl) {
  const checked = checkBaseUrl(baseUrl);
  if (!checked.ok) return checked;
  const { hostname } = new URL(checked.url);
  if (checked.local) {
    return isProduction()
      ? { ok: false, error: 'A model on your own computer has to be reached from your browser, not through BHYND. Make sure it is running and allows this site.' }
      : { ok: true, url: checked.url };
  }
  const host = hostname.replace(/^\[|\]$/g, '');
  let addresses;
  try { addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }); } catch { return { ok: false, error: `Could not find the address ${hostname}. Check it is spelled right.` }; }
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
    return { ok: false, error: 'That address leads into a private network, so BHYND will not send to it.' };
  }
  return { ok: true, url: checked.url };
}

export async function relayAiRequest(req, res) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  if (rateLimited(ip)) return res.status(429).json({ relayError: 'Too many AI requests in a minute. Wait a moment and try again.' });
  const { kind = 'chat', protocol, baseUrl, key, model, system, messages } = req.body || {};
  if (!PROTOCOLS.includes(protocol)) return res.status(400).json({ relayError: 'Unknown kind of AI service.' });
  if (kind !== 'chat' && kind !== 'models') return res.status(400).json({ relayError: 'Unknown request.' });
  if (kind === 'chat') {
    if (typeof model !== 'string' || !model.trim() || model.length > 200) return res.status(400).json({ relayError: 'Pick a model first.' });
    if (!Array.isArray(messages) || !messages.length || messages.length > 20
      || !messages.every((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')) {
      return res.status(400).json({ relayError: 'The request was not complete.' });
    }
    const size = String(system || '').length + messages.reduce((n, m) => n + m.content.length, 0);
    if (size > MAX_PROMPT_CHARS) return res.status(413).json({ relayError: 'The request is too long.' });
  }
  if (key != null && (typeof key !== 'string' || key.length > 500)) return res.status(400).json({ relayError: 'That key is not valid.' });

  const target = await checkRelayTarget(baseUrl);
  if (!target.ok) return res.status(400).json({ relayError: target.error });

  const request = kind === 'models'
    ? buildModelsRequest({ protocol, baseUrl: target.url, key })
    : buildChatRequest({ protocol, baseUrl: target.url, key, model: model.trim(), system: String(system || ''), messages });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  // The page gave up (Stop, or it closed): stop waiting on the service too.
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    const upstream = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, redirect: 'manual', signal: controller.signal });
    if (upstream.status >= 300 && upstream.status < 400) {
      return res.status(502).json({ relayError: 'The service tried to send the request somewhere else, so BHYND stopped. Check the address.' });
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > MAX_ANSWER_BYTES) return res.status(502).json({ relayError: 'The service\'s answer was too large.' });
    const text = buf.toString('utf8');
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON: passed on as text */ }
    return res.status(200).json({ status: upstream.status, json, text: json ? undefined : text.slice(0, 2000) });
  } catch (err) {
    if (controller.signal.aborted) {
      if (res.writableEnded || res.destroyed) return undefined;
      return res.status(504).json({ relayError: 'The service took too long to answer. Try again, or pick a faster model.' });
    }
    // Never log the key: only the host and the reason.
    console.warn(`[AiRelay] ${new URL(request.url).host}: ${err.message}`);
    return res.status(502).json({ relayError: 'BHYND could not reach the service. Check the address, or try again in a moment.' });
  } finally {
    clearTimeout(timer);
  }
}
