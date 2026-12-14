// Wick app → Notion: sends every trade in the app's journal to your Notion Trades database, with its chart video
// when it fits your Notion plan. Your Notion key is typed by you in the Wick window and kept encrypted by Windows
// (Electron safeStorage = DPAPI, only your Windows login can read it). It never leaves this PC except to api.notion.com.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const API = (process.env.WICK_NOTION_API || 'https://api.notion.com').replace(/\/$/, '');
const VERSION = '2022-06-28';
const SINGLE_PART_MAX = 20 * 1048576;              // Notion's one-request upload limit
const OLD_DIR = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'TVWallpaper') : null;   // the old PowerShell sync
const OLD_TASK = 'Wick Notion Sync';

function createNotionSync({ store, dataDir, log, safeStorage, fetchFn }) {
  const doFetch = fetchFn || fetch;
  const cfgPath = path.join(dataDir, 'notion.json'), statePath = path.join(dataDir, 'notion-state.json');
  const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return d; } };
  const writeJson = (p, o) => { const t = p + '.tmp'; fs.writeFileSync(t, JSON.stringify(o, null, 1)); fs.renameSync(t, p); };
  let cfg = readJson(cfgPath, null);
  let state = readJson(statePath, { pages: {}, videos: {} });
  state.pages = state.pages || {}; state.videos = state.videos || {};
  const st = { busy: false, lastRun: 0, lastSent: 0, error: '', note: '', pending: 0 };
  let index = null, indexAt = 0;                   // what's already in the database (to skip trades you entered yourself)

  const token = () => {
    if (!cfg || !cfg.tokenEnc) return null;
    try { return safeStorage.decryptString(Buffer.from(cfg.tokenEnc, 'base64')); } catch (e) { return null; }
  };
  async function api(method, p, body, tok) {
    const t = tok || token(); if (!t) throw new Error('not connected');
    for (let i = 1; ; i++) {
      const r = await doFetch(API + p, { method, headers: { Authorization: 'Bearer ' + t, 'Notion-Version': VERSION, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      await new Promise(ok => setTimeout(ok, 340));            // stay under ~3 requests a second
      if ((r.status === 429 || r.status >= 500) && i < 4) { await new Promise(ok => setTimeout(ok, 2000 * i)); continue; }
      const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) {}
      if (!r.ok) { const e = new Error((j && j.message) || `Notion said ${r.status}`); e.status = r.status; e.code = j && j.code; throw e; }
      return j;
    }
  }
  async function upload(file, name, mime) {
    const up = await api('POST', '/v1/file_uploads', { filename: name, content_type: mime });
    const fd = new FormData();
    fd.append('file', new Blob([fs.readFileSync(file)], { type: mime }), name);
    const r = await doFetch(`${API}/v1/file_uploads/${up.id}/send`, { method: 'POST', headers: { Authorization: 'Bearer ' + token(), 'Notion-Version': VERSION }, body: fd });
    if (!r.ok) throw new Error('video upload failed: ' + r.status + ' ' + (await r.text()).slice(0, 200));
    return up.id;
  }

  /* ---------- turning a trade into a row ---------- */
  const root = s => String(s || '').split(':').pop().replace(/\d!$/, '').replace(/[FGHJKMNQUVXZ]\d{1,4}$/, '').toUpperCase();
  const market = s => /^(CME|CME_MINI|CBOT|CBOT_MINI|COMEX|COMEX_MINI|NYMEX|NYMEX_MINI|ICE\w*|EUREX):/.test(s) || /(\d!|[FGHJKMNQUVXZ]\d{2,4})$/.test(s) ? 'Futures' : /(USDT|USDC|BTC|ETH)/.test(s) || /^(BINANCE|COINBASE|KRAKEN|BYBIT|OKX):/.test(s) ? 'Crypto' : null;
  const ny = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map(x => [x.type, x.value])); return { h: +p.hour % 24, m: +p.minute, label: `${p.month} ${p.day}` }; };
  const session = ms => { const d = ny(ms), m = d.h * 60 + d.m; return m >= 1080 || m < 120 ? 'Asia' : m < 480 ? 'London' : m < 570 ? 'Pre-market' : m < 630 ? 'Open (first hour)' : m < 900 ? 'Midday' : m < 960 ? 'Power Hour / Close' : 'After-hours'; };
  const tfName = tf => ({ 1: '1m', 5: '5m', 15: '15m', 60: '1H', 240: '4H', D: 'Daily', '1D': 'Daily' })[String(tf)] || null;
  const isPaper = t => /^paper/i.test(String(t.broker || ''));
  function props(t, schema) {
    const r = root(t.symbol), dir = t.dir > 0 ? 'Long' : 'Short';
    const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(t.openTime));
    const p = {
      Trade: { title: [{ text: { content: `${r} ${dir} · ${when}` } }] },
      Ticker: { rich_text: [{ text: { content: r } }] },
      Direction: { select: { name: dir } },
      Account: { select: { name: isPaper(t) ? 'Paper' : (cfg.account || 'Live') } },
      'Entry Price': { number: +t.entry }, 'Exit Price': { number: +t.exit }, Size: { number: +t.qty },
      Fees: { number: Math.round((+t.commission || 0) * 100) / 100 },
      'Entry Time': { date: { start: new Date(t.openTime).toISOString() } }, 'Exit Time': { date: { start: new Date(t.closeTime).toISOString() } },
      Session: { select: { name: session(t.openTime) } }
    };
    const mk = market(t.symbol); if (mk) p.Market = { select: { name: mk } };
    if (t.pointValue) p.Multiplier = { number: +t.pointValue };
    const tf = tfName(t.tf); if (tf) p.Timeframe = { select: { name: tf } };
    if (t.net != null) { p['P&L'] = { number: Math.round(t.net * 100) / 100 }; p['Net P&L'] = p['P&L']; }
    if (t.acct) { p['Account Name'] = { rich_text: [{ text: { content: String(t.acct) } }] }; }
    // only columns your database really has, with the same type, so renamed or missing columns never break it
    const out = {};
    for (const [k, v] of Object.entries(p)) { const col = schema[k]; if (col && col.type === Object.keys(v)[0]) out[k] = v; }
    // the title column may have another name in your database
    if (!out.Trade) { const tk = Object.keys(schema).find(k => schema[k].type === 'title'); if (tk) out[tk] = p.Trade; }
    return out;
  }
  const keyOf = (ticker, ms) => `${ticker}|${Math.round(ms / 60000)}`;
  async function loadIndex(schema) {
    if (index && Date.now() - indexAt < 30 * 60000) return index;
    index = new Set();
    if (!(schema['Entry Time'] && schema['Entry Time'].type === 'date')) { indexAt = Date.now(); return index; }
    let cursor;
    for (let n = 0; n < 50; n++) {                             // up to 5,000 rows
      const r = await api('POST', `/v1/databases/${cfg.databaseId}/query`, { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
      for (const pg of r.results || []) {
        const et = pg.properties && pg.properties['Entry Time'] && pg.properties['Entry Time'].date && pg.properties['Entry Time'].date.start;
        const tk = pg.properties && pg.properties.Ticker && (pg.properties.Ticker.rich_text || []).map(x => x.plain_text).join('');
        if (et) index.add(keyOf(String(tk || '').toUpperCase(), Date.parse(et)));
      }
      if (!r.has_more) break; cursor = r.next_cursor;
    }
    indexAt = Date.now();
    return index;
  }

  /* ---------- the sync ---------- */
  const save = () => writeJson(statePath, state);
  const due = () => Object.values(store.trades).filter(t => t && t.id && t.closeTime && t.closeTime >= (cfg.since || 0) && t.entry != null && t.exit != null);
  async function sync(reason) {
    if (!cfg || !cfg.databaseId || st.busy) return;
    const list = due().sort((a, b) => a.closeTime - b.closeTime);
    const vidDue = t => t.videoId && !state.videos[t.id] && Date.now() - t.closeTime < 3 * 86400000;
    const todo = list.filter(t => !state.pages[t.id] || (state.pages[t.id] !== 'skip' && vidDue(t)));
    st.pending = list.filter(t => !state.pages[t.id]).length;
    if (!todo.length) { st.lastRun = Date.now(); return; }
    st.busy = true;
    let sent = 0, vids = 0;
    try {
      const db = await api('GET', `/v1/databases/${cfg.databaseId}`);
      const schema = db.properties || {};
      cfg.dbTitle = ((db.title || [])[0] || {}).plain_text || cfg.dbTitle;
      const idx = await loadIndex(schema);
      for (const t of todo) {
        if (!state.pages[t.id]) {
          if (idx.has(keyOf(root(t.symbol), t.openTime))) { state.pages[t.id] = 'skip'; save(); continue; }   // already in your journal
          const page = await api('POST', '/v1/pages', { parent: { database_id: cfg.databaseId }, properties: props(t, schema) });
          state.pages[t.id] = page.id; idx.add(keyOf(root(t.symbol), t.openTime)); save(); sent++;
        }
        const v = t.videoId && store.videos.get(t.videoId);
        if (v && !state.videos[t.id] && state.pages[t.id] !== 'skip') {
          const pageId = state.pages[t.id], name = path.basename(v.file);
          if (v.size <= Math.min(cfg.maxBytes || 5242880, SINGLE_PART_MAX)) {
            const fid = await upload(v.file, name, v.mime);
            await api('PATCH', `/v1/blocks/${pageId}/children`, { children: [{ object: 'block', type: 'video', video: { type: 'file_upload', file_upload: { id: fid } } }] });
            if (schema.Screenshots && schema.Screenshots.type === 'files')
              try { await api('PATCH', `/v1/pages/${pageId}`, { properties: { Screenshots: { files: [{ type: 'file_upload', file_upload: { id: fid }, name }] } } }); } catch (e) { log('notion: video not added to Screenshots: ' + e.message); }
            state.videos[t.id] = 'sent'; vids++;
          } else {
            const note = `Chart video is ${(v.size / 1048576).toFixed(1)} MB, over what Notion takes in one upload on your plan, so it stays in Wick (Home → Trades).`;
            await api('PATCH', `/v1/blocks/${pageId}/children`, { children: [{ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ text: { content: note } }] } }] });
            state.videos[t.id] = 'too-big';
          }
          save();
        }
      }
      st.error = '';
      writeJson(cfgPath, cfg);
    } catch (e) {
      st.error = e.status === 401 ? 'Notion turned down the key. Connect again with a new one.' : e.status === 404 ? "Can't open your Trades database. In Notion: … → Connections → add your Wick integration." : e.message;
      log('notion sync: ' + e.message);
    } finally {
      st.busy = false; st.lastRun = Date.now();
      st.lastSent += sent;
      st.pending = due().filter(t => !state.pages[t.id]).length;
      if (sent || vids) log(`notion: sent ${sent} trade(s), ${vids} video(s) (${reason || 'timer'})`);
    }
  }

  /* ---------- connecting ---------- */
  async function connect({ token: tok, link, account, from }) {
    tok = String(tok || '').trim();
    if (!/^(secret_|ntn_)[A-Za-z0-9]{20,}$/.test(tok)) throw new Error('That doesn\'t look like a Notion integration secret (it starts with ntn_ or secret_).');
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows can't encrypt the key on this PC, so Wick won't store it.");
    const m = String(link || '').match(/[0-9a-fA-F]{32}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/);
    if (!m) throw new Error("Couldn't find a database in that link. Open the Trades database in Notion, then Share → Copy link.");
    const dbId = m[0].replace(/-/g, '');
    let me, db;
    try { me = await api('GET', '/v1/users/me', null, tok); } catch (e) { throw new Error('Notion turned down that key: ' + e.message); }
    try { db = await api('GET', `/v1/databases/${dbId}`, null, tok); } catch (e) { throw new Error("Can't open that database. In Notion, open it, click … → Connections, and add your integration. (" + e.message + ')'); }
    const lim = me && me.bot && me.bot.workspace_limits && +me.bot.workspace_limits.max_file_upload_size_in_bytes;
    const now = Date.now(), day = new Date(); day.setHours(0, 0, 0, 0);
    const since = from === 'all' ? 0 : from === 'month' ? new Date(day.getFullYear(), day.getMonth(), 1).getTime() : from === 'today' ? day.getTime() : now;
    cfg = { tokenEnc: safeStorage.encryptString(tok).toString('base64'), databaseId: dbId, dbTitle: ((db.title || [])[0] || {}).plain_text || 'Trades', account: account || 'Live', since, maxBytes: lim || 5242880, connectedAt: now };
    writeJson(cfgPath, cfg);
    if (state.db !== dbId) { state = { db: dbId, pages: {}, videos: {} }; save(); }
    index = null; st.error = ''; st.note = '';
    importOld();
    setTimeout(() => sync('connected'), 500);
  }
  function disconnect() {
    cfg = null; try { fs.unlinkSync(cfgPath); } catch (e) {}
    st.error = ''; st.pending = 0;                 // the sent-trades list stays, so connecting again doesn't send them twice
  }

  /* ---------- the old PowerShell sync (TV-Notion-Sync.ps1) ---------- */
  function oldSetup() {
    if (!OLD_DIR) return null;
    const c = readJson(path.join(OLD_DIR, 'notion-sync.json'), null);
    return c && c.databaseId ? c : null;
  }
  // trades the old script already sent are not sent again, and its 5-minute task is switched off (it would send them twice)
  function importOld() {
    const c = oldSetup(); if (!c) return;
    if (c.databaseId.replace(/-/g, '') === cfg.databaseId) {
      const s = readJson(path.join(OLD_DIR, 'notion-sync-state.json'), null);
      if (s && s.pages) for (const [k, v] of Object.entries(s.pages)) if (!state.pages[k]) state.pages[k] = v;
      if (s && s.videos) for (const [k, v] of Object.entries(s.videos)) if (!state.videos[k]) state.videos[k] = v;
      save();
    }
    if (process.platform === 'win32') execFile('schtasks', ['/Change', '/TN', OLD_TASK, '/DISABLE'], { windowsHide: true }, err => {
      if (!err) { st.note = 'Your old Notion sync task is switched off; Wick sends trades now.'; log('notion: old "Wick Notion Sync" task disabled'); }
    });
  }
  // use the key you saved with the old script (Windows decrypts it for your login only)
  function useOld({ from }) {
    const c = oldSetup(); if (!c || !c.tokenEnc) return Promise.reject(new Error('No earlier Notion setup found.'));
    const ps = `$c = Get-Content -Raw -LiteralPath '${path.join(OLD_DIR, 'notion-sync.json').replace(/'/g, "''")}' | ConvertFrom-Json; $s = ConvertTo-SecureString $c.tokenEnc; $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b)`;
    return new Promise((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000 }, (err, out) => {
      if (err) return no(new Error("Couldn't read the earlier key. Paste it instead."));
      ok(connect({ token: String(out).trim(), link: c.databaseId, account: c.account === 'Prop / Funded' ? 'Prop / Funded' : (c.account || 'Live'), from }));
    }));
  }

  function status() {
    const old = oldSetup();
    return { connected: !!(cfg && cfg.databaseId && cfg.tokenEnc), db: cfg && cfg.dbTitle, account: cfg && cfg.account, since: cfg && cfg.since,
      busy: st.busy, lastRun: st.lastRun, sent: Object.values(state.pages).filter(v => v && v !== 'skip').length,
      skipped: Object.values(state.pages).filter(v => v === 'skip').length, pending: st.pending, error: st.error, note: st.note,
      oldFound: !!(old && old.tokenEnc), oldDb: old ? old.databaseId : null };
  }
  function setAccount(a) { if (cfg) { cfg.account = a; writeJson(cfgPath, cfg); } }

  // every minute: only talks to Notion when a trade (or its video) hasn't been sent yet
  setInterval(() => sync('timer').catch(() => {}), 60000);
  setTimeout(() => sync('start').catch(() => {}), 15000);
  return { connect, disconnect, useOld, sync, status, setAccount, _props: props };
}
module.exports = { createNotionSync };
