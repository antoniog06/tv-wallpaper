// Wick's sign-in server: tester list, sign-in with Discord or an emailed code, the check Wick makes every few
// minutes, and Tony's admin page. It never sees TradingView, broker or prop-firm logins, and stores no trading data.
'use strict';
const crypto = require('crypto');
const { createReports } = require('./reports');

const DAY = 86400;
const SESSION_TTL = 90 * DAY;            // a tester stays signed in for 90 days of not using Wick
const AUTH_TTL = 600;                    // a sign-in has 10 minutes to finish
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const b64u = buf => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const token = (n = 32) => b64u(crypto.randomBytes(n));
const STATE_RE = /^[A-Za-z0-9_-]{32,64}$/;
const normDiscord = s => String(s || '').trim().replace(/^@/, '').toLowerCase();
const DISCORD_RE = /^[a-z0-9_.]{2,32}$/;
const normEmail = s => String(s || '').trim().toLowerCase();
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/;
const VER_RE = /^\d+(\.\d+){0,3}$/;
const verLess = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 4; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); } return false; };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

const SEC_HEADERS = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000'
};
const json = (status, obj, h) => ({ status, headers: { ...SEC_HEADERS, 'Content-Type': 'application/json', ...h }, body: JSON.stringify(obj) });
const page = (status, html, h) => ({ status, headers: { ...SEC_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", ...h }, body: html });
const redirect = (url, h) => ({ status: 302, headers: { ...SEC_HEADERS, Location: url, ...h }, body: '' });
const cookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(p => p.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const setCookie = (name, value, maxAge) => `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

const shell = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;background:#0f1117;color:#e7e9ef;font:14px system-ui,Segoe UI,sans-serif}main{max-width:760px;margin:48px auto;padding:0 20px}
h1{font-size:22px;margin:0 0 6px}p{color:#9aa0b0;line-height:1.5}.card{background:#181b24;border:1px solid #2a2f3d;border-radius:12px;padding:18px;margin:16px 0}
button,input{font:inherit;border-radius:8px;border:1px solid #353b4c;background:#232734;color:#e7e9ef;padding:7px 11px}button{cursor:pointer}button.pri{background:#5b6cff;border-color:#5b6cff;color:#fff}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{text-align:left;padding:7px 6px;border-bottom:1px solid #2a2f3d}th{color:#9aa0b0;font-weight:600}.off{opacity:.5}.ok{color:#22c39a}.bad{color:#f2495c}</style></head><body><main>${body}</main></body></html>`;

function createApp({ store, env, fetchFn, now }) {
  const f = fetchFn || fetch;
  const clock = now || Date.now;
  const BASE = String(env.PUBLIC_URL || '').replace(/\/$/, '');
  const DISCORD = String(env.DISCORD_API || 'https://discord.com').replace(/\/$/, '');
  const RESEND = String(env.RESEND_API || 'https://api.resend.com').replace(/\/$/, '');
  const owner = { discord: normDiscord(env.OWNER_DISCORD), email: normEmail(env.OWNER_EMAIL) };

  const reports = createReports({ store, env, fetchFn: f, clock });

  /* ---------- small helpers ---------- */
  let cfgCache = null, cfgAt = 0;       // the minimum version, re-read at most once a minute
  async function config() { if (!cfgCache || clock() - cfgAt > 60000) { cfgCache = (await store.get('config')) || {}; cfgAt = clock(); } return cfgCache; }
  async function limited(key, max, windowSec) { return (await store.incr('rl:' + key, windowSec)) > max; }
  const tooMany = () => json(429, { ok: false, error: 'Too many tries. Wait a few minutes and try again.' });
  async function testerBy(kind, value) { const id = value && await store.get(`idx:${kind}:${value}`); return id ? store.get('tester:' + id) : null; }
  async function saveTester(t) {
    await store.set('tester:' + t.id, t);
    await store.sadd('testers', t.id);
    if (t.discord) await store.set('idx:discord:' + t.discord, t.id);
    if (t.discordId) await store.set('idx:discordid:' + t.discordId, t.id);
    if (t.email) await store.set('idx:email:' + t.email, t.id);
  }
  // Tony is always allowed in, and is the only one who can open the admin page
  async function ownerRecord(match) {
    let t = (owner.discord && await testerBy('discord', owner.discord)) || (owner.email && await testerBy('email', owner.email));
    if (!t) t = { id: token(9), name: 'Tony', discord: owner.discord || '', email: owner.email || '', active: true, owner: true, added: clock() };
    Object.assign(t, match, { active: true, owner: true });
    await saveTester(t);
    return t;
  }
  const isOwnerDiscord = u => owner.discord && (normDiscord(u.username) === owner.discord);
  async function newSession(t, device) {
    const tok = token(32), h = sha(tok);
    await store.set('session:' + h, { tid: t.id, device: String(device || '').slice(0, 64), created: clock() }, SESSION_TTL);
    await store.sadd('tsess:' + t.id, h);
    return tok;
  }
  // removing a tester: their passes stop working, and Wick is told why (marker kept 30 days)
  async function endSessions(tid) { for (const h of await store.smembers('tsess:' + tid)) { await store.set('session:' + h, { removed: true }, 30 * DAY); await store.srem('tsess:' + tid, h); } }
  async function discordUser(code) {
    const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: BASE + '/auth/discord/callback', client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET });
    const tr = await f(DISCORD + '/api/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
    if (!tr.ok) throw new Error('discord token ' + tr.status);
    const tj = await tr.json();
    const ur = await f(DISCORD + '/api/users/@me', { headers: { Authorization: 'Bearer ' + tj.access_token } });
    if (!ur.ok) throw new Error('discord user ' + ur.status);
    const u = await ur.json();
    if (!u || !u.id || !u.username) throw new Error('discord user missing');
    return u;
  }
  const done = (title, msg, good) => page(200, shell(title, `<div class="card"><h1 class="${good ? 'ok' : 'bad'}">${esc(title)}</h1><p>${esc(msg)}</p></div>`));

  /* ---------- the routes ---------- */
  const routes = {
    // Wick (the app) starts a Discord sign-in: it opens this in the browser with its own state + code challenge
    'GET /auth/discord/start': async req => {
      const { state, cc } = req.query;
      if (!STATE_RE.test(state || '') || !/^[A-Za-z0-9_-]{43}$/.test(cc || '')) return done('Sign-in link is broken', 'Go back to Wick and click Sign in with Discord again.', false);
      if (await limited('dstart:' + req.ip, 30, 600)) return tooMany();
      await store.set('auth:' + state, { purpose: 'app', cc, created: clock() }, AUTH_TTL);
      return redirect(`${DISCORD}/oauth2/authorize?` + new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, response_type: 'code', redirect_uri: BASE + '/auth/discord/callback', scope: 'identify', state, prompt: 'none' }));
    },
    // Discord sends the browser back here
    'GET /auth/discord/callback': async req => {
      const { code, state } = req.query;
      if (!STATE_RE.test(state || '')) return done('Sign-in expired', 'Go back to Wick and try again.', false);
      const a = await store.get('auth:' + state);
      if (!a || a.result) return done('Sign-in expired', 'Go back to Wick and try again.', false);
      if (!code) { await store.del('auth:' + state); return done('Sign-in cancelled', 'You can close this tab.', false); }
      if (await limited('dcb:' + req.ip, 30, 600)) return tooMany();
      let u; try { u = await discordUser(String(code)); } catch (e) { return done("Couldn't reach Discord", 'Close this tab and try again from Wick.', false); }
      if (a.purpose === 'admin') {
        if (!safeEq(cookies(req).wick_as || '', state)) return done('Sign-in expired', 'Open the admin page again.', false);
        await store.del('auth:' + state);
        if (!isOwnerDiscord(u)) return done('Not allowed', 'Only the owner can open the admin page.', false);
        await ownerRecord({ discordId: u.id });
        const at = token(32);
        await store.set('admin:' + sha(at), { created: clock() }, 12 * 3600);
        return redirect(BASE + '/admin', { 'Set-Cookie': [setCookie('wick_admin', at, 12 * 3600), setCookie('wick_as', '', 0)] });
      }
      let t = isOwnerDiscord(u) ? await ownerRecord({ discordId: u.id }) : (await testerBy('discordid', u.id)) || (await testerBy('discord', normDiscord(u.username)));
      if (!t || !t.active) { await store.set('auth:' + state, { ...a, result: { ok: false, error: 'not-tester', who: u.username } }, AUTH_TTL); return done("You're not on the tester list yet", `Signed in to Discord as ${u.username}. Ask Tony to add you, then try again in Wick.`, false); }
      if (!t.discordId || t.discord !== normDiscord(u.username)) { t.discordId = u.id; t.discord = normDiscord(u.username); await saveTester(t); }   // keep the record in step with Discord renames
      const tok = await newSession(t, a.device);
      await store.set('auth:' + state, { ...a, result: { ok: true, token: tok, name: t.name || u.global_name || u.username } }, AUTH_TTL);
      return done("You're signed in", 'Go back to Wick. You can close this tab.', true);
    },
    // Wick asks every 2 seconds whether the Discord sign-in finished; only the app that started it (it holds the verifier) gets the pass
    'POST /auth/poll': async req => {
      const { state, verifier } = req.body || {};
      if (!STATE_RE.test(state || '') || typeof verifier !== 'string' || verifier.length < 43 || verifier.length > 128) return json(400, { ok: false });
      if (await limited('poll:' + req.ip, 400, 600)) return tooMany();
      const a = await store.get('auth:' + state);
      if (!a || a.purpose !== 'app' || !safeEq(b64u(crypto.createHash('sha256').update(verifier).digest()), a.cc)) return json(404, { ok: false, pending: false });
      if (!a.result) return json(200, { ok: false, pending: true });
      await store.del('auth:' + state);      // hand the pass out once
      return json(200, a.result);
    },
    // email sign-in, step 1: a 6-digit code goes to the address (same answer whether or not it's on the list)
    'POST /auth/email/start': async req => {
      const email = normEmail((req.body || {}).email);
      if (!EMAIL_RE.test(email)) return json(400, { ok: false, error: "That email address doesn't look right." });
      if (await limited('estart-ip:' + req.ip, 10, 600) || await limited('estart:' + email, 3, 600)) return tooMany();
      const t = (owner.email && email === owner.email) ? await ownerRecord({}) : await testerBy('email', email);
      if (t && t.active && env.RESEND_API_KEY) {
        const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
        await store.set('ecode:' + email, { h: sha(code + email), tries: 0 }, AUTH_TTL);
        const r = await f(RESEND + '/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: env.EMAIL_FROM || 'Wick <onboarding@resend.dev>', to: [email], subject: `Your Wick code: ${code}`, text: `Your Wick sign-in code is ${code}. It works for 10 minutes.\n\nDidn't ask for it? Ignore this email.` }) });
        if (!r.ok) return json(502, { ok: false, error: "Couldn't send the email. Try Discord, or try again in a minute." });
      }
      return json(200, { ok: true, message: "If you're on the tester list, a code is on its way." });
    },
    // email sign-in, step 2
    'POST /auth/email/verify': async req => {
      const email = normEmail((req.body || {}).email), code = String((req.body || {}).code || '').trim();
      if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) return json(400, { ok: false, error: 'Enter the 6-digit code from the email.' });
      if (await limited('everify-ip:' + req.ip, 30, 600)) return tooMany();
      const c = await store.get('ecode:' + email);
      if (!c) return json(400, { ok: false, error: 'That code expired. Ask for a new one.' });
      if (c.tries >= 5) { await store.del('ecode:' + email); return json(400, { ok: false, error: 'Too many wrong codes. Ask for a new one.' }); }
      if (!safeEq(c.h, sha(code + email))) { c.tries++; await store.set('ecode:' + email, c, AUTH_TTL); return json(400, { ok: false, error: "That code isn't right." }); }
      await store.del('ecode:' + email);
      const t = (owner.email && email === owner.email) ? await ownerRecord({}) : await testerBy('email', email);
      if (!t || !t.active) return json(403, { ok: false, error: 'not-tester' });
      return json(200, { ok: true, token: await newSession(t, (req.body || {}).device), name: t.name || email });
    },
    // the check Wick makes on start and every few minutes
    'POST /api/check': async req => {
      const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (!/^[A-Za-z0-9_-]{43}$/.test(tok)) return json(401, { ok: false, status: 'signed-out' });
      const s = await store.get('session:' + sha(tok));      // (passes are 256-bit random: guessing isn't possible, so no rate-limit write here)
      if (!s) return json(401, { ok: false, status: 'signed-out' });
      if (s.removed) return json(403, { ok: false, status: 'removed' });
      const t = await store.get('tester:' + s.tid);
      if (!t || !t.active) return json(403, { ok: false, status: 'removed' });
      const v = String((req.body || {}).version || ''), cfg = await config();
      const at = clock();
      // writes kept rare so 20 testers fit the free database plan: last-seen every 30 min, session renewed once a day
      if (VER_RE.test(v) && (v !== t.version || at - (t.lastSeen || 0) > 30 * 60000)) { t.version = v; t.lastSeen = at; await store.set('tester:' + t.id, t); }
      if (at - (s.renewed || s.created || 0) > DAY * 1000) { s.renewed = at; await store.set('session:' + sha(tok), s, SESSION_TTL); }      // used = stays signed in
      return json(200, { ok: true, status: 'ok', name: t.name, owner: !!t.owner, minVersion: cfg.minVersion || '', update: !!(cfg.minVersion && VER_RE.test(v) && verLess(v, cfg.minVersion)) });
    },
    // a bug report or automatic error report (only from signed-in testers)
    'POST /api/report': async req => {
      const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const s = /^[A-Za-z0-9_-]{43}$/.test(tok) ? await store.get('session:' + sha(tok)) : null;
      const t = s && !s.removed ? await store.get('tester:' + s.tid) : null;
      if (!t || !t.active) return json(401, { ok: false, error: 'Sign in to Wick to send reports.' });
      const r = await reports.add(t, req.body || {});
      return json(r.status, r.error ? { ok: false, error: r.error } : { ok: true, id: r.id });
    },
    'POST /api/signout': async req => {
      const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (/^[A-Za-z0-9_-]{43}$/.test(tok)) { const h = sha(tok), s = await store.get('session:' + h); await store.del('session:' + h); if (s) await store.srem('tsess:' + s.tid, h); }
      return json(200, { ok: true });
    },

    /* ---------- Tony's admin page ---------- */
    'GET /admin/login': async req => {
      if (await limited('alogin:' + req.ip, 20, 600)) return tooMany();
      const state = token(32);
      await store.set('auth:' + state, { purpose: 'admin', created: clock() }, AUTH_TTL);
      return redirect(`${DISCORD}/oauth2/authorize?` + new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, response_type: 'code', redirect_uri: BASE + '/auth/discord/callback', scope: 'identify', state }), { 'Set-Cookie': setCookie('wick_as', state, AUTH_TTL) });
    },
    'GET /admin': async req => {
      if (!await isAdmin(req)) return page(200, shell('Wick admin', `<h1>Wick admin</h1><p>Only the owner can open this page.</p><p><a href="/admin/login"><button class="pri">Sign in with Discord</button></a></p>`));
      return page(200, shell('Wick testers', ADMIN_HTML));
    },
    'GET /admin/api/state': async req => {
      if (!await isAdmin(req)) return json(401, { ok: false });
      const ids = await store.smembers('testers'), list = [];
      for (const id of ids) { const t = await store.get('tester:' + id); if (t) list.push(t); }
      list.sort((a, b) => (b.owner - a.owner) || (b.active - a.active) || (b.lastSeen || 0) - (a.lastSeen || 0));
      return json(200, { ok: true, testers: list.map(t => ({ id: t.id, name: t.name, discord: t.discord, email: t.email, active: !!t.active, owner: !!t.owner, added: t.added, lastSeen: t.lastSeen || 0, version: t.version || '' })), minVersion: ((await store.get('config')) || {}).minVersion || '' });
    },
    'GET /admin/api/reports': async req => {
      if (!await isAdmin(req)) return json(401, { ok: false });
      return json(200, { ok: true, ...await reports.list() });
    },
    'POST /admin/api/add': async req => {
      if (!await isAdmin(req, true)) return json(401, { ok: false });
      const who = String((req.body || {}).who || '').trim(), name = String((req.body || {}).name || '').trim().slice(0, 60);
      const isMail = who.includes('@') && EMAIL_RE.test(normEmail(who));
      if (!isMail && !DISCORD_RE.test(normDiscord(who))) return json(400, { ok: false, error: 'Enter a Discord username or an email address.' });
      let t = isMail ? await testerBy('email', normEmail(who)) : await testerBy('discord', normDiscord(who));
      if (!t) t = { id: token(9), added: clock() };
      Object.assign(t, { active: true, name: name || t.name || who.replace(/^@/, '') });
      if (isMail) t.email = normEmail(who); else t.discord = normDiscord(who);
      await saveTester(t);
      return json(200, { ok: true });
    },
    'POST /admin/api/remove': async req => {
      if (!await isAdmin(req, true)) return json(401, { ok: false });
      const t = await store.get('tester:' + String((req.body || {}).id || ''));
      if (!t) return json(404, { ok: false });
      if (t.owner) return json(400, { ok: false, error: "The owner can't be removed." });
      t.active = false; await store.set('tester:' + t.id, t); await endSessions(t.id);
      return json(200, { ok: true });
    },
    'POST /admin/api/min': async req => {
      if (!await isAdmin(req, true)) return json(401, { ok: false });
      const v = String((req.body || {}).version || '').trim();
      if (v && !VER_RE.test(v)) return json(400, { ok: false, error: 'Use a version like 1.8.31.' });
      const cfg = (await store.get('config')) || {}; cfg.minVersion = v; await store.set('config', cfg); cfgCache = cfg; cfgAt = clock();
      return json(200, { ok: true });
    },
    'POST /admin/logout': async req => {
      const at = cookies(req).wick_admin; if (at) await store.del('admin:' + sha(at));
      return json(200, { ok: true }, { 'Set-Cookie': setCookie('wick_admin', '', 0) });
    }
  };
  // admin requests: a valid admin cookie; changes also need same-site origin + the page's own header (no cross-site tricks)
  async function isAdmin(req, change) {
    const at = cookies(req).wick_admin;
    if (!at || !/^[A-Za-z0-9_-]{43}$/.test(at) || !await store.get('admin:' + sha(at))) return false;
    if (change && (req.headers['x-wick-admin'] !== '1' || (req.headers.origin && req.headers.origin !== BASE))) return false;
    return true;
  }

  async function handle(req) {
    try {
      const key = `${req.method} ${req.path.replace(/\/+$/, '') || '/'}`;
      if (key === 'GET /') return page(200, shell('Wick', '<h1>Wick</h1><p>Sign-in server for Wick testers.</p>'));
      const r = routes[key];
      if (!r) return json(404, { ok: false, error: 'not found' });
      return await r(req);
    } catch (e) {
      console.error('wick server:', e && e.stack || e);
      return json(500, { ok: false, error: 'Something went wrong on the server.' });
    }
  }
  return { handle };
}

const ADMIN_HTML = `<h1>Wick testers</h1><p>Add a tester by Discord username or email. Removing one signs their Wick out within 5 minutes; from then on it stops loading into TradingView.</p>
<div class="card"><input id="who" placeholder="Discord username or email" style="width:46%"> <input id="nm" placeholder="Name (optional)" style="width:26%"> <button class="pri" id="add">Add tester</button><div id="msg" class="bad" style="margin-top:8px"></div></div>
<div class="card"><table><thead><tr><th>Name</th><th>Discord / email</th><th>Last seen</th><th>Version</th><th></th></tr></thead><tbody id="rows"></tbody></table></div>
<div class="card">Minimum Wick version: <input id="min" placeholder="e.g. 1.8.31" style="width:120px"> <button id="setmin">Save</button> <span style="color:#9aa0b0">Testers below it are asked to update.</span></div>
<h1 style="margin-top:34px">Bug reports</h1><p id="rsub">Loading…</p><div class="card"><table><thead><tr><th>When</th><th>Type</th><th>Report</th><th>From</th><th>Version</th></tr></thead><tbody id="reps"></tbody></table></div>
<p><button id="rref">Refresh reports</button> <button id="out">Sign out</button></p>
<script>
const H={'Content-Type':'application/json','X-Wick-Admin':'1'};
const ago=t=>{if(!t)return'never';const m=Math.round((Date.now()-t)/60000);return m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':Math.round(m/1440)+' d ago'};
const e=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function load(){const r=await fetch('/admin/api/state');if(!r.ok){location.reload();return}const j=await r.json();
document.getElementById('min').value=j.minVersion||'';
document.getElementById('rows').innerHTML=j.testers.map(t=>'<tr class="'+(t.active?'':'off')+'"><td>'+e(t.name)+(t.owner?' (owner)':'')+'</td><td>'+e(t.discord||'')+(t.discord&&t.email?' · ':'')+e(t.email||'')+'</td><td>'+ago(t.lastSeen)+'</td><td>'+e(t.version||'')+'</td><td>'+(t.owner?'':t.active?'<button data-rm="'+e(t.id)+'">Remove</button>':'removed')+'</td></tr>').join('');
document.querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{if(!confirm('Remove this tester? Their Wick turns off.'))return;await fetch('/admin/api/remove',{method:'POST',headers:H,body:JSON.stringify({id:b.dataset.rm})});load()})}
document.getElementById('add').onclick=async()=>{const r=await fetch('/admin/api/add',{method:'POST',headers:H,body:JSON.stringify({who:document.getElementById('who').value,name:document.getElementById('nm').value})});const j=await r.json();document.getElementById('msg').textContent=j.ok?'':(j.error||'Could not add.');if(j.ok){document.getElementById('who').value='';document.getElementById('nm').value='';load()}};
document.getElementById('setmin').onclick=async()=>{const r=await fetch('/admin/api/min',{method:'POST',headers:H,body:JSON.stringify({version:document.getElementById('min').value})});const j=await r.json();document.getElementById('msg').textContent=j.ok?'':(j.error||'');load()};
document.getElementById('out').onclick=async()=>{await fetch('/admin/logout',{method:'POST',headers:H});location.reload()};
async function reps(){const r=await fetch('/admin/api/reports');if(!r.ok)return;const j=await r.json();
document.getElementById('rsub').textContent=(j.total?j.total+' in the last 90 days':'No reports yet')+'. Notion: '+(j.notion?'connected':'not set up yet')+(j.waiting?' ('+j.waiting+' waiting to be added)':'')+'. Discord: '+(j.discord?'connected':'not set up yet')+'.';
document.getElementById('reps').innerHTML=j.reports.map(x=>'<tr><td style="white-space:nowrap">'+ago(x.last)+'</td><td>'+(x.urgent?'<b class="bad">Trade</b> ':'')+e(x.type)+(x.count>1?' ×'+(+x.count):'')+'</td><td style="white-space:pre-wrap;overflow-wrap:anywhere">'+e(x.text.length>300?x.text.slice(0,300)+'…':x.text)+(x.url&&x.url.startsWith('https://')?' <a style="color:#8b93ff" target="_blank" rel="noopener" href="'+e(x.url)+'">Open in Notion</a>':'')+'</td><td>'+e(x.who)+'</td><td>'+e(x.version)+'</td></tr>').join('')}
document.getElementById('rref').onclick=reps;
load();reps();setInterval(()=>{if(!document.hidden)load()},60000);
</script>`;

module.exports = { createApp };
