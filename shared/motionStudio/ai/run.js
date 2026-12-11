/**
 * ASKING AN AI FOR MOTION CODE (Motion Studio, Stage 5) — the loop around one
 * request: brief the model (./prompt.js), read the code out of its answer,
 * TRY it in the sandbox (../code.js), and when it fails send the error back
 * so the model fixes its own code — up to `maxRepairs` times. Only code that
 * ran is ever handed back. The transport is passed in (`send`), so the same
 * loop runs in the browser, through the relay, and in the tests.
 *
 *   send({ system, messages, signal }) → Promise<{ text, stop }>
 */
import {
  sceneSystemPrompt, sceneUserMessage, repairMessage, NO_CODE_MESSAGE, extractCode,
  expressionSystemPrompt, expressionUserMessage
} from './prompt.js';

export const MAX_REQUEST_LENGTH = 4000;
const DEFAULT_REPAIRS = 2;

const cutOff = 'The AI\'s answer was cut off before the code ended. Try a shorter description, or a model that writes longer answers.';

async function loop({ send, system, first, tryCode, maxRepairs, signal, onProgress }) {
  const messages = [{ role: 'user', content: first }];
  let lastError = null;
  for (let attempt = 0; attempt <= maxRepairs; attempt++) {
    if (signal?.aborted) return { ok: false, error: 'Stopped.', aborted: true };
    onProgress?.({ step: attempt === 0 ? 'writing' : 'fixing', attempt });
    const answer = await send({ system, messages, signal });
    const code = extractCode(answer?.text);
    messages.push({ role: 'assistant', content: answer?.text || '(no answer)' });
    if (!code) {
      lastError = answer?.stop === 'length' ? cutOff : answer?.stop === 'safety' ? 'The AI service refused this request.' : 'The AI answered without any code.';
      if (answer?.stop === 'safety') break;
      messages.push({ role: 'user', content: NO_CODE_MESSAGE });
      continue;
    }
    onProgress?.({ step: 'trying', attempt });
    const result = await tryCode(code);
    if (result.ok) return { ok: true, code, result, attempts: attempt + 1 };
    lastError = answer?.stop === 'length' ? cutOff : result.error;
    messages.push({ role: 'user', content: repairMessage({ error: result.error, logs: result.logs || [] }) });
  }
  return { ok: false, error: `The AI could not get working code after ${maxRepairs + 1} tries. Last problem: ${lastError}`, lastError };
}

/**
 * A whole motion from a description (or a change to the one there is).
 * runScript(code) → { ok, error, logs, ... } (the sandbox; nothing is changed yet).
 */
export function writeSceneWithAi({ send, request, width, height, duration, script = '', scene = null, runScript, maxRepairs = DEFAULT_REPAIRS, signal, onProgress }) {
  return loop({
    send,
    system: sceneSystemPrompt(),
    first: sceneUserMessage({ request, width, height, duration, script, scene }),
    tryCode: runScript,
    maxRepairs,
    signal,
    onProgress
  });
}

/**
 * The code on one setting. check(code) → { ok, error } (tried on the part,
 * at the playhead).
 */
export function writeExpressionWithAi({ send, request, context, check, maxRepairs = DEFAULT_REPAIRS, signal, onProgress }) {
  return loop({
    send,
    system: expressionSystemPrompt(),
    first: expressionUserMessage({ request, ...context }),
    tryCode: check,
    maxRepairs,
    signal,
    onProgress
  });
}

/** A description is required and has a sensible length. Plain-language error, or null. */
export function checkRequest(text) {
  const s = String(text || '').trim();
  if (!s) return 'Describe what you want first.';
  if (s.length < 3) return 'Say a little more about what you want.';
  if (s.length > MAX_REQUEST_LENGTH) return `Keep the description under ${MAX_REQUEST_LENGTH.toLocaleString()} characters.`;
  return null;
}
