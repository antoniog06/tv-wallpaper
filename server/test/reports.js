// Bug reports end to end: Wick's reporter -> the server -> fake Notion and Discord. Also: every Notion button does its own job.
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const APP = path.join(__dirname, '..', '..', 'app');
process.env.WICK_AUTH_URL = 'https://wick.test';
const { createApp } = require('../lib/app'), { memoryStore } = require('../lib/store');
const { createAuth } = require(APP + '/src/auth'), { createReporter, scrub, logLine } = require(APP + '/src/report');
let n = 0; const ok = m => { n++; console.log('  ok', m); };
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(500, 7)]).toString('base64');

(async () => {
  /* private details */
  const hide = [['Balance $51,234.56 now', '51,234'], ['loss -$1,500', '1,500'], ['price 21543.25 hit', '21543'], ['21,543.25', '543'], ['acct MFFUSFBLDR500000001 linked', '500000001'], ['id D10000001', '10000001'],
    ['a@b.com wrote', 'a@b.com'], ['C:\\Users\\antonio\\AppData\\x', 'antonio'], ['https://www.tradingview.com/chart/AbC12xYz/?symbol=CME_MINI%3ANQ1!', 'AbC12xYz'], ['key ntn_1234567890abcdefghijklmnopqrstuv', '1234567890abc'],
    ['Bearer abcDEF123.xyz', 'abcDEF'], ['session kJ8s7dHs9KJhs87dhKJHs8d7hKJHs98d7hsKJH', 'kJ8s7'], ['qty 12500', '12500'], ['pnl +350.50', '350']];
  for (const [t, secret] of hide) assert(!scrub(t).includes(secret), `${t} -> ${scrub(t)}`);
  ok('balances, prices, accounts, emails, keys, chart links and Windows name removed');
  for (const t of ['Wick 1.8.33 (script 3.34.33)', 'at drFrame (wick-script.js:4312:18)', 'port 9222:', '3 charts']) assert.strictEqual(scrub(t), t, scrub(t));
  ok('versions and code line numbers kept');
  assert.strictEqual(logLine('2026-12-24T14:00:00.123Z  alert: NQ hit 21500 — sell'), null); assert(logLine('2026-12-24T14:00:00.123Z  linked: desktop').startsWith('12-24 14:00:00  linked')); ok('price alerts left out of the log');

  /* fakes */
  const pages = [], patches = [], discord = [], blocks = []; let notionDown = false, offline = false;
  const J = (j, s = 200) => ({ ok: s < 300, status: s, json: async () => j });
  const T = t => ({ type: t });
  const schema = { Report: T('title'), Status: T('select'), Type: T('select'), Priority: T('select'), 'Reported by': T('rich_text'), Version: T('rich_text'), 'Times seen': T('number'), 'Last seen': T('date'), Where: T('rich_text') };
  const ext = async (u, o) => {
    if (u.includes('discord.com/api/webhooks')) { discord.push(JSON.parse(o.body)); return J({}, 204); }
    if (notionDown) return J({ code: 'service_unavailable' }, 503);
    assert.strictEqual(o.headers.Authorization, 'Bearer ntn_x');
    if (u.includes('/v1/databases/')) return J({ properties: schema });
    if (u.endsWith('/v1/file_uploads')) return J({ id: 'up1' });
    if (u.endsWith('/send')) { assert(o.body instanceof FormData); return J({}); }
    if (o.method === 'PATCH') { patches.push(JSON.parse(o.body)); return J({}); }
    const b = JSON.parse(o.body); for (const c of b.children) { const rt = (c[c.type] || {}).rich_text; if (rt) for (const x of rt) assert(x.text.content.length <= 2000); }
    pages.push(b); return J({ id: 'pg' + pages.length, url: 'https://www.notion.so/pg' + pages.length });
  };
  let t = Date.now(); const clock = () => t;
  const store = memoryStore(), env = { PUBLIC_URL: 'https://wick.test', OWNER_EMAIL: 'o@x.com', RESEND_API_KEY: 'r' };
  let mail; const srv = createApp({ store, env, now: clock, fetchFn: async (u, o) => u.endsWith('/emails') ? (mail = JSON.parse(o.body), J({})) : ext(u, o) });
  const appFetch = async (u, o) => { if (offline) throw new Error('net::ERR_INTERNET_DISCONNECTED'); const r = await srv.handle({ method: 'POST', path: new URL(u).pathname, query: {}, headers: Object.fromEntries(Object.entries(o.headers).map(([k, v]) => [k.toLowerCase(), v])), body: JSON.parse(o.body), ip: '1.1.1.1' }); return { status: r.status, json: async () => JSON.parse(r.body) }; };
  for (const [id, name, email] of [['ana', 'Ana', 'ana@x.com'], ['bob', 'Bob', 'bob@x.com']]) { await store.set('tester:' + id, { id, name, email, active: true }); await store.set('idx:email:' + email, id); }
  const safe = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s), decryptString: b => String(b) };
  const mk = async email => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), logFile = path.join(dir, 'wick.log'), prefs = {};
    fs.writeFileSync(logFile, 'x\n2026-12-24T14:00:00.123Z  linked: desktop https://www.tradingview.com/chart/SECRETID/\n2026-12-24T14:00:01.123Z  account MFFUSFBLDR500000001 $1,234\n');
    const auth = createAuth({ userDir: dir, safeStorage: safe, fetchFn: appFetch, log: () => {}, version: '1.8.33', openExternal: () => {}, now: clock });
    const make = () => createReporter({ userDir: dir, logFile, auth, log: () => {}, version: '1.8.33', prefs, now: clock, info: () => ({ script: '3.34.33', tv: 'open', clients: '1', on: ['candles.on'] }) });
    if (email) { await auth.emailStart(email); await auth.emailVerify(mail.subject.slice(-6)); assert.strictEqual(auth.status().state, 'ok'); }
    return { auth, rep: make(), make, prefs };
  };
  const count = async () => (await store.smembers('reports')).length;
  const ana = await mk('ana@x.com'), bob = await mk('bob@x.com');

  /* before Notion and Discord are set up */
  let r = await ana.rep.bug({ text: 'Candles vanish on 5m\nafter switching symbols', type: 'bug' });
  assert(r.ok && !r.waiting); assert.strictEqual(pages.length, 0); assert.strictEqual((await store.smembers('repq')).length, 1); ok('works before Notion is set up: report is kept and waits');
  Object.assign(env, { NOTION_TOKEN: 'ntn_x', NOTION_BUGS_DB: 'https://www.notion.so/me/0123456789abcdef0123456789abcdef?v=1', DISCORD_WEBHOOK: 'https://discord.com/api/webhooks/123/abc-DEF' });

  /* normal report */
  r = await ana.rep.bug({ text: 'Lockout did not show @everyone', urgent: true, shot: PNG });
  assert.strictEqual(pages.length, 2); const p = pages[0];
  assert.strictEqual(p.properties.Report.title[0].text.content, 'Lockout did not show @everyone'); assert.strictEqual(p.properties.Priority.select.name, 'High'); assert.strictEqual(p.properties['Reported by'].rich_text[0].text.content, 'Ana');
  assert(p.children.some(c => c.type === 'image')); ok('report reaches Notion with name, priority and screenshot');
  assert.strictEqual(pages[1].properties.Report.title[0].text.content, 'Candles vanish on 5m'); assert.strictEqual((await store.smembers('repq')).length, 0); ok('the waiting report was added too');
  assert.strictEqual(discord.length, 1); assert.deepStrictEqual(discord[0].allowed_mentions, { parse: [] }); assert(discord[0].embeds[0].url.includes('notion.so')); ok('Discord ping with link; testers cannot ping everyone');
  const all = JSON.stringify(pages); for (const s of ['500000001', '1,234', 'SECRETID']) assert(!all.includes(s), s); ok('nothing private in what was sent');

  /* offline, restart, resend */
  offline = true; r = await ana.rep.bug({ text: 'made while offline' }); assert(r.ok && r.waiting); offline = false;
  ana.rep = ana.make(); assert.strictEqual(ana.rep.waiting(), 1); let c0 = await count(); await ana.rep.flush(); assert.strictEqual(await count(), c0 + 1); assert.strictEqual(ana.rep.waiting(), 0); ok('offline report survives a restart and sends later');
  const body = { id: 'a'.repeat(20), kind: 'bug', text: 'twice', version: '1' }; await ana.auth.request('/api/report', body); c0 = await count(); const again = await ana.auth.request('/api/report', body); assert.strictEqual(again.status, 200); assert.strictEqual(await count(), c0); ok('a retry never makes a second copy');
  notionDown = true; r = await ana.rep.bug({ text: 'while notion is down' }); assert(r.ok); assert.strictEqual((await store.smembers('repq')).length, 1); notionDown = false; await bob.rep.bug({ text: 'next one' }); assert.strictEqual((await store.smembers('repq')).length, 0); ok('Notion down: kept, then added');

  /* automatic errors */
  const E = { where: 'desktop: indicators paused', msg: 'TypeError: x is null at $51,000', stack: 'TypeError: x\n    at drawInd (wick-script.js:10:5)' };
  const pg = pages.length, dc = discord.length;
  ana.rep.error(E); await ana.rep.flush(); ana.rep.error(E); await ana.rep.flush(); assert.strictEqual(pages.length, pg + 1); assert.strictEqual(patches.length, 0); ok('same error sent once a day per PC');
  bob.rep.error(E); await bob.rep.flush(); assert.strictEqual(pages.length, pg + 1); assert.strictEqual(patches.at(-1).properties['Times seen'].number, 2); assert.strictEqual(patches.at(-1).properties['Reported by'].rich_text[0].text.content, 'Ana, Bob'); assert.strictEqual(discord.length, dc + 1); ok('same error from another tester adds to the count, one ping');
  ana.rep.error({ where: 'x', msg: 'TypeError: Failed to fetch', stack: '' }); assert.strictEqual(ana.rep.waiting(), 0); ok('no-internet errors ignored');
  ana.prefs.errorReports = false; ana.rep.error({ where: 'x', msg: 'Error: other', stack: '' }); assert.strictEqual(ana.rep.waiting(), 0); ok('error reports can be switched off');
  bob.rep.error({ where: 'x', msg: 'Error: a', stack: '' }); for (let i = 0; i < 30; i++) bob.rep.error({ where: 'x', msg: 'Error: ' + 'abcdefghijklmnopqrstuvwxyzABCDE'[i], stack: '' }); await bob.rep.flush(); await bob.rep.flush(); assert((await count()) < 25); ok('error flood capped');

  /* who may send, and junk */
  const out = await mk(''); assert.strictEqual((await out.auth.request('/api/report', body)).status, 401);
  assert.strictEqual((await srv.handle({ method: 'POST', path: '/api/report', query: {}, headers: { authorization: 'Bearer ' + 'A'.repeat(43) }, body, ip: '1' })).status, 401);
  assert.strictEqual((await srv.handle({ method: 'GET', path: '/admin/api/reports', query: {}, headers: {}, body: {}, ip: '1' })).status, 401); ok('signed-out people cannot send or read reports');
  assert.strictEqual((await ana.auth.request('/api/report', { id: 'b'.repeat(20), kind: 'bug', text: 'fake pic', shot: Buffer.from('<svg onload=1>').toString('base64') })).status, 200); assert(!pages.at(-1).children.some(c => c.type === 'image')); ok('fake pictures dropped, report kept');
  let lim = 0; for (let i = 0; i < 20; i++) if ((await ana.auth.request('/api/report', { id: 'c'.repeat(20) + i, kind: 'bug', text: 'spam ' + i })).status === 429) lim++; assert(lim > 0); ok('spam limited');
  const b = await store.get('tester:bob'); b.active = false; await store.set('tester:bob', b); assert.strictEqual((await bob.auth.request('/api/report', { ...body, id: 'd'.repeat(20) })).status, 401); ok('removed tester cannot send');

  /* the Wick app: each Notion button runs its own action */
  const lines = fs.readFileSync(APP + '/main.js', 'utf8').split('\n').filter(l => /m\.name === 'notion/.test(l)).join('\n');
  for (const [cmd, want] of [['notionConnect', 'connect'], ['notionUseOld', 'useOld'], ['notionSync', 'sync'], ['notionAccount', 'setAccount'], ['notionDisconnect', 'disconnect'], ['pref', '']]) {
    const calls = [], x = k => () => { calls.push(k); return Promise.resolve(); };
    new Function('notion', 'm', 'let notionMsg;' + lines)({ connect: x('connect'), useOld: x('useOld'), sync: x('sync'), setAccount: x('setAccount'), disconnect: x('disconnect') }, { name: cmd });
    assert.strictEqual(calls.join(), want, cmd);
  }
  ok('Notion: Connect, Use it, Sync now, Account and Disconnect each do their own job');
  console.log(`\n${n} checks passed`); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
