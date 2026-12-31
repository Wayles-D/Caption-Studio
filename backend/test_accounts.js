/** WHO IS ASKING (V2.9.140): utils/requireAccount.js, against a stand-in account service. */
import assert from 'assert';
import http from 'http';
import { requireAccount, accountOf } from './utils/requireAccount.js';

let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks += 1; };
let asked = 0; let mood = 'well'; const GOOD = 'g'.repeat(40);
const service = http.createServer((q, r) => { asked += 1; const good = q.headers.authorization === `Bearer ${GOOD}` && q.headers.apikey === 'public'; if (mood === 'down') { r.writeHead(500); r.end(); return; } r.writeHead(good ? 200 : 403, { 'content-type': 'application/json' }); r.end(JSON.stringify(good ? { id: 'u1', email: 'a@b.c', app_metadata: { plan: 'Pro' }, user_metadata: { plan: 'Free' } } : {})); });
await new Promise((r) => { service.listen(0, '127.0.0.1', r); });
const ask = async (method, path, token) => { const req = { method, path, headers: token ? { authorization: `Bearer ${token}` } : {} }; let out = null; const res = { status(s) { out = { status: s }; return this; }, json(b) { out.body = b; return this; } }; await requireAccount(req, res, () => { out = { status: 'in', account: req.account }; }); return out; };

ok((await ask('POST', '/upload/transcribe')).status === 'in' && asked === 0, 'without accounts set up the server is open, as before');
Object.assign(process.env, { SUPABASE_URL: `http://127.0.0.1:${service.address().port}/`, SUPABASE_KEY: 'public' });
const none = await ask('POST', '/upload/transcribe'); ok(none.status === 401 && none.body.code === 'sign_in' && asked === 0, 'nobody: told to log in, and nothing asked');
ok((await ask('POST', '/upload/transcribe', 'x'.repeat(40))).status === 401, 'a made-up proof');
const [one, two] = await Promise.all([ask('POST', '/upload', GOOD), ask('POST', '/ai/describe', GOOD)]);
ok(one.status === 'in' && two.status === 'in' && one.account.id === 'u1' && asked === 2, 'a good one, asked about once for many requests');
ok(one.account.plan === 'Pro', 'the plan is the one our side set, not one the person can write');
for (const p of ['/upload/cleanup', '/upload/cancel/abc', '/upload/join/abc/stop']) ok((await ask('POST', p)).status === 'in', `${p} works as a page closes`);
ok((await ask('GET', '/upload/image/x')).status === 'in' && (await ask('OPTIONS', '/upload')).status === 'in', 'pictures and videos on the page still load');
for (const p of ['/upload/join', '/upload/regenerate', '/upload/cover', '/ai/relay', '/sounds/choose', '/upload/transcribe/cleanup', '/upload/join/a/stop/x']) ok((await ask('POST', p)).status === 401, `${p} needs an account`);
mood = 'down';
ok((await ask('POST', '/upload', GOOD)).status === 'in', 'someone just checked is not stopped when the service is down');
ok((await ask('POST', '/upload', 'y'.repeat(40))).status === 503, 'someone new is asked to try again, not to log in');
mood = 'well'; const before = asked; await accountOf(GOOD, Date.now() + 6 * 60 * 1000); ok(asked === before + 1, 'checked again after a few minutes');
service.close();
console.log(`test_accounts: ${checks} checks passed`);
process.exit(0);
