/**
 * TALKING TO THE PERSON'S AI SERVICE (Motion Studio, Stage 5). The request is
 * built by shared/motionStudio/ai/providers.js and sent straight from the
 * browser, so the key goes only to the service. A service that refuses web
 * pages (the browser blocks the answer) is reached through BHYND's relay
 * instead (backend/controllers/aiRelayController.js), which sends the same
 * request from the server and keeps nothing.
 *
 * config: { protocol, baseUrl, key, model, label, local }
 */
import {
  buildChatRequest, buildModelsRequest, readChatResponse, readStopReason, readModels, friendlyAiError, AI_TIMEOUT_MS
} from '../../../shared/motionStudio/ai/providers.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

// Services that refused the browser once go through the relay from then on (this session).
const viaRelay = new Set();
const relayKey = (config) => `${config.protocol}|${config.baseUrl}`;

class AiError extends Error {
  constructor(message, { aborted = false } = {}) { super(message); this.aborted = aborted; }
}
export const isAbort = (err) => err?.aborted || err?.name === 'AbortError';

function withTimeout(signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), AI_TIMEOUT_MS);
  const onAbort = () => controller.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  return { signal: controller.signal, done: () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }, timedOut: () => controller.signal.reason?.name === 'TimeoutError' };
}

async function direct(request, signal) {
  const res = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, signal });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* text */ }
  return { status: res.status, json, text };
}

async function relay(payload, signal) {
  let res;
  try {
    res = await fetch(`${API_BASE_URL}/api/ai/relay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal });
  } catch (err) {
    if (isAbort(err)) throw err;
    throw new AiError('Could not reach the AI service or BHYND. Check your internet connection and try again.');
  }
  const body = await res.json().catch(() => ({}));
  if (body.relayError) throw new AiError(body.relayError);
  if (!res.ok) throw new AiError('BHYND could not pass the request on. Try again in a moment.');
  return { status: body.status, json: body.json, text: body.text || '' };
}

/** Sends one request, directly or through the relay. { status, json, text }. */
async function send(config, request, relayPayload, outerSignal) {
  const t = withTimeout(outerSignal);
  try {
    if (!viaRelay.has(relayKey(config))) {
      try {
        return await direct(request, t.signal);
      } catch (err) {
        if (isAbort(err)) throw err;
        // The browser could not get an answer: blocked by the service (no CORS), or unreachable.
        if (config.local) {
          throw new AiError(`Could not reach ${config.label}. Make sure it is running, and that it allows this site (for Ollama, set OLLAMA_ORIGINS to include this address and restart it).`);
        }
        viaRelay.add(relayKey(config));
      }
    }
    return await relay(relayPayload, t.signal);
  } catch (err) {
    if (isAbort(err)) {
      if (t.timedOut()) throw new AiError('The AI took too long to answer (over 3 minutes). Try again, or pick a faster model.');
      throw new AiError('Stopped.', { aborted: true });
    }
    throw err;
  } finally {
    t.done();
  }
}

/** One answer: { text, stop }. Throws an AiError with a plain message. */
export async function sendChat(config, { system, messages, signal }) {
  const { protocol, baseUrl, key, model } = config;
  let res = await send(config, buildChatRequest({ protocol, baseUrl, key, model, system, messages }), { kind: 'chat', protocol, baseUrl, key, model, system, messages }, signal);
  // Older Claude models cap an answer lower: asked again with their own limit.
  if (protocol === 'anthropic' && res.status === 400 && /max_tokens/i.test(JSON.stringify(res.json || res.text))) {
    res = await send(config, buildChatRequest({ protocol, baseUrl, key, model, system, messages, maxTokens: 4096 }), { kind: 'chat', protocol, baseUrl, key, model, system, messages }, signal);
  }
  if (res.status < 200 || res.status >= 300) throw new AiError(friendlyAiError(res.status, res.json, res.text, { label: config.label }));
  const text = readChatResponse(protocol, res.json);
  return { text, stop: readStopReason(protocol, res.json) };
}

/** The models the key can use (names). Throws an AiError with a plain message. */
export async function listModels(config, { signal } = {}) {
  const { protocol, baseUrl, key } = config;
  const res = await send(config, buildModelsRequest({ protocol, baseUrl, key }), { kind: 'models', protocol, baseUrl, key }, signal);
  if (res.status < 200 || res.status >= 300) throw new AiError(friendlyAiError(res.status, res.json, res.text, { label: config.label }));
  const models = readModels(protocol, res.json);
  if (!models.length) throw new AiError(`${config.label} did not list any models for this key. Type the model's name instead.`);
  return models;
}
