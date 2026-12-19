const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const path0 = require('path'); const S = path0.join(__dirname, '..'), A = path0.join(__dirname, '..', '..', 'app');
process.env.WICK_AUTH_URL = 'https://wick.test';
const { createApp } = require(S + '/lib/app'); const { memoryStore } = require(S + '/lib/store');
const { createAuth } = require(A + '/src/auth');
const sent = [];
const discordUsers = { 'code-ana': { id: '222', username: 'ana.trades' }, 'code-bob': { id: '333', username: 'bob' } };
let discordCode = 'code-ana';
const extFetch = async (url, opt) => { const ok = j => ({ ok: true, status: 200, json: async () => j });
  if (url.endsWith('/api/oauth2/token')) return ok({ access_token: 'at-' + new URLSearchParams(opt.body).get('code') });
  if (url.endsWith('/api/users/@me')) return ok(discordUsers[opt.headers.Authorization.replace('Bearer at-', '')]);
  if (url.endsWith('/emails')) { sent.push(JSON.parse(opt.body)); return ok({}); } };
const store = memoryStore();
let skew = 0; const srv = createApp({ store, now: () => Date.now() + skew, env: { PUBLIC_URL: 'https://wick.test', OWNER_DISCORD: 'tonyg', DISCORD_CLIENT_ID: 'c', DISCORD_CLIENT_SECRET: 's', RESEND_API_KEY: 'r' }, fetchFn: extFetch });
let offline = false;
// the app's fetch goes straight into the server
const appFetch = async (url, o) => { if (offline) throw new Error('getaddrinfo ENOTFOUND'); const u = new URL(url); const out = await srv.handle({ method: o.method, path: u.pathname, query: {}, headers: Object.fromEntries(Object.entries(o.headers || {}).map(([k, v]) => [k.toLowerCase(), v])), body: JSON.parse(o.body || '{}'), ip: '1.1.1.1' });
  return { status: out.status, json: async () => JSON.parse(out.body) }; };
const fakeSafe = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from('ENC:' + Buffer.from(s).toString('base64')), decryptString: b => Buffer.from(String(b).slice(4), 'base64').toString() };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = m => { n++; console.log('  ok', m); };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-'));
  let t = Date.now(); const clock = () => t;
  let opened = '';
  const mk = () => createAuth({ userDir: dir, safeStorage: fakeSafe, fetchFn: appFetch, log: () => {}, version: '1.8.32', openExternal: u => { opened = u; }, now: clock });
  let a = mk();
  await a.check(); assert.strictEqual(a.status().state, 'signed-out'); assert.strictEqual(a.allowed(), false); ok('fresh install is signed out, Wick blocked');
  // tony adds ana + carl@x.com directly in the store via the server's add path (owner admin tested in server suite)
  for (const t2 of [{ id: 'ana', name: 'Ana', discord: 'ana.trades', active: true }, { id: 'carl', name: 'Carl', email: 'carl@x.com', active: true }]) { await store.set('tester:' + t2.id, t2); await store.sadd('testers', t2.id); if (t2.discord) await store.set('idx:discord:' + t2.discord, t2.id); if (t2.email) await store.set('idx:email:' + t2.email, t2.id); }

  // Discord: bob (not listed)
  discordCode = 'code-bob'; a.startDiscord(); assert(opened.startsWith('https://wick.test/auth/discord/start?state=')); assert.strictEqual(a.status().busy, 'discord');
  let u = new URL(opened); await srv.handle({ method: 'GET', path: '/auth/discord/start', query: Object.fromEntries(u.searchParams), headers: {}, body: {}, ip: '2.2.2.2' });
  await srv.handle({ method: 'GET', path: '/auth/discord/callback', query: { code: 'code-bob', state: u.searchParams.get('state') }, headers: {}, body: {}, ip: '2.2.2.2' });
  for (let i = 0; i < 30 && a.status().busy; i++) await sleep(200);
  assert(/bob is not on the tester list/.test(a.status().msg), a.status().msg); assert.strictEqual(a.allowed(), false); ok('Discord non-tester gets a clear message');
  // Discord: ana
  a.startDiscord(); u = new URL(opened);
  await srv.handle({ method: 'GET', path: '/auth/discord/start', query: Object.fromEntries(u.searchParams), headers: {}, body: {}, ip: '2.2.2.2' });
  await srv.handle({ method: 'GET', path: '/auth/discord/callback', query: { code: 'code-ana', state: u.searchParams.get('state') }, headers: {}, body: {}, ip: '2.2.2.2' });
  for (let i = 0; i < 30 && a.status().state !== 'ok'; i++) await sleep(200);
  assert.strictEqual(a.status().state, 'ok'); assert.strictEqual(a.status().name, 'Ana'); assert.strictEqual(a.allowed(), true); ok('Discord sign-in lets Wick load');
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'auth.json'), 'utf8')); assert(saved.tokenEnc.length > 20); assert(!JSON.stringify(saved).includes(Buffer.from(fakeSafe.decryptString(Buffer.from(saved.tokenEnc, 'base64'))).toString())); ok('pass saved encrypted, not in plain text');

  // restart: still signed in, allowed immediately while checking
  a.stop(); a = mk(); assert.strictEqual(a.status().state, 'checking'); assert.strictEqual(a.allowed(), true); await a.check(); assert.strictEqual(a.status().state, 'ok'); ok('restart keeps you signed in');
  // offline: grace
  offline = true; t += 3 * 86400e3; await a.check(); assert.strictEqual(a.status().state, 'grace'); assert.strictEqual(a.allowed(), true); assert(a.status().graceLeft > 3.9 * 86400e3); ok('offline 3 days: still works (grace)');
  t += 4.1 * 86400e3; await a.check(); assert.strictEqual(a.status().state, 'expired'); assert.strictEqual(a.allowed(), false); ok('offline over 7 days: blocked');
  a.stop(); a = mk(); assert.strictEqual(a.allowed(), false); ok('restart after 7 days offline: blocked');
  offline = false; await a.check(); assert.strictEqual(a.status().state, 'ok'); ok('back online: works again');
  // minimum version
  await store.set('config', { minVersion: '1.9.0' }); skew += 61000; await a.check(); assert.strictEqual(a.status().state, 'update'); assert.strictEqual(a.allowed(), false); ok('below minimum version: asks to update');
  await store.set('config', {}); skew += 61000; await a.check(); assert.strictEqual(a.allowed(), true);
  // removed
  const ana = await store.get('tester:ana'); ana.active = false; await store.set('tester:ana', ana);
  for (const h of await store.smembers('tsess:ana')) await store.set('session:' + h, { removed: true });
  await a.check(); assert.strictEqual(a.status().state, 'removed'); assert.strictEqual(a.allowed(), false); assert(!JSON.parse(fs.readFileSync(path.join(dir, 'auth.json'), 'utf8')).tokenEnc); ok('removed: blocked and pass deleted');

  // email
  await a.emailStart('Carl@X.com'); assert.strictEqual(a.status().emailSent, 'carl@x.com'); const code = sent.at(-1).subject.match(/\d{6}/)[0];
  await a.emailVerify('000000' === code ? '111111' : '000000'); assert(/isn't right/.test(a.status().msg)); assert.strictEqual(a.allowed(), false); ok('wrong email code: message, still blocked');
  await a.emailVerify(code); assert.strictEqual(a.status().state, 'ok'); assert.strictEqual(a.status().name, 'Carl'); ok('email sign-in works');
  // sign out
  await a.signOut(); assert.strictEqual(a.allowed(), false); await sleep(50); ok('sign out blocks');
  // no server configured => off, always allowed
  delete require.cache[require.resolve(A + '/src/auth')]; process.env.WICK_AUTH_URL = '';
  const off = require(A + '/src/auth').createAuth({ userDir: dir, safeStorage: fakeSafe, fetchFn: appFetch, log: () => {}, version: '1', openExternal: () => {} });
  assert.strictEqual(off.allowed(), true); assert.strictEqual(off.status().on, false); ok('no server set: sign-in off');
  console.log(`\n${n} checks passed`); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
