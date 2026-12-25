// Wick app: runs in the tray, opens the TradingView desktop app with Wick loaded, and keeps one
// journal, one set of settings and one lockout for Chrome and the desktop app.
'use strict';
const { app, BrowserWindow, Tray, Menu, dialog, shell, Notification, nativeImage, net, screen, powerMonitor, safeStorage } = require('electron');
const { createNotionSync } = require('./src/notion');
const fs = require('fs');
const path = require('path');
const { Store } = require('./src/store');
const { startServer } = require('./src/server');
const { scriptManager } = require('./src/script');
const { tradingView } = require('./src/tv');
const { createAuth } = require('./src/auth');
const { createReporter } = require('./src/report');

app.setAppUserModelId('com.antoniog06.wick');
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const userDir = process.env.WICK_DATA_DIR || app.getPath('userData');
const dataDir = path.join(userDir, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const logFile = path.join(userDir, 'wick.log');
function log(m) {
  const line = `${new Date().toISOString()}  ${m}\n`;
  try { if (fs.existsSync(logFile) && fs.statSync(logFile).size > 2e6) fs.renameSync(logFile, logFile + '.old'); fs.appendFileSync(logFile, line); } catch (e) {}
  if (!app.isPackaged) process.stdout.write(line);
}
process.on('uncaughtException', e => { log('crash: ' + (e && e.stack || e)); try { reporter && reporter.error({ where: 'app', msg: e && e.message, stack: e && e.stack }); } catch (x) {} });

const store = new Store(dataDir);
let notion = null, notionMsg = '', auth = null, reporter = null, reportAsk = 0;
store.log = log;
const savePrefs = () => store.write('app.json', store.prefs);
const script = scriptManager({ bundled: path.join(__dirname, 'wick.user.js'), cacheFile: path.join(userDir, 'wick.user.js'), fetch: (u, o) => net.fetch(u, o), log });
// Wick only loads into TradingView for signed-in testers (see src/auth.js)
const tv = tradingView({ prefs: store.prefs, savePrefs, script, log, attach: l => server && server.attach(l), canInject: () => !auth || auth.allowed() });
const icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
const update = { state: 'idle', version: '', pct: 0, error: '' };
const newsCache = { at: 0, body: null };
const notified = new Map();
let win = null, tray = null, server = null, quitting = false, toldTray = !!store.prefs.toldTray;

/* ---------- window ---------- */
let titleBar = { color: '#15171e', symbolColor: '#c9cdd6', height: 52 };
function makeWindow() {
    win = new BrowserWindow({
      width: 1200, height: 820, minWidth: 820, minHeight: 420, title: 'Wick', icon, backgroundColor: '#15171e', show: false,
      // Wick draws its own title bar (Windows keeps its own minimize / maximize / close buttons)
      titleBarStyle: 'hidden', titleBarOverlay: process.platform === 'win32' ? titleBar : false,
      autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false }
    });
    win.removeMenu();
    win.loadURL(`${server.url}/home`);
    // links (like the releases page) open in your browser
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
    win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(server.url)) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
    win.on('close', e => {
      if (quitting) return;
      e.preventDefault();
      win.hide();
      if (!toldTray && Notification.isSupported()) {
        toldTray = store.prefs.toldTray = true; savePrefs();
        new Notification({ title: 'Wick is still running', body: 'It keeps your journal and lockout working in the tray. Right-click the tray icon to quit.', icon }).show();
      }
    });
    win.on('closed', () => { win = null; });
}
function showWindow() {
  if (!win) { makeWindow(); win.once('ready-to-show', () => win.show()); return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

/* ---------- tray ---------- */
function buildTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'build', 'tray.png')));
  tray.setToolTip('Wick');
  tray.on('click', showWindow);
  refreshTray();
}
function refreshTray() {
  if (!tray) return;
  const s = tv.state;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Wick', click: showWindow },
    ...(auth && !auth.allowed() ? [{ label: 'Sign in to Wick…', click: showWindow }] : []),
    { label: s.linked ? 'Show TradingView' : 'Open TradingView with Wick', enabled: s.found || !s.path, click: () => openTradingView() },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: !!store.prefs.login, click: i => setPref('login', i.checked) },
    { label: update.state === 'ready' ? `Restart to update (v${update.version})` : 'Check for updates', click: () => update.state === 'ready' ? installUpdate() : checkUpdate(true) },
    { type: 'separator' },
    { label: 'Quit Wick', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.setToolTip(`Wick · ${s.linked ? `TradingView open (${s.charts} chart${s.charts === 1 ? '' : 's'})` : 'TradingView closed'}`);
}

/* ---------- preferences ---------- */
function applyLogin() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!store.prefs.login, args: ['--hidden'] });
}
function setPref(key, on) {
  if (!['tvOnStart', 'tvWatch', 'login', 'errorReports'].includes(key)) return;
  store.prefs[key] = !!on; savePrefs();
  if (key === 'login') applyLogin();
  refreshTray(); server && server.status(true);
}

/* ---------- TradingView ---------- */
let opening = false;
async function openTradingView() {
  if (opening) return; opening = true;
  try {
    if (await tv.portUp()) { await tv.bringToFront(); return; }
    if (!(await tv.find())) {
      const r = await dialog.showMessageBox({ type: 'info', title: 'Wick', message: "The TradingView desktop app isn't installed on this PC.", detail: 'Install it from tradingview.com/desktop, then open it from Wick.', buttons: ['Open download page', 'OK'], defaultId: 0 });
      if (r.response === 0) shell.openExternal('https://www.tradingview.com/desktop/');
      return;
    }
    if (await tv.isRunning()) {
      const r = await dialog.showMessageBox(win && win.isVisible() ? win : null, { type: 'question', title: 'Wick', message: 'TradingView is open without Wick.',
        detail: 'Close it and reopen it with Wick? Your positions and orders stay at your broker; only the window restarts.', buttons: ['Reopen with Wick', 'Not now'], defaultId: 0, cancelId: 1 });
      if (r.response !== 0) return;
      await tv.closeIt();
    }
    await tv.launch();
    await tv.refresh();
  } catch (e) {
    log('open TradingView failed: ' + e.message);
    dialog.showMessageBox({ type: 'warning', title: 'Wick', message: "Couldn't open TradingView with Wick.", detail: e.message + '\n\nIf it keeps happening, quit TradingView fully (including its tray icon) and try again.' });
  } finally { opening = false; refreshTray(); server && server.status(true); }
}
let warnedPid = false;
async function watchTradingView() {
  const was = JSON.stringify(tv.state);
  await tv.refresh();
  // TradingView opened from its own shortcut can't load Wick: offer to reopen it.
  if (tv.state.running && !tv.state.linked) {
    if (!warnedPid && store.prefs.tvWatch !== false && Notification.isSupported()) {
      warnedPid = true;
      const n = new Notification({ title: 'TradingView is open without Wick', body: 'Click to reopen it with Wick (your positions stay at your broker).', icon });
      n.on('click', () => openTradingView()); n.show();
    }
  } else if (!tv.state.running) warnedPid = false;
  if (JSON.stringify(tv.state) !== was) { refreshTray(); server && server.status(true); }
}

/* ---------- updates ---------- */
let updater = null;
// The updater's own settings file (installed next to Wick). An install that was cut off (crash, power loss) can leave it
// filled with zeros, and then every update check fails ("null byte is not allowed in input"). Rewrite it when it's bad.
const FEED = { provider: 'github', owner: 'antoniog06', repo: 'tv-wallpaper', releaseType: 'release' };
const UPDATE_YML = 'owner: antoniog06\nrepo: tv-wallpaper\nprovider: github\nreleaseType: release\nupdaterCacheDirName: wick-updater\n';
function repairUpdateConfig() {
  try {
    const f = path.join(process.resourcesPath, 'app-update.yml');
    let txt = null; try { txt = fs.readFileSync(f, 'utf8'); } catch (e) {}
    if (txt && !txt.includes('\0') && /provider:\s*github/.test(txt) && /repo:\s*tv-wallpaper/.test(txt)) return false;
    fs.writeFileSync(f, UPDATE_YML); log('update: repaired app-update.yml');
    return true;
  } catch (e) { log('update: could not repair app-update.yml: ' + e.message); return false; }
}
let repairTried = false;
function setupUpdater() {
  if (!app.isPackaged) return;
  repairUpdateConfig();
  try { updater = require('electron-updater').autoUpdater; } catch (e) { log('updater unavailable: ' + e.message); return; }
  try { updater.setFeedURL(FEED); } catch (e) { log('update: setFeedURL failed: ' + e.message); }   // doesn't depend on that file for the check
  updater.autoDownload = true; updater.autoInstallOnAppQuit = true;
  updater.logger = { info: m => log('update: ' + m), warn: m => log('update warn: ' + m), error: m => log('update error: ' + m), debug: () => {} };
  const set = (o) => { Object.assign(update, o); refreshTray(); server && server.status(true); };
  updater.on('checking-for-update', () => { if (update.state !== 'ready' && !installing) set({ state: 'checking' }); });
  updater.on('update-available', i => { if (update.state === 'ready' && update.version === i.version && !installing) return; set({ state: 'downloading', version: i.version, pct: 0 }); });
  updater.on('update-not-available', () => { if (update.state !== 'ready' && !installing) set({ state: 'none' }); });
  updater.on('download-progress', p => set({ state: 'downloading', pct: p.percent }));
  updater.on('update-downloaded', i => {
    const again = update.state === 'ready' && update.version === i.version;
    set({ state: 'ready', version: i.version, note: '' });
    if (installing || again) return;
    if (Notification.isSupported()) { const n = new Notification({ title: `Wick ${i.version} is ready`, body: 'It installs when Wick restarts. Click to restart now.', icon }); n.on('click', installUpdate); n.show(); }
  });
  updater.on('error', e => {
    const msg = String(e && e.message || e).split('\n')[0];
    // a damaged settings file: fix it and try once more by itself
    if (!repairTried && /null byte|YAML|app-update|unexpected end|end of the stream/i.test(msg)) { repairTried = true; repairUpdateConfig(); setTimeout(() => updater.checkForUpdates().catch(() => {}), 1500); return; }
    if (update.state === 'ready' && !installing) return;
    set({ state: 'error', error: msg });
  });
}
function checkUpdate() { script.update(); if (updater) updater.checkForUpdates().catch(() => {}); else { update.state = 'none'; server && server.status(true); } }
// Restart to update always installs the NEWEST release: if another one came out after the download, it's fetched first,
// so missed updates take one restart instead of one per version.
let installing = false;
async function installUpdate() {
  if (!updater || update.state !== 'ready' || installing) return;
  installing = true;
  const had = update.version;
  try {
    Object.assign(update, { state: 'downloading', pct: 0, note: 'Making sure this is the newest version…' }); refreshTray(); server && server.status(true);
    const within = (p, ms) => { let t; return Promise.race([p, new Promise(r => { t = setTimeout(() => r(null), ms); })]).finally(() => clearTimeout(t)); };
    const res = await within(updater.checkForUpdates(), 20000);                 // offline? install what's already downloaded
    if (res && res.downloadPromise) await within(res.downloadPromise, 10 * 60000);
    log(`update: installing ${(res && res.updateInfo && res.updateInfo.version) || had} (had ${had} downloaded)`);
  } catch (e) { log('update: newest-version check failed, installing ' + had + ': ' + (e && e.message)); }
  quitting = true; store.flush(); updater.quitAndInstall(true, true);
}

/* ---------- start ---------- */
app.on('second-instance', () => showWindow());
app.on('window-all-closed', e => { /* stay in the tray */ });
app.on('before-quit', () => { quitting = true; try { store.flush(); } catch (e) {} });

app.whenReady().then(async () => {
  log(`Wick ${app.getVersion()} starting (script v${script.version()})`);
  notion = createNotionSync({ store, dataDir, log, safeStorage });
  auth = createAuth({ userDir, safeStorage, log, version: app.getVersion(), fetchFn: (u, o) => net.fetch(u, o), openExternal: u => shell.openExternal(u),
    onChange: () => { refreshTray(); server && server.status(true); if (auth.allowed()) tv.refresh().catch(() => {}); } });
  // what a bug report says about this PC: versions, what's linked and which switches are on (names only, no values)
  const switches = (o, pre) => Object.entries(o || {}).flatMap(([k, v]) => v === true ? [pre + k] : v && typeof v === 'object' && !Array.isArray(v) && !pre.includes('.') ? switches(v, pre + k + '.') : []);
  reporter = createReporter({ userDir, logFile, auth, log, version: app.getVersion(), prefs: store.prefs, info: () => {
    const c = server ? server.counts() : {}, SHOW = ['candles', 'sounds', 'ind', 'extras', 'draw', 'risk', 'prop', 'rec', 'size', 'trading'];
    return { script: script.version(), tv: tv.state.linked ? `open with Wick, ${tv.state.charts} chart window(s)` : tv.state.running ? 'open without Wick' : 'closed', clients: `${c.desktop || 0} TradingView app, ${c.browser || 0} Chrome`,
      on: SHOW.flatMap(k => switches(((store.settings || {}).data || {})[k], k + '.')).filter(k => /^[\w.]{1,40}$/.test(k) && !/\d{4}/.test(k)).slice(0, 80) };
  } });
  try {
    server = await startServer({
      store, script, log,
      homeHtml: () => fs.readFileSync(path.join(__dirname, 'home.html'), 'utf8'),
      hooks: {
        status: () => ({ auth: auth ? auth.status() : null, notion: notion ? { ...notion.status(), msg: notionMsg } : null, appVersion: app.getVersion(), scriptVersion: script.version(), tv: { ...tv.state }, update: { ...update }, prefs: { tvOnStart: !!store.prefs.tvOnStart, tvWatch: store.prefs.tvWatch !== false, login: !!store.prefs.login, errorReports: store.prefs.errorReports !== false }, reportAsk, dataDir }),
        // Alt+Shift+W in TradingView (or an older Wick's dock request) brings the Wick window forward
        // TradingView's economic calendar for the Wick app window (the page itself isn't on tradingview.com)
        news: async search => {
          const now = Date.now();
          if (newsCache.body && now - newsCache.at < 5 * 60000) return newsCache.body;
          const r = await net.fetch('https://economic-calendar.tradingview.com/events' + search, { headers: { Origin: 'https://www.tradingview.com', Referer: 'https://www.tradingview.com/' } });
          if (!r.ok) { log('news calendar: HTTP ' + r.status); return null; }
          newsCache.body = await r.text(); newsCache.at = now;
          return newsCache.body;
        },
        show: () => { log('window brought forward from TradingView'); showWindow(); },
        // one Windows notification per alert, even if Chrome and the TradingView app both saw it
        notify: m => {
          const key = String(m.key || ''), now = Date.now();
          if (key && notified.get(key) > now - 15000) return;
          if (key) notified.set(key, now);
          for (const [k, t] of notified) if (t < now - 60000) notified.delete(k);
          try { if (Notification.isSupported()) { const n = new Notification({ title: String(m.title || 'Wick alert').slice(0, 120), body: String(m.body || '').slice(0, 300), icon }); n.on('click', () => { if (m.reload && tv.reloadCharts) tv.reloadCharts(); else if (tv.bringToFront) tv.bringToFront(); }); n.show(); } } catch (e) { log('notify failed: ' + e.message); }
          log('alert: ' + (m.title || '') + ' — ' + (m.body || ''));
        },
        report: () => { reportAsk = Date.now(); showWindow(); server && server.status(true); },
        error: e => reporter && reporter.error(e),
        command: async (m, ws) => {
          if (m.name === 'theme') {
            titleBar = m.light ? { color: '#f6f7fb', symbolColor: '#3b3f4a', height: 52 } : { color: '#15171e', symbolColor: '#c9cdd6', height: 52 };
            if (win && process.platform === 'win32') try { win.setTitleBarOverlay(titleBar); } catch (e) {}
            return;
          }
          // tester sign-in (Discord opens in your browser; the email code is typed in the Wick window)
          if (m.name === 'authDiscord') return auth.startDiscord();
          if (m.name === 'authEmail') return auth.emailStart(m.email);
          if (m.name === 'authCode') return auth.emailVerify(m.code);
          if (m.name === 'authCancel') return auth.cancel();
          if (m.name === 'authRetry') return auth.check();
          if (m.name === 'authSignOut') return auth.signOut();
          if (m.name === 'openTv') { if (!auth.allowed()) { showWindow(); return; } return openTradingView(); }
          // the report form in the Wick window
          if (m.name === 'reportDetails') return void ws.send(JSON.stringify({ t: 'reportDetails', text: reporter.details() }));
          if (m.name === 'reportSend') { const r = await reporter.bug(m).catch(e => ({ ok: false, msg: e.message })); ws.send(JSON.stringify({ t: 'reportDone', ...r })); return; }
          if (m.name === 'pref') return setPref(m.key, m.on);
          if (m.name === 'checkUpdate') return checkUpdate();
          if (m.name === 'installUpdate') return installUpdate();
          if (m.name === 'openData') return shell.openPath(dataDir);
          // Notion: the key is typed by you in the Wick window and stored encrypted by Windows
          if (m.name === 'notionConnect') { notionMsg = ''; return notion.connect(m).catch(e => { notionMsg = e.message; }); }
          if (m.name === 'notionUseOld') { notionMsg = ''; return notion.useOld(m).catch(e => { notionMsg = e.message; }); }
          if (m.name === 'notionSync') return notion.sync('button');
          if (m.name === 'notionAccount') return notion.setAccount(String(m.account || 'Live'));
          if (m.name === 'notionDisconnect') return notion.disconnect();
        }
      }
    });
  } catch (e) {
    dialog.showErrorBox('Wick', `Wick couldn't start its local link (port 47823 is in use).\n\n${e.message}`);
    app.exit(1); return;
  }
  log('link ready at ' + server.url);
  auth.start();
  buildTray();
  applyLogin();
  setupUpdater();
  if (!process.argv.includes('--hidden')) showWindow();
  await tv.refresh(); refreshTray();
  if (store.prefs.tvOnStart && !tv.state.linked) openTradingView();
  setInterval(watchTradingView, 2500);
  script.update();
  setInterval(() => script.update(), 5 * 60000);
  // check every 30 minutes; if a newer release appears while one is waiting, the newer one is downloaded and replaces it
  // updates: every 5 minutes, plus right away when the PC wakes up or you open the Wick window (at most once a minute)
  if (updater) {
    let lastCheck = 0;
    const quick = () => { if (installing || Date.now() - lastCheck < 60000) return; lastCheck = Date.now(); updater.checkForUpdates().catch(() => {}); script.update(); };
    setTimeout(quick, 8000); setInterval(quick, 5 * 60000);
    try { powerMonitor.on('resume', () => setTimeout(quick, 15000)); powerMonitor.on('unlock-screen', () => setTimeout(quick, 5000)); } catch (e) {}
    app.on('browser-window-focus', quick);
  }
});
