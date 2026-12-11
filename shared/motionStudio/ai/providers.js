/**
 * ANY AI, YOUR KEY (Motion Studio, Stage 5) — how BHYND talks to an AI
 * service the person brings. Almost every service speaks one of three
 * formats, so three adapters reach nearly all of them:
 *
 *   'openai'     OpenAI's chat format, which most services copy: OpenAI,
 *                OpenRouter (hundreds of models), Groq, Mistral, DeepSeek, xAI,
 *                Together, Fireworks, and models on the person's own computer
 *                (Ollama, LM Studio). Any other service that speaks it: "Custom".
 *   'anthropic'  Anthropic's Messages format (Claude).
 *   'gemini'     Google's Gemini format.
 *
 * Pure: builds the request ({ url, headers, body }) and reads the answer.
 * The browser sends it directly; when a service does not allow that, BHYND's
 * relay (backend/controllers/aiRelayController.js) sends the very same
 * request — built by this same file — from the server.
 */

export const PROVIDERS = [
  { id: 'openai', label: 'OpenAI', protocol: 'openai', baseUrl: 'https://api.openai.com/v1', keyHint: 'Starts with sk-' },
  { id: 'anthropic', label: 'Anthropic (Claude)', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', keyHint: 'Starts with sk-ant-' },
  { id: 'gemini', label: 'Google Gemini', protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', keyHint: 'From Google AI Studio' },
  { id: 'openrouter', label: 'OpenRouter (many models)', protocol: 'openai', baseUrl: 'https://openrouter.ai/api/v1', keyHint: 'Starts with sk-or-' },
  { id: 'groq', label: 'Groq', protocol: 'openai', baseUrl: 'https://api.groq.com/openai/v1', keyHint: 'Starts with gsk_' },
  { id: 'mistral', label: 'Mistral', protocol: 'openai', baseUrl: 'https://api.mistral.ai/v1', keyHint: '' },
  { id: 'deepseek', label: 'DeepSeek', protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', keyHint: 'Starts with sk-' },
  { id: 'xai', label: 'xAI (Grok)', protocol: 'openai', baseUrl: 'https://api.x.ai/v1', keyHint: 'Starts with xai-' },
  { id: 'together', label: 'Together AI', protocol: 'openai', baseUrl: 'https://api.together.xyz/v1', keyHint: '' },
  { id: 'fireworks', label: 'Fireworks AI', protocol: 'openai', baseUrl: 'https://api.fireworks.ai/inference/v1', keyHint: '' },
  { id: 'ollama', label: 'On this computer (Ollama)', protocol: 'openai', baseUrl: 'http://localhost:11434/v1', keyOptional: true, local: true, keyHint: 'Not needed' },
  { id: 'lmstudio', label: 'On this computer (LM Studio)', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', keyOptional: true, local: true, keyHint: 'Not needed' },
  { id: 'custom', label: 'Another service (OpenAI-style)', protocol: 'openai', baseUrl: '', custom: true, keyOptional: true, keyHint: 'If the service needs one' }
];
export const PROTOCOLS = ['openai', 'anthropic', 'gemini'];
export const providerById = (id) => PROVIDERS.find((p) => p.id === id) || null;

/** How long an answer may take (long code from a slow model is normal). */
export const AI_TIMEOUT_MS = 180000;
const ANTHROPIC_MAX_TOKENS = 16000;

const trimSlash = (s) => String(s || '').trim().replace(/\/+$/, '');

/** Whether a base address is one BHYND will send a key to: https, or http on this computer. */
export function checkBaseUrl(raw) {
  const text = trimSlash(raw);
  if (!text) return { ok: false, error: 'Enter the service\'s address, like https://api.example.com/v1.' };
  let url;
  try { url = new URL(text); } catch { return { ok: false, error: 'That address is not complete. It should start with https://' }; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    return { ok: false, error: 'The address must start with https:// (http:// only works for a model on this computer).' };
  }
  if (url.username || url.password) return { ok: false, error: 'Leave the key out of the address; put it in the key box.' };
  return { ok: true, url: text, local };
}

/**
 * The request for one answer. messages: [{ role: 'user' | 'assistant', content }].
 * { url, method, headers, body } (body is a string).
 */
export function buildChatRequest({ protocol, baseUrl, key, model, system, messages, maxTokens }) {
  const base = trimSlash(baseUrl);
  const k = String(key || '').trim();
  if (protocol === 'anthropic') {
    return {
      url: `${base}/v1/messages`,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': k,
        'anthropic-version': '2023-06-01',
        // Anthropic answers a browser only when it is told the page knows the key is the person's own.
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({ model, max_tokens: maxTokens || ANTHROPIC_MAX_TOKENS, system, messages })
    };
  }
  if (protocol === 'gemini') {
    return {
      url: `${base}/v1beta/models/${encodeURIComponent(String(model).replace(/^models\//, ''))}:generateContent`,
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': k },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }))
      })
    };
  }
  // OpenAI's format. No temperature or token limit: reasoning models refuse them, and every service has a sensible default.
  return {
    url: `${base}/chat/completions`,
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(k ? { authorization: `Bearer ${k}` } : {}), ...(base.includes('openrouter.ai') ? { 'x-title': 'BHYND Motion Studio' } : {}) },
    body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, ...messages] })
  };
}

/** The request listing the models a key can use. */
export function buildModelsRequest({ protocol, baseUrl, key }) {
  const base = trimSlash(baseUrl);
  const k = String(key || '').trim();
  if (protocol === 'anthropic') {
    return { url: `${base}/v1/models?limit=100`, method: 'GET', headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } };
  }
  if (protocol === 'gemini') return { url: `${base}/v1beta/models?pageSize=200`, method: 'GET', headers: { 'x-goog-api-key': k } };
  return { url: `${base}/models`, method: 'GET', headers: k ? { authorization: `Bearer ${k}` } : {} };
}

/** The text of an answer (several text pieces joined), or null when there is none. */
export function readChatResponse(protocol, json) {
  if (!json || typeof json !== 'object') return null;
  if (protocol === 'anthropic') {
    const text = (json.content || []).filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
    return text || null;
  }
  if (protocol === 'gemini') {
    const parts = json.candidates?.[0]?.content?.parts || [];
    const text = parts.filter((p) => typeof p?.text === 'string' && !p.thought).map((p) => p.text).join('\n');
    return text || null;
  }
  const content = json.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content || null;
  if (Array.isArray(content)) return content.map((c) => (typeof c === 'string' ? c : c?.text || '')).join('\n') || null;
  return null;
}

/** Why an answer stopped early, when it did (so a cut-off answer is said plainly). */
export function readStopReason(protocol, json) {
  if (protocol === 'anthropic') return json?.stop_reason === 'max_tokens' ? 'length' : null;
  if (protocol === 'gemini') return json?.candidates?.[0]?.finishReason === 'MAX_TOKENS' ? 'length' : json?.candidates?.[0]?.finishReason === 'SAFETY' ? 'safety' : null;
  return json?.choices?.[0]?.finish_reason === 'length' ? 'length' : null;
}

/** The model names in a models list, sorted. */
export function readModels(protocol, json) {
  let names = [];
  if (protocol === 'gemini') {
    names = (json?.models || [])
      .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''));
  } else {
    names = (json?.data || json?.models || []).map((m) => (typeof m === 'string' ? m : m?.id || m?.name)).filter(Boolean);
  }
  return [...new Set(names.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** The service's own message from an error answer (several shapes), shortened. */
function serviceMessage(json, text) {
  const m = json?.error?.message || json?.error?.error?.message || (typeof json?.error === 'string' ? json.error : null) || json?.message || json?.detail || '';
  const s = String(m || text || '').replace(/\s+/g, ' ').trim();
  return s.length > 220 ? `${s.slice(0, 217)}…` : s;
}

/** A failed answer, in words a person can act on (the service's own words added when useful). */
export function friendlyAiError(status, json, text, { label = 'The AI service' } = {}) {
  const said = serviceMessage(json, text);
  const add = said ? ` (${label} said: "${said}")` : '';
  if (status === 401 || status === 403) return `${label} did not accept the key. Check it was copied in full and is still active.${add}`;
  if (status === 404) return `${label} does not know that model, or the address is wrong. Press "Load models" to pick one this key can use.${add}`;
  if (status === 402) return `${label} says the account has no credit left. Add credit on their website, then try again.${add}`;
  if (status === 429) return `${label} is limiting requests (too many, or the plan's limit was reached). Wait a minute and try again.${add}`;
  if (status === 400 || status === 422) return `${label} could not use the request.${add || ' Check the model name.'}`;
  if (status === 413) return 'The request was too long for this model. Shorten the description, or pick a model that takes longer requests.';
  if (status >= 500) return `${label} had a problem on its side. Try again in a moment.${add}`;
  return `${label} answered with an error (${status}).${add}`;
}
