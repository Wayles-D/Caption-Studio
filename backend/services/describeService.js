import { planSystemPrompt, planUserMessage, planRepairMessage, readPlan } from '../../shared/motionStudio/ai/plan.js';
import { supportsReasoningEffort, parseRetryAfterMs } from './keywordAnalysisService.js';

/**
 * DESCRIBE IT (V2.9.86) — one motion from a person's own words, on BHYND's
 * own AI account (Groq), so nobody needs a key.
 *
 * The same account transcribes and analyses every upload, and its plan has a
 * small allowance per minute and per day. So: the answer is a short plan, not
 * code (shared/motionStudio/ai/plan.js); each person and the whole app have a
 * daily number of these; and when the service says "wait", a short wait is
 * taken here and a long one is told to the person.
 *
 * Settings (all optional but a key and a model, which captions already use):
 *   DESCRIBE_API_KEY            its own Groq key; else WHISPER_API_KEY
 *   DESCRIBE_MODEL              its own model;    else CAPTION_ANALYSIS_MODEL
 *   DESCRIBE_DAILY_PER_PERSON   10
 *   DESCRIBE_DAILY_TOTAL        40
 */
const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const TIMEOUT_MS = 40000;
const LONGEST_WAIT_MS = 12000;
const MAX_ANSWER_TOKENS = 2000; // counted against the minute's allowance before it is written

const setting = () => ({ key: process.env.DESCRIBE_API_KEY || process.env.WHISPER_API_KEY || '', model: process.env.DESCRIBE_MODEL || process.env.CAPTION_ANALYSIS_MODEL || '' });
const whole = (v, fallback) => (v !== undefined && v !== '' && Number.isInteger(Number(v)) && Number(v) >= 0 ? Number(v) : fallback);
const limits = () => ({ person: whole(process.env.DESCRIBE_DAILY_PER_PERSON, 10), total: whole(process.env.DESCRIBE_DAILY_TOTAL, 40) });

export const describeConfigured = () => { const s = setting(); return !!(s.key && s.model); };

// --- How many are left today -----------------------------------------------------------------

/** Counts by day (UTC), in memory: one server, and a restart starts the day again. */
const used = { day: '', total: 0, people: new Map() };
function today(now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (used.day !== day) { used.day = day; used.total = 0; used.people.clear(); }
  return used;
}
export function describeLeft(person, now) {
  const u = today(now); const l = limits();
  return Math.max(0, Math.min(l.person - (u.people.get(person) || 0), l.total - u.total));
}
/** Why there are none left: the person's own, or everyone's. */
const spentBy = (person) => (limits().person - (today().people.get(person) || 0) <= 0 ? 'person' : 'total');
function count(person, by) {
  const u = today();
  u.total = Math.max(0, u.total + by);
  u.people.set(person, Math.max(0, (u.people.get(person) || 0) + by));
}
export const resetDescribeCounts = () => { used.day = ''; };

// --- Asking ----------------------------------------------------------------------------------

export class DescribeError extends Error {
  constructor(code, message, status = 502) { super(message); this.code = code; this.status = status; }
}
const pause = (ms, signal) => new Promise((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(new DescribeError('stopped', 'Stopped.', 499)); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

async function askOnce({ key, model }, messages, signal, jsonMode) {
  const controller = new AbortController();
  let slow = false;
  const timer = setTimeout(() => { slow = true; controller.abort(); }, TIMEOUT_MS);
  const stop = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const res = await fetch(GROQ_CHAT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model, messages, temperature: 0.4, max_completion_tokens: MAX_ANSWER_TOKENS,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        ...(supportsReasoningEffort(model) ? { reasoning_effort: 'low' } : {})
      }),
      signal: controller.signal
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* an error page */ }
    return { status: res.status, json, text, retryAfterMs: res.status === 429 ? parseRetryAfterMs(res, text) : 0 };
  } catch (err) {
    if (signal?.aborted) throw new DescribeError('stopped', 'Stopped.', 499);
    if (slow) throw new DescribeError('slow', 'That took too long. Try again.', 504);
    console.warn(`[Describe] Could not reach the AI: ${err.message}`);
    throw new DescribeError('unreachable', 'Could not reach the AI just now. Try again in a moment.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

/** One answer's text, with the short waits and the one fallback a service may ask for. */
async function ask(config, messages, signal) {
  let waited = false; let jsonMode = true;
  for (;;) {
    const r = await askOnce(config, messages, signal, jsonMode);
    if (r.status === 200) return r.json?.choices?.[0]?.message?.content || '';
    if (r.status === 429) {
      const wait = r.retryAfterMs || 5000;
      if (!waited && wait <= LONGEST_WAIT_MS) { waited = true; await pause(wait + 250, signal); continue; }
      const s = Math.ceil(wait / 1000);
      throw new DescribeError('busy', s <= 90 ? `Lots of people are using this right now. Try again in ${s} seconds.` : 'This is very busy right now. Try again later, or pick something ready-made below.', 429);
    }
    // The answer was no JSON, or the model has no JSON mode: asked once more without it, and read as text.
    if (r.status === 400 && jsonMode && /json/i.test(r.text)) { jsonMode = false; continue; }
    console.warn(`[Describe] The AI answered ${r.status}: ${r.text.slice(0, 300)}`);
    if (r.status === 401 || r.status === 403 || r.status === 404) throw new DescribeError('not_configured', 'Describe it is not set up right now. Pick something ready-made below.', 503);
    throw new DescribeError('failed', 'The AI had a problem. Try again in a moment.');
  }
}

/**
 * The plan for a request: { plan, left }. Throws a DescribeError with words
 * for the person. Only one that worked is counted.
 */
export async function describeMotion({ person, request, width, height, pictures, room, plan, signal }) {
  const config = setting();
  if (!describeConfigured()) throw new DescribeError('not_configured', 'Describe it is not set up on this server yet.', 503);
  if (describeLeft(person) <= 0) {
    throw new DescribeError('used_up', spentBy(person) === 'person'
      ? 'You have used all of today\'s. You get more tomorrow, or use your own AI key in Motion Studio.'
      : 'Everyone\'s free ones for today are used up. There are more tomorrow, or use your own AI key in Motion Studio.', 429);
  }
  // Taken before asking, so many at once cannot slip past the limit; given back if it fails.
  count(person, 1);
  try {
    const messages = [{ role: 'system', content: planSystemPrompt({ pictures: pictures > 0 }) }, { role: 'user', content: planUserMessage({ request, width, height, pictures: Array.from({ length: pictures }), room, plan }) }];
    let answer = await ask(config, messages, signal);
    let read = readPlan(answer);
    if (!read.plan) {
      console.warn(`[Describe] Answer not usable: ${read.error}`);
      answer = await ask(config, [...messages, { role: 'assistant', content: answer.slice(0, 4000) || '(nothing)' }, { role: 'user', content: planRepairMessage(read.error) }], signal);
      read = readPlan(answer);
    }
    if (!read.plan) throw new DescribeError('no_plan', 'The AI did not come up with anything that works. Say it another way and try again.', 422);
    return { plan: read.plan, left: describeLeft(person) };
  } catch (err) {
    count(person, -1);
    throw err;
  }
}
