// A stand-in for the account service (Supabase Auth's REST answers), in memory:
// sign-up with a confirming email, passwords, renewing, Google, reset links.
// `mail` holds the links that would have been emailed.
import http from 'http';

export async function startAccountServer({ port = 0, confirm = true, google = true } = {}) {
  const people = new Map(); const tokens = new Map(); const mail = []; const seen = []; let n = 0;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const pub = (p) => ({ id: p.id, aud: 'authenticated', role: 'authenticated', email: p.email, created_at: '2026-12-31T00:00:00Z', app_metadata: { provider: p.provider, ...(p.plan ? { plan: p.plan } : {}) }, user_metadata: { full_name: p.name }, identities: [{ id: p.id, provider: p.provider }] });
  const session = (p) => { n += 1; const at = Math.floor(Date.now() / 1000); const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: p.id, exp: at + 3600, n })}.${b64({ n })}`; tokens.set(access_token, p); tokens.set(`r${n}`, p); return { access_token, token_type: 'bearer', expires_in: 3600, expires_at: at + 3600, refresh_token: `r${n}`, user: pub(p) }; };
  const link = (p, type, to) => { const s = session(p); return `${to}#access_token=${s.access_token}&expires_at=${s.expires_at}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer&type=${type}`; };
  const add = (p) => { n += 1; const person = { id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, provider: 'email', ...p }; people.set(person.email, person); return person; };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x'); let raw = '';
    req.on('data', (d) => { raw += d; }); req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {}; const path = url.pathname.replace('/auth/v1', ''); const to = url.searchParams.get('redirect_to') || 'http://localhost:5174/';
      seen.push(`${req.method} ${path}`);
      const say = (status, o) => { res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*', 'x-supabase-api-version': '2024-01-01' }); res.end(o == null ? '' : JSON.stringify(o)); };
      const no = (status, code) => say(status, { code, message: code });
      if (req.method === 'OPTIONS') return say(200, {});
      const who = tokens.get((req.headers.authorization || '').replace(/^Bearer /, '')); const p = people.get(body.email);
      if (path === '/settings') return say(200, { external: { google, email: true } });
      if (path === '/signup') {
        if (p) return confirm ? say(200, { ...pub(p), id: 'made-up', identities: [] }) : no(422, 'user_already_exists');
        const made = add({ email: body.email, password: body.password, name: body.data?.full_name, ready: !confirm });
        if (!confirm) return say(200, session(made));
        mail.push({ to: body.email, type: 'signup', link: link(made, 'signup', to) }); return say(200, pub(made));
      }
      if (path === '/token' && url.searchParams.get('grant_type') === 'password') return !p || p.password !== body.password ? no(400, 'invalid_credentials') : !p.ready ? no(400, 'email_not_confirmed') : say(200, session(p));
      if (path === '/token') { const back = tokens.get(body.refresh_token); return back ? say(200, session(back)) : no(400, 'refresh_token_not_found'); }
      if (path === '/recover') { if (p) mail.push({ to: body.email, type: 'recovery', link: link(p, 'recovery', to) }); return say(200, {}); }
      if (path === '/resend') { if (p) mail.push({ to: body.email, type: 'signup', link: link(p, 'signup', to) }); return say(200, {}); }
      if (path === '/authorize') { const g = people.get('google@example.com') || add({ email: 'google@example.com', name: 'Gina Google', provider: 'google', ready: true }); res.writeHead(302, { location: link(g, 'magiclink', to) }); return res.end(); }
      if (path === '/logout') return say(204, null);
      if (path === '/user') { if (!who) return no(403, 'bad_jwt'); who.ready = true; if (req.method === 'PUT') { if (body.password === who.password) return no(422, 'same_password'); who.password = body.password; } return say(200, pub(who)); }
      return no(404, 'not_found');
    });
  });
  await new Promise((r) => { server.listen(port, '127.0.0.1', r); });
  return { url: `http://127.0.0.1:${server.address().port}`, port: server.address().port, mail, seen, people, tokens, session, add, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}
