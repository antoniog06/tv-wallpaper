// Tester sign-in: Wick only loads into TradingView for people on Tony's tester list.
// The pass the server gives back is kept encrypted by Windows (safeStorage). Wick checks it on start and every
// 5 minutes; if the server can't be reached, Wick keeps working for 7 days from the last good check.
// Signing out or being removed never touches an open trade: Wick just stops loading into TradingView.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// The sign-in server. Empty = sign-in turned off (Wick works as before).
const AUTH_URL = process.env.WICK_AUTH_URL != null ? process.env.WICK_AUTH_URL : 'https://wick-server.vercel.app';
const GRACE = 7 * 86400e3;
const CHECK_EVERY = 5 * 60e3;
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function createAuth({ userDir, safeStorage, fetchFn, log, version, openExternal, onChange, now }) {
  const base = String(AUTH_URL).replace(/\/$/, '');
  const clock = now || Date.now;
  const file = path.join(userDir, 'auth.json');
  const f = fetchFn || fetch;
  let saved = {}; try { saved = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) {}
  let tokenMem = '';                       // used only when Windows encryption isn't available (not saved to disk)
  const st = { on: !!base, state: base ? 'checking' : 'off', name: saved.name || '', owner: !!saved.owner, lastOk: saved.lastOk || 0, update: false, minVersion: '', msg: '', busy: '', emailSent: '' };
  let discord = null;                      // a Discord sign-in waiting to finish

  const canEncrypt = () => { try { return !!(safeStorage && safeStorage.isEncryptionAvailable()); } catch (e) { return false; } };
  function token() {
    if (tokenMem) return tokenMem;
    if (!saved.tokenEnc || !canEncrypt()) return '';
    try { return safeStorage.decryptString(Buffer.from(saved.tokenEnc, 'base64')); } catch (e) { return ''; }
  }
  function save() { try { fs.writeFileSync(file + '.tmp', JSON.stringify(saved)); fs.renameSync(file + '.tmp', file); } catch (e) { log('auth: save failed: ' + e.message); } }
  function setToken(tok, name, owner) {
    if (tok && canEncrypt()) { saved.tokenEnc = safeStorage.encryptString(tok).toString('base64'); tokenMem = ''; }
    else { delete saved.tokenEnc; tokenMem = tok || ''; if (tok) log('auth: Windows encryption unavailable, pass kept until Wick closes'); }
    if (tok) { saved.name = name || saved.name || ''; saved.owner = !!owner; saved.lastOk = clock(); }
    else { delete saved.name; delete saved.owner; delete saved.lastOk; }
    Object.assign(st, { name: saved.name || '', owner: !!saved.owner, lastOk: saved.lastOk || 0 });
    save();
  }
  const changed = () => { try { onChange && onChange(); } catch (e) {} };
  const set = o => { Object.assign(st, o); changed(); };

  async function post(p, body, tok, ms) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms || 15000);
    try {
      const r = await f(base + p, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body || {}) });
      let j = {}; try { j = await r.json(); } catch (e) {}
      return { status: r.status, j };
    } finally { clearTimeout(t); }
  }

  // Wick is allowed to load into TradingView
  function allowed() {
    if (!st.on) return true;
    if (st.state === 'ok' || st.state === 'grace') return true;
    // while the first check of this run is going, keep working if the last good check is recent
    return st.state === 'checking' && !!token() && clock() - st.lastOk < GRACE;
  }

  let checking = null;
  function check() {
    if (!st.on) return Promise.resolve();
    if (checking) return checking;
    checking = (async () => {
      const tok = token();
      if (!tok) { set({ state: 'signed-out' }); return; }
      try {
        const { status, j } = await post('/api/check', { version }, tok);
        if (status === 200 && j.ok) {
          saved.lastOk = clock(); saved.name = j.name || saved.name; saved.owner = !!j.owner; save();
          set({ state: j.update ? 'update' : 'ok', name: saved.name, owner: saved.owner, lastOk: saved.lastOk, update: !!j.update, minVersion: j.minVersion || '', msg: '' });
        } else if (status === 401) { setToken(''); set({ state: 'signed-out', msg: 'You were signed out. Sign in again.' }); log('auth: signed out by server'); }
        else if (status === 403) { setToken(''); set({ state: 'removed', msg: "You're no longer on the tester list." }); log('auth: removed from tester list'); }
        else throw new Error('HTTP ' + status);
      } catch (e) {
        const left = GRACE - (clock() - st.lastOk);
        set({ state: left > 0 ? 'grace' : 'expired', msg: left > 0 ? '' : "Wick couldn't reach its sign-in server for 7 days. Connect to the internet and try again." });
        log('auth: check failed (' + (e.name === 'AbortError' ? 'timeout' : e.message) + '), ' + (left > 0 ? Math.round(left / 3600e3) + ' h of offline use left' : 'offline time used up'));
      }
    })().finally(() => { checking = null; });
    return checking;
  }

  /* ---------- signing in ---------- */
  function startDiscord() {
    if (!st.on) return;
    const verifier = b64u(crypto.randomBytes(48)), state = b64u(crypto.randomBytes(32));
    const cc = b64u(crypto.createHash('sha256').update(verifier).digest());
    discord = { state, verifier, until: clock() + 10 * 60e3 };
    set({ busy: 'discord', msg: '' });
    openExternal(`${base}/auth/discord/start?state=${state}&cc=${cc}`);
    const me = discord;
    (async function poll() {
      while (discord === me && clock() < me.until) {
        await new Promise(r => setTimeout(r, 2000));
        if (discord !== me) return;
        let res; try { res = await post('/auth/poll', { state: me.state, verifier: me.verifier }); } catch (e) { continue; }
        if (res.status === 200 && res.j.pending) continue;
        discord = null;
        if (res.status === 200 && res.j.ok && res.j.token) { setToken(res.j.token, res.j.name, false); log('auth: signed in with Discord'); set({ busy: '' }); await check(); return; }
        set({ busy: '', msg: res.j.error === 'not-tester' ? `${res.j.who ? 'Discord account ' + res.j.who + ' is' : "You're"} not on the tester list yet. Ask Tony to add you.` : res.status === 429 ? 'Too many tries. Wait a few minutes.' : 'Sign-in didn\'t finish. Try again.' });
        return;
      }
      if (discord === me) { discord = null; set({ busy: '', msg: 'Sign-in timed out. Try again.' }); }
    })();
  }
  function cancel() { discord = null; set({ busy: '', emailSent: '', msg: '' }); }
  async function emailStart(email) {
    if (!st.on) return;
    set({ busy: 'email', msg: '' });
    try {
      const { status, j } = await post('/auth/email/start', { email: String(email || '').slice(0, 254) });
      if (status === 200) set({ busy: '', emailSent: String(email).trim().toLowerCase(), msg: '' });
      else set({ busy: '', msg: j.error || "Couldn't send the code." });
    } catch (e) { set({ busy: '', msg: "Couldn't reach the sign-in server. Check your internet." }); }
  }
  async function emailVerify(code) {
    if (!st.on || !st.emailSent) return;
    set({ busy: 'code', msg: '' });
    try {
      const { status, j } = await post('/auth/email/verify', { email: st.emailSent, code: String(code || '').trim() });
      if (status === 200 && j.ok && j.token) { setToken(j.token, j.name, false); log('auth: signed in with email'); set({ busy: '', emailSent: '' }); await check(); }
      else set({ busy: '', msg: j.error === 'not-tester' ? "That email isn't on the tester list. Ask Tony to add you." : j.error || "That code didn't work." });
    } catch (e) { set({ busy: '', msg: "Couldn't reach the sign-in server. Check your internet." }); }
  }
  async function signOut() {
    const tok = token();
    setToken(''); set({ state: 'signed-out', msg: '', update: false });
    log('auth: signed out');
    if (tok && st.on) post('/api/signout', {}, tok).catch(() => {});
  }

  let timer = null;
  function start() { if (!st.on) return; check(); timer = setInterval(check, CHECK_EVERY); }
  function stop() { clearInterval(timer); }
  const status = () => ({ on: st.on, state: st.state, allowed: allowed(), name: st.name, owner: st.owner, update: st.update, minVersion: st.minVersion, msg: st.msg, busy: st.busy, emailSent: st.emailSent,
    graceLeft: st.state === 'grace' ? Math.max(0, GRACE - (clock() - st.lastOk)) : 0, server: base });
  // a request to Wick's server as the signed-in tester
  const request = (p, body, ms) => { const tok = token(); return st.on && tok ? post(p, body, tok, ms) : Promise.resolve({ status: 401, j: {} }); };
  return { request, status, allowed, check, start, stop, startDiscord, cancel, emailStart, emailVerify, signOut };
}
module.exports = { createAuth, AUTH_URL };
