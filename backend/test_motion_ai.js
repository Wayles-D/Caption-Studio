/**
 * BRING-YOUR-OWN AI (Motion Studio, Stage 5) — checked without a real key,
 * against fake AI services that answer exactly like the real ones:
 *   - the three formats (OpenAI-style, Anthropic, Gemini): the request each
 *     service expects (address, key header, body) and reading its answer;
 *   - the code read out of any kind of answer;
 *   - the brief: contract, rules, craft, reference, the person's scene;
 *   - the loop: broken code is sent back and fixed; no code is asked for again;
 *     it gives up cleanly; Stop stops;
 *   - the relay: sends the same request on, refuses private networks, odd
 *     requests and floods, and passes the service's errors back.
 */
import assert from 'assert';
import http from 'http';
import express from 'express';
import {
  PROVIDERS, buildChatRequest, buildModelsRequest, readChatResponse, readModels, readStopReason, friendlyAiError, checkBaseUrl
} from '../shared/motionStudio/ai/providers.js';
import { sceneSystemPrompt, sceneUserMessage, expressionSystemPrompt, expressionUserMessage, extractCode, describeParts } from '../shared/motionStudio/ai/prompt.js';
import { writeSceneWithAi, writeExpressionWithAi, checkRequest } from '../shared/motionStudio/ai/run.js';
import { runSceneScript, checkExpression } from '../shared/motionStudio/code.js';
import { MOTION_CODE_API } from '../shared/motionStudio/codeApi.js';
import { isPrivateAddress, checkRelayTarget } from './controllers/aiRelayController.js';
import aiRouter from './routes/aiRoute.js';

console.log('--- Motion AI: formats, brief, fix-it loop, relay ---');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const sys = 'SYSTEM'; const msgs = [{ role: 'user', content: 'hello' }];

// 1. The three formats.
{
  const o = buildChatRequest({ protocol: 'openai', baseUrl: 'https://api.openai.com/v1/', key: ' sk-1 ', model: 'm', system: sys, messages: msgs });
  const ob = JSON.parse(o.body);
  ok(o.url === 'https://api.openai.com/v1/chat/completions' && o.headers.authorization === 'Bearer sk-1', 'OpenAI-style: address and Bearer key (trimmed)');
  ok(ob.messages[0].role === 'system' && ob.messages[1].content === 'hello' && !('temperature' in ob), 'OpenAI-style: the brief first; no temperature (reasoning models refuse it)');
  ok(!('authorization' in buildChatRequest({ protocol: 'openai', baseUrl: 'http://localhost:11434/v1', key: '', model: 'm', system: sys, messages: msgs }).headers), 'a local model without a key gets no key header');
  const a = buildChatRequest({ protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', key: 'k', model: 'claude', system: sys, messages: msgs });
  const ab = JSON.parse(a.body);
  ok(a.url === 'https://api.anthropic.com/v1/messages' && a.headers['x-api-key'] === 'k' && a.headers['anthropic-version'] && a.headers['anthropic-dangerous-direct-browser-access'] === 'true', 'Anthropic: address, key, version, browser access');
  ok(ab.system === sys && ab.max_tokens > 1000 && ab.messages.length === 1, 'Anthropic: brief as system, room for long code');
  const g = buildChatRequest({ protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', key: 'g', model: 'models/gemini-x', system: sys, messages: [...msgs, { role: 'assistant', content: 'a' }] });
  const gb = JSON.parse(g.body);
  ok(g.url.endsWith('/v1beta/models/gemini-x:generateContent') && g.headers['x-goog-api-key'] === 'g' && !g.url.includes('key='), 'Gemini: address, key in a header (never in the address)');
  ok(gb.systemInstruction.parts[0].text === sys && gb.contents[1].role === 'model', 'Gemini: brief and roles');
  ok(readChatResponse('openai', { choices: [{ message: { content: 'x' } }] }) === 'x', 'reads an OpenAI-style answer');
  ok(readChatResponse('openai', { choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }] }) === 'a\nb', '…including one in pieces');
  ok(readChatResponse('anthropic', { content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: 'y' }] }) === 'y', 'reads an Anthropic answer (its thinking left out)');
  ok(readChatResponse('gemini', { candidates: [{ content: { parts: [{ text: 'plan', thought: true }, { text: 'z' }] } }] }) === 'z', 'reads a Gemini answer (its thoughts left out)');
  ok(readStopReason('anthropic', { stop_reason: 'max_tokens' }) === 'length' && readStopReason('openai', { choices: [{ finish_reason: 'length' }] }) === 'length', 'knows when an answer was cut off');
  ok(readModels('openai', { data: [{ id: 'b' }, { id: 'a' }, { id: 'a' }] }).join() === 'a,b', 'model lists: sorted, no repeats');
  ok(readModels('gemini', { models: [{ name: 'models/g1', supportedGenerationMethods: ['generateContent'] }, { name: 'models/emb', supportedGenerationMethods: ['embedContent'] }] }).join() === 'g1', 'Gemini models: only those that write');
  ok(buildModelsRequest({ protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', key: 'k' }).url.startsWith('https://api.anthropic.com/v1/models'), 'models list address');
  ok(/did not accept the key/.test(friendlyAiError(401, { error: { message: 'Incorrect API key' } }, '', { label: 'OpenAI' })) && /Incorrect API key/.test(friendlyAiError(401, { error: { message: 'Incorrect API key' } })), 'a refused key, in plain words with the service\'s own words');
  ok(/Load models/.test(friendlyAiError(404, {}, '')) && /credit/.test(friendlyAiError(402, {}, '')) && /Wait a minute/.test(friendlyAiError(429, {}, '')), 'wrong model, no credit, too many requests');
  ok(checkBaseUrl('https://x.ai/v1/').url === 'https://x.ai/v1' && checkBaseUrl('http://localhost:11434/v1').local, 'https addresses, and http on this computer');
  ok(!checkBaseUrl('http://example.com').ok && !checkBaseUrl('ftp://x').ok && !checkBaseUrl('nonsense').ok && !checkBaseUrl('https://u:p@x.com').ok, 'no plain http elsewhere, no odd schemes, no keys in the address');
  ok(PROVIDERS.length >= 12 && PROVIDERS.every((p) => ['openai', 'anthropic', 'gemini'].includes(p.protocol)), `${PROVIDERS.length} ready services, every one in a known format`);
}

// 2. Reading the code out of an answer.
{
  ok(extractCode('Here you go:\n```js\nshape({})\n```\nEnjoy!') === 'shape({})', 'a fenced block, with chatter around it');
  ok(extractCode('```javascript\nconst a = 1;\nshape({})\n```') === 'const a = 1;\nshape({})', '```javascript');
  ok(extractCode('<think>\n```js\nwrong()\n```\n</think>\n```js\nright()\n```') === 'right()', 'a model\'s visible thinking is ignored');
  ok(extractCode('```js\nsmall()\n```\n```js\nconst big = 1;\nshape({ x: big })\n```') === 'const big = 1;\nshape({ x: big })', 'several blocks: the full one (the longest)');
  ok(extractCode('```\nshape({})\n```') === 'shape({})', 'a fence without a language');
  ok(extractCode('```json\n{"a":1}\n```') === null, 'not a JSON block');
  ok(extractCode('```js\nshape({})\nshape({ x: 1 })') === 'shape({})\nshape({ x: 1 })', 'an answer cut off before the closing fence');
  ok(extractCode('shape({ x: 1 });') === 'shape({ x: 1 });', 'bare code');
  ok(extractCode('Sorry, I cannot help with that.') === null && extractCode('') === null && extractCode(null) === null, 'prose and nothing are no code');
}

// 3. The brief.
{
  const s = sceneSystemPrompt();
  ok(s.includes(MOTION_CODE_API.trim()), 'the brief carries the whole reference');
  ok(/exactly ONE fenced code block/.test(s) && /BEFORE YOU ANSWER, CHECK/.test(s) && /short comment that plans/.test(s), 'an exact answer format, a plan first, a self-check');
  ok(/y grows DOWN/.test(s) && /parent/.test(s) && /INTO that key/.test(s) && /matte/.test(s), 'the scene\'s exact rules');
  ok(/Stagger/.test(s) && /safe area/.test(s) && /Never use "linear" for a move/.test(s), 'motion-design craft');
  ok(/Example — /.test(s), 'worked examples');
  ok(s.length < 40000, `a brief any model can take (${s.length} characters)`);
  const u1 = sceneUserMessage({ request: 'dots', width: 1080, height: 1920, duration: 5 });
  ok(/portrait/.test(u1) && /width 1080, height 1920/.test(u1) && /5 seconds/.test(u1) && /from scratch/.test(u1), 'the person\'s scene: shape, size, length');
  const u2 = sceneUserMessage({ request: 'bigger', width: 1920, height: 1080, duration: 3, script: 'shape({})' });
  ok(/landscape/.test(u2) && /ITS CODE NOW/.test(u2) && /FULL new code/.test(u2) && u2.includes('shape({})'), 'a follow-up changes the code there is');
  const parts = describeParts({ nodes: [{ id: 'b', name: 'Ball', kind: 'shape', shape: { type: 'ellipse' }, fill: { color: '#FF0000' }, transform: { x: { k: [{ t: 0, v: 1 }, { t: 1, v: 2 }] }, y: 3 } }] });
  ok(/Ball \(shape ellipse #FF0000\), x animated 0s:1 → 1s:2, y 3/.test(parts), 'a hand-made scene is described part by part');
  ok(/exactly ONE fenced code block/.test(expressionSystemPrompt()), 'the brief for one setting has the same contract');
  const e = expressionUserMessage({ request: 'float', settingLabel: 'Up and down', path: 'transform.y', note: 'Pixels.', fits: 'number', current: 960, partName: 'Dot', otherParts: ['Ring'], duration: 4, width: 1080, height: 1920 });
  ok(/a number/.test(e) && /960/.test(e) && /"Ring"/.test(e), 'one setting: its kind, its value now, the parts it can read');
  ok(checkRequest('') && checkRequest('x'.repeat(5000)) && !checkRequest('make dots'), 'a description is required and not too long');
}

// 4. The loop, with a fake AI.
{
  const scripted = (answers) => {
    const seen = [];
    return { seen, send: async ({ system, messages }) => { seen.push({ system, messages: messages.map((m) => ({ ...m })) }); const next = answers.shift(); return typeof next === 'string' ? { text: next } : next; } };
  };
  const run = (code) => runSceneScript(code, { width: 1080, height: 1920, duration: 4 });
  let ai = scripted(['```js\nshape({ shape: circel(80) })\n```', '```js\n// fixed\nshape({ shape: circle(80), color: "#22C55E" })\n```']);
  let steps = [];
  let r = await writeSceneWithAi({ send: ai.send, request: 'a green dot', width: 1080, height: 1920, duration: 4, runScript: run, onProgress: (p) => steps.push(p.step) });
  ok(r.ok && r.attempts === 2 && r.result.count === 1, 'broken code is sent back and the AI fixes it');
  ok(/"circel" is not something the code knows/.test(ai.seen[1].messages[2].content) && ai.seen[1].messages[1].role === 'assistant', 'the AI sees its own code and the exact problem');
  ok(steps.join() === 'writing,trying,fixing,trying', 'progress: writing, trying, fixing, trying');
  ai = scripted(['I would love to help! Here is the idea…', '```js\nshape({})\n```']);
  r = await writeSceneWithAi({ send: ai.send, request: 'x', width: 1080, height: 1920, duration: 4, runScript: run });
  ok(r.ok && /no code block/.test(ai.seen[1].messages[2].content), 'an answer without code is asked again');
  ai = scripted(['```js\nnope()\n```', '```js\nnope()\n```', '```js\nnope()\n```', '```js\nshape({})\n```']);
  r = await writeSceneWithAi({ send: ai.send, request: 'x', width: 1080, height: 1920, duration: 4, runScript: run });
  ok(!r.ok && /after 3 tries/.test(r.error) && /"nope"/.test(r.error) && ai.seen.length === 3, 'it gives up after 3 tries, saying why');
  ai = scripted([{ text: '```js\nshape({ x: 1', stop: 'length' }, { text: '```js\nshape({ x: 1', stop: 'length' }, { text: '```js\nshape({ x: 1', stop: 'length' }]);
  r = await writeSceneWithAi({ send: ai.send, request: 'x', width: 1080, height: 1920, duration: 4, runScript: run });
  ok(!r.ok && /cut off/.test(r.error), 'an answer cut off is named as such');
  const stopNow = new AbortController(); stopNow.abort();
  r = await writeSceneWithAi({ send: scripted([]).send, request: 'x', width: 1080, height: 1920, duration: 4, runScript: run, signal: stopNow.signal });
  ok(!r.ok && r.aborted, 'Stop stops before anything is sent');
  ai = scripted(['```js\n"up"\n```', '```js\nvalue + sin(time * 4) * 30\n```']);
  r = await writeExpressionWithAi({ send: ai.send, request: 'bob', context: { settingLabel: 'Up and down', path: 'transform.y', fits: 'number', current: 500, partName: 'Dot', duration: 4, width: 1080, height: 1920 }, check: (code) => checkExpression(code, { value: 500, path: 'transform.y', nodeId: 'dot' }) });
  ok(r.ok && r.attempts === 2 && /not a number/.test(ai.seen[1].messages[2].content), 'code on one setting: a wrong kind of answer is sent back and fixed');
}

// 5. The relay.
{
  ok(isPrivateAddress('10.1.2.3') && isPrivateAddress('192.168.0.1') && isPrivateAddress('172.20.0.1') && isPrivateAddress('127.0.0.1') && isPrivateAddress('169.254.169.254') && isPrivateAddress('100.64.0.1'), 'private IPv4 networks (cloud metadata included)');
  ok(isPrivateAddress('::1') && isPrivateAddress('fd00::1') && isPrivateAddress('fe80::1') && isPrivateAddress('::ffff:10.0.0.1'), 'private IPv6 networks');
  ok(!isPrivateAddress('8.8.8.8') && !isPrivateAddress('2606:4700::1111'), 'public addresses pass');
  ok(!(await checkRelayTarget('https://10.0.0.5/v1')).ok && !(await checkRelayTarget('https://[fd00::1]/v1')).ok, 'the relay refuses private addresses');
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  ok(!(await checkRelayTarget('http://localhost:11434/v1')).ok, 'in production it will not reach into its own computer');
  process.env.NODE_ENV = env;

  // Fake services (one for each format) and the relay, on this computer.
  const received = [];
  const fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      received.push({ url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null });
      res.setHeader('content-type', 'application/json');
      if (req.headers.authorization === 'Bearer bad') { res.statusCode = 401; res.end(JSON.stringify({ error: { message: 'Incorrect API key provided' } })); return; }
      if (req.url === '/redirect/chat/completions') { res.statusCode = 302; res.setHeader('location', 'http://169.254.169.254/'); res.end(); return; }
      if (req.url.endsWith('/chat/completions')) { res.end(JSON.stringify({ choices: [{ message: { content: '```js\nshape({ shape: circle(90), color: "#22C55E" })\n```' }, finish_reason: 'stop' }] })); return; }
      if (req.url.endsWith('/v1/messages')) { res.end(JSON.stringify({ content: [{ type: 'text', text: '```js\ntext({ text: "Hi" })\n```' }], stop_reason: 'end_turn' })); return; }
      if (req.url.includes(':generateContent')) { res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: '```js\ngroup({})\n```' }] } }] })); return; }
      if (req.url.endsWith('/models')) { res.end(JSON.stringify({ data: [{ id: 'fake-1' }, { id: 'fake-2' }] })); return; }
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const fakeBase = `http://localhost:${fake.address().port}`;
  const app = express(); app.use(express.json({ limit: '20mb' })); app.use('/api/ai', aiRouter);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const relay = (body) => fetch(`http://127.0.0.1:${server.address().port}/api/ai/relay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (res) => ({ http: res.status, ...(await res.json()) }));

  let r = await relay({ kind: 'chat', protocol: 'openai', baseUrl: `${fakeBase}/v1`, key: 'sk-test', model: 'fake-1', system: 'S', messages: msgs });
  ok(r.status === 200 && readChatResponse('openai', r.json).includes('circle(90)'), 'relay: an OpenAI-style answer comes back');
  const last = received[received.length - 1];
  ok(last.url === '/v1/chat/completions' && last.headers.authorization === 'Bearer sk-test' && last.body.model === 'fake-1' && last.body.messages[0].content === 'S', 'relay: the service got exactly the request the browser would send');
  r = await relay({ kind: 'chat', protocol: 'anthropic', baseUrl: fakeBase, key: 'ak', model: 'c', system: 'S', messages: msgs });
  ok(readChatResponse('anthropic', r.json).includes('text(') && received[received.length - 1].headers['x-api-key'] === 'ak', 'relay: Anthropic');
  r = await relay({ kind: 'chat', protocol: 'gemini', baseUrl: fakeBase, key: 'gk', model: 'g', system: 'S', messages: msgs });
  ok(readChatResponse('gemini', r.json).includes('group(') && received[received.length - 1].headers['x-goog-api-key'] === 'gk', 'relay: Gemini');
  r = await relay({ kind: 'models', protocol: 'openai', baseUrl: `${fakeBase}/v1`, key: 'sk' });
  ok(readModels('openai', r.json).join() === 'fake-1,fake-2', 'relay: the models list');
  r = await relay({ kind: 'chat', protocol: 'openai', baseUrl: `${fakeBase}/v1`, key: 'bad', model: 'm', system: 'S', messages: msgs });
  ok(r.status === 401 && /did not accept the key/.test(friendlyAiError(r.status, r.json, r.text)), 'relay: the service\'s refusal comes back to be said plainly');
  r = await relay({ kind: 'chat', protocol: 'openai', baseUrl: `${fakeBase}/redirect`, key: 'k', model: 'm', system: 'S', messages: msgs });
  ok(r.http === 502 && /somewhere else/.test(r.relayError), 'relay: redirects are not followed');
  r = await relay({ kind: 'chat', protocol: 'smtp', baseUrl: `${fakeBase}/v1`, key: 'k', model: 'm', system: 'S', messages: msgs });
  ok(r.http === 400 && r.relayError, 'relay: unknown formats are refused');
  r = await relay({ kind: 'chat', protocol: 'openai', baseUrl: 'https://10.0.0.8/v1', key: 'k', model: 'm', system: 'S', messages: msgs });
  ok(r.http === 400 && /private network/.test(r.relayError), 'relay: private networks are refused');
  r = await relay({ kind: 'chat', protocol: 'openai', baseUrl: `${fakeBase}/v1`, key: 'k', model: 'm', system: 'S', messages: [{ role: 'system', content: 'x' }] });
  ok(r.http === 400, 'relay: odd messages are refused');
  r = await relay({ kind: 'chat', protocol: 'openai', baseUrl: `${fakeBase}/v1`, key: 'k', model: 'm', system: 'x'.repeat(500000), messages: msgs });
  ok(r.http === 413, 'relay: oversized requests are refused');

  // The whole chain: the loop, through the relay, to a fake service, code tried in the sandbox.
  const send = async ({ system, messages }) => {
    const res = await relay({ kind: 'chat', protocol: 'openai', baseUrl: `${fakeBase}/v1`, key: 'sk', model: 'fake-1', system, messages });
    return { text: readChatResponse('openai', res.json) };
  };
  const whole = await writeSceneWithAi({ send, request: 'a green dot', width: 1080, height: 1920, duration: 3, runScript: (code) => runSceneScript(code, { width: 1080, height: 1920, duration: 3 }) });
  ok(whole.ok && whole.result.scene.nodes[0].fill.color === '#22C55E', 'end to end: described, written, relayed, tried, built');

  let limited = 0;
  for (let i = 0; i < 45; i++) { const x = await relay({ kind: 'models', protocol: 'openai', baseUrl: `${fakeBase}/v1`, key: 'k' }); if (x.http === 429) limited++; }
  ok(limited > 0, 'relay: a flood of requests is slowed down');
  server.close(); fake.close();
}

console.log(`\n✓ Motion AI: ${checks} checks passed`);
