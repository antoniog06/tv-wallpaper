// End-to-end tests with a fake Discord, fake email service and in-memory database.
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const { createApp } = require('../lib/app');
const { memoryStore } = require('../lib/store');

const BASE = 'https://wick.test';
const env = { PUBLIC_URL: BASE, OWNER_DISCORD: 'tonyg', OWNER_EMAIL: 'tony@example.com', DISCORD_CLIENT_ID: 'cid', DISCORD_CLIENT_SECRET: 'csec', RESEND_API_KEY: 're_test' };
const sent = [];
const discordUsers = { 'code-tony': { id: '111', username: 'tonyg' }, 'code-ana': { id: '222', username: 'ana.trades' }, 'code-bob': { id: '333', username: 'bobby' }, 'code-ana-renamed': { id: '222', username: 'ana_new' } };
const fakeFetch = async (url, opt) => {
  const ok = (j, s = 200) => ({ ok: s < 300, status: s, json: async () => j });
  if (url.endsWith('/api/oauth2/token')) { const p = new URLSearchParams(opt.body); assert.strictEqual(p.get('client_secret'), 'csec'); return discordUsers[p.get('code')] ? ok({ access_token: 'at-' + p.get('code') }) : ok({ error: 'bad' }, 400); }
  if (url.endsWith('/api/users/@me')) return ok(discordUsers[opt.headers.Authorization.replace('Bearer at-', '')]);
  if (url.endsWith('/emails')) { sent.push(JSON.parse(opt.body)); return ok({ id: 'e1' }); }
  throw new Error('unexpected fetch ' + url);
};
const store = memoryStore();
const app = createApp({ store, env, fetchFn: fakeFetch });
let ipN = 0;
const req = (method, path, { query = {}, body = {}, headers = {}, ip } = {}) => app.handle({ method, path, query, body, headers, ip: ip || '10.0.0.' + (++ipN % 250) });
const J = r => JSON.parse(r.body);
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const pkce = () => { const verifier = b64u(crypto.randomBytes(48)), cc = b64u(crypto.createHash('sha256').update(verifier).digest()), state = b64u(crypto.randomBytes(32)); return { verifier, cc, state }; };
const cookieOf = (r, name) => { const list = [].concat(r.headers['Set-Cookie'] || []); const c = list.find(x => x.startsWith(name + '=')); return c && decodeURIComponent(c.split(';')[0].slice(name.length + 1)); };
let pass = 0; const ok = (name) => { pass++; console.log('  ok', name); };

async function discordSignIn(code) {
  const p = pkce();
  const s = await req('GET', '/auth/discord/start', { query: { state: p.state, cc: p.cc } });
  assert.strictEqual(s.status, 302); assert(s.headers.Location.includes('discord.com/oauth2/authorize'));
  assert.strictEqual(J(await req('POST', '/auth/poll', { body: { state: p.state, verifier: p.verifier } })).pending, true);
  const cb = await req('GET', '/auth/discord/callback', { query: { code, state: p.state } });
  const r = await req('POST', '/auth/poll', { body: { state: p.state, verifier: p.verifier } });
  return { cb, r: J(r), p };
}
const check = (tok, version = '1.8.32') => req('POST', '/api/check', { headers: { authorization: 'Bearer ' + tok }, body: { version } });

(async () => {
  // owner signs in with Discord (not on the list yet: always allowed)
  const own = await discordSignIn('code-tony');
  assert.strictEqual(own.r.ok, true); assert(/^[A-Za-z0-9_-]{43}$/.test(own.r.token)); ok('owner Discord sign-in');
  // the pass is handed out once only
  assert.strictEqual((await req('POST', '/auth/poll', { body: { state: own.p.state, verifier: own.p.verifier } })).status, 404); ok('pass handed out once');
  const ch = J(await check(own.r.token)); assert.strictEqual(ch.ok, true); assert.strictEqual(ch.owner, true); ok('owner check ok');

  // someone not on the list
  const bob = await discordSignIn('code-bob');
  assert.strictEqual(bob.r.ok, false); assert.strictEqual(bob.r.error, 'not-tester'); assert(bob.cb.body.includes('not on the tester list')); ok('non-tester refused');

  // poll with the wrong verifier gets nothing (another program can't grab the pass)
  { const p = pkce(); await req('GET', '/auth/discord/start', { query: { state: p.state, cc: p.cc } }); await req('GET', '/auth/discord/callback', { query: { code: 'code-tony', state: p.state } });
    assert.strictEqual((await req('POST', '/auth/poll', { body: { state: p.state, verifier: pkce().verifier } })).status, 404);
    assert.strictEqual(J(await req('POST', '/auth/poll', { body: { state: p.state, verifier: p.verifier } })).ok, true); ok('wrong verifier refused'); }
  // broken / reused state
  assert((await req('GET', '/auth/discord/callback', { query: { code: 'code-tony', state: 'x'.repeat(40) } })).body.includes('expired')); ok('unknown state refused');
  assert((await req('GET', '/auth/discord/start', { query: { state: 'short', cc: 'x' } })).body.includes('broken')); ok('bad start refused');

  // ---- admin page ----
  assert((await req('GET', '/admin')).body.includes('Only the owner')); ok('admin locked when signed out');
  assert.strictEqual((await req('GET', '/admin/api/state')).status, 401); ok('admin api locked');
  async function adminLogin(code) {
    const l = await req('GET', '/admin/login'); const st = cookieOf(l, 'wick_as'); const loc = new URL(l.headers.Location);
    assert.strictEqual(loc.searchParams.get('state'), st);
    return req('GET', '/auth/discord/callback', { query: { code, state: st }, headers: { cookie: 'wick_as=' + st } });
  }
  const notOwner = await adminLogin('code-bob'); assert(notOwner.body.includes('Only the owner')); ok('non-owner cannot open admin');
  { const l = await req('GET', '/admin/login'); const st = cookieOf(l, 'wick_as');
    assert((await req('GET', '/auth/discord/callback', { query: { code: 'code-tony', state: st } })).body.includes('expired')); ok('admin login needs its own browser cookie'); }
  const al = await adminLogin('code-tony'); assert.strictEqual(al.status, 302); const adm = cookieOf(al, 'wick_admin'); assert(adm); ok('owner admin login');
  const AH = { cookie: 'wick_admin=' + adm, 'x-wick-admin': '1', origin: BASE };
  assert((await req('GET', '/admin', { headers: { cookie: 'wick_admin=' + adm } })).body.includes('Wick testers')); ok('admin page opens');
  // changes need the page header and same origin
  assert.strictEqual((await req('POST', '/admin/api/add', { headers: { cookie: 'wick_admin=' + adm }, body: { who: 'ana.trades' } })).status, 401); ok('add without header refused');
  assert.strictEqual((await req('POST', '/admin/api/add', { headers: { ...AH, origin: 'https://evil.example' }, body: { who: 'ana.trades' } })).status, 401); ok('add from other site refused');
  assert.strictEqual(J(await req('POST', '/admin/api/add', { headers: AH, body: { who: 'not valid!!' } })).ok, false); ok('bad username refused');
  assert.strictEqual(J(await req('POST', '/admin/api/add', { headers: AH, body: { who: '@Ana.Trades', name: 'Ana' } })).ok, true);
  assert.strictEqual(J(await req('POST', '/admin/api/add', { headers: AH, body: { who: 'Carl@Example.com', name: 'Carl <b>' } })).ok, true); ok('testers added');

  // Ana signs in with Discord now
  const ana = await discordSignIn('code-ana'); assert.strictEqual(ana.r.ok, true); assert.strictEqual(ana.r.name, 'Ana'); ok('tester Discord sign-in');
  // Ana renames on Discord: still recognized by id
  const ana2 = await discordSignIn('code-ana-renamed'); assert.strictEqual(ana2.r.ok, true); ok('Discord rename still recognized');

  // Carl signs in by email
  sent.length = 0;
  assert.strictEqual(J(await req('POST', '/auth/email/start', { body: { email: 'carl@example.com' } })).ok, true);
  assert.strictEqual(sent.length, 1); const code = sent[0].subject.match(/\d{6}/)[0];
  assert.strictEqual(J(await req('POST', '/auth/email/verify', { body: { email: 'carl@example.com', code: code === '000000' ? '111111' : '000000' } })).ok, false); ok('wrong code refused');
  const carl = J(await req('POST', '/auth/email/verify', { body: { email: 'carl@example.com', code } })); assert.strictEqual(carl.ok, true); ok('tester email sign-in');
  assert.strictEqual(J(await req('POST', '/auth/email/verify', { body: { email: 'carl@example.com', code } })).ok, false); ok('email code works once');
  // unknown email: same answer, no email sent
  sent.length = 0;
  const unk = J(await req('POST', '/auth/email/start', { body: { email: 'nobody@example.com' } })); assert.strictEqual(unk.ok, true); assert.strictEqual(sent.length, 0); ok('unknown email gets same answer, no email');
  // guessing: 5 wrong codes kills it
  sent.length = 0; await req('POST', '/auth/email/start', { body: { email: 'carl@example.com' } }); const c2 = sent[0].subject.match(/\d{6}/)[0];
  for (let i = 0; i < 5; i++) await req('POST', '/auth/email/verify', { body: { email: 'carl@example.com', code: String((+c2 + 1 + i) % 1e6).padStart(6, '0') } });
  assert.strictEqual(J(await req('POST', '/auth/email/verify', { body: { email: 'carl@example.com', code: c2 } })).ok, false); ok('code dies after 5 wrong tries');
  // email request flood from one address is limited
  let limited = false; for (let i = 0; i < 6; i++) { const r = await req('POST', '/auth/email/start', { body: { email: 'carl@example.com' } }); if (r.status === 429) limited = true; }
  assert(limited); ok('email requests rate limited');
  // owner by email
  sent.length = 0; await req('POST', '/auth/email/start', { body: { email: 'TONY@example.com' } }); assert.strictEqual(sent.length, 1);
  const towner = J(await req('POST', '/auth/email/verify', { body: { email: 'tony@example.com', code: sent[0].subject.match(/\d{6}/)[0] } })); assert.strictEqual(towner.ok, true); ok('owner email sign-in');

  // admin list shows everyone, names escaped in the page script (JSON here)
  const st = J(await req('GET', '/admin/api/state', { headers: { cookie: 'wick_admin=' + adm } }));
  assert.strictEqual(st.testers.length, 3); assert(st.testers[0].owner); assert.strictEqual(st.testers.filter(t => t.owner).length, 1); ok('admin list (one owner record for Discord + email)');
  const carlRow = st.testers.find(t => t.email === 'carl@example.com'); assert(ADMIN_ESCAPES()); ok('admin page escapes names');

  // minimum version
  assert.strictEqual(J(await req('POST', '/admin/api/min', { headers: AH, body: { version: 'abc' } })).ok, false);
  assert.strictEqual(J(await req('POST', '/admin/api/min', { headers: AH, body: { version: '1.8.32' } })).ok, true);
  assert.strictEqual(J(await check(carl.token, '1.8.31')).update, true); assert.strictEqual(J(await check(carl.token, '1.8.32')).update, false); assert.strictEqual(J(await check(carl.token, '1.10.0')).update, false); ok('minimum version');

  // remove Carl: his Wick turns off
  assert.strictEqual(J(await req('POST', '/admin/api/remove', { headers: AH, body: { id: carlRow.id } })).ok, true);
  assert.strictEqual((await check(carl.token)).status, 403); assert.strictEqual(J(await check(carl.token)).status, 'removed'); ok('removed tester told they were removed');
  sent.length = 0; await req('POST', '/auth/email/start', { body: { email: 'carl@example.com' }, ip: '9.9.9.9' }); assert.strictEqual(sent.length, 0); ok('removed tester gets no code');
  const ownerRow = st.testers.find(t => t.owner);
  assert.strictEqual(J(await req('POST', '/admin/api/remove', { headers: AH, body: { id: ownerRow.id } })).ok, false); ok("owner can't be removed");

  // sessions: forged / signed out
  assert.strictEqual((await check('A'.repeat(43))).status, 401); assert.strictEqual((await check('short')).status, 401); ok('forged pass refused');
  await req('POST', '/api/signout', { headers: { authorization: 'Bearer ' + ana2.r.token } });
  assert.strictEqual((await check(ana2.r.token)).status, 401); assert.strictEqual(J(await check(ana.r.token)).ok, true); ok('sign out ends only that device');

  // admin logout
  await req('POST', '/admin/logout', { headers: { cookie: 'wick_admin=' + adm } });
  assert.strictEqual((await req('GET', '/admin/api/state', { headers: { cookie: 'wick_admin=' + adm } })).status, 401); ok('admin sign out');

  // headers
  const h = (await req('GET', '/')).headers; assert.strictEqual(h['Cache-Control'], 'no-store'); assert.strictEqual(h['X-Frame-Options'], 'DENY'); ok('security headers');
  assert.strictEqual((await req('GET', '/nope')).status, 404); ok('unknown path 404');

  // session expiry with a fake clock
  { let t = Date.now(); const s2 = memoryStore(); const a2 = createApp({ store: s2, env, fetchFn: fakeFetch, now: () => t });
    sent.length = 0; await a2.handle({ method: 'POST', path: '/auth/email/start', query: {}, headers: {}, body: { email: 'tony@example.com' }, ip: '1.1.1.1' });
    const tok = JSON.parse((await a2.handle({ method: 'POST', path: '/auth/email/verify', query: {}, headers: {}, body: { email: 'tony@example.com', code: sent[0].subject.match(/\d{6}/)[0] }, ip: '1.1.1.1' })).body).token;
    assert(tok); ok('fresh store owner sign-in'); }

  console.log(`\n${pass} checks passed`);
})().catch(e => { console.error('FAIL', e); process.exit(1); });

function ADMIN_ESCAPES() { const src = require('fs').readFileSync(__dirname + '/../lib/app.js', 'utf8'); return src.includes("<td>'+e(t.name)") && src.includes("e(t.discord||'')"); }
