// ==UserScript==
// @name         Wick
// @namespace    tvwp
// @version      3.34.33
// @description  Wick for TradingView: wallpapers, candle colors, order sounds, trade journal with chart video, daily limits and lockout. Runs only on your device.
// @match        https://*.tradingview.com/*
// @run-at       document-start
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/antoniog06/tv-wallpaper/main/tvwp.user.js
// @downloadURL  https://raw.githubusercontent.com/antoniog06/tv-wallpaper/main/tvwp.user.js
// ==/UserScript==

(() => {
  'use strict';
  if (window.__tvwpLoaded) return;
  const VERSION = '3.34.33';
  window.__tvwpLoaded = VERSION;

  // Problems inside Wick: shown in the console, and passed to the Wick app (when linked), which takes out private
  // details and sends an error report. TradingView's own errors are left alone.
  const wickErrs = { seen: new Set(), wait: [], send: null };
  function wickErr(where, e) {
    try {
      if (!e || typeof e !== 'object' || !e.message) return;
      const m = { t: 'err', where, msg: `${e.name || 'Error'}: ${e.message}`.slice(0, 500), stack: String(e.stack || '').slice(0, 3000) }, k = where + m.msg.replace(/\d+/g, '#');
      if (wickErrs.seen.has(k) || wickErrs.seen.size >= 20) return;
      wickErrs.seen.add(k);
      if (!wickErrs.send || !wickErrs.send(m)) wickErrs.wait.push(m);
    } catch (x) {}
  }
  function wickWarn(...a) { console.warn(...a); const e = a.find(x => x instanceof Error); if (e) wickErr(String(a[0]).replace('[Wick]', '').trim(), e); }
  // an uncaught error counts as Wick's only when Wick's own code is where it happened
  const WICK_FILE = /wick-script\.js|\/wick\.user\.js|tampermonkey|userscript\.html/i;
  const wickOwn = e => { const l = String(e && e.stack || '').split('\n').find(x => /^\s*at /.test(x)); return !!l && WICK_FILE.test(l); };
  window.addEventListener('error', e => { if (e.error && wickOwn(e.error)) wickErr('uncaught', e.error); });
  window.addEventListener('unhandledrejection', e => { if (e.reason && wickOwn(e.reason)) wickErr('uncaught promise', e.reason); });

  // TradingView treats typed keys as chart shortcuts (a number opens its timeframe box), which
  // swallows typing in our boxes. While you're typing in one of our fields, keep the keys away
  // from TradingView. Registered first thing, so it runs before TradingView's own key handling.
  function inOurField(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const host = document.getElementById('tvwp-host'), draw = document.getElementById('tvwp-draw-ui');
    if (!((host && path.includes(host)) || (draw && path.includes(draw)))) return false;
    const t = path[0];
    return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
  }
  // Anything inside Wick's drawing dialogs / pop-ups (Settings, Create alert, colors…): keys belong to them, not to
  // TradingView (a letter would open its symbol search). Their own Esc / Enter go through __tvwpKey.
  function inDrawPanel(e) {
    const draw = document.getElementById('tvwp-draw-ui');
    if (!draw) return false;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    return path.includes(draw) && path.some(n => n && n.classList && (n.classList.contains('dlg') || n.classList.contains('pop')));
  }
  function ourKeyHook(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    for (const n of path) { if (n && typeof n.__tvwpKey === 'function') { n.__tvwpKey(e); return; } if (n && n.id === 'tvwp-draw-ui') return; }
  }
  // If TradingView got to a key first and swallowed it, put the character into our box ourselves.
  function typeSwallowed(e) {
    if (e.type !== 'keydown' || !e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.__tvwpTyped) return;
    const t = e.composedPath()[0];
    if (!t || t.tagName !== 'INPUT' || t.type !== 'text') return;
    const a = t.selectionStart ?? t.value.length, z = t.selectionEnd ?? a;
    if (e.key.length === 1) t.setRangeText(e.key, a, z, 'end');
    else if (e.key === 'Backspace') { if (a !== z) t.setRangeText('', a, z, 'end'); else if (a > 0) t.setRangeText('', a - 1, a, 'end'); }
    else if (e.key === 'Delete') { if (a !== z) t.setRangeText('', a, z, 'end'); else t.setRangeText('', a, a + 1, 'end'); }
    else if (e.key === 'Enter') { if (t.__tvwpDirty) { t.__tvwpDirty = false; t.dispatchEvent(new Event('change', { bubbles: true })); } e.__tvwpTyped = true; return; }
    else return;
    e.__tvwpTyped = true;
    t.__tvwpDirty = true;                       // so leaving the box still saves it
    t.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // Remember whether your last click was inside our window or on the chart. While you're working in
  // our window, keys don't trigger TradingView's chart shortcuts (like a number opening the timeframe box).
  let inOurWindow = false;
  window.addEventListener('pointerdown', e => {
    const host = document.getElementById('tvwp-host');
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const panel = host && host.shadowRoot && host.shadowRoot.querySelector('.panel');
    inOurWindow = !!(panel && path.includes(panel));
  }, true);
  function inOurWindowNow() {
    const host = document.getElementById('tvwp-host');
    const panel = host && host.shadowRoot && host.shadowRoot.querySelector('.panel');
    return inOurWindow && !!panel && panel.classList.contains('open');
  }
  for (const ev of ['keydown', 'keypress', 'keyup']) {
    window.addEventListener(ev, e => {
      if (inOurField(e) || inDrawPanel(e)) { if (e.type === 'keydown') ourKeyHook(e); typeSwallowed(e); e.stopImmediatePropagation(); return; }
      // Our own shortcuts (Alt+Shift+…) still work; everything else stays away from the chart.
      if (inOurWindowNow() && !(e.altKey && e.shiftKey)) e.stopImmediatePropagation();
    }, true);
  }

  /* =========================================================
   * Settings (localStorage, synced across tabs)
   * ======================================================= */
  const DEFAULTS = {
    wall: { enabled: true, opacity: 0.55, blend: 'lighten', fit: 'cover', currentId: null, zoom: 1, posX: 0.5, posY: 0.5, dim: 0, blur: 0, perPanel: {}, used: {}, autoDim: false, tint: false },
    candles: {
      enabled: false, up: '#00ff9c', upA: 1, down: '#ff2e88', downA: 1,
      separate: false, borderUp: '#00ff9c', borderDown: '#ff2e88', wickUp: '#00ff9c', wickDown: '#ff2e88',
      volume: true
    },
    rec: { on: false, video: false, quality: '720', keep: 25, folderOn: false, folderName: '' },
    risk: { lockOn: false, maxLoss: 500, maxTrades: 0, profitLock: 0, warnPct: 80, newsLock: false, counter: true, counterPos: null, symOnly: '',
      sizeMode: 'usd', sizeRisk: 200, sizePct: 1, sizeStop: 20, sizeUnit: 'ticks', sizeSym: '', sizeStopMode: 'auto', sizeAtr: 1, sizeView: 'simple', simplePts: 0, simpleManual: false },
    prop: { on: false, start: 50000, dd: 2500, ddType: 'eod', stopAtStart: true, daily: 0, target: 3000, maxQty: 0, lockNear: 0, enforce: true, consistency: 0, planDays: 0, bestDay: 0, consLock: false, stopOffset: 0, preset: '' },
    news: { on: true, mins: 15, medium: false, sound: true, around: 2 },
    extras: { allOff: false, hideAds: true, streamer: false, streamerChart: true, streamerTicks: false, hideQty: false, oco: false, fastMs: 0, buyColor: '', sellColor: '', eod: 'traded', eodClose: '17:00', streamerStyle: 'blur', brk: true, brkMode: 'ticks', brkRight: 300, paperTv: false },
    ind: { list: [], paused: false },
    draw: { on: true, useTv: true, bar: true, barPos: null, last: {}, templates: {}, hideAll: false, hiddenSyms: [], customColors: [], magnet: false, magnetMode: 'weak' },
    sounds: {
      enabled: true, volume: 0.8, oneForAll: false, all: 'tone:chime', muteTV: false,
      slots: {
        market: { on: true, s: 'tone:cash' }, limit: { on: true, s: 'tone:chime' },
        stop: { on: true, s: 'tone:alarm' }, stopLimit: { on: true, s: 'tone:alarm' },
        takeProfit: { on: true, s: 'tone:success' }, stopLoss: { on: true, s: 'tone:error' },
        trailing: { on: true, s: 'tone:ding' },
        partial: { on: false, s: 'tone:pop' }, placed: { on: false, s: 'tone:bloop' },
        cancelled: { on: false, s: 'tone:click' }, rejected: { on: true, s: 'tone:buzz' }
      }
    },
    ui: { x: null, y: null, tab: 'wall', theme: 'auto', px: null, py: null, glass: true, glassDim: 62, closed: {}, navMini: false, name: '', skinsMem: null }
  };
  function readSettings() {
    try {
      const s = JSON.parse(localStorage.getItem('tvwp_settings') || '{}');
      return {
        wall: { ...DEFAULTS.wall, ...s.wall },
        candles: { ...DEFAULTS.candles, ...s.candles },
        extras: { ...DEFAULTS.extras, ...s.extras },
        rec: { ...DEFAULTS.rec, ...s.rec },
        risk: { ...DEFAULTS.risk, ...s.risk },
        prop: { ...DEFAULTS.prop, ...s.prop },
        news: { ...DEFAULTS.news, ...s.news },
        ind: { list: Array.isArray(s.ind && s.ind.list) ? s.ind.list : [], paused: !!(s.ind && s.ind.paused) },
        draw: { ...DEFAULTS.draw, ...(s.draw || {}), last: { ...((s.draw && s.draw.last) || {}) }, templates: { ...((s.draw && s.draw.templates) || {}) } },
        sounds: (() => {
          const d = DEFAULTS.sounds, u = s.sounds || {}, slots = {};
          for (const k of Object.keys(d.slots)) slots[k] = { ...d.slots[k], ...((u.slots || {})[k] || {}) };
          return { ...d, ...u, slots };
        })(),
        ui: { ...DEFAULTS.ui, ...s.ui }
      };
    } catch (e) {
      return JSON.parse(JSON.stringify(DEFAULTS));
    }
  }
  let S = readSettings();
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('tvwp') : null;
  function save(part) {
    try { localStorage.setItem('tvwp_settings', JSON.stringify(S)); } catch (e) {}
    if (part) {
      bc && bc.postMessage({ type: part });
      const at = Date.now();
      try { localStorage.setItem('tvwp_settings_at', String(at)); } catch (e) {}
      bridgeSend({ t: 'settings', data: shareable(S), at, part });
    }
  }
  // Trade recording keeps going while the daily lockout is on, even with "Turn everything off" (the lockout counts trades from it).
  function recActive() { return !!S.rec.on && (!S.extras.allOff || !!S.risk.lockOn); }
  const WICK_HOME = !!window.__wickHome;     // the Wick app's own window (no TradingView there)
  const IN_APP = !WICK_HOME && /Electron|TradingView\//i.test(navigator.userAgent);
  const BRIDGE_PORT = 47823, BRIDGE_WS = `ws://127.0.0.1:${BRIDGE_PORT}/wick`, BRIDGE_HTTP = `http://127.0.0.1:${BRIDGE_PORT}`;
  const VIA_CDP = !WICK_HOME && window.__wickHost === 'app';
  const bridge = { ws: null, up: false, synced: false, tries: 0, timer: 0, videos: new Set(), walls: new Set(), uploading: new Set(), sending: Promise.resolve(), status: null };
  // Settings that stay with each window: where the panel sits and folder access. (Wallpapers are shared through the app.)
  const LOCAL_KEYS = { ui: ['x', 'y', 'px', 'py', 'tab', 'appLink'], wall: [], draw: ['barPos'], rec: ['folderOn', 'folderName'], prop: ['curAcct'] };   // (each window has its own current account)

  /* =========================================================
   * Candle colors: swap colors as the chart draws them
   * ======================================================= */
  function parseColor(v) {
    if (typeof v !== 'string') return null;
    const s = v.trim().toLowerCase();
    if (s[0] === '#') {
      let h = s.slice(1);
      if (h.length === 3 || h.length === 4) h = [...h].map(c => c + c).join('');
      if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) return null;
      const n = parseInt(h.slice(0, 6), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255, h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1];
    }
    const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s);
    if (!m) return null;
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3]), a];
  }

  // Money amounts: "+125.00 USD", "-$40", "1,250.50 €" (prices on the axis have no currency, so they stay)
  const MONEY_RE = /[+−\-]?\s?(?:[$€£¥]\s?[\d.,]*\d[KMB]?|[\d.,]*\d[KMB]?\s?(?:USD|EUR|GBP|JPY|AUD|CAD|CHF|USDT|USDC|[$€£¥]|ticks?\b|pips?\b|points?\b|pts\b))/;
  const MONEY_RE_G = new RegExp(MONEY_RE.source, 'g');
  // Cash only (no ticks/points): what the chart hides in Streamer mode unless "hide ticks too" is on
  const CASH_RE = /[+−\-]?\s?(?:[$€£¥]\s?[\d.,]*\d[KMB]?|[\d.,]*\d[KMB]?\s?(?:USD|EUR|GBP|JPY|AUD|CAD|CHF|USDT|USDC|[$€£¥]))/;
  const CASH_RE_G = new RegExp(CASH_RE.source, 'g');
  // Contract counts of your open positions and working orders, so the chart can hide them on position/order lines
  let QTY_SET = new Set();
  const paneCache = new WeakMap();
  function onPane(ctx) {           // the chart area, not the price or time axis
    const c = ctx && ctx.canvas;
    if (!c || typeof c.closest !== 'function') return false;
    let v = paneCache.get(c);
    if (v === undefined) { v = !c.closest('[class*="price-axis"], [class*="time-axis"], [class*="priceAxis"], [class*="timeAxis"]'); paneCache.set(c, v); }
    return v;
  }
  const DEFAULT_UP = ['#089981', '#26a69a', '#22ab94'];
  const DEFAULT_DOWN = ['#f23645', '#ef5350', '#f7525f'];
  let lookup = null;           // Map "r,g,b" -> { t: [r,g,b,a], srcA }
  const cache = new Map();
  let detected = {};

  function translate(v) {
    if (!lookup || typeof v !== 'string') return v;
    let out = cache.get(v);
    if (out !== undefined) return out;
    out = v;
    const p = parseColor(v);
    if (p) {
      const e = lookup.get(p[0] + ',' + p[1] + ',' + p[2]);
      if (e) {
        const ratio = e.srcA > 0 ? p[3] / e.srcA : 1;
        // ratio well below 1 = a faded copy of the candle color, i.e. volume bars
        if (S.candles.volume || ratio > 0.95) {
          const a = Math.min(1, Math.round(e.t[3] * ratio * 1000) / 1000);
          out = `rgba(${e.t[0]},${e.t[1]},${e.t[2]},${a})`;
        }
      }
    }
    if (cache.size > 4000) cache.clear();
    cache.set(v, out);
    return out;
  }

  // Remember the color the chart asked for, so text (drawings, labels) can keep it.
  const original = { fillStyle: new WeakMap(), strokeStyle: new WeakMap() };
  for (const C of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) {
    if (!C) continue;
    const setters = {};
    for (const prop of ['fillStyle', 'strokeStyle', 'shadowColor']) {
      const d = Object.getOwnPropertyDescriptor(C.prototype, prop);
      if (!d || !d.set) continue;
      setters[prop] = d.set;
      Object.defineProperty(C.prototype, prop, {
        configurable: true, enumerable: d.enumerable, get: d.get,
        set(v) {
          if (original[prop]) original[prop].set(this, v);
          d.set.call(this, translate(v));
        }
      });
    }
    // Keep the remembered colors in step with save()/restore().
    const stacks = new WeakMap();
    const save0 = C.prototype.save, restore0 = C.prototype.restore;
    C.prototype.save = function () {
      let st = stacks.get(this);
      if (!st) stacks.set(this, st = []);
      st.push([original.fillStyle.get(this), original.strokeStyle.get(this)]);
      return save0.call(this);
    };
    C.prototype.restore = function () {
      const st = stacks.get(this);
      const top = st && st.pop();
      if (top) {
        top[0] === undefined ? original.fillStyle.delete(this) : original.fillStyle.set(this, top[0]);
        top[1] === undefined ? original.strokeStyle.delete(this) : original.strokeStyle.set(this, top[1]);
      }
      return restore0.call(this);
    };
    for (const [fn, prop] of [['fillText', 'fillStyle'], ['strokeText', 'strokeStyle']]) {
      const draw = C.prototype[fn];
      const rawSet = setters[prop];
      if (!draw || !rawSet) continue;
      C.prototype[fn] = function (...args) {
        if (!S.extras.allOff && typeof args[0] === 'string') {
          const sc = S.extras.streamer && S.extras.streamerChart;
          if (sc) {
            const ticks = !!S.extras.streamerTicks;
            if ((ticks ? MONEY_RE : CASH_RE).test(args[0])) args[0] = args[0].replace(ticks ? MONEY_RE_G : CASH_RE_G, '•••••');
          }
          // contract count on position / order lines (a bare number equal to one of your open sizes)
          if ((sc || S.extras.hideQty) && QTY_SET.size && args[0].length <= 8) {
            const n = args[0].replace(/[\s+\-−,]/g, '');
            if (/^\d+(?:\.\d+)?$/.test(n) && QTY_SET.has(String(+n)) && onPane(this)) args[0] = '•';
          }
        }
        const o = lookup && original[prop].get(this);
        if (typeof o !== 'string' || translate(o) === o) return draw.apply(this, args);
        const cur = this[prop];
        rawSet.call(this, o);
        try { return draw.apply(this, args); } finally { rawSet.call(this, cur); }
      };
    }
  }
  if (window.CanvasGradient) {
    const add = CanvasGradient.prototype.addColorStop;
    CanvasGradient.prototype.addColorStop = function (o, c) { return add.call(this, o, translate(c)); };
  }

  function chartWidget() {
    try { return window.TradingViewApi._activeChartWidgetWV.value()._chartWidget; } catch (e) { return null; }
  }

  function isNeutral(v) { const p = parseColor(v); return !!p && Math.max(p[0], p[1], p[2]) - Math.min(p[0], p[1], p[2]) < 28; }
  const CANDLE_NAMES = { upColor: 'Up', downColor: 'Down', borderUpColor: 'Border up', borderDownColor: 'Border down', wickUpColor: 'Wick up', wickDownColor: 'Wick down' };
  function neutralParts(d) { return Object.keys(CANDLE_NAMES).filter(k => d[k] && isNeutral(d[k])); }
  // Sets those parts of TradingView's own candle style to colored ones, so Wick can repaint them without touching text.
  function fixNeutralCandles() {
    let n = 0;
    try {
      const cs = chartWidget().model().mainSeries().properties().childs().candleStyle.childs();
      for (const k of neutralParts(detectSources())) {
        const v = /down/i.test(k) ? '#f23645' : '#089981';
        if (cs[k] && cs[k].setValue) { cs[k].setValue(v); n++; }
      }
    } catch (e) { wickWarn('[Wick] candle colors', e); }
    applyCandles();
    return n;
  }
  // Reads the candle colors set in your TradingView chart settings (only changed by “Make them colored”).
  function detectSources() {
    const out = {};
    try {
      const st = chartWidget().model().mainSeries().properties().childs().candleStyle.state();
      for (const k of ['upColor', 'downColor', 'borderUpColor', 'borderDownColor', 'wickUpColor', 'wickDownColor']) {
        if (st[k]) out[k] = st[k];
      }
    } catch (e) {}
    return out;
  }

  function rebuildLookup() {
    cache.clear();
    const c = S.candles;
    if (!c.enabled || S.extras.allOff) { lookup = null; return; }
    const tgt = (hex, a) => { const p = parseColor(hex); return p ? [p[0], p[1], p[2], a ?? 1] : null; };
    const body = { up: tgt(c.up, c.upA), down: tgt(c.down, c.downA) };
    const border = { up: c.separate ? tgt(c.borderUp, c.upA) : body.up, down: c.separate ? tgt(c.borderDown, c.downA) : body.down };
    const wick = { up: c.separate ? tgt(c.wickUp, c.upA) : body.up, down: c.separate ? tgt(c.wickDown, c.downA) : body.down };
    const m = new Map();
    const add = (src, t) => { const p = parseColor(src); if (p && t) m.set(p[0] + ',' + p[1] + ',' + p[2], { t, srcA: p[3] }); };
    // White, black and gray are also TradingView's text, logo and grid colors: swapping them would repaint those too.
    const addC = (src, t) => { if (!isNeutral(src)) add(src, t); };
    DEFAULT_UP.forEach(h => add(h, body.up));
    DEFAULT_DOWN.forEach(h => add(h, body.down));
    const d = detected;
    addC(d.wickUpColor, wick.up); addC(d.wickDownColor, wick.down);
    addC(d.borderUpColor, border.up); addC(d.borderDownColor, border.down);
    addC(d.upColor, body.up); addC(d.downColor, body.down);
    lookup = m.size ? m : null;
  }

  function redraw() {
    const el = document.querySelector('.layout__area--center');
    if (!el) return;
    const prev = el.style.width;
    el.style.width = (el.offsetWidth - 1) + 'px';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.style.width = prev;
      window.dispatchEvent(new Event('resize'));
    }));
  }

  function applyCandles() {
    const d = detectSources();
    if (Object.keys(d).length) detected = d;
    rebuildLookup();
    redraw();
  }

  // Wait for the chart to be ready, then pick up your candle colors.
  (function waitForChart(tries) {
    const d = detectSources();
    if (Object.keys(d).length) { detected = d; rebuildLookup(); if (S.candles.enabled) redraw(); return; }
    rebuildLookup();
    if (tries < 90) setTimeout(() => waitForChart(tries + 1), 1000);
  })(0);

  /* =========================================================
   * Ad hiding (just hides the ad boxes on your screen)
   * ======================================================= */
  const AD_CSS = [
    '#charting-ad',
    '[id^="div-gpt-ad"]',
    '[id^="google_ads_iframe"]',
    'iframe[src*="googlesyndication"]',
    'iframe[src*="doubleclick"]',
    '[class*="toast-"]:has(> [class*="toastInner-"] > [id^="div-gpt-ad"])'
  ].join(',') + '{display:none!important}';
  function applyAds() {
    if (!document.documentElement) {
      // Very early in page load: try again as soon as the page exists.
      const mo = new MutationObserver(() => {
        if (document.documentElement) { mo.disconnect(); applyAds(); }
      });
      mo.observe(document, { childList: true });
      return;
    }
    let st = document.getElementById('tvwp-ads');
    if (S.extras.hideAds && !S.extras.allOff) {
      if (!st) {
        st = document.createElement('style');
        st.id = 'tvwp-ads';
        st.textContent = AD_CSS;
        document.documentElement.appendChild(st);
      }
    } else if (st) {
      st.remove();
    }
    promoWatch();
  }

  /* TradingView's own promotions: upgrade / offer pop-ups (Black Friday, "Upgrade your plan"...), offer toasts and
     the offer button in the top bar. Recognized by what they ask you to do (upgrade, see offers, go to pricing),
     not by TradingView's class names, which change. Real dialogs (settings, orders, alerts) aren't touched. */
  const PROMO_CTA = /^(explore\b.{0,40}\b(offers?|deals?|plans?)|upgrade\b.{0,25}|see (all )?(plans|offers?|deals?)|compare plans|choose (a |your )?plan|get (the |this |your )?(deal|offer|discount)|claim\b.{0,25}|start (your )?(free )?trial|try\b.{0,30}\bfree\b.{0,20}|go pro|get pro|unlock\b.{0,30}|(black friday|cyber monday)\b.{0,30}|.{0,20}\d{1,2}% off.{0,20})$/i;
  const PROMO_TEXT = /(black friday|cyber monday|upgrade your plan|in tradingview desktop|special offer|limited[- ]time (offer|deal)|current plan|recommended plan|\d{1,2}% off)/i;
  const PROMO_HREF = /tradingview\.com\/(pricing|gopro|black-friday|cyber-monday|offers?|promo)|^\/(pricing|gopro|black-friday|cyber-monday|offers?|promo)\b/i;
  const PROMO_LABEL = /^(black friday|cyber monday|upgrade|go pro|get pro|special offer|offers?|deals?|\d{1,2}% off|-\d{1,2}%)$/i;
  /* How much time Wick itself takes (ms per second) and how often TradingView's page freezes (tasks over 50 ms).
     Shown under Settings → Performance, so a slow chart can be told apart: Wick, or TradingView itself. */
  const PERF = { win: [], long: [], since: Date.now() };
  function perfRun(fn) {
    const t0 = performance.now();
    try { return fn(); } finally {
      const dt = performance.now() - t0, now = Date.now(), w = PERF.win;
      if (!w.length || now - w[w.length - 1].t >= 1000) { w.push({ t: now, ms: 0 }); if (w.length > 70) w.shift(); }
      w[w.length - 1].ms += dt;
    }
  }
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) { PERF.long.push({ t: Date.now(), ms: e.duration }); if (PERF.long.length > 500) PERF.long.shift(); } }).observe({ type: 'longtask', buffered: false }); } catch (e) {}
  function perfStats() {
    const now = Date.now(), w = PERF.win.filter(x => now - x.t < 60000), L = PERF.long.filter(x => now - x.t < 60000);
    const secs = Math.max(1, Math.min(60, (now - PERF.since) / 1000));
    return { wickMsPerSec: w.reduce((a, x) => a + x.ms, 0) / secs, freezes: L.length, freezeMs: L.reduce((a, x) => a + x.ms, 0), longest: L.reduce((a, x) => Math.max(a, x.ms), 0) };
  }
  let promoMo = null, promoQueued = false, promoHidden = 0, promoAdded = [];
  const txtOf = el => (el.textContent || '').replace(/\s+/g, ' ').trim();
  const shown = el => { if (!el.getClientRects().length) return false; const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden'; };
  // TradingView telling you the chart stopped (account in use on another device, connection lost, paused, sign in again)
  // often carries an upgrade link too. Those are never hidden: hiding one left the price frozen with no explanation.
  const NEEDS_SEEN = /disconnect|another device|other device|same time|session|reconnect|connection|connect again|inactiv|paused|are you still|still there|sign in again|log in again|logged out|signed out|refresh the page|data.*(stopp|unavailable)/i;
  let seenNoteAt = 0;
  function needsSeen(box) {
    const t = txtOf(box).slice(0, 1500);
    if (!NEEDS_SEEN.test(t)) return false;
    if (Date.now() - seenNoteAt > 300000) {   // and say so outside the chart too (the window may be behind others)
      seenNoteAt = Date.now();
      try { bridgeSend({ t: 'notify', key: 'tv-session-' + seenNoteAt, title: 'TradingView stopped the chart', body: t.slice(0, 180) }); } catch (e) {}
    }
    return true;
  }
  function isPromo(box) {
    if (needsSeen(box)) return false;
    for (const a of box.querySelectorAll('a[href]')) if (PROMO_HREF.test(a.getAttribute('href') || '')) return true;
    let cta = false;
    for (const b of box.querySelectorAll('button, a, [role="button"]')) { const t = txtOf(b); if (t && t.length <= 60 && PROMO_CTA.test(t)) { cta = true; break; } }
    return cta && PROMO_TEXT.test(txtOf(box).slice(0, 3000)) || cta && /upgrade|offer|deal|plan|trial|pro\b/i.test(txtOf(box).slice(0, 400));
  }
  // Close an ad the way you would, so TradingView knows it's gone. (An ad TradingView still counts as open can keep the
  // chart paused behind it: hiding it alone froze the price.)
  function promoCloseBtn(box) {
    let x = box.querySelector('[data-name="close"], [data-name*="close" i], [data-qa-id*="close" i], button[aria-label*="close" i], [role="button"][aria-label*="close" i], button[title*="close" i], [class*="closeButton"], [class*="close-"], [class*="close_"]');
    if (!x) {   // an icon-only button in the top-right corner
      const r = box.getBoundingClientRect();
      for (const b of box.querySelectorAll('button, [role="button"]')) { if (txtOf(b)) continue; const q = b.getBoundingClientRect(); if (q.width && q.width < 60 && q.top - r.top < 70 && r.right - q.right < 70) { x = b; break; } }
    }
    return x;
  }
  function promoTryClose(box) {
    const x = promoCloseBtn(box);
    const fire = (t, type, C) => { try { t.dispatchEvent(new C(type, { bubbles: true, cancelable: true, composed: true, button: 0, key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })); } catch (e) {} };
    if (x) { fire(x, 'pointerdown', PointerEvent); fire(x, 'mousedown', MouseEvent); fire(x, 'pointerup', PointerEvent); fire(x, 'mouseup', MouseEvent); try { x.click(); } catch (e) {} return; }
    for (const t of [box.querySelector('button, [tabindex]') || box, document, window]) { fire(t, 'keydown', KeyboardEvent); fire(t, 'keyup', KeyboardEvent); }
  }
  const promoOpen = new Set();   // ads hidden but possibly still open in TradingView
  function closePromo(box) {
    if (box.dataset.tvwpPromo) return;
    box.dataset.tvwpPromo = '1'; box.dataset.tvwpPromoAt = Date.now(); promoHidden++;
    promoTryClose(box);
    box.style.setProperty('display', 'none', 'important');
    promoOpen.add(box);
    let tries = 0;
    const again = () => { if (!box.isConnected) { promoOpen.delete(box); return; } if (++tries <= 3) { promoTryClose(box); setTimeout(again, 800); } };
    setTimeout(again, 800);
  }
  /* Safety net: if the price stops moving while an ad Wick hid is still on the page, that ad is what's pausing the chart.
     Try closing it again; if the price still doesn't move, show it so you can close it yourself (and say so). */
  let feedSig = '', feedAt = Date.now(), feedFixAt = 0;
  function marketOpenNow() {
    const ny = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })), d = ny.getDay(), h = ny.getHours() + ny.getMinutes() / 60;
    if (d === 6 || (d === 5 && h >= 17) || (d === 0 && h < 18)) return false;   // weekend
    return !(h >= 17 && h < 18);                                               // CME daily break
  }
  setInterval(() => {
    let sig = '';
    try { const m = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model(), b = m.mainSeries().bars(), v = b.valueAt(b.lastIndex()); sig = v ? v[0] + ':' + v[4] + ':' + v[5] : ''; } catch (e) { return; }
    if (sig !== feedSig) { feedSig = sig; feedAt = Date.now(); return; }
    const live = [...promoOpen].filter(b => b.isConnected);
    if (!live.length || !marketOpenNow() || document.hidden) return;
    const still = Date.now() - feedAt;
    if (still > 10000 && Date.now() - feedFixAt > 7000) {
      feedFixAt = Date.now();
      if (still < 24000) { live.forEach(promoTryClose); return; }   // first: close them again
      for (const b of live) { b.style.removeProperty('display'); promoOpen.delete(b); b.dataset.tvwpPromoKept = '1'; }
      try { bridgeSend({ t: 'notify', key: 'promo-pause-' + Date.now(), title: 'TradingView paused the chart behind an ad', body: 'Wick couldn\'t close it for you. Close the pop-up on your chart and prices start moving again.' }); } catch (e) {}
    }
  }, 2000);
  function promoScan() {
    promoQueued = false;
    for (const b of document.querySelectorAll('[data-tvwp-promo]')) if (b.querySelector('[class*="layout__area"], [data-name^="header-toolbar"], [class*="toolbar"], canvas, .chart-gui-wrapper') || b.matches('[class*="layout__area"]')) { delete b.dataset.tvwpPromo; b.style.removeProperty('display'); }
    if (!S.extras.hideAds || S.extras.allOff || !document.body) return;
    // pop-ups and toasts live in TradingView's overlay layer (or as dialogs)
    const boxes = new Set();
    const ov = document.getElementById('overlap-manager-root');
    if (ov) for (const c of ov.children) boxes.add(c);
    for (const d of document.querySelectorAll('[role="dialog"], [class*="toast-"], [class*="popup-"], [data-dialog-name], [class*="banner-"]')) {
      if (d.closest('#tvwp-host')) continue;
      let top = d; while (top.parentElement && top.parentElement !== document.body && top.parentElement.id !== 'overlap-manager-root') top = top.parentElement;
      boxes.add(top.parentElement && top.parentElement.id === 'overlap-manager-root' ? top : d);
    }
    for (const b of boxes) if (b && !b.dataset.tvwpPromo && !b.dataset.tvwpPromoKept && b.id !== 'tvwp-host' && shown(b) && isPromo(b)) closePromo(b);
    // pop-ups TradingView puts elsewhere (hover pop-ups like "Analyze markets in TradingView Desktop … Explore Cyber Monday
    // offers"): start from the offer button and close the floating box around it
    // offer buttons: in what TradingView just added (right away), and the whole page every 3 s
    const added = promoAdded; promoAdded = [];
    const full = !promoScan.btnAt || performance.now() - promoScan.btnAt > 3000;
    if (full) promoScan.btnAt = performance.now();
    const cand = full ? document.querySelectorAll('button, a, [role="button"]') : added.flatMap(n => n.isConnected ? [...(n.matches('button, a, [role="button"]') ? [n] : []), ...n.querySelectorAll('button, a, [role="button"]')] : []);
    for (const el of cand) {
      if (el.dataset.tvwpPromo || el.closest('#tvwp-host, #tvwp-draw-ui, [data-tvwp-promo]')) continue;
      const t = txtOf(el); if (!t || t.length > 60 || !PROMO_CTA.test(t) || !shown(el)) continue;
      // the nearest floating pop-up around the button that reads as an offer. Never a piece of TradingView's own layout:
      // an offer button sitting in a toolbar (e.g. "Cyber Monday offers" in the top bar) is hidden on its own, and the
      // toolbar stays (1.8.10 hid the whole top toolbar, timeframes and all)
      const TV_UI = '[class*="layout__area"], [data-name^="header-toolbar"], [id^="header-toolbar"], [data-name="legend"], [class*="toolbar"], [class*="widgetbar"], canvas, .chart-gui-wrapper, #tvwp-host, #tvwp-draw-ui';
      let done = false;
      for (let a = el.parentElement; a && a !== document.body && a.id !== 'overlap-manager-root'; a = a.parentElement) {
        if (a.matches(TV_UI) || a.querySelector(TV_UI)) break;
        const cs = getComputedStyle(a);
        if (cs.position !== 'fixed' && cs.position !== 'absolute' && a.getAttribute('role') !== 'dialog') continue;
        const r = a.getBoundingClientRect();
        if (r.width * r.height > innerWidth * innerHeight * 0.5 || txtOf(a).length > 900) break;
        if (isPromo(a)) { closePromo(a); done = true; break; }
      }
      if (!done && el.closest('[class*="layout__area"], [data-name^="header-toolbar"], [id^="header-toolbar"], [class*="toolbar"]') && /offer|black friday|cyber monday|% off|deal/i.test(txtOf(el))) {
        el.dataset.tvwpPromo = '1'; promoHidden++; el.style.setProperty('display', 'none', 'important');   // just the offer button
      }
    }
    // offer buttons in the top bar and side toolbars
    for (const el of document.querySelectorAll('a[href], button, [role="button"]')) {
      if (el.dataset.tvwpPromo || el.closest('#tvwp-host, [role="dialog"]')) continue;
      const href = el.getAttribute && el.getAttribute('href') || '';
      const t = txtOf(el);
      if ((href && PROMO_HREF.test(href) && t.length < 40) || (t && t.length <= 24 && PROMO_LABEL.test(t))) {
        el.dataset.tvwpPromo = '1'; promoHidden++;
        el.style.setProperty('display', 'none', 'important');
      }
    }
  }
  function promoWatch() {
    const on = S.extras.hideAds && !S.extras.allOff;
    if (!on) {
      if (promoMo) { promoMo.disconnect(); promoMo = null; }
      for (const el of document.querySelectorAll('[data-tvwp-promo]')) { el.style.removeProperty('display'); delete el.dataset.tvwpPromo; }
      return;
    }
    if (promoMo || !document.body) { if (!document.body) document.addEventListener('DOMContentLoaded', promoWatch, { once: true }); return; }
    promoMo = new MutationObserver(ms => {
      for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && promoAdded.length < 400) promoAdded.push(n);
      if (!promoQueued) { promoQueued = true; setTimeout(() => perfRun(promoScan), 250); }
    });
    promoMo.observe(document.body, { childList: true, subtree: true });
    promoScan();
  }
  applyAds();

  // Your own colors for TradingView's Buy / Sell buttons (empty = TradingView's own).
  function applyButtonColors() {
    if (!document.documentElement) return;
    let st = document.getElementById('tvwp-btncolors');
    const b = S.extras.buyColor, sl = S.extras.sellColor;
    if ((!b && !sl) || S.extras.allOff) { if (st) st.remove(); return; }
    if (!st) { st = document.createElement('style'); st.id = 'tvwp-btncolors'; document.documentElement.appendChild(st); }
    const rule = (name, c) => c ? `[data-name="${name}"] { background-color: ${c} !important; border-color: ${c} !important; }
      [data-name="${name}"] > div, [data-name="${name}"] [class*="button"] { background-color: ${c} !important; }
      [data-name="${name}"]:hover { filter: brightness(1.12); }` : '';
    st.textContent = rule('buy-order-button', b) + rule('sell-order-button', sl);
  }
  applyButtonColors();

  /* =========================================================
   * Streamer mode: blurs P&L, balances and other account money
   * ======================================================= */
  const MONEY_HEADER = /p&l|pnl|profit|loss|balance|equity|margin|funds|commission|fee|buying power|net liq|cash|return|value/i;
  const STREAM_CSS = `
    [class*="accountSummaryField-"] [class*="value-"],
    [data-qa-id="account-selector"] [class*="content-"],
    .tvwp-sblur { filter: blur(7px) !important; user-select: none !important; }
    html.tvwp-shide [class*="accountSummaryField-"] [class*="value-"],
    html.tvwp-shide [data-qa-id="account-selector"] [class*="content-"],
    html.tvwp-shide .tvwp-sblur { filter: none !important; color: transparent !important; text-shadow: none !important;
      background: repeating-linear-gradient(45deg,#2a2e39 0 6px,#1e222d 6px 12px) !important; border-radius: 3px; }
    html.tvwp-shide .tvwp-sblur * { visibility: hidden !important; }`;
  let streamTimer = null, streamObs = null;
  function maskTables() {
    for (const table of document.querySelectorAll('table')) {
      const head = table.tHead && table.tHead.rows[0];
      if (!head) continue;
      const cols = [];
      [...head.cells].forEach((th, i) => { if (MONEY_HEADER.test(th.textContent || '')) cols.push(i); });
      for (const row of table.tBodies.length ? [...table.tBodies].flatMap(b => [...b.rows]) : []) {
        [...row.cells].forEach((td, i) => td.classList.toggle('tvwp-sblur', cols.includes(i)));
      }
    }
    // Any other number with a currency (order panel, DOM, notifications), except inside our own panel
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = n.nodeValue;
      if (!t || t.length > 60 || !MONEY_RE.test(t)) continue;
      const el = n.parentElement;
      if (!el || el.closest('#tvwp-host') || el.classList.contains('tvwp-sblur')) continue;
      el.classList.add('tvwp-sblur');
    }
  }
  function scheduleMask() {
    if (streamTimer) return;
    streamTimer = setTimeout(() => { streamTimer = null; if (S.extras.streamer) maskTables(); }, 120);
  }
  function applyStreamer() {
    if (!document.documentElement || !document.body) {
      document.addEventListener('DOMContentLoaded', applyStreamer, { once: true });
      return;
    }
    let st = document.getElementById('tvwp-stream');
    const on = !!S.extras.streamer && !S.extras.allOff;
    document.documentElement.classList.toggle('tvwp-shide', on && S.extras.streamerStyle === 'hide');
    if (on) {
      if (!st) {
        st = document.createElement('style');
        st.id = 'tvwp-stream';
        st.textContent = STREAM_CSS;
        document.documentElement.appendChild(st);
      }
      maskTables();
      if (!streamObs) {
        streamObs = new MutationObserver(scheduleMask);
        streamObs.observe(document.body, { childList: true, subtree: true, characterData: true });
      }
    } else {
      if (st) st.remove();
      if (streamObs) { streamObs.disconnect(); streamObs = null; }
      document.querySelectorAll('.tvwp-sblur').forEach(e => e.classList.remove('tvwp-sblur'));
    }
    try { brkKick(); } catch (e) {}
    // redraw the chart so position-line P&L is masked / shown right away
    try { window.dispatchEvent(new Event('resize')); } catch (e) {}
    if (buildUI.onStreamer) buildUI.onStreamer();
  }
  function toggleStreamer() {
    S.extras.streamer = !S.extras.streamer;
    save('extras');
    applyStreamer();
  }
  window.addEventListener('keydown', e => {
    if (e.altKey && e.shiftKey && (e.key === 'S' || e.key === 's')) { e.preventDefault(); e.stopPropagation(); toggleStreamer(); }
  }, true);
  // Hide money right away with CSS (before the page draws); the rest starts in start().
  function earlyStreamCss() {
    if (!S.extras.streamer || S.extras.allOff || document.getElementById('tvwp-stream')) return;
    if (!document.documentElement) {
      const mo = new MutationObserver(() => { if (document.documentElement) { mo.disconnect(); earlyStreamCss(); } });
      mo.observe(document, { childList: true });
      return;
    }
    const early = document.createElement('style');
    early.id = 'tvwp-stream';
    early.textContent = STREAM_CSS;
    document.documentElement.appendChild(early);
  }
  earlyStreamCss();

  /* =========================================================
   * Master switch: turns every feature off at once (your settings are kept)
   * ======================================================= */
  function setAllOff(off) {
    S.extras.allOff = !!off;
    save('alloff');
    applyAllOff();
  }
  function applyAllOff() {
    try { refreshWall(); } catch (e) {}
    try { rebuildLookup(); redraw(); } catch (e) {}
    try { startInd(); } catch (e) {}
    try { applyAds(); applyStreamer(); applyMute(); applyButtonColors(); } catch (e) {}
    try { brkKick(); } catch (e) {}
    if (!S.extras.allOff) setTimeout(() => { try { recBackfill(); } catch (e) {} }, 500);
    if (buildUI.refresh) buildUI.refresh();
  }
  /* Skins = wallpaper + candle colors together. Turning off remembers which were on. */
  function skinsOn() { return !!(S.wall.enabled || S.candles.enabled); }
  function setSkins(on) {
    if (!on) { S.ui.skinsMem = { wall: !!S.wall.enabled, candles: !!S.candles.enabled }; S.wall.enabled = false; S.candles.enabled = false; }
    else {
      const m = S.ui.skinsMem;
      const any = m && (m.wall || m.candles);
      S.wall.enabled = any ? !!m.wall : true; S.candles.enabled = any ? !!m.candles : true;
    }
    save('wall'); save('candles');
    try { loadWallpaper(); refreshWall(); } catch (e) {}
    try { rebuildLookup(); redraw(); } catch (e) {}
    if (buildUI.refresh) buildUI.refresh();
  }
  function setScripts(on) { S.ind.paused = !on; save('ind'); startInd(); if (buildUI.refresh) buildUI.refresh(); }
  window.addEventListener('keydown', e => {
    if (e.altKey && e.shiftKey && (e.key === 'B' || e.key === 'b')) { e.preventDefault(); e.stopPropagation(); if (!S.extras.allOff) setSkins(!skinsOn()); }
  }, true);
  window.addEventListener('keydown', e => {
    if (e.altKey && e.shiftKey && (e.key === 'X' || e.key === 'x')) { e.preventDefault(); e.stopPropagation(); setAllOff(!S.extras.allOff); }
  }, true);

  /* =========================================================
   * Wallpaper storage (IndexedDB)
   * ======================================================= */
  const DB = {
    _db: null,
    open() {
      return this._db || (this._db = new Promise((res, rej) => {
        const r = indexedDB.open('tvwp', 4);
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('wallpapers')) db.createObjectStore('wallpapers', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('sounds')) db.createObjectStore('sounds', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('trades')) db.createObjectStore('trades', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('videos')) db.createObjectStore('videos', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'k' });
        };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      }));
    },
    async run(mode, fn, store = 'wallpapers') {
      const db = await this.open();
      return new Promise((res, rej) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => res(req && req.result);
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error);
      });
    },
    all() { return this.run('readonly', s => s.getAll()); },
    get(id) { return this.run('readonly', s => s.get(id)); },
    // wallpapers: added or removed here also go to the Wick app, which shares them with every window
    put(w, quiet) { return this.run('readwrite', s => s.put(w)).then(r => { if (!quiet) fileUpload('wall', w.id); return r; }); },
    del(id, quiet) { return this.run('readwrite', s => s.delete(id)).then(r => { if (!quiet) bridgeSend({ t: 'wdel', ids: [id] }); return r; }); },
    keys() { return this.run('readonly', s => s.getAllKeys()); },
    soundsAll() { return this.run('readonly', s => s.getAll(), 'sounds'); },
    soundGet(id) { return this.run('readonly', s => s.get(id), 'sounds'); },
    soundPut(x) { return this.run('readwrite', s => s.put(x), 'sounds'); },
    soundDel(id) { return this.run('readwrite', s => s.delete(id), 'sounds'); },
    tradesAll() { return this.run('readonly', s => s.getAll(), 'trades'); },
    tradeGet(id) { return this.run('readonly', s => s.get(id), 'trades'); },
    tradePut(x, quiet) { if (!quiet) x.upd = Date.now(); return this.run('readwrite', s => s.put(x), 'trades').then(r => { if (!quiet) bridgeSend({ t: 'trades', recs: [x] }); return r; }); },
    tradeDel(id, quiet) { return this.run('readwrite', s => s.delete(id), 'trades').then(r => { if (!quiet) bridgeSend({ t: 'tdel', ids: [id] }); return r; }); },
    async tradesClear() { const ids = (await this.run('readonly', s => s.getAllKeys(), 'trades')) || []; const r = await this.run('readwrite', s => s.clear(), 'trades'); if (ids.length) bridgeSend({ t: 'tdel', ids }); return r; },
    videoGet(id) { return this.run('readonly', s => s.get(id), 'videos'); },
    videoPut(x) { return this.run('readwrite', s => s.put(x), 'videos'); },
    videoDel(id) { return this.run('readwrite', s => s.delete(id), 'videos'); },
    videoKeys() { return this.run('readonly', s => s.getAllKeys(), 'videos').then(k => (k || []).filter(x => String(x).startsWith('v_'))); },
    // A recording is saved in pieces (p_<trade>_<n>) while it runs, then joined into one video (v_<trade>).
    partKeys() { return this.run('readonly', s => s.getAllKeys(IDBKeyRange.bound('p_', 'p_\uffff')), 'videos'); },
    partsFor(tid) { return this.run('readonly', s => s.getAll(IDBKeyRange.bound('p_' + tid + '_', 'p_' + tid + '_\uffff')), 'videos'); },
    partsDel(tid) { return this.run('readwrite', s => s.delete(IDBKeyRange.bound('p_' + tid + '_', 'p_' + tid + '_\uffff')), 'videos'); },
    videosClear() { return this.run('readwrite', s => s.clear(), 'videos'); },
    kvGet(k) { return this.run('readonly', s => s.get(k), 'kv'); },
    kvPut(x) { return this.run('readwrite', s => s.put(x), 'kv'); },
    kvDel(k) { return this.run('readwrite', s => s.delete(k), 'kv'); }
  };

  /* =========================================================
   * Order sounds
   * Listens to the order updates TradingView gets from whatever broker
   * is connected (Paper Trading, Tradovate, NinjaTrader, ...). Read-only.
   * ======================================================= */
  const TONES = {
    chime: 'Chime', ding: 'Ding', cash: 'Cash register', coin: 'Coin', success: 'Success',
    error: 'Low thud', alarm: 'Alarm', pop: 'Pop', bloop: 'Bloop', click: 'Click', buzz: 'Buzz', laser: 'Laser'
  };
  const SLOT_LABELS = {
    market: 'Market fill', limit: 'Limit fill', stop: 'Stop fill', stopLimit: 'Stop limit fill',
    takeProfit: 'Take profit fill', stopLoss: 'Stop loss fill', trailing: 'Trailing stop fill',
    partial: 'Partial fill', placed: 'Order placed', cancelled: 'Order cancelled', rejected: 'Order rejected'
  };
  const FILL_SLOTS = ['market', 'limit', 'stop', 'stopLimit', 'takeProfit', 'stopLoss', 'trailing'];
  let audioCtx = null;
  const bufferCache = new Map();
  let lastEvent = '';

  let master = null, pageClosing = false;
  function ctx() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      // Everything plays through a limiter so no sound can come out painfully loud.
      const lim = audioCtx.createDynamicsCompressor();
      lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 12;
      lim.attack.value = 0.003; lim.release.value = 0.15;
      master = audioCtx.createGain();
      master.gain.value = 0.9;
      master.connect(lim).connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended' && !pageClosing) audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  function outNode() { ctx(); return master; }
  // Silence everything the moment the page or app starts closing.
  function shutUp() {
    pageClosing = true;
    pendingEvents.length = 0;
    clearTimeout(pendingTimer);
    try { if (audioCtx) audioCtx.close(); } catch (e) {}
    audioCtx = null; master = null;
  }
  window.addEventListener('beforeunload', shutUp, true);
  window.addEventListener('pagehide', shutUp, true);
  // Browsers only allow sound after a click or key press on the page.
  for (const ev of ['pointerdown', 'keydown']) {
    window.addEventListener(ev, () => { try { ctx(); } catch (e) {} }, { capture: true, passive: true });
  }

  function playTone(name, vol) {
    const c = ctx(), t = c.currentTime;
    const out = c.createGain();
    out.gain.value = vol * 0.8;
    out.connect(outNode());
    const note = (freq, start, dur, type = 'sine', g = 0.6) => {
      const o = c.createOscillator(), gn = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t + start);
      gn.gain.setValueAtTime(0.0001, t + start);
      gn.gain.exponentialRampToValueAtTime(g, t + start + 0.01);
      gn.gain.exponentialRampToValueAtTime(0.0001, t + start + dur);
      o.connect(gn).connect(out);
      o.start(t + start);
      o.stop(t + start + dur + 0.05);
      return o;
    };
    switch (name) {
      case 'chime': note(880, 0, 0.6); note(1320, 0.12, 0.7); break;
      case 'ding': note(1568, 0, 0.9, 'sine', 0.7); note(3136, 0, 0.4, 'sine', 0.15); break;
      case 'cash': note(2093, 0, 0.2, 'square', 0.2); note(2637, 0.07, 0.3, 'square', 0.2); note(3136, 0.15, 0.6, 'triangle', 0.5); break;
      case 'coin': note(988, 0, 0.08, 'square', 0.3); note(1319, 0.08, 0.45, 'square', 0.3); break;
      case 'success': [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.09, 0.4, 'triangle', 0.5)); break;
      case 'error': note(220, 0, 0.35, 'triangle', 0.7); note(165, 0.15, 0.45, 'triangle', 0.7); break;
      case 'alarm': for (let i = 0; i < 3; i++) { note(880, i * 0.22, 0.1, 'square', 0.3); note(660, i * 0.22 + 0.11, 0.1, 'square', 0.3); } break;
      case 'pop': { const o = note(600, 0, 0.12, 'sine', 0.7); o.frequency.exponentialRampToValueAtTime(200, t + 0.12); break; }
      case 'bloop': { const o = note(300, 0, 0.25, 'sine', 0.6); o.frequency.exponentialRampToValueAtTime(700, t + 0.2); break; }
      case 'click': note(1800, 0, 0.03, 'square', 0.4); break;
      case 'buzz': note(140, 0, 0.35, 'sawtooth', 0.35); note(147, 0, 0.35, 'sawtooth', 0.3); break;
      case 'laser': { const o = note(1800, 0, 0.3, 'sawtooth', 0.3); o.frequency.exponentialRampToValueAtTime(120, t + 0.3); break; }
      default: note(880, 0, 0.4);
    }
  }

  let playing = null;
  // Measure a file once so loud and quiet uploads come out at a similar level.
  function loudnessGain(buf) {
    let peak = 0, sum = 0, count = 0;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < data.length; i += 4) { const v = Math.abs(data[i]); if (v > peak) peak = v; sum += v * v; count++; }
    }
    const rms = Math.sqrt(sum / Math.max(1, count));
    if (!peak || !rms) return 1;
    return Math.min(0.9 / peak, 0.18 / rms, 4);
  }
  async function playSound(ref, vol = S.sounds.volume) {
    window.__tvwpLastSound = ref;   // used by the automated tests
    if (pageClosing) return;
    try {
      if (!ref || ref === 'none') return;
      if (playing) { try { playing.stop(); } catch (e) {} playing = null; }   // never stack sounds
      if (ref.startsWith('tone:')) { playTone(ref.slice(5), vol); return; }
      if (ref.startsWith('file:')) {
        const id = ref.slice(5);
        let entry = bufferCache.get(id);
        if (!entry) {
          const rec = await DB.soundGet(id);
          if (!rec || pageClosing) return;
          const buf = await ctx().decodeAudioData(await rec.blob.arrayBuffer());
          entry = { buf, norm: loudnessGain(buf) };
          bufferCache.set(id, entry);
        }
        if (pageClosing) return;
        const c = ctx(), src = c.createBufferSource(), g = c.createGain();
        g.gain.value = vol * entry.norm;
        src.buffer = entry.buf;
        src.connect(g).connect(outNode());
        // Long files are cut off after 4 seconds with a short fade.
        const end = c.currentTime + Math.min(entry.buf.duration, 4);
        g.gain.setValueAtTime(vol * entry.norm, Math.max(c.currentTime, end - 0.25));
        g.gain.linearRampToValueAtTime(0.0001, end);
        src.start();
        src.stop(end + 0.02);
        playing = src;
        src.onended = () => { if (playing === src) playing = null; };
      }
    } catch (e) {
      wickWarn('[Wick] sound failed', e);
    }
  }

  // Order events are gathered for a moment, then at most ONE sound plays:
  // the most important event wins. A flood of events (history being re-sent
  // when connecting, reconnecting or closing) plays nothing at all.
  const PRIORITY = { rejected: 9, stopLoss: 8, takeProfit: 8, trailing: 7, stop: 7, stopLimit: 7, limit: 6, market: 6, partial: 4, cancelled: 3, placed: 2 };
  const pendingEvents = [];
  let pendingTimer = null;
  const BATCH_MS = 250, FLOOD = 5;

  function queueEvent(slot, text, key) {
    if (pageClosing || Date.now() < warmUntil) return;
    pendingEvents.push({ slot, text, key });
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(flushEvents, BATCH_MS);
  }
  function flushEvents() {
    const evs = pendingEvents.splice(0);
    if (!evs.length || pageClosing || Date.now() < warmUntil) return;
    if (evs.length >= FLOOD) {             // a replay of old orders, not real trading
      warmUntil = Date.now() + 2000;
      return;
    }
    evs.sort((a, b) => (PRIORITY[b.slot] || 0) - (PRIORITY[a.slot] || 0));
    const top = evs[0];
    lastEvent = evs.map(e => e.text).join(', ') + ' · ' + new Date().toLocaleTimeString();
    window.__tvwpLastEvent = { slot: top.slot, text: top.text };
    if (buildUI.onEvent) buildUI.onEvent();
    claimOnce(evs.map(e => e.key).join('|'), () => fireSlot(top.slot));
  }

  // With several chart windows/tabs open, only one of them plays each sound.
  function claimOnce(key, fn) {
    const run = () => {
      let recent = {};
      try { recent = JSON.parse(localStorage.getItem('tvwp_sound_claims') || '{}'); } catch (e) {}
      const now = Date.now();
      for (const k of Object.keys(recent)) if (now - recent[k] > 10000) delete recent[k];
      if (recent[key]) return;
      recent[key] = now;
      try { localStorage.setItem('tvwp_sound_claims', JSON.stringify(recent)); } catch (e) {}
      fn();
    };
    if (navigator.locks && navigator.locks.request) {
      navigator.locks.request('tvwp-sound', { ifAvailable: true }, lock => { if (lock) run(); }).catch(run);
    } else run();
  }

  function fireSlot(slot) {
    const so = S.sounds;
    if (!so.enabled || pageClosing || S.extras.allOff) return;
    if (FILL_SLOTS.includes(slot) && so.oneForAll) { playSound(so.all); return; }
    const conf = so.slots[slot];
    if (conf && conf.on) playSound(conf.s);
  }

  // Order fields follow TradingView's broker format:
  // type 1 limit, 2 market, 3 stop, 4 stop-limit; side 1 buy, -1 sell;
  // status 1 cancelled, 2 filled, 3 inactive, 4 placing, 5 rejected, 6 working;
  // stopType 1 trailing; parentId set for take-profit / stop-loss brackets.
  const ORDER_TYPES = { 1: 'limit', 2: 'market', 3: 'stop', 4: 'stopLimit' };
  function categorize(o) {
    if (o.stopType === 1) return 'trailing';
    if (o.parentId !== undefined && o.parentId !== null && o.parentId !== '') return o.type === 1 ? 'takeProfit' : 'stopLoss';
    return ORDER_TYPES[o.type] || 'market';
  }
  const trackedOrders = new Map();
  let hookedBroker = null, hookedConnected = null, warmUntil = 0, lastOrderFillAt = 0;
  const HOOK = {};

  function handleOrder(o) {
    if (!o || o.id === undefined || o.id === null) return;
    const prev = trackedOrders.get(o.id);
    const cur = { ...(prev || {}), ...o };
    trackedOrders.set(o.id, cur);
    if (Date.now() < warmUntil || pageClosing) return;  // history sent while connecting / closing
    if (hookedBroker && typeof hookedBroker.isConnected === 'function') {
      try { if (!hookedBroker.isConnected()) return; } catch (e) {}
    }
    const st = cur.status, pst = prev && prev.status;
    const cat = categorize(cur);
    const side = cur.side === -1 ? 'Sell' : 'Buy';
    const name = `${side} ${SLOT_LABELS[cat].replace(' fill', '')}`;
    const key = o.id + ':' + st + ':' + (cur.filledQty || 0);
    if (st === 2 && pst !== 2) {
      lastOrderFillAt = Date.now();
      clearTimeout(execTimer);
      queueEvent(cat, name + ' filled', key);
      return;
    }
    if (!prev) {         // first time we see this order
      if (st === 6) queueEvent('placed', name + ' placed', key);
      if (st === 5) queueEvent('rejected', name + ' rejected', key);  // brokers often reject straight away
      return;            // a cancelled order we never saw working is old history
    }
    if (st !== 2 && (cur.filledQty || 0) > (prev.filledQty || 0)) {
      lastOrderFillAt = Date.now();
      queueEvent('partial', name + ' partially filled', key);
      return;
    }
    if (st === 1 && pst !== 1) { queueEvent('cancelled', name + ' cancelled', key); return; }
    if (st === 5 && pst !== 5) { queueEvent('rejected', name + ' rejected', key); return; }
    if (st === 6 && pst !== 6) queueEvent('placed', name + ' placed', key);
  }
  function onOrderUpdate(o) {
    if (Array.isArray(o)) o.forEach(handleOrder); else handleOrder(o);
  }
  function onOrderPartial(id, data) {
    if (id && typeof id === 'object' && data === undefined) { handleOrder(id); return; }
    handleOrder({ ...(data || {}), id });
  }
  let execTimer = null;
  function onExecution(ex) {
    if (S.extras.oco) setTimeout(ocoTick, 60);       // a fill: check right away whether an exit needs cancelling
    // Backup for brokers that report a fill only as an execution. One timer, never one per execution.
    if (Date.now() < warmUntil || pageClosing) return;
    clearTimeout(execTimer);
    const key = 'exec:' + ((ex && (ex.id || ex.time)) || Math.floor(Date.now() / 2000));
    execTimer = setTimeout(() => {
      if (Date.now() - lastOrderFillAt > 1200) queueEvent('market', 'Order filled', key);
    }, 700);
  }
  function onFullUpdate() { warmUntil = Date.now() + 3000; pendingEvents.length = 0; clearTimeout(execTimer); }
  function onConnection() { warmUntil = Date.now() + 3000; pendingEvents.length = 0; clearTimeout(execTimer); trackedOrders.clear(); }

  function currentBroker() {
    try {
      const ab = window.TradingViewApi.trading().activeBroker();
      return ab && typeof ab.value === 'function' ? ab.value() : ab;
    } catch (e) { return null; }
  }
  function sub(b, key, fn) {
    const d = b && b[key];
    if (d && typeof d.subscribe === 'function') { d.subscribe(HOOK, fn); return true; }
    return false;
  }
  function unsub(b, key, fn) {
    const d = b && b[key];
    try { if (d && typeof d.unsubscribe === 'function') d.unsubscribe(HOOK, fn); } catch (e) {}
  }
  function hookBroker() {
    const b = currentBroker();
    if (b !== hookedBroker) {
      if (hookedBroker) {
        unsub(hookedBroker, 'orderUpdate', onOrderUpdate);
        unsub(hookedBroker, 'orderPartialUpdate', onOrderPartial);
        unsub(hookedBroker, 'executionUpdate', onExecution);
        unsub(hookedBroker, 'executionUpdate', recOnExec);
        unsub(hookedBroker, 'ordersFullUpdate', onFullUpdate);
        unsub(hookedBroker, 'connectionStatusUpdate', onConnection);
      }
      hookedBroker = null;
      trackedOrders.clear();
      if (b && sub(b, 'orderUpdate', onOrderUpdate)) {
        sub(b, 'orderPartialUpdate', onOrderPartial);
        sub(b, 'executionUpdate', onExecution);
        sub(b, 'executionUpdate', recOnExec);
        sub(b, 'ordersFullUpdate', onFullUpdate);
        sub(b, 'connectionStatusUpdate', onConnection);
        hookedBroker = b;
        warmUntil = Date.now() + 3000;
      }
    }
    if (hookedBroker) {
      let conn = null;
      try { conn = typeof hookedBroker.isConnected === 'function' ? !!hookedBroker.isConnected() : null; } catch (e) {}
      if (conn !== hookedConnected && hookedConnected !== null) onConnection();
      if (conn && hookedConnected !== true) setTimeout(recBackfill, 3500);   // catch up on trades missed while closed
      hookedConnected = conn;
    }
  }

  /* =========================================================
   * Trade journal: records every round-trip trade from your broker's fills.
   * Works for any broker connected in TradingView, keeps working in a
   * background tab, and catches up on trades made while TradingView was closed.
   * ======================================================= */
  const REC_KEY = 'tvwp_rec_state';
  const recInfoCache = {};
  function recLoad() {
    let st = null;
    try { st = JSON.parse(localStorage.getItem(REC_KEY)); } catch (e) {}
    st = st || {};
    const out = { since: st.since || Date.now(), seen: st.seen || [], open: st.open || {}, lastFill: st.lastFill || 0 };
    if (!st.since) try { localStorage.setItem(REC_KEY, JSON.stringify(out)); } catch (e) {}
    return out;
  }
  function recSave(st) {
    st.seen = st.seen.slice(-4000);
    try { localStorage.setItem(REC_KEY, JSON.stringify(st)); } catch (e) {}
  }
  function recStartFresh() {   // called when recording is switched on
    const st = recLoad();
    st.since = Date.now(); st.open = {};
    recSave(st);
  }
  function withLock(name, fn) {
    if (navigator.locks && navigator.locks.request) return navigator.locks.request(name, fn);
    return Promise.resolve().then(fn);
  }
  async function recTick(symbol) {
    if (recInfoCache[symbol] !== undefined) return recInfoCache[symbol];
    let info = null;
    try { const b = currentBroker(); if (b && typeof b.symbolInfo === 'function') info = await b.symbolInfo(symbol); } catch (e) {}
    recInfoCache[symbol] = info || {};
    return recInfoCache[symbol];
  }
  function normFill(ex) {
    if (!ex || !ex.symbol || !(+ex.qty) || !isFinite(+ex.price)) return null;
    let t = +ex.time || Date.now();
    if (t < 1e12) t *= 1000;                       // seconds -> ms
    const id = String(ex.id || `${ex.orderId || ''}:${t}:${ex.price}:${ex.qty}:${ex.side}`);
    return { id, symbol: ex.symbol, side: ex.side === -1 ? -1 : 1, qty: Math.abs(+ex.qty), price: +ex.price, time: t,
      commission: +ex.commission || 0, pointValue: +ex.pointValue || 0, orderId: ex.orderId || '' };
  }
  function tradeContext(symbol) {
    let broker = '', tf = '';
    try {
      const b = currentBroker(), mi = b && typeof b.metainfo === 'function' ? b.metainfo() : null;
      broker = (mi && (mi.title || mi.name || mi.id)) || '';
      if (broker === 'Paper') broker = 'Paper Trading';
    } catch (e) {}
    try {
      const ch = window.TradingViewApi.activeChart();
      if (symRoot(ch.symbol()) === symRoot(symbol)) tf = String(ch.resolution());   // timeframe of the chart you traded on
    } catch (e) {}
    return { broker, tf };
  }
  // While a trade is open, note where its stop sits (first stop seen), so the journal can show results in R.
  async function captureStops() {
    if (!recActive()) return;
    const st0 = recLoad();
    if (!Object.values(st0.open).some(t => t && t.stop == null)) return;
    const b = currentBroker();
    if (!b || typeof b.orders !== 'function') return;
    let orders = [];
    try { orders = (await b.orders()) || []; } catch (e) { return; }
    await withLock('tvwp-rec', async () => {
      const st = recLoad(); let changed = false;
      for (const sym of Object.keys(st.open)) {
        const t = st.open[sym];
        if (!t || t.stop != null) continue;
        const dir = Math.sign(t.qty) || t.dir || 1;
        const o = orders.find(o => o && o.symbol === sym && +o.side === -dir && [3, 4].includes(+o.type) && [3, 4, 6].includes(+o.status) && +o.stopPrice);
        if (o) { t.stop = +o.stopPrice; changed = true; }
      }
      if (changed) recSave(st);
    });
  }
  function newTrade(f) {
    const ctx = tradeContext(f.symbol);
    // Same id in every window (built from the broker's execution id), so the shared journal never lists a trade twice.
    const h = f.id != null ? [...String(f.symbol) + '|' + f.id].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7).toString(36).slice(-4) : Math.random().toString(36).slice(2, 6);
    return { id: 't' + f.time + h, symbol: f.symbol, dir: f.side, qty: 0, maxQty: 0,
      entryQty: 0, entryValue: 0, exitQty: 0, exitValue: 0, points: 0, commission: 0, pointValue: f.pointValue,
      openTime: f.time, fills: [], video: false, backfilled: false, broker: ctx.broker, tf: ctx.tf };
  }
  // the broker account the trade was on (e.g. MFFUSFBLDR…), for the journal and Notion
  function tradeAcctName() { try { const p = S.prop || {}, id = p.curAcct || p.lastAcct; return (id && p.acctNames && p.acctNames[id]) || ''; } catch (e) { return ''; } }
  async function finishTrade(t) {
    const info = await recTick(t.symbol);
    const pv = t.pointValue || (+info.pipValue && +info.pipSize ? +info.pipValue / +info.pipSize : 0);
    const tick = +info.minTick || +info.pipSize || 0;
    const entry = t.entryValue / t.entryQty, exit = t.exitValue / t.exitQty;
    const rec = {
      id: t.id, symbol: t.symbol, dir: t.dir, qty: t.maxQty, entry, exit,
      openTime: t.openTime, closeTime: t.closeTime,
      ticks: tick ? Math.round(((exit - entry) * t.dir) / tick) : null,
      gross: pv ? t.points * pv : null, commission: t.commission,
      net: pv ? t.points * pv - t.commission : null, currency: info.currency || 'USD',
      stop: t.stop ?? null, risk: t.stop != null && pv ? Math.abs(entry - t.stop) * pv * (t.maxQty || 1) : null,
      fills: t.fills, backfilled: t.backfilled, adopted: !!t.adopted, broker: t.broker || '', tf: t.tf || '', acct: tradeAcctName(), pointValue: pv || null, videoId: t.video && !pendingNoVideo.has(t.id) ? 'v_' + t.id : null
    };
    await DB.tradePut(rec);
    return rec;
  }
  // Applies fills (oldest first) to the open trades. Only one window does this at a time.
  function recProcess(fills, live) {
    if (!recActive()) return Promise.resolve();
    return withLock('tvwp-rec', async () => {
      const st = recLoad();
      const seen = new Set(st.seen);
      const list = fills.map(normFill).filter(Boolean).sort((a, b) => a.time - b.time);
      const opened = [], closed = [];
      for (const f of list) {
        if (seen.has(f.id) || f.time < st.since - 30000) continue;   // 30 s allowance for the broker's clock
        seen.add(f.id); st.seen.push(f.id);
        st.lastFill = Math.max(st.lastFill, f.time);
        let qty = f.qty;
        while (qty > 0) {
          let t = st.open[f.symbol];
          if (!t) {
            t = st.open[f.symbol] = newTrade(f);
            t.backfilled = !live;
            opened.push(t);
          }
          if (!t.pointValue && f.pointValue) t.pointValue = f.pointValue;
          t.lastFill = f.time;
          if (t.qty === 0 || Math.sign(t.qty) === f.side) {          // opening / adding
            t.qty += f.side * qty; t.entryQty += qty; t.entryValue += f.price * qty;
            t.maxQty = Math.max(t.maxQty, Math.abs(t.qty));
            t.commission += f.commission; t.fills.push({ time: f.time, side: f.side, qty, price: f.price });
            qty = 0;
          } else {                                                     // reducing / closing
            const c = Math.min(qty, Math.abs(t.qty));
            const avg = t.entryValue / t.entryQty;
            t.points += (f.price - avg) * t.dir * c;
            t.exitQty += c; t.exitValue += f.price * c; t.qty += f.side * c;
            t.commission += f.commission * (c / f.qty);
            t.fills.push({ time: f.time, side: f.side, qty: c, price: f.price });
            qty -= c;
            if (t.qty === 0) {
              t.closeTime = f.time;
              delete st.open[f.symbol];
              closed.push(t);
              f.commission = f.commission * (qty / f.qty);   // what's left goes to a flipped position
            }
          }
        }
      }
      recSave(st);
      const recs = [];
      for (const t of closed) recs.push(await finishTrade(t));
      return { opened, closed, recs, live };
    }).then(res => {
      if (!res) return;
      if (res.live) for (const t of res.opened) liveTrades.add(t.id);
      journalDirty = true;
      videoSync();
      if (res.recs.length && buildUI.onJournal) buildUI.onJournal();
      if (res.recs.length) folderSync();
    }).catch(e => wickWarn('[Wick] journal error', e));
  }
  function recOnExec(ex) {
    if (pageClosing) return;
    const f = normFill(ex);
    if (!f) return;
    recProcess([ex], Date.now() - f.time < 60000);
  }
  /* Keeps the journal's open trades in step with your broker's real positions.
     - A trade the journal thinks is open, but the broker shows no position for, is dropped
       (its exit was missed, e.g. closed while TradingView was shut).
     - A position the broker has that the journal isn't tracking (opened before recording
       was switched on) is picked up, so its exit is recorded correctly. */
  let posCache = { at: 0, list: [], ok: false };
  const reconcileMiss = {};
  async function pollPositions() {
    const b = currentBroker();
    let ok = false, list = [];
    try {
      ok = !!(b && (typeof b.isConnected !== 'function' || b.isConnected()) && typeof b.positions === 'function');
      if (ok) list = ((await b.positions()) || []).filter(p => p && +p.qty);
    } catch (e) { ok = false; }
    posCache = { at: Date.now(), list, ok };
    if (S.extras.hideQty || (S.extras.streamer && S.extras.streamerChart)) {
      const q = new Set(list.map(p => String(Math.abs(+p.qty))));
      try {
        if (ok && typeof b.orders === 'function')
          for (const o of (await b.orders()) || []) if (o && [3, 4, 6].includes(+o.status) && +o.qty) q.add(String(Math.abs(+o.qty)));
      } catch (e) {}
      QTY_SET = q;
    } else if (QTY_SET.size) QTY_SET = new Set();
    return posCache;
  }
  setInterval(() => { if (!S.extras.allOff && (S.extras.hideQty || (S.extras.streamer && S.extras.streamerChart)) && Date.now() - posCache.at > 1200) pollPositions(); }, 1500);
  async function recReconcile() {
    if (!recActive() || pageClosing) return;
    const pc = await pollPositions();
    if (!pc.ok) return;
    await withLock('tvwp-rec', async () => {
      const st = recLoad();
      const now = Date.now();
      let changed = false;
      const quiet = t => now - (t.lastFill || t.openTime) > 20000;    // no fills for 20 s
      for (const sym of Object.keys(st.open)) {
        const t = st.open[sym];
        const pos = pc.list.find(p => p.symbol === sym);
        const match = pos && ((pos.side === -1 ? -1 : 1) === Math.sign(t.qty));
        if (match || !quiet(t)) { delete reconcileMiss[sym]; continue; }
        reconcileMiss[sym] = (reconcileMiss[sym] || 0) + 1;
        if (reconcileMiss[sym] >= 2) {                                    // seen twice in a row: really gone
          delete st.open[sym]; delete reconcileMiss[sym]; changed = true;
          wickWarn('[Wick] journal: dropped a trade whose exit was never reported', sym);
        }
      }
      for (const pos of pc.list) {
        if (st.open[pos.symbol]) { delete reconcileMiss['+' + pos.symbol]; continue; }
        const lastAny = st.lastFill || 0;
        reconcileMiss['+' + pos.symbol] = (reconcileMiss['+' + pos.symbol] || 0) + 1;
        if (reconcileMiss['+' + pos.symbol] < 2 || now - lastAny < 20000 || !isFinite(+pos.avgPrice)) continue;
        delete reconcileMiss['+' + pos.symbol];
        const side = pos.side === -1 ? -1 : 1, qty = Math.abs(+pos.qty);
        const t = newTrade({ time: now, symbol: pos.symbol, side, pointValue: 0 });
        t.qty = side * qty; t.entryQty = qty; t.entryValue = +pos.avgPrice * qty; t.maxQty = qty;
        t.adopted = true; t.lastFill = now;
        st.open[pos.symbol] = t; changed = true;
      }
      if (changed) recSave(st);
    });
  }
  setInterval(() => { recReconcile().catch(() => {}); }, 5000);

  let backfilling = false;
  async function recBackfill() {
    if (!recActive() || backfilling) return;
    const b = currentBroker();
    if (!b || typeof b.executions !== 'function') return;
    backfilling = true;
    try {
      const st = recLoad();
      const symbols = new Set(Object.keys(st.open));
      if (typeof b.ordersHistory === 'function') {
        for (const o of (await b.ordersHistory()) || []) {
          const when = +((o.extra && (o.extra.closeDate || o.extra.placingTime)) || o.updateTime || o.time || 0);
          if (o.status === 2 && o.symbol && (!when || when >= st.since - 2000)) symbols.add(o.symbol);
        }
      }
      try { for (const p of (await b.positions()) || []) if (p && p.symbol) symbols.add(p.symbol); } catch (e) {}
      const all = [];
      for (const sym of symbols) {
        try { all.push(...((await b.executions(sym)) || [])); } catch (e) {}
      }
      if (all.length) await recProcess(all, false);
    } catch (e) {
      wickWarn('[Wick] journal catch-up failed', e);
    } finally { backfilling = false; }
  }

  /* ---- chart video while you're in a trade ---- */
  let vid = null;
  const pendingNoVideo = new Set();   // trades whose video turned out empty
  const liveTrades = new Set();   // trades opened while this browser was running (not caught up from history)
  // Every window checks the shared trade state, so the right one starts/stops filming
  // no matter which window happened to process the fill.
  function videoSync() {
    if (pageClosing) return;
    const want = S.rec.on && S.rec.video && !S.extras.allOff;
    const open = recLoad().open;
    const openList = Object.values(open);
    if (vid && !vid.stopTimer) {
      const still = openList.some(t => t.id === vid.tradeId);
      if (!want) videoStop(vid.tradeId, 0);
      else if (!still) videoStop(vid.tradeId);
    }
    if (!want) return;
    for (const t of openList) {
      const fresh = liveTrades.has(t.id) || (!t.backfilled && Date.now() - t.openTime < 15000);
      if (!fresh || t.video || (vid && vid.tradeId === t.id)) continue;
      videoStart(t);
      break;
    }
  }
  setInterval(videoSync, 500);
  const sleepMs = ms => new Promise(r => setTimeout(r, ms));
  function videoTicker(fps, fn) {
    // A worker keeps ticking even when the tab is in the background (normal timers get slowed down there).
    try {
      const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0), ${Math.round(1000 / fps)});`], { type: 'text/javascript' }));
      const w = new Worker(url);
      w.onmessage = fn;
      return () => { w.terminate(); URL.revokeObjectURL(url); };
    } catch (e) {
      const h = setInterval(fn, Math.round(1000 / fps));
      return () => clearInterval(h);
    }
  }
  function drawChartFrame(g, cv, t) {
    const cont = document.querySelector('.chart-container.active') || document.querySelector('.chart-container');
    if (!cont) return;
    const cr = cont.getBoundingClientRect();
    if (cr.width < 50 || cr.height < 50) return;
    const sc = Math.min(cv.width / cr.width, cv.height / cr.height);
    const ox = (cv.width - cr.width * sc) / 2, oy = (cv.height - cr.height * sc) / 2;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.fillStyle = getComputedStyle(cont).backgroundColor || '#131722';
    if (/rgba\(0, 0, 0, 0\)|transparent/.test(g.fillStyle)) g.fillStyle = '#131722';
    g.fillRect(0, 0, cv.width, cv.height);
    for (const c of cont.querySelectorAll('canvas')) {
      if (!c.width || !c.height) continue;
      const r = c.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const layer = c.classList.contains('tvwp-layer');
      g.globalAlpha = layer ? (+c.style.opacity || 1) : 1;
      g.globalCompositeOperation = layer ? (c.style.mixBlendMode || 'source-over') : 'source-over';
      try { g.drawImage(c, ox + (r.left - cr.left) * sc, oy + (r.top - cr.top) * sc, r.width * sc, r.height * sc); } catch (e) {}
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    const label = `${String(t.symbol).split(':').pop()} · ${t.dir > 0 ? 'Long' : 'Short'} · ${new Date().toLocaleTimeString()}`;
    g.font = `600 ${Math.round(14 * cv.height / 720)}px -apple-system, system-ui, sans-serif`;
    const pad = 10 * cv.height / 720, w = g.measureText(label).width + pad * 2, h = 24 * cv.height / 720;
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(pad, cv.height - h - pad, w, h);
    g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(label, pad * 2, cv.height - pad - h / 2);
  }
  let nextVideo = null;
  function videoStart(t) {
    if (!S.rec.on || !S.rec.video || S.extras.allOff || typeof MediaRecorder === 'undefined') return;
    if (vid) {
      // Still filming the last few seconds of the previous trade: finish that video now, then start this one.
      if (vid.stopTimer) { nextVideo = t; clearTimeout(vid.stopTimer); clearTimeout(vid.maxTimer); try { vid.mr.stop(); } catch (e) {} }
      return;
    }
    if (navigator.locks && navigator.locks.request) {
      // Only one window records. The lock is held until this recording ends.
      navigator.locks.request('tvwp-video', { ifAvailable: true }, lock => {
        if (vid) return;
        if (!lock) return;                     // another window is filming; the sync tries again
        return new Promise(done => startRecording(t, done));
      }).catch(() => {});
    } else startRecording(t, () => {});
  }
  // Video size. "native" = the chart's real screen pixels (sharpest your screen can give, no upscaling).
  const even = n => Math.max(2, Math.round(n / 2) * 2);
  function chartPixels() {
    const cont = document.querySelector('.chart-container.active') || document.querySelector('.chart-container');
    if (!cont) return null;
    const r = cont.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    return r.width > 50 && r.height > 50 ? { w: Math.round(r.width * d), h: Math.round(r.height * d) } : null;
  }
  function recSize() {
    const q = String(S.rec.quality || '720');
    if (q === 'native') {
      const c = chartPixels() || { w: 1920, h: 1080 };
      const k = Math.min(1, 3840 / c.w, 2160 / c.h);              // at most 4K
      return { W: even(c.w * k), H: even(c.h * k) };
    }
    const H = { 540: 540, 720: 720, 1080: 1080, 1440: 1440, 2160: 2160 }[q] || 720;
    return { W: even(H * 16 / 9), H };
  }
  function recBitrate(W, H) {
    if (String(S.rec.quality) === '540') return 3.5e5;             // small enough for Notion's free plan
    return Math.max(2e6, Math.min(25e6, Math.round(W * H * 30 * 0.08)));   // ~5 Mbps at 1080p, ~9 at 1440p, ~20 at 4K
  }
  function startRecording(t, done) {
    const o = recLoad().open[t.symbol];
    if (!o || o.id !== t.id || o.video) { done(); return; }   // trade already closed, or already being filmed
    try {
      const { W, H } = recSize();
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      drawChartFrame(g, cv, t);
      const stream = cv.captureStream(30);
      // 1440p and up: H.264 (.mp4), which graphics cards encode in hardware, so recording doesn't load your CPU. Below that: VP9 (.webm).
      const hw = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1', 'video/mp4'];
      const sw = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      const mime = (H >= 1440 ? hw.concat(sw) : sw).find(m => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || '';
      const mr = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: recBitrate(W, H) });
      // Pieces go to disk every ~10 s, so a long trade never sits in memory, and a reload or crash keeps what was filmed.
      let pend = [], seq = 0, flushing = Promise.resolve();
      const started = Date.now(), type = mr.mimeType || mime || 'video/webm';
      const flush = () => {
        if (!pend.length) return flushing;
        const b = new Blob(pend, { type }); pend = [];
        const n = seq++;
        flushing = flushing.then(() => DB.videoPut({ id: 'p_' + t.id + '_' + String(n).padStart(5, '0'), tradeId: t.id, part: n, blob: b, mime: type, started }))
          .catch(e => { videoErr[t.id] = (e && (e.name === 'QuotaExceededError' ? 'the browser ran out of storage space' : e.message)) || String(e); wickWarn('[Wick] video piece not saved', e); });
        return flushing;
      };
      mr.ondataavailable = e => { if (e.data && e.data.size) { pend.push(e.data); if (pend.length >= 10) flush(); } };
      const stopTick = videoTicker(30, () => drawChartFrame(g, cv, t));
      vid = { tradeId: t.id, mr, stopTick, started, stopTimer: null, maxTimer: null };
      vid.maxTimer = setTimeout(() => videoStop(t.id, 0), 30 * 60000);      // 30-minute cap per trade
      mr.onstop = async () => {
        stopTick();
        vid = null;
        try {
          flush(); await flushing;
          const ok = await joinVideo(t.id, Date.now());
          if (!ok) pendingNoVideo.add(t.id);
          else { videoUpload('v_' + t.id); await videoCleanup(); }
        } catch (e) { wickWarn('[Wick] video save failed', e); }
        if (buildUI.onJournal) buildUI.onJournal();
        folderSync();
        done();
        if (nextVideo) { const n = nextVideo; nextVideo = null; setTimeout(() => videoStart(n), 50); }
      };
      mr.start(1000);
      // remember on the open trade that it has a video
      withLock('tvwp-rec', () => { const st = recLoad(); if (st.open[t.symbol] && st.open[t.symbol].id === t.id) { st.open[t.symbol].video = true; recSave(st); } });
      if (buildUI.onJournal) buildUI.onJournal();
    } catch (e) {
      wickWarn('[Wick] video recording unavailable', e);
      vid = null; done();
    }
  }
  const videoErr = {};
  // Joins a trade's saved pieces into one video and links it to the trade. Returns false if nothing was filmed.
  async function joinVideo(tid, ended) {
    const parts = ((await DB.partsFor(tid)) || []).filter(p => p && p.blob && p.blob.size).sort((a, b) => a.part - b.part);
    const rec = await DB.tradeGet(tid);
    if (!parts.length) {
      if (rec && rec.videoId && !(await DB.videoGet(rec.videoId))) { rec.videoId = null; rec.videoNote = videoErr[tid] || ''; await DB.tradePut(rec); }
      await DB.partsDel(tid);
      return false;
    }
    const type = parts[0].mime || parts[0].blob.type || 'video/webm';
    const blob = new Blob(parts.map(p => p.blob), { type });
    await DB.videoPut({ id: 'v_' + tid, tradeId: tid, blob, size: blob.size, mime: type, started: parts[0].started, ended: ended || Date.now(), partial: !!videoErr[tid] });
    await DB.partsDel(tid);
    if (rec && (rec.videoId !== 'v_' + tid || rec.videoExt !== videoExt(type))) { rec.videoId = 'v_' + tid; rec.videoExt = videoExt(type); await DB.tradePut(rec); }
    return true;
  }
  // After a reload or crash: pieces nobody is recording any more are joined into a video.
  async function recoverVideos() {
    const run = async () => {
      const keys = ((await DB.partKeys()) || []).map(String);
      const tids = [...new Set(keys.map(k => k.slice(2, k.lastIndexOf('_'))))];
      for (const tid of tids) { if (vid && vid.tradeId === tid) continue; try { await joinVideo(tid); } catch (e) {} }
      if (tids.length && buildUI.onJournal) buildUI.onJournal();
    };
    try {
      if (navigator.locks && navigator.locks.request) await navigator.locks.request('tvwp-video', { ifAvailable: true }, lock => lock ? run() : null);
      else await run();
    } catch (e) {}
  }
  setTimeout(recoverVideos, 4000);
  function videoStop(tradeId, delay = 8000) {
    if (!vid || vid.tradeId !== tradeId) return;
    if (vid.stopTimer && delay) return;            // already finishing
    clearTimeout(vid.stopTimer);
    vid.stopTimer = setTimeout(() => {          // keep a few seconds after the exit
      if (!vid || vid.tradeId !== tradeId) return;
      clearTimeout(vid.maxTimer);
      try { vid.mr.state !== 'inactive' ? vid.mr.stop() : null; } catch (e) {}
    }, delay);
  }
  async function videoCleanup() {
    const keep = Math.max(1, +S.rec.keep || 25);
    const keys = ((await DB.videoKeys()) || []).map(String).sort();
    let old = keys.slice(0, Math.max(0, keys.length - keep));
    if (S.rec.folderOn && old.length) {
      // Keep videos that haven't reached your folder yet (up to 3x the limit), so nothing is lost while it waits.
      let done = new Set();
      try { done = new Set(JSON.parse(localStorage.getItem('tvwp_folder_written') || '[]')); } catch (e) {}
      const waiting = old.filter(k => !done.has(k));
      if (keys.length <= keep * 3) old = old.filter(k => done.has(k));
      else old = old.filter(k => done.has(k)).concat(waiting.slice(0, keys.length - keep * 3));
    }
    if (!old.length) return;
    const gone = new Set(old);
    for (const k of old) await DB.videoDel(k);
    for (const t of (await DB.tradesAll()) || []) {
      if (t.videoId && gone.has(t.videoId)) { t.videoId = null; await DB.tradePut(t); }
    }
    journalDirty = true;
  }
  window.addEventListener('pagehide', () => { if (vid) try { vid.mr.stop(); } catch (e) {} });

  /* ---- journal files: CSV, a full backup, and saving into a real folder ---- */
  const shortSymbol = sym => String(sym).split(':').pop();
  function tradesToCsv(trades) {
    const head = ['Open time', 'Close time', 'Symbol', 'Side', 'Qty', 'Entry', 'Exit', 'Ticks', 'Gross P&L', 'Commission', 'Net P&L', 'Currency', 'Seconds held', 'Caught up', 'Has video'];
    const q = v => { const x = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
    const rows = trades.slice().sort((a, b) => a.openTime - b.openTime).map(t => [new Date(t.openTime).toISOString(), new Date(t.closeTime).toISOString(), shortSymbol(t.symbol), t.dir > 0 ? 'Long' : 'Short', t.qty,
      t.entry, t.exit, t.ticks, t.gross !== null && t.gross !== undefined ? +t.gross.toFixed(2) : '', +(+t.commission || 0).toFixed(2), t.net !== null && t.net !== undefined ? +t.net.toFixed(2) : '', t.currency,
      Math.round((t.closeTime - t.openTime) / 1000), t.backfilled ? 'yes' : '', t.videoId ? 'yes' : ''].map(q).join(','));
    return '﻿' + [head.join(','), ...rows].join('\r\n');
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  const videoExt = mime => /mp4/i.test(String(mime || '')) ? 'mp4' : 'webm';
  function videoFileName(t, id, ext) {
    ext = ext || (t && t.videoExt) || 'webm';
    if (!t) return `${id}.${ext}`;
    const d = new Date(t.openTime);
    const stamp = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
    const res = (t.net ?? t.ticks ?? 0) > 0 ? 'WIN' : (t.net ?? t.ticks ?? 0) < 0 ? 'LOSS' : 'FLAT';
    return `${stamp} ${t.dir > 0 ? 'Long' : 'Short'} ${t.qty} ${shortSymbol(t.symbol)} ${res}.${ext}`.replace(/[\\/:*?"<>|]/g, '-');
  }
  const FOLDER_DONE = 'tvwp_folder_written';
  const folder = { status: 'off', last: 0, count: 0, error: '' };
  function folderSupported() { return typeof window.showDirectoryPicker === 'function'; }
  async function writeFile(dir, name, data) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(data);
    await w.close();
  }
  // Some apps don't have the permission check at all; there the folder is simply usable.
  async function folderPerm(handle, mode, ask) {
    if (typeof handle.queryPermission !== 'function') return 'granted';
    let perm = 'prompt';
    try { perm = await handle.queryPermission({ mode }); } catch (e) {}
    if (perm !== 'granted' && ask && typeof handle.requestPermission === 'function') { try { perm = await handle.requestPermission({ mode }); } catch (e) {} }
    return perm;
  }
  async function folderHandle() { try { const r = await DB.kvGet('folder'); return r && r.handle; } catch (e) { return null; } }
  async function chooseFolder() {
    if (!folderSupported()) throw new Error('This browser can\'t save into folders.');
    const handle = await window.showDirectoryPicker({ id: 'tvwp-journal', mode: 'readwrite', startIn: 'documents' });
    await DB.kvPut({ k: 'folder', handle });
    try { localStorage.removeItem(FOLDER_DONE); } catch (e) {}
    S.rec.folderOn = true; S.rec.folderName = handle.name;
    save('journal');
    await folderSync(true);
  }
  // Copies everything not yet in the folder. Safe to run any time; only one window writes at a time.
  let folderBusy = false, folderAgain = false;
  async function folderSync(interactive) {
    if (!S.rec.folderOn) { folder.status = 'off'; return; }
    if (folderBusy) { folderAgain = true; return; }
    folderBusy = true;
    try {
      const handle = await folderHandle();
      if (!handle) { folder.status = 'none'; return; }
      if ((await folderPerm(handle, 'readwrite', interactive)) !== 'granted') { folder.status = 'needs'; return; }
      await withLock('tvwp-folder', async () => {
        const trades = (await DB.tradesAll()) || [];
        await writeFile(handle, 'trades.csv', new Blob([tradesToCsv(trades)], { type: 'text/csv' }));
        let done = [];
        try { done = JSON.parse(localStorage.getItem(FOLDER_DONE) || '[]'); } catch (e) {}
        const doneSet = new Set(done);
        const byVideo = new Map(trades.filter(t => t.videoId).map(t => [t.videoId, t]));
        const keys = ((await DB.videoKeys()) || []).map(String).filter(k => !doneSet.has(k));
        if (keys.length) {
          const vdir = await handle.getDirectoryHandle('Videos', { create: true });
          for (const k of keys) {
            const v = await DB.videoGet(k);
            if (!v || !v.blob) continue;
            await writeFile(vdir, videoFileName(byVideo.get(k), k, videoExt(v.mime || v.blob.type)), v.blob);
            doneSet.add(k);
            try { localStorage.setItem(FOLDER_DONE, JSON.stringify([...doneSet].slice(-2000))); } catch (e) {}
          }
        }
        folder.count = doneSet.size;
        // full backup; each trade lists its video file so other tools (like the Notion sync) can find it
        const withFiles = trades.map(t => ({ ...t, videoFile: t.videoId && doneSet.has(t.videoId) ? 'Videos/' + videoFileName(t, t.videoId) : null }));
        await writeFile(handle, 'journal-backup.json', new Blob([JSON.stringify({ app: 'Wick', version: VERSION, saved: new Date().toISOString(), trades: withFiles }, null, 1)], { type: 'application/json' }));
      });
      folder.status = 'ok'; folder.last = Date.now(); folder.error = '';
    } catch (e) {
      folder.status = 'error'; folder.error = (e && e.message) || String(e);
      wickWarn('[Wick] saving to folder failed', e);
    } finally {
      folderBusy = false;
      if (buildUI.onFolder) buildUI.onFolder();
      if (folderAgain) { folderAgain = false; setTimeout(() => folderSync(), 200); }
    }
  }
  async function restoreFromFolder() {
    const handle = await folderHandle();
    if (!handle) throw new Error('Pick a folder first.');
    if ((await folderPerm(handle, 'read', true)) !== 'granted') throw new Error('Allow access to the folder to restore.');
    const fh = await handle.getFileHandle('journal-backup.json');
    const data = JSON.parse(await (await fh.getFile()).text());
    const have = new Set(((await DB.tradesAll()) || []).map(t => t.id));
    let added = 0;
    for (const t of (data && data.trades) || []) {
      if (!t || !t.id || have.has(t.id) || !isFinite(t.openTime) || !isFinite(t.closeTime)) continue;
      await DB.tradePut({ ...t, videoId: null });
      added++;
    }
    return added;
  }
  // Ask the browser to keep this data even when the disk gets full.
  let storageInfo = { persisted: false, used: 0 };
  async function protectStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) storageInfo.persisted = (await navigator.storage.persisted()) || (await navigator.storage.persist());
      if (navigator.storage && navigator.storage.estimate) storageInfo.used = ((await navigator.storage.estimate()) || {}).usage || 0;
    } catch (e) {}
  }
  setTimeout(() => { protectStorage(); folderSync(); }, 4000);

  // TradingView's own "play sound on order execution" switch.
  function tvSoundPref() {
    try { return window.TradingViewApi.trading().orderExecutedSoundParams.enabled; } catch (e) { return null; }
  }
  function applyMute() {
    const p = tvSoundPref();
    if (!p || typeof p.value !== 'function') return false;
    const want = S.sounds.enabled && S.sounds.muteTV && !S.extras.allOff;
    if (want) {
      if (p.value()) { try { localStorage.setItem('tvwp_tvsound_was_on', '1'); } catch (e) {} p.setValue(false); }
    } else if (localStorage.getItem('tvwp_tvsound_was_on') === '1') {
      p.setValue(true);
      try { localStorage.removeItem('tvwp_tvsound_was_on'); } catch (e) {}
    }
    return true;
  }
  let muteApplied = false;
  setInterval(() => {
    hookBroker();
    if (!muteApplied) muteApplied = applyMute();
  }, 1500);

  /* =========================================================
   * Indicators drawn by this script.
   * Your TradingView indicators + these never go above your plan's
   * indicators-per-chart limit.
   * ======================================================= */
  const IND_TYPES = { ema: 'EMA', sma: 'SMA', wma: 'WMA', vwap: 'VWAP (daily)', bb: 'Bollinger Bands', qt: 'Quarterly Theory', po3: 'Power of Three (HTF candles)' };
  const IND_DEFAULT_LEN = { ema: 20, sma: 50, wma: 20, vwap: 0, bb: 20, qt: 0, po3: 0 };
  const PLAN_LIMITS = [['ultimate', 'Ultimate', 50], ['premium', 'Premium', 25], ['plus', 'Plus', 10]];
  function planLimit() {
    let p = '';
    try { p = String((window.user && window.user.pro_plan) || '').toLowerCase(); } catch (e) {}
    if (!p) return { name: 'Basic', limit: 2 };
    for (const [k, name, limit] of PLAN_LIMITS) if (p.includes(k)) return { name, limit };
    return { name: 'Essential', limit: 5 };
  }
  let nativeCount = 0;
  function countNative() {
    // Same rule TradingView uses: only indicators that are showing take up a slot.
    try {
      const ac = window.TradingViewApi.activeChart();
      nativeCount = ac.getAllStudies().filter(st => {
        try { const o = ac.getStudyById(st.id); return typeof o.isVisible === 'function' ? o.isVisible() : true; }
        catch (e) { return true; }
      }).length;
    } catch (e) {}
    return nativeCount;
  }
  function overlaySlots() { return Math.max(0, planLimit().limit - nativeCount); }
  function activeOverlays() { return S.extras.allOff || S.ind.paused ? [] : S.ind.list.filter(x => x.on).slice(0, overlaySlots()); }

  function readBars(ms) {
    const b = ms.bars(), f = b.firstIndex(), l = b.lastIndex();
    const d = { idx: [], t: [], o: [], h: [], l: [], c: [], v: [] };
    if (f === null || l === null || f === undefined) return d;
    for (let i = f; i <= l; i++) {
      const v = b.valueAt(i);
      if (!v) continue;
      d.idx.push(i); d.t.push(v[0]); d.o.push(v[1]); d.h.push(v[2]); d.l.push(v[3]); d.c.push(v[4]); d.v.push(v[5] || 0);
    }
    addNyTime(d);
    return d;
  }

  // New York wall-clock time for each bar. Futures trading days start at 18:00 New York time.
  const nyFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'
  });
  const nyOffsetCache = new Map();
  function nyOffset(ms) {
    const key = Math.floor(ms / 3600000);
    let off = nyOffsetCache.get(key);
    if (off === undefined) {
      const p = {};
      for (const x of nyFmt.formatToParts(new Date(key * 3600000))) p[x.type] = +x.value;
      off = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) - key * 3600000;
      if (nyOffsetCache.size > 5000) nyOffsetCache.clear();
      nyOffsetCache.set(key, off);
    }
    return off;
  }
  const DAY = 86400000, SHIFT = 6 * 3600000;
  function addNyTime(d) {
    const n = d.t.length;
    d.wall = new Array(n); d.tday = new Array(n); d.tmin = new Array(n); d.tdow = new Array(n);
    for (let i = 0; i < n; i++) {
      const ms = d.t[i] * 1000, wall = ms + nyOffset(ms), sh = wall + SHIFT;
      d.wall[i] = wall;
      d.tday[i] = Math.floor(sh / DAY);                       // trading day number
      d.tmin[i] = Math.floor((sh - d.tday[i] * DAY) / 60000); // minutes since 18:00
      d.tdow[i] = (d.tday[i] + 4) % 7;                        // weekday of the trading day, 0 = Sunday
    }
  }

  const SOURCES = { close: 'Close', open: 'Open', high: 'High', low: 'Low', hl2: 'HL2', hlc3: 'HLC3', ohlc4: 'OHLC4' };
  const MA_FIELDS = [['len', 'Length', 'int', 1, 500], ['src', 'Source', 'src'], ['offset', 'Offset', 'int', -200, 200]];
  const IND_FIELDS = {
    ema: MA_FIELDS, sma: MA_FIELDS, wma: MA_FIELDS,
    vwap: [['src', 'Source', 'src'], ['anchor', 'Anchor', 'select', { session: 'Session (daily)', week: 'Week', month: 'Month' }],
      ['bandMult', 'Bands (std dev, 0 = off)', 'float', 0, 5], ['color2', 'Band color', 'color']],
    bb: [['len', 'Length', 'int', 1, 500], ['src', 'Source', 'src'], ['mult', 'Std dev', 'float', 0.1, 10],
      ['offset', 'Offset', 'int', -200, 200], ['color2', 'Band color', 'color'], ['fill', 'Fill opacity', 'float', 0, 1]],
    qt: [['daysBack', 'Trading days to show', 'int', 1, 10], ['showSessions', '6-hour sessions', 'bool'],
      ['show90', '90-minute quarters', 'bool'], ['showMicro', '22.5-minute quarters', 'bool'],
      ['shade', 'Shade sessions', 'bool'], ['labels', 'Labels', 'bool'], ['fill', 'Shade opacity', 'float', 0, 0.5],
      ['showTO', 'Daily & session True Opens', 'bool'], ['showWeekTO', 'Weekly True Open', 'bool'],
      ['color2', 'True Open color', 'color']],
    po3: [['htf', 'Timeframe', 'select', { 60: '1 hour', 240: '4 hours', D: 'Daily', W: 'Weekly' }],
      ['count', 'Candles', 'int', 1, 6], ['cw', 'Candle width', 'int', 4, 40], ['gap', 'Distance from price', 'int', 10, 300],
      ['upColor', 'Up candle', 'color'], ['downColor', 'Down candle', 'color'], ['showLevels', 'Open / High / Low lines', 'bool']]
  };
  const TYPE_DEFAULTS = {
    qt: { color: '#787b86', color2: '#ffeb3b', daysBack: 3, showSessions: true, show90: true, showMicro: false,
      shade: true, labels: true, fill: 0.06, showTO: true, showWeekTO: true, width: 1, style: 'dashed' },
    po3: { color: '#b2b5be', htf: '240', count: 3, cw: 12, gap: 40, upColor: '#26a69a', downColor: '#ef5350',
      showLevels: true, width: 1, style: 'dotted' }
  };
  const STYLE_FIELDS = [['color', 'Color', 'color'], ['width', 'Line width', 'select', { 1: '1', 2: '2', 3: '3', 4: '4' }],
    ['style', 'Line style', 'select', { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' }]];
  function normInd(ind) {
    const base = { len: IND_DEFAULT_LEN[ind.type] || 20, src: ind.type === 'vwap' ? 'hlc3' : 'close', offset: 0,
      width: 2, style: 'solid', color: '#2962ff', color2: ind.color || '#2962ff', mult: 2, fill: 0.08,
      anchor: 'session', bandMult: 0, ...(TYPE_DEFAULTS[ind.type] || {}) };
    for (const k of Object.keys(base)) if (ind[k] === undefined || ind[k] === null || ind[k] === '') ind[k] = base[k];
    return ind;
  }
  function indSummary(ind) {
    if (ind.type === 'qt') return 'Quarterly Theory';
    if (ind.type === 'po3') return 'PO3 ' + ({ 60: '1H', 240: '4H', D: 'D', W: 'W' }[ind.htf] || ind.htf);
    if (ind.type === 'vwap') return `VWAP ${ind.anchor === 'session' ? 'daily' : ind.anchor}${ind.bandMult > 0 ? ' ±' + ind.bandMult : ''}`;
    const src = ind.src !== 'close' ? ' ' + ind.src : '';
    return `${IND_TYPES[ind.type].replace(' (daily)', '')} ${ind.len}${ind.type === 'bb' ? ' ' + ind.mult : ''}${src}`;
  }
  function srcArr(d, src) {
    switch (src) {
      case 'open': return d.o;
      case 'high': return d.h;
      case 'low': return d.l;
      case 'hl2': return d.h.map((h, i) => (h + d.l[i]) / 2);
      case 'hlc3': return d.h.map((h, i) => (h + d.l[i] + d.c[i]) / 3);
      case 'ohlc4': return d.o.map((o, i) => (o + d.h[i] + d.l[i] + d.c[i]) / 4);
      default: return d.c;
    }
  }

  // Returns { lines: [main, ...bands], fill: [upper, lower] | null }
  function computeInd(ind, d) {
    normInd(ind);
    const c = srcArr(d, ind.src), n = c.length, len = Math.max(1, Math.round(ind.len || 1));
    const line = () => new Array(n).fill(null);
    if (ind.type === 'sma' || ind.type === 'bb') {
      const mid = line(), up = line(), lo = line(), k = ind.type === 'bb' ? +ind.mult : 0;
      let sum = 0, sq = 0;
      for (let i = 0; i < n; i++) {
        sum += c[i]; sq += c[i] * c[i];
        if (i >= len) { sum -= c[i - len]; sq -= c[i - len] * c[i - len]; }
        if (i >= len - 1) {
          const m = sum / len;
          mid[i] = m;
          const sd = Math.sqrt(Math.max(0, sq / len - m * m));
          up[i] = m + k * sd; lo[i] = m - k * sd;
        }
      }
      return ind.type === 'bb' ? { lines: [mid, up, lo], fill: [1, 2] } : { lines: [mid], fill: null };
    }
    if (ind.type === 'ema') {
      const out = line(), k = 2 / (len + 1);
      let e = null, seed = 0;
      for (let i = 0; i < n; i++) {
        if (i < len) { seed += c[i]; if (i === len - 1) { e = seed / len; out[i] = e; } continue; }
        e = c[i] * k + e * (1 - k);
        out[i] = e;
      }
      return { lines: [out], fill: null };
    }
    if (ind.type === 'wma') {
      const out = line(), wsum = len * (len + 1) / 2;
      for (let i = len - 1; i < n; i++) {
        let acc = 0;
        for (let j = 0; j < len; j++) acc += c[i - j] * (len - j);
        out[i] = acc / wsum;
      }
      return { lines: [out], fill: null };
    }
    if (ind.type === 'vwap') {
      const out = line(), up = line(), lo = line(), k = +ind.bandMult || 0;
      let pv = 0, pv2 = 0, vol = 0, key0 = null;
      for (let i = 0; i < n; i++) {
        const dt = new Date(d.t[i] * 1000);
        const key = ind.anchor === 'month' ? dt.getFullYear() * 12 + dt.getMonth()
          : ind.anchor === 'week' ? Math.floor((d.t[i] / 86400 + 3) / 7)
          : dt.getFullYear() * 1000 + dt.getMonth() * 40 + dt.getDate();
        if (key !== key0) { key0 = key; pv = 0; pv2 = 0; vol = 0; }
        const tp = c[i], v = d.v[i] || 0;
        pv += tp * v; pv2 += tp * tp * v; vol += v;
        const vw = vol > 0 ? pv / vol : tp;
        out[i] = vw;
        if (k > 0) {
          const sd = vol > 0 ? Math.sqrt(Math.max(0, pv2 / vol - vw * vw)) : 0;
          up[i] = vw + k * sd; lo[i] = vw - k * sd;
        }
      }
      return k > 0 ? { lines: [out, up, lo], fill: null } : { lines: [out], fill: null };
    }
    return { lines: [], fill: null };
  }

  /* ---- Quarterly Theory (Daye) ---- */
  const SESSION_NAMES = ['Asia', 'London', 'NY AM', 'NY PM'];
  const SESSION_TINT = ['#7e57c2', '#26c6da', '#66bb6a', '#ffa726'];
  function hexRgba(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return hex;
    const v = parseInt(m[1], 16);
    return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
  }
  function drawQT(g, ind, d, env) {
    const { ts, ps, fv, W, H } = env, n = d.t.length;
    if (!n) return;
    const bs = ts.barSpacing();
    const lastDay = d.tday[n - 1], firstDay = lastDay - (Math.max(1, ind.daysBack) - 1);
    const X = i => ts.indexToCoordinate(d.idx[i]);
    const DASH = { solid: [], dashed: [6, 4], dotted: [1.5, 3] };
    // segments for each level: session (6h), quarter (90m), micro (22.5m)
    const key = (i, lvl) => d.tday[i] * 1000 + (lvl === 0 ? Math.floor(d.tmin[i] / 360)
      : lvl === 1 ? Math.floor(d.tmin[i] / 90) : Math.floor(d.tmin[i] / 22.5));
    const segs = [[], [], []];
    for (let lvl = 0; lvl < 3; lvl++) {
      let cur = null;
      for (let i = 0; i < n; i++) {
        if (d.tday[i] < firstDay) continue;
        const k = key(i, lvl);
        if (!cur || cur.k !== k) { cur = { k, s: i, e: i }; segs[lvl].push(cur); } else cur.e = i;
      }
    }
    const visible = sg => { const x0 = X(sg.s) - bs / 2, x1 = X(sg.e) + bs / 2; return x1 >= 0 && x0 <= W ? [x0, x1] : null; };
    // shading per 6h session
    if (ind.shade && ind.showSessions) {
      for (const sg of segs[0]) {
        const v = visible(sg); if (!v) continue;
        g.fillStyle = hexRgba(SESSION_TINT[Math.floor(d.tmin[sg.s] / 360)], Math.max(0, +ind.fill));
        g.fillRect(v[0], 0, v[1] - v[0], H);
      }
    }
    // separators (micro faint, 90m dotted, session solid)
    const sep = (lvl, alpha, dash, width) => {
      g.strokeStyle = hexRgba(ind.color, alpha);
      g.setLineDash(dash); g.lineWidth = width;
      g.beginPath();
      for (const sg of segs[lvl]) {
        const x = Math.round(X(sg.s) - bs / 2) + 0.5;
        if (x < 0 || x > W) continue;
        g.moveTo(x, 0); g.lineTo(x, H);
      }
      g.stroke();
    };
    if (ind.showMicro) sep(2, 0.25, [1, 4], 1);
    if (ind.show90) sep(1, 0.55, [2, 3], 1);
    if (ind.showSessions) sep(0, 0.9, [], Math.max(1, +ind.width));
    g.setLineDash([]);
    // labels
    if (ind.labels) {
      g.font = '10px -apple-system, system-ui, sans-serif';
      g.textBaseline = 'top';
      if (ind.showSessions) for (const sg of segs[0]) {
        const v = visible(sg); if (!v || v[1] - v[0] < 30) continue;
        const si = Math.floor(d.tmin[sg.s] / 360);
        g.fillStyle = hexRgba(SESSION_TINT[si], 0.95);
        g.fillText(`${SESSION_NAMES[si]} · Q${si + 1}`, Math.max(v[0] + 3, 3), 4);
      }
      if (ind.show90) for (const sg of segs[1]) {
        const v = visible(sg); if (!v || v[1] - v[0] < 18) continue;
        g.fillStyle = hexRgba(ind.color, 0.9);
        g.fillText('q' + (Math.floor(d.tmin[sg.s] / 90) % 4 + 1), Math.max(v[0] + 3, 3), 18);
      }
      g.textBaseline = 'alphabetic';
    }
    // True Opens: line from the open of the 2nd quarter to the end of its cycle
    const toLine = (i0, i1, label, dash, width) => {
      const y = Math.round(ps.priceToCoordinate(d.o[i0], fv)) + 0.5;
      const x0 = X(i0) - bs / 2, x1 = i1 === n - 1 ? W : X(i1) + bs / 2;
      if (x1 < 0 || x0 > W) return;
      g.strokeStyle = ind.color2; g.lineWidth = width; g.setLineDash(dash);
      g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
      g.setLineDash([]);
      if (ind.labels) {
        g.font = '10px -apple-system, system-ui, sans-serif';
        g.fillStyle = ind.color2;
        g.fillText(label, Math.max(x0 + 2, 2), y - 3);
      }
    };
    if (ind.showTO) {
      // daily True Open = 00:00 New York (start of London, the day's 2nd quarter)
      const days = new Map();
      for (let i = 0; i < n; i++) {
        if (d.tday[i] < firstDay) continue;
        let r = days.get(d.tday[i]);
        if (!r) days.set(d.tday[i], r = { to: -1, end: i });
        r.end = i;
        if (r.to < 0 && d.tmin[i] >= 360) r.to = i;
      }
      for (const r of days.values()) if (r.to >= 0) toLine(r.to, r.end, 'Daily TO', DASH[ind.style] || [], Math.max(1, +ind.width) + 0.5);
      // session True Open = start of each session's 2nd 90-minute quarter
      for (const sg of segs[0]) {
        let to = -1;
        for (let i = sg.s; i <= sg.e; i++) if (d.tmin[i] % 360 >= 90) { to = i; break; }
        if (to >= 0) toLine(to, sg.e, 'Session TO', [2, 3], 1);
      }
    }
    if (ind.showWeekTO) {
      // weekly True Open = Monday 18:00 New York (start of the week's 2nd day, Tuesday's session)
      let wk = -1;
      for (let i = n - 1; i >= 0; i--) {
        if (d.tdow[i] === 2 && (i === 0 || d.tday[i - 1] !== d.tday[i])) { wk = i; break; }
        if (d.tdow[i] === 1 || d.tdow[i] === 0) break;   // still Monday: this week's TO isn't here yet
      }
      if (wk >= 0) toLine(wk, n - 1, 'Weekly TO', [8, 4], Math.max(1, +ind.width) + 1);
    }
  }

  /* ---- Power of Three: higher-timeframe candles to the right of price ---- */
  function htfKey(d, i, htf) {
    const sh = d.wall[i] + SHIFT;
    if (htf === 'W') return Math.floor((Math.floor(sh / DAY) + 3) / 7);  // weeks start Sunday 18:00
    if (htf === 'D') return d.tday[i];
    const mins = +htf || 240;
    return Math.floor(sh / (mins * 60000));                         // 4H: 18:00, 22:00, 02:00 ...
  }
  function drawPO3(g, ind, d, env) {
    const { ts, ps, fv, W } = env, n = d.t.length;
    if (!n) return;
    const candles = [];
    let cur = null;
    for (let i = 0; i < n; i++) {
      const k = htfKey(d, i, ind.htf);
      if (!cur || cur.k !== k) { cur = { k, s: i, o: d.o[i], h: d.h[i], l: d.l[i], c: d.c[i] }; candles.push(cur); }
      else { cur.h = Math.max(cur.h, d.h[i]); cur.l = Math.min(cur.l, d.l[i]); cur.c = d.c[i]; }
    }
    const show = candles.slice(-Math.max(1, ind.count));
    const Y = p => ps.priceToCoordinate(p, fv);
    const lastX = ts.indexToCoordinate(d.idx[n - 1]);
    const cw = Math.max(4, +ind.cw), step = cw + Math.max(4, Math.round(cw * 0.6));
    const live = show[show.length - 1];
    if (ind.showLevels && live) {
      const x0 = ts.indexToCoordinate(d.idx[live.s]);
      const DASH = { solid: [], dashed: [6, 4], dotted: [1.5, 3] };
      g.setLineDash(DASH[ind.style] || []);
      g.lineWidth = Math.max(1, +ind.width);
      g.font = '10px -apple-system, system-ui, sans-serif';
      for (const [p, name] of [[live.o, 'Open'], [live.h, 'High'], [live.l, 'Low']]) {
        const y = Math.round(Y(p)) + 0.5;
        g.strokeStyle = hexRgba(ind.color, 0.8);
        g.beginPath(); g.moveTo(Math.max(0, x0), y); g.lineTo(Math.min(W, lastX + ind.gap - 6), y); g.stroke();
        g.fillStyle = hexRgba(ind.color, 0.9);
        g.fillText(`HTF ${name}`, Math.max(2, x0 + 2), y - 3);
      }
      g.setLineDash([]);
    }
    let x = lastX + Math.max(10, +ind.gap);
    for (const c of show) {
      const up = c.c >= c.o, col = up ? ind.upColor : ind.downColor;
      const cx = Math.round(x + cw / 2) + 0.5;
      g.strokeStyle = col; g.lineWidth = 1;
      g.beginPath(); g.moveTo(cx, Y(c.h)); g.lineTo(cx, Y(c.l)); g.stroke();
      const yo = Y(c.o), yc = Y(c.c);
      g.fillStyle = col;
      g.fillRect(Math.round(x), Math.min(yo, yc), cw, Math.max(1, Math.abs(yc - yo)));
      x += step;
    }
    if (show.length) {
      g.font = '10px -apple-system, system-ui, sans-serif';
      g.fillStyle = hexRgba(ind.color, 0.9);
      const label = ({ 60: '1H', 240: '4H', D: 'Daily', W: 'Weekly' }[ind.htf] || ind.htf);
      const top = Math.min(...show.map(c => Y(c.h)));
      g.fillText(label, lastX + Math.max(10, +ind.gap), top - 6);
    }
  }
  const IND_DRAW = { qt: drawQT, po3: drawPO3 };
  window.__tvwpTest = { addNyTime, htfKey };   // used by the automated tests

  let indCanvas = null, indSig = '', indData = null, indDataSig = '', indLoop = false;
  function indPaneEl() {
    return document.querySelector('.chart-container.active .chart-markup-table.pane .chart-gui-wrapper') ||
           document.querySelector('.chart-markup-table.pane .chart-gui-wrapper');
  }
  function removeIndCanvas() { if (indCanvas) { indCanvas.remove(); indCanvas = null; } indSig = ''; }

  let indErrors = 0;
  function indFrame() {
    try { indFrameInner(); indErrors = 0; }
    catch (e) {
      // never let a bad frame spam errors or freeze the chart; back off and retry
      if (++indErrors === 1) wickWarn('[Wick] indicators paused:', e && e.message);
      if (indErrors > 3) { indLoop = false; removeIndCanvas(); setTimeout(() => { indErrors = 0; startInd(); }, 5000); }
    }
  }
  function indFrameInner() {
    const list = activeOverlays();
    if (!list.length) { removeIndCanvas(); indLoop = false; return; }
    requestAnimationFrame(indFrame);
    let cw, m, ms, ts, ps;
    try {
      cw = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget;
      m = cw.model(); ms = m.mainSeries(); ts = m.timeScale(); ps = ms.priceScale();
    } catch (e) { return; }
    const host = indPaneEl();
    if (!host) return;
    if (!indCanvas || !indCanvas.isConnected || indCanvas.parentElement !== host) {
      removeIndCanvas();
      indCanvas = document.createElement('canvas');
      indCanvas.className = 'tvwp-ind';
      Object.assign(indCanvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none' });
      const firstCanvas = host.querySelector(':scope > canvas');
      if (firstCanvas) firstCanvas.after(indCanvas); else host.appendChild(indCanvas);
    }
    const b = ms.bars();
    const lastV = b.size() ? b.valueAt(b.lastIndex()) : null;
    const fv = ms.firstValue();
    const dataSig = [b.size(), b.firstIndex(), b.lastIndex(), lastV && lastV.join(',')].join('|');
    const W = host.clientWidth, H = host.clientHeight, dpr = window.devicePixelRatio || 1;
    const sig = [dataSig, W, H, dpr, ts.barSpacing(), ts.indexToCoordinate(b.lastIndex() || 0),
      ps.priceToCoordinate(fv, fv), ps.priceToCoordinate(fv * 1.01, fv), JSON.stringify(list)].join('|');
    if (sig === indSig) return;
    indSig = sig;
    if (dataSig !== indDataSig) { indData = readBars(ms); indDataSig = dataSig; }
    const cv = indCanvas;
    if (cv.width !== Math.round(W * dpr)) cv.width = Math.round(W * dpr);
    if (cv.height !== Math.round(H * dpr)) cv.height = Math.round(H * dpr);
    const g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineJoin = 'round';
    const d = indData;
    let legendY = H - 10;
    const DASH = { solid: [], dashed: [6, 4], dotted: [1.5, 3] };
    const hexA = (hex, a) => {
      const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
      if (!m) return hex;
      const v = parseInt(m[1], 16);
      return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
    };
    for (const ind of list) {
      if (IND_DRAW[ind.type]) {
        normInd(ind);
        g.save();
        try { IND_DRAW[ind.type](g, ind, d, { ts, ps, fv, W, H }); } catch (e) { wickWarn('[Wick] indicator failed', e); }
        g.restore();
        g.font = '11px -apple-system, system-ui, sans-serif';
        g.fillStyle = ind.type === 'qt' ? ind.color2 : ind.color;
        g.fillText(indSummary(ind), 8, legendY);
        legendY -= 15;
        continue;
      }
      const res = computeInd(ind, d);
      const off = Math.round(ind.offset || 0);
      const pts = res.lines.map(vals => vals.map((v, i) => {
        if (v === null || !isFinite(v)) return null;
        const x = ts.indexToCoordinate(d.idx[i] + off);
        if (x < -50 || x > W + 50) return null;
        return [x, ps.priceToCoordinate(v, fv)];
      }));
      if (res.fill && ind.fill > 0) {
        const [a, b] = res.fill, top = [], bot = [];
        for (let i = 0; i < pts[a].length; i++) {
          if (pts[a][i] && pts[b][i]) { top.push(pts[a][i]); bot.push(pts[b][i]); }
        }
        if (top.length > 1) {
          g.beginPath();
          top.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
          for (let i = bot.length - 1; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1]);
          g.closePath();
          g.fillStyle = hexA(ind.color2, Math.min(1, Math.max(0, +ind.fill)));
          g.fill();
        }
      }
      pts.forEach((line, li) => {
        g.beginPath();
        g.setLineDash(DASH[ind.style] || []);
        g.strokeStyle = li === 0 ? ind.color : ind.color2;
        g.lineWidth = li === 0 ? (+ind.width || 2) : Math.max(1, (+ind.width || 2) - 1);
        let pen = false;
        for (const p of line) {
          if (!p) { pen = false; continue; }
          if (pen) g.lineTo(p[0], p[1]); else { g.moveTo(p[0], p[1]); pen = true; }
        }
        g.stroke();
      });
      g.setLineDash([]);
      g.font = '11px -apple-system, system-ui, sans-serif';
      g.fillStyle = ind.color;
      g.fillText(indSummary(ind), 8, legendY);
      legendY -= 15;
    }
  }
  function startInd() {
    if (indLoop) { indSig = ''; return; }
    if (!activeOverlays().length) { removeIndCanvas(); return; }
    indLoop = true;
    requestAnimationFrame(indFrame);
  }
  setInterval(() => {
    const before = nativeCount;
    countNative();
    if (before !== nativeCount) { startInd(); if (buildUI.onInd) buildUI.onInd(); }
    else if (!indLoop && activeOverlays().length) startInd();
  }, 2000);

  /* =========================================================
   * Wick drawings: unlimited, on any TradingView plan.
   * Wick draws these itself, on its own layer over the chart, pinned to price and time,
   * so they never use TradingView's drawing slots. TradingView's own buttons and hotkeys
   * for these tools start Wick's version instead (switchable). Look and handles follow TradingView's.
   * ======================================================= */
  const DRAW_TOOLS = {
    hray:  { name: 'Horizontal Ray', pts: 1, color: '#2962FF', width: 1 },
    vline: { name: 'Vertical Line', pts: 1, color: '#2962FF', width: 1 },
    cross: { name: 'Cross Line', pts: 1, color: '#2962FF', width: 1, retired: true },   // removed: that button is TradingView's crosshair (old ones still show)
    trend: { name: 'Trend Line', pts: 2, color: '#2962FF', width: 2 },
    rect:  { name: 'Rectangle', pts: 2, color: '#9C27B0', width: 1, fill: '#9C27B0', fillA: 0.2 },
    curve: { name: 'Curve', pts: 3, color: '#2962FF', width: 2 },
    hl:    { name: 'Highlighter', pts: -1, color: '#F23645', width: 20, alpha: 0.2 },
    long:  { name: 'Long Position', pts: 1, color: '#787B86', width: 1 },
    short: { name: 'Short Position', pts: 1, color: '#787B86', width: 1 },
    prange: { name: 'Price Range', pts: 2, color: '#2962FF', width: 1, fill: '#2962FF', fillA: 0.2 },
    fib:   { name: 'Fib Retracement', pts: 2, color: '#787B86', width: 1, retired: true },   // removed from Wick (old ones still show and can be removed)
    fibext: { name: 'Trend-Based Fib Extension', pts: 3, clicks: 3, color: '#787B86', width: 1 }
  };
  // TradingView's Fib levels and colors (the ones switched on by default first)
  // TradingView's 24 Fib levels, in its order (level1 … level24) with its colors
  const FIB_LEVELS = [[0, '#808080', 1], [0.236, '#F23645', 1], [0.382, '#FF9800', 1], [0.5, '#4CAF50', 1], [0.618, '#089981', 1], [0.786, '#00BCD4', 1], [1, '#808080', 1],
    [1.618, '#2962FF', 1], [2.618, '#F23645', 1], [3.618, '#9C27B0', 1], [4.236, '#E91E63', 1], [1.272, '#FF9800', 0], [1.414, '#F23645', 0], [2.272, '#FF9800', 0],
    [2.414, '#4CAF50', 0], [2, '#089981', 0], [3, '#00BCD4', 0], [3.272, '#808080', 0], [3.414, '#2962FF', 0], [4, '#F23645', 0], [4.272, '#9C27B0', 0],
    [4.414, '#E91E63', 0], [4.618, '#FF9800', 0], [4.764, '#089981', 0]].map(([v, c, on]) => ({ v, c, on: !!on }));
  // Long / Short Position stats (TradingView's "Stats" list)
  const POS_STATS = [['tpPrice', 'TP price offset', 1], ['tpPct', 'TP percent offset', 1], ['tpTicks', 'TP tick offset', 1], ['tpAmt', 'TP amount', 1], ['tpPL', 'TP PL', 0],
    ['openPL', 'Open/closed PL', 1], ['qty', 'Qty', 1], ['rr', 'Risk/reward ratio', 1], ['slPrice', 'SL price offset', 1], ['slPct', 'SL percent offset', 1], ['slTicks', 'SL tick offset', 1], ['slAmt', 'SL amount', 1], ['slPL', 'SL PL', 0]];
  const PR_STATS = [['range', 'Price range', 1], ['pct', 'Percent change', 1], ['ticks', 'Change in pips', 1]];
  const statsOn = list => Object.fromEntries(list.map(([k, , on]) => [k, !!on]));
  const HL_WIDTHS = [8, 12, 20, 32, 48, 64, 80, 96];   // TradingView's highlighter thicknesses
  const IS_POS = t => t === 'long' || t === 'short', IS_FIB = t => t === 'fib' || t === 'fibext';
  const DR_LIVE = Object.keys(DRAW_TOOLS).filter(t => !DRAW_TOOLS[t].retired);   // tools you can pick
  // each tool's TradingView default style
  function drDefaults(type) {
    const T = DRAW_TOOLS[type], s = { color: T.color, width: T.width, dash: 'solid', lineA: 1 };
    if (type === 'rect') Object.assign(s, { fill: T.fill, fillA: T.fillA, bg: true, border: true, mid: false, midDash: 'dashed', extL: false, extR: false, textV: 'middle', textH: 'center', textColor: '#9C27B0', fontSize: 14 });   // TradingView: text centered inside, purple, 14
    if (type === 'trend') Object.assign(s, { stats: 'hidden', statsPos: 'right', textV: 'top', textH: 'center', fontSize: 14, extL: false, extR: false });   // TradingView: text centered above the line, 14
    if (type === 'hl') s.alpha = T.alpha;
    if (type === 'hray') Object.assign(s, { priceLabel: true, textV: 'top', textH: 'center', fontSize: 12 });
    if (type === 'vline') Object.assign(s, { timeLabel: true, extendLine: true, textV: 'middle', textH: 'center', fontSize: 14, textOrient: 'vertical' });
    if (type === 'cross') Object.assign(s, { priceLabel: true, timeLabel: true });
    if (type === 'curve') Object.assign(s, { extL: false, extR: false, bg: false });
    if (IS_POS(type)) Object.assign(s, { color: '#808080', stopColor: '#F23645', stopA: 0.2, targetColor: '#089981', targetA: 0.2, textColor: '#FFFFFF', textA: 1, fontSize: 12, compact: false, priceLabels: true, statsAlways: false,
      acct: 50000, lot: 1, risk: 1, riskUnit: '%', leverage: 10000, qtyPrec: 'default', posStats: statsOn(POS_STATS) });
    if (type === 'prange') Object.assign(s, { fill: T.fill, fillA: T.fillA, bg: true, labelBg: true, labelColor: '#222222', labelA: 1, textColor: '#FFFFFF', textA: 1, fontSize: 12, extL: false, extR: false,
      prStats: statsOn(PR_STATS), ctColor: '#2962FF', ctA: 1, ctSize: 12, ctBold: false, ctItalic: false });
    if (IS_FIB(type)) Object.assign(s, { width: 2, levels: FIB_LEVELS.map(x => ({ ...x })), trend: true, trendColor: '#808080', trendA: 1, trendDash: 'dashed', trendWidth: 2, extL: false, extR: false, bg: true, fillA: 0.2, reverse: false, showPrices: true, showLevels: 'values', labelsH: 'left', labelsV: 'middle', fontSize: 12, oneColor: false });
    return s;
  }
  // How TradingView names these tools on its buttons (labels / tooltips / internal names)
  const TV_TOOL_MATCH = [
    ['hray', /^(horizontal ray|LineToolHorzRay)$/i], ['vline', /^(vertical line|LineToolVertLine)$/i],
    ['trend', /^(trend line|LineToolTrendLine)$/i],
    ['rect', /^(rectangle|LineToolRectangle)$/i], ['curve', /^(curve|LineToolBezierQuadro)$/i],
    ['hl', /^(highlighter|LineToolHighlighter)$/i],
    ['long', /^(long position|LineToolRiskRewardLong)$/i], ['short', /^(short position|LineToolRiskRewardShort)$/i],
    ['prange', /^(price range|LineToolPriceRange)$/i],
    ['fibext', /^(trend-based fib extension|LineToolTrendBasedFibExtension)$/i]
  ];
  // TradingView's hotkeys for these tools
  const TV_TOOL_KEYS = { j: 'hray', v: 'vline', t: 'trend' };
  const DR_HERE = new Set(['hray', 'vline']);   // TradingView's "draw … here" hotkeys
  const DASHES = { solid: [], dashed: [6, 5], dotted: [2, 3] };

  const DR = {
    items: {}, tomb: {}, sel: null, hover: null, tool: null, draft: null, drag: null, canvas: null, sig: '', loop: false,
    bars: null, barsSig: '', step: 60, ver: 0, ui: null, spec: {}
  };
  function drLoad() {
    try { const j = JSON.parse(localStorage.getItem('tvwp_drawings') || '{}'); DR.items = j.items || {}; DR.tomb = j.tomb || {}; } catch (e) {}
    // forget removed-drawing markers after 60 days (every window has long since heard about them)
    const old = Date.now() - 60 * 864e5; for (const [id, t] of Object.entries(DR.tomb)) if (!(t > old)) delete DR.tomb[id];
  }
  let drSaveT = 0;
  /* Undo / redo for Wick drawings (Ctrl+Z / Ctrl+Y, like TradingView). Each saved change records what the drawings
     looked like before and after. Changes that arrive from another window aren't recorded (they're that window's). */
  DR.undo = []; DR.redo = []; DR.shadow = {}; DR.noHist = 0;
  const drClone = o => o == null ? null : JSON.parse(JSON.stringify(o));
  const drSame = (a, b) => { if (!a || !b) return a === b; const x = { ...a, upd: 0 }, y = { ...b, upd: 0 }; return JSON.stringify(x) === JSON.stringify(y); };
  function drHistRecord(changed, deleted) {
    const e = { b: {}, a: {}, t: Date.now() };
    for (const r of changed) { const was = DR.shadow[r.id] || null; if (drSame(was, r)) continue; e.b[r.id] = drClone(was); e.a[r.id] = drClone(r); }
    for (const id of deleted) { const was = DR.shadow[id]; if (!was) continue; e.b[id] = drClone(was); e.a[id] = null; }
    if (!Object.keys(e.b).length) return;
    DR.undo.push(e); if (DR.undo.length > 100) DR.undo.shift(); setTimeout(drUndoBtns, 0);
    DR.redo = [];
  }
  function drRemapId(from, to, cur) {
    for (const e of [...DR.undo, ...DR.redo, ...(cur ? [cur] : [])]) for (const side of ['b', 'a']) {
      if (from in e[side]) { const r = e[side][from]; delete e[side][from]; if (r) r.id = to; e[side][to] = r; }
    }
  }
  function drHistApply(e, useBefore) {
    const changed = [], deleted = [];
    for (const [id, rec0] of Object.entries(useBefore ? e.b : e.a)) {
      const rec = rec0;
      if (rec == null) { if (DR.items[id]) { delete DR.items[id]; DR.tomb[id] = Date.now(); deleted.push(id); if (DR.sel === id) DR.sel = null; } continue; }
      let nid = id;
      if (DR.tomb[id]) { nid = drNewId(); drRemapId(id, nid, e); }   // a removed drawing comes back with a new id (so every window takes it), renamed in this step too so redo finds it
      const r = drClone(rec); r.id = nid; r.upd = Date.now(); delete DR.tomb[nid];
      DR.items[nid] = r; changed.push(r);
    }
    DR.noHist++; try { drSave(changed, deleted); } finally { DR.noHist--; }
    drKick(); drBarSync(true);
  }
  function drUndo() { const e = DR.undo.pop(); if (!e) return false; drHistApply(e, true); DR.redo.push(e); drUndoBtns(); return true; }
  function drRedo() { const e = DR.redo.pop(); if (!e) return false; drHistApply(e, false); DR.undo.push(e); drUndoBtns(); return true; }
  // toolbar Undo / Redo: greyed out when there's nothing to undo / redo, and the tooltip says what it will undo
  function drUndoBtns() {
    if (!DR.ui) return;
    const u = DR.ui.$('#bUndo'), r = DR.ui.$('#bRedo'); if (!u || !r) return;
    const what = e => { if (!e) return ''; const ids = Object.keys(e.b), n = ids.length; if (n > 1) return ` (${n} drawings)`; const id = ids[0], was = e.b[id], now = e.a[id]; return !was ? ' new drawing' : !now ? ' remove' : ' edit'; };
    u.disabled = !DR.undo.length; r.disabled = !DR.redo.length;
    u.title = 'Undo' + what(DR.undo[DR.undo.length - 1]) + ' (Ctrl+Z)'; r.title = 'Redo' + what(DR.redo[DR.redo.length - 1]) + ' (Ctrl+Y)';
  }
  DR.undoFn = drUndo; DR.redoFn = drRedo;
  function drSave(changed, deleted) {
    if (!DR.noHist) drHistRecord(changed || [], deleted || []);
    for (const r of changed || []) DR.shadow[r.id] = drClone(r);
    for (const id of deleted || []) delete DR.shadow[id];
    clearTimeout(drSaveT);
    drSaveT = setTimeout(() => { try { localStorage.setItem('tvwp_drawings', JSON.stringify({ items: DR.items, tomb: DR.tomb })); } catch (e) {} }, 200);
    // other tabs get the changed drawings themselves (re-reading storage raced the 200 ms save: they took the old copy
    // and could write it back over your edit)
    if (changed && changed.length) { bridgeSend({ t: 'dput', recs: changed }); bc && bc.postMessage({ type: 'drawings', recs: changed }); }
    if (deleted && deleted.length) { bridgeSend({ t: 'ddel', ids: deleted }); bc && bc.postMessage({ type: 'drawings', ids: deleted }); }
    DR.ver++;
  }
  drLoad();
  DR.shadow = drClone(DR.items) || {};
  window.__tvwpDraw = DR; window.__tvwpBridge = bridge;   // read by the automated tests
  DR.saveFn = drSave;
  const drOn = () => S.draw.on && !S.extras.allOff;
  const drSym = () => String(chartSymbol() || '').split(':').pop();
  const drVisible = () => { const sym = drSym(); return Object.values(DR.items).filter(d => d.sym === sym); };

  /* ---- price / time <-> screen ---- */
  function drCtx() {
    try {
      const cw = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget;
      const m = cw.model(), ms = m.mainSeries(), ts = m.timeScale(), ps = ms.priceScale(), fv = ms.firstValue();
      // re-read the bars whenever they're different bars, not just a different count: after a timeframe or symbol switch
      // TradingView often loads the same number of bars under the same index numbers (the old check kept the previous
      // timeframe's times, so drawings landed somewhere else on the new timeframe)
      const b = ms.bars(), fi = b.firstIndex(), li = b.lastIndex(), v0 = fi != null && b.valueAt(fi), v1 = li != null && b.valueAt(li);
      const sig = [b.size(), fi, li, v0 && v0[0], v1 && v1[0], drRes(), chartSymbol()].join('|');
      if (sig !== DR.barsSig) {
        DR.bars = readBars(ms); DR.barsSig = sig;
        const t = DR.bars.t, ix = DR.bars.idx, diffs = [];
        for (let k = Math.max(1, t.length - 60); k < t.length; k++) diffs.push((t[k] - t[k - 1]) / Math.max(1, ix[k] - ix[k - 1]));
        diffs.sort((a, c) => a - c);
        DR.step = diffs.length ? diffs[diffs.length >> 1] : 60;
      }
      if (!DR.bars || !DR.bars.t.length) return null;
      // the bar still forming keeps changing: keep its open / high / low / close current (for the magnet)
      const B = DR.bars, n = B.t.length - 1;
      if (v1 && B.idx[n] === li && B.t[n] === v1[0]) { B.o[n] = v1[1]; B.h[n] = v1[2]; B.l[n] = v1[3]; B.c[n] = v1[4]; }
      return { ts, ps, fv, d: DR.bars, step: DR.step || 60 };
    } catch (e) { return null; }
  }
  // bar index (fractional) <-> time (seconds), interpolated between bars and extended past either end
  function drIdxToTime(c, fi) {
    const { idx, t } = c.d, n = idx.length;
    if (fi <= idx[0]) return t[0] + (fi - idx[0]) * c.step;
    if (fi >= idx[n - 1]) return t[n - 1] + (fi - idx[n - 1]) * c.step;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (idx[mid] <= fi) lo = mid; else hi = mid; }
    return t[lo] + (t[hi] - t[lo]) * (fi - idx[lo]) / (idx[hi] - idx[lo]);
  }
  function drTimeToIdx(c, tm) {
    const { idx, t } = c.d, n = idx.length;
    if (tm <= t[0]) return idx[0] + (tm - t[0]) / c.step;
    if (tm >= t[n - 1]) return idx[n - 1] + (tm - t[n - 1]) / c.step;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= tm) lo = mid; else hi = mid; }
    return idx[lo] + (idx[hi] - idx[lo]) * (tm - t[lo]) / ((t[hi] - t[lo]) || 1);
  }
  function drIdxToX(c, fi) { const i0 = Math.floor(fi); return c.ts.indexToCoordinate(i0) + (fi - i0) * c.ts.barSpacing(); }
  function drXToIdx(c, x) { const base = c.d.idx[c.d.idx.length - 1]; return base + (x - c.ts.indexToCoordinate(base)) / c.ts.barSpacing(); }
  const drPY = (c, p) => c.ps.priceToCoordinate(p, c.fv);
  function drYP(c, y) {
    if (typeof c.ps.coordinateToPrice === 'function') { const v = c.ps.coordinateToPrice(y, c.fv); if (isFinite(v)) return v; }
    const p0 = c.fv, p1 = c.fv * 1.01, y0 = drPY(c, p0), y1 = drPY(c, p1);
    return p0 + (y - y0) * (p1 - p0) / ((y1 - y0) || 1);
  }
  const drXY = (c, pt) => [drIdxToX(c, drTimeToIdx(c, pt.t)), drPY(c, pt.p)];
  const drPt = (c, x, y) => ({ t: drIdxToTime(c, drXToIdx(c, x)), p: drYP(c, y) });
  /* Magnet, like TradingView's: Weak snaps a point to the bar's open / high / low / close only when the mouse is near one,
     Strong always snaps to the nearest of them. Wick uses TradingView's own magnet switch, so both are always the same;
     holding Ctrl turns it on / off while you draw (TradingView does the same). */
  const MAG_WEAK_PX = 45;   // measured on TradingView: Weak snaps within ~43 px of an OHLC value, not at ~47 px
  function tvMagnet() { try { const A = window.TradingViewApi; if (A && typeof A.magnetEnabled === 'function') return A; } catch (e) {} return null; }
  function drMagnetMode() {
    const A = tvMagnet();
    if (A && typeof A.magnetMode === 'function') { try { const m = A.magnetMode().value(); return m === 1 || m === 'strong' ? 'strong' : 'weak'; } catch (e) {} }
    return S.draw.magnetMode === 'strong' ? 'strong' : 'weak';
  }
  function drMagnetOn() {
    const A = tvMagnet();
    if (A) { try { return !!A.magnetEnabled().value(); } catch (e) {} }
    return !!S.draw.magnet;
  }
  function drSetMagnet(on, mode) {
    if (mode) S.draw.magnetMode = mode;
    S.draw.magnet = !!on; save('draw');
    const A = tvMagnet();
    if (A) { try { if (mode && typeof A.magnetMode === 'function') A.magnetMode().setValue(mode === 'strong' ? 1 : 0); A.magnetEnabled().setValue(!!on); } catch (e) {} }
    drToolbarSync();
  }
  // TradingView: holding Shift while drawing / editing turns the magnet off; holding Ctrl flips it — and if the magnet
  // was off, Ctrl gives you the STRONG magnet (whatever Weak / Strong is set to)
  function drSnap(c, x, y, e) {
    const pt = drPt(c, x, y);
    let on = drMagnetOn(), mode = drMagnetMode();
    if (e && e.shiftKey) return pt;
    if (e && (e.ctrlKey || e.metaKey)) { if (on) on = false; else { on = true; mode = 'strong'; } }
    if (!on || !c.d || !c.d.t.length) return pt;
    const fi = Math.round(drXToIdx(c, x)), B = c.d;
    let j = fi - B.idx[0];
    if (B.idx[j] !== fi) j = B.idx.indexOf(fi);
    if (j < 0) return pt;
    let best = null, bd = Infinity;
    for (const p of [B.o[j], B.h[j], B.l[j], B.c[j]]) { const dd = Math.abs(drPY(c, p) - y); if (dd < bd) { bd = dd; best = p; } }
    if (best == null || (mode === 'weak' && bd > MAG_WEAK_PX)) return pt;
    return { t: B.t[j], p: best };
  }
  /* Shift, exactly like TradingView (read from its code):
     - Trend Line: the point snaps to horizontal, vertical or 45° from the other end (nearest of the 8 directions, in screen pixels)
     - Rectangle: corners make a perfect square from the opposite corner; a side handle grows / shrinks the other side by the same amount, centered
     - every tool: moving the whole drawing locks to horizontal or vertical once you're 10 px away from where you grabbed it */
  const SHIFT_45 = new Set(['trend']);
  const sgn = v => v < 0 ? -1 : 1;
  const drScr = (c, q) => [drIdxToX(c, drTimeToIdx(c, q.t)), drPY(c, q.p)];
  const drFromScr = (c, x, y) => ({ t: drIdxToTime(c, drXToIdx(c, x)), p: drYP(c, y) });
  /* Magnet preview, like TradingView: with a tool picked (before the first click), while placing and while dragging a point,
     TradingView's own crosshair (lines, price + time labels, OHLC legend) sits on the open / high / low / close the point
     will snap to. Wick hooks TradingView's own crosshair update and hands it the snapped spot, so it's one update per mouse
     move, in the same frame (no second redraw, no lag). While Wick drags a point TradingView sees no mouse moves, so Wick
     moves the crosshair itself. If TradingView's crosshair can't be reached, Wick draws a small snap dot instead. */
  DR.mods = { shiftKey: false, ctrlKey: false, metaKey: false };
  const drMods = e => { DR.mods = { shiftKey: !!e.shiftKey, ctrlKey: !!e.ctrlKey, metaKey: !!e.metaKey }; };
  // Is one of TradingView's order / position / fill / alert lines under the mouse? (TradingView works that out on every
  // mouse move; its trading lines are tools named LineToolOrder, LineToolPosition, LineToolExecution)
  function tvTradeHover() {
    try {
      const m = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model(), mm = m && typeof m.hoveredSource === 'function' ? m : m.model();
      const hs = mm.hoveredSource && mm.hoveredSource(); if (!hs) return false;
      const n = String(hs.toolname || (hs.constructor && hs.constructor.name) || '');
      return /^LineTool(Order|Position|Execution)$|Alert/i.test(n);
    } catch (e) { return false; }
  }
  function drTvModel() {
    try {
      const m = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model();
      const mm = m && typeof m.model === 'function' ? m.model() : m;
      return mm && typeof mm.setCurrentPosition === 'function' ? mm : (m && typeof m.setCurrentPosition === 'function' ? m : null);
    } catch (e) { return null; }
  }
  const drPreviewing = () => drOn() && !!DR.mouse && ((DR.tool && DR.tool !== 'hl') || (DR.draft && DR.draft.placing && DR.draft.type !== 'hl'));
  function drXhHook() {
    const mm = drTvModel();
    if (!mm || mm.__wickXh) return mm;
    const orig = mm.setCurrentPosition;
    mm.setCurrentPosition = function (x, y, pane, ...rest) {
      if (!DR.xhSelf && !this._isSettingsExternalPosition && drPreviewing()) {
        try {
          if (pane && pane === this.paneForSource(this.mainSeries())) {
            const c = drCtx(), sp = c && drSnapPreview(c, x, y, DR.mods);
            if (sp) { const [sx, sy] = drXY(c, sp); return orig.call(this, sx, sy, pane, ...rest); }
          }
        } catch (e) {}
      }
      return orig.call(this, x, y, pane, ...rest);
    };
    mm.__wickXh = orig;
    return mm;
  }
  function drCrosshairNow(c, pt) {
    const [x, y] = drXY(c, pt);
    const mm = drXhHook();
    if (mm) {
      DR.xhSelf = true;
      try { mm.setCurrentPosition(x, y, mm.paneForSource(mm.mainSeries())); if (DR.snapMk) { DR.snapMk = null; drKick(); } return true; } catch (e) {} finally { DR.xhSelf = false; }
    }
    if (!DR.snapMk || DR.snapMk.x !== x || DR.snapMk.y !== y) { DR.snapMk = { x, y }; drKick(); }
    return false;
  }
  const drCrosshairTo = (c, pt) => drCrosshairNow(c, pt);   // only used where TradingView doesn't see the mouse (Wick's drags)
  function drCrosshairOff() { if (DR.snapMk) { DR.snapMk = null; drKick(); } }
  // the point the magnet would snap to under the mouse, or null when it wouldn't snap
  function drSnapPreview(c, x, y, e) {
    const raw = drPt(c, x, y), s = drSnap(c, x, y, e);
    return s.t === raw.t && s.p === raw.p ? null : s;
  }
  function drSnap45(c, pt, an) {
    const [ax, ay] = drScr(c, an), [px, py] = drScr(c, pt), dx = px - ax, dy = py - ay;
    const k = Math.round(Math.atan2(dx, dy) / Math.PI * 4);
    if (Math.abs(k) === 2) return { t: pt.t, p: an.p };                    // horizontal
    if (k === 0 || Math.abs(k) === 4) return { t: an.t, p: pt.p };         // vertical
    const l = Math.hypot(dx, dy) / Math.SQRT2;                             // 45°: same distance, on the diagonal, on a bar
    const bi = Math.round(drXToIdx(c, ax + l * sgn(dx))), rx = Math.abs(drIdxToX(c, bi) - ax);
    return { t: drIdxToTime(c, bi), p: drYP(c, ay + rx * sgn(dy)) };
  }
  function drSquare(c, pt, an) {
    const [ax, ay] = drScr(c, an), [px, py] = drScr(c, pt), dx = px - ax, dy = py - ay, m = Math.max(Math.abs(dx), Math.abs(dy));
    const bi = Math.round(drXToIdx(c, ax + m * sgn(dx))), rx = Math.abs(drIdxToX(c, bi) - ax);
    return { t: drIdxToTime(c, bi), p: drYP(c, ay + rx * sgn(dy)) };
  }
  // the newest point while drawing, with Shift
  function drShiftNew(c, d, pt, e) {
    if (!e || !e.shiftKey || d.pts.length < 2) return pt;
    const an = d.pts[d.pts.length - 2];
    return d.type === 'rect' ? drSquare(c, pt, an) : SHIFT_45.has(d.type) ? drSnap45(c, pt, an) : pt;
  }
  DR.geom = id => { const c = drCtx(), h = drHost(), d = DR.items[id]; return c && h && d ? drGeom(c, d, h.clientWidth, h.clientHeight) : null; };   // read by the automated tests
  DR.snap = (x, y, ctrl, shift) => { const c = drCtx(); return c ? drSnap(c, x, y, { ctrlKey: !!ctrl, shiftKey: !!shift }) : null; };   // read by the automated tests

  /* ---- drawing ---- */
  function hexRgba(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return hex;
    const v = parseInt(m[1], 16);
    return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
  }
  function bez(p0, p1, p2, s) { const u = 1 - s; return [u * u * p0[0] + 2 * u * s * p1[0] + s * s * p2[0], u * u * p0[1] + 2 * u * s * p1[1] + s * s * p2[1]]; }
  // screen geometry of one drawing (and its handles)
  function drGeom(c, d, W, H) {
    const P = (d.pts || []).map(pt => drXY(c, pt));
    const g = { P, segs: [], handles: [], box: null, poly: null };
    if (d.type === 'hray' && P[0]) { g.segs.push([P[0], [W + 10, P[0][1]]]); g.handles = [P[0]]; }
    else if (d.type === 'vline' && P[0]) { g.segs.push([[P[0][0], -10], [P[0][0], H + 10]]); g.handles = [[P[0][0], H / 2]]; }
    else if (d.type === 'cross' && P[0]) { g.segs.push([[-10, P[0][1]], [W + 10, P[0][1]]], [[P[0][0], -10], [P[0][0], H + 10]]); g.handles = [P[0]]; }
    else if (d.type === 'trend' && P[1]) {
      let [a, b] = P;
      const dx = b[0] - a[0], dy = b[1] - a[1], far = 1e4;
      const ea = d.extL && (dx || dy) ? [a[0] - dx * far, a[1] - dy * far] : a;
      const eb = d.extR && (dx || dy) ? [b[0] + dx * far, b[1] + dy * far] : b;
      g.segs.push([ea, eb]); g.handles = [a, b];
    } else if (d.type === 'rect' && P[1]) {
      const x0 = Math.min(P[0][0], P[1][0]), x1 = Math.max(P[0][0], P[1][0]), y0 = Math.min(P[0][1], P[1][1]), y1 = Math.max(P[0][1], P[1][1]);
      const L = d.extL ? -10 : x0, R = d.extR ? W + 10 : x1;
      g.box = [L, y0, R, y1];
      g.segs.push([[L, y0], [R, y0]], [[L, y1], [R, y1]]);
      if (!d.extL) g.segs.push([[x0, y0], [x0, y1]]);
      if (!d.extR) g.segs.push([[x1, y0], [x1, y1]]);
      const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
      g.handles = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [xm, y0], [x1, ym], [xm, y1], [x0, ym]];
    } else if (d.type === 'curve' && P[1]) {
      const ctl = P[2] || [(P[0][0] + P[1][0]) / 2, Math.min(P[0][1], P[1][1]) - 40];
      const pts = []; for (let s = 0; s <= 40; s++) pts.push(bez(P[0], ctl, P[1], s / 40));
      g.poly = pts; g.handles = [P[0], P[1], ctl];
    } else if (d.type === 'hl' && P.length) { g.poly = P; g.handles = []; }
    else if (IS_POS(d.type) && P[2]) {
      const xa = P[0][0], xb = P[1][0], yE = P[0][1], yT = P[1][1], yS = P[2][1];
      const L = Math.min(xa, xb), R = Math.max(xa, xb);
      g.pos = { L, R, yE, yT, yS };
      g.area = [L, Math.min(yE, yT, yS), R, Math.max(yE, yT, yS)];
      g.segs.push([[L, yE], [R, yE]]);
      g.handles = [[xa, yE], [xa, yT], [xa, yS], [xb, yE]];
    } else if (d.type === 'prange' && P[1]) {
      const x0 = Math.min(P[0][0], P[1][0]), x1 = Math.max(P[0][0], P[1][0]), xm = (x0 + x1) / 2;
      const L = d.extL ? -10 : x0, R = d.extR ? W + 10 : x1;
      g.pr = { L, R, xm, ya: P[0][1], yb: P[1][1] };
      g.area = [L, Math.min(P[0][1], P[1][1]), R, Math.max(P[0][1], P[1][1])];
      g.segs.push([[L, P[0][1]], [R, P[0][1]]], [[L, P[1][1]], [R, P[1][1]]], [[xm, P[0][1]], [xm, P[1][1]]]);
      g.handles = [P[0], P[1]];
    } else if (IS_FIB(d.type) && P[1]) {
      const ext = d.type === 'fibext';
      g.trend = ext && P[2] ? [P[0], P[1], P[2]] : [P[0], P[1]];
      if (d.trend !== false) for (let i = 1; i < g.trend.length; i++) g.segs.push([g.trend[i - 1], g.trend[i]]);
      g.handles = P.slice(0, ext ? 3 : 2);
      if (!ext || P[2]) {
        const pA = d.pts[0].p, pB = d.pts[1].p, pC = ext ? d.pts[2].p : 0;
        const price = v => ext ? pC + (pB - pA) * v : d.reverse ? pA + (pB - pA) * v : pB + (pA - pB) * v;
        let x0 = ext ? Math.min(P[1][0], P[2][0]) : Math.min(P[0][0], P[1][0]), x1 = ext ? Math.max(P[1][0], P[2][0]) : Math.max(P[0][0], P[1][0]);
        if (x1 - x0 < 40) x1 = x0 + 60;
        const L = d.extL ? -10 : x0, R = d.extR ? W + 10 : x1;
        const levels = (d.levels || []).filter(l => l.on && isFinite(+l.v)).map(l => { const p = price(+l.v); return { v: +l.v, c: d.oneColor ? d.color : l.c, p, y: drPY(c, p) }; }).sort((a, b) => a.v - b.v);
        g.fib = { L, R, levels };
        for (const l of levels) g.segs.push([[L, l.y], [R, l.y]]);
        if (levels.length && d.bg) g.area = [L, Math.min(...levels.map(l => l.y)), R, Math.max(...levels.map(l => l.y))];
      }
    }
    return g;
  }
  // Per-timeframe visibility, like TradingView's Visibility tab
  const VIS_GROUPS = [['sec', 'Seconds', 1, 59], ['min', 'Minutes', 1, 59], ['h', 'Hours', 1, 24], ['d', 'Days', 1, 366], ['w', 'Weeks', 1, 52], ['mo', 'Months', 1, 12]];
  let resCache = { at: 0, r: '' };
  function drRes() {
    let r = resCache.r;
    if (performance.now() - resCache.at > 250) { r = ''; try { r = String(window.TradingViewApi.activeChart().resolution() || ''); } catch (e) {} resCache = { at: performance.now(), r }; }
    let m;
    if ((m = /^(\d+)S$/i.exec(r))) return ['sec', +m[1]];
    if ((m = /^(\d+)$/.exec(r))) { const n = +m[1]; return n % 60 === 0 ? ['h', n / 60] : ['min', n]; }
    if ((m = /^(\d*)D$/i.exec(r))) return ['d', +(m[1] || 1)];
    if ((m = /^(\d*)W$/i.exec(r))) return ['w', +(m[1] || 1)];
    if ((m = /^(\d*)M$/i.exec(r))) return ['mo', +(m[1] || 1)];
    return null;
  }
  function drVisOk(d) {
    if (d.hidden) return false;
    if (!d.vis) return true;
    const res = drRes(); if (!res) return true;
    const v = d.vis[res[0]]; if (!v) return true;
    return v.on !== false && res[1] >= (v.lo || 1) && res[1] <= (v.hi || 9999);
  }
  // number / date formatters made once and reused (making one per label made charts with many drawings slow to redraw)
  const NF = {}, nf = (min, max) => NF[min + ':' + max] || (NF[min + ':' + max] = new Intl.NumberFormat(undefined, { minimumFractionDigits: min, maximumFractionDigits: max }));
  const drFmt = v => { const n = +v, a = Math.abs(n); return nf(a >= 100 ? 2 : 0, a >= 100 ? 2 : a >= 1 ? 4 : 6).format(n); };
  const drHiddenSym = sym => S.draw.hideAll || (S.draw.hiddenSyms || []).includes(sym);
  const drShown = () => drHiddenSym(drSym()) ? [] : drVisible().filter(drVisOk);
  DR.shown = () => drShown().map(d => d.type);   // read by the automated tests
  // prices in the symbol's own precision with thousands separators, like TradingView's labels
  const drPx = v => { const tk = drSpec().tick, dec = Math.min(8, Math.max(0, (String(tk).split('.')[1] || '').length)); return nf(dec, dec).format(+v || 0); };
  let DTF = null;
  const fmtTime = s => (DTF || (DTF = new Intl.DateTimeFormat([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))).format(new Date(s * 1000));
  function arrowHead(g, from, to, w) {
    const a = Math.atan2(to[1] - from[1], to[0] - from[0]), L = 8 + w * 2;
    g.beginPath(); g.moveTo(to[0] - L * Math.cos(a - .45), to[1] - L * Math.sin(a - .45)); g.lineTo(to[0], to[1]); g.lineTo(to[0] - L * Math.cos(a + .45), to[1] - L * Math.sin(a + .45)); g.stroke();
  }
  function axisTag(g, text, x, y, color, vertical) {
    g.font = '11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif';
    const w = g.measureText(text).width + 10, h = 18;
    const bx = vertical ? x - w / 2 : x - w, by = vertical ? y - h : y - h / 2;
    g.fillStyle = color; g.fillRect(bx, by, w, h);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, bx + w / 2, by + h / 2);
  }
  // tick size and $ per tick of the chart's symbol (broker first, then Wick's futures table)
  function drSpec() {
    const sym = String(chartSymbol() || ''), root = symRoot(sym);
    if (DR.spec[sym]) return DR.spec[sym];
    DR.spec[sym] = FUTURES[root] ? { tick: FUTURES[root][0], value: FUTURES[root][1], fut: true, from: 'table' } : { tick: 0.01, value: 0.01, fut: false, from: 'default' };
    tickSpec(sym).then(t => { if (t && t.tick && t.value && t.from === 'broker') { DR.spec[sym] = { tick: t.tick, value: t.value, fut: !!FUTURES[t.root] || DR.spec[sym].fut, from: 'broker' }; DR.ver++; drKick(); } }).catch(() => {});
    return DR.spec[sym];
  }
  const drRound = (p, tick) => tick ? +(Math.round(p / tick) * tick).toFixed(10) : p;
  const drMoney = v => nf(2, 2).format(+v || 0);
  // Long / Short Position numbers, the way TradingView works them out
  function drPosCalc(c, d) {
    const sp = drSpec(), pv = sp.value / sp.tick * (+d.lot || 1), dir = d.type === 'long' ? 1 : -1;
    const e = d.pts[0].p, tp = d.pts[1].p, sl = d.pts[2].p, tpD = Math.abs(tp - e), slD = Math.abs(e - sl);
    const riskAmt = d.riskUnit === '%' ? (+d.acct || 0) * (+d.risk || 0) / 100 : (+d.risk || 0);
    let qty = slD && pv ? riskAmt / (slD * pv) : 0;
    const qp = d.qtyPrec === undefined || d.qtyPrec === 'default' ? 3 : +d.qtyPrec, qf = Math.pow(10, qp);
    qty = Math.floor(qty * qf + 1e-9) / qf;
    const k = { sp, pv, dir, e, tp, sl, tpD, slD, qty, rr: slD ? tpD / slD : 0, tpAmt: tpD * pv * qty, slAmt: slD * pv * qty, ticksT: Math.round(tpD / sp.tick), ticksS: Math.round(slD / sp.tick), res: '', tIn: null, tOut: null, pOut: null, pnl: 0 };
    // what price did after the entry: open / closed P&L
    const B = c.d, t0 = Math.min(d.pts[0].t, d.pts[1].t), t1 = Math.max(d.pts[0].t, d.pts[1].t);
    for (let i = 0; i < B.t.length; i++) {
      const bt = B.t[i]; if (bt < t0) continue; if (bt > t1) break;
      const hi = B.h[i], lo = B.l[i];
      if (k.tIn == null) { if (lo <= e && hi >= e) k.tIn = bt; else continue; }
      const hitS = dir > 0 ? lo <= sl : hi >= sl, hitT = dir > 0 ? hi >= tp : lo <= tp;
      if (hitS) { k.tOut = bt; k.pOut = sl; k.res = 'stop'; break; }
      if (hitT) { k.tOut = bt; k.pOut = tp; k.res = 'target'; break; }
      k.tOut = bt; k.pOut = B.c[i];
    }
    if (k.tIn != null) { k.res = k.res || 'open'; k.pnl = (k.pOut - e) * dir * pv * qty; }
    return k;
  }
  DR.defaults = t => drDefaults(t);   // read by the automated tests
  DR.calc = d => { const c = drCtx(); return c ? drPosCalc(c, d) : null; };   // read by the automated tests
  /* Label text that would vanish into its label (e.g. a template whose text color is the same as its target color, which
     TradingView also draws unreadable) switches to white or black, whichever reads better. Readable colors are kept. */
  function drLum(c) { const p = parseColor(c); if (!p) return null; const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]); }
  function drReadable(fg, bg) {
    const a = drLum(fg), b = drLum(bg); if (a == null || b == null) return fg;
    const cr = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    if (cr(a, b) >= 2) return fg;
    return cr(1, b) >= cr(0, b) ? '#FFFFFF' : '#000000';
  }
  function drLabel(g, lines, cx, y, bg, fg, fs, where, border) {
    if (bg) fg = drReadable(fg, bg);
    g.font = `${fs}px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif`;
    const lh = fs + 5, w = Math.max(...lines.map(t => g.measureText(t).width)) + 14, h = lines.length * lh + 6;
    const top = where === 'above' ? y - h - 4 : where === 'below' ? y + 4 : y - h / 2, left = cx - w / 2;
    if (bg) { g.fillStyle = bg; g.beginPath(); if (g.roundRect) g.roundRect(left, top, w, h, 3); else g.rect(left, top, w, h); g.fill(); if (border) { g.strokeStyle = border; g.lineWidth = 1; g.stroke(); } }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((t, i) => g.fillText(t, cx, top + 3 + lh * i + lh / 2));
  }
  function drPaint2(g, c, d, W, H, state, G, lineCol, w) {
    if (G.pos) {
      const { L, R, yE, yT, yS } = G.pos, k = drPosCalc(c, d);
      g.fillStyle = hexRgba(d.targetColor || '#089981', d.targetA ?? .2); g.fillRect(L, Math.min(yE, yT), R - L, Math.abs(yT - yE));
      g.fillStyle = hexRgba(d.stopColor || '#F23645', d.stopA ?? .2); g.fillRect(L, Math.min(yE, yS), R - L, Math.abs(yS - yE));
      if (k.tIn != null) {   // the part price already travelled, like TradingView
        const xi = drIdxToX(c, drTimeToIdx(c, k.tIn)), xo = drIdxToX(c, drTimeToIdx(c, k.tOut)), yo = drPY(c, k.pOut), win = (k.pOut - k.e) * k.dir >= 0;
        g.fillStyle = hexRgba(win ? (d.targetColor || '#089981') : (d.stopColor || '#F23645'), Math.min(1, (win ? d.targetA ?? .2 : d.stopA ?? .2) + .2));
        g.fillRect(Math.min(xi, xo), Math.min(yE, yo), Math.abs(xo - xi), Math.abs(yo - yE));
        g.strokeStyle = lineCol; g.lineWidth = 1; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(xi, yE); g.lineTo(xo, yo); g.stroke(); g.setLineDash([]);
      }
      g.strokeStyle = lineCol; g.lineWidth = w; g.beginPath(); g.moveTo(L, yE); g.lineTo(R, yE); g.stroke();
      if (state || d.statsAlways) {
        // TradingView's wording: "Target: 700.00 (2.55%) 2,800, Amount: 50,500.00" (Amount = account after the trade)
        const fs = +d.fontSize || 12, cx = (L + R) / 2, fg = hexRgba(d.textColor || '#FFFFFF', d.textA ?? 1), st = { ...statsOn(POS_STATS), ...(d.posStats || {}) }, C = d.compact;
        const pct = v => k.e ? (v / k.e * 100).toFixed(2) : '0.00', acct = +d.acct || 0, num = v => (+v || 0).toLocaleString();
        const qs = (+k.qty).toLocaleString(undefined, { maximumFractionDigits: 8 });
        const side = (name, D, ticks, amt, sign, P) => {
          const a = [st[P + 'Price'] ? drPx(D) : '', st[P + 'Pct'] ? `(${pct(D)}%)` : '', st[P + 'Ticks'] ? num(ticks) : ''].filter(Boolean).join(' ');
          // TradingView: "Target: 700.00 (2.55%) 2,800, Amount: 50,500.00, PnL: 500.00"; compact = the same values separated by spaces
          const b = [st[P + 'Amt'] ? (C ? '' : 'Amount: ') + drMoney(acct + sign * amt) : '', st[P + 'PL'] ? (C ? '' : 'PnL: ') + drMoney(sign * amt) : ''].filter(Boolean).join(C ? ' ' : ', ');
          const t = [a, b].filter(Boolean).join(C ? ' ' : ', ');
          return t ? (C ? t : `${name}: ${t}`) : '';
        };
        const tl = side('Target', k.tpD, k.ticksT, k.tpAmt, 1, 'tp'), sl = side('Stop', k.slD, k.ticksS, k.slAmt, -1, 'sl');
        const l1 = [st.openPL && k.res ? `${k.res === 'open' ? 'Open' : 'Closed'} PnL: ${drMoney(k.pnl)}` : '', st.qty ? `${C ? '' : 'Qty: '}${qs}` : ''].filter(Boolean).join(', ');
        const l2 = st.rr ? `${C ? '' : 'Risk/reward ratio: '}${+k.rr.toFixed(2)}` : '';
        const mid = [l1, l2].filter(Boolean);
        if (tl) drLabel(g, [tl], cx, yT, hexRgba(d.targetColor || '#089981', 1), fg, fs, yT < yE ? 'above' : 'below');
        if (sl) drLabel(g, [sl], cx, yS, hexRgba(d.stopColor || '#F23645', 1), fg, fs, yS < yE ? 'above' : 'below');
        // TradingView: the middle label is the line color, or the target / stop color once the trade is in profit / loss, with a white border
        const midBg = k.res && k.pnl > 0 ? (d.targetColor || '#089981') : k.res && k.pnl < 0 ? (d.stopColor || '#F23645') : (d.color || '#787B86');
        if (mid.length) drLabel(g, mid, cx, yE, hexRgba(midBg, 1), fg, fs, 'center', '#FFFFFF');
      }
      if (state && d.priceLabels !== false) {
        axisTag(g, drPx(k.e), W - 2, yE, hexRgba(d.color, 1));
        axisTag(g, drPx(k.tp), W - 2, yT, hexRgba(d.targetColor || '#089981', 1));
        axisTag(g, drPx(k.sl), W - 2, yS, hexRgba(d.stopColor || '#F23645', 1));
      }
      return true;
    }
    if (G.pr) {
      const { L, R, xm, ya, yb } = G.pr;
      if (d.bg !== false && (d.fillA ?? .2) > 0) { g.fillStyle = hexRgba(d.fill || d.color, d.fillA ?? .2); g.fillRect(L, Math.min(ya, yb), R - L, Math.abs(yb - ya)); }
      g.strokeStyle = lineCol; g.lineWidth = w; g.setLineDash(DASHES[d.dash] || []);
      g.beginPath(); g.moveTo(L, ya); g.lineTo(R, ya); g.moveTo(L, yb); g.lineTo(R, yb); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.moveTo(xm, ya); g.lineTo(xm, yb); g.stroke();
      if (Math.abs(yb - ya) > 4) arrowHead(g, [xm, ya], [xm, yb], 1);
      const sp = drSpec(), pa = d.pts[0].p, dp = d.pts[1].p - pa, pct = pa ? dp / pa * 100 : 0, st = { ...statsOn(PR_STATS), ...(d.prStats || {}) };
      const txt = [st.range ? drPx(dp) : '', st.pct ? `(${pct.toFixed(2)}%)` : '', st.ticks ? Math.round(dp / sp.tick).toLocaleString() : ''].filter(Boolean).join(' ');
      const where = yb < ya ? 'above' : 'below', fs = +d.fontSize || 12;
      if (txt) {
        if (d.labelBg !== false) { g.save(); g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 4; g.shadowOffsetY = 1; }
        drLabel(g, [txt], xm, yb, d.labelBg !== false ? hexRgba(d.labelColor || '#222222', d.labelA ?? 1) : '', hexRgba(d.textColor || '#FFFFFF', d.textA ?? 1), fs, where);
        if (d.labelBg !== false) g.restore();
      }
      if (d.text) {   // the Text tab's own text, next to the label
        const cs = +d.ctSize || 12, off = txt ? fs + 16 : 4;
        g.font = `${d.ctItalic ? 'italic ' : ''}${d.ctBold ? 'bold ' : ''}${cs}px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif`;
        g.fillStyle = hexRgba(d.ctColor || '#2962FF', d.ctA ?? 1); g.textAlign = 'center'; g.textBaseline = 'middle';
        String(d.text).split('\n').forEach((ln, i, a) => g.fillText(ln, xm, where === 'above' ? yb - off - 4 - (a.length - 1 - i) * cs * 1.25 - cs / 2 : yb + off + 4 + i * cs * 1.25 + cs / 2));
      }
      return true;
    }
    if (IS_FIB(d.type)) {
      const F = G.fib;
      if (F) {
        if (d.bg && (d.fillA ?? .15) > 0) for (let i = 1; i < F.levels.length; i++) {
          const a = F.levels[i - 1], b = F.levels[i];
          g.fillStyle = hexRgba(b.c, d.fillA ?? .15); g.fillRect(F.L, Math.min(a.y, b.y), F.R - F.L, Math.abs(b.y - a.y));
        }
        g.lineWidth = w; g.setLineDash(DASHES[d.dash] || []);
        for (const l of F.levels) { g.strokeStyle = hexRgba(l.c, d.lineA ?? 1); g.beginPath(); g.moveTo(F.L, l.y); g.lineTo(F.R, l.y); g.stroke(); }
        g.setLineDash([]);
        const fs = +d.fontSize || 12;
        g.font = `${fs}px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif`; g.textBaseline = 'middle';
        for (const l of F.levels) {
          const lv = d.showLevels === 'percent' ? `${+(l.v * 100).toFixed(1)}%` : d.showLevels === 'none' ? '' : String(l.v);
          const txt = [lv, d.showPrices !== false ? `(${drPx(l.p)})` : ''].filter(Boolean).join(' ');
          if (!txt) continue;
          const H2 = d.labelsH || 'left', V2 = d.labelsV || 'middle';
          let x, al;
          if (H2 === 'left') { if (d.extL) { x = 4; al = 'left'; } else { x = F.L - 4; al = 'right'; } }
          else if (H2 === 'right') { if (d.extR) { x = W - 4; al = 'right'; } else { x = F.R + 4; al = 'left'; } }
          else { x = (F.L + F.R) / 2; al = 'center'; }
          g.textAlign = al; g.fillStyle = hexRgba(l.c, 1);
          g.fillText(txt, x, V2 === 'top' ? l.y - fs * .75 : V2 === 'bottom' ? l.y + fs * .75 : l.y);
        }
      }
      if (d.trend !== false && G.trend) {
        g.strokeStyle = hexRgba(d.trendColor || '#787B86', d.trendA ?? 1); g.lineWidth = +d.trendWidth || 1; g.setLineDash(DASHES[d.trendDash || 'dashed'] || []);
        g.beginPath(); G.trend.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); g.setLineDash([]);
      }
      return true;
    }
    return false;
  }
  /* Handles exactly like TradingView's (its LineAnchorRenderer): 6 px, #1E53E5 border (1 px, 2 px when selected), filled with
     the chart background, a faint ring on the one under the mouse, and the one being dragged isn't drawn. Rectangle sides
     and the position's right edge / target / stop are rounded squares; everything else is a circle. */
  const ANCHOR_R = 6, ANCHOR_HIT = 8, ANCHOR_COL = '#1E53E5';
  function drHandleSquare(d, i) { return (d.type === 'rect' && i >= 4) || (IS_POS(d.type) && i >= 1); }
  function drHandleCursor(d, G, i) {
    if (d.type === 'rect') {
      if (i === 4 || i === 6) return 'ns-resize';
      if (i === 5 || i === 7) return 'ew-resize';
      const [x, y] = G.handles[i], cx = (G.handles[0][0] + G.handles[2][0]) / 2, cy = (G.handles[0][1] + G.handles[2][1]) / 2;
      return (x - cx) * (y - cy) > 0 ? 'nwse-resize' : 'nesw-resize';
    }
    if (IS_POS(d.type)) return i === 3 ? 'ew-resize' : i ? 'ns-resize' : 'pointer';
    return 'pointer';
  }
  function drDrawHandles(g, d, G, state) {
    if (state !== 'sel' && state !== 'hover') return;
    const lw = state === 'sel' ? 2 : 1, bg = chartBg() || '#131722';
    const dragging = DR.drag && DR.drag.mode === 'handle' && DR.drag.id === d.id ? DR.drag.h : -1;
    const hov = DR.hoverH && DR.hoverH.id === d.id ? DR.hoverH.h : -1;
    G.handles.forEach((h, i) => {
      if (i === dragging) return;
      const sq = drHandleSquare(d, i), r = ANCHOR_R - lw / 2;
      g.beginPath();
      if (sq && g.roundRect) g.roundRect(h[0] - r, h[1] - r, r * 2, r * 2, ANCHOR_R / 2); else g.arc(h[0], h[1], r, 0, Math.PI * 2);
      g.fillStyle = bg; g.fill(); g.lineWidth = lw; g.strokeStyle = ANCHOR_COL; g.stroke();
      if (i === hov) {   // TradingView's hover ring
        const R = ANCHOR_R + 1.5;
        g.save(); g.globalAlpha = 0.2; g.lineWidth = 3; g.beginPath();
        if (sq && g.roundRect) g.roundRect(h[0] - R, h[1] - R, R * 2, R * 2, (ANCHOR_R + 3) / 2); else g.arc(h[0], h[1], R, 0, Math.PI * 2);
        g.stroke(); g.restore();
      }
    });
    if (d.type === 'curve' && state === 'sel' && G.handles[2]) {
      g.setLineDash([3, 3]); g.lineWidth = 1; g.strokeStyle = 'rgba(41,98,255,.55)';
      g.beginPath(); g.moveTo(G.handles[0][0], G.handles[0][1]); g.lineTo(G.handles[2][0], G.handles[2][1]); g.lineTo(G.handles[1][0], G.handles[1][1]); g.stroke();
    }
  }
  function drPaint(g, c, d, W, H, state) {
    const G = drGeom(c, d, W, H);
    const lineCol = d.type === 'hl' ? hexRgba(d.color, d.alpha ?? 0.2) : hexRgba(d.color, d.lineA ?? 1);
    const w = +d.width || 1;
    g.save();
    g.lineCap = d.type === 'hl' ? 'round' : 'butt'; g.lineJoin = 'round';
    if (drPaint2(g, c, d, W, H, state, G, lineCol, w)) { drDrawHandles(g, d, G, state); g.restore(); return G; }
    if (d.type === 'rect' && G.box && d.bg !== false && (d.fillA ?? 0) > 0) {
      g.fillStyle = hexRgba(d.fill || d.color, d.fillA);
      g.fillRect(G.box[0], G.box[1], G.box[2] - G.box[0], G.box[3] - G.box[1]);
    }
    if (d.type === 'curve' && G.poly && d.bg && (d.fillA ?? 0) > 0) {
      g.fillStyle = hexRgba(d.fill || d.color, d.fillA); g.beginPath(); G.poly.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fill();
    }
    g.strokeStyle = lineCol; g.lineWidth = w;
    g.setLineDash(d.type === 'hl' ? [] : (DASHES[d.dash] || []));
    // Trend Line text, TradingView's way: rotated with the line; "Middle" text cuts a gap in the line
    const TT = d.type === 'trend' && d.text && G.handles[1] ? drLineTextBox(g, d, G.handles[0], G.handles[1]) : null;
    if (!(d.type === 'rect' && d.border === false)) {
      const gap = TT && TT.V2 === 'middle' && TT.lines.length % 2 === 1 && TT.lines[(TT.lines.length - 1) / 2].trim() !== '';
      if (gap) { g.save(); g.beginPath(); g.rect(-20, -20, W + 40, H + 40); const q = drBoxCorners(TT); g.moveTo(q[0][0], q[0][1]); for (let i = 3; i >= 1; i--) g.lineTo(q[i][0], q[i][1]); g.closePath(); g.clip('evenodd'); }
      g.beginPath();
      for (const [a, b] of G.segs) { g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
      if (G.poly) G.poly.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
      g.stroke();
      if (gap) g.restore();
    }
    g.setLineDash([]);
    // arrow ends (trend line, curve)
    if ((d.type === 'trend' || d.type === 'curve') && G.handles[1]) {
      const pa = d.type === 'curve' ? G.poly : [G.handles[0], G.handles[1]];
      if (d.rightEnd === 'arrow') arrowHead(g, pa[pa.length - 2], pa[pa.length - 1], w);
      if (d.leftEnd === 'arrow') arrowHead(g, pa[1], pa[0], w);
    }
    if (d.type === 'rect' && G.box && d.mid) {
      const ym = (G.box[1] + G.box[3]) / 2;
      g.strokeStyle = hexRgba(d.midColor || d.color, d.midA ?? 1); g.lineWidth = +d.midWidth || 1;
      g.setLineDash(DASHES[d.midDash || 'dashed'] || []); g.beginPath(); g.moveTo(G.box[0], ym); g.lineTo(G.box[2], ym); g.stroke(); g.setLineDash([]);
    }
    if (d.type === 'trend' && d.midPoint && G.handles[1]) {
      const m = [(G.handles[0][0] + G.handles[1][0]) / 2, (G.handles[0][1] + G.handles[1][1]) / 2];
      g.beginPath(); g.arc(m[0], m[1], 3.5, 0, Math.PI * 2); g.fillStyle = lineCol; g.fill();
    }
    if (TT) drLineText(g, d, TT);
    // text, with TradingView's alignment options
    else if (d.text && G.P[0] && d.type !== 'hl') {
      const fs = +d.fontSize || 14, lines = String(d.text).split('\n');
      g.font = `${d.italic ? 'italic ' : ''}${d.bold ? 'bold ' : ''}${fs}px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif`;
      g.fillStyle = hexRgba(d.textColor || d.color, d.textA ?? 1);
      const H2 = (d.textH || (d.type === 'rect' ? 'left' : 'right')), V2 = (d.textV || (d.type === 'rect' ? 'inside' : 'top'));
      g.textAlign = H2 === 'center' ? 'center' : H2; g.textBaseline = 'middle';
      const lh = fs * 1.25, block = lh * lines.length;
      let x, y;
      if (d.type === 'rect' && G.box) {
        const [L, T, R, B] = G.box;
        x = H2 === 'left' ? L + 6 : H2 === 'right' ? R - 6 : (L + R) / 2;
        y = V2 === 'top' ? T - block - 2 + lh / 2 : V2 === 'bottom' ? B + 4 + lh / 2 : V2 === 'middle' ? (T + B) / 2 - block / 2 + lh / 2 : T + 6 + lh / 2;
      } else {
        let a = G.P[0], b = G.P[1] || G.P[0];
        if (d.type === 'hray') b = [W, a[1]];
        if (d.type === 'vline' || d.type === 'cross') { a = [G.P[0][0], 0]; b = [G.P[0][0], H]; }
        x = H2 === 'left' ? Math.min(a[0], b[0]) + 4 : H2 === 'right' ? Math.max(a[0], b[0]) - 4 : (a[0] + b[0]) / 2;
        const yAt = H2 === 'left' ? (a[0] <= b[0] ? a[1] : b[1]) : H2 === 'right' ? (a[0] <= b[0] ? b[1] : a[1]) : (a[1] + b[1]) / 2;
        y = V2 === 'bottom' ? yAt + 6 + lh / 2 : V2 === 'middle' ? yAt - block / 2 + lh / 2 : yAt - block - 2 + lh / 2;
      }
      if (d.type === 'vline' && d.textOrient !== 'horizontal') {
        // rotated along the line: alignment top / middle / bottom runs along it, left / right sits beside it
        const X0 = G.P[0][0], ty = V2 === 'top' ? 8 : V2 === 'bottom' ? H - 8 : H / 2;
        g.save(); g.translate(X0 + (H2 === 'left' ? -4 - block / 2 : H2 === 'right' ? 4 + block / 2 : 0), ty); g.rotate(-Math.PI / 2);
        g.textAlign = V2 === 'top' ? 'right' : V2 === 'bottom' ? 'left' : 'center';
        lines.forEach((ln, i) => g.fillText(ln, 0, (i - (lines.length - 1) / 2) * lh - (H2 === 'center' ? lh / 2 + 2 : 0)));
        g.restore();
      } else lines.forEach((ln, i) => g.fillText(ln, x, y + i * lh));
    }
    // price / time labels
    const tagCol = hexRgba(d.color, 1);
    if (d.type === 'hray' && G.P[0] && (d.priceLabel ?? state)) axisTag(g, drPx(d.pts[0].p), W - 2, G.P[0][1], tagCol);
    if (d.type === 'vline' && G.P[0] && (d.timeLabel ?? state)) axisTag(g, fmtTime(d.pts[0].t), G.P[0][0], H - 2, tagCol, true);
    if (d.type === 'cross' && G.P[0]) { if (d.priceLabel ?? state) axisTag(g, drPx(d.pts[0].p), W - 2, G.P[0][1], tagCol); if (d.timeLabel ?? state) axisTag(g, fmtTime(d.pts[0].t), G.P[0][0], H - 2, tagCol, true); }
    if (d.type === 'trend' && d.priceLabels && G.handles[1]) { axisTag(g, drFmt(d.pts[0].p), W - 2, G.handles[0][1], tagCol); axisTag(g, drFmt(d.pts[1].p), W - 2, G.handles[1][1], tagCol); }
    if (d.type === 'rect' && state && G.box) { axisTag(g, drFmt(Math.max(d.pts[0].p, d.pts[1].p)), W - 2, G.box[1], tagCol); axisTag(g, drFmt(Math.min(d.pts[0].p, d.pts[1].p)), W - 2, G.box[3], tagCol); }
    // trend line stats (TradingView's INFO box)
    if (d.type === 'trend' && G.handles[1] && d.stats && d.stats !== 'hidden' && (d.statsAlways || state)) {
      const p0 = d.pts[0].p, p1 = d.pts[1].p, dp = p1 - p0, pct = p0 ? dp / p0 * 100 : 0;
      const bars = Math.round(Math.abs(drTimeToIdx(c, d.pts[1].t) - drTimeToIdx(c, d.pts[0].t)));
      const secs = Math.abs(d.pts[1].t - d.pts[0].t), dur = secs >= 86400 ? `${Math.round(secs / 8640) / 10}d` : secs >= 3600 ? `${Math.round(secs / 360) / 10}h` : `${Math.round(secs / 60)}m`;
      const ang = Math.round(Math.atan2(-(G.handles[1][1] - G.handles[0][1]), G.handles[1][0] - G.handles[0][0]) * 180 / Math.PI);
      const rows = d.stats === 'compact' ? [`${dp >= 0 ? '+' : ''}${drFmt(dp)} (${pct.toFixed(2)}%)`] : [`${dp >= 0 ? '+' : ''}${drFmt(dp)} (${pct.toFixed(2)}%)`, `${bars} bars, ${dur}`, `${ang}°`];
      g.font = '12px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif';
      const bw = Math.max(...rows.map(r => g.measureText(r).width)) + 16, bh = rows.length * 17 + 8;
      const anchor = d.statsPos === 'left' ? G.handles[0] : d.statsPos === 'center' ? [(G.handles[0][0] + G.handles[1][0]) / 2, (G.handles[0][1] + G.handles[1][1]) / 2] : G.handles[1];
      const bx = Math.min(W - bw - 4, anchor[0] + 10), by = Math.max(2, anchor[1] - bh - 8);
      g.fillStyle = 'rgba(30,34,45,.92)'; g.fillRect(bx, by, bw, bh);
      g.fillStyle = '#d1d4dc'; g.textAlign = 'left'; g.textBaseline = 'top';
      rows.forEach((r, i) => g.fillText(r, bx + 8, by + 5 + i * 17));
    }
    // selected / hovered: TradingView's round handles
    drDrawHandles(g, d, G, state);
    g.restore();
    return G;
  }

  /* Line text exactly like TradingView's text renderer (read from its code):
     anchor = left end / middle / right end of the line; box = text + font/3 padding on every side, lines font-size apart;
     "Top" puts the box above the line, "Bottom" below, "Middle" on it; the whole box turns with the line's angle. */
  const TV_FONT = '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';
  function drLineTextBox(g, d, A, B) {
    const fs = +d.fontSize || 14, lines = String(d.text).split('\n'), pad = fs / 3;
    g.font = `${d.italic ? 'italic ' : ''}${d.bold ? 'bold ' : ''}${fs}px ${TV_FONT}`;
    const tw = Math.max(...lines.map(l => g.measureText(l).width));
    let bw = Math.round(tw + 2 * pad); if (bw % 2) bw++;
    const bh = fs * lines.length + 2 * pad;
    const left = A[0] <= B[0] ? A : B, right = left === A ? B : A;
    const H2 = d.textH || 'center', V2 = d.textV || 'top';
    const anc = H2 === 'left' ? left : H2 === 'right' ? right : [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    const ang = right[0] === left[0] ? 0 : Math.atan((right[1] - left[1]) / (right[0] - left[0]));
    const bx = H2 === 'left' ? 0 : H2 === 'right' ? -bw : -bw / 2;
    const by = V2 === 'top' ? -bh : V2 === 'middle' ? -bh / 2 : 0;
    return { fs, lines, pad, bw, bh, anc, ang, bx, by, H2, V2 };
  }
  function drBoxCorners(T) {
    const c = Math.cos(T.ang), s2 = Math.sin(T.ang);
    return [[T.bx, T.by], [T.bx + T.bw, T.by], [T.bx + T.bw, T.by + T.bh], [T.bx, T.by + T.bh]].map(([x, y]) => [T.anc[0] + x * c - y * s2, T.anc[1] + x * s2 + y * c]);
  }
  function drLineText(g, d, T) {
    g.save();
    g.translate(T.anc[0], T.anc[1]); g.rotate(T.ang);
    g.font = `${d.italic ? 'italic ' : ''}${d.bold ? 'bold ' : ''}${T.fs}px ${TV_FONT}`;
    g.fillStyle = hexRgba(d.textColor || d.color, d.textA ?? 1); g.textBaseline = 'middle';
    g.textAlign = T.H2 === 'left' ? 'left' : T.H2 === 'right' ? 'right' : 'center';
    const x = T.H2 === 'left' ? T.bx + T.pad : T.H2 === 'right' ? T.bx + T.bw - T.pad : T.bx + T.bw / 2;
    T.lines.forEach((ln, i) => g.fillText(ln, x, T.by + T.pad + T.fs * i + T.fs / 2));
    g.restore();
  }

  /* ---- hit testing (6 px, like TradingView) ---- */
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    let s = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0; s = Math.max(0, Math.min(1, s));
    return Math.hypot(p[0] - a[0] - s * dx, p[1] - a[1] - s * dy);
  }
  function drHit(c, x, y, W, H) {
    const list = drShown().sort((a, b) => (b.z || 0) - (a.z || 0)), selD = list.find(d => d.id === DR.sel);
    const order = selD ? [selD, ...list.filter(d => d !== selD)] : list;
    for (const d of order) {
      const G = drGeom(c, d, W, H), p = [x, y];
      // like TradingView, a drawing's handles can be grabbed as soon as the mouse is on them, selected or not
      if (!d.locked) { let bi = -1, bd = ANCHOR_HIT; for (let i = 0; i < G.handles.length; i++) { const dd = Math.hypot(x - G.handles[i][0], y - G.handles[i][1]); if (dd <= bd) { bd = dd; bi = i; } } if (bi >= 0) return { d, h: bi, G }; }
      const tol = d.type === 'hl' ? Math.max(6, (+d.width || 20) / 2 + 2) : 6;
      if (G.segs.some(([a, b]) => segDist(p, a, b) <= tol)) return { d, h: -1, G };
      if (G.poly) for (let i = 1; i < G.poly.length; i++) if (segDist(p, G.poly[i - 1], G.poly[i]) <= tol) return { d, h: -1 };
      if (G.box && d.bg !== false && (d.fillA ?? 0) > 0 && x >= G.box[0] && x <= G.box[2] && y >= G.box[1] && y <= G.box[3]) return { d, h: -1 };
      if (G.area && x >= G.area[0] && x <= G.area[2] && y >= G.area[1] && y <= G.area[3]) return { d, h: -1 };
    }
    return null;
  }

  /* ---- the layer ---- */
  function drHost() { return indPaneEl(); }
  // a drawing entirely left or right of what's on screen (and not extended into it) isn't drawn
  function drOffscreen(c, d, W) {
    if (!d.pts || !d.pts.length || d.type === 'hl' || d.type === 'cross') return false;   // (a cross line's horizontal line always crosses the screen)
    let lo = Infinity, hi = -Infinity;
    for (const q of d.pts) { const x = drIdxToX(c, drTimeToIdx(c, q.t)); if (!isFinite(x)) return false; if (x < lo) lo = x; if (x > hi) hi = x; }
    const pad = 300;   // labels, stats and text can reach past the points
    if (d.type === 'hray' || d.extR || (d.type === 'trend' && d.extL)) return d.type === 'hray' ? lo > W + pad : false;
    if (d.extL) return false;
    return hi < -pad || lo > W + pad;
  }
  DR.paintErrs = [];
  function drPaintErr(d, e) {   // one console line per drawing type + error, so a drawing that can't be drawn is never silent
    const k = d.type + ':' + (e && e.message);
    if (DR.paintErrs.includes(k)) return;
    DR.paintErrs.push(k); if (DR.paintErrs.length > 50) DR.paintErrs.shift();
    try { wickWarn('[Wick] could not draw a ' + d.type + ':', e); } catch (x) {}
  }
  function drFrame() { perfRun(drFrameBody); }
  function drFrameBody() {
    DR.loop = false;
    if (!drOn() || (!drVisible().length && !DR.tool && !DR.draft)) { if (DR.canvas) { DR.canvas.remove(); DR.canvas = null; } (DR.paneCv || []).forEach(x => x.remove()); DR.paneCv = []; DR.sig = ''; drBarSync(); return; }
    DR.loop = true; requestAnimationFrame(drFrame);
    const host = drHost(), c = drCtx();
    if (!host || !c) return;
    if (!DR.canvas || !DR.canvas.isConnected || DR.canvas.parentElement !== host) {
      if (DR.canvas) DR.canvas.remove();
      DR.canvas = document.createElement('canvas'); DR.canvas.className = 'tvwp-draw';
      Object.assign(DR.canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '3' });
      host.appendChild(DR.canvas); DR.sig = '';
    }
    const W = host.clientWidth, H = host.clientHeight, dpr = window.devicePixelRatio || 1;
    const xPanes = drExtPanes(host);
    const list = drShown().sort((a, b) => (a.z || 0) - (b.z || 0));
    // a Long / Short Position's open P&L and filled part follow the live price inside the bar (the bar's time doesn't change)
    const nB = c.d.t.length - 1, livePx = list.some(d => IS_POS(d.type)) ? [c.d.h[nB], c.d.l[nB], c.d.c[nB]].join(',') : '';
    const sig = [livePx, xPanes.map(p => p.clientWidth + 'x' + p.clientHeight).join(','), DR.ver, DR.sel, DR.hover, W, H, dpr, c.ts.barSpacing(), c.ts.indexToCoordinate(c.d.idx[c.d.idx.length - 1]), drPY(c, c.fv), drPY(c, c.fv * 1.01), DR.barsSig, drSym(), JSON.stringify(drRes()), DR.draft ? JSON.stringify(DR.draft.pts) : '', DR.snapMk ? DR.snapMk.x + ',' + DR.snapMk.y : '', DR.hoverH ? DR.hoverH.id + ':' + DR.hoverH.h : '', DR.drag ? DR.drag.mode + DR.drag.h : '', chartBg()].join('|');
    if (sig === DR.sig) return;
    DR.sig = sig;
    const cv = DR.canvas;
    if (cv.width !== Math.round(W * dpr)) cv.width = Math.round(W * dpr);
    if (cv.height !== Math.round(H * dpr)) cv.height = Math.round(H * dpr);
    const g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // a selected drawing that isn't on this chart any more (other symbol, hidden on this timeframe) is let go, so Delete or a
    // click can't touch a drawing you can't see
    // (not while its Settings are open: hiding it on this timeframe from the Visibility tab keeps the dialog, like TradingView)
    if (DR.sel && !DR.drag && !list.some(d => d.id === DR.sel) && !(DR.ui && !DR.ui.$('#dlg').hidden)) { DR.sel = null; DR.hoverH = null; drBarSync(); }
    for (const d of list) { if (d.id !== DR.sel && drOffscreen(c, d, W)) continue; try { const G = drPaint(g, c, d, W, H, d.id === DR.sel ? 'sel' : d.id === DR.hover ? 'hover' : ''); if (d.alert && d.alert.on && G) drBell(g, d, G, W, H); } catch (e) { drPaintErr(d, e); } }
    if (DR.draft) try { drPaint(g, c, DR.draft, W, H, 'sel'); } catch (e) { drPaintErr(DR.draft, e); }
    if (DR.snapMk && DR.tool) { g.beginPath(); g.arc(DR.snapMk.x, DR.snapMk.y, 4, 0, Math.PI * 2); g.fillStyle = '#2962FF'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#ffffff'; g.stroke(); }
    try { drPaintPanes(c, list, xPanes); } catch (e) {}
    drBarSync();
  }
  /* Vertical Line "Extend": like TradingView, the line also runs through the indicator panes under the chart */
  DR.paneCv = [];
  function drExtPanes(host) {
    if (!drShown().some(d => d.type === 'vline' && d.extendLine !== false)) return [];
    const root = host.closest('.chart-container') || document;
    return [...root.querySelectorAll('.chart-markup-table.pane .chart-gui-wrapper')].filter(p => p !== host);
  }
  function drPaintPanes(c, list, panes) {
    DR.paneCv = DR.paneCv.filter(cv => { if (!panes.includes(cv.parentElement)) { cv.remove(); return false; } return true; });
    const vl = list.filter(d => d.type === 'vline' && d.extendLine !== false), dpr = window.devicePixelRatio || 1;
    for (const pane of panes) {
      let cv = DR.paneCv.find(x => x.parentElement === pane);
      if (!cv) {
        cv = document.createElement('canvas'); cv.className = 'tvwp-draw-x';
        Object.assign(cv.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '3' });
        pane.appendChild(cv); DR.paneCv.push(cv);
      }
      const W = pane.clientWidth, H = pane.clientHeight;
      if (cv.width !== Math.round(W * dpr)) cv.width = Math.round(W * dpr);
      if (cv.height !== Math.round(H * dpr)) cv.height = Math.round(H * dpr);
      const g = cv.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const d of vl) {
        const x = drIdxToX(c, drTimeToIdx(c, d.pts[0].t));
        if (!isFinite(x) || x < -5 || x > W + 5) continue;
        g.strokeStyle = hexRgba(d.color, d.lineA ?? 1); g.lineWidth = +d.width || 1; g.setLineDash(DASHES[d.dash] || []);
        const xx = Math.round(x) + ((+d.width || 1) % 2 ? 0.5 : 0);
        g.beginPath(); g.moveTo(xx, 0); g.lineTo(xx, H); g.stroke();
      }
    }
  }
  /* ---- Alerts on Wick drawings (TradingView's conditions and triggers) ----
     Wick checks them while a chart with that symbol is open in TradingView (Chrome or the desktop app). */
  const ALERT_CONDS = {
    line: [['cross', 'Crossing'], ['up', 'Crossing Up'], ['down', 'Crossing Down'], ['gt', 'Greater Than'], ['lt', 'Less Than']],
    rect: [['enter', 'Entering Channel'], ['exit', 'Exiting Channel'], ['inside', 'Inside Channel'], ['outside', 'Outside Channel']],
    vline: [['time', 'Time reached']],
    pos: [['tp', 'Target reached'], ['sl', 'Stop reached'], ['entry', 'Entry reached']]
  };
  const ALERT_TRIG = [['once', 'Only once'], ['bar', 'Once per bar'], ['close', 'Once per bar close'], ['minute', 'Once per minute']];
  const drAlertKind = t => t === 'rect' ? 'rect' : t === 'vline' ? 'vline' : IS_POS(t) ? 'pos' : (t === 'hray' || t === 'trend' || t === 'fibext') ? 'line' : null;
  DR.aPrev = {}; DR.aClose = {};
  function drLive() {
    try {
      const ms = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model().mainSeries(), b = ms.bars(), v = b.valueAt(b.lastIndex());
      return v ? { t: v[0], h: v[2], l: v[3], c: v[4] } : null;
    } catch (e) { return null; }
  }
  // the price (or band) a drawing's alert watches at bar time tNow; null when the drawing doesn't reach that time
  function drAlertLevel(c, d, tNow) {
    const P = d.pts;
    if (d.type === 'hray') return tNow >= P[0].t - c.step ? { lv: P[0].p } : null;
    if (d.type === 'trend') {
      const i0 = drTimeToIdx(c, P[0].t), i1 = drTimeToIdx(c, P[1].t), iN = drTimeToIdx(c, tNow);
      if (i1 === i0) return null;
      const lo = Math.min(i0, i1), hi = Math.max(i0, i1), leftExt = i0 < i1 ? d.extL : d.extR, rightExt = i0 < i1 ? d.extR : d.extL;
      if ((iN < lo && !leftExt) || (iN > hi + 0.5 && !rightExt)) return null;
      return { lv: P[0].p + (P[1].p - P[0].p) * (iN - i0) / (i1 - i0) };
    }
    if (d.type === 'fibext' && P[2]) { const v = +((d.alert && d.alert.level) ?? 1); return { lv: P[2].p + (P[1].p - P[0].p) * v }; }
    if (d.type === 'rect') {
      const t0 = Math.min(P[0].t, P[1].t), t1 = Math.max(P[0].t, P[1].t);
      return { lo: Math.min(P[0].p, P[1].p), hi: Math.max(P[0].p, P[1].p), inTime: (d.extL || tNow >= t0) && (d.extR || tNow <= t1 + c.step) };
    }
    if (IS_POS(d.type)) return { e: P[0].p, tp: P[1].p, sl: P[2].p };
    return null;
  }
  function drAlertTest(d, L, p, pp, live, prevT) {
    const A = d.alert, k = drAlertKind(d.type), cnd = A.cond;
    if (k === 'vline') return live.t >= d.pts[0].t && (prevT == null || prevT < d.pts[0].t);
    if (!L) return false;
    const crossUp = v => pp != null && pp < v && p >= v, crossDn = v => pp != null && pp > v && p <= v;
    if (k === 'line') return cnd === 'cross' ? crossUp(L.lv) || crossDn(L.lv) : cnd === 'up' ? crossUp(L.lv) : cnd === 'down' ? crossDn(L.lv) : cnd === 'gt' ? p > L.lv : cnd === 'lt' ? p < L.lv : false;
    if (k === 'rect') {
      const inn = L.inTime && p >= L.lo && p <= L.hi, was = pp != null && L.inTime && pp >= L.lo && pp <= L.hi;
      return cnd === 'enter' ? pp != null && !was && inn : cnd === 'exit' ? pp != null && was && !inn : cnd === 'inside' ? inn : cnd === 'outside' ? !inn : false;
    }
    if (k === 'pos') {
      const long = d.type === 'long';
      if (cnd === 'tp') return long ? crossUp(L.tp) : crossDn(L.tp);
      if (cnd === 'sl') return long ? crossDn(L.sl) : crossUp(L.sl);
      if (cnd === 'entry') return crossUp(L.e) || crossDn(L.e);
    }
    return false;
  }
  const drCondName = d => { const k = drAlertKind(d.type); const f = (ALERT_CONDS[k] || []).find(x => x[0] === (d.alert || {}).cond); return f ? f[1] : ''; };
  const drAlertDefaultMsg = d => `${d.sym} ${drCondName(d)} ${TOOL_TITLE[d.type] || ''}${d.type === 'fibext' ? ' ' + (d.alert.level ?? 1) : ''}`.replace(/\s+/g, ' ').trim();
  function drAlertTick() {
    if (!drOn()) return;
    const sym = drSym();
    const list = Object.values(DR.items).filter(d => d.alert && d.alert.on && d.sym === sym && drAlertKind(d.type));
    if (!list.length) return;
    const live = drLive(), c = drCtx();
    if (!live || !c) return;
    for (const d of list) {
      const prev = DR.aPrev[d.id]; DR.aPrev[d.id] = { p: live.c, t: live.t };
      const A = d.alert;
      let p = live.c, pp = prev ? prev.p : null, tNow = live.t;
      if (A.trig === 'close') {                       // only when a bar closes: the last two closes
        if (!prev || prev.t === live.t) continue;
        const before = DR.aClose[d.id]; DR.aClose[d.id] = prev.p;
        p = prev.p; pp = before ?? null; tNow = prev.t;
      }
      let L = null; try { L = drAlertLevel(c, d, tNow); } catch (e) {}
      if (!drAlertTest(d, L, p, pp, live, prev ? prev.t : null)) continue;
      const now = Date.now();
      if (A.trig === 'bar' && A.lastBar === live.t) continue;
      if (A.trig === 'minute' && now - (A.lastAt || 0) < 60000) continue;
      if (now - (A.lastAt || 0) < 3000) continue;
      // a short random wait, then re-check: if the other window (Chrome / desktop app) already fired it, skip
      const stampWas = A.lastAt || 0;
      setTimeout(() => {
        const cur = DR.items[d.id];
        if (!cur || !cur.alert || !cur.alert.on || (cur.alert.lastAt || 0) !== stampWas) return;
        cur.alert.lastAt = Date.now(); cur.alert.lastBar = live.t; cur.alert.count = (cur.alert.count || 0) + 1;
        if (cur.alert.trig === 'once' || !cur.alert.trig) { cur.alert.on = false; cur.alert.done = true; }
        DR.noHist++; try { drCommit(cur); } finally { DR.noHist--; }
        drAlertFire(cur, p);
      }, Math.random() * 450);
    }
  }
  function drAlertFire(d, price) {
    const title = `Alert on ${d.sym}`, body = (d.alert.msg || drAlertDefaultMsg(d)) + ` · ${drPx(price)}`;
    if (d.alert.sound !== false) playSound(S.draw.alertSound || 'tone:alarm');
    drToast(title, body);
    try { if (!WICK_HOME && 'Notification' in window && Notification.permission === 'granted' && !appAlive()) new Notification(title, { body, tag: 'wick-alert-' + d.id + '-' + d.alert.lastAt, silent: true }); } catch (e) {}
    bridgeSend({ t: 'notify', key: d.id + ':' + Math.floor(d.alert.lastAt / 5000), title, body });
  }
  // TradingView-style alert pop-up on the chart (stays until you close it)
  function drToast(title, body) {
    if (!DR.ui) drBuildUi();
    if (!DR.ui) return;
    const box = DR.ui.$('#atoast');
    const el = document.createElement('div'); el.className = 'toast';
    el.innerHTML = `<div class="th">${SVG(UI_ICONS.alarm, 16)}<b></b><span class="sp"></span><button title="Close">${SVG(UI_ICONS.close, 14)}</button></div><div class="tb"></div><div class="tt"></div>`;
    el.querySelector('b').textContent = title; el.querySelector('.tb').textContent = body;
    el.querySelector('.tt').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    el.querySelector('button').onclick = () => el.remove();
    box.prepend(el);
    while (box.children.length > 5) box.lastElementChild.remove();
  }
  setInterval(() => { try { perfRun(drAlertTick); } catch (e) {} }, 500);
  DR.alertTick = drAlertTick;   // read by the automated tests

  // "Create alert" dialog, like TradingView's (Condition, Trigger, Message, Sound)
  function drAlertDlg() {
    const d = DR.items[DR.sel]; if (!d || !DR.ui) return;
    const k = drAlertKind(d.type); if (!k) return;
    const dlg = DR.ui.$('#dlg'), A = d.alert || {};
    const conds = ALERT_CONDS[k], lv = d.type === 'fibext' ? (d.levels || []).filter(l => l.on) : null;
    dlg.innerHTML = `<div class="dh"><span>${A.on || A.done ? 'Edit alert' : 'Create alert'} on ${d.sym}</span><span class="sp"></span><button id="aX" title="Close">${SVG(UI_ICONS.close)}</button></div>
      <div class="db">
        <div class="row"><span class="lb">Condition</span><select id="aC" style="flex:1">${conds.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></div>
        ${lv ? `<div class="row"><span class="lb">Level</span><select id="aL" style="flex:1">${lv.map(l => `<option value="${l.v}">${l.v}</option>`).join('')}</select></div>` : ''}
        <div class="row"><span class="lb">Drawing</span><span style="color:#a3a3a3">${TOOL_TITLE[d.type]}</span></div>
        <div class="row"><span class="lb">Trigger</span><select id="aT" style="flex:1">${ALERT_TRIG.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></div>
        <div class="row"><label style="width:auto"><input type="checkbox" id="aS"> Play sound</label></div>
        <div class="sub">MESSAGE</div>
        <textarea id="aM" style="height:70px"></textarea>
        <div style="font-size:12px;color:#8c8c8c;margin-top:8px;line-height:1.4">Wick checks this while a ${d.sym} chart is open in TradingView (Chrome or the desktop app).</div>
      </div>
      <div class="df"><span class="sp"></span><button class="btn2" id="aCancel">Cancel</button><button class="btn2 pri" id="aOk">${A.on ? 'Save' : 'Create'}</button></div>`;
    dlg.hidden = false; dlg.style.width = '420px';
    const $a = q => dlg.querySelector(q);
    $a('#aC').value = A.cond || conds[0][0];
    if (lv) $a('#aL').value = String(A.level ?? (lv.find(l => l.v === 1) || lv[0] || {}).v);
    $a('#aT').value = A.trig || 'once';
    $a('#aS').checked = A.sound !== false;
    const preview = () => drAlertDefaultMsg({ ...d, alert: { cond: $a('#aC').value, level: lv ? +$a('#aL').value : undefined } });
    $a('#aM').value = A.msg || preview();
    let edited = !!A.msg;
    $a('#aM').oninput = () => { edited = true; };
    const re = () => { if (!edited) $a('#aM').value = preview(); };
    $a('#aC').onchange = re; if (lv) $a('#aL').onchange = re;
    dlg.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') close(); };
    dlg.__tvwpKey = e => { if (e.key === 'Escape') close(); };
    dlg.onkeyup = e => e.stopPropagation();
    const close = () => { dlg.hidden = true; dlg.style.width = ''; };
    $a('#aX').onclick = close; $a('#aCancel').onclick = close;
    $a('#aOk').onclick = () => {
      const msg = $a('#aM').value.trim();
      d.alert = { on: true, cond: $a('#aC').value, trig: $a('#aT').value, sound: $a('#aS').checked, msg: msg && msg !== preview() ? msg : '', created: Date.now(), lastAt: 0 };
      if (lv) d.alert.level = +$a('#aL').value;
      delete DR.aPrev[d.id]; delete DR.aClose[d.id];
      drCommit(d); close(); drBarSync(true);
      if ('Notification' in window && Notification.permission === 'default' && !appAlive()) { try { Notification.requestPermission(); } catch (e) {} }
    };
  }
  // TradingView marks a drawing that has an alert with a small alarm clock
  function drBell(g, d, G, W, H) {
    let x, y;
    if (d.type === 'hray' && G.P[0]) { x = W - 18; y = G.P[0][1]; }
    else if (d.type === 'vline' && G.P[0]) { x = G.P[0][0]; y = 16; }
    else if (d.type === 'rect' && G.box) { x = Math.min(W - 14, G.box[2]); y = G.box[1]; }
    else if (G.pos) { x = Math.min(W - 14, G.pos.R); y = G.pos.yE; }
    else if (G.fib && G.fib.levels.length) { const lv = G.fib.levels.find(l => l.v === +(d.alert.level ?? 1)) || G.fib.levels[G.fib.levels.length - 1]; x = Math.min(W - 14, G.fib.R); y = lv.y; }
    else if (G.P[1]) { const p = G.P[0][0] > G.P[1][0] ? G.P[0] : G.P[1]; x = Math.min(W - 14, p[0]); y = p[1]; }
    else return;
    if (!isFinite(x) || !isFinite(y)) return;
    x += 12; y -= 12;
    g.save(); g.setLineDash([]);
    g.fillStyle = '#1f1f1f'; g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
    g.strokeStyle = hexRgba(d.color || '#2962FF', 1); g.lineWidth = 1.5;
    g.beginPath(); g.arc(x, y + 1, 5, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(x, y - 1.5); g.lineTo(x, y + 1); g.lineTo(x + 2, y + 2.5); g.moveTo(x - 6, y - 4); g.lineTo(x - 4, y - 6); g.moveTo(x + 6, y - 4); g.lineTo(x + 4, y - 6); g.stroke();
    g.restore();
  }
  function drKick() { DR.ver++; if (!DR.loop) { DR.loop = true; requestAnimationFrame(drFrame); } }

  /* ---- making and editing ---- */
  const drNewId = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function drNew(type, pts) {
    const T = DRAW_TOOLS[type], last = (S.draw.last && S.draw.last[type]) || {};
    const d = { id: drNewId(), sym: drSym(), type, pts, z: Date.now(), upd: Date.now(), ...drDefaults(type) };
    Object.assign(d, JSON.parse(JSON.stringify(last)));   // your last style for this tool, like TradingView remembers
    return d;
  }
  function drCommit(d) { d.upd = Date.now(); DR.items[d.id] = d; delete DR.tomb[d.id]; drSave([d]); drKick(); }
  // tracker actions: hide / show and remove, for one symbol or all
  function drHideAll(on) { S.draw.hideAll = !!on; if (on) { DR.sel = null; drBarSync(); } save('draw'); DR.ver++; drToolbarSync(); drKick(); }
  function drHideSym(sym, on) { const set = new Set(S.draw.hiddenSyms || []); if (on) set.add(sym); else set.delete(sym); S.draw.hiddenSyms = [...set]; if (on && DR.items[DR.sel] && DR.items[DR.sel].sym === sym) { DR.sel = null; drBarSync(); } save('draw'); DR.ver++; drKick(); }
  function drRemoveIds(ids) {
    if (!ids.length) return;
    const now = Date.now();
    for (const id of ids) { delete DR.items[id]; DR.tomb[id] = now; }
    if (DR.sel && !DR.items[DR.sel]) DR.sel = null;
    drSave(null, ids); drBarSync(); drKick();
  }
  const drRemoveSym = sym => drRemoveIds(Object.values(DR.items).filter(d => d.sym === sym).map(d => d.id));
  const drRemoveAll = () => drRemoveIds(Object.keys(DR.items));
  function drDelete(id) { if (!DR.items[id]) return; delete DR.items[id]; DR.tomb[id] = Date.now(); if (DR.sel === id) DR.sel = null; drSave(null, [id]); drKick(); }
  function drRemember(d) {
    S.draw.last = S.draw.last || {}; S.draw.last[d.type] = pickStyle(d);
    save(null);
  }
  // a new Long / Short Position: one click, TradingView-sized box with the target twice the stop
  function drPosPts(c, x, y, type, ev) {
    const sp = drSpec(), up = type === 'long' ? -1 : 1, e = drSnap(c, x, y, ev);
    e.p = drRound(e.p, sp.tick);
    let tgt = drRound(drYP(c, y + up * 60), sp.tick), stp = drRound(drYP(c, y - up * 60), sp.tick);
    if (tgt === e.p) tgt = e.p - up * sp.tick * 2;
    if (stp === e.p) stp = e.p + up * sp.tick;
    const t1 = drIdxToTime(c, drXToIdx(c, x) + Math.max(20, 120 / (c.ts.barSpacing() || 1)));
    return [e, { t: t1, p: tgt }, { t: t1, p: stp }];
  }
  function drSetTool(type) {
    DR.tool = type && DRAW_TOOLS[type] ? type : null; DR.draft = null;
    if (DR.tool) DR.sel = null;
    drMarkTvButtons(); drToolbarSync(); drKick();
  }

  /* ---- mouse ---- */
  function drLocal(e) {
    const host = drHost(); if (!host) return null;
    const r = host.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return null;
    return { x, y, W: r.width, H: r.height, host };
  }
  const swallow = e => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  function drDown(e) {
    if (!drOn() || e.button !== 0) return;
    if (e.target.closest && e.target.closest('#tvwp-host, #tvwp-draw-ui')) return;
    const L = drLocal(e); if (!L) { if (DR.sel && !DR.tool) { DR.sel = null; drKick(); } return; }
    const c = drCtx(); if (!c) return;
    if (DR.tool) {
      swallow(e);
      const T = DRAW_TOOLS[DR.tool], pt = DR.tool === 'hl' ? drPt(c, L.x, L.y) : drSnap(c, L.x, L.y, e);
      if (DR.draft && DR.draft.placing) {             // next click of click-click drawing
        const prev = drXY(c, DR.draft.pts[DR.draft.pts.length - 2] || DR.draft.pts[0]);
        if (Math.hypot(prev[0] - L.x, prev[1] - L.y) < 3) return;   // a double-click: wait for a real second point (no zero-size drawing)
        if (DRAW_TOOLS[DR.draft.type].clicks === 3 && DR.draft.pts.length < 3) { DR.draft.pts.push({ ...pt }); drKick(); return; }
        DR.draft.placing = false; drFinishDraft(); return;
      }
      const d = drNew(DR.tool, T.pts === 1 ? [pt] : T.pts === -1 ? [pt] : [pt, { ...pt }]);
      if (IS_POS(DR.tool)) d.pts = drPosPts(c, L.x, L.y, DR.tool, e);
      if (T.pts === 1) { drCommit(d); DR.sel = d.id; drSetTool(null); return; }
      DR.draft = d; DR.drag = { mode: 'create', x0: L.x, y0: L.y, moved: false };
      drKick(); return;
    }
    // your orders, position and alert lines come first, like on TradingView: if one is under the mouse, the click is TradingView's
    const hit = tvTradeHover() ? null : drHit(c, L.x, L.y, L.W, L.H);
    if (!hit) { if (DR.sel) { DR.sel = null; drKick(); } return; }
    swallow(e);
    DR.sel = hit.d.id;
    if (hit.d.locked) { drKick(); return; }
    DR.drag = { mode: hit.h >= 0 ? 'handle' : 'move', h: hit.h, id: hit.d.id, start: drPt(c, L.x, L.y), orig: JSON.parse(JSON.stringify(hit.d.pts)), moved: false, x0: L.x, y0: L.y };
    drKick();
  }
  function drMove(e) {
    drMods(e);
    if (!drOn()) return;
    const c = drCtx();
    if (DR.drag) {
      swallow(e);
      const host = drHost(); if (!host || !c) return;
      const r = host.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (e.buttons === 0 && DR.drag.mode !== 'create') { drUp(e); return; }   // button let go somewhere we didn't hear about
      if (Math.hypot(x - DR.drag.x0, y - DR.drag.y0) > 3) DR.drag.moved = true;
      if (!DR.drag.moved && DR.drag.mode !== 'create') return;   // a click (not a drag) leaves the drawing exactly where it was
      const free = DR.drag.mode === 'move' || (DR.draft && DR.draft.type === 'hl' && DR.drag.mode === 'create');
      const pt = free ? drPt(c, x, y) : drSnap(c, x, y, e);
      drCrosshairTo(c, pt);   // TradingView doesn't see this drag, so Wick keeps its crosshair on the point
      if (DR.drag.mode === 'create') {
        const d = DR.draft; if (!d) return;
        if (d.type === 'hl') d.pts.push(pt); else d.pts[1] = drShiftNew(c, d, pt, e);
        drKick(); return;
      }
      const d = DR.items[DR.sel]; if (!d) return;
      if (DR.drag.mode === 'move') {
        let dt = pt.t - DR.drag.start.t, dp = pt.p - DR.drag.start.p;
        if (e.shiftKey) { const ax = Math.abs(x - DR.drag.x0), ay = Math.abs(y - DR.drag.y0); if (ax >= 10 || ay >= 10) { if (ax < ay) dt = 0; else dp = 0; } }
        d.pts = DR.drag.orig.map(q => ({ t: q.t + dt, p: q.p + dp }));
      } else drHandle(d, DR.drag.h, pt, DR.drag.orig, e.shiftKey ? c : null);
      drKick(); return;
    }
    if (DR.draft && DR.draft.placing && c) {
      const L = drLocal(e);
      DR.mouse = L ? { x: L.x, y: L.y, ev: { ctrlKey: e.ctrlKey, metaKey: e.metaKey } } : null;
      if (L) { const sp = drSnap(c, L.x, L.y, e); DR.draft.pts[DR.draft.pts.length - 1] = drShiftNew(c, DR.draft, sp, e); if (!drXhHook()) drCrosshairNow(c, sp); drKick(); }
      return;
    }
    // hover: TradingView shows handles and a pointer over a drawing
    const L = drLocal(e);
    DR.mouse = L ? { x: L.x, y: L.y, ev: { ctrlKey: e.ctrlKey, metaKey: e.metaKey } } : null;
    const hit = L && c && !DR.tool && !tvTradeHover() ? drHit(c, L.x, L.y, L.W, L.H) : null;
    const id = hit ? hit.d.id : null;
    const hh = hit && hit.h >= 0 ? { id: hit.d.id, h: hit.h } : null;
    if (JSON.stringify(hh) !== JSON.stringify(DR.hoverH || null)) { DR.hoverH = hh; drKick(); }
    if (L) L.host.style.cursor = DR.tool ? 'crosshair' : hit ? (hit.h >= 0 ? drHandleCursor(hit.d, hit.G, hit.h) : 'move') : '';
    // tool picked, nothing placed yet: TradingView's crosshair (hooked above) shows where the first point would land
    if (DR.tool && DR.tool !== 'hl' && L && c) { if (!drXhHook()) { const sp = drSnapPreview(c, L.x, L.y, e); if (sp) drCrosshairNow(c, sp); else drCrosshairOff(); } }
    else if (DR.snapMk) drCrosshairOff();
    if (id !== DR.hover) { DR.hover = id; drKick(); }
  }
  function drUp(e) {
    if (!DR.drag) return;
    swallow(e);
    const drag = DR.drag; DR.drag = null;
    if (drag.mode === 'create') {
      const d = DR.draft; if (!d) return;
      if (!drag.moved && d.type !== 'hl') { d.placing = true; drKick(); return; }   // click-click: wait for the 2nd click
      if (DRAW_TOOLS[d.type].clicks === 3 && d.pts.length < 3) { d.pts.push({ ...d.pts[1] }); d.placing = true; drKick(); return; }   // 3rd point next
      drFinishDraft(); return;
    }
    const d = DR.items[drag.id] || DR.items[DR.sel];
    if (d && drag.moved) drCommit(d); else { if (d && drag.orig) d.pts = drag.orig; drKick(); }
  }
  // the mouse was let go outside the window, or the window lost focus mid-drag: finish the drag there
  function drDragAbort() {
    if (!DR.drag) return;
    if (DR.drag.mode === 'create') { if (DR.draft && DR.draft.type === 'hl' && DR.draft.pts.length > 1) { DR.drag = null; drFinishDraft(); } else { DR.drag = null; DR.draft = null; drKick(); } return; }
    const drag = DR.drag; DR.drag = null;
    const d = DR.items[drag.id];
    if (d && drag.moved) drCommit(d); else { if (d && drag.orig) d.pts = drag.orig; drKick(); }
  }
  window.addEventListener('pointercancel', drDragAbort, true);
  window.addEventListener('blur', drDragAbort);
  function drFinishDraft() {
    const d = DR.draft; DR.draft = null;
    if (!d) return;
    delete d.placing;
    if (d.type === 'curve' && d.pts.length === 2) {
      const c = drCtx();
      if (c) { const a = drXY(c, d.pts[0]), b = drXY(c, d.pts[1]); d.pts.push(drPt(c, (a[0] + b[0]) / 2, Math.min(a[1], b[1]) - Math.max(30, Math.abs(b[0] - a[0]) / 4))); }
    }
    drCommit(d); DR.sel = d.id; drSetTool(null);
  }
  function drHandle(d, h, pt, orig, shiftC) {
    if (d.type === 'rect' && shiftC) {
      // Shift: corners square from the opposite corner; sides grow / shrink the other way by the same amount, centered
      const c = shiftC, A = drScr(c, orig[0]), B = drScr(c, orig[1]);
      let x0 = Math.min(A[0], B[0]), x1 = Math.max(A[0], B[0]), y0 = Math.min(A[1], B[1]), y1 = Math.max(A[1], B[1]);
      const [px, py] = drScr(c, pt);
      if (h <= 3) {
        const opp = [[x1, y1], [x0, y1], [x0, y0], [x1, y0]][h], q = drSquare(c, pt, drFromScr(c, opp[0], opp[1]));
        d.pts = [drFromScr(c, opp[0], opp[1]), q]; return;
      }
      if (h === 7) { const k = px - x0; x0 += k; y0 += k / 2; y1 -= k / 2; }
      else if (h === 5) { const k = px - x1; x1 += k; y0 -= k / 2; y1 += k / 2; }
      else if (h === 4) { const k = py - y0; y0 += k; x0 += k / 2; x1 -= k / 2; }
      else if (h === 6) { const k = py - y1; y1 += k; x0 -= k / 2; x1 += k / 2; }
      d.pts = [drFromScr(c, x0, y0), drFromScr(c, x1, y1)]; return;
    }
    if (shiftC && SHIFT_45.has(d.type) && orig.length >= 2) {
      // Trend Line: the dragged end snaps to 0 / 45 / 90° from the other end
      d.pts = orig.map(q => ({ ...q })); d.pts[h] = drSnap45(shiftC, pt, orig[h === 0 ? 1 : h - 1]); return;
    }
    if (d.type === 'rect') {
      // corners 0-3, edge midpoints 4-7 (TradingView's 8 handles)
      const a = { ...orig[0] }, b = { ...orig[1] };
      const left = a.t <= b.t ? a : b, right = a.t <= b.t ? b : a, top = a.p >= b.p ? a : b, bot = a.p >= b.p ? b : a;
      const setL = () => { left.t = pt.t; }, setR = () => { right.t = pt.t; }, setT = () => { top.p = pt.p; }, setB = () => { bot.p = pt.p; };
      ({ 0: () => { setL(); setT(); }, 1: () => { setR(); setT(); }, 2: () => { setR(); setB(); }, 3: () => { setL(); setB(); }, 4: setT, 5: setR, 6: setB, 7: setL })[h]();
      d.pts = [a, b];
    } else if (IS_POS(d.type)) {
      // entry (moves start + entry price), target, stop, right edge — like TradingView
      const tk = drSpec().tick, q = orig.map(x => ({ ...x }));
      if (h === 0) q[0] = { t: pt.t, p: drRound(pt.p, tk) };
      else if (h === 1) q[1].p = drRound(pt.p, tk);
      else if (h === 2) q[2].p = drRound(pt.p, tk);
      else if (h === 3) { q[1].t = pt.t; q[2].t = pt.t; }
      d.pts = q;
    } else if (d.type === 'vline') d.pts = [{ t: pt.t, p: d.pts[0].p }];
    else { d.pts = orig.map(q => ({ ...q })); d.pts[h] = pt; }
  }
  function drKey(e) {
    drMods(e);
    if (!drOn()) return;
    const tgt = (typeof e.composedPath === 'function' && e.composedPath()[0]) || e.target, tag = (tgt && tgt.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || (tgt && tgt.isContentEditable)) return;
    // keys pressed in one of TradingView's own dialogs / menus are TradingView's (Escape closes it; Delete doesn't remove your drawing)
    if (tgt && tgt.closest && tgt.closest('[role="dialog"], [role="menu"], [data-dialog-name], #overlap-manager-root')) return;
    if (e.key === 'Escape' && (DR.tool || DR.draft || DR.sel)) { swallow(e); DR.draft = null; DR.sel = null; drSetTool(null); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && DR.sel && !DR.drag) { swallow(e); drDelete(DR.sel); return; }
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, k = (e.key || '').toLowerCase();
    if (mod && !DR.drag) {
      // Undo / redo: Wick takes it when its last change is newer than TradingView's last change, so both keep working
      if ((k === 'z' && !e.shiftKey) || k === 'y' || (k === 'z' && e.shiftKey)) {
        const redo = k === 'y' || e.shiftKey, st = redo ? DR.redo : DR.undo, top = st[st.length - 1];
        if (top && top.t >= drTvUndoAt) { swallow(e); if (redo) drRedo(); else drUndo(); }
        return;
      }
      // Copy / cut / paste: Wick takes it when a Wick drawing is selected (copy, cut) or was the last thing copied (paste)
      if ((k === 'c' || k === 'x') && !e.shiftKey) {
        const d = DR.items[DR.sel];
        if (!d) { DR.tvClipAt = Date.now(); return; }
        swallow(e);
        DR.clip = drClone(d); DR.clipAt = Date.now();
        try { localStorage.setItem('tvwp_draw_clip', JSON.stringify({ d: DR.clip, at: DR.clipAt })); } catch (err) {}
        if (k === 'x') drDelete(d.id);
        return;
      }
      if (k === 'v' && !e.shiftKey) {
        let clip = DR.clip, at = DR.clipAt || 0;
        try { const j = JSON.parse(localStorage.getItem('tvwp_draw_clip') || 'null'); if (j && j.at > at) { clip = j.d; at = j.at; } } catch (err) {}
        if (!clip || at < (DR.tvClipAt || 0)) return;   // the last thing you copied was TradingView's: let it paste
        swallow(e);
        const n = drClone(clip); n.id = drNewId(); n.sym = drSym(); n.z = Date.now(); delete n.alert;
        drCommit(n); DR.sel = n.id; drKick(); drBarSync(true);
        return;
      }
    }
    // TradingView's tool hotkeys start Wick's version
    if (S.draw.useTv && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && TV_TOOL_KEYS[k]) {
      swallow(e);
      const t = TV_TOOL_KEYS[k], c = drCtx();
      // TradingView: Alt+J / Alt+V / Alt+C draw the ray / vertical line / cross line right where the mouse is; Alt+T picks the tool
      if (DR_HERE.has(t) && DR.mouse && c) {
        drSetTool(null);
        const d = drNew(t, [drSnap(c, DR.mouse.x, DR.mouse.y, DR.mouse.ev)]);
        drCommit(d); DR.sel = d.id; drKick(); drBarSync(true);
        return;
      }
      drSetTool(t); return;
    }
    if (S.draw.useTv && e.altKey && e.shiftKey && !e.ctrlKey && k === 'r') { swallow(e); drSetTool('rect'); }
  }
  // TradingView's own buttons for these tools start Wick's version (so they don't use TradingView's drawing slots)
  function drTvButton(e) {
    if (!drOn() || !S.draw.useTv) return;
    const el = e.target && e.target.closest && e.target.closest('[data-name], [aria-label], [data-tooltip], button');
    if (!el || el.closest('#tvwp-host, #tvwp-draw-ui')) return;
    const names = [el.getAttribute('data-tooltip'), el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('data-name')].filter(Boolean);
    for (const [type, re] of TV_TOOL_MATCH) if (names.some(n => re.test(n.trim()))) {
      swallow(e);
      if (e.type === 'click') drSetTool(DR.tool === type ? null : type);
      return;
    }
  }
  function drMarkTvButtons() {
    for (const el of document.querySelectorAll('[data-tvwp-tool]')) { el.style.removeProperty('box-shadow'); el.removeAttribute('data-tvwp-tool'); }
    if (!DR.tool || !S.draw.useTv) return;
    for (const el of document.querySelectorAll('[data-name], [aria-label], [data-tooltip]')) {
      if (el.closest('#tvwp-host, #tvwp-draw-ui')) continue;
      const names = [el.getAttribute('data-tooltip'), el.getAttribute('aria-label'), el.getAttribute('data-name')].filter(Boolean);
      const m = TV_TOOL_MATCH.find(([type]) => type === DR.tool);
      if (m && names.some(n => m[1].test(n.trim()))) { el.setAttribute('data-tvwp-tool', '1'); el.style.setProperty('box-shadow', 'inset 0 0 0 2px #2962FF', 'important'); }
    }
  }
  window.addEventListener('pointerdown', e => { drTvButton(e); if (!e.defaultPrevented) drDown(e); }, true);
  window.addEventListener('mousedown', e => { if (DR.drag || (DR.tool && drLocal(e))) swallow(e); else drTvButton(e); }, true);
  window.addEventListener('click', drTvButton, true);
  window.addEventListener('pointermove', drMove, true);
  window.addEventListener('pointerup', drUp, true);
  window.addEventListener('keydown', drKey, true);
  window.addEventListener('keyup', drMods, true);
  let drTvUndoAt = 0, drTvUndoHooked = null;
  setInterval(() => {
    try {
      const m = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model();
      if (!m || m === drTvUndoHooked || typeof m.undoHistory !== 'function') return;
      const h = m.undoHistory(), bump = () => { drTvUndoAt = Date.now(); };
      h.undoStack().onChange().subscribe(null, bump); h.redoStack().onChange().subscribe(null, bump);
      drTvUndoHooked = m;
    } catch (e) {}
  }, 2000);
  window.addEventListener('dblclick', e => {
    if (!drOn() || DR.tool) return;
    const L = drLocal(e), c = drCtx(); if (!L || !c) return;
    const hit = tvTradeHover() ? null : drHit(c, L.x, L.y, L.W, L.H); if (!hit) return;
    swallow(e); DR.sel = hit.d.id; drKick(); drBarSync(true); drSettings();
  }, true);

  /* ---- Wick's drawing toolbar, and TradingView's floating toolbar + Settings dialog for the selected drawing ---- */
  const DRAW_ICONS = {
    hray: '<path d="M5 12h15"/><circle cx="5" cy="12" r="2"/>',
    vline: '<path d="M12 3v18"/>',
    cross: '<path d="M12 3v18M3 12h18"/>',
    trend: '<path d="M5 19L19 5"/><circle cx="5" cy="19" r="1.8"/><circle cx="19" cy="5" r="1.8"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
    curve: '<path d="M4 18C8 4 16 4 20 18"/><circle cx="4" cy="18" r="1.6"/><circle cx="20" cy="18" r="1.6"/>',
    hl: '<path d="M5 19l4-1 10-10-3-3L6 15z"/><path d="M14 6l3 3"/>',
    long: '<circle cx="5" cy="5" r="1.8"/><path d="M7 5h13"/><circle cx="5" cy="19" r="1.8"/><path d="M7 19h13"/><text x="13" y="15.6" font-size="10" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial, sans-serif">L</text>',
    short: '<circle cx="5" cy="5" r="1.8"/><path d="M7 5h13"/><circle cx="5" cy="19" r="1.8"/><path d="M7 19h13"/><text x="13" y="15.6" font-size="10" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial, sans-serif">S</text>',
    prange: '<path d="M6 4h12M6 20h12M12 5v14M9 16l3 3 3-3"/>',
    fib: '<path d="M4 5h16M4 9h16M4 12h16M4 15.5h16M4 19h16"/><path d="M5 19L19 5" stroke-dasharray="2 2"/>',
    fibext: '<path d="M3 19l5-10 4 6" stroke-dasharray="2 2"/><path d="M12 5h9M12 9h9M12 13h9M12 17h9"/>'
  };
  /* TradingView's own toolbar icons, read from TradingView's page as it runs (its lineToolsIcons table), so Wick's buttons
     look exactly like TradingView's. Wick's own drawings above are used until TradingView's are found. */
  const TV_ICON_NAME = { hray: 'LineToolHorzRay', vline: 'LineToolVertLine', trend: 'LineToolTrendLine', rect: 'LineToolRectangle', curve: 'LineToolBezierQuadro',
    hl: 'LineToolHighlighter', long: 'LineToolRiskRewardLong', short: 'LineToolRiskRewardShort', prange: 'LineToolPriceRange', fibext: 'LineToolTrendBasedFibExtension' };
  let tvIconTab = null, tvIconTries = 0, tvIconAt = 0;
  function tvLineIcons() {
    if (tvIconTab || tvIconTries > 12 || Date.now() - tvIconAt < 2500) return tvIconTab;
    tvIconAt = Date.now(); tvIconTries++;
    try {
      const ck = Object.keys(window).find(k => /^webpackChunk/.test(k)); if (!ck || !window[ck] || !window[ck].push) return null;
      let req = null; window[ck].push([['tvwpIcons' + Math.random().toString(36).slice(2)], {}, r => { req = r; }]);
      if (!req || !req.m) return null;
      const tryId = id => { try { const M = req(id); if (M && M.lineToolsIcons && M.lineToolsIcons.LineToolTrendLine) return M.lineToolsIcons; } catch (e) {} return null; };
      let hint = null; try { hint = localStorage.getItem('tvwp_iconmod'); } catch (e) {}
      if (hint && req.m[hint]) { const t = tryId(hint); if (t) return (tvIconTab = t); }
      for (const id of Object.keys(req.m)) {
        const src = Function.prototype.toString.call(req.m[id]);
        if (src.indexOf('lineToolsIcons') < 0 || src.indexOf('LineToolHorzRay') < 0) continue;
        const t = tryId(id); if (t) { try { localStorage.setItem('tvwp_iconmod', id); } catch (e) {} return (tvIconTab = t); }
      }
    } catch (e) {}
    return null;
  }
  function drBarIcons(bar) {
    const T = tvLineIcons(); if (!T) return;
    bar.querySelectorAll('button[data-t]').forEach(b => {
      if (b.classList.contains('tvi')) return;
      const svg = T[TV_ICON_NAME[b.dataset.t]];
      if (typeof svg === 'string' && /^\s*<svg[\s>]/.test(svg)) { b.innerHTML = svg; b.classList.add('tvi'); }
    });
  }
  const UI_ICONS = {
    tpl: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/><path d="M17 4v6M14 7h6"/>',
    pen: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', fill: '<path d="M6 12l6-6 6 6-6 6z"/><path d="M19 15s2 2.2 2 3.3a2 2 0 01-4 0c0-1.1 2-3.3 2-3.3z"/>',
    text: '<path d="M6 5h12M12 5v14"/>', gear: '<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/><circle cx="12" cy="12" r="3"/>',
    alarm: '<circle cx="12" cy="13" r="7"/><path d="M12 9v4l2 2M4 5l3-2M20 5l-3-2"/><path d="M18 18l2 2"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>', unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 017.5-2"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
    magnet: '<path d="M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0z"/><path d="M5 8h4M15 8h4"/>',
    magnetStrong: '<path d="M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0z"/><path d="M5 4h4v4H5zM15 4h4v4h-4z" fill="currentColor"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', eyeOff: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/>'
  };
  const SVG = (inner, sz = 18) => `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  // TradingView's color palette: grays, then 10 hues in 7 shades
  const PAL_BASE = ['#F23645', '#FF9800', '#FFEB3B', '#4CAF50', '#089981', '#00BCD4', '#2962FF', '#673AB7', '#9C27B0', '#E91E63'];
  const PAL_GRAY = ['#FFFFFF', '#D1D4DC', '#B2B5BE', '#9598A1', '#787B86', '#5D606B', '#434651', '#2A2E39', '#131722', '#000000'];
  const mixHex = (hex, to, k) => { const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16); const ch = s => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k); return '#' + [16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join('').toUpperCase(); };
  const PALETTE = [PAL_GRAY, PAL_BASE.map(h => mixHex(h, '#FFFFFF', .8)), PAL_BASE.map(h => mixHex(h, '#FFFFFF', .6)), PAL_BASE.map(h => mixHex(h, '#FFFFFF', .4)), PAL_BASE.map(h => mixHex(h, '#FFFFFF', .2)), PAL_BASE, PAL_BASE.map(h => mixHex(h, '#000000', .25)), PAL_BASE.map(h => mixHex(h, '#000000', .5))];
  const TOOL_TITLE = { hray: 'Horizontal Ray', vline: 'Vertical Line', cross: 'Cross Line', trend: 'Trendline', rect: 'Rectangle', curve: 'Curve', hl: 'Highlighter', long: 'Long Position', short: 'Short Position', prange: 'Price Range', fib: 'Fib Retracement', fibext: 'Trend-Based Fib Extension' };
  // the style fields of each tool (used by templates, "remember my last style" and Cancel)
  const STYLE_KEYS = ['color', 'lineA', 'width', 'dash', 'fill', 'fillA', 'bg', 'border', 'mid', 'midColor', 'midA', 'midDash', 'midWidth', 'extL', 'extR', 'alpha', 'textColor', 'textA', 'fontSize', 'bold', 'italic', 'textH', 'textV', 'leftEnd', 'rightEnd', 'midPoint', 'priceLabels', 'priceLabel', 'timeLabel', 'stats', 'statsPos', 'statsAlways', 'vis',
    'stopColor', 'stopA', 'targetColor', 'targetA', 'compact', 'acct', 'lot', 'risk', 'riskUnit', 'labelBg', 'labelColor', 'labelA',
    'levels', 'trend', 'trendColor', 'trendA', 'trendDash', 'trendWidth', 'reverse', 'showPrices', 'showLevels', 'labelsH', 'labelsV', 'oneColor',
    'leverage', 'qtyPrec', 'posStats', 'prStats', 'ctColor', 'ctA', 'ctSize', 'ctBold', 'ctItalic', 'extendLine', 'textOrient'];
  // TradingView's floating toolbar buttons per tool: L line color, F background, F2 stop background, T text, W width, D style, A alert
  const FTB_BTNS = { hray: 'L T W D A', vline: 'L T W D A', cross: 'L W D', curve: 'L W D', trend: 'L T W D A', rect: 'L F T W D A', hl: 'L W',
    prange: 'L F T W', fib: 'L W A', fibext: 'L W A', long: 'T F F2 A', short: 'T F F2 A' };
  // TradingView's Settings tabs for each tool
  const DR_TABS = t => t === 'hl' ? [['style', 'Style'], ['vis', 'Visibility']] : IS_POS(t) ? [['inputs', 'Inputs'], ['style', 'Style'], ['vis', 'Visibility']]
    : (IS_FIB(t) || t === 'cross' || t === 'curve') ? [['style', 'Style'], ['coords', 'Coordinates'], ['vis', 'Visibility']]
    : [['style', 'Style'], ['text', 'Text'], ['coords', 'Coordinates'], ['vis', 'Visibility']];
  const pickStyle = d => { const o = {}; for (const k of STYLE_KEYS) if (d[k] !== undefined) o[k] = JSON.parse(JSON.stringify(d[k])); return o; };

  function drBuildUi() {
    if (DR.ui || !document.body) return;
    const hostEl = document.createElement('div'); hostEl.id = 'tvwp-draw-ui';
    Object.assign(hostEl.style, { position: 'fixed', left: '0', top: '0', width: '0', height: '0', zIndex: '2147483000' });
    const sr = hostEl.attachShadow({ mode: 'open' });
    sr.innerHTML = `<style>
      * { box-sizing: border-box; }
      .bar, .ftb, .pop, .dlg { position: fixed; font: 13px -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif; color: #dbdbdb; }
      .bar, .ftb { display: flex; align-items: center; gap: 2px; padding: 3px; background: #1f1f1f; border: 1px solid #2e2e2e; border-radius: 6px; box-shadow: 0 2px 10px rgba(0,0,0,.45); }
      [hidden] { display: none !important; }
      .grip { width: 12px; height: 28px; cursor: grab; display: grid; place-items: center; color: #6b6b6b; }
      button { all: unset; box-sizing: border-box; height: 30px; min-width: 30px; padding: 0 6px; display: inline-flex; align-items: center; justify-content: center; gap: 4px; border-radius: 4px; cursor: pointer; color: #dbdbdb; position: relative; }
      button:hover { background: #2e2e2e; }
      #bar button.tvi { padding: 0 1px; } #bar button.tvi svg { width: 28px; height: 28px; display: block; }
      button.on { background: #2962FF; color: #fff; }
      button[disabled] { opacity: .35; cursor: default; }
      button.mcar { min-width: 14px; width: 14px; padding: 0; margin-left: -2px; }
      button.mcar svg { width: 12px; height: 12px; }
      .cbar { position: absolute; left: 7px; right: 7px; bottom: 4px; height: 3px; border-radius: 1px; }
      .ico { display: inline-flex; flex-direction: column; align-items: center; }
      .wtxt { font-size: 13px; }
      .pop { background: #1f1f1f; border: 1px solid #2e2e2e; border-radius: 6px; box-shadow: 0 4px 18px rgba(0,0,0,.5); padding: 8px; z-index: 3; }
      .pal { display: grid; grid-template-columns: repeat(10, 20px); gap: 3px; }
      .pal i { width: 20px; height: 20px; border-radius: 3px; cursor: pointer; border: 1px solid rgba(255,255,255,.08); }
      .pal i.on { outline: 2px solid #2962FF; outline-offset: 1px; }
      .pal-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
      .pal-row input[type=range] { flex: 1; accent-color: #2962FF; }
      .menu { display: flex; flex-direction: column; min-width: 170px; padding: 4px 0; }
      .menu button { justify-content: flex-start; height: 32px; padding: 0 14px; border-radius: 0; }
      .menu .sep { height: 1px; background: #2e2e2e; margin: 4px 0; }
      .dlg { left: 50%; top: 50%; transform: translate(-50%, -50%); width: 380px; background: #1f1f1f; border: 1px solid #2e2e2e; border-radius: 8px; box-shadow: 0 10px 40px rgba(0,0,0,.6); display: flex; flex-direction: column; max-height: 86vh; }
      .dh { display: flex; align-items: center; gap: 8px; padding: 16px 18px 6px; font-size: 20px; font-weight: 600; color: #ededed; cursor: move; }
      .dh .sp { flex: 1; }
      .tabs { display: flex; gap: 22px; padding: 6px 18px 0; border-bottom: 3px solid #2e2e2e; margin: 0 18px; padding-left: 0; padding-right: 0; }
      .tabs button { height: 34px; padding: 0; font-size: 15px; font-weight: 600; color: #a3a3a3; border-radius: 0; margin-bottom: -3px; border-bottom: 3px solid transparent; }
      .tabs button.on { background: none; color: #fff; border-bottom-color: #fff; }
      .tabs button:hover { background: none; color: #fff; }
      .db { padding: 14px 18px; overflow: auto; flex: 1; }
      .row { display: flex; align-items: center; gap: 10px; min-height: 44px; }
      .row > label:first-child, .row > .lb { width: 118px; flex: none; font-size: 14px; color: #dbdbdb; display: flex; align-items: center; gap: 8px; }
      .sub { font-size: 11px; letter-spacing: .06em; color: #8c8c8c; margin: 10px 0 2px; }
      select, input[type=text], input[type=number], textarea { background: #1f1f1f; color: #dbdbdb; border: 1px solid #4a4a4a; border-radius: 6px; height: 36px; padding: 0 10px; font: inherit; }
      select { min-width: 120px; }
      select:focus, input:focus, textarea:focus { outline: none; border-color: #2962FF; }
      textarea { width: 100%; height: 96px; padding: 8px 10px; resize: vertical; border-width: 2px; }
      input[type=checkbox] { width: 18px; height: 18px; accent-color: #2962FF; margin: 0; }
      .sw { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 8px; border: 1px solid #4a4a4a; border-radius: 6px; cursor: pointer; }
      .sw i { width: 22px; height: 22px; border-radius: 3px; display: block; background-image: linear-gradient(45deg, #2e2e2e 25%, transparent 25%, transparent 75%, #2e2e2e 75%), linear-gradient(45deg, #2e2e2e 25%, transparent 25%, transparent 75%, #2e2e2e 75%); background-size: 8px 8px; background-position: 0 0, 4px 4px; position: relative; overflow: hidden; }
      .sw i b { position: absolute; inset: 0; }
      .sw .ln { width: 26px; border-top: 2px solid #dbdbdb; }
      .tbtn { width: 36px; height: 36px; border: 1px solid #4a4a4a; border-radius: 6px; font-weight: 700; }
      .tbtn.on { background: #2e2e2e; border-color: #dbdbdb; }
      .df { display: flex; align-items: center; gap: 10px; padding: 14px 18px 16px; }
      .df .sp { flex: 1; }
      .btn2 { height: 36px; padding: 0 14px; border: 1px solid #dbdbdb; border-radius: 8px; font-weight: 600; }
      .btn2.pri { background: #fff; color: #141414; border-color: #fff; }
      .btn2.pri:hover { background: #ededed; }
      .coord { display: grid; grid-template-columns: 34px 1fr 1fr; gap: 8px; align-items: center; margin-bottom: 8px; }
      .coord input { width: 100%; }
      .vis { display: grid; grid-template-columns: 22px 80px 58px 10px 58px; gap: 8px; align-items: center; min-height: 40px; }
      .vis input[type=number] { width: 58px; padding: 0 6px; }
      .ep { display: inline-flex; border: 1px solid #4a4a4a; border-radius: 6px; }
      .fibgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; margin: 8px 0 6px; }
      .lv { display: flex; align-items: center; gap: 6px; }
      .lv input[type=text] { width: 76px; height: 32px; }
      .lv .sw { height: 32px; padding: 0 5px; }
      .lv.off input[type=text] { color: #6b6b6b; }
      .ddb { height: 36px; padding: 0 10px; border: 1px solid #4a4a4a; border-radius: 6px; justify-content: space-between; gap: 8px; min-width: 60px; }
      .ddb .car { color: #8c8c8c; font-size: 11px; }
      .mi { display: flex; align-items: center; gap: 10px; height: 32px; padding: 0 14px; cursor: pointer; font-size: 14px; }
      .mi:hover { background: #2e2e2e; }
      .atoast { position: fixed; right: 64px; top: 64px; display: flex; flex-direction: column; gap: 8px; z-index: 5; font: 13px -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif; color: #dbdbdb; }
      .toast { width: 300px; background: #1f1f1f; border: 1px solid #2e2e2e; border-left: 3px solid #2962FF; border-radius: 6px; padding: 10px 12px; box-shadow: 0 6px 24px rgba(0,0,0,.5); }
      .toast .th { display: flex; align-items: center; gap: 8px; } .toast .th .sp { flex: 1; } .toast .th button { height: 22px; min-width: 22px; padding: 0; }
      .toast .tb { margin-top: 6px; font-size: 14px; color: #ededed; line-height: 1.35; white-space: pre-wrap; } .toast .tt { margin-top: 4px; font-size: 11px; color: #8c8c8c; }
      .cust { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 8px; padding-top: 8px; border-top: 1px solid #2e2e2e; }
      .cust i { width: 20px; height: 20px; border-radius: 3px; cursor: pointer; border: 1px solid rgba(255,255,255,.08); display: block; }
      .cust button { height: 22px; min-width: 22px; padding: 0; font-size: 18px; line-height: 1; color: #a3a3a3; }
      .pick { display: flex; flex-direction: column; gap: 8px; width: 236px; }
      .pick .top { display: flex; align-items: center; gap: 8px; }
      .pick .prev { width: 30px; height: 30px; border-radius: 4px; flex: none; }
      .pick input[type=text] { width: 110px; height: 30px; }
      .pick .area { display: flex; gap: 8px; }
      .pick .sv { position: relative; width: 200px; height: 180px; border-radius: 3px; cursor: crosshair; touch-action: none; }
      .pick .hue { position: relative; width: 16px; height: 180px; border-radius: 3px; background: linear-gradient(to bottom, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00); cursor: ns-resize; touch-action: none; }
      .pick .dot { position: absolute; width: 12px; height: 12px; margin: -6px 0 0 -6px; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 2px rgba(0,0,0,.6); pointer-events: none; }
      .pick .bar { position: absolute; left: -3px; right: -3px; height: 6px; margin-top: -3px; border: 2px solid #fff; border-radius: 3px; box-shadow: 0 0 2px rgba(0,0,0,.6); pointer-events: none; }
    </style>
    <div class="atoast" id="atoast"></div>
    <div class="bar" id="bar"><span class="grip" title="Drag">${SVG('<circle cx="9" cy="7" r="1"/><circle cx="15" cy="7" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="17" r="1"/><circle cx="15" cy="17" r="1"/>', 14)}</span>${DR_LIVE.map(t => `<button data-t="${t}" title="${DRAW_TOOLS[t].name} (Wick, unlimited)">${SVG(DRAW_ICONS[t])}</button>`).join('')}<span style="width:1px;height:22px;background:#2e2e2e;margin:0 3px"></span><button id="bUndo" title="Undo (Ctrl+Z)" disabled>${SVG('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-4"/>')}</button><button id="bRedo" title="Redo (Ctrl+Y)" disabled>${SVG('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h4"/>')}</button><span style="width:1px;height:22px;background:#2e2e2e;margin:0 3px"></span><button id="bMag" title="Magnet">${SVG(UI_ICONS.magnet)}</button><button id="bMagM" class="mcar" title="Magnet mode">${SVG('<path d="M8 10l4 4 4-4"/>')}</button><button id="bHide" title="Hide all Wick drawings">${SVG(UI_ICONS.eye)}</button><button id="bDel" title="Remove Wick drawings">${SVG(UI_ICONS.trash)}</button></div>
    <div class="ftb" id="ftb" hidden>
      <span class="grip" id="fGrip" title="Drag">${SVG('<circle cx="9" cy="7" r="1"/><circle cx="15" cy="7" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="17" r="1"/><circle cx="15" cy="17" r="1"/>', 14)}</span>
      <button id="fTpl" title="Template">${SVG(UI_ICONS.tpl)}</button>
      <button id="fLine" title="Line tool colors">${SVG(UI_ICONS.pen)}<span class="cbar" id="fLineBar"></span></button>
      <button id="fText" title="Text color" data-pos="1">${SVG(UI_ICONS.text)}<span class="cbar" id="fTextBar"></span></button>
      <button id="fFill" title="Background color">${SVG(UI_ICONS.fill)}<span class="cbar" id="fFillBar"></span></button>
      <button id="fFill2" title="Stop background">${SVG(UI_ICONS.fill)}<span class="cbar" id="fFill2Bar"></span></button>
      <button id="fTextB" title="Text color">${SVG(UI_ICONS.text)}<span class="cbar" id="fTextBBar"></span></button>
      <button id="fW" title="Line width"><span class="wtxt" id="fWTxt">— 1px</span></button>
      <button id="fDash" title="Line style"><span class="wtxt" id="fDashTxt">——</span></button>
      <button id="fSet" title="Settings">${SVG(UI_ICONS.gear)}</button>
      <button id="fAlert" title="Add alert">${SVG(UI_ICONS.alarm)}</button>
      <button id="fLock" title="Lock">${SVG(UI_ICONS.unlock)}</button>
      <button id="fDel" title="Remove">${SVG(UI_ICONS.trash)}</button>
      <button id="fMore" title="More">${SVG(UI_ICONS.more)}</button>
    </div>
    <div class="pop" id="pop" hidden></div>
    <div class="dlg" id="dlg" hidden></div>`;
    document.body.appendChild(hostEl);
    const $s = q => sr.querySelector(q);
    DR.ui = { hostEl, sr, $: $s };
    sr.querySelectorAll('#bar button[data-t]').forEach(b => b.onclick = () => drSetTool(DR.tool === b.dataset.t ? null : b.dataset.t));
    $s('#bHide').onclick = () => drHideAll(!S.draw.hideAll);
    $s('#bUndo').onclick = () => { if (drUndo()) drKick(); drUndoBtns(); };
    $s('#bRedo').onclick = () => { if (drRedo()) drKick(); drUndoBtns(); };
    $s('#bMag').onclick = () => drSetMagnet(!drMagnetOn());
    $s('#bMagM').onclick = e => {
      const on = drMagnetOn(), m = drMagnetMode(), row = (mode, name, icon) => [`<span style="display:inline-flex;width:18px;margin-right:8px">${on && m === mode ? SVG(UI_ICONS.check) : ''}</span><span style="display:inline-flex;margin-right:8px">${SVG(icon)}</span>${name}`, () => drSetMagnet(true, mode)];
      drMenu(e.currentTarget, [row('weak', 'Weak Magnet', UI_ICONS.magnet), row('strong', 'Strong Magnet', UI_ICONS.magnetStrong)]);
    };
    $s('#bDel').onclick = e => {
      const sym = drSym(), here = drVisible().length, all = Object.keys(DR.items).length;
      drMenu(e.currentTarget, [
        [`Remove Wick drawings on ${sym || 'this chart'} (${here})`, () => here && drConfirm(e.target, `Remove ${here} drawing${here === 1 ? '' : 's'} on ${sym}?`, () => drRemoveSym(sym))],
        [`Remove all Wick drawings (${all})`, () => all && drConfirm(e.target, `Remove all ${all} Wick drawings on every symbol?`, () => drRemoveAll())]
      ]);
    };
    const dragBy = (grip, el, done) => grip.addEventListener('pointerdown', e => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
      const mv = ev => { el.style.left = Math.max(0, ev.clientX - ox) + 'px'; el.style.top = Math.max(0, ev.clientY - oy) + 'px'; el.style.transform = 'none'; };
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); done && done(); };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
    dragBy($s('#bar .grip'), $s('#bar'), () => { S.draw.barPos = [parseInt($s('#bar').style.left), parseInt($s('#bar').style.top)]; save(null); });
    dragBy($s('#fGrip'), $s('#ftb'), () => { DR.ftbMoved = [parseInt($s('#ftb').style.left), parseInt($s('#ftb').style.top)]; });
    const sel = () => DR.items[DR.sel];
    const edit = fn => { const d = sel(); if (!d) return; fn(d); drRemember(d); drCommit(d); drBarSync(true); };
    // Fib: the pen colors every level (TradingView's "Line tool colors")
    $s('#fLine').onclick = e => drColorPop(e.currentTarget, () => [sel().color, sel().type === 'hl' ? (sel().alpha ?? .2) : (sel().lineA ?? 1)], (c, a) => edit(d => { d.color = c; if (d.type === 'hl') d.alpha = a; else d.lineA = a; if (IS_FIB(d.type)) (d.levels || []).forEach(l => { l.c = c; }); }));
    $s('#fFill').onclick = e => IS_POS(sel().type)
      ? drColorPop(e.currentTarget, () => [sel().targetColor || '#089981', sel().targetA ?? .2], (c, a) => edit(d => { d.targetColor = c; d.targetA = a; }))
      : drColorPop(e.currentTarget, () => [sel().fill || sel().color, sel().fillA ?? .2], (c, a) => edit(d => { d.fill = c; d.fillA = a; d.bg = true; }));
    $s('#fFill2').onclick = e => drColorPop(e.currentTarget, () => [sel().stopColor || '#F23645', sel().stopA ?? .2], (c, a) => edit(d => { d.stopColor = c; d.stopA = a; }));
    const textPop = e => drColorPop(e.currentTarget, () => [sel().textColor || sel().color, sel().textA ?? 1], (c, a) => edit(d => { d.textColor = c; d.textA = a; if (!d.text && DR_TABS(d.type).some(t => t[0] === 'text') && d.type !== 'prange') { drSettings('text'); } }));
    $s('#fText').onclick = textPop; $s('#fTextB').onclick = textPop;
    $s('#fW').onclick = e => drMenu(e.currentTarget, sel().type === 'hl' ? HL_WIDTHS.map(w => [`${w}px`, () => edit(d => { d.width = w; })]) : [1, 2, 3, 4].map(w => [`<span style="display:inline-block;width:30px;border-top:${w}px solid #dbdbdb;margin-right:10px;vertical-align:middle"></span>${w}px`, () => edit(d => { d.width = w; })]));
    $s('#fDash').onclick = e => drMenu(e.currentTarget, [['solid', 'Line'], ['dashed', 'Dashed line'], ['dotted', 'Dotted line']].map(([v, n]) => [`<span style="display:inline-block;width:30px;border-top:2px ${v} #dbdbdb;margin-right:10px;vertical-align:middle"></span>${n}`, () => edit(d => { d.dash = v; })]));
    $s('#fSet').onclick = () => drSettings();
    $s('#fAlert').onclick = e => {
      const d = sel(); if (!d) return;
      if (d.alert && d.alert.on) drMenu(e.currentTarget, [['Edit alert', drAlertDlg], ['Remove alert', () => { d.alert = { ...d.alert, on: false, removed: true }; drCommit(d); drBarSync(true); }]]);
      else drAlertDlg();
    };
    $s('#fLock').onclick = () => edit(d => { d.locked = !d.locked; });
    $s('#fDel').onclick = () => { if (DR.sel) drDelete(DR.sel); };
    $s('#fTpl').onclick = e => drTemplateMenu(e.currentTarget, sel(), st => edit(d => drApplyTpl(d, st)));
    $s('#fMore').onclick = e => {
      const d = sel(); if (!d) return;
      drMenu(e.currentTarget, [
        // (the copy doesn't get the alert, like TradingView: one drawing = one alert, no double alarms)
        ['Clone', () => { const c2 = JSON.parse(JSON.stringify(d)); c2.id = drNewId(); c2.z = Date.now(); c2.locked = false; delete c2.alert; const c = drCtx(); if (c) c2.pts = c2.pts.map(q => ({ t: q.t + c.step * 3, p: q.p })); drCommit(c2); DR.sel = c2.id; drKick(); }],
        ['Bring to front', () => edit(x => { x.z = Date.now(); })],
        ['Send to back', () => edit(x => { x.z = Math.min(...Object.values(DR.items).map(i => i.z || 0)) - 1; })],
        '-',
        ['Hide', () => { edit(x => { x.hidden = true; }); DR.sel = null; drKick(); }],
        [d.locked ? 'Unlock' : 'Lock', () => edit(x => { x.locked = !x.locked; })],
        ['Remove', () => drDelete(d.id)]
      ]);
    };
    // clicks outside a popup close it
    window.addEventListener('pointerdown', e => { if (!e.composedPath().includes(hostEl)) { $s('#pop').hidden = true; } }, true);
  }
  // a small "are you sure" under a button (Undo brings them back)
  function drConfirm(anchor, text, yes) {
    const a = DR.ui.$('#bDel');
    const pop = drPopAt(a, `<div style="max-width:240px;font-size:13px;line-height:1.4">${text}<div style="font-size:12px;color:#8c8c8c;margin-top:4px">Undo (Ctrl+Z) brings them back.</div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button class="btn2" id="cNo">Cancel</button><button class="btn2 pri" id="cYes">Remove</button></div></div>`);
    pop.querySelector('#cNo').onclick = () => { pop.hidden = true; };
    pop.querySelector('#cYes').onclick = () => { pop.hidden = true; yes(); };
  }
  function drPopAt(anchor, html) {
    const pop = DR.ui.$('#pop');
    pop.innerHTML = html; pop.hidden = false;
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.min(window.innerWidth - pop.offsetWidth - 6, r.left) + 'px';
    pop.style.top = (r.bottom + 6 + pop.offsetHeight > window.innerHeight ? r.top - pop.offsetHeight - 6 : r.bottom + 6) + 'px';
    return pop;
  }
  function drMenu(anchor, items) {
    const pop = drPopAt(anchor, `<div class="menu">${items.map((it, i) => it === '-' ? '<div class="sep"></div>' : `<button data-i="${i}">${it[0]}</button>`).join('')}</div>`);
    pop.querySelectorAll('button[data-i]').forEach(b => b.onclick = () => { pop.hidden = true; items[+b.dataset.i][1](); });
  }
  // TradingView's color picker: palette, custom color and opacity
  function drColorPop(anchor, get, set) {
    if (!DR.items[DR.sel] && !anchor.closest) return;
    let [col, a] = get(); col = (col || '#2962FF').toUpperCase();
    let alpha = a ?? 1;
    const palette = () => {
      const cust = (S.draw.customColors || []).slice(-20);
      const pop = drPopAt(anchor, `<div class="pal">${PALETTE.flat().map(h => `<i data-c="${h}" style="background:${h}" class="${h === col ? 'on' : ''}"></i>`).join('')}</div>
        <div class="cust">${cust.map(h => `<i data-c="${h}" style="background:${h}" title="${h}"></i>`).join('')}<button id="pcAdd" title="Add custom color">+</button></div>
        <div style="font-size:12px;color:#9598a1;margin-top:8px">Opacity</div>
        <div class="pal-row" style="margin-top:4px"><input type="range" id="pcA" min="0" max="100" value="${Math.round(alpha * 100)}"><span id="pcAv" style="width:44px;text-align:center;border:1px solid #4a4a4a;border-radius:4px;padding:2px 0">${Math.round(alpha * 100)}%</span></div>`);
      const apply = () => set(col, alpha);
      pop.querySelectorAll('.pal i, .cust i').forEach(i => i.onclick = () => { col = i.dataset.c; pop.querySelectorAll('.pal i').forEach(x => x.classList.toggle('on', x === i)); apply(); });
      pop.querySelector('#pcA').oninput = e => { alpha = +e.target.value / 100; pop.querySelector('#pcAv').textContent = e.target.value + '%'; apply(); };
      pop.querySelector('#pcAdd').onclick = picker;
    };
    // TradingView's "+": hex box, saturation / brightness square and hue strip, then Add
    const picker = () => {
      let [h, sat, val] = hexHsv(/^#[0-9a-f]{6}$/i.test(col) ? col : '#2962FF');
      const pop = drPopAt(anchor, `<div class="pick"><div class="top"><span class="prev" id="pkPrev"></span><input type="text" id="pkHex" maxlength="7"><span style="flex:1"></span><button class="btn2" id="pkAdd" style="height:30px">Add</button></div>
        <div class="area"><div class="sv" id="pkSv"><span class="dot" id="pkDot"></span></div><div class="hue" id="pkHue"><span class="bar" id="pkBar"></span></div></div></div>`);
      const $p = q => pop.querySelector(q);
      const draw = (fromHex) => {
        const hex = hsvHex(h, sat, val);
        $p('#pkSv').style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hsvHex(h, 1, 1)})`;
        $p('#pkDot').style.left = sat * 100 + '%'; $p('#pkDot').style.top = (1 - val) * 100 + '%';
        $p('#pkBar').style.top = h / 360 * 100 + '%';
        $p('#pkPrev').style.background = hex;
        if (!fromHex) $p('#pkHex').value = hex.toLowerCase();
      };
      const drag = (el, fn) => el.addEventListener('pointerdown', e => {
        e.preventDefault(); el.setPointerCapture(e.pointerId);
        const mv = ev => { const r = el.getBoundingClientRect(); fn(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))); draw(); };
        mv(e); el.onpointermove = mv; el.onpointerup = () => { el.onpointermove = null; };
      });
      drag($p('#pkSv'), (x, y) => { sat = x; val = 1 - y; });
      drag($p('#pkHue'), (x, y) => { h = Math.min(359.9, y * 360); });
      $p('#pkHex').oninput = e => { const v = e.target.value.trim(); const m = /^#?([0-9a-f]{6})$/i.exec(v); if (m) { [h, sat, val] = hexHsv('#' + m[1]); draw(true); } };
      $p('#pkHex').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') $p('#pkAdd').click(); };
      $p('#pkHex').__tvwpKey = e => { if (e.key === 'Enter') $p('#pkAdd').click(); };
      $p('#pkAdd').onclick = () => {
        col = hsvHex(h, sat, val).toUpperCase();
        S.draw.customColors = [...(S.draw.customColors || []).filter(x => x !== col), col].slice(-20); save('draw');
        set(col, alpha); palette();
      };
      draw();
    };
    palette();
  }
  function hexHsv(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dd = mx - mn;
    let h = 0;
    if (dd) h = mx === r ? ((g - b) / dd) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
    return [(h * 60 + 360) % 360, mx ? dd / mx : 0, mx];
  }
  function hsvHex(h, s2, v) {
    const f = k => { const kk = (k + h / 60) % 6; return v - v * s2 * Math.max(0, Math.min(kk, 4 - kk, 1)); };
    return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  /* Your TradingView drawing templates, copied into Wick's (read-only on TradingView: nothing there is changed or
     removed). Uses the same addresses TradingView's own template menu reads from. TradingView's setting names are turned
     into Wick's. Copies are marked tv:true and kept in step on later copies; your own Wick templates are never replaced. */
  const TV_TPL_TOOLS = { trend: 'LineToolTrendLine', rect: 'LineToolRectangle', curve: 'LineToolBezierQuadro', hray: 'LineToolHorzRay', vline: 'LineToolVertLine',
    hl: 'LineToolHighlighter', long: 'LineToolRiskRewardLong', short: 'LineToolRiskRewardShort', prange: 'LineToolPriceRange', fibext: 'LineToolTrendBasedFibExtension' };
  const TV_DASH = { 0: 'solid', 1: 'dotted', 2: 'dashed', 3: 'dashed', 4: 'dashed' };
  // TradingView's vertical text value is the side the text box hangs from: "bottom" shows as Top, "top" shows as Bottom
  const TV_VALIGN = { bottom: 'top', middle: 'middle', top: 'bottom' };
  const TV_POS_IB = { tpPriceOffset: 'tpPrice', tpPercentOffset: 'tpPct', tpTickOffset: 'tpTicks', tpAmount: 'tpAmt', tpPL: 'tpPL', openClosePL: 'openPL', qty: 'qty',
    riskRewardRatio: 'rr', slPriceOffset: 'slPrice', slPercentOffset: 'slPct', slTickOffset: 'slTicks', slAmount: 'slAmt', slPL: 'slPL' };
  function tvCol(v) {
    const p = parseColor(v); if (!p) return null;
    return ['#' + p.slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('').toUpperCase(), Math.round(p[3] * 10000) / 10000];
  }
  function tvTplToWick(type, P) {
    const o = {}, has = k => P[k] !== undefined && P[k] !== null;
    const col = (src, ck, ak) => { const c = has(src) && tvCol(P[src]); if (c) { o[ck] = c[0]; if (ak) o[ak] = c[1]; } };
    col(has('linecolor') ? 'linecolor' : 'color', 'color', type === 'hl' ? 'alpha' : 'lineA');
    if (has('linewidth')) o.width = +P.linewidth;
    if (has('linestyle')) o.dash = TV_DASH[P.linestyle] || 'solid';
    if (has('extendLeft')) o.extL = !!P.extendLeft;
    if (has('extendRight')) o.extR = !!P.extendRight;
    if (has('leftEnd')) o.leftEnd = P.leftEnd === 1 ? 'arrow' : 'normal';
    if (has('rightEnd')) o.rightEnd = P.rightEnd === 1 ? 'arrow' : 'normal';
    if (has('fillBackground')) o.bg = !!P.fillBackground;
    col('backgroundColor', 'fill', 'fillA');
    col(has('textcolor') ? 'textcolor' : 'textColor', 'textColor', 'textA');
    if (has('fontsize') || has('fontSize')) o.fontSize = +(P.fontsize ?? P.fontSize);
    if (has('bold')) o.bold = !!P.bold;
    if (has('italic')) o.italic = !!P.italic;
    if (has('horzLabelsAlign')) o.textH = P.horzLabelsAlign;
    if (has('vertLabelsAlign')) o.textV = TV_VALIGN[P.vertLabelsAlign] || 'middle';
    if (has('text')) o.text = String(P.text);
    if (P.middleLine) {
      const m = P.middleLine; o.mid = !!m.showLine;
      const c = tvCol(m.lineColor); if (c) { o.midColor = c[0]; o.midA = c[1]; }
      if (m.lineWidth != null) o.midWidth = +m.lineWidth;
      if (m.lineStyle != null) o.midDash = TV_DASH[m.lineStyle] || 'dashed';
    }
    if (type === 'rect') o.border = true;
    if (type === 'trend') {
      if (has('showMiddlePoint')) o.midPoint = !!P.showMiddlePoint;
      if (has('showPriceLabels')) o.priceLabels = !!P.showPriceLabels;
      if (has('alwaysShowStats')) o.statsAlways = !!P.alwaysShowStats;
      const anyStat = ['showPriceRange', 'showPercentPriceRange', 'showPipsPriceRange', 'showBarsRange', 'showDateTimeRange', 'showDistance', 'showAngle'].some(k => P[k]);
      if (has('showPriceRange')) o.stats = anyStat ? 'values' : 'hidden';
    }
    if (type === 'hray' && has('showPrice')) o.priceLabel = !!P.showPrice;
    if (type === 'vline' && has('showTime')) o.timeLabel = !!P.showTime;
    if (IS_POS(type)) {
      col('stopBackground', 'stopColor', 'stopA'); col('profitBackground', 'targetColor', 'targetA');
      if (has('compact')) o.compact = !!P.compact;
      if (has('showPriceLabels')) o.priceLabels = !!P.showPriceLabels;
      if (has('alwaysShowStats')) o.statsAlways = !!P.alwaysShowStats;
      if (has('accountSize')) o.acct = +P.accountSize;
      if (has('lotSize')) o.lot = +P.lotSize;
      if (has('risk')) o.risk = +P.risk;
      if (has('riskDisplayMode')) o.riskUnit = P.riskDisplayMode === 'money' ? '$' : '%';
      if (has('leverage')) o.leverage = +P.leverage;
      if (has('qtyPrecision')) o.qtyPrec = P.qtyPrecision;
      if (P.infoBlocks) { const st = statsOn(POS_STATS); for (const [k, w] of Object.entries(TV_POS_IB)) if (P.infoBlocks[k]) st[w] = !!P.infoBlocks[k].visible; o.posStats = st; }
      if (+P.profitLevel > 0) o.tpTicks = +P.profitLevel;   // TradingView's target / stop distance, in ticks
      if (+P.stopLevel > 0) o.slTicks = +P.stopLevel;
    }
    return o;
  }
  // put a template on a drawing (positions also take its target / stop distance, like TradingView)
  function drApplyTpl(d, st) {
    const { tpTicks, slTicks, ...rest } = st || {};
    Object.assign(d, rest);
    if (IS_POS(d.type) && d.pts && d.pts.length >= 3 && (tpTicks > 0 || slTicks > 0)) {
      const tk = drSpec().tick || 0.25, up = d.type === 'long' ? 1 : -1, e = d.pts[0].p;
      if (tpTicks > 0) d.pts[1] = { ...d.pts[1], p: drRound(e + up * tpTicks * tk, tk) };
      if (slTicks > 0) d.pts[2] = { ...d.pts[2], p: drRound(e - up * slTicks * tk, tk) };
    }
  }
  const tvTplHere = () => !WICK_HOME && (location.hostname === 'www.tradingview.com' || /^[a-z]{2}\.tradingview\.com$/.test(location.hostname));
  async function drImportTvTemplates() {
    if (!tvTplHere()) return { err: 'Open TradingView (Chrome or the TradingView app) to copy your templates.' };
    const res = { added: 0, updated: 0, removed: 0, kept: [], per: {}, ok: 0 };
    S.draw.templates = S.draw.templates || {};
    for (const [type, tool] of Object.entries(TV_TPL_TOOLS)) {
      let names;
      try { const r = await fetch(`/drawing-templates/${tool}/`, { credentials: 'same-origin' }); if (!r.ok) continue; names = await r.json(); } catch (e) { continue; }
      if (!Array.isArray(names)) continue;
      res.ok++;
      let list = (S.draw.templates[type] || []).slice();
      const seen = new Set();
      for (const n of names) {
        try {
          const r = await fetch(`/drawing-template/${tool}/?templateName=${encodeURIComponent(n)}`, { credentials: 'same-origin' });
          if (!r.ok) continue;
          const j = await r.json(), P = typeof j.content === 'string' ? JSON.parse(j.content) : j.content;
          if (!P || typeof P !== 'object') continue;
          seen.add(n);
          const tpl = { name: n, style: tvTplToWick(type, P), tv: true }, i = list.findIndex(t => t.name === n);
          if (i >= 0 && !list[i].tv) { res.kept.push(n); continue; }   // a Wick template you made with that name stays
          if (i >= 0) { if (JSON.stringify(list[i]) !== JSON.stringify(tpl)) res.updated++; list[i] = tpl; } else { list.push(tpl); res.added++; }
          res.per[type] = (res.per[type] || 0) + 1;
        } catch (e) {}
      }
      // a copy whose TradingView template you deleted goes too (only copies, never your own Wick templates)
      const before = list.length; list = list.filter(t => !t.tv || seen.has(t.name)); res.removed += before - list.length;
      if (list.length) S.draw.templates[type] = list; else delete S.draw.templates[type];
    }
    if (!res.ok) return { err: "Couldn't reach your TradingView templates (signed out?)." };
    S.draw.tvTplAt = Date.now(); save('draw');
    return res;
  }
  DR.importTv = drImportTvTemplates; DR.tplToWick = tvTplToWick; DR.applyTpl = drApplyTpl;   // tests
  // copied by themselves when a chart opens (at most every 6 hours), and from the Drawings page any time
  setTimeout(() => { if (drOn() && tvTplHere() && Date.now() - (S.draw.tvTplAt || 0) > 6 * 3600e3) drImportTvTemplates().catch(() => {}); }, 9000);
  // Wick's own templates (separate from TradingView's: yours there aren't touched)
  function drTemplateMenu(anchor, d, applyStyle) {
    if (!d) return;
    const list = ((S.draw.templates || {})[d.type]) || [];
    const items = [
      ['Save drawing template as…', () => {
        const pop = drPopAt(anchor, `<div style="display:flex;gap:6px;align-items:center"><input type="text" id="tName" placeholder="Template name" style="width:180px"><button class="btn2 pri" id="tSave">Save</button></div>`);
        const inp = pop.querySelector('#tName'); inp.focus();
        const go = () => { const n = inp.value.trim(); if (!n) return; S.draw.templates = S.draw.templates || {}; const arr = (S.draw.templates[d.type] = (S.draw.templates[d.type] || []).filter(t => t.name !== n)); arr.push({ name: n, style: { ...pickStyle(d), text: d.text || '' } }); save('draw'); pop.hidden = true; };
        pop.querySelector('#tSave').onclick = go; inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') go(); }; inp.__tvwpKey = e => { if (e.key === 'Enter') go(); };
      }],
      ['Apply default drawing template', () => applyStyle(drDefaults(d.type))]
    ];
    if (list.length) items.push('-');
    for (const t of list) items.push([t.name, () => applyStyle(JSON.parse(JSON.stringify(t.style)))]);
    if (list.length) items.push('-', ['Remove a template…', () => drMenu(anchor, list.map(t => [`Remove “${t.name}”`, () => { S.draw.templates[d.type] = list.filter(x => x !== t); save('draw'); }]))]);
    drMenu(anchor, items);
  }

  /* ---- Settings dialog (Style / Text / Coordinates / Visibility), like TradingView's ---- */
  function drSettings(tab) {
    const d0 = DR.items[DR.sel]; if (!d0 || !DR.ui) return;
    const orig = JSON.parse(JSON.stringify(d0));      // Cancel puts this back
    const dlg = DR.ui.$('#dlg'), $d = q => dlg.querySelector(q);
    const d = DR.items[DR.sel], TABS = DR_TABS(d.type);
    let cur = TABS.some(t => t[0] === tab) ? tab : TABS[0][0];
    const live = () => { d.upd = Date.now(); DR.items[d.id] = d; drKick(); };
    const sw = (key, aKey, defA = 1) => `<span class="sw" data-c="${key}" data-a="${aKey}" data-da="${defA}"><i><b style="background:${hexRgba(d[key] || d.color, d[aKey] ?? defA)}"></b></i></span>`;
    const lineSw = () => `<span class="sw" data-c="color" data-a="${d.type === 'hl' ? 'alpha' : 'lineA'}" data-da="${d.type === 'hl' ? .2 : 1}"><i><b style="background:${hexRgba(d.color, d.type === 'hl' ? (d.alpha ?? .2) : (d.lineA ?? 1))}"></b></i>${d.type === 'hl' ? '' : `<span class="ln" style="border-top-width:${Math.min(4, d.width || 1)}px;border-top-style:${d.dash || 'solid'}"></span>`}</span>`;
    const ext = () => `<select id="xExt"><option value="none">Don't extend</option><option value="left">Extend left</option><option value="right">Extend right</option><option value="both">Extend both</option></select>`;
    // TradingView's newer Extend control: a dropdown with "Extend lines left" / "Extend lines right" check boxes
    const extBtn = () => `<button class="ddb" id="xExtB">${d.extL && d.extR ? 'Extend both' : d.extL ? 'Extend left' : d.extR ? 'Extend right' : "Don't extend"}<span class="car">▾</span></button>`;
    const multiBtn = (id, list, key) => { const st = { ...statsOn(list), ...(d[key] || {}) }, on = list.filter(([k]) => st[k]).map(x => x[1]); return `<button class="ddb" id="${id}" style="min-width:170px;max-width:190px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${on.join(', ') || 'None'}</span><span class="car">▾</span></button>`; };
    const lwBtns = () => `<button class="ddb" id="xLW" title="Thickness"><span style="display:inline-block;width:34px;border-top:${Math.min(4, d.width || 1)}px solid #dbdbdb"></span></button><button class="ddb" id="xLS" title="Line style"><span style="display:inline-block;width:22px;border-top:2px ${d.dash || 'solid'} #dbdbdb"></span></button>`;
    const fsSel = () => `<select id="xFs" style="min-width:90px">${[8, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40].map(f => `<option value="${f}">${f}</option>`).join('')}</select>`;
    const styleTab = () => {
      const t = d.type;
      if (IS_POS(t)) return `
        <div class="row"><span class="lb">Lines</span>${lineSw()}</div>
        <div class="row"><span class="lb">Stop color</span>${sw('stopColor', 'stopA', .2)}</div>
        <div class="row"><span class="lb">Target color</span>${sw('targetColor', 'targetA', .2)}</div>
        <div class="row"><span class="lb">Text</span>${sw('textColor', 'textA', 1)}${fsSel()}</div>
        <div class="row"><label style="width:auto"><input type="checkbox" id="xPL" ${d.priceLabels !== false ? 'checked' : ''}> Price labels</label></div>
        <div class="sub">INFO</div>
        <div class="row"><span class="lb">Stats</span>${multiBtn('xPosStats', POS_STATS, 'posStats')}</div>
        <div class="row"><label style="width:auto"><input type="checkbox" id="xCompact" ${d.compact ? 'checked' : ''}> Compact stats mode</label></div>
        <div class="row"><label style="width:auto"><input type="checkbox" id="xSA" ${d.statsAlways ? 'checked' : ''}> Always show stats</label></div>`;
      if (t === 'prange') return `
        <div class="row"><span class="lb">Line</span>${lineSw()}</div>
        <div class="row"><label><input type="checkbox" id="xBg" ${d.bg !== false ? 'checked' : ''}> Background</label>${sw('fill', 'fillA', .2)}</div>
        <div class="row"><span class="lb">Extend</span>${extBtn()}</div>
        <div class="sub">INFO</div>
        <div class="row"><span class="lb">Stats</span>${multiBtn('xPrStats', PR_STATS, 'prStats')}</div>
        <div class="row"><span class="lb">Label</span>${sw('textColor', 'textA', 1)}${fsSel()}</div>
        <div class="row"><label><input type="checkbox" id="xLB" ${d.labelBg !== false ? 'checked' : ''}> Label background</label>${sw('labelColor', 'labelA', 1)}</div>`;
      if (IS_FIB(t)) {
        const same = (d.levels || []).every(l => l.c === (d.levels[0] || {}).c);
        return `
        <div class="row"><label><input type="checkbox" id="xTrend" ${d.trend !== false ? 'checked' : ''}> Trend line</label><span class="sw" data-c="trendColor" data-a="trendA" data-da="1"><i><b style="background:${hexRgba(d.trendColor || '#808080', d.trendA ?? 1)}"></b></i><span class="ln" style="border-top-width:${Math.min(4, d.trendWidth || 1)}px;border-top-style:${d.trendDash || 'dashed'}"></span></span></div>
        <div class="row"><span class="lb">Levels line</span>${lwBtns()}</div>
        <div class="row"><span class="lb">Extend</span>${extBtn()}</div>
        <div class="fibgrid">${(d.levels || []).map((l, i) => `<div class="lv${l.on ? '' : ' off'}"><input type="checkbox" data-lon="${i}" ${l.on ? 'checked' : ''}><input type="text" data-lval="${i}" value="${l.v}"><span class="sw" data-lc="${i}"><i><b style="background:${l.c}"></b></i></span></div>`).join('')}</div>
        <div class="row"><span class="lb">Use one color</span><span class="sw" id="xOneC" title="Color all levels"><i><b style="background:${same ? (d.levels[0] || {}).c : 'linear-gradient(135deg,#F23645 50%,#089981 50%)'}"></b></i></span></div>
        <div class="row"><label><input type="checkbox" id="xBg" ${d.bg ? 'checked' : ''}> Background</label><input type="range" id="xBgA" min="0" max="100" value="${Math.round((d.fillA ?? .2) * 100)}" style="flex:1;accent-color:#2962FF"><span id="xBgAv" style="width:36px">${Math.round((d.fillA ?? .2) * 100)}%</span></div>
        ${t === 'fib' ? `<div class="row"><label style="width:auto"><input type="checkbox" id="xRev" ${d.reverse ? 'checked' : ''}> Reverse</label></div>` : ''}
        <div class="row"><label style="width:auto"><input type="checkbox" id="xPrices" ${d.showPrices !== false ? 'checked' : ''}> Prices</label></div>
        <div class="row"><label><input type="checkbox" id="xLevels" ${d.showLevels !== 'none' ? 'checked' : ''}> Levels</label><select id="xLvMode"><option value="values">Values</option><option value="percent">Percents</option></select></div>
        <div class="row"><span class="lb">Labels</span><select id="xLH" style="min-width:90px"><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select><select id="xLV" style="min-width:90px"><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option></select></div>
        <div class="row"><span class="lb">Font size</span>${fsSel()}</div>
        <div class="row" style="opacity:.45"><label style="width:auto"><input type="checkbox" disabled> Fib levels based on log scale</label></div>`;
      }
      if (t === 'rect') return `
        <div class="row"><span class="lb">Extend</span>${ext()}</div>
        <div class="row"><label><input type="checkbox" id="xBorder" ${d.border !== false ? 'checked' : ''}> Border</label>${lineSw()}</div>
        <div class="row"><label><input type="checkbox" id="xMid" ${d.mid ? 'checked' : ''}> Middle line</label><span class="sw" data-c="midColor" data-a="midA" data-da="1" id="xMidSw"><i><b style="background:${hexRgba(d.midColor || d.color, d.midA ?? 1)}"></b></i><span class="ln" style="border-top-style:${d.midDash || 'dashed'}"></span></span></div>
        <div class="row"><label><input type="checkbox" id="xBg" ${d.bg !== false ? 'checked' : ''}> Background</label>${sw('fill', 'fillA', .2)}</div>`;
      if (t === 'trend') return `
        <div class="row"><span class="lb">Line</span>${lineSw()}<span class="ep"><button id="xLE" title="Left end">${d.leftEnd === 'arrow' ? '←—' : '○—'}</button></span><span class="ep"><button id="xRE" title="Right end">${d.rightEnd === 'arrow' ? '—→' : '—○'}</button></span></div>
        <div class="row"><span class="lb">Extend</span>${ext()}</div>
        <div class="row"><label style="width:auto"><input type="checkbox" id="xMP" ${d.midPoint ? 'checked' : ''}> Middle point</label></div>
        <div class="row"><label style="width:auto"><input type="checkbox" id="xPL" ${d.priceLabels ? 'checked' : ''}> Price labels</label></div>
        <div class="sub">INFO</div>
        <div class="row"><span class="lb">Stats</span><select id="xStats"><option value="hidden">Hidden</option><option value="compact">Compact</option><option value="values">Values</option></select></div>
        <div class="row"><span class="lb">Stats position</span><select id="xStatsPos"><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></div>
        <div class="row"><label style="width:auto"><input type="checkbox" id="xSA" ${d.statsAlways ? 'checked' : ''}> Always show stats</label></div>`;
      if (t === 'curve') return `
        <div class="row"><span class="lb">Line</span>${lineSw()}<span class="ep"><button id="xLE">${d.leftEnd === 'arrow' ? '←—' : '○—'}</button></span><span class="ep"><button id="xRE">${d.rightEnd === 'arrow' ? '—→' : '—○'}</button></span></div>
        <div class="row"><span class="lb">Extend</span>${ext()}</div>
        <div class="row"><label><input type="checkbox" id="xBg" ${d.bg ? 'checked' : ''}> Background</label>${sw('fill', 'fillA', .2)}</div>`;
      if (t === 'hl') return `<div class="row"><span class="lb">Line</span>${lineSw()}</div><div class="row"><span class="lb">Thickness</span><select id="xHW">${HL_WIDTHS.map(w => `<option value="${w}">${w}px</option>`).join('')}</select></div>`;
      return `<div class="row"><span class="lb">Line</span>${lineSw()}</div>` +
        (t === 'vline' ? `<div class="row"><label style="width:auto"><input type="checkbox" id="xExtL" ${d.extendLine !== false ? 'checked' : ''}> Extend</label></div>` : '') +
        (t === 'hray' || t === 'cross' ? `<div class="row"><label style="width:auto"><input type="checkbox" id="xPrice" ${d.priceLabel !== false ? 'checked' : ''}> Price label</label></div>` : '') +
        (t === 'vline' || t === 'cross' ? `<div class="row"><label style="width:auto"><input type="checkbox" id="xTime" ${d.timeLabel !== false ? 'checked' : ''}> Time label</label></div>` : '');
    };
    const textTab = () => d.type === 'hl' ? '<div class="row" style="color:#8c8c8c">The highlighter has no text.</div>' : d.type === 'prange' ? `
      <div class="row" style="gap:8px">${sw('ctColor', 'ctA', 1)}<select id="xCs" style="min-width:90px">${[8, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40].map(f => `<option value="${f}">${f}</option>`).join('')}</select><button class="tbtn ${d.ctBold ? 'on' : ''}" id="xCB">B</button><button class="tbtn ${d.ctItalic ? 'on' : ''}" id="xCI" style="font-style:italic;font-weight:400">I</button></div>
      <textarea id="xTxt" placeholder="Add text"></textarea>` : `
      <div class="row" style="gap:8px">${sw('textColor', 'textA', 1)}<select id="xFs" style="min-width:90px">${[8, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40].map(f => `<option value="${f}">${f}</option>`).join('')}</select><button class="tbtn ${d.bold ? 'on' : ''}" id="xB">B</button><button class="tbtn ${d.italic ? 'on' : ''}" id="xI" style="font-style:italic;font-weight:400">I</button></div>
      <textarea id="xTxt" placeholder="Add text"></textarea>
      <div class="row"><span class="lb">Text alignment</span><select id="xTV">${d.type === 'rect' ? (d.textV === 'inside' ? '<option value="inside">Inside top</option>' : '') + '<option value="top">Top</option><option value="middle">Inside</option><option value="bottom">Bottom</option>' : '<option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option>'}</select><select id="xTH"><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></div>
      ${d.type === 'vline' ? '<div class="row"><span class="lb">Text orientation</span><select id="xTO"><option value="vertical">Vertical</option><option value="horizontal">Horizontal</option></select></div>' : ''}`;
    const coordTab = () => d.pts.slice(0, d.type === 'hl' ? 0 : 3).map((q, i) => {
      const dt = new Date(q.t * 1000), loc = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      return `<div class="coord"><span>#${i + 1}</span><input type="text" data-cp="${i}" value="${drFmt(q.p).replace(/,/g, '')}" title="Price"><input type="datetime-local" data-ct="${i}" value="${loc}" title="Time" style="color-scheme:dark;background:#1f1f1f;color:#dbdbdb;border:1px solid #4a4a4a;border-radius:6px;height:36px;padding:0 6px"></div>`;
    }).join('') || '<div class="row" style="color:#8c8c8c">Move the highlighter on the chart.</div>';
    const spec = drSpec();
    const inputsTab = () => `
      <div class="row"><span class="lb">Account size</span><input type="number" id="xAcct" step="any" value="${d.acct ?? 50000}" style="width:110px"><select style="min-width:80px" disabled><option>USD</option></select></div>
      <div class="row"><span class="lb">Lot size</span><input type="number" id="xLot" step="any" value="${d.lot ?? 1}" style="width:110px"></div>
      <div class="row"><span class="lb">Risk</span><input type="number" id="xRisk" step="any" value="${d.risk ?? 1}" style="width:110px"><select id="xRU" style="min-width:80px"><option value="$">USD</option><option value="%">%</option></select></div>
      <div class="row"><span class="lb">Entry price</span><input type="text" id="xEP" style="width:110px"></div>
      <div class="row"><span class="lb">Leverage</span><input type="number" id="xLev" step="any" value="${d.leverage ?? 10000}" style="width:110px"></div>
      <div class="sub">PROFIT LEVEL</div>
      <div class="row"><span class="lb">Ticks</span><input type="number" id="xTT" step="1" style="width:110px"></div>
      <div class="row"><span class="lb">Price</span><input type="text" id="xTP" style="width:110px"></div>
      <div class="sub">STOP LEVEL</div>
      <div class="row"><span class="lb">Ticks</span><input type="number" id="xST" step="1" style="width:110px"></div>
      <div class="row"><span class="lb">Price</span><input type="text" id="xSP" style="width:110px"></div>
      <div class="row"><span class="lb">QTY precision</span><select id="xQP" style="min-width:110px"><option value="default">Default</option>${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => `<option value="${n}">${n}</option>`).join('')}</select></div>
      <div class="row" style="color:#8c8c8c;font-size:12px;min-height:28px">Tick ${spec.tick} · $${drFmt(spec.value)} per tick${spec.from === 'default' ? ' (symbol not known — set Lot size to scale)' : ''}</div>`;
    const visTab = () => VIS_GROUPS.map(([k, n, lo, hi]) => { const v = (d.vis && d.vis[k]) || {}; return `<div class="vis"><input type="checkbox" data-vk="${k}" ${v.on !== false ? 'checked' : ''}><span>${n}</span><input type="number" data-vlo="${k}" min="${lo}" max="${hi}" value="${v.lo || lo}"><span>–</span><input type="number" data-vhi="${k}" min="${lo}" max="${hi}" value="${v.hi || hi}"></div>`; }).join('');
    const render = () => {
      dlg.innerHTML = `<div class="dh" id="dHead"><span>${TOOL_TITLE[d.type]}</span>${SVG(UI_ICONS.edit, 16)}<span class="sp"></span><button id="dX" title="Close">${SVG(UI_ICONS.close)}</button></div>
        <div class="tabs">${TABS.map(([k, n]) => `<button data-tab="${k}" class="${cur === k ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="db">${cur === 'inputs' ? inputsTab() : cur === 'style' ? styleTab() : cur === 'text' ? textTab() : cur === 'coords' ? coordTab() : visTab()}</div>
        <div class="df"><button class="btn2" id="dTpl">Template ▾</button><span class="sp"></span><button class="btn2" id="dCancel">Cancel</button><button class="btn2 pri" id="dOk">Ok</button></div>`;
      dlg.hidden = false; dlg.style.width = IS_FIB(d.type) ? '460px' : '';
      dlg.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { cur = b.dataset.tab; render(); });
      // keys typed in the dialog belong to the dialog, not to TradingView
      dlg.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') cancel(); };
      dlg.__tvwpKey = e => { if (e.key === 'Escape') cancel(); };
      dlg.onkeyup = e => e.stopPropagation();
      const extSel = $d('#xExt'); if (extSel) { extSel.value = d.extL && d.extR ? 'both' : d.extL ? 'left' : d.extR ? 'right' : 'none'; extSel.onchange = () => { d.extL = /left|both/.test(extSel.value); d.extR = /right|both/.test(extSel.value); live(); }; }
      const chk = (id, key) => { const el = $d(id); if (el) el.onchange = () => { d[key] = el.checked; live(); }; };
      chk('#xCompact', 'compact'); chk('#xLB', 'labelBg'); chk('#xTrend', 'trend'); chk('#xOne', 'oneColor'); chk('#xRev', 'reverse'); chk('#xPrices', 'showPrices');
      chk('#xExtL', 'extendLine');
      selp0('#xQP', 'qtyPrec', 'default'); selp0('#xTO', 'textOrient', 'vertical'); selp0('#xCs', 'ctSize', 12);
      const cB = $d('#xCB'); if (cB) cB.onclick = () => { d.ctBold = !d.ctBold; live(); render(); };
      const cI = $d('#xCI'); if (cI) cI.onclick = () => { d.ctItalic = !d.ctItalic; live(); render(); };
      const lev = $d('#xLev'); if (lev) lev.onchange = () => { d.leverage = +lev.value || 1; live(); };
      // multi-choice "Stats" dropdowns
      const multi = (id, list, key) => { const b = $d(id); if (!b) return; b.onclick = () => {
        const st = { ...statsOn(list), ...(d[key] || {}) };
        const pop = drPopAt(b, `<div class="menu" style="min-width:200px">${list.map(([k, n]) => `<label class="mi"><input type="checkbox" data-sk="${k}" ${st[k] ? 'checked' : ''}> ${n}</label>`).join('')}</div>`);
        pop.querySelectorAll('[data-sk]').forEach(cb => cb.onchange = () => { d[key] = { ...st, ...(d[key] || {}), [cb.dataset.sk]: cb.checked }; live(); const on = list.filter(([k]) => d[key][k]).map(x => x[1]); b.firstElementChild.textContent = on.join(', ') || 'None'; });
      }; };
      multi('#xPosStats', POS_STATS, 'posStats'); multi('#xPrStats', PR_STATS, 'prStats');
      const eb = $d('#xExtB'); if (eb) eb.onclick = () => {
        const pop = drPopAt(eb, `<div class="menu" style="min-width:190px"><label class="mi"><input type="checkbox" id="peL" ${d.extL ? 'checked' : ''}> Extend lines left</label><label class="mi"><input type="checkbox" id="peR" ${d.extR ? 'checked' : ''}> Extend lines right</label></div>`);
        const up = () => { d.extL = pop.querySelector('#peL').checked; d.extR = pop.querySelector('#peR').checked; live(); eb.firstChild.textContent = d.extL && d.extR ? 'Extend both' : d.extL ? 'Extend left' : d.extR ? 'Extend right' : "Don't extend"; };
        pop.querySelector('#peL').onchange = up; pop.querySelector('#peR').onchange = up;
      };
      const lw = $d('#xLW'); if (lw) lw.onclick = () => drMenu(lw, [1, 2, 3, 4].map(w => [`<span style="display:inline-block;width:30px;border-top:${w}px solid #dbdbdb;margin-right:10px;vertical-align:middle"></span>${w}px`, () => { d.width = w; live(); render(); }]));
      const ls = $d('#xLS'); if (ls) ls.onclick = () => drMenu(ls, [['solid', 'Line'], ['dashed', 'Dashed line'], ['dotted', 'Dotted line']].map(([v, n]) => [`<span style="display:inline-block;width:30px;border-top:2px ${v} #dbdbdb;margin-right:10px;vertical-align:middle"></span>${n}`, () => { d.dash = v; live(); render(); }]));
      const oc = $d('#xOneC'); if (oc) oc.onclick = () => drColorPop(oc, () => [(d.levels[0] || {}).c || '#808080', 1], c => { d.levels.forEach(l => { l.c = c; }); d.color = c; live(); render(); });
      chk('#xBorder', 'border'); chk('#xMid', 'mid'); chk('#xBg', 'bg'); chk('#xMP', 'midPoint'); chk('#xPL', 'priceLabels'); chk('#xSA', 'statsAlways'); chk('#xPrice', 'priceLabel'); chk('#xTime', 'timeLabel');
      function selp0(id, key, def) { const el = $d(id); if (el) { el.value = String(d[key] ?? def); el.onchange = () => { d[key] = isNaN(+el.value) || el.value === '' ? el.value : +el.value; live(); }; } }
      const selp = (id, key, def) => { const el = $d(id); if (el) { el.value = String(d[key] ?? def); el.onchange = () => { d[key] = isNaN(+el.value) || el.value === '' ? el.value : +el.value; live(); }; } };
      selp('#xStats', 'stats', 'hidden'); selp('#xStatsPos', 'statsPos', 'right'); selp('#xHW', 'width', 20); selp('#xFs', 'fontSize', 14);
      selp('#xLH', 'labelsH', 'left'); selp('#xLV', 'labelsV', 'middle');
      const lvm = $d('#xLvMode'), lvc = $d('#xLevels');
      if (lvm) { lvm.value = d.showLevels === 'percent' ? 'percent' : 'values'; const up = () => { d.showLevels = lvc.checked ? lvm.value : 'none'; live(); }; lvm.onchange = up; lvc.onchange = up; }
      const bga = $d('#xBgA'); if (bga) bga.oninput = () => { d.fillA = +bga.value / 100; $d('#xBgAv').textContent = bga.value + '%'; live(); };
      dlg.querySelectorAll('[data-lon]').forEach(cb => cb.onchange = () => { d.levels[+cb.dataset.lon].on = cb.checked; cb.parentElement.classList.toggle('off', !cb.checked); live(); });
      dlg.querySelectorAll('[data-lval]').forEach(inp => inp.onchange = () => { const v = parseFloat(inp.value); if (isFinite(v)) { d.levels[+inp.dataset.lval].v = v; live(); } });
      dlg.querySelectorAll('[data-lc]').forEach(s => s.onclick = () => { const i = +s.dataset.lc; drColorPop(s, () => [d.levels[i].c, 1], c => { d.levels[i].c = c; live(); s.querySelector('b').style.background = c; }); });
      // Inputs (Long / Short Position): moving the entry keeps the target and stop the same number of ticks away, like TradingView
      if ($d('#xAcct')) {
        const tk = spec.tick, dir = d.type === 'long' ? 1 : -1, P = v => parseFloat(String(v).replace(/,/g, ''));
        const fill = () => {
          $d('#xEP').value = d.pts[0].p; $d('#xTP').value = d.pts[1].p; $d('#xSP').value = d.pts[2].p;
          $d('#xTT').value = Math.round((d.pts[1].p - d.pts[0].p) * dir / tk); $d('#xST').value = Math.round((d.pts[0].p - d.pts[2].p) * dir / tk);
        };
        fill();
        $d('#xRU').value = d.riskUnit === '$' ? '$' : '%';
        $d('#xTT').closest('.row').querySelector('.lb').textContent = 'Ticks';
        $d('#xAcct').onchange = () => { d.acct = +$d('#xAcct').value || 0; live(); };
        $d('#xLot').onchange = () => { d.lot = +$d('#xLot').value || 1; live(); };
        $d('#xRisk').onchange = () => { d.risk = +$d('#xRisk').value || 0; live(); };
        $d('#xRU').onchange = () => { d.riskUnit = $d('#xRU').value; live(); };
        $d('#xEP').onchange = () => { const v = P($d('#xEP').value); if (!isFinite(v)) return fill(); const tt = +$d('#xTT').value, st = +$d('#xST').value; d.pts[0].p = v; d.pts[1].p = drRound(v + dir * tt * tk, tk); d.pts[2].p = drRound(v - dir * st * tk, tk); fill(); live(); };
        $d('#xTT').onchange = () => { d.pts[1].p = drRound(d.pts[0].p + dir * (+$d('#xTT').value || 0) * tk, tk); fill(); live(); };
        $d('#xST').onchange = () => { d.pts[2].p = drRound(d.pts[0].p - dir * (+$d('#xST').value || 0) * tk, tk); fill(); live(); };
        $d('#xTP').onchange = () => { const v = P($d('#xTP').value); if (isFinite(v)) d.pts[1].p = v; fill(); live(); };
        $d('#xSP').onchange = () => { const v = P($d('#xSP').value); if (isFinite(v)) d.pts[2].p = v; fill(); live(); };
      }
      selp('#xTV', 'textV', d.type === 'rect' ? 'middle' : 'top'); selp('#xTH', 'textH', d.type === 'rect' ? 'center' : 'right');
      const le = $d('#xLE'); if (le) le.onclick = () => { d.leftEnd = d.leftEnd === 'arrow' ? 'normal' : 'arrow'; live(); render(); };
      const re = $d('#xRE'); if (re) re.onclick = () => { d.rightEnd = d.rightEnd === 'arrow' ? 'normal' : 'arrow'; live(); render(); };
      const bB = $d('#xB'); if (bB) bB.onclick = () => { d.bold = !d.bold; live(); render(); };
      const bI = $d('#xI'); if (bI) bI.onclick = () => { d.italic = !d.italic; live(); render(); };
      const ta = $d('#xTxt'); if (ta) { ta.value = d.text || ''; ta.oninput = () => { d.text = ta.value; live(); }; setTimeout(() => ta.focus(), 0); }
      dlg.querySelectorAll('.sw[data-c]').forEach(s => s.onclick = () => {
        const ck = s.dataset.c, ak = s.dataset.a, da = +s.dataset.da;
        const withLine = ck === 'color' || ck === 'midColor' || ck === 'trendColor';
        drColorPop(s, () => [d[ck] || d.color, d[ak] ?? da], (c, a) => { d[ck] = c; d[ak] = a; if (ck === 'fill') d.bg = true; live(); s.querySelector('b').style.background = hexRgba(c, a); });
        if (withLine && d.type !== 'hl') {
          // width + style under the palette, like TradingView's line popup
          const pop = DR.ui.$('#pop'), wk = ({ midColor: 'midWidth', trendColor: 'trendWidth' })[ck] || 'width', dk = ({ midColor: 'midDash', trendColor: 'trendDash' })[ck] || 'dash';
          pop.insertAdjacentHTML('beforeend', `<div class="pal-row"><span style="font-size:12px;color:#a3a3a3;width:56px">Thickness</span>${[1, 2, 3, 4].map(w => `<button data-w="${w}" class="${(d[wk] || 1) === w ? 'on' : ''}" style="height:26px;min-width:40px"><span style="width:22px;border-top:${w}px solid currentColor"></span></button>`).join('')}</div><div class="pal-row"><span style="font-size:12px;color:#a3a3a3;width:56px">Line style</span>${['solid', 'dashed', 'dotted'].map(v => `<button data-ds="${v}" class="${(d[dk] || (ck !== 'color' ? 'dashed' : 'solid')) === v ? 'on' : ''}" style="height:26px;min-width:40px"><span style="width:22px;border-top:2px ${v} currentColor"></span></button>`).join('')}</div>`);
          pop.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { d[wk] = +b.dataset.w; live(); pop.querySelectorAll('[data-w]').forEach(x => x.classList.toggle('on', x === b)); render(); DR.ui.$('#pop').hidden = false; });
          pop.querySelectorAll('[data-ds]').forEach(b => b.onclick = () => { d[dk] = b.dataset.ds; live(); pop.querySelectorAll('[data-ds]').forEach(x => x.classList.toggle('on', x === b)); render(); DR.ui.$('#pop').hidden = false; });
        }
      });
      dlg.querySelectorAll('[data-cp]').forEach(inp => inp.onchange = () => { const v = parseFloat(inp.value.replace(/,/g, '')); if (isFinite(v)) { d.pts[+inp.dataset.cp].p = v; live(); } });
      dlg.querySelectorAll('[data-ct]').forEach(inp => inp.onchange = () => { const ms = new Date(inp.value).getTime(); if (isFinite(ms)) { d.pts[+inp.dataset.ct].t = Math.round(ms / 1000); live(); } });
      dlg.querySelectorAll('[data-vk]').forEach(cb => {
        const k = cb.dataset.vk, G = VIS_GROUPS.find(x => x[0] === k), clampV = (v, dflt) => { if (String(v).trim() === '' || !isFinite(+v)) return dflt; return Math.min(G[3], Math.max(G[2], Math.round(+v))); };
        // like TradingView: whole numbers inside the group's range (out of range goes to the nearest end, an empty box to the full range)
        const upd = () => { const loEl = dlg.querySelector(`[data-vlo="${k}"]`), hiEl = dlg.querySelector(`[data-vhi="${k}"]`); let lo = clampV(loEl.value, G[2]), hi = clampV(hiEl.value, G[3]); if (lo > hi) [lo, hi] = [hi, lo]; loEl.value = lo; hiEl.value = hi; d.vis = d.vis || {}; d.vis[k] = { on: cb.checked, lo, hi }; live(); };
        cb.onchange = upd; dlg.querySelector(`[data-vlo="${k}"]`).onchange = upd; dlg.querySelector(`[data-vhi="${k}"]`).onchange = upd;
      });
      $d('#dTpl').onclick = e => drTemplateMenu(e.currentTarget, d, st => { drApplyTpl(d, st); live(); render(); });
      $d('#dX').onclick = cancel; $d('#dCancel').onclick = cancel;
      $d('#dOk').onclick = () => { dlg.hidden = true; DR.ui.$('#pop').hidden = true; drRemember(d); drCommit(d); drBarSync(true); };
      const head = $d('#dHead');
      head.onpointerdown = e => {
        if (e.target.closest('button')) return;
        const r = dlg.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
        const mv = ev => { dlg.style.left = (ev.clientX - ox) + 'px'; dlg.style.top = (ev.clientY - oy) + 'px'; dlg.style.transform = 'none'; };
        const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      };
    };
    // Cancel puts the drawing back as it was, except its alert's state (an alert that fired meanwhile stays fired)
    const cancel = () => { dlg.hidden = true; DR.ui.$('#pop').hidden = true; const cur = DR.items[orig.id]; if (!cur) return drBarSync(true); if (cur.alert !== undefined || orig.alert !== undefined) orig.alert = cur.alert; DR.items[orig.id] = orig; drKick(); drBarSync(true); };
    render();
  }

  setInterval(() => { try { if (DR.ui && drOn()) drToolbarSync(); } catch (e) {} }, 2000);   // picks up TradingView's icons once loaded, and its magnet changes
  function drToolbarSync() {
    if (!DR.ui) drBuildUi();
    if (!DR.ui) return;
    const bar = DR.ui.$('#bar');
    bar.hidden = !(drOn() && S.draw.bar && !WICK_HOME && drHost());
    if (!bar.style.left) { const p = S.draw.barPos; bar.style.left = (p ? p[0] : 60) + 'px'; bar.style.top = (p ? p[1] : 120) + 'px'; }
    bar.querySelectorAll('button[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === DR.tool));
    if (!bar.hidden) drBarIcons(bar);
    drUndoBtns();
    // magnet button follows TradingView's own switch (on / off, weak / strong), with TradingView's own magnet icon when it's on the page
    const mb = DR.ui.$('#bMag'), mOn = drMagnetOn(), mMode = drMagnetMode(), tvMag = document.querySelector('[data-name="magnet-button"] svg'), mSt = mOn + mMode + (tvMag ? tvMag.innerHTML.length : '');
    if (mb.dataset.st !== mSt) { mb.dataset.st = mSt; mb.innerHTML = tvMag ? tvMag.outerHTML : SVG(mMode === 'strong' ? UI_ICONS.magnetStrong : UI_ICONS.magnet); mb.classList.toggle('tvi', !!tvMag); mb.classList.toggle('on', mOn); mb.title = `${mMode === 'strong' ? 'Strong' : 'Weak'} Magnet: ${mOn ? 'on' : 'off'} (hold Ctrl while drawing or dragging a point: ${mOn ? 'off' : 'Strong Magnet on'})`; }
    const hb = DR.ui.$('#bHide'), hid = !!S.draw.hideAll;
    if (hb.dataset.st !== String(hid)) { hb.dataset.st = String(hid); hb.innerHTML = SVG(hid ? UI_ICONS.eyeOff : UI_ICONS.eye); hb.title = hid ? 'Show all Wick drawings' : 'Hide all Wick drawings'; hb.classList.toggle('on', hid); }
  }
  let drStyKey = '', drFtbFor = '';
  function drBarSync(force) {
    if (!DR.ui) return;
    const ftb = DR.ui.$('#ftb'), d = DR.items[DR.sel];
    if (!d || !drOn() || DR.drag) { ftb.hidden = true; drStyKey = ''; if (!d) { DR.ui.$('#dlg').hidden = true; } return; }
    const c = drCtx(), host = drHost(); if (!c || !host) { ftb.hidden = true; return; }
    // TradingView keeps the floating toolbar where it is while the same drawing stays selected
    if (drFtbFor !== d.id) {
      drFtbFor = d.id;
      const r = host.getBoundingClientRect();
      ftb.hidden = false;
      const p = DR.ftbMoved || [r.left + Math.max(8, (r.width - ftb.offsetWidth) / 2), r.top + 10];
      ftb.style.left = p[0] + 'px'; ftb.style.top = p[1] + 'px';
    }
    ftb.hidden = false;
    const key = d.id + d.upd;
    if (key === drStyKey && !force) return;
    drStyKey = key;
    const $s = DR.ui.$;
    const isHl = d.type === 'hl';
    const B = new Set((FTB_BTNS[d.type] || 'L T W D A').split(' ')), pos = IS_POS(d.type);
    $s('#fLine').hidden = !B.has('L');
    $s('#fLineBar').style.background = IS_FIB(d.type) && !(d.levels || []).every(l => l.c === (d.levels[0] || {}).c) ? 'linear-gradient(90deg,#F23645,#FF9800,#4CAF50,#2962FF)' : hexRgba(d.color, isHl ? (d.alpha ?? .25) : (d.lineA ?? 1));
    $s('#fFill').hidden = !B.has('F'); $s('#fFillBar').style.background = pos ? hexRgba(d.targetColor || '#089981', d.targetA ?? .2) : hexRgba(d.fill || d.color, d.fillA ?? .2);
    $s('#fFill').title = pos ? 'Profit background' : 'Background color';
    $s('#fFill2').hidden = !B.has('F2'); $s('#fFill2Bar').style.background = hexRgba(d.stopColor || '#F23645', d.stopA ?? .2);
    const tCol = hexRgba(d.textColor || d.color, d.textA ?? 1);
    $s('#fText').hidden = !(B.has('T') && pos); $s('#fTextBar').style.background = tCol;      // positions: text first, like TradingView
    $s('#fTextB').hidden = !(B.has('T') && !pos); $s('#fTextBBar').style.background = tCol;
    $s('#fAlert').hidden = !B.has('A');
    const aOn = !!(d.alert && d.alert.on); $s('#fAlert').classList.toggle('on', aOn); $s('#fAlert').title = aOn ? `Alert: ${drCondName(d)} (click to edit or remove)` : 'Add alert';
    $s('#fW').hidden = !B.has('W'); $s('#fWTxt').textContent = `— ${d.width || 1}px`;
    $s('#fDash').hidden = !B.has('D'); $s('#fDashTxt').innerHTML = `<span style="display:inline-block;width:22px;border-top:2px ${d.dash || 'solid'} currentColor;vertical-align:middle"></span>`;
    $s('#fLock').innerHTML = SVG(d.locked ? UI_ICONS.lock : UI_ICONS.unlock); $s('#fLock').title = d.locked ? 'Unlock' : 'Lock';
  }
  // which of TradingView's buttons Wick found (shown on the Drawings page)
  function drDetectTv() {
    const found = {};
    for (const el of document.querySelectorAll('[data-name], [aria-label], [data-tooltip]')) {
      if (el.closest('#tvwp-host, #tvwp-draw-ui')) continue;
      const names = [el.getAttribute('data-tooltip'), el.getAttribute('aria-label'), el.getAttribute('data-name')].filter(Boolean);
      for (const [type, re] of TV_TOOL_MATCH) if (names.some(n => re.test(n.trim()))) found[type] = (found[type] || 0) + 1;
    }
    return found;
  }
  function drStart() {
    if (!document.body) { document.addEventListener('DOMContentLoaded', drStart, { once: true }); return; }
    drToolbarSync(); drKick();
  }
  setInterval(() => {
    drToolbarSync();
    if (!drOn()) { if (DR.canvas) { DR.canvas.remove(); DR.canvas = null; } if (DR.tool) drSetTool(null); if (DR.sel) { DR.sel = null; drBarSync(); } return; }
    if (drVisible().length && !DR.loop) drKick();
  }, 1500);
  setTimeout(drStart, 800);

  /* ---- shared with the Wick app (and other tabs) ---- */
  function drApplyRemote(recs, ids) {
    let n = 0;
    for (const r of recs || []) { const cur = DR.items[r.id]; if (DR.tomb[r.id] || (cur && (cur.upd || 0) >= (r.upd || 0))) continue; DR.items[r.id] = r; DR.shadow[r.id] = drClone(r); n++; }
    for (const id of ids || []) { if (DR.items[id]) { delete DR.items[id]; n++; } delete DR.shadow[id]; DR.tomb[id] = DR.tomb[id] || Date.now(); if (DR.sel === id) DR.sel = null; }
    if (n) { drSave(); drKick(); }
  }

  /* =========================================================
   * Win / lose labels on take-profit and stop orders.
   * Some brokers (e.g. Tradovate) turn brackets into plain limit/stop orders,
   * so TradingView stops showing what you'd make or lose. This draws it.
   * Read-only: never touches your orders.
   * ======================================================= */
  const brk = { positions: [], orders: [], sym: {}, canvas: null, sig: '', loop: false, busy: false };
  const symRoot = s => String(s || '').split(':').pop().replace(/\d!$/, '').replace(/[FGHJKMNQUVXZ]\d{1,4}$/, '').toUpperCase();
  async function brkPoll() {
    if (brk.busy) return;
    const b = (S.extras.brk || S.extras.paperTv) && !S.extras.allOff ? currentBroker() : null;
    let connected = false;
    try { connected = !!(b && (typeof b.isConnected !== 'function' || b.isConnected())); } catch (e) {}
    if (!connected) { brk.positions = []; brk.orders = []; brkKick(); return; }
    brk.busy = true;
    try {
      const [pos, ords] = await Promise.all([b.positions(), b.orders()]);
      brk.positions = (pos || []).filter(p => p && p.qty);
      brk.orders = (ords || []).filter(o => o && o.status === 6 && (o.type === 1 || o.type === 3 || o.type === 4));
      for (const p of brk.positions) {
        if (!brk.sym[p.symbol] && typeof b.symbolInfo === 'function') {
          try { brk.sym[p.symbol] = await b.symbolInfo(p.symbol); } catch (e) { brk.sym[p.symbol] = {}; }
        }
      }
    } catch (e) {
      brk.positions = []; brk.orders = [];
    } finally { brk.busy = false; }
    brkKick();
  }
  setInterval(brkPoll, 1000);

  function brkLabels() {
    let chartSym = '';
    try { chartSym = window.TradingViewApi.activeChart().symbol(); } catch (e) {}
    const root = symRoot(chartSym), out = [];
    for (const p of brk.positions) {
      if (symRoot(p.symbol) !== root) continue;
      const info = brk.sym[p.symbol] || {};
      const tick = +info.minTick || +info.pipSize || 0;
      if (!tick) continue;
      const perTick = (+info.pipValue || 0) * (tick / (+info.pipSize || tick));
      const long = p.side !== -1;
      for (const o of brk.orders) {
        if (symRoot(o.symbol) !== root) continue;
        if (o.parentId && !ptvOn()) continue;               // real brackets: TradingView already shows these (unless they're drawn the Tradovate way)
        if ((o.side === -1) !== long) continue;             // only orders that would close the position
        const price = o.type === 1 ? o.limitPrice : o.stopPrice;
        if (!isFinite(price)) continue;
        const ticks = Math.round(((price - p.avgPrice) / tick) * (long ? 1 : -1));
        const qty = Math.min(+o.qty || 0, Math.abs(+p.qty) || 0) || Math.abs(+p.qty) || 1;
        const money = ticks * perTick * qty;
        const sign = v => (v > 0 ? '+' : v < 0 ? '−' : '');
        const t = `${sign(ticks)}${Math.abs(ticks)} ticks`;
        const m = perTick ? `${sign(money)}${Math.abs(money).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${info.currency || 'USD'}` : '';
        const text = S.extras.brkMode === 'money' && m ? m : S.extras.brkMode === 'both' && m ? `${t} · ${m}` : t;
        out.push({ price, text, win: ticks >= 0, kind: ticks >= 0 ? 'TP' : 'SL' });
      }
    }
    return out;
  }
  /* =========================================================
   * Paper Trading brackets drawn like Tradovate's. On Paper Trading, TradingView shows your take-profit and stop
   * as bracket tags (orange / teal, with ticks). On Tradovate the same orders are plain "Buy stop" / "Sell limit"
   * lines in TradingView's buy / sell order colors. With this on, Wick hands TradingView's own order lines the
   * Tradovate text and colors. Looks only: your paper orders, their prices and dragging them don't change.
   * ======================================================= */
  const PTV_SET = ['setText', 'setLineColor', 'setBodyBorderColor', 'setBodyTextColor', 'setBodyTextPositiveColor', 'setBodyTextNegativeColor',
    'setBodyTextNeutralColor', 'setQuantityBorderColor', 'setQuantityTextColor', 'setCancelButtonBorderColor', 'setCancelButtonIconColor',
    'setLineBuyColor', 'setLineSellColor', 'setBodyBorderBuyColor', 'setBodyBorderSellColor', 'setQuantityBorderBuyColor', 'setQuantityBorderSellColor'];
  const PTV_BUY = '#2962FF', PTV_SELL = '#F23645';           // TradingView's own buy / sell order colors (what Tradovate's lines use)
  const ptv = { lines: new Set() };
  function ptvOn() { return !!(S.extras.paperTv && !S.extras.allOff && onPaper()); }
  function ptvSources() {
    try {
      const m = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model(), mm = m && typeof m.dataSources === 'function' ? m : m.model();
      const out = new Set(mm.dataSources ? mm.dataSources() : []);
      try { for (const pn of mm.panes()) for (const ds of pn.dataSources()) out.add(ds); } catch (e) {}
      return [...out].filter(ds => ds && /^LineToolOrder$/.test(String(ds.toolname || (ds.constructor && ds.constructor.name) || '')));
    } catch (e) { return []; }
  }
  function ptvPrice(ds) {
    try { if (typeof ds.points === 'function') { const p = ds.points(); if (p && p[0] && isFinite(p[0].price)) return +p[0].price; } } catch (e) {}
    try { if (typeof ds.getPrice === 'function') return +ds.getPrice(); } catch (e) {}
    try { return +ds.properties().childs().price.value(); } catch (e) { return NaN; }
  }
  // what the Tradovate line says for this order
  function ptvLook(o) {
    const col = o.side === -1 ? PTV_SELL : PTV_BUY;
    const kind = o.type === 1 ? 'limit' : o.type === 3 ? 'stop' : o.type === 4 ? 'stop limit' : 'order';
    return { text: `${o.side === -1 ? 'Sell' : 'Buy'} ${kind}`, col };
  }
  // the setters (setText, setLineColor, ...) live on the line's adapter, not on the chart source itself
  function ptvTarget(ds) { try { const a = typeof ds.adapter === 'function' ? ds.adapter() : null; return a && typeof a.setText === 'function' ? a : ds; } catch (e) { return ds; } }
  // put our setters in front of the line's own (once per line): TradingView keeps calling them on every update
  function ptvPatch(src) {
    const ds = ptvTarget(src);
    if (ds.__wickPtv) return ds.__wickPtv;
    const st = { orig: {}, asked: {}, look: null };
    for (const k of PTV_SET) {
      if (typeof ds[k] !== 'function') continue;
      const f = ds[k]; st.orig[k] = f;
      // what TradingView last asked for, so it can be put back
      try { const g = ds['get' + k.slice(3)]; if (typeof g === 'function') st.asked[k] = [g.call(ds)]; } catch (e) {}
      ds[k] = function (...a) { st.asked[k] = a; return st.look ? f.apply(this, [k === 'setText' ? st.look.text : st.look.col]) : f.apply(this, a); };
    }
    ds.__wickPtv = st; return st;
  }
  function ptvApply(src, look) {
    const st = ptvPatch(src), ds = ptvTarget(src);
    if (st.look && st.look.text === look.text && st.look.col === look.col) return;
    st.look = look;
    for (const k of Object.keys(st.orig)) try { st.orig[k].call(ds, k === 'setText' ? look.text : look.col); } catch (e) {}
    ptv.lines.add(src);
  }
  function ptvRestore(src) {
    const ds = ptvTarget(src), st = ds.__wickPtv; if (!st || !st.look) { ptv.lines.delete(src); return; }
    st.look = null;
    for (const k of Object.keys(st.orig)) if (st.asked[k]) try { st.orig[k].apply(ds, st.asked[k]); } catch (e) {}
    ptv.lines.delete(src);
  }
  function ptvTick() {
    if (!ptvOn()) { if (ptv.lines.size) { for (const ds of [...ptv.lines]) ptvRestore(ds); } return; }
    const brackets = brk.orders.filter(o => o.parentId);
    const seen = new Set();
    for (const ds of ptvSources()) {
      const px = ptvPrice(ds); if (!isFinite(px)) continue;
      const o = brackets.find(b => { const pr = b.type === 1 ? b.limitPrice : b.stopPrice; const tk = +((brk.sym[b.symbol] || {}).minTick) || Math.abs(pr) * 1e-6 || 1e-6; return isFinite(pr) && Math.abs(pr - px) < tk / 2; });
      if (o) { ptvApply(ds, ptvLook(o)); seen.add(ds); }
    }
    for (const ds of [...ptv.lines]) if (!seen.has(ds)) ptvRestore(ds);
  }
  setInterval(ptvTick, 250);
  function brkKick() { brk.sig = ''; if (!brk.loop) { brk.loop = true; requestAnimationFrame(brkFrame); } }
  function brkFrame() {
    const labels = S.extras.brk && !S.extras.allOff ? brkLabels() : [];
    if (!labels.length) {
      if (brk.canvas) { brk.canvas.remove(); brk.canvas = null; }
      brk.loop = false; brk.sig = '';
      return;
    }
    requestAnimationFrame(brkFrame);
    let ms, ps, fv;
    try {
      const m = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model();
      ms = m.mainSeries(); ps = ms.priceScale(); fv = ms.firstValue();
    } catch (e) { return; }
    const host = indPaneEl();
    if (!host) return;
    if (!brk.canvas || !brk.canvas.isConnected || brk.canvas.parentElement !== host) {
      if (brk.canvas) brk.canvas.remove();
      brk.canvas = document.createElement('canvas');
      brk.canvas.className = 'tvwp-brk';
      Object.assign(brk.canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none' });
      host.appendChild(brk.canvas);
    }
    const W = host.clientWidth, H = host.clientHeight, dpr = window.devicePixelRatio || 1;
    const ys = labels.map(l => ps.priceToCoordinate(l.price, fv));
    const sig = [W, H, dpr, S.extras.streamer, S.extras.streamerChart, S.extras.brkRight, JSON.stringify(labels), ys.map(Math.round).join(',')].join('|');
    if (sig === brk.sig) return;
    brk.sig = sig;
    const cv = brk.canvas;
    if (cv.width !== Math.round(W * dpr)) cv.width = Math.round(W * dpr);
    if (cv.height !== Math.round(H * dpr)) cv.height = Math.round(H * dpr);
    const g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.font = '600 11px -apple-system, system-ui, "Segoe UI", sans-serif';
    g.textBaseline = 'middle';
    labels.forEach((l, i) => {
      const y = ys[i];
      if (!isFinite(y) || y < -10 || y > H + 10) return;
      const tag = l.kind, text = l.text;            // fillText masks it in Streamer mode
      const tw = g.measureText(tag).width, xw = g.measureText(text).width;
      const pad = 6, h = 18, w = tw + xw + pad * 4;
      const right = W - Math.max(0, +S.extras.brkRight || 0);
      const x = Math.max(4, right - w);
      const col = l.win ? '#22ab94' : '#f23645';
      g.fillStyle = 'rgba(19,23,34,0.92)';
      g.strokeStyle = col; g.lineWidth = 1;
      g.beginPath();
      if (g.roundRect) g.roundRect(x + 0.5, y - h / 2 + 0.5, w, h, 3); else g.rect(x + 0.5, y - h / 2 + 0.5, w, h);
      g.fill(); g.stroke();
      g.fillStyle = col;
      g.fillText(tag, x + pad, y + 1);
      g.fillText(text, x + pad * 3 + tw, y + 1);
    });
  }

  /* =========================================================
   * Risk: daily limits & lockout, position sizing, prop-firm rules, news.
   * None of this ever places, changes or closes an order.
   * ======================================================= */
  const RISK_KEY = 'tvwp_risk_state';
  // Futures trading days start at 18:00 New York time.
  function tradingDay(ms) { return Math.floor((ms + nyOffset(ms) + SHIFT) / DAY); }
  function nextSessionStart(ms) {
    const day = tradingDay(ms) + 1;
    const wall = day * DAY - SHIFT;               // 18:00 New York, as wall-clock ms
    return wall - nyOffset(wall);
  }
  function riskLoad() {
    let st = null;
    try { st = JSON.parse(localStorage.getItem(RISK_KEY)); } catch (e) {}
    return st || {};
  }
  function riskSave(st) { try { localStorage.setItem(RISK_KEY, JSON.stringify(st)); } catch (e) {} }

  // Live account numbers from TradingView's account panel (works for any broker).
  /* An account has an id (e.g. Tradovate's D10000001) and the name you see in the trading panel (MFFUSFBLDR500000001).
     The name says the firm, stage and plan, so that's what Wick reads. Names come from TradingView's account list. */
  const acctNames = {}; let acctNameAsk = 0, acctNameFirst = 0;
  function acctName(b, id) {
    if (acctNames[id]) return acctNames[id];
    if (!acctNameFirst) acctNameFirst = Date.now();
    const age = Date.now() - acctNameFirst;
    if (Date.now() - acctNameAsk > (age < 20000 ? 3000 : age < 300000 ? 30000 : 300000)) {   // quick at first, then rarely
      acctNameAsk = Date.now();
      try {
        if (typeof b.accountsMetainfo === 'function') Promise.resolve(b.accountsMetainfo()).then(list => {
          for (const a of list || []) if (a && a.id != null) acctNames[String(a.id)] = String(a.name || a.title || a.id);
        }).catch(() => {});
      } catch (e) {}
      // TradingView's account selector, if its list isn't available
      if (typeof b.accountsMetainfo !== 'function' || Date.now() - acctNameFirst > 6000) try {
        for (const el of document.querySelectorAll('[class*="account" i], [data-name*="account" i]')) {
          if (el.closest('#tvwp-host')) continue;
          const t = (el.textContent || '').trim().split(/\s+/)[0] || '';
          if (/^[A-Z][A-Z0-9_-]{7,}$/.test(t) && /\d/.test(t) && /[A-Z]{3}/.test(t) && t !== id) { acctNames[id] = t; break; }
        }
      } catch (e) {}
    }
    return acctNames[id] || '';
  }
  function acctValues() {
    const out = {};
    try {
      const b = currentBroker();
      if (!b || (typeof b.isConnected === 'function' && !b.isConnected())) return null;
      const info = typeof b.accountManagerInfo === 'function' ? b.accountManagerInfo() : null;
      for (const row of (info && info.summary) || []) {
        const label = String(row.text || '');
        let v = null;
        try { v = row.wValue && typeof row.wValue.value === 'function' ? row.wValue.value() : null; } catch (e) {}
        if (v === null || v === undefined || !isFinite(+v)) continue;
        v = +v;
        if (/unreali[sz]ed|open\s*p/i.test(label)) out.unrealized = v;
        else if (/reali[sz]ed|closed\s*p/i.test(label)) out.realized = v;
        else if (/equity|net\s*liq/i.test(label)) out.equity = v;
        else if (/balance|cash/i.test(label) && out.balance === undefined) out.balance = v;
      }
      try { out.account = String(b.currentAccount()); } catch (e) {}
      if (out.account) { out.accountName = acctName(b, out.account); out.nameWait = !out.accountName && typeof b.accountsMetainfo === 'function' && Date.now() - acctNameFirst < 6000; }
      // TradingView's own Paper Trading account (never a prop account)
      try { const mi = typeof b.metainfo === 'function' ? b.metainfo() : null; out.paper = /^paper/i.test(String((mi && (mi.id || mi.title || mi.name)) || '')); } catch (e) {}
      if (out.equity === undefined && out.balance !== undefined) out.equity = out.balance + (out.unrealized || 0);
      try { propSync(out); } catch (e) {}
      if (S.prop.on && S.prop.pnlOnly && !out.paper && S.prop.curAcct === out.account && +S.prop.start > 0) {
        out.shownBalance = out.balance; out.pnlOnly = true;
        if (isFinite(out.balance)) out.balance += +S.prop.start;
        if (isFinite(out.equity)) out.equity += +S.prop.start;
      }
      return out;
    } catch (e) { return null; }
  }
  function openPositionQty() {
    let q = 0;
    if (posCache.ok && Date.now() - posCache.at < 6000) {
      for (const p of posCache.list) q += Math.abs(+p.qty || 0);
      return q;
    }
    for (const p of brk.positions || []) q += Math.abs(+p.qty || 0);
    if (!q) for (const t of Object.values(recLoad().open)) q += Math.abs(t.qty || 0);
    return q;
  }

  /* ---- paper vs. real: TradingView's Paper Trading is practice. Its trades are journaled (tagged Paper)
     but never count toward your trade counter, max trades, daily limits or lockout, and the lockout doesn't block it. ---- */
  const isPaperTrade = t => /^paper/i.test(String((t && t.broker) || ''));
  function onPaper() {
    try { const b = currentBroker(), mi = b && typeof b.metainfo === 'function' ? b.metainfo() : null; return /^paper/i.test(String((mi && (mi.id || mi.title || mi.name)) || '')); } catch (e) { return false; }
  }
  const realOpen = () => { try { return Object.values(recLoad().open || {}).filter(t => !isPaperTrade(t)).length; } catch (e) { return 0; } };

  /* ---- today's numbers (from the Journal + open P&L) ---- */
  const day = { pnl: 0, closedPnl: 0, trades: 0, day: -1 };
  let journalDirty = true, dayTrades = [], dayLoadedAt = 0;
  async function refreshDay() {
    const today = tradingDay(Date.now());
    if (journalDirty || Date.now() - dayLoadedAt > 5000) {
      journalDirty = false; dayLoadedAt = Date.now();
      try { dayTrades = (await DB.tradesAll()) || []; } catch (e) {}
    }
    const trades = dayTrades;
    const td = trades.filter(t => tradingDay(t.closeTime) === today && !isPaperTrade(t));   // paper trades don't count
    // trades deleted with "Clear journal" today still count toward today's limits
    const carry = riskLoad().carry, have = new Set(td.map(t => t.id));
    const gone = carry && carry.day === today ? (carry.items || []).filter(x => !have.has(x.id)) : [];
    day.day = today;
    day.trades = td.length + gone.length;
    day.closedPnl = td.reduce((a, t) => a + (t.net || 0), 0) + gone.reduce((a, x) => a + (x.net || 0), 0);
    const av = acctValues();
    day.pnl = day.closedPnl + ((av && !av.paper && av.unrealized) || 0);
  }

  /* ---- lock state ---- */
  let lockMsg = '', pendingLock = '', newsBlock = '';
  function unlockedToday() { const st = riskLoad(); return !!st.unlocked && !st.autoVoid && st.lockDay === tradingDay(Date.now()); }
  function lockedNow() {
    const st = riskLoad();
    return st.lockDay === tradingDay(Date.now()) && !st.unlocked ? st : null;
  }
  function setLock(reason) {
    const st = riskLoad();
    const today = tradingDay(Date.now());
    if (st.lockDay === today && !st.autoVoid && (st.unlocked || st.lockReason)) return;   // already locked, or unlocked early today
    if (st.lockDay === today && st.autoVoid && !st.unlocked) return;
    st.lockDay = today; st.lockReason = reason; st.lockedAt = Date.now(); st.unlocked = false; st.autoVoid = false;
    try { propNotice = null; } catch (e) {}
    riskSave(st);
    bc && bc.postMessage({ type: 'risk' });
    playSound('tone:alarm');
    lockFileWrite();
  }
  function unlockEarly() {
    const st = riskLoad();
    st.unlocked = true; st.unlockedAt = Date.now(); st.autoVoid = false;
    riskSave(st);
    bc && bc.postMessage({ type: 'risk' });
    applyLock();
    lockFileWrite();
  }
  // Limits can't be loosened while you're locked, or while a limit is hit and you're still in the trade.
  function rulesFrozen() { return !!lockedNow() || !!pendingLock; }

  /* ---- one lock for Chrome and the desktop app: both read and write lockout.json in your Journal folder ---- */
  const LOCK_FILE = 'lockout.json';
  let lockFileAt = 0;
  async function lockFolder(mode) {
    if (!S.rec.folderOn) return null;
    const h = await folderHandle();
    if (!h || (await folderPerm(h, mode, false)) !== 'granted') return null;
    return h;
  }
  async function lockFileWrite() {
    bridgeSend({ t: 'risk', data: lockInfo() });   // the Wick app passes it to every other window
    try {
      const h = await lockFolder('readwrite');
      if (!h) return;
      const st = riskLoad();
      await writeFile(h, LOCK_FILE, new Blob([JSON.stringify({ lockDay: st.lockDay ?? null, lockReason: st.lockReason || '', lockedAt: st.lockedAt || 0,
        unlocked: !!st.unlocked, unlockedAt: st.unlockedAt || 0, autoVoid: !!st.autoVoid, from: IN_APP ? 'app' : 'browser', saved: Date.now() })], { type: 'application/json' }));
    } catch (e) {}
  }
  async function lockFileSync() {
    if (!S.rec.folderOn || Date.now() - lockFileAt < 10000) return;
    lockFileAt = Date.now();
    try {
      const h = await lockFolder('read');
      if (!h) return;
      let f = null;
      try { f = JSON.parse(await (await (await h.getFileHandle(LOCK_FILE)).getFile()).text()); } catch (e) {}
      const today = tradingDay(Date.now()), st = riskLoad();
      const hereLocked = st.lockDay === today && !!st.lockReason;
      const fileToday = f && f.lockDay === today && !!f.lockReason;
      if (!fileToday) { if (hereLocked) lockFileWrite(); return; }          // tell the other side about our lock
      if (!hereLocked && !st.unlocked) {
        if (f.unlocked) return;                                             // the other side already unlocked early
        const where = f.from === 'app' ? 'desktop app' : 'browser';
        st.lockDay = today; st.lockReason = `${f.lockReason} (in the ${where})`; st.lockedAt = f.lockedAt || Date.now(); st.unlocked = false;
        riskSave(st); bc && bc.postMessage({ type: 'risk' }); playSound('tone:alarm'); applyLock();
      } else if (hereLocked && !st.unlocked && f.unlocked && (f.unlockedAt || 0) >= (st.lockedAt || 0) - 60000) {
        st.unlocked = true; st.unlockedAt = f.unlockedAt; st.autoVoid = !!f.autoVoid; riskSave(st); bc && bc.postMessage({ type: 'risk' }); applyLock();
      }
    } catch (e) {}
  }
  const LOCK_CSS = `
    [data-name="buy-order-button"], [data-name="sell-order-button"], [data-name="order-panel"], [class*="tv-dom-panel"],
    [class*="sellBuyButtonsContainer-"] { pointer-events: none !important; opacity: .28 !important; filter: grayscale(1) !important; }`;
  function blocking() { return (!!lockedNow() || (!!newsBlock && !S.extras.allOff)) && openPositionQty() === 0; }

  /* ---- trading symbols: only the markets you list can be traded (e.g. MNQ while you chart NQ). Closing always works. ---- */
  function symList() {
    return String(S.risk.symOnly || '').split(/[\s,;]+/).map(x => symRoot(x.replace(/[^A-Za-z0-9:!]/g, ''))).filter(Boolean);
  }
  function symAllowed(sym) { const l = symList(); return !l.length || !sym || l.includes(symRoot(sym)); }
  let symCache = { at: 0, s: '' };
  function chartSymbol() {
    if (performance.now() - symCache.at < 250) return symCache.s;
    let v = ''; try { v = window.TradingViewApi.activeChart().symbol() || ''; } catch (e) {}
    symCache = { at: performance.now(), s: v }; return v;
  }
  function posList() { const fresh = posCache.ok && Date.now() - posCache.at < 6000; return fresh ? posCache.list : (brk.positions || []); }
  function chartSymBlocked() {
    const cs = chartSymbol();
    if (!cs || symAllowed(cs)) return false;
    return !posList().some(p => p && symRoot(p.symbol) === symRoot(cs) && Math.abs(+p.qty || 0) > 0);   // in that market? keep the panel so you can exit
  }
  // The micro you'd trade instead of the chart's market (NQ -> MNQ), if it's on your list.
  function symSwap(cs) {
    const root = symRoot(cs), l = symList();
    const alt = MICRO_OF[root] && l.includes(MICRO_OF[root]) ? MICRO_OF[root] : l.length === 1 ? l[0] : '';
    if (!alt) return '';
    const [ex, tk] = cs.includes(':') ? cs.split(':') : ['', cs];
    const nt = tk.toUpperCase().startsWith(root) ? alt + tk.slice(root.length) : alt + '1!';
    const nex = ex && (MICRO_OF[root] === alt || MINI_OF[alt] === root) ? ex : '';
    return (nex ? nex + ':' : '') + nt;
  }
  let symNotice = 0;
  /* ---- Brackets: cancel the other exit when one fills ----
     For brokers that turn a bracket into two plain orders (Tradovate in TradingView), so a filled take-profit
     leaves the stop behind (or the other way round). Rules, so it can't cancel something you meant to keep:
     - it only remembers exit orders: opposite side to your position, same symbol, no bigger than the position
     - it only cancels those remembered exits, and only after that position has fully closed (or flipped)
     - it never touches entry orders, other symbols, or anything while the broker connection is unclear
     It cancels only. It never places or changes an order. Off until you switch it on. */
  const ocoState = new Map();          // symbol -> { dir, exits: Map(id -> side) }
  let ocoBusy = false, ocoLast = '', ocoLog = [];
  const isWorking = o => o && [3, 6].includes(+o.status);        // 6 = working, 3 = waiting (inactive bracket leg)
  async function ocoTick() {
    if (ocoBusy) return;
    if (!S.extras.oco || S.extras.allOff) { ocoState.clear(); ocoLast = 'off'; return; }
    const b = currentBroker();
    if (!b || typeof b.orders !== 'function' || typeof b.cancelOrder !== 'function') { ocoLast = 'nobroker'; return; }
    ocoBusy = true;
    try {
      if (typeof b.isConnected === 'function' && !b.isConnected()) { ocoLast = 'nobroker'; return; }
      const pc = await pollPositions();
      if (!pc.ok) { ocoLast = 'nobroker'; return; }                // unsure about positions: do nothing
      const orders = ((await b.orders()) || []).filter(isWorking);
      const byId = new Map(orders.map(o => [String(o.id), o]));
      const toCancel = [];
      for (const p of pc.list) {
        const dir = p.side === -1 || +p.qty < 0 ? -1 : 1, size = Math.abs(+p.qty || 0);
        let st = ocoState.get(p.symbol);
        if (st && st.dir !== dir) {                                   // flipped: old exits would now add to the new position
          for (const [id, side] of st.exits) if (byId.has(id) && side === dir) toCancel.push(byId.get(id));
          st = null;
        }
        if (!st) { st = { dir, exits: new Map() }; ocoState.set(p.symbol, st); }
        for (const o of orders) if (o.symbol === p.symbol && +o.side === -dir && Math.abs(+o.qty || 0) <= size) st.exits.set(String(o.id), +o.side);
        for (const id of [...st.exits.keys()]) if (!byId.has(id)) st.exits.delete(id);   // filled or cancelled already
      }
      for (const [sym, st] of [...ocoState]) {
        if (pc.list.some(p => p.symbol === sym)) continue;
        ocoState.delete(sym);                                         // position closed: cancel what's left of its exits
        for (const id of st.exits.keys()) if (byId.has(id)) toCancel.push(byId.get(id));
      }
      for (const o of toCancel) {
        try {
          await b.cancelOrder(o.id);
          ocoLog.unshift({ at: Date.now(), text: `Cancelled ${o.side === 1 ? 'buy' : 'sell'} ${shortSymbol(o.symbol)} ${o.qty} (the other exit)` });
          console.info('[Wick] cancelled the other exit', o.id);
        } catch (e) { ocoLog.unshift({ at: Date.now(), text: `Couldn't cancel order ${o.id}: ${e && e.message || e}` }); }
      }
      ocoLog = ocoLog.slice(0, 5);
      const n = [...ocoState.values()].reduce((a, st) => a + st.exits.size, 0);
      ocoLast = n ? `Watching ${n} exit${n === 1 ? '' : 's'} on ${[...ocoState.keys()].map(shortSymbol).join(', ')}` : 'ready';
    } catch (e) { ocoLast = 'error'; }
    finally { ocoBusy = false; }
  }
  setInterval(() => { if (S.extras.oco && !S.extras.allOff) ocoTick(); }, 400);

  /* ---- Faster order updates ----
     TradingView's Tradovate connection doesn't stream your orders: it asks Tradovate for orders and positions
     about once a second, which is why fills show up ~1 s late. This shortens that wait.
     - demo-type accounts only (that includes prop accounts), never a live brokerage account
     - only while you're in a trade, have working orders, or just placed an order; normal speed when flat
     - if Tradovate starts answering with errors, it goes back to normal for a minute
     It only changes how often TradingView checks. Orders still go out exactly as before. */
  const fastOrig = new WeakMap(), fastErr = new WeakMap(), fastPulse = new WeakMap();
  let fastBoostUntil = 0, fastBackoffUntil = 0, fastInfo = { state: 'off', ms: 0 };
  function tvRequesters() {
    const out = [];
    try {
      const rq = currentBroker()._brokerConnection._requesters;
      for (const name of ['orders', 'positions']) {
        const x = rq && rq[name];
        const r = x && (typeof x._requestInterval === 'number' ? x : x._requester);
        if (r && typeof r._requestInterval === 'number') out.push(r);
      }
    } catch (e) {}
    return out;
  }
  async function fastTick() {
    const reqs = tvRequesters();
    const b = currentBroker();
    if (!reqs.length) { fastInfo = { state: b ? 'unsupported' : 'nobroker', ms: 0 }; return; }
    for (const r of reqs) if (!fastOrig.has(r)) fastOrig.set(r, r._requestInterval || 1000);
    const want = Math.max(100, +S.extras.fastMs || 0);
    let type = ''; try { type = String(b.currentAccountType() || ''); } catch (e) {}
    let working = 0;
    try { working = ((await b.orders()) || []).filter(o => o && [3, 4, 6].includes(+o.status)).length; } catch (e) {}
    const now = Date.now();
    for (const r of reqs) {                                   // Tradovate pushing back? slow down for a minute
      const n = +r._errorsCount || 0, was = fastErr.get(r);
      if (was != null && n > was) fastBackoffUntil = now + 60000;
      fastErr.set(r, n);
    }
    const active = openPositionQty() > 0 || working > 0 || now < fastBoostUntil;
    let state;
    if (!S.extras.fastMs || S.extras.allOff) state = 'off';
    else if (type && type !== 'demo') state = 'live';
    else if (now < fastBackoffUntil) state = 'backoff';
    else state = active ? 'fast' : 'idle';
    for (const r of reqs) {
      const target = state === 'fast' ? want : fastOrig.get(r);
      if (r._requestInterval !== target) r._requestInterval = target;
    }
    // measured speed: requests per second on the orders checker
    const r0 = reqs[0], pi = +r0._currentPulseIndex || 0, prev = fastPulse.get(r0);
    let ms = fastInfo.ms;
    if (prev && now - prev.at >= 2500) { const d = pi - prev.pi; ms = d > 0 ? Math.round((now - prev.at) / d) : 0; fastPulse.set(r0, { pi, at: now }); }
    else if (!prev) fastPulse.set(r0, { pi, at: now });
    fastInfo = { state, ms };
  }
  setInterval(() => { if (S.extras.fastMs || fastInfo.state === 'fast') fastTick(); }, 500);

  /* ---- End-of-day summary: once a day after the futures close, your P&L and trade count ---- */
  let eodNotice = null;
  function nyNow() { const t = Date.now(), w = new Date(t + nyOffset(t)); return { date: w.toISOString().slice(0, 10), mins: w.getUTCHours() * 60 + w.getUTCMinutes(), dow: w.getUTCDay() }; }
  function eodCheck() {
    const mode = S.extras.eod || 'traded';
    if (mode === 'off' || S.extras.allOff) return;
    const n = nyNow();
    if (n.dow === 0 || n.dow === 6) return;                       // no session close on weekends
    const [hh, mm] = String(S.extras.eodClose || '17:00').split(':').map(Number);
    const close = hh * 60 + (mm || 0);
    if (n.mins < close || n.mins > close + 55) return;            // only within the hour after the close
    let last = ''; try { last = localStorage.getItem('tvwp_eod_last') || ''; } catch (e) {}
    if (last === n.date) return;
    if (day.day !== tradingDay(Date.now())) return;               // today's numbers not loaded yet
    if (mode === 'traded' && !day.trades) return;
    try { localStorage.setItem('tvwp_eod_last', n.date); } catch (e) {}   // one window, one notice
    const pnl = S.extras.streamer ? '' : `${money(day.closedPnl)} · `;
    const text = `Day summary: ${pnl}${day.trades} trade${day.trades === 1 ? '' : 's'}${day.trades ? '' : ' today'}.`;
    eodNotice = { until: Date.now() + 15 * 60000, text };
    playSound('tone:chime');
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        const nt = new Notification('Wick · day summary', { body: text.replace('Day summary: ', ''), tag: 'wick-eod-' + n.date, silent: true });
        nt.onclick = () => { window.focus(); nt.close(); buildUI.open && buildUI.open('home'); };
      }
    } catch (e) {}
  }

  function noteBlockedSymbol() { symNotice = Date.now() + 9000; flashBanner(); riskTick(); }
  function applyLock() {
    const on = blocking() || chartSymBlocked();
    let st = document.getElementById('tvwp-lock');
    if (on && !st && document.documentElement) {
      st = document.createElement('style');
      st.id = 'tvwp-lock';
      st.textContent = LOCK_CSS;
      document.documentElement.appendChild(st);
    } else if (!on && st) st.remove();
    renderBanners();
    renderCounter();
  }
  // Backup for anything the CSS doesn't cover: Buy/Sell items in menus and order dialogs.
  function blockClick(e) {
    const symBlock = !blocking() && chartSymBlocked();
    if (!blocking() && !symBlock) return;
    const el = e.target && e.target.closest && e.target.closest('[role="menuitem"], button, [role="button"], [data-name]');
    if (!el || el.closest('#tvwp-host')) return;
    const txt = (el.textContent || '').trim();
    const dn = el.getAttribute('data-name') || '';
    if (/^(buy|sell)\b/i.test(txt) || /^(place|submit)\s+(order|buy|sell)/i.test(txt) || /order-button|order-panel|place-order/i.test(dn)) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      if (symBlock) noteBlockedSymbol(); else flashBanner();
    }
  }
  for (const ev of ['pointerdown', 'mousedown', 'click']) window.addEventListener(ev, blockClick, true);

  /* ---- order guard: while locked, TradingView turns down new entries however they're placed (buttons, right-click menus,
     the + on the price scale, hotkeys, chart trading). Orders that shrink or close a position always go through, and so does
     closing a position, so you're never stuck in a trade. This only says no; it never places, changes or cancels anything. ---- */
  function entryBlocked() { return !!lockedNow() || !!pendingLock || (!!newsBlock && !S.extras.allOff); }
  // On your last allowed trade: you can manage that trade, but nothing new, and the moment it closes nothing gets through
  // (even before the lock banner appears).
  function lastTradeUsed() {
    const r = S.risk;
    if (!r.lockOn || !(+r.maxTrades > 0) || unlockedToday() || onPaper()) return false;
    const open = realOpen();
    return day.day === tradingDay(Date.now()) && day.trades + open >= +r.maxTrades;
  }
  function orderAllowed(method, o) {
    if (onPaper()) return true;      // Paper Trading is practice: the lockout and limits don't apply to it
    if (!entryBlocked()) {
      if (!lastTradeUsed()) return true;
      if (method === 'reversePosition' || openPositionQty() === 0) return false;
      o = o || {};
      const fresh = posCache.ok && Date.now() - posCache.at < 6000;
      const list = fresh ? posCache.list : (brk.positions || []);
      return !!list.find(x => x && (x.symbol === o.symbol || symRoot(x.symbol) === symRoot(o.symbol))) || !fresh;
    }
    if (method === 'reversePosition') return false;                       // flips into a new trade; closing still works
    if (openPositionQty() === 0) return false;                            // flat: everything would be a new entry
    o = o || {};
    const fresh = posCache.ok && Date.now() - posCache.at < 6000;
    const list = fresh ? posCache.list : (brk.positions || []);
    const p = list.find(x => x && (x.symbol === o.symbol || symRoot(x.symbol) === symRoot(o.symbol)));
    if (!p) return !fresh;                                                // another market = new entry (unless we can't tell)
    const dir = p.side === -1 || +p.qty < 0 ? -1 : 1;
    return +o.side !== dir;                                               // same side = adding to the trade
  }
  function symbolOk(method, o) {
    if (!symList().length) return true;
    if (method === 'reversePosition') {
      const p = posList().find(x => x && (x.id === o || x.id === (o && o.id)));
      return !p || symAllowed(p.symbol);
    }
    o = o || {};
    if (symAllowed(o.symbol)) return true;
    // another market: only orders that shrink or close a position you already have in it
    const p = posList().find(x => x && symRoot(x.symbol) === symRoot(o.symbol) && Math.abs(+x.qty || 0) > 0);
    if (!p) return false;
    const dir = p.side === -1 || +p.qty < 0 ? -1 : 1;
    return +o.side === -dir && Math.abs(+o.qty || 0) <= Math.abs(+p.qty || 0);
  }
  function symMsg(o) {
    return `Wick: you only trade ${symList().join(', ')}. ${symRoot((o && o.symbol) || chartSymbol()) || 'This market'} orders are turned down (closing a position always works).`;
  }
  function guardMsg() {
    const L = lockedNow();
    if (!L && !pendingLock && !newsBlock && lastTradeUsed()) return `Wick: that would go past your max of ${S.risk.maxTrades} trades for today. You can still manage or close the trade you're in.`;
    if (L || pendingLock) return `Wick: trading is locked for today${L ? ` (${L.lockReason})` : ''}. You can still close or reduce your position. New orders unlock at ${new Date(nextSessionStart(Date.now())).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
    return `Wick: new entries are paused around ${newsBlock}.`;
  }
  function guardBroker(b) {
    if (!b || typeof b !== 'object' || b.__tvwpGuard) return;
    try {
      for (const m of ['placeOrder', 'reversePosition']) {
        const orig = b[m];
        if (typeof orig !== 'function') continue;
        b[m] = function (...args) {
          fastBoostUntil = Date.now() + 15000;              // speed up checks so the fill shows sooner
          const symRule = symList().length > 0;
          if (!S.risk.lockOn && !entryBlocked() && !(symRule && !(m === 'placeOrder' && symAllowed((args[0] || {}).symbol)))) return orig.apply(this, args);
          // a rule applies: re-check it right now (positions from the broker, today's trades from the journal), then decide
          journalDirty = true; posCache.at = 0;
          return (S.risk.lockOn ? riskTick() : pollPositions()).catch(() => {}).then(() => {
            if (!symbolOk(m, args[0])) {
              noteBlockedSymbol();
              wickWarn('[Wick] order turned down: not one of your trading symbols');
              throw new Error(symMsg(args[0]));
            }
            if (!orderAllowed(m, args[0])) {
              flashBanner();
              wickWarn('[Wick] order turned down by the lockout');
              throw new Error(guardMsg());
            }
            return orig.apply(this, args);
          });
        };
      }
      Object.defineProperty(b, '__tvwpGuard', { value: true });
    } catch (e) {}
  }

  /* ---- position size ---- */
  const FUTURES = {
    NQ: [0.25, 5], MNQ: [0.25, 0.5], ES: [0.25, 12.5], MES: [0.25, 1.25], YM: [1, 5], MYM: [1, 0.5],
    RTY: [0.1, 5], M2K: [0.1, 0.5], GC: [0.1, 10], MGC: [0.1, 1], SI: [0.005, 25], SIL: [0.005, 5],
    CL: [0.01, 10], MCL: [0.01, 1], NG: [0.001, 10], HG: [0.0005, 12.5], '6E': [0.00005, 6.25], '6B': [0.0001, 6.25],
    '6J': [0.0000005, 6.25], ZB: [0.03125, 31.25], ZN: [0.015625, 15.625], BTC: [5, 25], MBT: [5, 0.5]
  };
  async function tickSpec(symbol) {
    const root = symRoot(symbol);
    if (!String(symbol).includes(':') && FUTURES[root]) return { root, tick: FUTURES[root][0], value: FUTURES[root][1], from: 'table' };
    try {
      const b = currentBroker();
      if (b && typeof b.symbolInfo === 'function' && symbol) {
        const info = await b.symbolInfo(symbol);
        const tick = +info.minTick || +info.pipSize;
        const val = (+info.pipValue || 0) * (tick / (+info.pipSize || tick));
        if (tick && val) return { root, tick, value: val, from: 'broker' };
      }
    } catch (e) {}
    if (FUTURES[root]) return { root, tick: FUTURES[root][0], value: FUTURES[root][1], from: 'table' };
    return { root, tick: 0, value: 0, from: 'none' };
  }
  // Average candle range (ATR 14) of the chart, in price. Used as a "typical stop" when you don't set one.
  let atrCache = { key: '', atr: 0 };
  function chartAtr() {
    try {
      const ms = chartWidget().model().mainSeries();
      const b = ms.bars(), l = b.lastIndex(), f = b.firstIndex();
      if (l === null || f === null || l === undefined) return 0;
      const last = b.valueAt(l);
      const key = `${f}|${l}|${last && last[0]}`;
      if (atrCache.key === key) return atrCache.atr;
      const N = 14, rows = [];
      for (let i = Math.max(f, l - N - 1); i <= l; i++) { const v = b.valueAt(i); if (v) rows.push(v); }
      let sum = 0, n = 0;
      for (let i = 1; i < rows.length; i++) {
        const [, , h, lo] = rows[i], pc = rows[i - 1][4];
        sum += Math.max(h - lo, Math.abs(h - pc), Math.abs(lo - pc)); n++;
      }
      atrCache = { key, atr: n ? sum / n : 0 };
      return atrCache.atr;
    } catch (e) { return 0; }
  }
  const MICRO_OF = { NQ: 'MNQ', ES: 'MES', YM: 'MYM', RTY: 'M2K', GC: 'MGC', CL: 'MCL', SI: 'SIL', BTC: 'MBT' };
  const MINI_OF = Object.fromEntries(Object.entries(MICRO_OF).map(([a, b]) => [b, a]));
  async function calcSize() {
    const r = S.risk;
    let chartSym = '';
    try { chartSym = window.TradingViewApi.activeChart().symbol(); } catch (e) {}
    const sym = r.sizeSym || chartSym;
    const spec = await tickSpec(sym);
    const av = acctValues();
    const riskUsd = r.sizeMode === 'pct' ? ((av && (av.equity || av.balance)) || 0) * (+r.sizePct || 0) / 100 : +r.sizeRisk || 0;
    // the stop: automatic (from the chart's average candle) or your own
    const sameAsChart = !r.sizeSym || symRoot(chartSym) === spec.root || MICRO_OF[symRoot(chartSym)] === spec.root || MINI_OF[symRoot(chartSym)] === spec.root;
    const atr = sameAsChart ? chartAtr() : 0;
    let stopTicks, stopSource;
    if (r.sizeView !== 'classic' && r.simpleManual && +r.simplePts > 0 && spec.tick) {
      stopTicks = Math.max(1, Math.round(+r.simplePts / spec.tick));          // "stop in points" box
      stopSource = 'yours';
    } else if (r.sizeView === 'classic' || r.sizeStopMode === 'manual' || !atr || !spec.tick) {
      stopTicks = +r.sizeStop || 0;
      if (r.sizeUnit === 'points' && spec.tick) stopTicks = stopTicks / spec.tick;
      stopSource = r.sizeView === 'classic' || r.sizeStopMode === 'manual' ? 'yours' : 'fallback';
    } else {
      stopTicks = Math.max(1, Math.round(atr * (+r.sizeAtr || 1) / spec.tick));
      stopSource = 'auto';
    }
    const perContract = stopTicks * spec.value;
    const qty = perContract > 0 ? Math.floor(riskUsd / perContract) : 0;
    // the other size of the same market (micro <-> mini), when there is one
    const otherRoot = MICRO_OF[spec.root] || MINI_OF[spec.root] || null;
    const other = otherRoot && FUTURES[otherRoot] ? { root: otherRoot, value: FUTURES[otherRoot][1] * (spec.tick / FUTURES[otherRoot][0]) } : null;
    const otherQty = other && stopTicks ? Math.floor(riskUsd / (stopTicks * other.value)) : null;
    // a few other stop sizes around the main one
    const mults = [0.5, 1, 2, 3];
    const rows = stopTicks ? mults.map(m => {
      const tk = Math.max(1, Math.round(stopTicks * m));
      return { ticks: tk, points: tk * spec.tick, qty: Math.floor(riskUsd / (tk * spec.value)), otherQty: other ? Math.floor(riskUsd / (tk * other.value)) : null, main: m === 1 };
    }) : [];
    return { sym, spec, riskUsd, stopTicks, stopSource, atr, perContract, qty, actual: qty * perContract, other, otherQty, rows,
      needsEquity: r.sizeMode === 'pct' && !(av && (av.equity || av.balance)) };
  }

  /* ---- which account is this? Each account keeps its own rules (an evaluation and the funded account you get after
     passing are different accounts). A new account is recognised from its name, e.g. MyFundedFutures:
     MFFUEV… = evaluation, MFFUSF… = sim funded, then the plan (BLDR = Builder, PRO, RPD = Rapid …). ---- */
  const PROP_RULE_KEYS = ['preset', 'presetAuto', 'mllLow', 'start', 'dd', 'ddType', 'stopAtStart', 'stopOffset', 'daily', 'target', 'maxQty', 'consistency', 'pnlOnly'];
  function acctDecode(name) {
    const n = String(name || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const r = { firm: '', phase: '', plan: '' };
    if (/^MFFU/.test(n)) {
      const m = n.slice(4);
      r.firm = 'MyFundedFutures';
      r.phase = /^EV/.test(m) ? 'eval' : /^(SF|LV|LIVE|FUND)/.test(m) ? 'funded' : '';
      r.plan = /BLDR|BUILD/.test(m) ? 'mffubuilder' : /RPD|RAPID/.test(m) ? 'mffurapid' : /PRO/.test(m) ? 'mffupro' : '';
    } else {
      if (/LUCID/.test(n)) r.firm = 'Lucid Trading'; else if (/TOPSTEP/.test(n)) r.firm = 'Topstep'; else if (/^TPT|TAKEPROFIT/.test(n)) r.firm = 'Take Profit Trader';
      else if (/TRADEIFY|^TDFY/.test(n)) r.firm = 'Tradeify'; else if (/FUNDEDNEXT|^FNF/.test(n)) r.firm = 'FundedNext Futures';
      r.phase = /EVAL|COMBINE|CHALLENGE|TEST/.test(n) ? 'eval' : /FUNDED|EXPRESS|XFA|^PA|LIVE/.test(n) ? 'funded' : '';
    }
    return r;
  }
  const SIZES_OF = plan => [...new Set(Object.values(PROP_PRESETS).filter(v => v.plan === plan).map(v => v.start))];
  let propNotice = null;   // { until, text }
  // the preset for this account: firm, stage and plan from its name; size from its balance (or the rules you had);
  // what's missing comes from the account you were on (passing an evaluation gives a funded account of the same plan)
  function propDetect(av, p, isNew) {
    const dc = acctDecode(av.accountName || av.account), prev = PROP_PRESETS[p.preset];
    let plan = dc.plan || (prev && (!dc.firm || prev.firm === dc.firm) ? prev.plan : '');
    if (plan === 'mffubuilder' && p.mllLow) plan = 'mffubuilder15';      // Builder 50K bought with the $1,500 max loss option
    if (plan === 'mffubuilder15' && !p.mllLow) plan = 'mffubuilder';
    const phase = dc.phase || (isNew && prev && prev.plan === plan && prev.phase === 'eval' && p.curAcct ? 'funded' : prev && prev.plan === plan ? prev.phase : '') || 'eval';
    const pnl = shownIsPnl(av.balance, p.start || 50000);
    const ref = pnl ? (+p.start || 50000) : av.balance;
    const sizes = plan ? SIZES_OF(plan) : [];
    let start = sizes.length ? sizes.reduce((a, b) => Math.abs(b - ref) < Math.abs(a - ref) ? b : a) : (pnl ? +p.start || 50000 : Math.round(av.balance / 1000) * 1000);
    if (!pnl && Math.abs(start - av.balance) > start * 0.15) start = Math.round(av.balance / 1000) * 1000;
    const key = plan ? `${plan}${phase === 'funded' && !/direct/.test(plan) ? '-f' : ''}-${start / 1000}` : '';
    return { dc, phase, pnl, start, key: PROP_PRESETS[key] ? key : '', pr: PROP_PRESETS[key] || null };
  }
  function propUse(p, det) {   // put the detected preset's rules in
    if (!det.pr) return false;
    if (p.preset === det.key && ['start', 'dd', 'ddType', 'daily', 'target', 'consistency'].every(k => String(det.pr[k]) === String(p[k]))) return false;
    p.preset = det.key; for (const k of ['start', 'dd', 'ddType', 'stopAtStart', 'stopOffset', 'daily', 'target', 'maxQty', 'consistency']) p[k] = det.pr[k];
    return true;
  }
  // Some firms' accounts show only your profit / loss as the balance (MyFundedFutures Builder and Flex sim funded start at $0).
  // Then Wick counts your balance as start + what's shown.
  function shownIsPnl(bal, start) { return isFinite(bal) && +start >= 5000 && Math.abs(bal) < +start * 0.4; }
  function propSync(av) {
    const p = S.prop;
    if (!p.on || !av || av.paper || !av.account || !isFinite(av.balance) || av.nameWait) return;   // (wait a moment for the account's name)
    p.acctNames = p.acctNames || {}; if (av.accountName && p.acctNames[av.account] !== av.accountName) p.acctNames[av.account] = av.accountName;
    const id = av.account; p.accts = p.accts || {};
    let changed = false, note = '';
    if (p.curAcct !== id) {
      if (p.curAcct && p.accts[p.curAcct]) for (const k of PROP_RULE_KEYS) p.accts[p.curAcct][k] = p[k];   // keep the old account's rules
      let prof = p.accts[id];
      if (!prof) {
        // a new account: work out firm, stage, plan and size, starting from the account you were on
        const det = propDetect(av, p, true), pr = det.pr, key = det.key, pnl = det.pnl, dc = det.dc, phase = det.phase;
        prof = { auto: true, seen: Date.now() };
        for (const k of PROP_RULE_KEYS) prof[k] = p[k];
        prof.presetAuto = true;
        if (pr) { prof.preset = key; for (const k of ['start', 'dd', 'ddType', 'stopAtStart', 'stopOffset', 'daily', 'target', 'maxQty', 'consistency']) prof[k] = pr[k]; }
        else { prof.preset = ''; prof.start = det.start; }
        prof.pnlOnly = pnl;
        p.accts[id] = prof;
        // say so only when something changed (a recognised account, a profit / loss balance, or a switch from another account)
        if ((pr && key !== p.preset) || pnl || p.curAcct) note = `New account ${av.accountName || id}: ${pr ? pr.name : `${dc.firm || 'prop account'} ${phase === 'funded' ? '(funded)' : '(evaluation)'}`}. Wick switched to its rules${pnl ? `, and counts your balance as $${(+prof.start).toLocaleString()} + the profit / loss TradingView shows` : ''}. Check Prop settings if anything's off.`;
      }
      for (const k of PROP_RULE_KEYS) if (k in prof) p[k] = prof[k];
      p.curAcct = id; changed = true;
    }
    // the balance turns out to be profit / loss only (or stops being so): switch, once
    const pnlNow = shownIsPnl(av.balance, p.start);
    if (!!p.pnlOnly !== pnlNow && (pnlNow || Math.abs(av.balance - +p.start) < +p.start * 0.4)) {
      p.pnlOnly = pnlNow; changed = true;
      if (!note) note = pnlNow ? `Your account shows only profit / loss as its balance. Wick now counts it as $${(+p.start).toLocaleString()} + what's shown.` : '';
    }
    // Auto-detect (the default): the preset follows the account, also for accounts Wick already knew
    if (!changed && !rulesFrozen()) {
      const det = propDetect(av, p, false);
      if (propUse(p, det)) { changed = true; if (!note) note = `Prop preset for ${av.accountName || id}: ${det.pr.name} (detected). Pick another one in Prop settings if it's wrong.`; }
      else if (!det.pr && p.preset) { p.presetAuto = false; changed = true; }   // can't tell this account's plan: keep the preset you picked
    }
    p.lastAcct = id;   // the Wick app window (no account of its own) shows this account's rules
    if (p.accts[id]) for (const k of PROP_RULE_KEYS) p.accts[id][k] = p[k];   // edits in Prop settings stay with this account
    if (changed) {
      save('prop');
      if (note) {
        const pr2 = PROP_PRESETS[p.preset];
        propNotice = { until: Date.now() + 45000, text: `Prop: ${pr2 ? pr2.name : id}${p.pnlOnly ? ` · balance = $${(+p.start).toLocaleString()} + P&L` : ''}` };
        bridgeSend({ t: 'notify', key: 'prop-acct-' + id, title: 'Wick: prop account', body: note });
      }
      setTimeout(propVoidWrongLock, 0);
    }
  }
  // a prop lock that came from the wrong rules (before the account was recognised) is lifted once the right rules don't
  // call for it. Not an early unlock: a real limit later today still locks.
  function propVoidWrongLock() {
    const L = lockedNow();
    if (!L || !/^(Prop |Only \$.* prop max loss)/.test(L.lockReason || '')) return;
    const ps = propState(acctValues()), p = S.prop;
    if (ps.eq === null) return;
    const atMax = +p.dd > 0 && ps.toFloor !== null && ps.toFloor <= 0;
    const dailyHit = ps.daily > 0 && ps.dailyUsed >= ps.daily;
    if (atMax || dailyHit) return;
    const st = riskLoad(); st.unlocked = true; st.unlockedAt = Date.now(); st.autoVoid = true; riskSave(st);
    bc && bc.postMessage({ type: 'risk' }); applyLock(); lockFileWrite();
    const before = propNotice && propNotice.until > Date.now() ? propNotice.text + ' · ' : '';
    propNotice = { until: Date.now() + 45000, text: before + 'lock lifted (it came from the wrong rules)' };
    bridgeSend({ t: 'notify', key: 'prop-unlock-' + Date.now(), title: 'Wick: lock lifted', body: `"${L.lockReason}" came from the wrong account rules. With this account's rules you're inside your limits.` });
  }
  // a rule you change by hand stays (the preset stops following the account); in the Wick app window (no account of its
  // own) edits go to the account last connected in TradingView
  function propHandEdit(sec, key) {
    if (sec !== 'prop') return;
    if (['start', 'dd', 'ddType', 'stopAtStart', 'stopOffset', 'daily', 'target', 'maxQty', 'consistency'].includes(key)) S.prop.presetAuto = false;
    propEditSync();
  }
  function propEditSync() {
    const p = S.prop, id = p.curAcct || p.lastAcct;
    if (id && p.accts && p.accts[id]) for (const k of PROP_RULE_KEYS) p.accts[id][k] = p[k];
  }
  function propViewLast() {   // Wick app window: show the rules of the account last connected in TradingView
    const p = S.prop, pa = !p.curAcct && p.lastAcct && p.accts && p.accts[p.lastAcct];
    if (pa) for (const k of PROP_RULE_KEYS) if (k in pa) p[k] = pa[k];
  }
  // TradingView windows tell the Wick app window (no trading account of its own) which account is connected, its rules and
  // its live numbers; the app window shows those instead of the last account it remembers
  let remoteProp = null, propSentSig = '', propSentAt = 0;
  function propBroadcast() {
    if (WICK_HOME || !S.prop.on || !bridge.up) return;
    const av = acctValues(); if (!av || av.paper || !av.account) return;
    const ps = propState(av), rules = {}; for (const k of PROP_RULE_KEYS) rules[k] = S.prop[k];
    const data = { acct: av.account, name: av.accountName || '', rules, ps, at: Date.now() }, sig = JSON.stringify({ ...data, at: 0 });
    if (sig === propSentSig && Date.now() - propSentAt < 5000) return;
    propSentSig = sig; propSentAt = Date.now(); bridgeSend({ t: 'prop', data });
  }
  const remotePropFresh = () => WICK_HOME && remoteProp && Date.now() - remoteProp.got < 20000 ? remoteProp.data : null;
  function propLiveState() {
    const rp = remotePropFresh();
    if (rp) { const p = S.prop; for (const k of PROP_RULE_KEYS) if (k in rp.rules) p[k] = rp.rules[k]; p.lastAcct = rp.acct; if (rp.name) { p.acctNames = p.acctNames || {}; p.acctNames[rp.acct] = rp.name; } return rp.ps; }
    return propState(acctValues());
  }
  function propState(av) {
    const p = S.prop;
    // TradingView Paper Trading isn't your prop account: nothing is tracked or enforced there
    if (av && av.paper) return { paper: true, days: {}, today: tradingDay(Date.now()), eq: null, bal: null, floor: null, toFloor: null, ddLeftPct: null, profit: null, todayProfit: null, target: +p.target || 0, dailyUsed: 0, daily: +p.daily || 0, qty: 0, maxQty: +p.maxQty || 0 };
    const st = riskLoad();
    const acct = (av && av.account) || 'default';
    const ps = (st.prop && st.prop[acct]) || { peak: +p.start, eodPeak: +p.start, lastDay: tradingDay(Date.now()), dayStart: null, pnlMode: !!p.pnlOnly, dsv: 2 };
    // numbers saved before the balance was known to be profit / loss only (or the other way round): convert them once
    if (!!ps.pnlMode !== !!p.pnlOnly && +p.start > 0) {
      const d = p.pnlOnly ? +p.start : -(+p.start);
      for (const k of ['dayStart', 'lastBal']) if (isFinite(ps[k])) ps[k] += d;
      const fix = v => p.pnlOnly ? (isFinite(v) && v > +p.start * 0.5 ? v : +p.start) : (isFinite(v) && v < +p.start * 0.5 ? v : 0);
      ps.peak = fix(ps.peak); ps.eodPeak = fix(ps.eodPeak);
      if (ps.days) delete ps.days[tradingDay(Date.now())];
      ps.pnlMode = !!p.pnlOnly;
    }
    const eq = av && isFinite(av.equity) ? av.equity : null;
    const bal = av && isFinite(av.balance) ? av.balance : eq;
    const today = tradingDay(Date.now());
    if (ps.lastDay !== today) {          // new trading day: end-of-day high-water mark uses yesterday's close
      if (isFinite(ps.lastBal)) ps.eodPeak = Math.max(ps.eodPeak, ps.lastBal);
      ps.lastDay = today; ps.dayStart = bal; ps.dsv = 2;
    }
    if (ps.dayStart === null && bal !== null) ps.dayStart = bal;
    // Today's start is the account's own balance when Wick first saw it today: the account is the truth. (1.8.20-1.8.22
    // also counted Wick's journal, whose trades can belong to another account or session, and could show a loss that
    // didn't happen; a day started under that is re-based once on the account's balance.)
    if (ps.dsv !== 2) { if (bal !== null) ps.dayStart = bal; ps.dsv = 2; }
    if (eq !== null) ps.peak = Math.max(ps.peak, eq);
    if (bal !== null) ps.lastBal = bal;
    // closed profit per trading day, for the consistency rule (keeps the last 180 days)
    if (bal !== null && ps.dayStart !== null) {
      ps.days = ps.days || {};
      ps.days[today] = Math.round((bal - ps.dayStart) * 100) / 100;
      const ks = Object.keys(ps.days);
      if (ks.length > 180) for (const k of ks.sort().slice(0, ks.length - 180)) delete ps.days[k];
    }
    st.prop = st.prop || {}; st.prop[acct] = ps; riskSave(st);
    const base = p.ddType === 'intraday' ? ps.peak : p.ddType === 'eod' ? ps.eodPeak : +p.start;
    let floor = base - (+p.dd || 0);
    if (p.ddType !== 'static' && p.stopAtStart) floor = Math.min(floor, +p.start + (+p.stopOffset || 0));   // trailing stops at the starting balance (+ an offset some firms use)
    const toFloor = eq !== null ? eq - floor : null;
    const dailyUsed = ps.dayStart !== null && eq !== null ? Math.max(0, ps.dayStart - eq) : 0;
    const qty = openPositionQty();
    return { days: ps.days || {}, today, eq, bal, floor, toFloor, ddLeftPct: toFloor !== null && +p.dd ? Math.max(0, Math.min(1, toFloor / +p.dd)) : null,
      profit: eq !== null ? eq - +p.start : null, todayProfit: eq !== null && ps.dayStart !== null ? eq - ps.dayStart : null, target: +p.target || 0, dailyUsed, daily: +p.daily || 0, qty, maxQty: +p.maxQty || 0 };
  }

  /* ---- firm presets: one pick fills in the account's rules (still editable after) ---- */
  // Evaluation-phase rules, from public sources (Nov 2026). maxQty is in micros (1 mini = 10 micros).
  // [size, target, max loss, daily loss, max micros]
  const PRESET_FIRMS = [
    { firm: 'Lucid Trading', plans: [
      { id: 'lucidflex', plan: 'Lucid Flex', ddType: 'eod', off: 100, cons: 50, sizes: [[25, 1250, 1000, 0, 20], [50, 3000, 2000, 0, 40], [100, 6000, 3000, 0, 60], [150, 9000, 4500, 0, 100]] },
      { id: 'lucidpro', plan: 'Lucid Pro', ddType: 'eod', off: 100, cons: 0, sizes: [[25, 1250, 1000, 0, 20], [50, 3000, 2000, 1200, 40], [100, 6000, 3000, 1800, 60], [150, 9000, 4500, 2700, 100]] },
      { id: 'luciddirect', plan: 'Lucid Direct (funded)', ddType: 'eod', off: 100, cons: 20, sizes: [[25, 0, 1000, 600, 0], [50, 0, 2000, 1200, 0], [100, 0, 3500, 1800, 0], [150, 0, 4500, 2700, 0]] }
    ] },
    { firm: 'Topstep', plans: [
      { id: 'topstep', plan: 'Topstep Combine', ddType: 'eod', off: 0, cons: 50, sizes: [[50, 3000, 2000, 0, 50], [100, 6000, 3000, 0, 100], [150, 9000, 4500, 0, 150]] }
    ] },
    { firm: 'Take Profit Trader', plans: [
      { id: 'tpt', plan: 'TPT Test', ddType: 'eod', off: 0, cons: 50, sizes: [[25, 1500, 1500, 0, 30], [50, 3000, 2000, 0, 60], [75, 4500, 2500, 0, 90], [100, 6000, 3000, 0, 120], [150, 9000, 4500, 0, 150]] }
    ] },
    { firm: 'MyFundedFutures', plans: [
      { id: 'mffurapid', plan: 'MFFU Rapid', ddType: 'eod', off: 100, cons: 50, sizes: [[25, 1500, 1000, 0, 30], [50, 3000, 2000, 0, 50], [100, 6000, 3000, 0, 100], [150, 9000, 4500, 0, 150]] },
      { id: 'mffupro', plan: 'MFFU Pro', ddType: 'eod', off: 100, cons: 50, sizes: [[50, 3000, 2000, 0, 50], [100, 6000, 3000, 0, 100], [150, 9000, 4500, 0, 150]] },
      { id: 'mffubuilder', plan: 'MFFU Builder', ddType: 'eod', off: 0, cons: 0, sizes: [[25, 1500, 1000, 600, 20], [50, 3000, 2000, 1000, 40]] },
      { id: 'mffubuilder15', plan: 'MFFU Builder ($1,500 max loss)', ddType: 'eod', off: 0, cons: 0, sizes: [[50, 3000, 1500, 1000, 40]] }
    ] },
    { firm: 'Tradeify', plans: [
      { id: 'tradeifyselect', plan: 'Tradeify Select', ddType: 'eod', off: 100, cons: 40, sizes: [[25, 1500, 1000, 0, 10], [50, 3000, 2000, 0, 40], [100, 6000, 3000, 0, 80], [150, 9000, 4500, 0, 120]] },
      { id: 'tradeifygrowth', plan: 'Tradeify Growth', ddType: 'eod', off: 100, cons: 0, sizes: [[25, 1500, 1000, 600, 10], [50, 3000, 2000, 1250, 40], [100, 6000, 3500, 2500, 80], [150, 9000, 5000, 3750, 120]] }
    ] },
    { firm: 'FundedNext Futures', plans: [
      { id: 'fnlegacy', plan: 'FundedNext Legacy', ddType: 'eod', off: 0, cons: 40, sizes: [[25, 1250, 1000, 0, 0], [50, 3000, 2000, 0, 0], [100, 6000, 3000, 0, 0]] },
      { id: 'fnrapid', plan: 'FundedNext Rapid', ddType: 'eod', off: 0, cons: 0, sizes: [[25, 1500, 1000, 0, 0], [50, 3000, 2000, 0, 0], [100, 5000, 2500, 0, 0]] }
    ] }
  ];
  // after you pass: the funded (sim funded) account keeps the max loss limit, daily loss limit and size; no profit target.
  // Consistency once funded, where the firm has one (LucidPro 40%); the others have none.
  const FUNDED_CONS = { lucidpro: 40 };
  const PROP_PRESETS = {};
  for (const f of PRESET_FIRMS) for (const pl of f.plans) for (const [k, target, dd, daily, maxQty] of pl.sizes) {
    const direct = /direct/.test(pl.id);
    PROP_PRESETS[`${pl.id}-${k}`] = { firm: f.firm, plan: pl.id, phase: direct ? 'funded' : 'eval', name: `${pl.plan} ${k}K${direct ? '' : ' (evaluation)'}`, start: k * 1000, dd, ddType: pl.ddType, stopAtStart: true, stopOffset: pl.off, daily, target, maxQty, consistency: pl.cons };
    if (!direct) PROP_PRESETS[`${pl.id}-f-${k}`] = { firm: f.firm, plan: pl.id, phase: 'funded', name: `${pl.plan} ${k}K (${f.firm === 'MyFundedFutures' ? 'sim funded' : 'funded'})`, start: k * 1000, dd, ddType: pl.ddType, stopAtStart: true, stopOffset: pl.off, daily, target: 0, maxQty, consistency: FUNDED_CONS[pl.id] || 0 };
  }
  const presetOptions = () => '<option value="auto">Auto-detect from your account</option><option value="">Custom</option>' + PRESET_FIRMS.map(f =>
    `<optgroup label="${f.firm}">${Object.entries(PROP_PRESETS).filter(([, v]) => v.firm === f.firm).map(([key, v]) => `<option value="${key}">${v.name}</option>`).join('')}</optgroup>`).join('');
  function applyPreset(key) {
    const pr = PROP_PRESETS[key];
    S.prop.preset = pr ? key : '';
    if (!pr) return;
    for (const k of ['start', 'dd', 'ddType', 'stopAtStart', 'stopOffset', 'daily', 'target', 'maxQty', 'consistency']) S.prop[k] = pr[k];
    S.prop.on = true;
  }

  /* ---- consistency rule: your best day can be at most C% of your total profit ----
     need  = total profit you'll need so your best day fits the rule (the target, or more if a big day pushed it up)
     cap   = the most you can make today without raising "need"
     plan  = how to split what's left across the days you want, staying under the cap with a 10% cushion */
  function consPlan(ps) {
    const p = S.prop, C = (+p.consistency || 0) / 100, T = Math.max(0, +p.target || 0);
    if (!(C > 0 && C < 1) || !T) return null;
    const days = (ps && ps.days) || {}, today = ps ? ps.today : tradingDay(Date.now());
    let best = Math.max(0, +p.bestDay || 0), bestWhen = best > 0 ? 'entered' : '';
    for (const [d, v] of Object.entries(days)) if (String(d) !== String(today) && v > best) { best = v; bestWhen = d; }
    const todayP = +days[today] || 0;
    const profit = ps && ps.bal !== null && ps.bal !== undefined ? ps.bal - +p.start : 0;     // closed profit
    const bestAll = Math.max(best, todayP);
    const need = Math.max(T, bestAll / C);
    const cap = Math.max(C * T, best);
    const left = Math.max(0, need - profit);
    const dayMax = C * need;                                         // no single day above this
    // today already has todayP in it, so today can only add up to the room left (none if you're locked for the day)
    const live = !!(ps && ps.eq !== null);
    const room = live && !lockedNow() ? Math.max(0, dayMax * 0.9 - Math.max(0, todayP)) : 0;
    const useToday = live && room >= Math.min(left, dayMax * 0.15);   // skip today if only crumbs are left
    const todayRoomMax = Math.max(0, dayMax - Math.max(0, todayP));     // today, right at the cap
    const fastest = left <= 0 ? 0 : useToday ? (left <= todayRoomMax ? 1 : 1 + Math.ceil((left - todayRoomMax) / dayMax - 1e-9)) : Math.ceil(left / dayMax - 1e-9);
    let n = 0;
    const plan = [];
    if (left > 0) {
      const fullDays = rest => Math.ceil(rest / (dayMax * 0.9) - 1e-9);
      const comfy = useToday ? (left <= room ? 1 : 1 + fullDays(left - room)) : fullDays(left);
      n = Math.max(1, +p.planDays > 0 ? Math.round(+p.planDays) : comfy);
      let rest = left, tot = profit;
      for (let i = 0; i < n; i++) {
        const isToday = useToday && i === 0;
        const daysLeft = n - i;
        let g = rest / daysLeft;
        if (isToday && daysLeft > 1) g = Math.min(g, room);   // (a 1-day plan shows the full amount, with the warning)
        tot += g; rest -= g;
        plan.push({ label: isToday ? 'Day 1 (today)' : `Day ${i + 1}${!live || useToday || i ? '' : ' (next session)'}`, goal: g, total: tot });
      }
    }
    const per = plan.length ? plan[plan.length - 1].goal : 0;
    return { C, T, best, bestWhen, todayP, profit, need, cap, left, dayMax, fastest, n, per, plan,
      tooFew: n > 0 && n < fastest, over: plan.some(d => d.goal > dayMax + 0.5 || (d.label.startsWith('Today') && d.goal + todayP > dayMax + 0.5)),
      pct: profit > 0 ? bestAll / profit : null, ok: profit >= need };
  }

  /* ---- economic news (TradingView's own calendar) ---- */
  let newsEvents = [], newsFetchedAt = 0, newsTriedAt = 0, newsBusy = false, newsWarned = {};
  async function fetchNews() {
    if (!S.news.on || newsBusy) return;
    newsBusy = true; newsTriedAt = Date.now();
    try {
      const from = new Date(Date.now() - 6 * 3600000).toISOString(), to = new Date(Date.now() + 8 * 86400000).toISOString();
      // the Wick app window isn't on tradingview.com, so the app fetches the calendar for it
      const q = `from=${from}&to=${to}&countries=US`;
      const r = await fetch(WICK_HOME ? `${BRIDGE_HTTP}/news?${q}` : `https://economic-calendar.tradingview.com/events?${q}`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      newsEvents = ((j && j.result) || []).map(e => ({ id: e.id, title: e.title, time: Date.parse(e.date), imp: e.importance,
        forecast: e.forecast, previous: e.previous, actual: e.actual, currency: e.currency })).filter(e => isFinite(e.time)).sort((a, b) => a.time - b.time);
      newsFetchedAt = Date.now();
    } catch (e) {
      if (!newsFetchedAt) wickWarn('[Wick] news calendar unavailable, will retry in 5 minutes');
    } finally { newsBusy = false; }
  }
  function newsList() {
    const min = S.news.medium ? 0 : 1;
    return newsEvents.filter(e => e.imp >= min);
  }
  function fmtCountdown(ms) {
    const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return h ? `${h}h ${m}m` : `${m}:${String(sec).padStart(2, '0')}`;
  }

  /* ---- the main check, once a second ---- */
  let banners = [];
  function money(v) { return (v < 0 ? '−' : v > 0 ? '+' : '') + '$' + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function hideMoney(txt) { return S.extras.streamer ? txt.replace(/[+−\-]?\$[\d,]+(\.\d+)?/g, '•••••') : txt; }
  async function riskTick() {
    if (pageClosing) return;
    if ((S.risk.lockOn || S.risk.newsLock || S.prop.on) && Date.now() - posCache.at > 1500) await pollPositions();
    await refreshDay();
    captureStops().catch(() => {});
    guardBroker(currentBroker());
    lockFileSync();
    const r = S.risk, out = [];
    let flat = openPositionQty() === 0;
    // daily limits (keep running with "Turn everything off": that switch is for looks, not for your rules)
    if (!r.lockOn) pendingLock = '';
    if (r.lockOn) {
      const lossHit = +r.maxLoss > 0 && day.pnl <= -Math.abs(+r.maxLoss);
      const tradesHit = +r.maxTrades > 0 && day.trades >= +r.maxTrades && flat;
      const profitHit = +r.profitLock > 0 && day.closedPnl >= +r.profitLock && flat;
      const reason = lossHit ? `Daily loss limit hit (${money(day.pnl)} of ${money(-Math.abs(+r.maxLoss))})`
        : tradesHit ? `Max ${r.maxTrades} trades for today reached` : profitHit ? `Profit goal reached (${money(day.closedPnl)}). Lock it in.` : '';
      if (reason && !lockedNow() && !unlockedToday()) {
        // check the broker right now before locking, so a fill from a second ago isn't missed
        if (flat && Date.now() - posCache.at > 300) { await pollPositions(); flat = openPositionQty() === 0; }
        if (flat) setLock(reason);
        else pendingLock = reason;
      } else pendingLock = '';
    }
    // prop account: reaching the firm's max loss limit or daily loss limit locks you until 6 PM ET,
    // even with the Limits lockout off. In a trade you can still close it; the lock starts once you're flat.
    if (S.prop.on) {
      const ps0 = propState(acctValues()), p = S.prop;
      if (ps0.eq !== null) {
        const buf = 0;
        const atMax = +p.dd > 0 && ps0.toFloor !== null && ps0.toFloor <= buf;
        const dailyHit = ps0.daily > 0 && ps0.dailyUsed >= ps0.daily;
        // a balance far below the floor can't be real (the firm closes the account at the floor): the rules don't fit
        // this account, so don't lock on them; say so instead
        const misfit = ps0.toFloor !== null && +p.dd > 0 && ps0.toFloor < -(+p.dd);
        if (misfit) { propNotice = { until: Date.now() + 15000, text: `Prop rules don't match this account (balance ${money(ps0.eq).replace(/^\+/, '')}, max loss limit ${money(ps0.floor).replace(/^\+/, '')}). Wick isn't locking on them. Check Prop settings.` }; }
        const preason = misfit ? '' : atMax ? (ps0.toFloor <= 0 ? `Prop max loss limit reached (${money(ps0.floor).replace(/^\+/, '')})` : `Only ${money(ps0.toFloor).replace(/^\+/, '')} left before your prop max loss limit`)
          : dailyHit ? `Prop daily loss limit hit (${money(-ps0.dailyUsed)} of ${money(-ps0.daily)})` : '';
        if (preason && !lockedNow() && !unlockedToday()) {
          if (flat && Date.now() - posCache.at > 300) { await pollPositions(); flat = openPositionQty() === 0; }
          if (flat) setLock(preason);
          else if (!pendingLock) pendingLock = preason;
        }
      }
    }
    // consistency cap: optionally stop for the day once today's closed profit reaches the cap
    if (false) {
      const cp = consPlan(propState(acctValues()));
      if (cp && cp.todayP > 0 && cp.todayP >= cp.cap && !lockedNow() && !unlockedToday()) {
        const why = `Consistency cap reached for today (${money(cp.todayP)} of ${money(cp.cap).replace(/^\+/, '')})`;
        if (flat && Date.now() - posCache.at > 300) { await pollPositions(); flat = openPositionQty() === 0; }
        if (flat) setLock(why); else if (!pendingLock) pendingLock = why;
      }
    }
    try { propBroadcast(); } catch (e) {}
    eodCheck();
    if (eodNotice && eodNotice.until > Date.now()) out.push({ kind: 'info', act: 'share', text: eodNotice.text });
    if (propNotice && propNotice.until > Date.now()) out.push({ kind: 'info', text: propNotice.text });
    // a newer Wick is ready: one Windows notification per version (click it to reload TradingView) instead of a banner over the chart
    if (VIA_CDP && bridge.up && bridge.status && bridge.status.scriptVersion && newerVer(bridge.status.scriptVersion, VERSION) && bridge.reloadNoted !== bridge.status.scriptVersion) {
      bridge.reloadNoted = bridge.status.scriptVersion;
      bridgeSend({ t: 'notify', key: 'wick-reload-' + bridge.status.scriptVersion, reload: true, title: `Wick ${bridge.status.scriptVersion} is ready`, body: 'Click here to reload TradingView and use it (or press Ctrl+R in TradingView).' });
    }
    const L = lockedNow();
    if (L) out.push({ kind: 'lock', text: `🔒 Done for today: ${L.lockReason}. Unlocks at ${new Date(nextSessionStart(Date.now())).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` });
    else if (pendingLock) out.push({ kind: 'bad', text: `⚠ ${pendingLock}. Close your position. You can't add to it, and new orders lock once you're flat.` });
    if (symNotice > Date.now() && chartSymBlocked()) {
      const cs = chartSymbol(), sw = symSwap(cs);
      out.push({ kind: 'warn', act: sw ? 'swap' : '', swap: sw, text: `You're on ${symRoot(cs)}. You only trade ${symList().join(', ')}.` });
    }
    if (r.lockOn && S.rec.folderOn && folder.status === 'needs') out.push({ kind: 'info', act: 'folder', text: 'Allow access to your Journal folder so the lockout stays in step with the desktop app.' });
    if (r.lockOn && !L && !pendingLock) {
      if (+r.maxLoss > 0 && day.pnl <= -Math.abs(+r.maxLoss) * (+r.warnPct || 80) / 100)
        out.push({ kind: 'warn', text: `Careful: ${money(day.pnl)} today, limit is ${money(-Math.abs(+r.maxLoss))}.` });
    }
    // prop rules
    if (S.prop.on && !S.extras.allOff) {
      const ps = propState(acctValues());
      if (ps.eq === null) { /* not connected: shown on the Prop tracker page only, not on the chart */ }
      else {
        const p = S.prop;
        const quiet = !!(lockedNow() || pendingLock);   // the lock banner already says it
        if (quiet) {}
        else if (ps.toFloor !== null && ps.toFloor <= 0) out.push({ kind: 'bad', text: `Prop: at the max loss limit (${money(ps.floor).replace(/^\+/, '')}).` });
        else if (ps.ddLeftPct !== null && ps.ddLeftPct < 0.25) out.push({ kind: ps.ddLeftPct < 0.1 ? 'bad' : 'warn', text: `Prop: only ${money(ps.toFloor).replace(/^\+/, '')} left before the max loss limit.` });
        if (!quiet && ps.daily && ps.dailyUsed >= ps.daily * 0.8) out.push({ kind: ps.dailyUsed >= ps.daily ? 'bad' : 'warn', text: `Prop: daily loss ${money(-ps.dailyUsed)} of ${money(-ps.daily)}.` });
        const cp = consPlan(ps);
        if (cp && !quiet && cp.todayP > 0 && cp.todayP >= cp.cap * 0.8)
          out.push({ kind: cp.todayP >= cp.cap ? 'bad' : 'warn', text: cp.todayP >= cp.cap
            ? `Prop consistency: ${money(cp.todayP)} today is over your ${money(cp.cap).replace(/^\+/, '')} cap. You now need ${money(cp.need).replace(/^\+/, '')} total.`
            : `Prop consistency: ${money(cp.todayP)} today, cap is ${money(cp.cap).replace(/^\+/, '')}. Going over raises the profit you need.` });
        if (ps.maxQty && ps.qty > ps.maxQty) out.push({ kind: 'bad', text: `Prop: ${ps.qty} contracts open, max allowed is ${ps.maxQty}.` });
        if (ps.target && ps.profit >= ps.target) {
          if (cp && !cp.ok) out.push({ kind: 'warn', text: `Profit today: ${money(ps.todayProfit ?? 0)} · target reached, but the consistency rule needs ${money(cp.need).replace(/^\+/, '')} total.` });
          else out.push({ kind: 'good', text: `Profit today: ${money(ps.todayProfit ?? 0)} · prop target reached` });
        }
      }
    }
    // news
    newsBlock = '';
    if (S.news.on && !S.extras.allOff) {
      if (Date.now() - newsFetchedAt > 30 * 60000 && Date.now() - newsTriedAt > 5 * 60000) fetchNews();
      const now = Date.now(), around = (+S.news.around || 0) * 60000;
      const hi = newsEvents.filter(e => e.imp >= 1);
      for (const e of newsList()) {
        const dt = e.time - now;
        if (dt > -2 * 60000 && dt <= (+S.news.mins || 15) * 60000) {
          const live = dt <= 0;
          out.push({ kind: live ? 'bad' : dt < 2 * 60000 ? 'bad' : 'warn', text: live ? `📰 ${e.title} is out now` : `📰 ${e.title} in ${fmtCountdown(dt)}` });
          if (S.news.sound && !newsWarned[e.id] && dt > 0 && dt <= 60000) { newsWarned[e.id] = 1; playSound('tone:alarm'); }
          break;
        }
      }
      if (r.newsLock && around) {
        const near = hi.find(e => Math.abs(e.time - now) <= around);
        if (near) newsBlock = near.title;
      }
      if (newsBlock) out.push({ kind: 'lock', text: `🔒 New entries paused around ${newsBlock} (±${S.news.around} min).` });
    }
    banners = out;
    applyLock();
    if (buildUI.onRisk) buildUI.onRisk();
  }
  setInterval(() => perfRun(riskTick), 1000);
  setTimeout(fetchNews, 3000);

  let bannerSig = '';
  function renderBanners() {
    const box = buildUI.bannerBox;
    if (!box) return;
    // only rebuild when something changed, so a button isn't swapped out mid-click
    const sig = JSON.stringify(banners.map(b => [b.kind, hideMoney(b.text), b.act || '', b.swap || '', b.kind === 'lock' && !!lockedNow()]));
    if (sig === bannerSig && box.childElementCount === banners.length) return;
    bannerSig = sig;
    box.innerHTML = '';
    for (const b of banners) {
      const d = document.createElement('div');
      d.className = 'bn ' + (b.kind === 'info' ? 'bn-info' : b.kind);   // (not "info": that's the round help icon's class)
      d.textContent = hideMoney(b.text);
      if (b.kind === 'lock' && lockedNow()) {
        const u = document.createElement('button');
        u.textContent = 'Unlock early';
        u.onclick = () => { S.ui.tab = 'risk'; buildUI.open && buildUI.open('risk'); };
        d.appendChild(u);
      }
      if (b.act === 'swap' && b.swap) {
        const u = document.createElement('button');
        u.textContent = `Switch to ${symRoot(b.swap)}`;
        u.onclick = () => { try { window.TradingViewApi.activeChart().setSymbol(b.swap); } catch (e) {} symNotice = 0; setTimeout(riskTick, 600); };
        d.appendChild(u);
      }
      if (b.act === 'share') {
        const u = document.createElement('button');
        u.textContent = 'Share card';
        u.onclick = () => { eodNotice = null; buildUI.open && buildUI.open('home'); setTimeout(() => buildUI.shareCard && buildUI.shareCard(), 400); riskTick(); };
        d.appendChild(u);
        const x = document.createElement('button');
        x.textContent = '×'; x.title = 'Dismiss';
        x.onclick = () => { eodNotice = null; riskTick(); };
        d.appendChild(x);
      }
      if (b.act === 'reload') {
        const u = document.createElement('button');
        u.textContent = 'Reload now';
        u.onclick = () => location.reload();
        d.appendChild(u);
        const x = document.createElement('button');
        x.textContent = 'Later'; x.title = 'Dismiss until TradingView restarts';
        x.onclick = () => { bridge.skipReload = true; riskTick(); };
        d.appendChild(x);
      }
      if (b.act === 'folder') {
        const u = document.createElement('button');
        u.textContent = 'Allow';
        u.onclick = () => { folderSync(true).then(() => { lockFileAt = 0; riskTick(); }); };
        d.appendChild(u);
      }
      box.appendChild(d);
    }
  }
  /* ---- trade counter on the chart. Calm while you have room, then it gets louder:
     2 left = amber, 1 left = red, last trade = pulsing red with a red edge around the screen, done = locked. ---- */
  let counterKey = '';
  const CI = {
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'
  };
  function renderCounter() {
    const el = buildUI.counterEl, edge = buildUI.edgeEl;
    if (!el) return;
    const r = S.risk, max = +r.maxTrades || 0;
    const show = r.counter !== false && max > 0 && (!S.extras.allOff || r.lockOn);
    if (!show) { el.hidden = true; if (edge) edge.className = 'edge'; counterKey = ''; return; }
    const open = realOpen(), paper = onPaper();
    const closed = day.day === tradingDay(Date.now()) ? day.trades : 0;
    const inTrade = open > 0 && openPositionQty() > 0;
    const left = max - closed;                                   // trades you can still start (counting the one you're in)
    const early = unlockedToday();
    const lvl = !recActive() ? 'off'
      : left <= 0 ? (early ? 'over' : 'done')
      : left === 1 ? (inTrade ? 'last' : 'one')
      : left === 2 && max >= 3 ? 'two'
      : 'calm';
    const tag = paper ? 'Paper · not counted' : { off: 'Recording off', over: 'Over limit', done: 'Done', last: 'Last trade', one: '1 left', two: '2 left', calm: '' }[lvl];
    const icon = lvl === 'done' ? CI.lock : (lvl === 'last' || lvl === 'one' || lvl === 'over') ? CI.warn : '';
    const key = [closed, inTrade, max, lvl, paper].join('|');
    if (key !== counterKey || el.hidden) {
      counterKey = key; el.hidden = false;
      el.className = 'counter ' + lvl;
      const segs = max <= 12 ? Array.from({ length: max }, (_, i) => `<i class="${i < closed ? 'f' : i === closed && inTrade ? 'o' : ''}"></i>`).join('') : '';
      el.innerHTML = `${icon ? `<span class="tc-ic">${icon}</span>` : ''}<span class="tc-lb">Trades</span>` +
        `<span class="tc-n"><b>${Math.min(closed, 999)}</b><span>/${max}</span></span>` +
        (segs ? `<span class="tc-bar">${segs}</span>` : '') + (tag ? `<span class="tc-tag">${tag}</span>` : '');
      el.title = paper ? `You're on TradingView Paper Trading: these trades don't count. ${closed} of ${max} real trades used today.` : `${closed} of ${max} trades used today${inTrade ? ' (1 open)' : ''}. Drag to move. Turn off in Limits.`;
    }
    if (edge) edge.className = 'edge' + (lvl === 'last' ? ' on' : '');
  }
  function flashBanner() {
    const box = buildUI.bannerBox;
    if (!box) return;
    box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
  }

  /* =========================================================
   * Wallpaper rendering
   * ======================================================= */
  const LAYER = 'tvwp-layer';
  let source = null, sourceId = null, loadToken = 0, animToken = 0, scheduled = false;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const resizeObs = new ResizeObserver(() => schedule());
  const watched = new WeakSet();

  // average brightness 0..1 of an image/frame, for "auto-dim for readability"
  function brightness(img) {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 24;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 24, 24);
      const d = g.getImageData(0, 0, 24, 24).data; let t = 0;
      for (let i = 0; i < d.length; i += 4) t += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      return t / (d.length / 4);
    } catch (e) { return 0.4; }
  }
  async function decodeVideo(blob) {
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    Object.assign(v, { muted: true, loop: true, playsInline: true, preload: 'auto', src: url });
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    await new Promise((res, rej) => { v.addEventListener('loadeddata', res, { once: true }); v.addEventListener('error', () => rej(new Error('video')), { once: true }); });
    v.play().catch(() => {});
    return { kind: 'video', video: v, url, lum: brightness(v) };
  }
  async function decode(blob) {
    const type = blob.type;
    if (/^video\//.test(type)) return decodeVideo(blob);
    if ('ImageDecoder' in window && /^image\/(gif|webp|png|apng|avif)$/.test(type)) {
      let ok = false;
      try { ok = await ImageDecoder.isTypeSupported(type); } catch (e) {}
      if (ok) {
        const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type });
        await decoder.tracks.ready;
        await decoder.completed;
        const track = decoder.tracks.selectedTrack;
        if (track && track.frameCount > 1) {
          let lum = 0.4; try { const { image } = await decoder.decode({ frameIndex: 0 }); lum = brightness(image); image.close(); } catch (e) {}
          return { kind: 'anim', decoder, count: track.frameCount, frame: null, lum };
        }
        const { image } = await decoder.decode({ frameIndex: 0 });
        const bmp = await createImageBitmap(image);
        image.close(); decoder.close();
        return { kind: 'static', image: bmp, lum: brightness(bmp) };
      }
    }
    const bmp = await createImageBitmap(blob);
    return { kind: 'static', image: bmp, lum: brightness(bmp) };
  }

  function dispose(src) {
    if (!src) return;
    try {
      if (src.kind === 'static') src.image.close();
      else if (src.kind === 'video') { src.dead = true; src.video.pause(); src.video.removeAttribute('src'); src.video.load(); URL.revokeObjectURL(src.url); }
      else { if (src.frame) src.frame.close(); src.decoder.close(); }
    } catch (e) {}
  }

  function setSource(src, id) {
    animToken++;
    dispose(source);
    source = src; sourceId = id;
    document.querySelectorAll('canvas.' + LAYER).forEach(c => delete c.dataset.key);
    if (src && src.kind === 'anim') runAnimation(src, animToken);
    if (src && src.kind === 'video') runVideo(src, animToken);
    schedule();
  }

  // The settings panel shows your current wallpaper softly behind it.
  let backdropBlob = null, backdropUrl = null;
  function setBackdrop(blob) {
    if (blob === backdropBlob && backdropUrl) return;
    backdropBlob = blob || null;
    if (backdropUrl && backdropUrl.startsWith('blob:')) URL.revokeObjectURL(backdropUrl);
    backdropUrl = null;
    if (typeof blob === 'string') backdropUrl = blob;                 // a video's preview frame (data URL)
    else if (blob) backdropUrl = URL.createObjectURL(blob);
    if (buildUI.applyBackdrop) buildUI.applyBackdrop();
  }
  async function loadWallpaper() {
    const token = ++loadToken;
    const id = S.wall.currentId;
    if (!id) { setBackdrop(null); setSource(null, null); return; }
    if (id === sourceId) return;
    try {
      const wp = await DB.get(id);
      if (token !== loadToken) return;
      setBackdrop(wp && (wp.video ? wp.thumb : wp.blob));
      if (!wp) { setSource(null, null); return; }
      const src = await decode(wp.blob);
      if (token !== loadToken) { dispose(src); return; }
      setSource(src, id);
      S.wall.used = S.wall.used || {}; S.wall.used[id] = Date.now();
      syncPanelSources();
    } catch (e) {
      wickWarn('[Wick] could not load wallpaper', e);
      setSource(null, null);
    }
  }

  // Video wallpapers: redraw on each new video frame (about 30 per second), paused while hidden.
  async function runVideo(src, token, live = () => animToken) {
    const v = src.video;
    while (token === live() && !src.dead) {
      if (document.hidden || !S.wall.enabled || S.extras.allOff || !document.querySelector('canvas.' + LAYER)) { if (!v.paused) v.pause(); await sleep(300); continue; }
      if (v.paused) v.play().catch(() => {});
      await new Promise(r => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(() => r()) : setTimeout(r, 33)));
      if (token !== live()) return;
      document.querySelectorAll('canvas.' + LAYER).forEach(cv => drawInto(cv, true));
      await sleep(25);
    }
  }
  async function runAnimation(src, token, live = () => animToken) {
    let i = 0;
    while (token === live()) {
      if (document.hidden || !S.wall.enabled || !document.querySelector('canvas.' + LAYER)) { await sleep(300); continue; }
      const t0 = performance.now();
      let image;
      try { ({ image } = await src.decoder.decode({ frameIndex: i })); }
      catch (e) { i = 0; await sleep(100); continue; }
      if (token !== live()) { image.close(); return; }
      if (src.frame) src.frame.close();
      src.frame = image;
      document.querySelectorAll('canvas.' + LAYER).forEach(cv => drawInto(cv, true));
      let ms = (image.duration || 0) / 1000;
      if (ms <= 10) ms = 100;
      i = (i + 1) % src.count;
      await sleep(Math.max(0, ms - (performance.now() - t0)));
    }
  }

  function containers() {
    const vis = el => el.clientWidth > 80 && el.clientHeight > 60;
    for (const sel of ['.chart-container', '.chart-markup-table', '.chart-gui-wrapper']) {
      const list = [...document.querySelectorAll(sel)].filter(vis);
      if (list.length) return list;
    }
    return [];
  }

  function ensureLayer(container) {
    let cv = container.querySelector(':scope > canvas.' + LAYER);
    if (!cv) {
      cv = document.createElement('canvas');
      cv.className = LAYER;
      Object.assign(cv.style, {
        position: 'absolute', left: '0', top: '0', width: '100%', height: '100%',
        pointerEvents: 'none', zIndex: '50'
      });
      if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
      container.appendChild(cv);
    } else if (cv !== container.lastElementChild) {
      container.appendChild(cv);
    }
    if (!watched.has(container)) { watched.add(container); resizeObs.observe(container); }
    return cv;
  }

  // Other wallpapers used by individual charts in a multi-chart layout: id -> decoded source
  const panelSrc = new Map();
  let panelToken = 0;
  async function syncPanelSources() {
    const want = new Set(Object.values(S.wall.perPanel || {}).filter(id => id && id !== sourceId));
    for (const [id, e] of panelSrc) if (!want.has(id)) { e.tok = -1; dispose(e.src); panelSrc.delete(id); }
    for (const id of want) {
      if (panelSrc.has(id)) continue;
      const e = { src: null, tok: ++panelToken };
      panelSrc.set(id, e);
      try {
        const wp = await DB.get(id);
        if (!wp || panelSrc.get(id) !== e) continue;
        e.src = await decode(wp.blob);
        if (e.src.kind === 'anim') runAnimation(e.src, e.tok, () => (panelSrc.get(id) === e ? e.tok : -1));
        if (e.src.kind === 'video') runVideo(e.src, e.tok, () => (panelSrc.get(id) === e ? e.tok : -1));
      } catch (err) { panelSrc.delete(id); }
    }
    refreshWall();
  }
  function sourceFor(cv) {
    const pid = (S.wall.perPanel || {})[cv.dataset.panel];
    if (!pid || pid === sourceId) return { src: source, id: sourceId };
    const e = panelSrc.get(pid);
    return { src: e && e.src, id: pid };
  }
  function drawInto(cv, force) {
    const parent = cv.parentElement;
    if (!parent) return;
    const w = S.wall;
    cv.style.opacity = String(w.opacity);
    cv.style.mixBlendMode = w.blend;
    const { src, id } = sourceFor(cv);
    const img = src && (src.kind === 'static' ? src.image : src.kind === 'video' ? (src.video.readyState >= 2 ? src.video : null) : src.frame);
    if (!img) { if (cv.width) { cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); delete cv.dataset.key; } return; }
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(parent.clientWidth * dpr));
    const H = Math.max(1, Math.round(parent.clientHeight * dpr));
    const zoom = Math.max(1, Math.min(4, +w.zoom || 1)), px = Math.max(0, Math.min(1, w.posX ?? .5)), py = Math.max(0, Math.min(1, w.posY ?? .5));
    let dim = Math.max(0, Math.min(.9, +w.dim || 0));
    if (w.autoDim) dim = Math.max(dim, Math.min(.6, Math.max(0, ((src.lum ?? .4) - .25) * .9)));   // bright pictures get darker
    const blur = Math.max(0, Math.min(30, +w.blur || 0));
    const tint = w.tint ? chartBg() : '';
    const key = `${id}|${W}x${H}|${w.fit}|${zoom}|${px}|${py}|${dim}|${blur}|${tint}`;
    if (!force && cv.dataset.key === key) return;
    cv.dataset.key = key;
    if (cv.width !== W) cv.width = W;
    if (cv.height !== H) cv.height = H;
    const iw = img.videoWidth || img.displayWidth || img.width, ih = img.videoHeight || img.displayHeight || img.height;
    let dw = W, dh = H;
    if (w.fit !== 'stretch') {
      const sc = w.fit === 'contain' ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih);
      dw = iw * sc; dh = ih * sc;
    }
    dw *= zoom; dh *= zoom;
    const dx = (W - dw) * px, dy = (H - dh) * py;        // the focus point decides which part stays in view
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingQuality = 'high';
    if (blur) { const pad = blur * dpr * 2; ctx.filter = `blur(${blur * dpr}px)`; ctx.drawImage(img, dx - pad, dy - pad, dw + pad * 2, dh + pad * 2); ctx.filter = 'none'; }
    else ctx.drawImage(img, dx, dy, dw, dh);
    if (dim) { ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = `rgba(0,0,0,${dim})`; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; }
    if (tint) { ctx.globalCompositeOperation = 'source-atop'; ctx.globalAlpha = .38; ctx.fillStyle = tint; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
  }
  // The chart's own background color (for "tint with TradingView's color")
  let chartBgCache = { at: 0, v: '' };
  function chartBg() {
    if (Date.now() - chartBgCache.at < 5000) return chartBgCache.v;
    let v = '';
    try { v = chartWidget().model().model().properties().childs().paneProperties.childs().background.value(); } catch (e) {}
    if (!v) v = document.documentElement.classList.contains('theme-dark') ? '#131722' : '#ffffff';
    chartBgCache = { at: Date.now(), v };
    return v;
  }

  function renderAll() {
    scheduled = false;
    const anyPanel = Object.values(S.wall.perPanel || {}).some(Boolean);
    if (!S.wall.enabled || (!source && !anyPanel) || S.extras.allOff) {
      document.querySelectorAll('canvas.' + LAYER).forEach(c => c.remove());
      return;
    }
    containers().forEach((c, i) => { const cv = ensureLayer(c); cv.dataset.panel = String(i + 1); drawInto(cv, false); });
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(renderAll);
  }
  function refreshWall() {
    document.querySelectorAll('canvas.' + LAYER).forEach(c => delete c.dataset.key);
    schedule();
  }

  /* =========================================================
   * Adding images
   * ======================================================= */
  const MAX_SIDE = 2560, THUMB = 200, MAX_ANIM = 50e6, MAX_VIDEO = 200e6;

  function toCanvas(bmp, maxSide) {
    const sc = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * sc));
    c.height = Math.max(1, Math.round(bmp.height * sc));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  }
  async function frameCount(file) {
    if (!('ImageDecoder' in window) || !/^image\/(gif|webp|png|apng|avif)$/.test(file.type)) return 1;
    try {
      if (!(await ImageDecoder.isTypeSupported(file.type))) return 1;
      const d = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
      await d.tracks.ready; await d.completed;
      const n = (d.tracks.selectedTrack && d.tracks.selectedTrack.frameCount) || 1;
      d.close();
      return n;
    } catch (e) { return 1; }
  }
  async function addFiles(files) {
    const problems = [];
    let lastId = null;
    for (const f of files) {
      if (/^video\//.test(f.type)) {
        try {
          if (f.size > MAX_VIDEO) { problems.push(`${f.name} is over 200 MB`); continue; }
          const src = await decodeVideo(f);
          const v = src.video; v.pause();
          try { v.currentTime = Math.min(0.5, (v.duration || 1) / 4); await new Promise(r => { v.addEventListener('seeked', r, { once: true }); setTimeout(r, 1500); }); } catch (e) {}
          const c = document.createElement('canvas'), sc = Math.min(1, THUMB / Math.max(v.videoWidth, v.videoHeight));
          c.width = Math.max(1, Math.round(v.videoWidth * sc)); c.height = Math.max(1, Math.round(v.videoHeight * sc));
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          const w = v.videoWidth, h = v.videoHeight;
          dispose(src);
          const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
          await DB.put({ id, blob: f, thumb: c.toDataURL('image/jpeg', 0.8), animated: true, video: true, added: Date.now(), name: f.name || '', w, h });
          lastId = id;
        } catch (e) { problems.push(`Couldn't play ${f.name} (MP4 or WebM work best)`); }
        continue;
      }
      try {
        const bmp = await createImageBitmap(f);
        const bmpW = bmp.width, bmpH = bmp.height;
        const thumb = toCanvas(bmp, THUMB).toDataURL('image/jpeg', 0.8);
        const animated = (await frameCount(f)) > 1;
        let blob;
        if (animated) {
          if (f.size > MAX_ANIM) { problems.push(`${f.name} is over 50 MB`); bmp.close(); continue; }
          blob = f;
        } else {
          blob = await new Promise(r => toCanvas(bmp, MAX_SIDE).toBlob(r, 'image/jpeg', 0.9));
        }
        bmp.close();
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        await DB.put({ id, blob, thumb, animated, added: Date.now(), name: f.name || '', w: bmpW || 0, h: bmpH || 0 });
        lastId = id;
      } catch (e) {
        problems.push(`Couldn't add ${f.name}`);
      }
    }
    if (lastId) {
      S.wall.currentId = lastId;
      S.wall.enabled = true;
      save('wall');
      loadWallpaper();
    }
    bc && bc.postMessage({ type: 'list' });
    return problems;
  }

  /* =========================================================
   * On-chart settings panel
   * ======================================================= */
  const PRESETS = [
    ['Neon', '#00ff9c', '#ff2e88'], ['Ice & Fire', '#00b7ff', '#ff6a00'],
    ['Gold & Purple', '#ffd700', '#9b5cff'], ['Blue & Red', '#2962ff', '#ff1744'],
    ['Mono', '#e0e3eb', '#5d606b'], ['Classic', '#26a69a', '#ef5350']
  ];

  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: Inter, -apple-system, system-ui, "Segoe UI", Roboto, sans-serif; }
  .panel {
    --bg: #15171e; --nav: #101218; --card: #1c1f28; --card2: #232733; --line: #2a2e3a; --line2: #343949;
    --text: #e7e9ef; --muted: #8a90a2; --accent: #5b6cff; --accent2: #7f8cff; --accentBg: rgba(91,108,255,.14);
    --good: #22c39a; --bad: #f2495c; --warn: #f5a524; --shadow: 0 24px 60px rgba(0,0,0,.55), 0 2px 8px rgba(0,0,0,.35);
  }
  .panel.light {
    --bg: #f6f7fb; --nav: #eceef5; --card: #ffffff; --card2: #f3f4f8; --line: #e1e4ec; --line2: #d3d7e2;
    --text: #1a1e29; --muted: #697083; --accentBg: rgba(91,108,255,.10);
    --shadow: 0 24px 60px rgba(20,24,40,.18), 0 2px 8px rgba(20,24,40,.08);
  }

  /* floating button */
  .fab[hidden] { display: none !important; }
  .fab { position: fixed; z-index: 2147483000; width: 38px; height: 38px; border-radius: 12px; border: none; cursor: grab;
    display: grid; place-items: center; color: #fff; touch-action: none; user-select: none;
    background: linear-gradient(135deg, #5b6cff 0%, #22c3e6 100%); box-shadow: 0 6px 18px rgba(0,0,0,.4); transition: transform .12s; }
  .fab:hover { transform: translateY(-1px); }
  .fab:active { cursor: grabbing; }
  .fab.live { box-shadow: 0 0 0 3px #f2495c, 0 6px 18px rgba(0,0,0,.4); }
  .fab svg { width: 20px; height: 20px; pointer-events: none; }

  /* window */
  .panel { position: fixed; z-index: 2147483001; isolation: isolate; display: none; grid-template-columns: 204px 1fr;
    width: min(880px, calc(100vw - 24px)); height: min(720px, calc(100vh - 24px));
    background: var(--bg); color: var(--text); border: 1px solid var(--line); border-radius: 16px; overflow: hidden;
    box-shadow: var(--shadow); font-size: 13px; line-height: 1.4; }
  .panel.open { display: grid; }

  /* sidebar */
  aside { background: var(--nav); border-right: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; min-width: 0; }
  aside, aside * { box-sizing: border-box; }
  aside { overflow: hidden; }
  aside > * { max-width: 100%; }
  .tabs { scrollbar-width: thin; }
  .brand { display: flex; align-items: center; gap: 9px; padding: 14px 14px 10px; font-weight: 700; font-size: 14px; }
  .logo { width: 26px; height: 26px; border-radius: 8px; display: grid; place-items: center; color: #fff;
    background: linear-gradient(135deg, #5b6cff 0%, #22c3e6 100%); }
  .logo svg { width: 15px; height: 15px; }
  .conn { margin: 0 10px 8px; padding: 9px 10px; border-radius: 10px; background: var(--card); border: 1px solid var(--line); display: flex; gap: 9px; align-items: center; }
  .conn b { display: block; font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .conn small { color: var(--muted); font-size: 11.5px; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .conn > div { min-width: 0; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); flex: none; }
  .dot.on { background: var(--good); box-shadow: 0 0 0 3px rgba(34,195,154,.18); }
  .tabs { flex: 1; overflow: auto; padding: 2px 8px 8px; display: flex; flex-direction: column; gap: 1px; }
  .grp { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 4px; width: 100%; cursor: pointer; font-size: 10.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); padding: 10px 8px 4px; }
  .grp i { font-style: normal; font-size: 12px; transform: rotate(90deg); transition: transform .15s; opacity: .7; }
  .grp:hover { color: var(--text); }
  .ng.shut .grp i { transform: rotate(0deg); }
  .ng.shut .ng-b { display: none; }
  .ng-b { display: flex; flex-direction: column; gap: 1px; }
  .tabs button:is([data-page], #bugBtn) { display: flex; align-items: center; gap: 9px; width: 100%; padding: 6px 9px; border: none; border-radius: 8px;
    background: none; color: var(--text); font: inherit; font-size: 13px; cursor: pointer; text-align: left; opacity: .82; }
  .tabs button svg { width: 16px; height: 16px; flex: none; color: var(--muted); }
  .tabs button:is([data-page], #bugBtn):hover { background: var(--card); opacity: 1; }
  .tabs button:is([data-page], #bugBtn).on { background: var(--accent); color: #fff; opacity: 1; font-weight: 600; box-shadow: 0 4px 14px rgba(91,108,255,.3); }
  .subtabs { display: flex; gap: 6px; padding: 12px 22px 4px; flex-wrap: wrap; }
  .offnote { padding: 12px 14px; }
  .offnote > b { display: block; font-size: 13px; }
  .offnote small b { color: var(--text); }
  .offnote small { color: var(--muted); font-size: 12px; }
  .subtabs[hidden] { display: none; }
  .nz-steps { margin: 6px 0 2px; padding-left: 18px; line-height: 1.55; } .nz-steps li { margin: 1px 0; }
  #nzCard input[type=password], #nzCard input[type=text] { padding: 7px 9px; }
  .subtabs button { border: 1px solid var(--line2); background: var(--card); color: var(--text); font: inherit; font-size: 12.5px; padding: 5px 12px; border-radius: 999px; cursor: pointer; opacity: .85; display: flex; align-items: center; gap: 6px; }
  .subtabs button:hover { opacity: 1; }
  .subtabs button.on { background: var(--accent); border-color: var(--accent); color: #fff; opacity: 1; font-weight: 600; }
  .tabs-bottom { flex: none; padding: 4px 8px; border-top: 1px solid var(--line); }
  .tabs button.on svg { color: #fff; }
  .tabs button .badge { margin-left: auto; font-size: 10.5px; padding: 1px 6px; border-radius: 10px; background: var(--card2); color: var(--muted); }
  .tabs button.on .badge { background: rgba(255,255,255,.22); color: #fff; }
  .power { width: 28px; height: 28px; border-radius: 8px; border: 1px solid var(--line2); background: var(--card); color: var(--good); cursor: pointer; display: grid; place-items: center; padding: 0; }
  .power svg { width: 15px; height: 15px; }
  .power:hover { border-color: var(--bad); color: var(--bad); }
  .power.off { color: var(--bad); border-color: var(--bad); background: rgba(242,73,92,.12); }
  .offbar { display: none; align-items: center; justify-content: space-between; gap: 10px; margin: 12px 18px 0; padding: 10px 12px; border-radius: 10px;
    background: rgba(242,73,92,.12); color: var(--bad); font-size: 12.5px; font-weight: 600; }
  .panel.alloff .offbar { display: flex; }
  .panel.alloff .content, .panel.alloff .quick { opacity: .45; pointer-events: none; }
  .fab.alloff { filter: grayscale(1); opacity: .55; }
  .quick { border-top: 1px solid var(--line); padding: 6px 12px; display: grid; gap: 0; }
  .quick kbd { font-size: 9.5px; padding: 0 4px; margin-left: 4px; color: var(--muted); border: 0; background: none; }
  .quick input[type=checkbox] { width: 26px; height: 15px; }
  .quick input[type=checkbox]::before { width: 11px; height: 11px; }
  .quick input[type=checkbox]:checked::before { transform: translateX(11px); }
  .quick label { display: flex; align-items: center; justify-content: space-between; padding: 4px 2px; font-size: 12px !important; gap: 4px; min-width: 0; font-size: 12.5px; cursor: pointer; }
  .foot { display: flex; align-items: center; gap: 9px; padding: 9px 12px 11px; color: var(--muted); font-size: 11px; border-top: 1px solid var(--line); }
  .foot .me { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; font-size: 12px; color: #fff; background: linear-gradient(135deg, #5b6cff, #22c3e6); flex: none; }
  .foot b { display: block; color: var(--text); font-size: 12px; }
  .foot small { display: block; font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .foot .who { flex: 1; min-width: 0; }
  .foot b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .thm, .navmini { width: 26px; height: 26px; border-radius: 8px; border: 1px solid var(--line2); background: var(--card); color: var(--muted); cursor: pointer; display: grid; place-items: center; padding: 0; flex: none; font-size: 13px; }
  .thm:hover, .navmini:hover { color: var(--text); }
  .thm svg, .navmini svg { width: 14px; height: 14px; }
  .bname { flex: 1; min-width: 0; }
  .sbadge { border: none; cursor: pointer; font: inherit; font-size: 11.5px; font-weight: 600; }
  .sbadge[hidden] { display: none; }
  /* collapsed sidebar: icons only */
  .panel { transition: grid-template-columns .18s; }
  .panel.mini { grid-template-columns: 58px 1fr; }
  /* the Wick app's own window: the panel is the whole window */
  .panel.home { left: 0 !important; top: 0 !important; width: 100vw; height: 100vh; max-width: none; max-height: none; border-radius: 0; border: none; box-shadow: none; }
  .panel.home header { cursor: default; -webkit-app-region: drag; padding-right: 150px; }
  .panel.home header button, .panel.home header .pill, .panel.home header input, .panel.home header select, .panel.home header label, .panel.home #hdrCtl { -webkit-app-region: no-drag; }
  .panel.home .brand { -webkit-app-region: drag; }
  .panel.home .brand button { -webkit-app-region: no-drag; }
  .panel:not(.home) .homeonly { display: none; }
  .panel.home .linkopt, .panel.home .notapp, .panel.hosted .linkopt { display: none; }
  .panel.linked .notapp { display: none; }
  .panel.home .nothome { display: none; }
  section[data-tab="app"] .item > .btn { flex: none; min-width: 132px; }
  #aDot { width: 10px; height: 10px; border-radius: 50%; background: var(--line2); flex: none; }
  #aDot.on { background: var(--good); box-shadow: 0 0 0 4px rgba(34,195,154,.18); }
  .panel.mini .bname, .panel.mini .conn > div, .panel.mini .tabs button:is([data-page], #bugBtn) > span, .panel.mini .grp, .panel.mini .quick, .panel.mini .foot .who, .panel.mini .power { display: none; }
  .panel.mini .brand { flex-direction: column; padding: 12px 0 8px; gap: 8px; }
  .panel.mini .navmini svg { transform: rotate(180deg); }
  .panel.mini .conn { margin: 0 auto 8px; padding: 8px; justify-content: center; }
  .panel.mini .tabs { padding: 2px 6px 8px; }
  .panel.mini .tabs button:is([data-page], #bugBtn) { justify-content: center; padding: 8px 0; }
  .panel.mini .ng.shut .ng-b { display: flex; }
  .panel.mini .foot { flex-direction: column; padding: 9px 0 11px; }

  /* main */
  main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  header { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--line); cursor: move; user-select: none; position: relative; z-index: 1; background: color-mix(in srgb, var(--bg) 82%, transparent); backdrop-filter: blur(10px); }
  header p { display: none; }
  .hdr-ctl { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--muted); cursor: pointer; white-space: nowrap; }
  .hdr-ctl[hidden] { display: none; }
  .item.moved, .card.moved-card { display: none !important; }
  .card.pg:not(:has(> .item:not(.moved), > .dep:not([hidden]), > .sub, > .row, > .h-chart)) { display: none !important; }
  header .t { flex: 1; min-width: 0; }
  h1 { font-size: 18px; margin: 0; font-weight: 700; letter-spacing: -.01em; }
  header p { margin: 2px 0 0; color: var(--muted); font-size: 12.5px; }
  .pill { font-size: 11.5px; font-weight: 600; padding: 4px 10px; border-radius: 20px; background: var(--card2); color: var(--muted); white-space: nowrap; display: flex; align-items: center; gap: 6px; }
  .pill.live { background: rgba(242,73,92,.14); color: var(--bad); }
  .pill.ok { background: rgba(34,195,154,.13); color: var(--good); }
  .x { width: 28px; height: 28px; border-radius: 8px; border: none; background: none; color: var(--muted); font-size: 20px; line-height: 1; cursor: pointer; }
  .x:hover { background: var(--card2); color: var(--text); }
  main { position: relative; isolation: isolate; overflow: hidden; }   /* keeps the blurred wallpaper inside the content area */
  .backdrop { position: absolute; inset: 0; z-index: -1; background-size: cover; background-position: center; opacity: 0; transition: opacity .4s; pointer-events: none;
    filter: blur(var(--bdBlur, 2px)) saturate(.9); transform: scale(1.04); }
  .backdrop::after { content: ''; position: absolute; inset: 0; background: color-mix(in srgb, var(--bg) var(--bdDim, 62%), transparent); }
  .panel.glass .backdrop.has { opacity: 1; }
  .panel.glass .card, .panel.glass .sgroup, .panel.glass .status { background: color-mix(in srgb, var(--card) 80%, transparent); backdrop-filter: blur(12px); }
  .content { flex: 1; overflow: auto; padding: 16px 20px 22px; }
  section { display: none; gap: 14px; }
  section.on { display: grid; }

  /* cards & rows */
  .card, .sgroup, .side { background: var(--card); border: 1px solid var(--line); border-radius: 12px; }
  .card .item, .card .sub { border-top: 1px solid var(--line); }
  .card > .item:first-child, .card > .sub:first-child, .card > .dep:first-child > .item:first-child, .card > .dep:first-child > .sub:first-child { border-top: 0; }
  .dep { display: contents; }
  [data-when][hidden], .dep[hidden] { display: none !important; }
  .item { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 11px 14px; min-height: 48px; }
  .item .txt { min-width: 0; }
  .item .txt b { display: block; font-weight: 600; font-size: 13px; }
  .item .txt small { display: block; color: var(--muted); font-size: 12px; margin-top: 2px; line-height: 1.35; }
  .item .txt small b, .item .txt b b { display: inline; font-size: inherit; }
  .item .txt > b { display: flex !important; align-items: center; gap: 6px; }
  .info { all: unset; flex: none; display: inline-grid; place-items: center; width: 15px; height: 15px; border-radius: 50%; cursor: help;
    font: 700 9.5px/1 Georgia, serif; font-style: italic; color: var(--muted); border: 1px solid var(--line); background: transparent; }
  .info:hover, .info:focus-visible { color: var(--text, #e6e8ee); border-color: var(--accent, #6c7cff); }
  .tip { position: fixed; z-index: 2147483647; max-width: 280px; padding: 9px 11px; border-radius: 9px; font: 12px/1.45 Inter, -apple-system, system-ui, sans-serif;
    color: #e8eaf0; background: #232733; border: 1px solid #3a3f4e; box-shadow: 0 10px 28px rgba(0,0,0,.45); pointer-events: none; }
  .tip[hidden] { display: none; }
  .pg-h { padding: 12px 14px 8px !important; font-size: 12.5px !important; font-weight: 600; letter-spacing: 0 !important; text-transform: none !important; color: var(--text) !important; }
  .pg-h-old { font-size: 10.5px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); padding: 6px 4px 0; }
  details.how { padding: 0 4px; }
  details.how summary { cursor: pointer; font-size: 12px; color: var(--muted); list-style: none; display: flex; align-items: center; gap: 6px; }
  details.how summary::-webkit-details-marker { display: none; }
  details.how summary::before { content: '›'; display: inline-block; transition: transform .15s; font-size: 14px; }
  details.how[open] summary::before { transform: rotate(90deg); }
  details.how .hint { margin-top: 6px; line-height: 1.5; }
  .item select, .item input[type=range] { width: 190px; flex: none; }
  .item input[type=number], .item input[inputmode=decimal], .item > input[type=text] { width: 104px; flex: none; }
  .item select { width: 170px; }
  .item #rQualHint { font-size: 11.5px; }
  .sub { padding: 12px 14px; display: grid; gap: 10px; }
  .card-h { padding: 11px 14px 0; font-weight: 600; font-size: 13px; display: flex; justify-content: space-between; align-items: center; }
  .card-h small { color: var(--muted); font-weight: 400; }
  .sgroup { display: grid; gap: 6px; padding: 10px 14px 12px; }
  .sgroup h3 { margin: 2px 0 2px; font-size: 13px; font-weight: 600; color: var(--text); }
  .row { display: flex; gap: 8px; align-items: center; }
  .between { justify-content: space-between; }
  .hint { color: var(--muted); font-size: 12px; }
  .msg { font-size: 12px; color: var(--warn); }
  .msg:empty { display: none; }
  kbd { font: 600 11px ui-monospace, Menlo, monospace; padding: 2px 6px; border-radius: 5px; background: var(--card2); border: 1px solid var(--line2); }
  a { color: var(--accent2); text-decoration: none; }

  /* controls */
  .btn { flex: 1; display: inline-flex; justify-content: center; align-items: center; gap: 6px; padding: 8px 12px; border-radius: 9px;
    border: 1px solid var(--line2); background: var(--card2); color: var(--text); cursor: pointer; font: inherit; font-weight: 600; font-size: 12.5px; }
  .btn:hover { border-color: var(--accent); }
  .btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .btn.slim { flex: none; }
  select, input[type=number], input[type=text] { background: var(--card2); color: var(--text); border: 1px solid var(--line2); border-radius: 8px; padding: 6px 8px; font: inherit; font-size: 12.5px; outline: none; }
  select:focus, input:focus { border-color: var(--accent); }
  input[type=range] { accent-color: var(--accent); }
  input[type=checkbox] { appearance: none; -webkit-appearance: none; flex: none; width: 34px; height: 20px; border-radius: 20px; margin: 0;
    background: var(--line2); position: relative; cursor: pointer; transition: background .15s; }
  input[type=checkbox]::before { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff;
    box-shadow: 0 1px 3px rgba(0,0,0,.3); transition: transform .15s; }
  input[type=checkbox]:checked { background: var(--accent); }
  input[type=checkbox]:checked::before { transform: translateX(14px); }
  input[type=color] { width: 40px; height: 26px; padding: 0; border: 1px solid var(--line2); border-radius: 7px; background: none; cursor: pointer; }
  .seg { display: inline-flex; padding: 3px; gap: 2px; background: var(--card2); border: 1px solid var(--line2); border-radius: 9px; }
  .seg button { border: none; background: none; color: var(--muted); font: inherit; font-size: 12.5px; padding: 5px 12px; border-radius: 7px; cursor: pointer; }
  .seg button.on { background: var(--card); color: var(--text); font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,.2); }

  /* wallpaper */
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px; }
  .wp-now { display: grid; grid-template-columns: 260px 1fr; gap: 16px; padding: 14px; align-items: center; }
  .wp-prev { position: relative; aspect-ratio: 16/9; border-radius: 10px; overflow: hidden; background: var(--card2); cursor: crosshair; touch-action: none; }
  .wp-prev img { width: 100%; height: 100%; object-fit: cover; display: block; pointer-events: none; user-select: none; }
  .wp-prev img[src=""] { display: none; }
  .wp-prev i { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 0 2px rgba(0,0,0,.45); pointer-events: none; }
  .wp-prev span { position: absolute; inset: 0; display: grid; place-items: center; color: var(--muted); font-size: 12px; }
  .wp-prev span[hidden], .wp-prev i[hidden] { display: none; }
  .wp-meta { display: grid; gap: 6px; min-width: 0; }
  .wp-meta .row { flex-wrap: wrap; } #wReplaceBtn[hidden], #wRemove[hidden] { display: none; } .wp-meta a { color: var(--accent2); }
  .panel.drop::after { content: 'Drop to add as wallpaper'; position: absolute; inset: 8px; border: 2px dashed var(--accent); border-radius: 14px; background: rgba(20,22,32,.78);
    display: grid; place-items: center; font: 600 16px Inter, system-ui, sans-serif; color: #fff; z-index: 50; pointer-events: none; }
  .wp-meta b { font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .wp-meta small { color: var(--muted); }
  #wPanels { flex-wrap: wrap; }
  .pnlb { width: 64px; height: 40px; border-radius: 8px; border: 1.5px solid var(--line2); background: var(--card2) center/cover; color: var(--text); font: 600 12px Inter, system-ui, sans-serif; cursor: pointer; text-shadow: 0 1px 3px rgba(0,0,0,.7); }
  .pnlb.on { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accentBg); }
  .thumb { position: relative; aspect-ratio: 16/10; border-radius: 9px; overflow: hidden; border: 2px solid transparent; cursor: pointer; background: var(--card2); }
  .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .thumb.active { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accentBg); }
  .tag { position: absolute; left: 5px; bottom: 5px; background: rgba(0,0,0,.7); color: #fff; font-size: 9px; font-weight: 700; padding: 1px 5px; border-radius: 4px; }
  .del { position: absolute; top: 5px; right: 5px; width: 20px; height: 20px; border: none; border-radius: 50%; background: rgba(0,0,0,.7); color: #fff; font-size: 13px; line-height: 20px; cursor: pointer; display: none; padding: 0; }
  .thumb:hover .del { display: block; }
  .empty { color: var(--muted); grid-column: 1/-1; text-align: center; padding: 22px 0; border: 1px dashed var(--line2); border-radius: 10px; }

  /* candles */
  .side { display: grid; gap: 10px; padding: 12px 14px; }
  .side-head { display: flex; align-items: center; justify-content: space-between; font-weight: 600; }
  .rgb { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 1.6fr); gap: 8px; }
  input[type=number] { -moz-appearance: textfield; }
  input[type=number]::-webkit-inner-spin-button, input[type=number]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  .rgb label { display: grid; gap: 3px; font-size: 11px; color: var(--muted); }
  .rgb input { width: 100%; padding: 5px 7px; }
  .field { display: grid; gap: 4px; }
  .field > span { color: var(--muted); font-size: 12px; }
  .extra { display: none; gap: 8px; grid-template-columns: 1fr 1fr; }
  .extra.on { display: grid; }
  .extra label { display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: var(--muted); gap: 6px; }
  .candle-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .presets { display: flex; flex-wrap: wrap; gap: 6px; padding: 12px 14px; }
  .preset { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border: 1px solid var(--line2); border-radius: 20px; background: var(--card2); color: var(--text); font: inherit; font-size: 12px; cursor: pointer; }
  .preset:hover { border-color: var(--accent); }
  .preset i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
  .detected { display: flex; gap: 5px; align-items: center; flex-wrap: wrap; }
  #wFitWarn[hidden], #cNeutral[hidden], #dTvRow[hidden], #dClearSym[hidden], #dDelAll[hidden] { display: none !important; }
  /* shorter screens: tighter sidebar so every page fits without scrolling */
  @media (max-height: 880px) {
    .tabs button:is([data-page], #bugBtn) { padding: 4px 9px; }
    .ng .grp { padding-top: 6px; padding-bottom: 3px; }
    .quick label { padding-top: 2px; padding-bottom: 2px; }
  }
  .detected i.skip { opacity: .45; outline: 1px dashed var(--muted); outline-offset: 1px; }
  #cNeutral .txt small { line-height: 1.5; }
  #cNeutral .btn, #wFitWarn .btn { flex: none; white-space: nowrap; }
  #wFitWarn .txt small { line-height: 1.5; color: var(--warn, #f0a020); }
  .detected i { width: 14px; height: 14px; border-radius: 4px; display: inline-block; border: 1px solid var(--line2); }

  /* sounds & indicators */
  .srow { display: grid; grid-template-columns: 34px 1fr 140px 30px; gap: 8px; align-items: center; padding: 3px 0; }
  .srow .lbl { font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .srow select { padding: 5px 6px; font-size: 12px; width: 100%; }
  .play { width: 30px; height: 28px; border-radius: 8px; border: 1px solid var(--line2); background: var(--card2); color: var(--text); cursor: pointer; padding: 0; }
  .play:hover { border-color: var(--accent); }
  .pmsg { padding: 14px; border-radius: 10px; background: var(--card2); color: var(--text); font-size: 12.5px; line-height: 1.5; margin: 8px 0; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: flex; align-items: center; gap: 4px; padding: 3px 4px 3px 10px; border: 1px solid var(--line2); border-radius: 16px; font-size: 12px; max-width: 100%; background: var(--card2); }
  .chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 200px; }
  .chip button { background: none; border: none; color: var(--muted); cursor: pointer; font-size: 14px; line-height: 1; }
  .last { font-size: 12px; color: var(--muted); }
  .last:not(:empty) { padding: 9px 12px; border-radius: 10px; background: var(--card); border: 1px solid var(--line); color: var(--text); }
  .iset { display: grid; grid-template-columns: 1fr 150px; gap: 8px 10px; align-items: center; padding: 10px 12px; margin: 2px 0 6px 42px;
    border-left: 2px solid var(--accent); background: var(--card2); border-radius: 0 9px 9px 0; }
  .iset label { font-size: 12px; color: var(--muted); }
  .iset input[type=number], .iset select { width: 100%; padding: 5px 6px; font-size: 12px; }
  .iset input[type=color] { width: 44px; height: 24px; }
  .gear { width: 28px; height: 26px; border-radius: 7px; border: 1px solid var(--line2); background: var(--card2); color: var(--text); cursor: pointer; padding: 0; font-size: 13px; }
  .gear.on { border-color: var(--accent); background: var(--accent); color: #fff; }
  .trow { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, .9fr) 30px 30px; gap: 8px; align-items: center; padding: 8px 0; border-top: 1px solid var(--line); }
  .trow:first-of-type { border-top: none; }
  .trow b { font-size: 12.5px; display: block; }
  .trow small { color: var(--muted); font-size: 11.5px; display: block; }
  .trow .px { font-size: 12px; font-variant-numeric: tabular-nums; }
  .trow .pnl { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; font-size: 12.5px; white-space: nowrap; }
  .trow .pnl.win { color: var(--good); } .trow .pnl.loss { color: var(--bad); }
  .side-l { color: var(--good); } .side-s { color: var(--bad); }
  .rec-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--bad); margin-right: 6px; animation: blink 1s infinite; }
  @keyframes blink { 50% { opacity: .25; } }
  .player { position: absolute; inset: 0; background: rgba(0,0,0,.6); display: grid; place-items: center; z-index: 5; }
  .player[hidden] { display: none; }
  #kPhraseBox[hidden], #kUnlock[hidden], #kFrozen[hidden] { display: none !important; }
  .pbox { width: min(680px, 92%); background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px; display: grid; gap: 10px; }
  .pbox video { width: 100%; border-radius: 8px; background: #000; max-height: 60vh; }
  .ptag { padding: 0 6px; border-radius: 6px; background: rgba(140,150,170,.18); color: var(--muted); font-weight: 600; font-size: 10.5px; }
  #hAcctNote { margin: 0 0 8px; }
  .kv.today b { font-size: 18px; }
  .kv.today b.up { color: var(--good); }
  .kv.today b.down { color: var(--bad); }
  .kv { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 12.5px; border-bottom: 1px solid rgba(255,255,255,.05); }
  .kv span { color: #9aa1b2; } .kv b { font-weight: 600; text-align: right; } .kv b .hint { display: inline; font-weight: 400; }
  table.plan { width: 100%; border-collapse: collapse; margin: 8px 0 6px; font-size: 12.5px; font-variant-numeric: tabular-nums; }
  table.plan th { text-align: right; font-weight: 500; color: #7d8496; font-size: 11px; padding: 4px 6px; }
  table.plan td { text-align: right; padding: 5px 6px; border-top: 1px solid rgba(255,255,255,.05); }
  table.plan td:first-child, table.plan th:first-child { text-align: left; color: #9aa1b2; }
  .plan-ok { margin: 8px 0; padding: 8px 10px; border-radius: 8px; background: rgba(34,195,154,.12); color: #4fd8b0; font-size: 12.5px; }
  .plan-warn { margin: 8px 0; padding: 8px 10px; border-radius: 8px; background: rgba(242,73,92,.12); color: #ff8a97; font-size: 12.5px; }
  /* journal home */
  .h-bar { display: flex; align-items: center; gap: 8px; }
  .h-stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
  .h-stat { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 11px 12px; min-width: 0; }
  .panel.glass .h-stat { background: color-mix(in srgb, var(--card) 80%, transparent); backdrop-filter: blur(12px); }
  .h-stat span { display: block; font-size: 11px; color: var(--muted); }
  .h-stat b { display: block; font-size: 18px; font-weight: 700; margin: 3px 0 2px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .h-stat small { display: block; font-size: 11px; color: var(--muted); line-height: 1.3; }
  .h-stat b.sm { font-size: 15px; }
  .pos { color: var(--good) !important; } .neg { color: var(--bad) !important; }
  .h-streak { padding: 0 2px; }
  .h-unitnote { padding: 0 2px; } .h-unitnote input { padding: 3px 6px; margin: 0 3px; }
  .h-mid { display: grid; grid-template-columns: 170px 1fr; gap: 10px; align-items: start; }
  .h-today { padding: 12px 14px; }
  .h-today span { font-size: 11.5px; color: var(--muted); } .h-today b { display: block; font-size: 22px; margin: 6px 0 2px; font-variant-numeric: tabular-nums; }
  .h-cal { padding: 10px 12px 12px; }
  .h-cal-h { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; } .h-cal-h b { font-size: 13px; }
  .h-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)) 64px; gap: 5px; }
  .h-grid .hd { font-size: 10.5px; color: var(--muted); text-align: center; padding-bottom: 2px; }
  .h-day { min-height: 46px; border-radius: 8px; background: var(--card2); padding: 5px 6px; font-size: 10.5px; color: var(--muted); display: flex; flex-direction: column; justify-content: space-between; min-width: 0; }
  .h-day.blank { background: transparent; }
  .h-day.today { outline: 1px solid var(--accent); }
  .h-day.win { background: rgba(34,195,154,.18); color: var(--text); } .h-day.loss { background: rgba(242,73,92,.18); color: var(--text); }
  .h-day b { font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .h-day.win b { color: var(--good); } .h-day.loss b { color: var(--bad); }
  .h-wk { min-height: 46px; border-radius: 8px; border: 1px dashed var(--line2); padding: 5px 6px; font-size: 10.5px; color: var(--muted); display: flex; flex-direction: column; justify-content: center; }
  .h-wk b { font-size: 11px; font-variant-numeric: tabular-nums; }
  .h-chart { padding: 4px 10px 12px; } .h-chart svg { width: 100%; height: 170px; display: block; }
  #gBuyReset[hidden], #gSellReset[hidden] { display: none; }
  .oco-st::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 7px; background: var(--muted); vertical-align: 1px; }
  .oco-st.ok::before { background: var(--good); } .oco-st.warn::before { background: #f5a524; }
  .counter { position: fixed; z-index: 2147482998; display: flex; align-items: center; gap: 10px; height: 30px; padding: 0 12px; border-radius: 10px;
    cursor: grab; user-select: none; touch-action: none; font: 600 12px/1 Inter, -apple-system, system-ui, sans-serif; color: #e8eaf0;
    background: rgba(18,20,27,.82); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 6px 18px rgba(0,0,0,.28); backdrop-filter: blur(8px);
    transition: background .4s, border-color .4s, box-shadow .4s, color .4s; }
  .counter[hidden] { display: none; }
  .counter:active { cursor: grabbing; }
  .counter .tc-lb { font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: #7d8496; }
  .counter .tc-n { font-variant-numeric: tabular-nums; display: flex; align-items: baseline; gap: 1px; }
  .counter .tc-n b { font-size: 15px; font-weight: 700; }
  .counter .tc-n span { color: #7d8496; font-size: 12px; }
  .counter .tc-bar { display: flex; gap: 3px; }
  .counter .tc-bar i { width: 12px; height: 4px; border-radius: 2px; background: rgba(255,255,255,.12); transition: background .4s; }
  .counter .tc-bar i.f { background: #b8bfcf; }
  .counter .tc-bar i.o { background: #22c39a; animation: segblink 1.1s ease-in-out infinite; }
  .counter .tc-tag { font-size: 10px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; padding: 4px 7px; border-radius: 6px; }
  .counter .tc-ic { display: grid; place-items: center; width: 15px; height: 15px; }
  .counter .tc-ic svg { width: 15px; height: 15px; }
  @keyframes segblink { 50% { opacity: .35; } }
  /* 2 left: amber */
  .counter.two { border-color: rgba(245,165,36,.45); }
  .counter.two .tc-bar i.f { background: #f5a524; }
  .counter.two .tc-tag { color: #f5b544; background: rgba(245,165,36,.14); }
  /* 1 left: red, slow breathing */
  .counter.one { color: #ffd9de; background: rgba(46,12,18,.88); border-color: rgba(242,73,92,.7); animation: breathe 2.6s ease-in-out infinite; }
  .counter.one .tc-bar i.f { background: #f2495c; }
  .counter.one .tc-ic, .counter.one .tc-lb, .counter.one .tc-n span { color: #ff7a8a; }
  .counter.one .tc-tag { color: #fff; background: rgba(242,73,92,.85); }
  /* last trade: hot red, heartbeat */
  .counter.last { color: #fff; background: linear-gradient(180deg, rgba(120,14,28,.95), rgba(70,6,16,.95)); border-color: #ff3b52; animation: heartbeat 1.1s ease-in-out infinite; }
  .counter.last .tc-bar i.f { background: #ff8a97; }
  .counter.last .tc-bar i.o { background: #fff; }
  .counter.last .tc-lb, .counter.last .tc-n span { color: #ffb3bc; }
  .counter.last .tc-tag { color: #3a0009; background: #fff; }
  /* done: solid, still, locked */
  .counter.done { color: #fff; background: #b3122a; border-color: #ff3b52; box-shadow: 0 0 0 3px rgba(242,73,92,.25), 0 8px 24px rgba(120,0,20,.5); }
  .counter.done .tc-bar i, .counter.done .tc-bar i.f { background: rgba(255,255,255,.85); }
  .counter.done .tc-lb, .counter.done .tc-n span { color: #ffc2c9; }
  .counter.done .tc-tag { color: #b3122a; background: #fff; }
  .counter.over { border-color: rgba(245,165,36,.6); } .counter.over .tc-tag { color: #1a1300; background: #f5a524; } .counter.over .tc-ic { color: #f5a524; }
  .counter.off { opacity: .6; } .counter.off .tc-tag { color: #9aa1b2; background: rgba(255,255,255,.08); }
  @keyframes breathe { 50% { box-shadow: 0 0 0 4px rgba(242,73,92,.18), 0 6px 18px rgba(0,0,0,.28); } }
  @keyframes heartbeat { 0%, 100% { box-shadow: 0 0 0 0 rgba(255,59,82,.55), 0 6px 18px rgba(0,0,0,.3); transform: scale(1); }
    15% { box-shadow: 0 0 0 6px rgba(255,59,82,.25), 0 0 26px rgba(255,59,82,.55); transform: scale(1.04); } 30% { transform: scale(1); }
    45% { box-shadow: 0 0 0 4px rgba(255,59,82,.2), 0 0 18px rgba(255,59,82,.4); transform: scale(1.02); } }
  /* red edge around the screen during your last trade (never blocks clicks) */
  .edge { position: fixed; inset: 0; z-index: 2147482990; pointer-events: none; opacity: 0; transition: opacity .6s;
    box-shadow: inset 0 0 0 2px rgba(255,59,82,.55), inset 0 0 70px rgba(255,30,60,.28); }
  .edge.on { opacity: 1; animation: edgepulse 2.2s ease-in-out infinite; }
  @keyframes edgepulse { 50% { opacity: .45; } }
  @media (prefers-reduced-motion: reduce) { .counter, .edge.on, .counter .tc-bar i.o { animation: none !important; } }
  .banners { position: fixed; top: 46px; left: 0; right: 0; margin: 0 auto; width: max-content; max-width: min(640px, calc(100vw - 24px)); z-index: 2147482999; display: grid; gap: 6px; justify-items: center; pointer-events: none; }
  .bn { pointer-events: auto; display: flex; align-items: center; gap: 10px; min-width: 0; max-width: 100%; box-sizing: border-box; text-wrap: pretty; padding: 8px 14px; border-radius: 10px; font: 600 12.5px/1.3 Inter, -apple-system, system-ui, sans-serif;
    color: #fff; background: rgba(28,31,40,.94); border: 1px solid #343949; box-shadow: 0 6px 20px rgba(0,0,0,.4); }
  .bn.warn { background: rgba(245,165,36,.95); border-color: #f5a524; color: #1a1300; }
  .bn.bad { background: rgba(242,73,92,.95); border-color: #f2495c; }
  .bn.lock { background: rgba(20,22,30,.97); border-color: #f2495c; box-shadow: 0 0 0 2px rgba(242,73,92,.35), 0 6px 20px rgba(0,0,0,.4); }
  .bn.good { background: rgba(34,195,154,.95); border-color: #22c39a; color: #04140f; }
  .rules { display: grid; gap: 8px; padding: 6px 10px; } .rules .rr { display: flex; justify-content: space-between; gap: 14px; font-size: 12.5px; }
  .rules .rr span { color: var(--muted, #9aa0ae); } .rules .rr b { font-weight: 600; text-align: right; }
  .bn button { font: inherit; font-size: 11.5px; padding: 3px 9px; border-radius: 7px; border: 1px solid rgba(255,255,255,.35); background: rgba(255,255,255,.12); color: inherit; cursor: pointer; }
  .banners.flash .bn.lock { animation: shake .4s; }
  @keyframes shake { 25% { transform: translateX(-6px); } 50% { transform: translateX(6px); } 75% { transform: translateX(-3px); } }
  .money { display: flex; align-items: center; gap: 6px; background: var(--card2); border: 1px solid var(--line2); border-radius: 10px; padding: 4px 10px; flex: none; }
  .money:focus-within { border-color: var(--accent); }
  .money span { font-size: 18px; font-weight: 700; color: var(--muted); }
  .money input { width: 120px; border: none; background: none; font-size: 20px; font-weight: 700; padding: 4px 0; }
  details.adv summary { padding: 11px 14px; cursor: pointer; font-weight: 600; font-size: 13px; color: var(--muted); }
  details.adv[open] summary { border-bottom: 1px solid var(--line); }
  details.adv > .item + .item { border-top: 1px solid var(--line); }
  .ztab { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; padding: 7px 0; border-top: 1px solid var(--line); font-size: 12.5px; font-variant-numeric: tabular-nums; }
  .ztab.head { border-top: none; color: var(--muted); font-size: 11.5px; font-weight: 600; }
  .ztab.main { color: var(--accent2); font-weight: 700; }
  .bigout { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 18px; text-align: center; display: grid; gap: 6px; }
  .bigout .n { font-size: 34px; font-weight: 800; letter-spacing: -.02em; }
  .bigout .n small { font-size: 16px; font-weight: 600; color: var(--muted); }
  .meter { display: grid; gap: 4px; }
  .meter .bar { height: 8px; border-radius: 6px; background: var(--card2); overflow: hidden; }
  .meter .bar i { display: block; height: 100%; border-radius: 6px; background: var(--good); }
  .meter .bar i.warn { background: var(--warn); } .meter .bar i.bad { background: var(--bad); }
  .meter .lab { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); }
  .meter .lab b { color: var(--text); font-weight: 600; }
  .nday { font-size: 11px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; margin-top: 8px; }
  .nrow { display: grid; grid-template-columns: 64px 1fr auto; gap: 10px; align-items: center; padding: 6px 0; border-top: 1px solid var(--line); font-size: 12.5px; }
  .nrow .imp { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 6px; background: var(--warn); }
  .nrow .imp.hi { background: var(--bad); }
  .nrow small { color: var(--muted); font-size: 11.5px; }
  .nrow.soon { color: var(--bad); font-weight: 600; }
  .status { padding: 10px 12px; border-radius: 10px; background: var(--accentBg); color: var(--text); font-size: 12.5px; }

  @media (max-width: 620px) {
    .panel { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
    aside { border-right: none; border-bottom: 1px solid var(--line); }
    .tabs { flex-direction: row; overflow-x: auto; padding: 6px 8px; }
    .tabs button { width: auto; white-space: nowrap; }
    .grp, .quick, .foot, .conn { display: none; }
    .item select, .item input[type=range] { width: 140px; }
    .candle-pair { grid-template-columns: 1fr; }
  }
  `;

  const SIDE_HTML = side => `
    <div class="side" data-side="${side}">
      <div class="side-head"><span>${side === 'up' ? 'Up candles' : 'Down candles'}</span><input type="color" class="main"></div>
      <div class="rgb">
        <label>R<input type="number" min="0" max="255" data-ch="0"></label>
        <label>G<input type="number" min="0" max="255" data-ch="1"></label>
        <label>B<input type="number" min="0" max="255" data-ch="2"></label>
        <label>Hex<input type="text" class="hex" maxlength="7" spellcheck="false"></label>
      </div>
      <div class="field"><span>Opacity <b class="aVal"></b></span><input type="range" class="alpha" min="0.1" max="1" step="0.05"></div>
      <div class="extra">
        <label>Border <input type="color" class="border"></label>
        <label>Wick <input type="color" class="wick"></label>
      </div>
    </div>`;

  const ICON = {
    bug: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7a3 3 0 016 0M7 9h10v5a5 5 0 01-10 0z"/><path d="M12 11v8M3 13h4M17 13h4M4 7l3 3M20 7l-3 3M4 20l3.5-3M20 20l-3.5-3"/></svg>',
    logo: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="7" width="4" height="10" rx="1"/><rect x="5.5" y="4" width="1" height="16" rx=".5"/><rect x="10" y="5" width="4" height="8" rx="1"/><rect x="11.5" y="3" width="1" height="13" rx=".5"/><rect x="16" y="9" width="4" height="9" rx="1"/><rect x="17.5" y="6" width="1" height="15" rx=".5"/></svg>',
    wall: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>',
    candles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 3v4M7 17v4M17 3v6M17 17v4"/><rect x="4.5" y="7" width="5" height="10" rx="1"/><rect x="14.5" y="9" width="5" height="8" rx="1"/></svg>',
    ind: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l5-6 4 3 8-9"/><path d="M3 21h18"/></svg>',
    sounds: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13"/></svg>',
    trading: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 17h16"/><path d="M8 4v6M16 14v6"/></svg>',
    stream: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/></svg>',
    risk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>',
    size: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 12h2M14 12h2M8 16h2M14 16h2"/></svg>',
    prop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V10l7-5 7 5v11"/><path d="M10 21v-6h4v6"/></svg>',
    news: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h13v14a2 2 0 002 2H6a2 2 0 01-2-2V5z"/><path d="M17 9h3v10a2 2 0 01-2 2"/><path d="M8 9h5M8 13h5M8 17h3"/></svg>',
    journal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3V4z"/><path d="M5 17a3 3 0 013-3h11"/><path d="M9 8h6"/></svg>',
    app: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2.5"/><path d="M8 21h8M12 18v3"/><path d="M8 11l2.5 2.5L16 8"/></svg>',
    draw: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20L20 4"/><circle cx="4" cy="20" r="2"/><circle cx="20" cy="4" r="2"/><path d="M4 11h7"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>',
    extras: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/></svg>'
  };
  const PAGES = {
    wall: ['Wallpaper', 'Images and GIFs behind your chart.'],
    candles: ['Candles', 'Your own candle and Buy / Sell button colors. Only changes what you see.'],
    ind: ['Indicators', "Extra indicators on the chart, within your plan's limit."],
    sounds: ['Sounds', 'A sound when your orders fill, per order type.'],
    trading: ['Brackets', 'Win / lose amounts on your take-profit and stop orders, and faster order updates.'],
    stream: ['Streamer', 'Hide your P&L and balances while streaming.'],
    home: ['Overview', 'Your trading at a glance, and your end-of-day summary.'],
    journal: ['Trades', 'Every trade recorded automatically, with an optional chart video.'],
    risk: ['Limits', 'Daily limits and lockout. Never stops you closing a trade.'],
    size: ['Size', 'How many contracts to trade for the risk you choose.'],
    prop: ['Prop', 'Your funded-account rules, tracked live.'],
    news: ['News', 'High-impact US economic events, with warnings before they hit.'],
    extras: ['General', 'Ads, appearance and performance.'],
    keys: ['Shortcuts', 'Keyboard shortcuts and version.'],
    draw: ['Drawings', 'Unlimited drawings on any plan, drawn by Wick.'],
    app: ['Wick app', 'One journal, settings and lockout for Chrome and the TradingView app.']
  };
  // The sidebar's pages, and the tabs inside each page (each tab is one <section data-tab>).
  const NAV_PAGES = [
    ['home', 'Home', 'home', ['home', 'journal']],
    ['risk', 'Risk', 'risk', ['risk', 'prop', 'news']],
    ['orders', 'Orders', 'size', ['size', 'trading', 'sounds']],
    ['chart', 'Chart', 'candles', ['wall', 'candles', 'stream']],
    ['tools', 'Tools', 'draw', ['draw', 'ind']],
    ['settings', 'Settings', 'extras', ['extras', 'app', 'keys']]
  ];
  const TAB_PAGE = {}; for (const [k, , , tabs] of NAV_PAGES) for (const t of tabs) TAB_PAGE[t] = k;
  // A setting row: title, a one-line summary, the control, and optional details behind an (i).
  const item = (title, desc, control, more) => `<div class="item"><div class="txt"><b>${title}${more ? `<button class="info" type="button" tabindex="0" data-tip="${String(more).replace(/"/g, '&quot;')}" aria-label="More about this">i</button>` : ''}</b>${desc ? `<small>${desc}</small>` : ''}</div>${control}</div>`;
  // A titled group of settings. when = '#id' shows it only while that switch is on (or that number is above 0).
  const grp = (title, inner, when) => `<div class="card pg"${when ? ` data-when="${when}"` : ''}>${title ? `<div class="pg-h">${title}</div>` : ''}${inner}</div>`;
  const dep = (when, inner) => `<div class="dep" data-when="${when}">${inner}</div>`;
  const how = (title, inner) => `<details class="how"><summary>${title}</summary><div class="hint">${inner}</div></details>`;
  const NAV = ([k, label, icon, tabs]) => `<button data-page="${k}" title="${label}">${ICON[icon]}<span>${label}</span>${tabs.map(t => `<span class="badge" data-badge="${t}" hidden></span>`).join('')}</button>`;

  const HTML = `
  <button class="fab" title="Wick (Alt+Shift+W)">${ICON.logo}</button>
  <div class="banners" id="banners"></div>
  <div class="edge" id="tradeEdge"></div>
  <div class="counter" id="tradeCounter" hidden></div>
  <div class="panel">
    <aside>
      <div class="brand"><span class="logo">${ICON.logo}</span><span class="bname">Wick</span>
        <button class="navmini" id="navMini" title="Collapse sidebar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg></button>
        <button class="power" id="power" title="Turn everything off (Alt+Shift+X)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1011.4 0"/></svg></button></div>
      <div class="conn"><span class="dot" id="connDot"></span><div><b id="connName">TradingView</b><small id="connText">Checking…</small></div></div>
      <nav class="tabs">
        ${NAV_PAGES.slice(0, 5).map(NAV).join('')}
      </nav>
      <div class="quick">
        <label title="Wallpaper and candle colors together"><span>Skins <kbd>Alt+Shift+B</kbd></span><input type="checkbox" id="qSkins"></label>
        <label title="Wick's own indicators on the chart"><span>Scripts</span><input type="checkbox" id="qScripts"></label>
        <label><span>Sounds</span><input type="checkbox" id="qSounds"></label>
        <label><span>Streamer <kbd>Alt+Shift+S</kbd></span><input type="checkbox" id="qStream"></label>
      </div>
      <div class="tabs tabs-bottom"><button id="bugBtn" title="Report a bug">${ICON.bug}<span>Report a bug</span></button>${NAV(NAV_PAGES[5])}</div>
      <div class="foot"><span class="me" id="meAv">W</span><div class="who"><b id="meName">Wick</b><small id="meVer">v${VERSION} · Alt+Shift+W</small></div><button class="thm" id="thmBtn" title="Theme"></button></div>
    </aside>
    <main><div class="backdrop" id="backdrop"></div>
      <header><div class="t"><h1 id="pgTitle"></h1><p id="pgSub"></p></div><button class="pill live sbadge" id="strBadge" title="Streamer mode is on · click to turn off (Alt+Shift+S)" hidden>● Streamer</button><span class="pill" id="pill"></span><label class="hdr-ctl" id="hdrCtl" hidden><span id="hdrCtlLbl"></span></label><button class="x" title="Close">×</button></header>
      <div class="subtabs" id="subTabs" hidden></div>
      <div class="offbar" id="offbar">Everything is turned off. Your settings are saved. <button class="btn primary slim" id="powerOn">Turn back on</button></div>
      <div class="content">

    <section data-tab="wall">
      <div class="card">${item('Show wallpaper', 'Images, GIFs and animated WebP behind your candles.', '<input type="checkbox" id="wEnabled">')}</div>
      <div class="card wp-now">
        <div class="wp-prev" id="wPrev" title="Click or drag to choose what stays in view"><img id="wPrevImg" alt=""><i id="wDot"></i><span id="wPrevEmpty">No wallpaper yet</span></div>
        <div class="wp-meta">
          <b id="wName">—</b><small id="wSize"></small>
          <div class="row"><label class="btn slim">＋ Add<input type="file" id="file" accept="image/*,video/mp4,video/webm" multiple hidden></label><label class="btn slim" id="wReplaceBtn">⟲ Replace<input type="file" id="wReplace" accept="image/*,video/mp4,video/webm" hidden></label><button class="btn slim" id="wRemove">Remove</button><button class="btn slim" id="next">Next →</button></div>
          <small class="hint">Images, GIFs and videos (MP4 / WebM). Or drop files anywhere on this window.<br>Click or drag the picture to choose what stays in view · <a href="#" id="wCenter">Center</a></small>
          <div class="msg" id="wMsg"></div>
        </div>
      </div>
      ${grp('Look', `
        ${item('Fit', '', '<div class="seg" id="wFit"><button data-v="cover">Fill</button><button data-v="contain">Fit</button><button data-v="stretch">Stretch</button></div>')}
        <div class="item" id="wFitWarn" hidden><div class="txt"><small id="wFitWarnTxt"></small></div><button class="btn" id="wFitFill">Use Fill</button></div>
        ${item('Zoom <span class="hint" id="wZoomVal"></span>', '', '<input type="range" id="wZoom" min="1" max="3" step="0.05">')}
        ${item('Dim <span class="hint" id="wDimVal"></span>', 'Darkens the picture so candles stand out.', '<input type="range" id="wDim" min="0" max="0.8" step="0.02">')}
        ${item('Blur <span class="hint" id="wBlurVal"></span>', '', '<input type="range" id="wBlur" min="0" max="20" step="1">')}
        ${item('Auto-dim for readability', 'Darkens bright pictures so candles stay easy to read.', '<input type="checkbox" id="wAutoDim">')}
        ${item('Tint with TradingView\'s color', 'Blends the picture toward your chart background.', '<input type="checkbox" id="wTint">')}
        ${item('Strength <span class="hint" id="opVal"></span>', 'How strongly the image shows through.', '<input type="range" id="opacity" min="0.05" max="1" step="0.05">')}
        ${item('Blend', 'Match this to your chart theme.', `<select id="blend">
          <option value="lighten">Dark chart – subtle</option><option value="screen">Dark chart – vivid</option>
          <option value="darken">Light chart – subtle</option><option value="multiply">Light chart – vivid</option></select>`)}
        <div class="row" style="padding:4px 14px 12px"><button class="btn slim" id="wReset">Reset look</button></div>`)}
      ${grp('Your wallpapers <small class="hint" style="display:inline;font-weight:400">· recently used first · click one to use it</small>', '<div class="sub"><div class="grid" id="grid"></div></div>')}
      ${grp('Per-chart wallpaper', `<div class="sub">
        <div class="hint" id="wPanelHint">For layouts with more than one chart: pick a chart, then its wallpaper.</div>
        <div class="row" id="wPanels"></div>
        <div class="row"><span class="hint" id="wPanelLbl" style="flex:1"></span><select id="wPanelPick"></select></div>
      </div>`)}
    </section>

    <section data-tab="candles">
      <div class="card">${item('Custom candle colors', 'Recolors candles, wicks and borders on your screen.', '<input type="checkbox" id="cEnabled">')}</div>
      <div class="card"><div class="card-h">Presets</div><div class="presets" id="presets"></div></div>
      <div class="candle-pair">${SIDE_HTML('up')}${SIDE_HTML('down')}</div>
      <div class="card">
        ${item('Separate border & wick colors', 'Pick border and wick colors on their own.', '<input type="checkbox" id="cSeparate">')}
        ${item('Recolor volume bars', 'Volume bars follow your candle colors.', '<input type="checkbox" id="cVolume">')}
        ${item("Chart's current colors", 'These are the colors being replaced.', '<div class="detected" id="detected"></div>')}
        <div class="item" id="cNeutral" hidden><div class="txt"><small id="cNeutralTxt"></small></div><button class="btn" id="cNeutralFix">Make them colored</button></div>
        <div class="sub"><div class="row"><button class="btn" id="redetect">Re-detect colors</button><button class="btn" id="cReset">Turn off</button></div></div>
      </div>
      ${grp('Chart buttons', `
        ${item('Buy button', '', '<div class="row"><span class="hint" id="gBuyLbl"></span><input type="color" id="gBuy"><button class="btn slim" id="gBuyReset">Reset</button></div>')}
        ${item('Sell button', '', '<div class="row"><span class="hint" id="gSellLbl"></span><input type="color" id="gSell"><button class="btn slim" id="gSellReset">Reset</button></div>')}`)}
    </section>

    <section data-tab="ind">
      <div class="status" id="iStatus"></div>
      <div class="sgroup" id="iList"><h3>Your indicators</h3></div>
      <div class="card"><div class="sub">
        <div class="row"><select id="iType" style="flex:1"></select><button class="btn primary slim" id="iAdd">＋ Add</button></div>
        <div class="msg" id="iMsg"></div>
        <div class="hint">Drawn on the main chart pane. Click ⚙ on an indicator for its settings.</div>
      </div></div>
    </section>

    <section data-tab="sounds">
      <div class="card">
        ${item('Order sounds', 'Plays when your orders fill.', '<input type="checkbox" id="sEnabled">', 'Works with any broker connected in TradingView, including Tradovate and NinjaTrader.')}
        ${dep('#sEnabled', `
          ${item('Volume <span class="hint" id="sVolVal"></span>', '', '<input type="range" id="sVol" min="0.05" max="1" step="0.05">')}
          ${item('One sound for all fills', 'Same sound for every order type.', '<input type="checkbox" id="sOne">')}
          ${item("Mute TradingView's own fill sound", 'So you only hear yours.', '<input type="checkbox" id="sMuteTV">')}`)}
      </div>
      <div class="dep" data-when="#sEnabled"><div class="sgroup" id="sFills"><h3>Fills</h3></div></div>
      <div class="dep" data-when="#sEnabled"><div class="sgroup" id="sOther"><h3>Other order events</h3></div></div>
      <div class="sgroup" data-when="#sEnabled"><h3>Your sounds</h3>
        <div class="chips" id="sChips"></div>
        <label class="btn">＋ Upload sounds (MP3, WAV…)<input type="file" id="sFile" accept="audio/*" multiple hidden></label>
        <div class="msg" id="sMsg"></div>
      </div>
      <div class="last" id="sLast"></div>
      <div class="hint" data-when="#sEnabled">Click the chart once after opening it, so the browser allows sound.</div>
    </section>

    <section data-tab="home">
      <div class="hint" id="hAcctNote" hidden></div><div class="h-bar"><div class="seg" id="hUnit"><button data-v="usd">$</button><button data-v="pct">%</button><button data-v="r">R</button><button data-v="points">Points</button><button data-v="ticks">Ticks</button></div>
        <div class="seg" id="hRange"><button data-v="month">Month</button><button data-v="all">All time</button></div>
        <div class="seg" id="hAcct" title="Paper = TradingView Paper Trading"><button data-v="real">Real</button><button data-v="paper">Paper</button><button data-v="all">Both</button></div>
        <span style="flex:1"></span><button class="btn primary slim" id="hShare">Share P&amp;L</button></div>
      <div class="hint h-unitnote" id="hUnitNote" hidden></div>
      <div class="h-stats" id="hStats"></div>
      <div class="h-streak hint" id="hStreak"></div>
      <div class="h-mid">
        <div class="card h-today" id="hToday"></div>
        <div class="card h-cal"><div class="h-cal-h"><b id="hMonth"></b><span style="flex:1"></span><button class="btn slim" id="hPrev">‹</button><button class="btn slim" id="hNext">›</button></div><div class="h-grid" id="hGrid"></div></div>
      </div>
      <div class="card"><div class="pg-h">P&amp;L <span class="hint" style="display:inline;font-weight:400">· line: running total · bars: each day</span></div><div class="h-chart" id="hChart"></div></div>
      <div class="hint" id="hEmpty" hidden>Your recorded trades show up here. Turn on <b>Home → Trades → Recording</b> and take a trade.</div>
      ${grp('Day summary', `
        ${item('End-of-day notification', 'After the futures close: your P&amp;L and trade count, with a share card.', '<select id="gEod"><option value="traded">When I traded</option><option value="always">Always</option><option value="off">Off</option></select>', 'Shows once a day, on the chart and as a computer notification (if you allow notifications). With Streamer mode on, the amount is left out.')}
        ${item('Session closes at (New York time)', '', '<select id="gEodClose"><option value="16:00">4:00 PM</option><option value="16:15">4:15 PM</option><option value="17:00">5:00 PM</option></select>')}`)}
    </section>

    <section data-tab="journal">
      ${grp('Recording', `
        ${item('Record my trades', 'Entry, exit, size, P&amp;L and time held.', '<input type="checkbox" id="rOn">')}
        ${dep('#rOn', `
          ${item('Record chart video', 'Films the chart for each trade.', '<input type="checkbox" id="rVideo">', 'From entry until a few seconds after exit. Keeps recording in a background tab. No permission pop-ups.')}
          ${dep('#rVideo', `
            ${item('Video quality', '<span id="rQualHint"></span>', '<select id="rQuality"><option value="540">Small (fits Notion free)</option><option value="720">720p</option><option value="1080">1080p</option><option value="1440">1440p</option><option value="2160">4K</option><option value="native">Native</option></select>', 'Small fits Notion\'s free plan (about 2 minutes). Native records at your chart\'s real screen pixels, the sharpest your screen can give. 1440p and up record as MP4 on your graphics card when it supports that.')}
            ${item('Keep videos', 'Older videos are deleted. Trades are kept.', '<select id="rKeep"><option value="10">Last 10</option><option value="25">Last 25</option><option value="50">Last 50</option><option value="100">Last 100</option></select>')}`)}`)}`)}
      <div class="status" id="rStats"></div>
      <div class="sgroup" id="rList"><h3>Recent trades</h3></div>
      ${grp('Save to a folder', `
        ${item('Save to a folder', 'Trades and videos as normal files.', '<input type="checkbox" id="fOn">', 'Copies trades.csv, a backup file and every video into a folder you pick. Needed for Notion sync, and for the lockout to stay in step between Chrome and the desktop app.')}
        ${dep('#fOn', `<div class="sub">
          <div class="row"><span class="hint" id="fStatus" style="flex:1"></span><button class="btn slim" id="fPick">Choose folder…</button><button class="btn slim" id="fReconnect" hidden>Allow access again</button></div>
          <div class="row"><button class="btn slim" id="fRestore">Restore trades from folder</button><span class="hint" id="fStore" style="flex:1;text-align:right"></span></div>
          <div class="msg" id="fMsg"></div>
        </div>`)}`)}
      <div class="card pg homeonly" id="nzCard">
        <div class="pg-h">Notion journal</div>
        <div class="dep" id="nzOff">
          <div class="sub">
            <div class="hint">Every trade goes to your Notion Trades database by itself, with its chart video when it fits your Notion plan. Trades already in your Notion journal (same ticker and entry minute) are skipped.</div>
            <div class="row" id="nzOldRow" style="display:none"><span class="hint" style="flex:1"><b>Found the Notion sync you set up before.</b> Use the same key and database.</span><button class="btn primary slim" id="nzOld">Use it</button></div>
            <ol class="hint nz-steps"><li>Open <b>notion.so/profile/integrations</b> → <b>New integration</b> → copy its <b>Internal Integration Secret</b>.</li><li>In Notion, open your Trades database → <b>…</b> (top right) → <b>Connections</b> → add that integration.</li><li>Paste the secret and the database link below.</li></ol>
            <div class="row"><input type="password" id="nzKey" placeholder="Integration secret (ntn_…)" autocomplete="new-password" spellcheck="false" style="flex:1"></div>
            <div class="row"><input type="text" id="nzLink" placeholder="Link to your Trades database" autocomplete="off" spellcheck="false" style="flex:1"></div>
            <div class="row"><select id="nzAcctNew" title="Account, for trades that aren't Paper Trading"><option value="Prop / Funded">Prop / Funded</option><option value="Live">Live</option></select>
              <select id="nzFrom" style="flex:1"><option value="all">Send every trade Wick has recorded</option><option value="month">Send this month's trades</option><option value="today">Send today's trades</option><option value="now">Only new trades from now on</option></select>
              <button class="btn primary" id="nzGo">Connect</button></div>
            <div class="msg" id="nzMsg"></div>
            <div class="hint">Your secret is stored on this PC, encrypted with your Windows login, and only sent to Notion.</div>
          </div>
        </div>
        <div class="dep" id="nzOn" hidden>
          <div class="item"><div class="txt"><b id="nzState">Connected</b><small id="nzSub"></small></div><div class="row" style="flex:none"><button class="btn slim" id="nzSync">Sync now</button><button class="btn slim" id="nzOff2">Disconnect</button></div></div>
          ${item('Account', "For trades that aren't Paper Trading (those say Paper).", '<select id="nzAcct"><option value="Prop / Funded">Prop / Funded</option><option value="Live">Live</option></select>')}
          <div class="sub" id="nzMsg2Box" style="display:none"><div class="msg" id="nzMsg2"></div></div>
        </div>
      </div>
      <div class="card pg nothome"><div class="pg-h">Notion journal</div><div class="sub"><div class="hint">Connect Notion in the <b>Wick app</b> window (Home → Trades): it sends every trade from Chrome and the TradingView app.</div></div></div>
      <div class="row"><button class="btn" id="rCsv">⬇ Export CSV (Excel)</button><button class="btn" id="rClear">Clear journal</button></div>
      ${how('How recording works', `Keeps recording when TradingView is in a background tab or minimized, and catches up on trades made while it was closed, including trades placed on your broker's own app. In Chrome, add tradingview.com to Settings → Performance → Memory Saver → "Always keep these sites active".`)}
      <div class="player" id="rPlayer" hidden><div class="pbox"><div class="row between"><b id="rPTitle"></b><button class="x" id="rPClose">×</button></div><div class="hint pmsg" id="rPMsg" hidden></div><video id="rVideoEl" controls playsinline></video><div class="row"><a class="btn" id="rPDown" download>⬇ Download video</a></div></div></div>
    </section>

    <section data-tab="risk">
      <div class="status" id="kStatus"></div>
      ${grp('Daily limits', `
        ${item('Daily lockout', 'Stop trading for the day when a limit is hit.', '<input type="checkbox" id="kOn">', 'TradingView turns down every new order (buttons, order panel, price ladder, right-click menus, hotkeys) until the next session at 6 PM ET. You can always close a trade you\'re in.')}
        ${item('Max daily loss ($)', 'Closed trades today plus open P&amp;L.', '<input type="number" id="kLoss" min="0" max="1000000" step="50">')}
        ${item('Max trades per day', '0 = no limit.', '<input type="number" id="kTrades" min="0" max="100" step="1">', 'Once your last trade closes (win or loss), you\'re locked until 6 PM ET. During that last trade you can manage it, but not open another market.')}
        ${item('Stop after a profit of ($)', 'Lock in a good day. 0 = off.', '<input type="number" id="kProfit" min="0" max="1000000" step="50">')}`)}
      ${grp('Markets', `
        ${item('Trading symbols', 'e.g. MNQ, MGC. Empty = all.', '<input type="text" id="kSyms" placeholder="All" autocomplete="off" spellcheck="false" style="text-transform:uppercase">', 'Only these markets can be traded. Orders on anything else (like NQ while you chart it) are turned down, with a one-click switch to your micro. Closing a position always works.')}`)}
      ${grp('On the chart', `
        ${item('Trade counter', 'Trades used of your max.', '<input type="checkbox" id="kCounter">', 'Turns amber with 2 left, red with 1 left, pulses with a red screen edge on your last trade, and locks when you\'re done. Drag it anywhere.')}
        ${item('Warn me at', 'Share of the loss limit.', '<select id="kWarn"><option value="50">50%</option><option value="70">70%</option><option value="80">80%</option><option value="90">90%</option></select>')}`)}
      <div class="hint" id="kFrozen" hidden>🔒 Your limits can't be changed until the lock ends at 6 PM ET.</div>
      <div class="card" id="kLockCard" hidden>
        <div class="sub"><b id="kLockReason"></b><div class="hint">Unlocking early means breaking your own rule. You have to wait 5 minutes, then type a sentence.</div>
          <div class="row"><button class="btn" id="kUnlock">Unlock early</button></div>
          <div id="kPhraseBox" hidden><div class="hint">Type exactly: <b>I am breaking my own trading rules</b></div>
            <div class="row"><input type="text" id="kPhrase" autocomplete="off" spellcheck="false" style="flex:1"></div>
            <div class="row"><button class="btn" id="kConfirm" disabled>Unlock for the rest of today</button><button class="btn slim" id="kCancel">Stay locked</button></div></div></div>
      </div>
      ${how('How the lockout works', `If you hit a limit while in a trade, you can still close or shrink it, but not add to it. New orders lock as soon as you're flat. With <b>Home → Trades → Save to a folder</b> set to the same folder in Chrome and the desktop app, a lock in one locks the other. "Turn everything off" doesn't stop the lockout. It covers TradingView only, not your broker's own app.`)}
    </section>

    <section data-tab="size">
      <div class="card">
        ${item('Calculator style', '',  '<div class="seg" id="zView"><button data-v="simple">Simple</button><button data-v="classic">Classic</button></div>')}
      </div>
      <div class="card">
        ${item('<span id="zRiskLbl">How much do you want to risk?</span>', '<span id="zRiskSub">Per trade, in dollars.</span>', '<div class="money"><span id="zUnitSym">$</span><input type="number" id="zRisk" min="0" max="1000000" step="any"></div>')}
        ${item('Stop', '<span id="zStopSub">Auto: a typical stop from your chart. Manual: type your stop in points.</span>', '<div class="row" style="flex:none"><div class="seg" id="zStopSeg"><button data-v="auto">Auto</button><button data-v="manual">Manual</button></div><div class="money" id="zPtsBox"><input type="number" id="zPts" min="0" max="100000" step="any" placeholder="0" style="width:80px;font-size:16px"><span style="font-size:13px">pts</span></div></div>')}
      </div>
      <div class="bigout" id="zOut"></div>
      <div class="sgroup" id="zTable"><h3>With a tighter or wider stop</h3></div>
      <details class="card adv" id="zAdv">
        <summary>Options: symbol, your own stop, % of account</summary>
        ${item('Symbol', 'Uses your chart by default.', '<select id="zSym"></select>')}
        ${item('Risk as', '', '<select id="zMode"><option value="usd">Dollars</option><option value="pct">% of account</option></select>')}
        ${item('Stop', 'Automatic uses your chart\'s average candle.', '<select id="zStopMode"><option value="auto">Automatic</option><option value="manual">I\'ll set it</option></select>')}
        ${item('Automatic stop size', 'How many average candles away your stop usually is.', '<select id="zAtr"><option value="0.5">½ candle</option><option value="1">1 candle</option><option value="1.5">1½ candles</option><option value="2">2 candles</option><option value="3">3 candles</option></select>')}
        ${item('My stop', '', '<div class="row" style="flex:none"><input type="number" id="zStop" min="0" max="100000" step="any"><select id="zUnit" style="width:100px"><option value="ticks">Ticks</option><option value="points">Points</option></select></div>')}
      </details>
    </section>

    <section data-tab="prop">
      <div class="card">
        ${item('Track a prop account', 'Rules are detected from the account connected in TradingView.', '<input type="checkbox" id="pOn">', 'Wick reads which account you\'re on (e.g. MyFundedFutures: MFFUEV… = evaluation, MFFUSF… = sim funded, BLDR = Builder) and uses that firm\'s rules: max loss limit and how it trails, daily loss limit, profit target, consistency and max contracts. Hitting the max loss or daily loss limit locks new orders until 6 PM ET; closing a trade always works. Firms change rules often, so check your dashboard.')}
      </div>
      ${dep('#pOn', `
        <div class="card"><div class="sub" id="pLive"></div></div>
        <div class="card"><div class="rules" id="pRules"></div></div>
        <div class="card" id="pMllBox" hidden>${item('Max loss option', 'Picked when you bought the account.', '<select id="pMll"><option value="">$2,000 (standard)</option><option value="1">$1,500 (lower-priced option)</option></select>', 'MyFundedFutures Builder 50K comes with a $2,000 or a $1,500 max loss limit, chosen at checkout. The account name doesn\'t say which, so pick yours once; Wick keeps it for this account.')}</div>
        <div class="card" id="pPickBox" hidden>${item('Your plan', 'Wick couldn\'t tell from this account\'s name.', `<select id="pPick"><option value="">Pick your plan…</option>${presetOptions().replace('<option value="auto">Auto-detect from your account</option><option value="">Custom</option>', '')}</select>`)}</div>
        <div class="sub" id="pPlan"></div>`)}
      <div hidden>
        <select id="pPreset">${presetOptions()}</select><span id="pAcct"></span><input type="checkbox" id="pPnl">
        <input type="number" id="pStart"><input type="number" id="pDd"><select id="pType"><option value="eod"></option><option value="intraday"></option><option value="static"></option></select>
        <input type="checkbox" id="pStop"><input type="number" id="pOff"><input type="number" id="pDaily"><input type="number" id="pMax">
        <input type="checkbox" id="pEnforce"><input type="number" id="pLock"><input type="number" id="pTarget"><input type="number" id="pCons">
        <input type="number" id="pDays"><input type="number" id="pBest"><input type="checkbox" id="pConsLock"><button id="pReset"></button>
      </div>
    </section>

    <section data-tab="news">
      <div class="card">
        ${item('News warnings', 'A countdown before high-impact events.', '<input type="checkbox" id="nOn">')}
        ${dep('#nOn', `
          ${item('Warn me', '', '<select id="nMins"><option value="5">5 min before</option><option value="10">10 min before</option><option value="15">15 min before</option><option value="30">30 min before</option><option value="60">1 hour before</option></select>')}
          ${item('Include medium impact', '', '<input type="checkbox" id="nMed">')}
          ${item('Beep 1 minute before', '', '<input type="checkbox" id="nSound">')}
          ${item('Pause new entries', 'Around high-impact news.', '<input type="checkbox" id="nLock">', 'Covers the Buy/Sell buttons for a few minutes either side of high-impact news. Never blocks closing a trade.')}
          ${dep('#nLock', item('Pause window', '', '<select id="nAround"><option value="1">± 1 min</option><option value="2">± 2 min</option><option value="5">± 5 min</option><option value="10">± 10 min</option></select>'))}`)}
      </div>
      ${dep('#nOn', `<div class="sgroup" id="nList"><h3>Upcoming (New York time)</h3></div>
      <div class="hint">US events from TradingView's economic calendar. Refreshes every 30 minutes.</div>`)}
    </section>

    <section data-tab="trading">
      ${grp('Brackets', `
        ${item('Cancel the other exit when one fills', 'For Tradovate-style brackets. Cancels only.', '<input type="checkbox" id="xOco">', 'When your take-profit or stop fills and the position is closed, Wick cancels the exit that\'s left. It only cancels exit orders that were sitting there while you were in that position, never entry orders or other symbols, and it never places or changes an order. Try it on a demo account first.')}
        <div class="item"><div class="txt"><small id="ocoStatus" class="oco-st">Off</small></div></div>
        <div class="sub" id="ocoLog" hidden></div>`)}
      <div class="card">
        ${item('Paper Trading looks like Tradovate', 'Paper take-profit / stop lines drawn as plain "Buy stop" / "Sell limit" orders, like on Tradovate.', '<input type="checkbox" id="xPaperTv">', 'On Paper Trading, TradingView shows your take-profit and stop as bracket tags (orange and teal, with ticks). On Tradovate the same orders are plain order lines in TradingView\'s buy / sell colors. This draws Paper Trading\'s the Tradovate way, so practice looks like the real thing; Wick\'s win / lose labels show on them too. Looks only: your paper orders don\'t change, and you can still drag or cancel them.')}
        ${item('Show win / lose on TP & SL orders', 'For Tradovate-style brackets.', '<input type="checkbox" id="xBrk">')}
        ${item('Show as', '', '<select id="xBrkMode"><option value="ticks">Ticks</option><option value="money">Money</option><option value="both">Ticks + money</option></select>')}
        ${item('Distance from right edge', 'Slide labels so they sit next to your order labels.', '<input type="number" id="xBrkRight" min="0" max="800" step="10">')}
      </div>
      ${grp('Order updates', `
        ${item('Faster order updates', 'Demo and prop accounts only.', '<select id="gFast"><option value="0">Off (TradingView\'s 1 s)</option><option value="500">Every 500 ms</option><option value="250">Every 250 ms</option><option value="150">Every 150 ms</option></select>', 'TradingView checks Tradovate for your orders and positions about once a second, so fills show up late. This checks more often while you\'re in a trade, have working orders, or just placed one, and goes back to normal when you\'re flat. It doesn\'t make fills happen sooner at the exchange; it shows them sooner, so sounds, the journal, brackets and the lockout react sooner. Only on demo-type accounts (that includes prop accounts). If Tradovate pushes back with errors, it slows down for a minute.')}
        <div class="item"><div class="txt"><small id="gFastSt" class="oco-st">Off</small></div></div>`)}
      <div class="hint">Win / lose labels only read your orders. "Cancel the other exit" can cancel orders, and only exits.</div>
    </section>

    <section data-tab="stream">
      <div class="card">
        ${item('Streamer mode', 'Hide P&L, balance, equity and margin. Shortcut: <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>', '<input type="checkbox" id="xStream">')}
        ${item('Also on the chart', 'Mask P&amp;L and contract counts on your lines.', '<input type="checkbox" id="xStreamChart">')}
        ${dep('#xStreamChart', item('Hide ticks and points too', 'Off = ticks stay visible.', '<input type="checkbox" id="xStreamTicks">'))}
        ${item('Hide contract count', 'On position and order lines. Ticks stay.', '<input type="checkbox" id="xHideQty">', 'Hides how many contracts you have open on the chart\'s position and order lines, even with Streamer mode off. P&amp;L in ticks or money stays as it is.')}
        ${item('Style', '', '<select id="xStreamStyle"><option value="blur">Blur</option><option value="hide">Cover completely</option></select>')}
      </div>
      <div class="hint">Covers the account panel, money columns in your history tables, and amounts on the chart. Prices and symbols stay visible.</div>
    </section>

    <section data-tab="draw">
      <div class="card pg">
        <div class="pg-h">Your drawings</div>
        <div class="item"><div class="txt"><b id="dCount">—</b><small id="dCountSub"></small></div><button class="btn" id="dHideAll">Hide all</button><button class="btn" id="dDelAll">Remove all</button></div>
        <div class="item" id="dTvRow" hidden><div class="txt"><b id="dTv">—</b><small>TradingView's own drawings count toward its cap (30 on the free plan, hidden ones and other symbols included). Wick's don't.</small></div></div>
        <div class="item"><div class="txt"><b id="dTpl">Drawing templates</b><small id="dTplSub"></small></div><button class="btn" id="dTplCopy">Copy from TradingView</button></div>
        <div id="dList"></div>
        <button class="btn" id="dClearSym" hidden>Remove all on this symbol</button>
      </div>
      <div class="card pg">
        <div class="pg-h">Wick drawings</div>
        ${item('Wick drawings', 'Show and draw Wick drawings.', '<input type="checkbox" id="dOn">')}
        <div class="hint" style="padding:2px 14px 10px">TradingView's free plan caps drawings per chart. Wick draws these itself, on its own layer over the chart, so they don't count toward that cap: draw as many as you like. They're pinned to price and time, look like TradingView's, and are shared between Chrome and the TradingView app.</div>
        ${item("Use TradingView's buttons", "TradingView's buttons for these tools (Horizontal Ray, Vertical Line, Trend Line, Rectangle, Curve, Highlighter, Long / Short Position, Price Range, Trend-Based Fib Extension) and their hotkeys draw Wick's unlimited version.", '<input type="checkbox" id="dUseTv">', 'Turn off to get TradingView\'s own versions of these tools back (they count toward its cap).')}
        ${item('Show the Wick drawing toolbar', 'A small bar on the chart with the same tools. Drag it by its handle.', '<input type="checkbox" id="dBar">')}
        <div class="item"><div class="txt"><b>TradingView buttons found</b><small id="dFound">—</small></div></div>
        <div class="item"><div class="txt"><b>How it works</b><small>Pick a tool, then click (or drag) on the chart. Click a drawing to select it: drag it or its handles, change color, width, style, fill, text, middle line and extend in the bar above it. Del removes it, Esc cancels.</small></div></div>
      </div>
    </section>

    <section data-tab="app">
      <div class="card pg">
        <div class="pg-h">Connection</div>
        <div class="linkopt">${item('Connect this browser to the Wick app', 'Shares your journal, chart videos, settings and lockout with the Wick app on this PC.', '<input type="checkbox" id="aLink">', 'Talks only to the Wick app on this computer (127.0.0.1), never the internet. The first time, Chrome may ask to let tradingview.com reach apps on this device: allow it. Settings that belong to one window stay put: where this panel sits, the wallpaper picked from this browser\'s library, and folder access.')}</div>
        <div class="item"><div class="txt"><b id="aState">Not connected</b><small id="aSub"></small></div><span class="dot" id="aDot"></span></div>
      </div>
      <div class="card pg homeonly">
        <div class="pg-h">TradingView desktop app</div>
        <div class="item"><div class="txt"><b id="aTv">Checking…</b><small id="aTvSub"></small></div><button class="btn primary" id="aOpenTv">Open TradingView</button></div>
        ${item('Open TradingView when Wick starts', '', '<input type="checkbox" id="aTvAuto">')}
        ${item('Notice when TradingView opens without Wick', 'Offers to reopen it with Wick.', '<input type="checkbox" id="aTvWatch">')}
      </div>
      <div class="card pg homeonly">
        <div class="pg-h">Wick</div>
        ${item('Start with Windows', 'Starts in the tray, so the journal and lockout are ready.', '<input type="checkbox" id="aLogin">')}
        <div class="item" id="aAuthRow" hidden><div class="txt"><b id="aAuth">Tester sign-in</b><small id="aAuthSub"></small></div><button class="btn" id="aAuthOut">Sign out</button></div>
        <div class="item"><div class="txt"><b id="aUpd">Updates</b><small id="aUpdSub"></small></div><a class="btn" id="aUpdDl" hidden href="https://github.com/antoniog06/tv-wallpaper/releases/latest" target="_blank" rel="noopener">Download latest</a><button class="btn" id="aUpdBtn">Check now</button></div>
        ${item('Send error reports', 'If something breaks inside Wick, it tells us by itself.', '<input type="checkbox" id="aErrs">', 'Sends what broke, your tester name, Wick version, which switches are on and the last few log lines. Account names, balances and prices are taken out on this PC first.')}
        <div class="item"><div class="txt"><b>Your data</b><small id="aData">Trades, videos and settings live on this PC.</small></div><button class="btn" id="aFolder">Open folder</button></div>
      </div>
      <div class="card pg notapp">
        <div class="pg-h">Get the Wick app</div>
        <div class="hint">The Wick app runs on its own (in the tray), opens the TradingView desktop app with Wick already in it, and keeps one journal, one set of settings and one lockout for Chrome and the desktop app. Download <b>Wick Setup</b> from <a href="https://github.com/antoniog06/tv-wallpaper/releases/latest" target="_blank" rel="noopener">github.com/antoniog06/tv-wallpaper/releases</a>, run it, then switch on “Connect this browser” above.</div>
      </div>
    </section>

    <section data-tab="extras">
      ${grp('Performance', `
        ${item('This TradingView window', 'Last minute.', '<span class="hint" id="perfLine">–</span>', 'Wick: how much time Wick itself used, per second. TradingView freezes: moments the page was stuck for more than 50 ms (any cause). If the chart lags while Wick stays at a few ms/s, the slowdown is TradingView itself (e.g. a lot of 1-minute history loaded), not Wick.')}`)}
      <div class="card">
        ${item('Turn everything off', 'Your settings stay saved.', '<input type="checkbox" id="gAllOff">', 'Stops every feature at once, except the daily lockout if it\'s on. Shortcut: Alt+Shift+X.')}
        ${item('Hide ads', "Hides TradingView's ads, and closes its upgrade and offer pop-ups (like Black Friday deals) and offer buttons.", '<input type="checkbox" id="xAds">')}
        ${item('Your name', 'Shown at the bottom of the sidebar.', '<input type="text" id="gName" maxlength="24" placeholder="Your name" style="width:150px">')}
        ${item('Theme', 'Auto follows your TradingView theme.', '<div class="seg" id="gTheme"><button data-v="auto">Auto</button><button data-v="dark">Dark</button><button data-v="light">Light</button></div>')}
        ${item('Glass panel', 'Your wallpaper shows softly behind this window.', '<input type="checkbox" id="gGlass">')}
        ${dep('#gGlass', item('Backdrop dim <span class="hint" id="gDimVal"></span>', '', '<input type="range" id="gDim" min="30" max="90" step="2">'))}
        ${item('Button position', 'Drag the button anywhere.', '<button class="btn slim" id="gResetPos">Reset</button>')}
      </div>
    </section>

    <section data-tab="keys">
      <div class="card">
        ${item('Open / close this window', '', '<span><kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>W</kbd></span>')}
        ${item('Streamer mode on / off', '', '<span><kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd></span>')}
        ${item('Everything off / on', '', '<span><kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>X</kbd></span>')}
        ${item('Skins (wallpaper + candles) on / off', '', '<span><kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd></span>')}
      </div>
      <div class="card">
        ${item('Version', 'Updates install automatically.', `<span class="hint">v${VERSION}</span>`)}
        ${item('Source & help', '', '<a href="https://github.com/antoniog06/tv-wallpaper" target="_blank" rel="noopener">GitHub ↗</a>')}
      </div>
    </section>

      </div>
    </main>
  </div>`;

  function buildUI() {
    if (document.getElementById('tvwp-host')) return;
    const host = document.createElement('div');
    host.id = 'tvwp-host';
    document.documentElement.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    for (const ev of ['keydown', 'keypress', 'keyup']) {
      host.addEventListener(ev, e => { if (inOurField(e)) e.stopPropagation(); });
    }
    // Last resort: if TradingView already swallowed a key before we could stop it (it can get there
    // first in the desktop app), type the character into our box ourselves.
    host.addEventListener('keydown', e => { if (inOurField(e)) typeSwallowed(e); }, true);
    root.addEventListener('click', e => {
      const row = e.target.closest && e.target.closest('.item');
      if (!row || e.target.closest('input, select, button, a, .seg, label, textarea')) return;
      const boxes = [...row.querySelectorAll('input[type=text]')].filter(i => i.offsetParent !== null);
      if (boxes.length === 1) { boxes[0].focus(); boxes[0].select(); }
    });
    root.addEventListener('focusout', e => {
      const t = e.target;
      if (t && t.__tvwpDirty) { t.__tvwpDirty = false; t.dispatchEvent(new Event('change', { bubbles: true })); }
    }, true);
    root.innerHTML = `<style>${CSS}</style>${HTML}`;
    const textify = el => { el.type = 'text'; el.inputMode = 'decimal'; el.autocomplete = 'off'; el.spellcheck = false; };
    root.querySelectorAll('input[type=number]').forEach(textify);
    new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches && n.matches('input[type=number]')) textify(n);
      if (n.querySelectorAll) n.querySelectorAll('input[type=number]').forEach(textify);
    } }).observe(root, { childList: true, subtree: true });
    const $ = sel => root.querySelector(sel);
    const fab = $('.fab'), panel = $('.panel');

    /* ---- floating button: drag to move, click to open ---- */
    function placeFab() {
      const x = S.ui.x ?? 60, y = S.ui.y ?? (window.innerHeight - 130);
      const cx = Math.min(Math.max(4, x), window.innerWidth - 40);
      const cy = Math.min(Math.max(4, y), window.innerHeight - 40);
      fab.style.left = cx + 'px';
      fab.style.top = cy + 'px';
      return [cx, cy];
    }
    function placePanel() {
      if (WICK_HOME) return;
      placeFab();
      const pw = panel.offsetWidth || 780, ph = panel.offsetHeight || 580;
      let left = S.ui.px ?? Math.round((window.innerWidth - pw) / 2);
      let top = S.ui.py ?? Math.round((window.innerHeight - ph) / 2);
      left = Math.min(Math.max(8, left), Math.max(8, window.innerWidth - pw - 8));
      top = Math.min(Math.max(8, top), Math.max(8, window.innerHeight - ph - 8));
      panel.style.left = left + 'px';
      panel.style.top = top + 'px';
    }
    // drag the window by its header
    const head = $('header');
    let wdrag = null;
    head.addEventListener('pointerdown', e => {
      if (WICK_HOME || e.target.closest('button, .pill')) return;
      wdrag = { sx: e.clientX, sy: e.clientY, ox: panel.offsetLeft, oy: panel.offsetTop };
      try { head.setPointerCapture(e.pointerId); } catch (err) {}
    });
    head.addEventListener('pointermove', e => {
      if (!wdrag) return;
      S.ui.px = wdrag.ox + e.clientX - wdrag.sx; S.ui.py = wdrag.oy + e.clientY - wdrag.sy;
      placePanel();
    });
    head.addEventListener('pointerup', () => { if (wdrag) { wdrag = null; save(null); } });
    let drag = null;
    fab.addEventListener('pointerdown', e => {
      drag = { sx: e.clientX, sy: e.clientY, ox: fab.offsetLeft, oy: fab.offsetTop, moved: false };
      try { fab.setPointerCapture(e.pointerId); } catch (err) {}
    });
    fab.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved) {
        S.ui.x = drag.ox + dx; S.ui.y = drag.oy + dy;
        placeFab();
        if (panel.classList.contains('open')) placePanel();
      }
    });
    fab.addEventListener('pointerup', () => {
      if (!drag) return;
      const moved = drag.moved;
      drag = null;
      if (moved) save(null);
      else toggle();
    });
    function toggle(force) {
      // Linked to the Wick app (TradingView desktop app or Chrome): Wick lives in its own window (taskbar), not on the chart
      if (!WICK_HOME && appAlive()) {
        panel.classList.remove('open');
        if (force !== false) bridgeSend({ t: 'show' });
        return;
      }
      const open = force ?? !panel.classList.contains('open');
      panel.classList.toggle('open', open);
      if (open) { renderAllUI(); placePanel(); }
    }
    $('.x').onclick = () => toggle(false);
    window.addEventListener('keydown', e => {
      if (!(e.altKey && e.shiftKey && (e.key === 'W' || e.key === 'w'))) return;
      e.preventDefault();
      if (!WICK_HOME) toggle();
    }, true);
    window.addEventListener('resize', () => { placeFab(); if (panel.classList.contains('open')) placePanel(); });
    placeFab();
    // No Wick button on the chart while this window is linked to the Wick app (it's in the taskbar).
    // If the app ever goes away, the button comes back so Wick stays reachable.
    const fabCheck = () => {
      const appOwned = WICK_HOME || appAlive();
      if (fab.hidden !== appOwned) fab.hidden = appOwned;
      if (appOwned && !WICK_HOME && panel.classList.contains('open')) panel.classList.remove('open');
    };
    fabCheck(); setInterval(fabCheck, 700);

    /* ---- tabs ---- */
    // (i) details: one floating tip for the whole panel
    const tip = document.createElement('div');
    tip.className = 'tip'; tip.hidden = true; root.appendChild(tip);
    const showTip = el => {
      tip.textContent = el.dataset.tip; tip.hidden = false;
      const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      let x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
      let y = r.bottom + 8; if (y + h > innerHeight - 8) y = r.top - h - 8;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    };
    root.addEventListener('pointerover', e => { const el = e.target.closest && e.target.closest('button.info'); if (el) showTip(el); });
    root.addEventListener('pointerout', e => { if (e.target.closest && e.target.closest('button.info')) tip.hidden = true; });
    root.addEventListener('focusin', e => { if (e.target.matches && e.target.matches('button.info')) showTip(e.target); });
    root.addEventListener('focusout', e => { if (e.target.matches && e.target.matches('button.info')) tip.hidden = true; });
    root.addEventListener('click', e => { const el = e.target.closest && e.target.closest('button.info'); if (el) { e.preventDefault(); e.stopPropagation(); tip.hidden ? showTip(el) : (tip.hidden = true); } }, true);
    $('.content').addEventListener('scroll', () => { tip.hidden = true; });
    // show settings only when the switch they depend on is on
    function syncDeps() {
      root.querySelectorAll('[data-when]').forEach(el => {
        const neg = el.dataset.when[0] === '!', c = root.querySelector(neg ? el.dataset.when.slice(1) : el.dataset.when);
        let on = !c ? true : c.type === 'checkbox' ? c.checked : +String(c.value).replace(/[^\d.]/g, '') > 0;
        if (neg && c) on = !on;
        if (el.hidden === on) el.hidden = !on;
      });
    }
    buildUI.syncDeps = syncDeps;
    buildUI.applyBackdrop = () => {
      const bd = $('#backdrop');
      bd.style.backgroundImage = backdropUrl ? `url("${backdropUrl}")` : '';
      bd.classList.toggle('has', !!backdropUrl && !S.extras.allOff);
      panel.classList.toggle('glass', S.ui.glass !== false);
      panel.style.setProperty('--bdDim', Math.max(20, Math.min(95, +S.ui.glassDim || 62)) + '%');
    };
    buildUI.applyBackdrop();
    root.addEventListener('change', () => requestAnimationFrame(syncDeps));
    root.addEventListener('input', () => requestAnimationFrame(syncDeps));
    setInterval(() => { if (panel.classList.contains('open')) syncDeps(); }, 600);
    // Each page's main on/off switch sits in the title bar, like a window toolbar.
    const MASTER = { wall: ['wEnabled', 'Show'], candles: ['cEnabled', 'On'], journal: ['rOn', 'Recording'], sounds: ['sEnabled', 'On'], stream: ['xStream', 'On'], risk: ['kOn', 'Lockout'], prop: ['pOn', 'Tracking'], news: ['nOn', 'On'], draw: ['dOn', 'On'] };
    const masterHome = {};
    // while a tab's main switch is off, say what the tab does and where the switch is (instead of a blank page)
    for (const [tab, [id, lbl]] of Object.entries(MASTER)) {
      const sec = root.querySelector(`section[data-tab="${tab}"]`); if (!sec) continue;
      const n = document.createElement('div'); n.className = 'card offnote'; n.dataset.when = '!#' + id;
      n.innerHTML = `<b>${PAGES[tab][1]}</b><small>Off. Turn on <b>${lbl}</b> at the top right.</small>`;
      sec.insertBefore(n, sec.firstChild);
    }
    function placeMaster(t) {
      const slot = $('#hdrCtl');
      for (const [tab, [id]] of Object.entries(MASTER)) {           // put every switch back home first
        const el = root.getElementById ? root.getElementById(id) : $('#' + id);
        if (!el) continue;
        if (!masterHome[id]) {
          const row = el.closest('.item');
          masterHome[id] = { parent: el.parentNode, next: el.nextSibling, row, card: row && row.parentNode };
        }
        const h = masterHome[id];
        if (el.parentNode !== h.parent) h.parent.insertBefore(el, h.next);
        if (h.row) h.row.classList.remove('moved');
        if (h.card && h.card.classList) h.card.classList.remove('moved-card');
      }
      const m = MASTER[t];
      if (!m) { slot.hidden = true; return; }
      const el = $('#' + m[0]), h = masterHome[m[0]];
      if (!el || !h) { slot.hidden = true; return; }
      $('#hdrCtlLbl').textContent = m[1];
      slot.appendChild(el); slot.hidden = false;
      if (h.row) h.row.classList.add('moved');
      // a card that held only that switch disappears
      if (h.card && h.card.classList && h.card.classList.contains('card') && ![...h.card.children].some(c => c !== h.row && !(c.classList && c.classList.contains('pg-h'))))
        h.card.classList.add('moved-card');
    }
    function showTab(t) {
      if (!PAGES[t] || !TAB_PAGE[t]) t = 'home';
      const pg = NAV_PAGES.find(p => p[0] === TAB_PAGE[t]);
      S.ui.sub = S.ui.sub || {}; S.ui.sub[pg[0]] = t;
      root.querySelectorAll('.tabs button[data-page]').forEach(b => b.classList.toggle('on', b.dataset.page === pg[0]));
      root.querySelectorAll('section').forEach(s => s.classList.toggle('on', s.dataset.tab === t));
      const strip = $('#subTabs');
      strip.innerHTML = pg[3].map(k => `<button data-sub="${k}" class="${k === t ? 'on' : ''}">${PAGES[k][0]}</button>`).join('');
      strip.hidden = pg[3].length < 2;
      strip.querySelectorAll('button').forEach(b => b.onclick = () => { S.ui.tab = b.dataset.sub; save(null); showTab(b.dataset.sub); });
      $('#pgTitle').textContent = pg[1];
      $('#pgSub').textContent = PAGES[t][1];
      placeMaster(t);
      if (t === 'home') renderHome();
      if (t === 'app') renderAppPage();
      if (t === 'draw') renderDrawPage();
      if (t === 'wall' && typeof renderWallUI === 'function') renderWallUI();
      $('.content').scrollTop = 0;
      syncDeps();
    }
    S.ui.closed = S.ui.closed || {};
    root.querySelectorAll('.tabs button[data-page]').forEach(b => b.onclick = () => {
      const pg = NAV_PAGES.find(x => x[0] === b.dataset.page), t = (S.ui.sub && S.ui.sub[pg[0]]) || pg[3][0];   // the tab you were last on
      S.ui.tab = t; save(null); showTab(t); placePanel();
    });

    /* ---- wallpaper tab ---- */
    let wallList = [];
    async function renderGrid() {
      const grid = $('#grid');
      let list = [];
      try { list = await DB.all(); } catch (e) {}
      const used = S.wall.used || {};
      list.sort((a, b) => (used[b.id] || b.added || 0) - (used[a.id] || a.added || 0));   // recently used first
      wallList = list;
      grid.innerHTML = '';
      if (!list.length) { grid.innerHTML = '<div class="empty">No wallpapers yet — add some images or GIFs</div>'; renderPanels(); return; }
      for (const w of list) {
        const d = document.createElement('div');
        d.className = 'thumb' + (w.id === S.wall.currentId ? ' active' : '');
        const img = document.createElement('img');
        img.src = w.thumb;
        d.appendChild(img);
        if (w.animated) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = w.video ? 'VIDEO' : 'GIF'; d.appendChild(t); }
        const del = document.createElement('button');
        del.className = 'del'; del.title = 'Remove'; del.textContent = '×';
        d.appendChild(del);
        d.onclick = () => { S.wall.currentId = w.id; S.wall.enabled = true; save('wall'); loadWallpaper().then(renderWallUI); renderWallUI(); };
        del.onclick = async e => {
          e.stopPropagation();
          await DB.del(w.id);
          for (const k of Object.keys(S.wall.perPanel || {})) if (S.wall.perPanel[k] === w.id) delete S.wall.perPanel[k];
          if (S.wall.currentId === w.id) {
            const rest = list.filter(x => x.id !== w.id);
            S.wall.currentId = rest.length ? rest[0].id : null;
            loadWallpaper();
          }
          save('wall'); syncPanelSources();
          bc && bc.postMessage({ type: 'list' });
          renderWallUI();
        };
        grid.appendChild(d);
      }
      renderPanels();
    }
    // the shape of your chart (in the Wick app window: the TradingView window's chart)
    function chartShape(k) {
      const lay = WICK_HOME ? (bridge.status && bridge.status.layout) : chartLayout();
      const list = (lay && lay.charts) || [];
      const c = list[(k || 1) - 1] || list[0];
      return c && c[0] > 80 && c[1] > 60 ? c : null;
    }
    function renderPreview() {
      const w = S.wall, cur = wallList.find(x => x.id === w.currentId);
      // the preview has your chart's shape and the same look as on the chart
      const shape = chartShape(1), ar = shape ? shape[0] / shape[1] : 16 / 9;
      $('#wPrev').style.aspectRatio = String(Math.min(3.2, Math.max(.6, ar)));
      const img = $('#wPrevImg'), z = w.fit === 'stretch' ? 1 : (w.zoom || 1);
      img.style.transformOrigin = `${(w.posX ?? .5) * 100}% ${(w.posY ?? .5) * 100}%`;
      img.style.transform = z !== 1 ? `scale(${z})` : '';
      const pw = $('#wPrev').clientWidth || 260, blur = (w.blur || 0) * pw / ((shape && shape[0]) || 1280);
      img.style.filter = [w.dim ? `brightness(${1 - Math.min(.9, w.dim)})` : '', blur ? `blur(${blur.toFixed(1)}px)` : ''].filter(Boolean).join(' ');
      img.style.opacity = String(Math.max(.25, w.opacity ?? 1));
      // Stretch on a picture that isn't your chart's shape squashes it
      const imgAr = cur && cur.w && cur.h ? cur.w / cur.h : 0, off = imgAr ? ar / imgAr : 1;
      const warn = w.fit === 'stretch' && imgAr && (off > 1.25 || off < .8);
      $('#wFitWarn').hidden = !warn;
      if (warn) $('#wFitWarnTxt').textContent = `Stretch is squashing this picture: it's ${imgAr < 1 ? 'tall' : 'wide'} (${cur.w} × ${cur.h}) and your chart is ${ar > imgAr ? 'wider' : 'taller'}. Fill keeps its shape (the edges are cropped; drag the picture to choose what stays in view). Fit shows all of it.`;
      $('#wPrevImg').src = (cur && cur.video ? cur.thumb : backdropUrl) || (cur && cur.thumb) || '';
      $('#wPrevImg').style.objectFit = w.fit === 'contain' ? 'contain' : w.fit === 'stretch' ? 'fill' : 'cover';
      $('#wPrevImg').style.objectPosition = `${(w.posX ?? .5) * 100}% ${(w.posY ?? .5) * 100}%`;
      $('#wPrevEmpty').hidden = !!(backdropUrl || cur);
      $('#wDot').hidden = !(backdropUrl || cur);
      $('#wDot').style.left = (w.posX ?? .5) * 100 + '%'; $('#wDot').style.top = (w.posY ?? .5) * 100 + '%';
      $('#wName').textContent = cur ? (cur.name || (cur.animated ? 'Animated wallpaper' : 'Wallpaper')) : 'No wallpaper';
      $('#wSize').textContent = cur ? [cur.video ? 'Video' : cur.animated ? 'GIF' : 'Image', cur.w && cur.h ? `${cur.w} × ${cur.h}` : ''].filter(Boolean).join(' · ') : 'Add an image, GIF or video to start.';
      $('#wReplaceBtn').hidden = $('#wRemove').hidden = !cur;
    }
    function renderPanels() {
      const homeLay = WICK_HOME ? (bridge.status && bridge.status.layout) : null;
      const n = Math.max(1, WICK_HOME ? ((homeLay && homeLay.charts && homeLay.charts.length) || 1) : containers().length), pp = S.wall.perPanel || {};
      if (renderPanels.sel == null || renderPanels.sel > n) renderPanels.sel = 1;
      const thumbOf = id => (wallList.find(x => x.id === id) || {}).thumb;
      $('#wPanels').innerHTML = Array.from({ length: n }, (_, i) => {
        const k = i + 1, t = thumbOf(pp[k] || S.wall.currentId);
        return `<button class="pnlb${k === renderPanels.sel ? ' on' : ''}" data-k="${k}" style="${t ? `background-image:url('${t}')` : ''}">${k}</button>`;
      }).join('');
      $('#wPanelHint').hidden = n > 1;
      const k = renderPanels.sel;
      $('#wPanelLbl').textContent = WICK_HOME && !homeLay ? 'Open TradingView to see your charts here.' : n > 1 ? `Chart ${k} of ${n}` : 'Chart 1 (the only chart in your TradingView layout)';
      $('#wPanelPick').innerHTML = '<option value="">Same as main wallpaper</option>' +
        wallList.map((w, i) => `<option value="${w.id}">${(w.name || (w.animated ? 'GIF' : 'Image') + ' ' + (i + 1)).replace(/</g, '&lt;')}</option>`).join('');
      $('#wPanelPick').value = pp[k] || '';
      root.querySelectorAll('#wPanels .pnlb').forEach(b => b.onclick = () => { renderPanels.sel = +b.dataset.k; renderPanels(); });
    }
    $('#wPanelPick').onchange = e => {
      S.wall.perPanel = S.wall.perPanel || {};
      if (e.target.value) S.wall.perPanel[renderPanels.sel] = e.target.value; else delete S.wall.perPanel[renderPanels.sel];
      save('wall'); syncPanelSources(); renderPanels();
    };
    function renderWallUI() {
      const w = S.wall;
      $('#wEnabled').checked = w.enabled;
      $('#opacity').value = w.opacity; $('#opVal').textContent = Math.round(w.opacity * 100) + '%';
      $('#blend').value = w.blend;
      root.querySelectorAll('#wFit button').forEach(b => b.classList.toggle('on', b.dataset.v === (w.fit || 'cover')));
      $('#wZoom').value = w.zoom || 1; $('#wZoomVal').textContent = Math.round((w.zoom || 1) * 100) + '%';
      $('#wDim').value = w.dim || 0; $('#wDimVal').textContent = Math.round((w.dim || 0) * 100) + '%';
      $('#wBlur').value = w.blur || 0; $('#wBlurVal').textContent = (w.blur || 0) + ' px';
      $('#wAutoDim').checked = !!w.autoDim; $('#wTint').checked = !!w.tint;
      renderGrid().then(renderPreview);
      renderPreview();
    }
    $('#file').onchange = async e => {
      const files = [...e.target.files];
      e.target.value = '';
      if (!files.length) return;
      $('#wMsg').textContent = 'Adding…';
      const problems = await addFiles(files);
      $('#wMsg').textContent = problems.join(' · ');
      renderWallUI();
    };
    $('#next').onclick = async () => {
      const list = (await DB.all()).sort((a, b) => a.added - b.added);
      if (!list.length) return;
      const i = list.findIndex(w => w.id === S.wall.currentId);
      S.wall.currentId = list[(i + 1) % list.length].id;
      S.wall.enabled = true;
      save('wall'); loadWallpaper().then(renderWallUI); renderWallUI();
    };
    $('#wEnabled').onchange = e => { S.wall.enabled = e.target.checked; save('wall'); refreshWall(); };
    let wallSaveT = null;
    const wallLive = (fn) => e => { fn(e); refreshWall(); renderPreview(); clearTimeout(wallSaveT); wallSaveT = setTimeout(() => save('wall'), 250); };
    $('#opacity').oninput = wallLive(e => { S.wall.opacity = parseFloat(e.target.value); $('#opVal').textContent = Math.round(S.wall.opacity * 100) + '%'; });
    $('#wZoom').oninput = wallLive(e => { S.wall.zoom = +e.target.value; $('#wZoomVal').textContent = Math.round(S.wall.zoom * 100) + '%'; });
    $('#wDim').oninput = wallLive(e => { S.wall.dim = +e.target.value; $('#wDimVal').textContent = Math.round(S.wall.dim * 100) + '%'; });
    $('#wBlur').oninput = wallLive(e => { S.wall.blur = +e.target.value; $('#wBlurVal').textContent = S.wall.blur + ' px'; });
    $('#blend').onchange = e => { S.wall.blend = e.target.value; save('wall'); refreshWall(); };
    root.querySelectorAll('#wFit button').forEach(b => b.onclick = () => { S.wall.fit = b.dataset.v; save('wall'); refreshWall(); renderWallUI(); });
    $('#wFitFill').onclick = () => { S.wall.fit = 'cover'; save('wall'); refreshWall(); renderWallUI(); };
    $('#wAutoDim').onchange = e => { S.wall.autoDim = e.target.checked; save('wall'); refreshWall(); };
    $('#wTint').onchange = e => { S.wall.tint = e.target.checked; chartBgCache.at = 0; save('wall'); refreshWall(); };
    $('#wCenter').onclick = e => { e.preventDefault(); S.wall.posX = .5; S.wall.posY = .5; save('wall'); refreshWall(); renderPreview(); };
    // Remove / Replace the wallpaper you're using now
    async function removeWallpaper(id) {
      await DB.del(id);
      for (const k of Object.keys(S.wall.perPanel || {})) if (S.wall.perPanel[k] === id) delete S.wall.perPanel[k];
      if (S.wall.used) delete S.wall.used[id];
      if (S.wall.currentId === id) {
        const rest = (await DB.all()).sort((a, b) => ((S.wall.used || {})[b.id] || b.added || 0) - ((S.wall.used || {})[a.id] || a.added || 0));
        S.wall.currentId = rest.length ? rest[0].id : null;
        loadWallpaper();
      }
      save('wall'); syncPanelSources(); bc && bc.postMessage({ type: 'list' });
    }
    $('#wRemove').onclick = async () => { if (S.wall.currentId) { await removeWallpaper(S.wall.currentId); renderWallUI(); } };
    $('#wReplace').onchange = async e => {
      const f = [...e.target.files]; e.target.value = '';
      if (!f.length) return;
      const old = S.wall.currentId;
      $('#wMsg').textContent = 'Replacing…';
      const problems = await addFiles(f.slice(0, 1));
      if (!problems.length && old && old !== S.wall.currentId) {
        for (const k of Object.keys(S.wall.perPanel || {})) if (S.wall.perPanel[k] === old) S.wall.perPanel[k] = S.wall.currentId;
        await DB.del(old); if (S.wall.used) delete S.wall.used[old]; save('wall'); syncPanelSources();
      }
      $('#wMsg').textContent = problems.join(' · ');
      renderWallUI();
    };
    // drop images / GIFs / videos anywhere on the Wick window
    {
      let depth = 0;
      const isFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
      panel.addEventListener('dragenter', e => { if (!isFiles(e)) return; e.preventDefault(); depth++; panel.classList.add('drop'); });
      panel.addEventListener('dragover', e => { if (isFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
      panel.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; panel.classList.remove('drop'); } });
      panel.addEventListener('drop', async e => {
        if (!isFiles(e)) return;
        e.preventDefault(); depth = 0; panel.classList.remove('drop');
        const files = [...e.dataTransfer.files].filter(f => /^(image|video)\//.test(f.type));
        if (!files.length) return;
        S.ui.tab = 'wall'; showTab('wall');
        $('#wMsg').textContent = 'Adding…';
        const problems = await addFiles(files);
        $('#wMsg').textContent = problems.join(' · ');
        renderWallUI();
      });
    }
    $('#wReset').onclick = () => { Object.assign(S.wall, { zoom: 1, posX: .5, posY: .5, dim: 0, blur: 0, fit: 'cover' }); save('wall'); refreshWall(); renderWallUI(); };
    // focus point: click or drag on the preview
    {
      const pv = $('#wPrev'); let drag = false;
      const setPos = e => {
        const r = pv.getBoundingClientRect();
        S.wall.posX = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100) / 100;
        S.wall.posY = Math.round(Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * 100) / 100;
        renderPreview(); refreshWall();
      };
      pv.addEventListener('pointerdown', e => { drag = true; pv.setPointerCapture(e.pointerId); setPos(e); e.preventDefault(); });
      pv.addEventListener('pointermove', e => { if (drag) setPos(e); });
      pv.addEventListener('pointerup', () => { if (drag) { drag = false; save('wall'); } });
    }

    /* ---- candles tab ---- */
    const toHex = rgb => '#' + rgb.map(v => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0')).join('');
    const normHex = h => { const p = parseColor((h || '').startsWith('#') ? h : '#' + h); return p ? toHex(p) : ''; };
    let candleTimer = null;
    function commitCandles() {
      clearTimeout(candleTimer);
      candleTimer = setTimeout(() => { save('candles'); rebuildLookup(); redraw(); }, 80);
    }
    function paintSide(side) {
      const el = root.querySelector(`.side[data-side="${side}"]`);
      const c = S.candles, hex = c[side], rgb = parseColor(hex) || [0, 0, 0], a = c[side + 'A'] ?? 1;
      const active = root.activeElement;
      el.querySelector('.main').value = hex;
      el.querySelectorAll('input[data-ch]').forEach(inp => { if (inp !== active) inp.value = rgb[+inp.dataset.ch]; });
      const hx = el.querySelector('.hex');
      if (hx !== active) hx.value = hex;
      el.querySelector('.alpha').value = a;
      el.querySelector('.aVal').textContent = Math.round(a * 100) + '%';
      el.querySelector('.extra').classList.toggle('on', !!c.separate);
      const cap = side === 'up' ? 'Up' : 'Down';
      el.querySelector('.border').value = c['border' + cap];
      el.querySelector('.wick').value = c['wick' + cap];
    }
    function renderDetected() {
      const box = $('#detected');
      box.innerHTML = '';
      const names = CANDLE_NAMES;
      // in the Wick app window there's no chart: show the TradingView window's colors
      const src = WICK_HOME ? ((bridge.status && bridge.status.layout && bridge.status.layout.detected) || {}) : detected;
      const keys = Object.keys(names).filter(k => src[k]);
      const note = $('#cNeutral');
      if (!keys.length) { box.innerHTML = `<span class="hint">${WICK_HOME ? 'Open TradingView to see its colors.' : 'Not detected yet — using TradingView defaults. Click Re-detect once the chart loads.'}</span>`; note.hidden = true; return; }
      for (const k of keys) {
        const i = document.createElement('i');
        i.style.background = src[k];
        i.title = names[k] + ': ' + src[k] + (isNeutral(src[k]) ? ' (not repainted: TradingView uses this color for text too)' : '');
        if (isNeutral(src[k])) i.classList.add('skip');
        box.appendChild(i);
      }
      const neu = neutralParts(src);
      note.hidden = !neu.length;
      if (neu.length) $('#cNeutralTxt').textContent = `Your chart's ${neu.map(k => names[k].toLowerCase()).join(', ')} ${neu.length === 1 ? 'is' : 'are'} white, black or gray in TradingView. TradingView uses those colors for text and its logo too, so Wick leaves them alone (otherwise the logo turns your candle color). Click “Make them colored” to switch those parts of TradingView's candles to green/red; Wick then paints them your colors.`;
    }
    $('#cNeutralFix').onclick = () => {
      if (WICK_HOME) bridgeSend({ t: 'fixCandles' });
      else fixNeutralCandles();
      setTimeout(renderDetected, 1200);
    };
    function renderCandleUI() {
      $('#cEnabled').checked = S.candles.enabled;
      $('#cSeparate').checked = !!S.candles.separate;
      $('#cVolume').checked = S.candles.volume !== false;
      paintSide('up'); paintSide('down');
      renderDetected();
    }
    function setSideColor(side, hex) {
      const cap = side === 'up' ? 'Up' : 'Down';
      if (!S.candles.separate) { S.candles['border' + cap] = hex; S.candles['wick' + cap] = hex; }
      S.candles[side] = hex;
      S.candles.enabled = true;
      renderCandleUI(); commitCandles();
    }
    for (const side of ['up', 'down']) {
      const el = root.querySelector(`.side[data-side="${side}"]`);
      const cap = side === 'up' ? 'Up' : 'Down';
      el.querySelector('.main').oninput = e => setSideColor(side, e.target.value);
      el.querySelectorAll('input[data-ch]').forEach(inp => {
        inp.oninput = () => {
          const v = parseInt(inp.value, 10);
          if (Number.isNaN(v)) return;
          const rgb = (parseColor(S.candles[side]) || [0, 0, 0]).slice(0, 3);
          rgb[+inp.dataset.ch] = Math.max(0, Math.min(255, v));
          setSideColor(side, toHex(rgb));
        };
      });
      el.querySelector('.hex').oninput = e => { const h = normHex(e.target.value); if (h) setSideColor(side, h); };
      el.querySelector('.alpha').oninput = e => {
        S.candles[side + 'A'] = parseFloat(e.target.value);
        S.candles.enabled = true;
        renderCandleUI(); commitCandles();
      };
      el.querySelector('.border').oninput = e => { S.candles['border' + cap] = e.target.value; S.candles.enabled = true; commitCandles(); };
      el.querySelector('.wick').oninput = e => { S.candles['wick' + cap] = e.target.value; S.candles.enabled = true; commitCandles(); };
    }
    $('#cEnabled').onchange = e => { S.candles.enabled = e.target.checked; commitCandles(); };
    $('#cSeparate').onchange = e => {
      S.candles.separate = e.target.checked;
      if (!S.candles.separate) {
        S.candles.borderUp = S.candles.wickUp = S.candles.up;
        S.candles.borderDown = S.candles.wickDown = S.candles.down;
      }
      renderCandleUI(); commitCandles(); placePanel();
    };
    $('#cVolume').onchange = e => { S.candles.volume = e.target.checked; commitCandles(); };
    $('#redetect').onclick = () => { applyCandles(); renderCandleUI(); };
    $('#cReset').onclick = () => { S.candles.enabled = false; renderCandleUI(); commitCandles(); };
    for (const [name, up, down] of PRESETS) {
      const b = document.createElement('button');
      b.className = 'preset';
      b.innerHTML = `<i style="background:${up}"></i><i style="background:${down}"></i>`;
      b.append(name);
      b.onclick = () => {
        Object.assign(S.candles, { up, down, borderUp: up, wickUp: up, borderDown: down, wickDown: down, separate: false, enabled: true });
        renderCandleUI(); commitCandles();
      };
      $('#presets').appendChild(b);
    }

    /* ---- sounds tab ---- */
    let soundFiles = [];
    function soundOptions(selected) {
      const opts = ['<option value="none">None</option>', '<optgroup label="Built-in">'];
      for (const [k, v] of Object.entries(TONES)) opts.push(`<option value="tone:${k}">${v}</option>`);
      opts.push('</optgroup>');
      if (soundFiles.length) {
        opts.push('<optgroup label="Your sounds">');
        for (const f of soundFiles) {
          const name = f.name.replace(/[<>&"]/g, '');
          opts.push(`<option value="file:${f.id}">${name}</option>`);
        }
        opts.push('</optgroup>');
      }
      const sel = document.createElement('select');
      sel.innerHTML = opts.join('');
      sel.value = selected;
      if (sel.value !== selected) sel.value = 'none';
      return sel;
    }
    function soundRow(label, getRef, setRef, getOn, setOn) {
      const row = document.createElement('div');
      row.className = 'srow';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      if (getOn) { cb.checked = getOn(); cb.onchange = () => { setOn(cb.checked); saveSounds(); }; }
      else cb.style.visibility = 'hidden';
      const lbl = document.createElement('span');
      lbl.className = 'lbl';
      lbl.textContent = label;
      const sel = soundOptions(getRef());
      sel.onchange = () => { setRef(sel.value); saveSounds(); playSound(sel.value); };
      const play = document.createElement('button');
      play.className = 'play';
      play.title = 'Test';
      play.textContent = '▶';
      play.onclick = () => playSound(sel.value);
      row.append(cb, lbl, sel, play);
      return row;
    }
    function saveSounds() { save('sounds'); }
    async function renderSoundUI() {
      const so = S.sounds;
      try { soundFiles = (await DB.soundsAll()).sort((a, b) => a.added - b.added); } catch (e) { soundFiles = []; }
      $('#sEnabled').checked = so.enabled;
      $('#sVol').value = so.volume;
      $('#sVolVal').textContent = Math.round(so.volume * 100) + '%';
      $('#sOne').checked = so.oneForAll;
      $('#sMuteTV').checked = so.muteTV;
      const fills = $('#sFills'), other = $('#sOther');
      fills.querySelectorAll('.srow').forEach(r => r.remove());
      other.querySelectorAll('.srow').forEach(r => r.remove());
      if (so.oneForAll) {
        fills.appendChild(soundRow('All fills', () => so.all, v => { so.all = v; }));
      } else {
        for (const k of FILL_SLOTS) {
          fills.appendChild(soundRow(SLOT_LABELS[k].replace(' fill', ''), () => so.slots[k].s, v => { so.slots[k].s = v; },
            () => so.slots[k].on, v => { so.slots[k].on = v; }));
        }
      }
      for (const k of ['partial', 'placed', 'cancelled', 'rejected']) {
        other.appendChild(soundRow(SLOT_LABELS[k].replace('Order ', '').replace(/^./, c => c.toUpperCase()), () => so.slots[k].s, v => { so.slots[k].s = v; },
          () => so.slots[k].on, v => { so.slots[k].on = v; }));
      }
      const chips = $('#sChips');
      chips.innerHTML = soundFiles.length ? '' : '<span class="hint">None yet</span>';
      for (const f of soundFiles) {
        const c = document.createElement('div');
        c.className = 'chip';
        const n = document.createElement('span');
        n.textContent = f.name;
        n.title = f.name;
        const pb = document.createElement('button');
        pb.textContent = '▶'; pb.title = 'Play';
        pb.onclick = () => playSound('file:' + f.id);
        const db = document.createElement('button');
        db.textContent = '×'; db.title = 'Remove';
        db.onclick = async () => {
          await DB.soundDel(f.id);
          bufferCache.delete(f.id);
          const ref = 'file:' + f.id;
          if (so.all === ref) so.all = 'tone:chime';
          for (const k of Object.keys(so.slots)) if (so.slots[k].s === ref) so.slots[k].s = DEFAULTS.sounds.slots[k].s;
          saveSounds();
          bc && bc.postMessage({ type: 'soundlist' });
          renderSoundUI();
        };
        c.append(n, pb, db);
        chips.appendChild(c);
      }
      $('#sLast').textContent = lastEvent ? 'Last: ' + lastEvent : '';
      if (panel.classList.contains('open')) placePanel();
    }
    buildUI.onEvent = () => { const el = $('#sLast'); if (el) el.textContent = 'Last: ' + lastEvent; };
    $('#sEnabled').onchange = e => { S.sounds.enabled = e.target.checked; saveSounds(); applyMute(); };
    $('#sVol').oninput = e => {
      S.sounds.volume = parseFloat(e.target.value);
      $('#sVolVal').textContent = Math.round(S.sounds.volume * 100) + '%';
      saveSounds();
    };
    $('#sVol').onchange = () => playSound(S.sounds.oneForAll ? S.sounds.all : S.sounds.slots.market.s);
    $('#sOne').onchange = e => { S.sounds.oneForAll = e.target.checked; saveSounds(); renderSoundUI(); };
    $('#sMuteTV').onchange = e => {
      S.sounds.muteTV = e.target.checked;
      saveSounds();
      if (!applyMute()) $('#sMsg').textContent = 'Open a chart with trading connected, then this takes effect.';
    };
    $('#sFile').onchange = async e => {
      const files = [...e.target.files];
      e.target.value = '';
      const problems = [];
      for (const f of files) {
        if (f.size > 10e6) { problems.push(`${f.name} is over 10 MB`); continue; }
        try {
          await ctx().decodeAudioData(await f.arrayBuffer());   // make sure it plays
          const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
          await DB.soundPut({ id, name: f.name.replace(/\.[^.]+$/, ''), blob: f, added: Date.now() });
        } catch (err) {
          problems.push(`Couldn't play ${f.name}`);
        }
      }
      $('#sMsg').textContent = problems.join(' · ');
      bc && bc.postMessage({ type: 'soundlist' });
      renderSoundUI();
    };

    /* ---- indicators tab ---- */
    const iType = $('#iType');
    iType.innerHTML = Object.entries(IND_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    const IND_COLORS = ['#2962ff', '#ff9800', '#e040fb', '#00bcd4', '#ffeb3b'];
    function saveInd() { save('ind'); startInd(); renderIndUI(); }
    let openIndId = null;
    function indSettingsBox(ind, lbl, rowColor) {
      const box = document.createElement('div');
      box.className = 'iset srow';
      for (const [key, label, kind, a, b] of [...(IND_FIELDS[ind.type] || []), ...STYLE_FIELDS]) {
        const l = document.createElement('label');
        l.textContent = label;
        let inp;
        if (kind === 'bool') {
          inp = document.createElement('input');
          inp.type = 'checkbox';
          inp.checked = !!ind[key];
          inp.style.justifySelf = 'start';
          inp.onchange = () => { ind[key] = inp.checked; save('ind'); startInd(); };
        } else if (kind === 'int' || kind === 'float') {
          inp = document.createElement('input');
          inp.type = 'number'; inp.min = a; inp.max = b;
          inp.step = kind === 'int' ? '1' : '0.05';
          inp.value = ind[key];
          inp.onchange = () => {
            let v = kind === 'int' ? parseInt(inp.value, 10) : parseFloat(inp.value);
            if (!isFinite(v)) { inp.value = ind[key]; return; }
            v = Math.min(b, Math.max(a, v));
            inp.value = v; ind[key] = v;
            lbl.textContent = indSummary(ind);
            save('ind'); startInd();
          };
        } else if (kind === 'color') {
          inp = document.createElement('input');
          inp.type = 'color'; inp.value = ind[key];
          inp.oninput = () => {
            ind[key] = inp.value;
            if (key === 'color') rowColor.value = inp.value;
            save('ind'); startInd();
          };
        } else {
          const opts = kind === 'src' ? SOURCES : a;
          inp = document.createElement('select');
          inp.innerHTML = Object.entries(opts).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
          inp.value = String(ind[key]);
          inp.onchange = () => {
            ind[key] = key === 'width' ? parseInt(inp.value, 10) : inp.value;
            lbl.textContent = indSummary(ind);
            save('ind'); startInd();
          };
        }
        box.append(l, inp);
      }
      return box;
    }
    function renderIndUI() {
      countNative();
      const plan = planLimit(), slots = overlaySlots();
      const onCount = S.ind.list.filter(x => x.on).length;
      $('#iStatus').textContent = `Your plan (${plan.name}) allows ${plan.limit} per chart. TradingView indicators showing on this chart: ${nativeCount}. Room for these: ${slots}.` + (S.ind.paused ? ' · Scripts are switched off in the sidebar, so none are drawing.' : '');
      const box = $('#iList');
      box.querySelectorAll('.srow').forEach(r => r.remove());
      if (!S.ind.list.length) {
        const e = document.createElement('div');
        e.className = 'srow hint';
        e.textContent = 'None yet';
        box.appendChild(e);
      }
      let shown = 0;
      S.ind.list.forEach((ind, i) => {
        normInd(ind);
        const row = document.createElement('div');
        row.className = 'srow';
        row.style.gridTemplateColumns = '34px 1fr 40px 28px 30px';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = ind.on;
        cb.onchange = () => {
          if (cb.checked && S.ind.list.filter(x => x.on).length >= slots) {
            cb.checked = false;
            $('#iMsg').textContent = slots === 0
              ? `No room: ${nativeCount} TradingView indicator${nativeCount === 1 ? ' is' : 's are'} showing and your plan allows ${plan.limit}. Hide one in TradingView first.`
              : `Your plan allows ${plan.limit} indicators per chart in total.`;
            return;
          }
          $('#iMsg').textContent = '';
          ind.on = cb.checked; saveInd();
        };
        const lbl = document.createElement('span');
        lbl.className = 'lbl';
        lbl.textContent = indSummary(ind);
        if (ind.on) { shown++; if (shown > slots) { lbl.textContent += ' (hidden: over limit)'; lbl.style.color = '#f7a600'; } }
        const col = document.createElement('input');
        col.type = 'color'; col.value = ind.color;
        col.style.width = '34px'; col.style.height = '24px';
        col.oninput = () => { ind.color = col.value; save('ind'); startInd(); };
        const gear = document.createElement('button');
        gear.className = 'gear' + (openIndId === ind.id ? ' on' : '');
        gear.textContent = '⚙'; gear.title = 'Settings';
        gear.onclick = () => { openIndId = openIndId === ind.id ? null : ind.id; renderIndUI(); };
        const del = document.createElement('button');
        del.className = 'play'; del.textContent = '×'; del.title = 'Remove';
        del.style.width = '30px';
        del.onclick = () => { S.ind.list.splice(i, 1); $('#iMsg').textContent = ''; saveInd(); };
        row.append(cb, lbl, col, gear, del);
        box.appendChild(row);
        if (openIndId === ind.id) box.appendChild(indSettingsBox(ind, lbl, col));
      });
      $('#iAdd').disabled = false;
      if (panel.classList.contains('open')) placePanel();
    }
    buildUI.onInd = () => { if (panel.classList.contains('open')) renderIndUI(); };
    $('#iAdd').onclick = () => {
      const type = iType.value;
      const room = overlaySlots() - S.ind.list.filter(x => x.on).length;
      const ind = {
        id: Date.now().toString(36), type, len: IND_DEFAULT_LEN[type], width: (TYPE_DEFAULTS[type] && TYPE_DEFAULTS[type].width) || 2,
        on: room > 0
      };
      if (!TYPE_DEFAULTS[type]) { ind.color = IND_COLORS[S.ind.list.length % IND_COLORS.length]; ind.color2 = ind.color; }
      normInd(ind);
      openIndId = ind.id;
      S.ind.list.push(ind);
      $('#iMsg').textContent = room > 0 ? '' : (overlaySlots() === 0
        ? `Added but off: your chart already shows ${planLimit().limit} indicators, your plan's limit. Hide a TradingView indicator to turn it on.`
        : `Added but off: your plan allows ${planLimit().limit} indicators per chart in total.`);
      saveInd();
    };

    $('#xStream').onchange = e => { S.extras.streamer = e.target.checked; save('extras'); applyStreamer(); };
    $('#xStreamChart').onchange = e => { S.extras.streamerChart = e.target.checked; save('extras'); applyStreamer(); pollPositions(); };
    $('#xStreamTicks').onchange = e => { S.extras.streamerTicks = e.target.checked; save('extras'); applyStreamer(); };
    $('#xHideQty').onchange = e => { S.extras.hideQty = e.target.checked; save('extras'); pollPositions().then(applyStreamer); };
    $('#xStreamStyle').onchange = e => { S.extras.streamerStyle = e.target.value; save('extras'); applyStreamer(); };
    $('#xBrk').onchange = e => { S.extras.brk = e.target.checked; save('extras'); brkPoll(); brkKick(); };
    $('#xOco').onchange = e => { S.extras.oco = e.target.checked; save('extras'); ocoTick().then(renderOco); };
    function renderOco() {
      const st = $('#ocoStatus'); if (!st) return;
      const txt = !S.extras.oco ? 'Off' : ocoLast === 'nobroker' ? 'Waiting for your broker in TradingView' : ocoLast === 'error' ? 'Couldn\'t read your orders. Retrying.' : ocoLast === 'ready' || !ocoLast ? 'On · no TP/SL open' : 'On · ' + ocoLast;
      st.textContent = txt;
      st.className = 'oco-st ' + (!S.extras.oco ? '' : ocoLast === 'nobroker' || ocoLast === 'error' ? 'warn' : 'ok');
      const lg = $('#ocoLog');
      lg.hidden = !ocoLog.length;
      lg.innerHTML = ocoLog.map(x => `<div class="hint">${new Date(x.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })} · ${x.text}</div>`).join('');
    }
    setInterval(() => { if (panel.classList.contains('open') && S.ui.tab === 'trading') renderOco(); }, 700);
    $('#xPaperTv').onchange = e => { S.extras.paperTv = e.target.checked; save('extras'); brkPoll(); ptvTick(); brkKick(); };
    $('#xBrkMode').onchange = e => { S.extras.brkMode = e.target.value; save('extras'); brkKick(); };
    $('#xBrkRight').onchange = e => {
      const v = Math.min(800, Math.max(0, parseInt(e.target.value, 10) || 0));
      e.target.value = v; S.extras.brkRight = v; save('extras'); brkKick();
    };
    function renderStreamUI() {
      $('#xBrk').checked = S.extras.brk !== false; $('#xOco').checked = !!S.extras.oco; renderOco();
      $('#xBrkMode').value = S.extras.brkMode || 'ticks';
      $('#xPaperTv').checked = !!S.extras.paperTv;
      $('#xBrkRight').value = S.extras.brkRight ?? 300;
      $('#xStream').checked = !!S.extras.streamer;
      $('#xStreamChart').checked = S.extras.streamerChart !== false;
      $('#xStreamTicks').checked = !!S.extras.streamerTicks; $('#xHideQty').checked = !!S.extras.hideQty;
      $('#xStreamStyle').value = S.extras.streamerStyle || 'blur';
      fab.classList.toggle('live', !!S.extras.streamer);
    }
    buildUI.onStreamer = () => { renderStreamUI(); renderQuick(); renderStatus(); };
    renderStreamUI();
    /* ---- risk pages ---- */
    buildUI.bannerBox = $('#banners');
    buildUI.counterEl = $('#tradeCounter');
    buildUI.edgeEl = $('#tradeEdge');
    {
      const el = buildUI.counterEl;
      const place = () => {
        const p = S.risk.counterPos;
        if (p && isFinite(p.x) && isFinite(p.y)) {
          el.style.left = Math.round(Math.min(Math.max(0, p.x), 1) * (innerWidth - el.offsetWidth)) + 'px';
          el.style.top = Math.round(Math.min(Math.max(0, p.y), 1) * (innerHeight - el.offsetHeight)) + 'px';
          el.style.right = 'auto';
        } else { el.style.left = 'auto'; el.style.right = '90px'; el.style.top = '50px'; }
      };
      place(); addEventListener('resize', place);
      let drag = null;
      el.addEventListener('pointerdown', e => { const b = el.getBoundingClientRect(); drag = { dx: e.clientX - b.left, dy: e.clientY - b.top }; el.setPointerCapture(e.pointerId); e.preventDefault(); });
      el.addEventListener('pointermove', e => {
        if (!drag) return;
        const x = Math.min(Math.max(0, e.clientX - drag.dx), innerWidth - el.offsetWidth), y = Math.min(Math.max(0, e.clientY - drag.dy), innerHeight - el.offsetHeight);
        el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.right = 'auto';
      });
      el.addEventListener('pointerup', () => {
        if (!drag) return; drag = null;
        const b = el.getBoundingClientRect();
        S.risk.counterPos = { x: b.left / Math.max(1, innerWidth - b.width), y: b.top / Math.max(1, innerHeight - b.height) };
        save('risk');
      });
      new ResizeObserver(() => { if (S.risk.counterPos) place(); }).observe(el);
    }
    buildUI.open = tab => { toggle(true); S.ui.tab = tab; showTab(tab); };
    // sec is the settings section name; always read S[sec] at the time of the change (S is replaced when another tab saves)
    const FROZEN = new Set(['#pPreset', '#pOff', '#pCons', '#pConsLock', '#kOn', '#kLoss', '#kTrades', '#kProfit', '#pLock', '#kSyms', '#pOn', '#pDd', '#pDaily', '#pEnforce', '#pType', '#pStart', '#pStop']);
    const frozenNo = id => { if (!FROZEN.has(id) || !rulesFrozen()) return false; renderRiskInputs(); renderRiskPages(); flashBanner(); return true; };
    const bindNum = (id, sec, key) => { $(id).onchange = e => { if (frozenNo(id)) return; const v = parseFloat(e.target.value); if (isFinite(v) && v >= 0) { S[sec][key] = v; propHandEdit(sec, key); save(sec); } else e.target.value = S[sec][key]; riskTick(); renderRiskPages(); }; };
    const bindSel = (id, sec, key, numeric) => { $(id).onchange = e => { if (frozenNo(id)) return; S[sec][key] = numeric ? +e.target.value : e.target.value; propHandEdit(sec, key); save(sec); riskTick(); renderRiskPages(); if (sec === 'risk') renderRiskInputs(); }; };
    const bindChk = (id, sec, key, after) => { $(id).onchange = e => { if (frozenNo(id)) return; S[sec][key] = e.target.checked; if (after) after(); propHandEdit(sec, key); save(sec); riskTick(); renderRiskPages(); }; };
    bindChk('#kCounter', 'risk', 'counter', () => renderCounter());
    bindChk('#kOn', 'risk', 'lockOn', () => { if (S.risk.lockOn && !S.rec.on) { S.rec.on = true; recStartFresh(); save('journal'); } });
    $('#kSyms').onchange = e => {
      if (frozenNo('#kSyms')) return;
      S.risk.symOnly = [...new Set(String(e.target.value).split(/[\s,;]+/).map(x => symRoot(x.replace(/[^A-Za-z0-9:!]/g, ''))).filter(Boolean))].join(', ');
      e.target.value = S.risk.symOnly; save('risk'); riskTick();
    };
    bindNum('#kLoss', 'risk', 'maxLoss'); bindNum('#kTrades', 'risk', 'maxTrades'); bindNum('#kProfit', 'risk', 'profitLock');
    bindSel('#kWarn', 'risk', 'warnPct', true);
    $('#zSym').innerHTML = '<option value="">Chart symbol (auto)</option>' + Object.keys(FUTURES).map(k => `<option value="${k}">${k}</option>`).join('');
    bindSel('#zSym', 'risk', 'sizeSym'); bindSel('#zMode', 'risk', 'sizeMode'); bindSel('#zUnit', 'risk', 'sizeUnit');
    bindSel('#zStopMode', 'risk', 'sizeStopMode'); bindSel('#zAtr', 'risk', 'sizeAtr', true);
    root.querySelectorAll('#zView button').forEach(bt => bt.onclick = () => { S.risk.sizeView = bt.dataset.v; save('risk'); renderRiskInputs(); renderSize(); });
    root.querySelectorAll('#zStopSeg button').forEach(bt => bt.onclick = () => {
      S.risk.simpleManual = bt.dataset.v === 'manual'; save('risk'); renderRiskInputs(); renderSize();
      if (S.risk.simpleManual) { const i = $('#zPts'); i.focus(); i.select(); }
    });
    $('#zPts').oninput = e => {
      const raw = e.target.value.trim(), v = raw === '' ? 0 : parseFloat(raw);
      if (isFinite(v) && v >= 0) { S.risk.simplePts = v; S.risk.simpleManual = true; save('risk'); renderSize(); }
    };
    for (const id of ['#zSym', '#zMode', '#zUnit', '#zStopMode', '#zAtr']) $(id).addEventListener('change', () => renderSize());
    $('#zRisk').oninput = e => {
      const raw = e.target.value.trim(), v = raw === '' ? 0 : parseFloat(raw);
      if (isFinite(v) && v >= 0) { S.risk[S.risk.sizeMode === 'pct' ? 'sizePct' : 'sizeRisk'] = v; save('risk'); renderSize(); }
    };
    $('#zStop').oninput = e => { const v = parseFloat(e.target.value); if (isFinite(v) && v >= 0) { S.risk.sizeStop = v; save('risk'); renderSize(); } };
    bindChk('#pOn', 'prop', 'on'); bindNum('#pStart', 'prop', 'start'); bindNum('#pDd', 'prop', 'dd');
    bindSel('#pType', 'prop', 'ddType'); bindChk('#pStop', 'prop', 'stopAtStart'); bindNum('#pDaily', 'prop', 'daily');
    bindChk('#pPnl', 'prop', 'pnlOnly');
    bindNum('#pTarget', 'prop', 'target'); bindNum('#pMax', 'prop', 'maxQty'); bindNum('#pLock', 'prop', 'lockNear'); bindChk('#pEnforce', 'prop', 'enforce'); bindNum('#pOff', 'prop', 'stopOffset');
    $('#pMll').onchange = e => {
      if (rulesFrozen() && e.target.value !== '1') { e.target.value = S.prop.mllLow ? '1' : ''; flashBanner(); return; }   // a lock can't be loosened
      S.prop.mllLow = e.target.value === '1';
      const av = acctValues(); if (av && av.account && !av.paper) propUse(S.prop, propDetect(av, S.prop, false));
      propEditSync(); save('prop'); riskTick(); renderRiskInputs(); renderRiskPages();
    };
    $('#pPick').onchange = e => {
      if (!e.target.value) return;
      if (rulesFrozen()) { e.target.value = S.prop.preset || ''; flashBanner(); return; }
      S.prop.presetAuto = false; applyPreset(e.target.value); propEditSync(); save('prop'); riskTick(); renderRiskInputs(); renderRiskPages();
    };
    $('#pPreset').onchange = e => {
      if (rulesFrozen()) { e.target.value = S.prop.presetAuto !== false ? 'auto' : S.prop.preset || ''; flashBanner(); return; }
      if (e.target.value === 'auto') { S.prop.presetAuto = true; const av = acctValues(); if (av && !av.paper && av.account) { const det = propDetect(av, S.prop, false); propUse(S.prop, det); } }
      else { S.prop.presetAuto = false; applyPreset(e.target.value); }
      propEditSync(); save('prop'); riskTick(); renderRiskInputs(); renderRiskPages(); syncDeps();
    };
    bindNum('#pCons', 'prop', 'consistency'); bindNum('#pDays', 'prop', 'planDays'); bindNum('#pBest', 'prop', 'bestDay'); bindChk('#pConsLock', 'prop', 'consLock');
    $('#pReset').onclick = () => {
      const av = acctValues(); const st = riskLoad(); const acct = (av && av.account) || 'default';
      if (st.prop && st.prop[acct] && av && isFinite(av.equity)) { st.prop[acct].peak = av.equity; st.prop[acct].eodPeak = av.balance ?? av.equity; riskSave(st); }
      riskTick();
    };
    bindChk('#nOn', 'news', 'on', () => { if (S.news.on) fetchNews().then(renderNews); });
    bindSel('#nMins', 'news', 'mins', true); bindChk('#nMed', 'news', 'medium', () => renderNews()); bindChk('#nSound', 'news', 'sound');
    bindChk('#nLock', 'risk', 'newsLock'); bindSel('#nAround', 'news', 'around', true);
    const UNLOCK_PHRASE = 'I am breaking my own trading rules';
    let unlockTimer = null;
    const unlockReset = () => {
      clearInterval(unlockTimer); unlockTimer = null;
      $('#kUnlock').textContent = 'Unlock early'; $('#kUnlock').hidden = false;
      $('#kPhraseBox').hidden = true; $('#kPhrase').value = ''; $('#kConfirm').disabled = true;
    };
    $('#kUnlock').onclick = () => {
      if (unlockTimer) { unlockReset(); return; }
      let n = Math.max(1, +window.__tvwpUnlockSecs || 300);
      const show = () => { $('#kUnlock').textContent = `Wait ${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}… (click to cancel)`; };
      show();
      unlockTimer = setInterval(() => {
        if (!lockedNow()) { unlockReset(); return; }
        if (--n > 0) { show(); return; }
        clearInterval(unlockTimer); unlockTimer = 1;   // waited; now the phrase
        $('#kUnlock').hidden = true; $('#kPhraseBox').hidden = false; $('#kPhrase').focus();
      }, 1000);
    };
    const phraseOk = () => $('#kPhrase').value.trim().replace(/\s+/g, ' ').toLowerCase() === UNLOCK_PHRASE.toLowerCase();
    $('#kPhrase').oninput = () => { $('#kConfirm').disabled = !phraseOk(); };
    for (const ev of ['paste', 'drop']) $('#kPhrase').addEventListener(ev, e => e.preventDefault());
    $('#kConfirm').onclick = () => { if (!phraseOk() || !lockedNow()) return; unlockReset(); unlockEarly(); renderRiskPages(); };
    $('#kCancel').onclick = unlockReset;
    function renderRiskInputs() {
      propViewLast();
      const r = S.risk, p = S.prop, n = S.news;
      $('#kOn').checked = !!r.lockOn; $('#kLoss').value = r.maxLoss; $('#kTrades').value = r.maxTrades; $('#kCounter').checked = r.counter !== false; if ($('#kSyms').getRootNode().activeElement !== $('#kSyms')) $('#kSyms').value = r.symOnly || ''; $('#kProfit').value = r.profitLock; $('#kWarn').value = String(r.warnPct);
      $('#zSym').value = r.sizeSym || ''; $('#zMode').value = r.sizeMode; $('#zRisk').value = r.sizeMode === 'pct' ? r.sizePct : r.sizeRisk; $('#zStop').value = r.sizeStop; $('#zUnit').value = r.sizeUnit;
      $('#zStopMode').value = r.sizeStopMode || 'auto'; $('#zAtr').value = String(r.sizeAtr || 1);
      $('#zUnitSym').textContent = r.sizeMode === 'pct' ? '%' : '$';
      $('#zRiskSub').textContent = r.sizeMode === 'pct' ? 'Per trade, as % of your account.' : 'Per trade, in dollars.';
      const classic = r.sizeView === 'classic';
      root.querySelectorAll('#zView button').forEach(bt => bt.classList.toggle('on', bt.dataset.v === (classic ? 'classic' : 'simple')));
      if ($('#zPts') !== root.activeElement) $('#zPts').value = +r.simplePts > 0 ? r.simplePts : '';
      root.querySelectorAll('#zStopSeg button').forEach(bt => bt.classList.toggle('on', bt.dataset.v === (r.simpleManual ? 'manual' : 'auto')));
      $('#zPtsBox').style.display = r.simpleManual ? '' : 'none';
      $('#zStopSub').textContent = r.simpleManual ? 'Type your stop in points.' : 'A typical stop from your chart (switch to Manual to type your own).';
      $('#zPts').closest('.item').style.display = classic ? 'none' : '';
      // Classic: the old layout (symbol, risk, your stop) always open; no automatic stop or table
      const adv = $('#zAdv');
      if (classic) adv.open = true;
      adv.querySelector('summary').style.display = classic ? 'none' : '';
      $('#zStopMode').closest('.item').style.display = classic ? 'none' : '';
      $('#zStop').closest('.item').style.display = classic || r.sizeStopMode === 'manual' ? '' : 'none';
      $('#zAtr').closest('.item').style.display = classic || r.sizeStopMode === 'manual' ? 'none' : '';
      $('#zStop').closest('.item').querySelector('.txt b').textContent = classic ? 'Stop distance' : 'My stop';
      $('#pOn').checked = !!p.on; $('#pStart').value = p.start; $('#pDd').value = p.dd; $('#pType').value = p.ddType; $('#pStop').checked = !!p.stopAtStart;
      $('#pPnl').checked = !!p.pnlOnly;
      renderPropRules();
      { const pr = PROP_PRESETS[p.preset], id = p.curAcct || p.lastAcct; $('#pAcct').textContent = id ? `${id}${pr ? ' · ' + pr.name : ''}${p.curAcct ? '' : ' (last connected)'}` : 'Not connected'; }
      $('#pDaily').value = p.daily; $('#pTarget').value = p.target; $('#pMax').value = p.maxQty; $('#pLock').value = p.lockNear; $('#pEnforce').checked = p.enforce !== false; $('#pOff').value = p.stopOffset || 0;
      presetSync();
      $('#pCons').value = p.consistency || 0; $('#pDays').value = p.planDays || 0; $('#pBest').value = p.bestDay || 0; $('#pConsLock').checked = !!p.consLock;
      $('#nOn').checked = !!n.on; $('#nMins').value = String(n.mins); $('#nMed').checked = !!n.medium; $('#nSound').checked = !!n.sound;
      $('#nLock').checked = !!r.newsLock; $('#nAround').value = String(n.around);
    }
    // what Wick detected and the rules it uses (read only)
    function renderPropRules() {
      const live = remotePropFresh(); if (live) propLiveState();
      const p = S.prop, box = $('#pRules'); if (!box) return;
      const pr = PROP_PRESETS[p.preset], id = p.curAcct || p.lastAcct;
      const usd = v => '$' + Math.round(+v || 0).toLocaleString();
      let det = null; try { const av = p.curAcct ? acctValues() : null; if (av && av.account && !av.paper) det = propDetect(av, p, false); } catch (e) {}
      const unknown = !!id && !(det ? det.pr : pr);
      $('#pPickBox').hidden = !unknown;
      const bp = PROP_PRESETS[p.preset], hasOpt = bp && /^mffubuilder/.test(bp.plan) && +bp.start === 50000;
      $('#pMllBox').hidden = !hasOpt;
      if (hasOpt && $('#pMll').getRootNode().activeElement !== $('#pMll')) $('#pMll').value = p.mllLow ? '1' : '';
      if (unknown && $('#pPick').getRootNode().activeElement !== $('#pPick')) $('#pPick').value = PROP_PRESETS[p.preset] ? p.preset : '';
      const stopAt = +p.start + (+p.stopOffset || 0);
      const rows = [
        ['Account', id ? `${(p.acctNames && p.acctNames[id]) || id}${p.curAcct || live ? '' : ' (last connected)'}` : 'Connect your account in TradingView\'s trading panel'],
        ['Detected', pr ? pr.name : id ? 'Not recognised: pick your plan below' : '–'],
        ['Balance', p.pnlOnly ? `${usd(p.start)} + the profit / loss TradingView shows` : `${usd(p.start)} starting balance`],
        ['Max loss limit', +p.dd ? `${usd(p.dd)}, ${p.ddType === 'static' ? 'static' : p.ddType === 'intraday' ? 'trailing intraday' : 'trailing end of day'}${p.ddType !== 'static' && p.stopAtStart ? `, stops at ${usd(stopAt)}` : ''}` : 'None'],
        ['Daily loss limit', +p.daily ? `${usd(p.daily)} (locks until 6 PM ET)` : 'None'],
        ['Profit target', +p.target ? usd(p.target) : 'None'],
        ['Consistency', +p.consistency ? `${p.consistency}% (best day of total profit)` : 'None'],
        ['Max contracts', +p.maxQty ? `${p.maxQty} micros (${p.maxQty / 10} minis)` : 'No limit']
      ];
      const esc2 = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
      box.innerHTML = rows.map(([k, v]) => `<div class="rr"><span>${k}</span><b>${esc2(hideMoney(v))}</b></div>`).join('');
    }
    // the preset shows only while the fields still match it
    function presetSync() {
      const p = S.prop, pr = PROP_PRESETS[p.preset], sel = $('#pPreset');
      const match = pr && ['start', 'dd', 'ddType', 'daily', 'target', 'consistency'].every(k => String(pr[k]) === String(p[k]));
      const v = p.presetAuto !== false && (match || !p.preset) ? 'auto' : match ? p.preset : '';
      const sub = $('#pPreset').closest('.item') && $('#pPreset').closest('.item').querySelector('.txt small');
      if (sub) sub.textContent = p.presetAuto !== false ? (pr ? `Detected: ${pr.name}` : 'Couldn\'t tell from this account: pick one.') : 'Fills in your account\'s rules.';
      if (sel && sel.value !== v && sel.getRootNode().activeElement !== sel) sel.value = v;
    }
    function renderConsPlan() {
      presetSync();
      const box = $('#pPlan');
      if (!box) return;
      const p = S.prop;
      if (!(+p.consistency > 0) || !(+p.target > 0)) { box.innerHTML = ''; return; }   // (only evaluations with a consistency rule get a day-by-day plan)
      const ps = p.on ? propLiveState() : null;
      const cp = consPlan(ps && ps.eq !== null ? ps : null);
      if (!cp) { box.innerHTML = '<span class="hint">Consistency must be between 1% and 99%.</span>'; return; }
      const hide = S.extras.streamer;
      const usd = v => hide ? '•••••' : '$' + Math.round(v).toLocaleString();
      const pc = v => Math.round(v * 100) + '%';
      const rows = [];
      if (ps && ps.bal !== null && ps.bal !== undefined && +p.start > 0 && Math.abs(ps.bal - +p.start) > Math.max(+p.dd || 0, +p.start * 0.1) * 1.5)
        rows.push(`<div class="plan-warn">Your connected account (${usd(ps.bal)}) doesn't look like a ${usd(+p.start)} account. Pick the right size above, or select the matching account in TradingView's trading panel.</div>`);
      if (ps && ps.eq !== null) {
        rows.push(meter('Profit (closed)', usd(cp.profit), cp.need ? Math.max(0, cp.profit) / cp.need : 0, cp.ok ? '' : 'warn'));
        rows.push(`<div class="kv"><span>Best day</span><b>${cp.best > 0 || cp.todayP > 0 ? usd(Math.max(cp.best, cp.todayP)) : 'none yet'}${cp.pct !== null ? ` · ${pc(cp.pct)} of profit (rule ${pc(cp.C)})` : ''}</b></div>`);
        rows.push(`<div class="kv"><span>Profit you need</span><b>${usd(cp.need)}${cp.need > cp.T + 0.5 ? ` <span class="hint">(raised from ${usd(cp.T)} by your best day)</span>` : ''}</b></div>`);
        rows.push(meter(`Today vs. cap (${usd(cp.cap)})`, usd(cp.todayP), cp.cap ? Math.max(0, cp.todayP) / cp.cap : 0, cp.todayP >= cp.cap ? 'bad' : cp.todayP >= cp.cap * .8 ? 'warn' : ''));
      } else {
        rows.push(`<div class="kv"><span>Most you can make in one day</span><b>${usd(cp.cap)}</b></div>`);
      }
      if (cp.ok && cp.left <= 0) rows.push(`<div class="plan-ok">✓ Target reached and within the ${pc(cp.C)} consistency rule.</div>`);
      else {
        rows.push(`<div class="kv"><span>Fastest possible</span><b>${cp.fastest} day${cp.fastest === 1 ? '' : 's'} <span class="hint">(right at the ${usd(cp.dayMax)} cap)</span></b></div>`);
        if (cp.tooFew || cp.over) rows.push(`<div class="plan-warn">${cp.n} day${cp.n === 1 ? ' isn\'t' : 's aren\'t'} enough to stay under ${usd(cp.dayMax)} a day. The goals below would break the ${pc(cp.C)} rule. Plan at least ${Math.max(cp.fastest, 1)} day${cp.fastest === 1 ? '' : 's'}.</div>`);
        const list = cp.plan.slice(0, 20).map(d => `<tr><td>${d.label}</td><td>${usd(d.goal)}</td><td>${usd(d.total)}</td></tr>`);
        rows.push(`<div class="kv"><span>Your plan</span><b>${cp.n} day${cp.n === 1 ? '' : 's'}${cp.n > 1 ? `, about ${usd(cp.per)} a day` : ''}</b></div>`);
        rows.push(`<table class="plan"><tr><th></th><th>Goal</th><th>Total profit</th></tr>${list.join('')}${cp.n > 20 ? `<tr><td colspan="3" class="hint">…and ${cp.n - 20} more days</td></tr>` : ''}</table>`);
        rows.push(`<div class="hint">Stop around your goal each day. A day over ${usd(cp.dayMax)} raises the profit you need. Goals keep a 10% cushion under the cap, since some firms count a day right at the limit as a break.</div>`);
      }
      box.innerHTML = rows.join('');
    }
    function meter(label, value, frac, cls) {
      const pct = Math.max(0, Math.min(100, Math.round((frac || 0) * 100)));
      return `<div class="meter"><div class="lab"><span>${label}</span><b>${value}</b></div><div class="bar"><i class="${cls || ''}" style="width:${pct}%"></i></div></div>`;
    }
    setInterval(() => {
      const el = $('#perfLine'); if (!el || !el.getClientRects().length) return;
      const st = perfStats();
      el.textContent = `Wick ${st.wickMsPerSec.toFixed(1)} ms/s · TradingView freezes: ${st.freezes}${st.freezes ? ` (${(st.freezeMs / 1000).toFixed(1)} s total, longest ${Math.round(st.longest)} ms)` : ''}`;
    }, 2000);
    function renderRiskPages() {
      try { renderPropRules(); } catch (e) {}
      const r = S.risk, hide = S.extras.streamer, m = v => hide ? '•••••' : money(v);
      // limits
      const L = lockedNow();
      $('#kStatus').innerHTML = !r.lockOn ? 'Lockout is off.'
        : `<b>Today:</b> ${m(day.pnl)} · ${day.trades} trade${day.trades === 1 ? '' : 's'}${L ? ' · <b style="color:var(--bad)">Locked</b>' : unlockedToday() ? ' · Unlocked early' : ''}${S.rec.on ? '' : ' · <b>Turn on Journal → Record my trades</b> (the lockout counts your trades from it)'}`;
      $('#kLockCard').hidden = !L;
      const fz = rulesFrozen();
      for (const id of FROZEN) { const el = $(id); if (el.disabled !== fz) el.disabled = fz; }
      $('#kFrozen').hidden = !fz;
      if (L) $('#kLockReason').textContent = hideMoney('🔒 ' + L.lockReason);
      // prop
      const pl = $('#pLive');
      if (!S.prop.on) pl.innerHTML = '<span class="hint">Switch on <b>Track a prop account</b> to see your numbers here.</span>';
      else {
        const ps = propLiveState();
        if (ps.paper) pl.innerHTML = '<span class="hint">Paused: TradingView is on <b>Paper Trading</b>. Switch the Trade panel to your prop account (for example Tradovate) to track it. Nothing here counts paper trades.</span>';
        else if (ps.eq === null) pl.innerHTML = '<span class="hint">Connect your prop account in TradingView (Trade panel) to track it.</span>';
        else {
          const left = ps.ddLeftPct ?? 0;
          pl.innerHTML = [
            `<div class="kv today"><span>Profit today</span><b class="${(ps.todayProfit || 0) >= 0 ? 'up' : 'down'}">${m(ps.todayProfit ?? 0)}</b></div>`,
            meter('Equity', m(ps.eq).replace(/^\+/, ''), 1, ''),
            meter(`Room before max loss limit (${m(ps.floor).replace(/^\+/, '')})`, m(ps.toFloor), left, left < 0.1 ? 'bad' : left < 0.25 ? 'warn' : ''),
            ps.target ? meter(`Total profit toward target (${m(ps.target)})`, m(ps.profit), ps.profit / ps.target, ps.profit >= ps.target ? '' : 'warn') : '',
            ps.daily ? meter(`Daily loss used (limit ${m(-ps.daily)})`, m(-ps.dailyUsed), ps.dailyUsed / ps.daily, ps.dailyUsed >= ps.daily ? 'bad' : ps.dailyUsed >= ps.daily * .8 ? 'warn' : '') : '',
            ps.maxQty ? meter('Contracts open', `${ps.qty} / ${ps.maxQty}`, ps.qty / ps.maxQty, ps.qty > ps.maxQty ? 'bad' : '') : ''
          ].join('');
        }
      }
      renderConsPlan();
      renderNews();
      const rb = root.querySelector('[data-badge="risk"]');
      rb.hidden = !L; rb.textContent = 'locked';
    }
    async function renderSize() {
      const out = $('#zOut'), tab = $('#zTable');
      const c = await calcSize();
      tab.querySelectorAll('.ztab, .empty').forEach(e => e.remove());
      tab.style.display = 'none';
      if (!c.spec.value) { out.innerHTML = `<span class="hint">${c.sym ? `Couldn't find contract values for ${String(c.sym).split(':').pop()}. Pick a symbol under Options.` : 'Open a chart, or pick a symbol under Options.'}</span>`; return; }
      if (c.needsEquity) { out.innerHTML = '<span class="hint">"% of account" needs your account connected in TradingView. Or switch to Dollars under Options.</span>'; return; }
      if (!c.riskUsd) { out.innerHTML = '<span class="hint">Type how much you want to risk above.</span>'; return; }
      if (S.risk.sizeView !== 'classic' && S.risk.simpleManual && !(+S.risk.simplePts > 0)) { out.innerHTML = '<span class="hint">Type your stop in points above, or switch the stop back to Auto.</span>'; return; }
      if (!c.stopTicks) { out.innerHTML = '<span class="hint">Set your stop under Options, or switch the stop back to Automatic.</span>'; return; }
      const hide = S.extras.streamer;
      const usd = v => hide ? '•••••' : '$' + v.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
      if (S.risk.sizeView === 'classic') {
        const alt = c.qty === 0 && c.other && c.otherQty >= 1 ? c.other : null;
        out.innerHTML = `<div class="n">${c.qty} <small>${c.spec.root} contract${c.qty === 1 ? '' : 's'}</small></div>
          <div>Risk per contract <b>$${c.perContract.toFixed(2)}</b> · total <b>$${c.actual.toFixed(2)}</b> of ${hide ? '•••••' : '$' + c.riskUsd.toFixed(2)}</div>
          ${alt ? `<div class="hint">Too big for 1 ${c.spec.root}. That's <b>${c.otherQty} ${alt.root}</b> instead ($${(c.stopTicks * alt.value).toFixed(2)} each).</div>` : ''}
          <div class="hint">${c.stopTicks} ticks stop · 1 tick = ${c.spec.tick} = $${(+c.spec.value).toFixed(2)} per contract (${c.spec.from === 'broker' ? 'from your broker' : 'standard contract specs'})</div>`;
        return;
      }
      const pts = c.stopTicks * c.spec.tick;
      const fmtPts = v => (+v.toFixed(6)).toLocaleString(undefined, { maximumFractionDigits: 4 });
      const stopTxt = c.stopSource === 'auto' ? `a typical stop of about <b>${c.stopTicks} ticks</b> (${fmtPts(pts)} points)`
        : `your stop of <b>${c.stopTicks} ticks</b> (${fmtPts(pts)} points)`;
      let main;
      if (c.qty >= 1) main = `<div class="n">≈ ${c.qty} <small>${c.spec.root}</small></div>`;
      else if (c.other && c.otherQty >= 1) main = `<div class="n">≈ ${c.otherQty} <small>${c.other.root}</small></div><div class="hint">Less than 1 ${c.spec.root}, so use the ${c.other.root} instead.</div>`;
      else main = `<div class="n">0 <small>${c.spec.root}</small></div><div class="hint">Even 1 contract risks more than ${usd(c.riskUsd)} with this stop.</div>`;
      const otherLine = c.qty >= 1 && c.other && c.otherQty ? `<div class="hint">or about <b>${c.otherQty} ${c.other.root}</b></div>` : '';
      out.innerHTML = `${main}${otherLine}
        <div>with ${stopTxt}, risking about ${usd(c.qty >= 1 ? c.actual : c.other && c.otherQty >= 1 ? c.otherQty * c.stopTicks * c.other.value : c.riskUsd)}</div>
        <div class="hint">${c.stopSource === 'auto' ? `Typical stop = ${S.risk.sizeAtr || 1} average candle${(+S.risk.sizeAtr || 1) === 1 ? '' : 's'} on your chart's current timeframe. ` : c.stopSource === 'fallback' ? 'No chart data for this symbol, so it uses your stop from Options. ' : ''}1 tick = ${c.spec.tick} = $${(+c.spec.value).toFixed(2)} per ${c.spec.root} (${c.spec.from === 'broker' ? 'from your broker' : 'standard contract specs'}).</div>`;
      if (c.rows.length) {
        tab.style.display = '';
        const head = document.createElement('div');
        head.className = 'ztab head';
        head.innerHTML = `<span>Stop</span><span>${c.spec.root}</span><span>${c.other ? c.other.root : ''}</span>`;
        tab.appendChild(head);
        for (const row of c.rows) {
          const d = document.createElement('div');
          d.className = 'ztab' + (row.main ? ' main' : '');
          d.innerHTML = `<span>${row.ticks} ticks · ${fmtPts(row.points)} pts</span><span>${row.qty}</span><span>${row.otherQty ?? ''}</span>`;
          tab.appendChild(d);
        }
      }
    }
    function renderNews() {
      const box = $('#nList');
      box.querySelectorAll('.nrow, .nday, .empty').forEach(e => e.remove());
      const list = newsList().filter(e => e.time > Date.now() - 60 * 60000).slice(0, 30);
      if (!list.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = S.news.on ? (newsFetchedAt ? 'No events coming up.' : newsTriedAt && !newsBusy ? "Couldn't reach TradingView's calendar. Trying again in a few minutes." : 'Loading…') : 'News warnings are off.'; box.appendChild(e); return; }
      let lastDay = '';
      for (const ev of list) {
        const d = new Date(ev.time);
        const dayLbl = d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'America/New_York' });
        if (dayLbl !== lastDay) { const h = document.createElement('div'); h.className = 'nday'; h.textContent = dayLbl; box.appendChild(h); lastDay = dayLbl; }
        const row = document.createElement('div');
        const dt = ev.time - Date.now();
        row.className = 'nrow' + (dt > -2 * 60000 && dt < 15 * 60000 ? ' soon' : '');
        const fx = [ev.actual !== null && ev.actual !== undefined ? `Actual ${ev.actual}` : '', ev.forecast !== null && ev.forecast !== undefined ? `Fcst ${ev.forecast}` : '', ev.previous !== null && ev.previous !== undefined ? `Prev ${ev.previous}` : ''].filter(Boolean).join(' · ');
        row.innerHTML = `<span>${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })}</span>
          <span><span class="imp ${ev.imp >= 1 ? 'hi' : ''}"></span>${String(ev.title).replace(/[<>&]/g, '')}<br><small>${fx}</small></span>
          <small>${dt > 0 ? 'in ' + fmtCountdown(dt) : 'out'}</small>`;
        box.appendChild(row);
      }
    }
    buildUI.onRisk = () => { if (panel.classList.contains('open')) { renderRiskPages(); const cur = root.querySelector('section.on'); if (cur && cur.dataset.tab === 'size') renderSize(); } };

    /* ---- journal ---- */
    const money = (v, cur) => (v > 0 ? '+' : v < 0 ? '\u2212' : '') + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (cur || 'USD');
    const fmtPx = v => { const n = +v, a = Math.abs(n); return n.toLocaleString(undefined, { maximumFractionDigits: a >= 100 ? 2 : a >= 1 ? 4 : 6 }); };
    const fmtDur = ms => { const sec = Math.max(0, Math.round(ms / 1000)); return sec < 60 ? sec + 's' : sec < 3600 ? Math.floor(sec / 60) + 'm ' + (sec % 60) + 's' : Math.floor(sec / 3600) + 'h ' + Math.floor(sec % 3600 / 60) + 'm'; };
    const shortSym = sym => String(sym).split(':').pop();
    /* ---- Journal Home: stats, calendar, P&L chart, share card ---- */
    S.ui.hUnit = S.ui.hUnit || 'usd'; S.ui.hRange = S.ui.hRange || 'month';
    var hMonth = null;                         // first trading day number of the month shown
    const dayDate = d => new Date(d * DAY);    // trading day number -> its calendar date (UTC fields)
    let homeBase = 50000;
    const tradeVal = (t, unit) => {
      if (unit === 'pct') return t.net == null ? null : t.net / homeBase * 100;
      if (unit === 'r') { const risk = +t.risk > 0 ? +t.risk : +S.ui.hRisk || 100; return t.net == null ? null : t.net / risk; }
      if (unit === 'ticks') return t.ticks == null ? null : t.ticks * (t.qty || 1);
      if (unit === 'points') return t.entry != null && t.exit != null ? (t.exit - t.entry) * t.dir * (t.qty || 1) : null;
      return t.net == null ? null : t.net;
    };
    function fmtVal(v, unit, opts = {}) {
      if (v == null || !isFinite(v)) return '—';
      if (unit === 'usd' && S.extras.streamer) return '•••';
      const sign = v > 0 ? '+' : v < 0 ? '−' : '';
      const a = Math.abs(v);
      if (unit === 'usd') return sign + '$' + a.toLocaleString(undefined, { maximumFractionDigits: opts.cents ? 2 : 0 });
      if (unit === 'pct') return sign + a.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: a < 10 ? 2 : 1 }) + '%';
      if (unit === 'r') return sign + a.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 1 }) + 'R';
      if (unit === 'points') return sign + a.toLocaleString(undefined, { maximumFractionDigits: 2 }) + (opts.short ? '' : ' pts');
      return sign + Math.round(a).toLocaleString() + (opts.short ? '' : ' ticks');
    }
    function homeData(trades, unit, range) {
      const today = tradingDay(Date.now());
      const days = new Map();                  // day -> { v, n, w }
      for (const t of trades) {
        const v = tradeVal(t, unit); if (v == null) continue;
        const d = tradingDay(t.closeTime), e = days.get(d) || { v: 0, n: 0, w: 0 };
        e.v += v; e.n++; if (v > 0) e.w++; days.set(d, e);
      }
      const m0 = hMonth, d0 = dayDate(m0), m1 = Math.floor(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1) / DAY);
      const inRange = d => range === 'all' || (d >= m0 && d < m1);
      const list = trades.filter(t => tradeVal(t, unit) != null && inRange(tradingDay(t.closeTime)));
      const vals = list.map(t => tradeVal(t, unit));
      const wins = vals.filter(v => v > 0), losses = vals.filter(v => v < 0);
      const gw = wins.reduce((a, b) => a + b, 0), gl = -losses.reduce((a, b) => a + b, 0);
      const dayList = [...days.entries()].filter(([d]) => inRange(d)).sort((a, b) => a[0] - b[0]);
      // streaks (trades in time order, days in order)
      const streak = arr => { let cur = 0, best = 0; for (const x of arr) { cur = x > 0 ? cur + 1 : 0; best = Math.max(best, cur); } return { cur, best }; };
      const tStreak = streak(list.slice().sort((a, b) => a.closeTime - b.closeTime).map(t => tradeVal(t, unit)));
      const dStreak = streak(dayList.map(([, e]) => e.v));
      return { today, days, m0, m1, net: vals.reduce((a, b) => a + b, 0), n: vals.length, w: wins.length, l: losses.length,
        pf: gl > 0 ? gw / gl : (gw > 0 ? Infinity : null), avgW: wins.length ? gw / wins.length : null, avgL: losses.length ? -gl / losses.length : null,
        dayList, dW: dayList.filter(([, e]) => e.v > 0).length, tStreak, dStreak };
    }
    async function renderHome() {
      let trades = [];
      try { trades = (await DB.tradesAll()) || []; } catch (e) {}
      // Real accounts by default; paper trades are practice
      const acct = S.ui.hAcct || 'real', allTrades = trades;
      trades = acct === 'all' ? trades : trades.filter(t => isPaperTrade(t) === (acct === 'paper'));
      root.querySelectorAll('#hAcct button').forEach(b => b.classList.toggle('on', b.dataset.v === acct));
      const nPaper = allTrades.filter(isPaperTrade).length;
      $('#hAcctNote').hidden = !(acct === 'real' && !trades.length && nPaper);
      $('#hAcctNote').textContent = `No real-account trades yet. Your ${nPaper} paper trade${nPaper === 1 ? ' is' : 's are'} under Paper.`;
      const unit = S.ui.hUnit || 'usd', range = S.ui.hRange || 'month';
      // % is of your prop starting balance if the prop tracker is on, else your account balance
      const av = acctValues();
      homeBase = S.prop.on && +S.prop.start > 0 ? +S.prop.start : (av && (+av.balance || +av.equity)) || +S.ui.hBase || 50000;
      const note = $('#hUnitNote');
      if (unit === 'pct') { note.hidden = false; note.innerHTML = `% of ${S.extras.streamer ? '•••' : '$' + Math.round(homeBase).toLocaleString()} (${S.prop.on && +S.prop.start > 0 ? 'prop starting balance' : av ? 'your account balance' : 'default'}).`; }
      else if (unit === 'r' && root.activeElement && root.activeElement.id === 'hRisk') { /* typing: leave it */ }
      else if (unit === 'r') {
        const withStop = trades.filter(t => +t.risk > 0).length;
        note.hidden = false;
        note.innerHTML = `1R = the risk to your stop at entry (${withStop} of ${trades.length} trades had one). Trades without a stop use <input type="text" inputmode="decimal" id="hRisk" style="width:70px"> $ as 1R.`;
        const ri = $('#hRisk'); ri.value = S.ui.hRisk || 100;
        ri.onchange = () => { const v = parseFloat(String(ri.value).replace(/[^\d.]/g, '')); if (v > 0) { S.ui.hRisk = v; save(null); renderHome(); } };
      } else note.hidden = true;
      if (hMonth == null) { const d = dayDate(tradingDay(Date.now())); hMonth = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / DAY); }
      root.querySelectorAll('#hUnit button').forEach(b => b.classList.toggle('on', b.dataset.v === unit));
      root.querySelectorAll('#hRange button').forEach(b => b.classList.toggle('on', b.dataset.v === range));
      const D = homeData(trades, unit, range);
      const cls = v => v > 0 ? 'pos' : v < 0 ? 'neg' : '';
      const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
      const tile = (label, value, sub, c = '') => `<div class="h-stat"><span>${label}</span><b class="${c}${String(value).length > 9 ? ' sm' : ''}">${value}</b><small>${sub}</small></div>`;
      $('#hStats').innerHTML = [
        tile('Net P&amp;L', fmtVal(D.net, unit), `${D.n} trade${D.n === 1 ? '' : 's'} · ${D.w} won · ${D.l} lost`, cls(D.net)),
        tile('Profit factor', D.pf == null ? '—' : D.pf === Infinity ? '∞' : D.pf.toFixed(2), 'Won ÷ lost'),
        tile('Winning trades', pct(D.w, D.n), `${D.w} of ${D.n}`),
        tile('Winning days', pct(D.dW, D.dayList.length), `${D.dW} of ${D.dayList.length} day${D.dayList.length === 1 ? '' : 's'}`),
        tile('Avg win / loss', D.avgW == null && D.avgL == null ? '—' : `${fmtVal(D.avgW, unit, { short: true })} / ${fmtVal(D.avgL, unit, { short: true })}`, D.avgW && D.avgL ? `Ratio ${(D.avgW / -D.avgL).toFixed(2)}` : '')
      ].join('');
      $('#hStreak').textContent = D.n ? `Trades: ${D.tStreak.cur} win${D.tStreak.cur === 1 ? '' : 's'} in a row · best ${D.tStreak.best}   ·   Days: ${D.dStreak.cur} in a row · best ${D.dStreak.best}` : '';
      // today
      const te = D.days.get(D.today) || { v: 0, n: 0, w: 0 };
      const tdd = dayDate(D.today);
      $('#hToday').innerHTML = `<span>Today · ${tdd.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}</span><b class="${cls(te.v)}">${te.n ? fmtVal(te.v, unit) : '—'}</b><span>${te.n ? `${te.n} trade${te.n === 1 ? '' : 's'} · ${te.w} won` : 'No trades yet'}</span>`;
      // calendar (Mon-Fri + week total)
      const d0 = dayDate(D.m0);
      $('#hMonth').textContent = d0.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
      const cells = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Week'].map(h => `<div class="hd">${h}</div>`);
      let wd = (d0.getUTCDay() + 6) % 7;                         // 0 = Monday
      let day = D.m0 - Math.min(wd, 5);
      if (wd >= 5) day = D.m0 + (7 - wd);                        // month starts on a weekend
      while (day < D.m1) {
        let wk = 0, wn = 0;
        for (let i = 0; i < 5; i++, day++) {
          const dt = dayDate(day), inMonth = day >= D.m0 && day < D.m1, e = D.days.get(day);
          if (e && inMonth) { wk += e.v; wn += e.n; }
          cells.push(!inMonth ? '<div class="h-day blank"></div>' :
            `<div class="h-day${e ? (e.v > 0 ? ' win' : e.v < 0 ? ' loss' : '') : ''}${day === D.today ? ' today' : ''}"><span>${dt.getUTCDate()}</span>${e ? `<b>${fmtVal(e.v, unit, { short: true })}</b><span>${e.n} trade${e.n === 1 ? '' : 's'}</span>` : ''}</div>`);
        }
        day += 2;                                                // skip the weekend
        cells.push(`<div class="h-wk">${wn ? `<b class="${cls(wk)}">${fmtVal(wk, unit, { short: true })}</b><span>${wn} trade${wn === 1 ? '' : 's'}</span>` : ''}</div>`);
      }
      $('#hGrid').innerHTML = cells.join('');
      // chart: daily bars + running total
      const dl = D.dayList, W = 640, H = 170, pad = 22;
      if (!dl.length) $('#hChart').innerHTML = '<div class="hint" style="padding:30px 0;text-align:center">No trades in this range yet.</div>';
      else {
        let run = 0; const pts = dl.map(([d, e]) => ({ d, v: e.v, r: (run += e.v) }));
        const lo = Math.min(0, ...pts.map(p => Math.min(p.v, p.r))), hi = Math.max(0, ...pts.map(p => Math.max(p.v, p.r)));
        const y = v => pad / 2 + (hi - v) / ((hi - lo) || 1) * (H - pad * 1.5);
        const step = (W - 20) / pts.length, bw = Math.max(3, Math.min(26, step * .55));
        const x = i => 10 + step * (i + .5);
        const bars = pts.map((p, i) => `<rect x="${x(i) - bw / 2}" y="${Math.min(y(p.v), y(0))}" width="${bw}" height="${Math.max(1, Math.abs(y(p.v) - y(0)))}" rx="2" fill="${p.v >= 0 ? 'var(--good)' : 'var(--bad)'}" opacity=".55"><title>${dayDate(p.d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}: ${fmtVal(p.v, unit)}</title></rect>`).join('');
        const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.r).toFixed(1)}`).join('');
        const lab = (i) => `<text x="${x(i)}" y="${H - 4}" font-size="10" text-anchor="middle" fill="var(--muted)">${dayDate(pts[i].d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}</text>`;
        const every = Math.max(1, Math.ceil(pts.length / 8));
        $('#hChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line2)" stroke-dasharray="3 4"/>${bars}<path d="${line}" fill="none" stroke="var(--accent2)" stroke-width="2.2" vector-effect="non-scaling-stroke"/>${pts.map((p, i) => i % every === 0 || i === pts.length - 1 ? lab(i) : '').join('')}</svg>`;
      }
      $('#hEmpty').hidden = trades.length > 0;
      homeLast = { D, unit, range, trades };
    }
    var homeLast = null;
    root.querySelectorAll('#hUnit button').forEach(b => b.onclick = () => { S.ui.hUnit = b.dataset.v; save(null); renderHome(); });
    root.querySelectorAll('#hRange button').forEach(b => b.onclick = () => { S.ui.hRange = b.dataset.v; save(null); renderHome(); });
    root.querySelectorAll('#hAcct button').forEach(b => b.onclick = () => { S.ui.hAcct = b.dataset.v; save(null); renderHome(); });
    const shiftMonth = k => { const d = dayDate(hMonth); hMonth = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1) / DAY); renderHome(); };
    $('#hPrev').onclick = () => shiftMonth(-1);
    $('#hNext').onclick = () => shiftMonth(1);
    setInterval(() => { if (panel.classList.contains('open') && S.ui.tab === 'home') renderHome(); }, 5000);
    // Share card: a PNG of today's (or this month's) result you can post. Streamer mode leaves the $ amount out.
    buildUI.shareCard = () => $('#hShare').click();
    $('#hShare').onclick = async () => {
      if (!homeLast) await renderHome();
      const { D, unit } = homeLast;
      const te = D.days.get(D.today);
      const useToday = !!(te && te.n);
      const v = useToday ? te.v : D.net, n = useToday ? te.n : D.n, w = useToday ? te.w : D.w;
      const title = useToday ? 'Today · ' + dayDate(D.today).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
        : dayDate(D.m0).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
      const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 630;
      const g = cv.getContext('2d');
      const bg = g.createLinearGradient(0, 0, 1200, 630); bg.addColorStop(0, '#12141c'); bg.addColorStop(1, '#1d2040');
      g.fillStyle = bg; g.fillRect(0, 0, 1200, 630);
      if (backdropUrl) { try { const im = new Image(); im.src = backdropUrl; await im.decode(); const k = Math.max(1200 / im.width, 630 / im.height); g.globalAlpha = .28; g.drawImage(im, (1200 - im.width * k) / 2, (630 - im.height * k) / 2, im.width * k, im.height * k); g.globalAlpha = 1; } catch (e) {} }
      const glow = g.createRadialGradient(950, 120, 0, 950, 120, 520); glow.addColorStop(0, v >= 0 ? 'rgba(34,195,154,.35)' : 'rgba(242,73,92,.35)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = glow; g.fillRect(0, 0, 1200, 630);
      g.fillStyle = '#e8eaf0'; g.font = '700 34px Inter, system-ui, sans-serif'; g.fillText('Wick', 70, 95);
      g.fillStyle = '#9aa1b2'; g.font = '500 30px Inter, system-ui, sans-serif'; g.fillText(title, 70, 200);
      const big = unit === 'usd' && S.extras.streamer ? `${n} trade${n === 1 ? '' : 's'}` : fmtVal(v, unit);
      g.fillStyle = unit === 'usd' && S.extras.streamer ? '#e8eaf0' : v >= 0 ? '#22c39a' : '#f2495c'; g.font = '800 132px Inter, system-ui, sans-serif'; g.fillText(big, 64, 345);
      g.fillStyle = '#c9ccd6'; g.font = '500 32px Inter, system-ui, sans-serif';
      g.fillText(`${n} trade${n === 1 ? '' : 's'}  ·  ${w} won  ·  ${n ? Math.round(w / n * 100) : 0}% win rate`, 70, 425);
      // mini running total
      let run = 0; const pts = D.dayList.map(([, e]) => (run += e.v));
      if (pts.length > 1) {
        const lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), X = i => 70 + i * (1060 / (pts.length - 1)), Y = p => 560 - (p - lo) / ((hi - lo) || 1) * 80;
        g.strokeStyle = '#7f8cff'; g.lineWidth = 4; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(X(i), Y(p)) : g.moveTo(X(i), Y(p))); g.stroke();
      }
      g.fillStyle = '#6b7286'; g.font = '500 22px Inter, system-ui, sans-serif'; g.fillText('Recorded automatically · Wick for TradingView', 70, 605);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      let copied = false;
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); copied = true; } catch (e) {}
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `wick-pnl-${new Date().toISOString().slice(0, 10)}.png`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      $('#hShare').textContent = copied ? 'Copied + saved ✓' : 'Saved ✓';
      setTimeout(() => { $('#hShare').textContent = 'Share P&L'; }, 2500);
    };

    let journalCache = [];
    async function renderJournal() {
      $('#rOn').checked = !!S.rec.on;
      $('#rVideo').checked = !!S.rec.video;
      $('#rQuality').value = S.rec.quality || '720';
      renderQualHint();
      $('#rKeep').value = String(S.rec.keep || 25);
      let trades = [];
      try { trades = (await DB.tradesAll()) || []; } catch (e) {}
      trades.sort((a, b) => b.closeTime - a.closeTime);
      journalCache = trades;
      const hide = S.extras.streamer;
      const today = tradingDay(Date.now());
      const td = trades.filter(t => tradingDay(t.closeTime) === today);
      const wins = td.filter(t => (t.net ?? t.ticks ?? 0) > 0).length;
      const net = td.reduce((a, t) => a + (t.net || 0), 0);
      const open = recLoad().open, openN = Object.keys(open).length;
      const recLine = vid ? '<span class="rec-dot"></span>Recording video · ' : '';
      $('#rStats').innerHTML = !S.rec.on ? 'Recording is off. Switch on <b>Record my trades</b> to start your journal.'
        : `${recLine}<b>Today:</b> ${td.length} trade${td.length === 1 ? '' : 's'} · ${wins} win${wins === 1 ? '' : 's'} · ${hide ? '•••••' : money(net, td[0] && td[0].currency)}${openN ? ` · ${openN} open position${openN === 1 ? '' : 's'} being tracked` : ''}`;
      const list = $('#rList');
      list.querySelectorAll('.trow, .empty').forEach(e => e.remove());
      if (!trades.length) {
        const e = document.createElement('div'); e.className = 'empty';
        e.textContent = S.rec.on ? 'No trades yet. Your next trade will show up here.' : 'No trades recorded yet.';
        list.appendChild(e);
      }
      for (const t of trades.slice(0, 50)) {
        const row = document.createElement('div');
        row.className = 'trow';
        const pnl = t.net !== null && t.net !== undefined ? money(t.net, t.currency) : '';
        const tk = t.ticks !== null && t.ticks !== undefined ? `${t.ticks > 0 ? '+' : ''}${t.ticks} ticks` : '';
        const win = (t.net ?? t.ticks ?? 0) > 0;
        row.innerHTML = `<div><b><span class="${t.dir > 0 ? 'side-l' : 'side-s'}">${t.dir > 0 ? 'Long' : 'Short'} ${t.qty}</span> ${shortSym(t.symbol)}</b>
            <small>${new Date(t.openTime).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${fmtDur(t.closeTime - t.openTime)}${t.backfilled ? ' · caught up' : ''}${isPaperTrade(t) ? ' · <span class="ptag">Paper</span>' : ''}</small></div>
          <div class="px">${fmtPx(t.entry)} → ${fmtPx(t.exit)}</div>
          <div class="pnl ${win ? 'win' : 'loss'}">${hide ? '•••••' : (pnl || tk)}<small>${hide ? '' : (pnl ? tk : '')}</small></div>`;
        const play = document.createElement('button');
        play.className = 'play'; play.title = t.videoId ? 'Watch video' : 'No video';
        play.textContent = '▶'; play.disabled = !t.videoId; play.style.opacity = t.videoId ? 1 : .3;
        play.onclick = () => openVideo(t);
        const del = document.createElement('button');
        del.className = 'play'; del.title = 'Delete trade'; del.textContent = '×';
        del.onclick = async () => { await DB.tradeDel(t.id); if (t.videoId) await DB.videoDel(t.videoId); journalDirty = true; renderJournal(); };
        row.append(play, del);
        list.appendChild(row);
      }
      const badge = root.querySelector('[data-badge="journal"]');
      badge.hidden = !(S.rec.on && (vid || openN)); badge.textContent = vid ? '● REC' : 'live';
    }
    let playerUrl = null;
    async function openVideo(t) {
      let v = await DB.videoGet(t.videoId);
      if (!v) { try { if (await joinVideo(t.id)) v = await DB.videoGet('v_' + t.id); } catch (e) {} }   // pieces left from a reload
      $('#rPMsg').hidden = true; $('#rVideoEl').hidden = false; $('#rPDown').hidden = false;
      if (!v && bridge.up && bridge.videos.has(t.videoId)) {
        // filmed in another window (Chrome or the desktop app): play it from the Wick app
        const url = `${BRIDGE_HTTP}/video/${encodeURIComponent(t.videoId)}`;
        if (playerUrl) URL.revokeObjectURL(playerUrl); playerUrl = null;
        $('#rPTitle').textContent = `${t.dir > 0 ? 'Long' : 'Short'} ${t.qty} ${shortSym(t.symbol)} · ${new Date(t.openTime).toLocaleString()}`;
        $('#rPlayer').hidden = false;
        const viaLink = async () => {
          $('#rPMsg').textContent = 'Loading the video from the Wick app…'; $('#rPMsg').hidden = false;
          try {
            const blob = await bridgeVideo(t.videoId);
            playerUrl = URL.createObjectURL(blob);
            $('#rVideoEl').src = playerUrl; $('#rPDown').href = playerUrl; $('#rPDown').setAttribute('download', `trade-${shortSym(t.symbol)}.${videoExt(blob.type)}`);
            $('#rPMsg').hidden = true;
          } catch (e) { $('#rPMsg').textContent = 'Couldn\'t load this video from the Wick app. Open the Wick app to watch it.'; }
        };
        if (VIA_CDP) { viaLink(); return; }
        const el = $('#rVideoEl');
        el.onerror = () => { el.onerror = null; viaLink(); };
        el.src = url;
        $('#rPDown').href = url + '?download=1'; $('#rPDown').removeAttribute('download');
        return;
      }
      if (!v && bridge.up && !bridge.synced) { $('#rPTitle').textContent = 'Loading…'; setTimeout(() => openVideo(t), 800); return; }
      if (!v) {
        const why = t.videoNote || videoErr[t.id];
        $('#rPTitle').textContent = `${t.dir > 0 ? 'Long' : 'Short'} ${t.qty} ${shortSym(t.symbol)} · ${new Date(t.openTime).toLocaleString()}`;
        $('#rPMsg').textContent = 'The video for this trade wasn\'t saved' + (why ? ` (${why}).` : '. This happens when TradingView was closed or reloaded during the trade, or when a very long video couldn\'t be saved in one piece (Wick before v3.25.1).') + ' Videos are now saved every few seconds while they record, so this won\'t happen again.';
        $('#rPMsg').hidden = false; $('#rVideoEl').hidden = true; $('#rPDown').hidden = true; $('#rVideoEl').removeAttribute('src');
        $('#rPlayer').hidden = false;
        t.videoId = null; try { const rec = await DB.tradeGet(t.id); if (rec) { rec.videoId = null; await DB.tradePut(rec); } } catch (e) {}
        journalDirty = true; renderJournal();
        return;
      }
      if (playerUrl) URL.revokeObjectURL(playerUrl);
      playerUrl = URL.createObjectURL(v.blob);
      $('#rVideoEl').src = playerUrl;
      $('#rPTitle').textContent = `${t.dir > 0 ? 'Long' : 'Short'} ${t.qty} ${shortSym(t.symbol)} · ${new Date(t.openTime).toLocaleString()}`;
      $('#rPDown').href = playerUrl; $('#rPDown').setAttribute('download', '');
      $('#rPDown').download = `trade-${shortSym(t.symbol)}-${new Date(t.openTime).toISOString().replace(/[:.]/g, '-')}.${videoExt(v.mime || v.blob.type)}`;
      $('#rPlayer').hidden = false;
    }
    $('#rPClose').onclick = () => { $('#rPlayer').hidden = true; $('#rVideoEl').pause(); };
    $('#rVideoEl').onerror = () => { if (!$('#rVideoEl').getAttribute('src')) return; $('#rPMsg').textContent = 'This video can\'t play inside TradingView here. Use Download video and open it with your video player.'; $('#rPMsg').hidden = false; };
    $('#rOn').onchange = e => {
      if (!e.target.checked && S.risk.lockOn) { e.target.checked = true; $('#fMsg').textContent = 'The daily lockout counts your trades from the journal, so recording stays on. Turn off Limits → Daily lockout first (not possible while locked).'; return; }
      S.rec.on = e.target.checked; if (S.rec.on) recStartFresh(); save('journal'); renderJournal();
    };
    $('#rVideo').onchange = e => { S.rec.video = e.target.checked; save('journal'); renderJournal(); };
    $('#rQuality').onchange = e => { S.rec.quality = e.target.value; save('journal'); renderQualHint(); };
    function renderQualHint() {
      const c = chartPixels(), { W, H } = recSize(), mb = recBitrate(W, H) * 60 / 8 / 1e6;
      const up = c && String(S.rec.quality) !== 'native' && H > c.h * 1.05;
      $('#rQualHint').textContent = `${W}×${H}, up to about ${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB per minute.` +
        (c ? ` Your chart is ${c.w}×${c.h} pixels right now${up ? ', so this is upscaled: bigger files, not sharper. Native gives the sharpest video your screen can.' : '.'}` : '') +
        '';
      // ask the browser whether this size can be encoded on the graphics card
      const mc = navigator.mediaCapabilities, tok = (renderQualHint.tok = (renderQualHint.tok || 0) + 1);
      if (H < 1440 || !mc || typeof mc.encodingInfo !== 'function') return;
      const ct = ['video/mp4;codecs=avc1.640033', 'video/mp4'].find(m => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } });
      if (!ct) { $('#rQualHint').textContent += ' This browser can\'t record MP4, so this size runs on your CPU and may stutter.'; return; }
      mc.encodingInfo({ type: 'record', video: { contentType: ct, width: W, height: H, bitrate: recBitrate(W, H), framerate: 30 } }).then(info => {
        if (tok !== renderQualHint.tok) return;
        $('#rQualHint').textContent += info && info.supported && info.powerEfficient ? ' Recorded on your graphics card (MP4), so it barely uses your CPU.'
          : info && info.supported ? ' Your graphics card can\'t take this size, so it runs on your CPU and may stutter. Try 1080p or Native.'
          : ' This size isn\'t supported here. Try 1080p or Native.';
      }).catch(() => {});
    }
    $('#rKeep').onchange = e => { S.rec.keep = +e.target.value; save('journal'); videoCleanup().then(renderJournal); };
    $('#rCsv').onclick = () => {
      const url = URL.createObjectURL(new Blob([tradesToCsv(journalCache)], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url; a.download = `trade-journal-${new Date().toISOString().slice(0, 10)}.csv`;
      root.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    };
    function renderFolder() {
      $('#fOn').checked = !!S.rec.folderOn;
      const name = S.rec.folderName ? `“${S.rec.folderName}”` : 'a folder';
      const st = folder.status;
      $('#fStatus').textContent = !folderSupported() ? "This app can't save into folders. Use Download / Export CSV instead."
        : !S.rec.folderOn ? 'Off. Trades and videos stay inside the app.'
        : st === 'needs' ? `Saving to ${name} paused: allow access again (the browser asks after a restart).`
        : st === 'none' ? 'Choose a folder to start saving.'
        : st === 'error' ? `Couldn't save to ${name}: ${folder.error}`
        : st === 'ok' ? `Saving to ${name} · ${folder.count} video${folder.count === 1 ? '' : 's'} · last saved ${new Date(folder.last).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
        : `Saving to ${name}…`;
      $('#fPick').hidden = !folderSupported();
      $('#fPick').textContent = S.rec.folderName ? 'Change folder…' : 'Choose folder…';
      $('#fReconnect').hidden = st !== 'needs';
      $('#fRestore').hidden = !folderSupported() || !S.rec.folderName;
      const mb = storageInfo.used / 1048576;
      $('#fStore').textContent = `In the app: ${mb < 1 ? '<1' : Math.round(mb)} MB${storageInfo.persisted ? ' · protected from cleanup' : ''}`;
    }
    buildUI.onFolder = () => { if (panel.classList.contains('open')) renderFolder(); };
    $('#fPick').onclick = async () => {
      $('#fMsg').textContent = '';
      try { await chooseFolder(); } catch (e) { if (e && e.name !== 'AbortError') $('#fMsg').textContent = e.message || String(e); }
      renderFolder();
    };
    $('#fReconnect').onclick = () => folderSync(true).then(renderFolder);
    $('#fOn').onchange = async e => {
      S.rec.folderOn = e.target.checked; save('journal');
      if (S.rec.folderOn && !(await folderHandle())) { try { await chooseFolder(); } catch (err) { S.rec.folderOn = !!(await folderHandle()); save('journal'); } }
      else folderSync(true);
      renderFolder();
    };
    $('#fRestore').onclick = async () => {
      $('#fMsg').textContent = '';
      try { const n = await restoreFromFolder(); journalDirty = true; $('#fMsg').textContent = n ? `Restored ${n} trade${n === 1 ? '' : 's'}.` : 'Nothing to restore: every trade in the backup is already here.'; renderJournal(); }
      catch (err) { $('#fMsg').textContent = err && err.name === 'NotFoundError' ? 'No journal-backup.json in that folder yet.' : (err.message || String(err)); }
    };
    let clearArmed = null;
    $('#rClear').onclick = async () => {
      if (!clearArmed) {
        $('#rClear').textContent = 'Click again to delete all trades & videos';
        clearArmed = setTimeout(() => { clearArmed = null; $('#rClear').textContent = 'Clear journal'; }, 4000);
        return;
      }
      clearTimeout(clearArmed); clearArmed = null;
      $('#rClear').textContent = 'Clear journal';
      try {
        const today = tradingDay(Date.now()), st = riskLoad();
        const prev = st.carry && st.carry.day === today ? st.carry.items || [] : [];
        const ids = new Set(prev.map(x => x.id));
        const add = ((await DB.tradesAll()) || []).filter(t => tradingDay(t.closeTime) === today && !ids.has(t.id)).map(t => ({ id: t.id, net: t.net || 0 }));
        st.carry = { day: today, items: prev.concat(add) }; riskSave(st);
      } catch (e) {}
      await DB.tradesClear(); await DB.videosClear(); journalDirty = true;
      renderJournal();
    };
    buildUI.onJournal = () => { if (panel.classList.contains('open')) renderJournal(); };
    buildUI.onWalls = () => { if (panel.classList.contains('open') && S.ui.tab === 'wall') renderWallUI(); };

    $('#xAds').onchange = e => { S.extras.hideAds = e.target.checked; save('extras'); applyAds(); };
    const setBtn = (key, v) => { S.extras[key] = v; save('extras'); applyButtonColors(); renderBtnColors(); };
    $('#gBuy').oninput = e => setBtn('buyColor', e.target.value);
    $('#gSell').oninput = e => setBtn('sellColor', e.target.value);
    $('#gBuyReset').onclick = () => setBtn('buyColor', '');
    $('#gSellReset').onclick = () => setBtn('sellColor', '');
    function renderBtnColors() {
      $('#gBuy').value = S.extras.buyColor || '#2962ff'; $('#gBuyLbl').textContent = S.extras.buyColor ? '' : "TradingView's own";
      $('#gSell').value = S.extras.sellColor || '#f23645'; $('#gSellLbl').textContent = S.extras.sellColor ? '' : "TradingView's own";
      $('#gBuyReset').hidden = !S.extras.buyColor; $('#gSellReset').hidden = !S.extras.sellColor;
    }
    $('#gEod').onchange = e => {
      S.extras.eod = e.target.value; save('extras');
      try { if (e.target.value !== 'off' && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (er) {}
    };
    $('#gEodClose').onchange = e => { S.extras.eodClose = e.target.value; save('extras'); };
    $('#gFast').onchange = e => { S.extras.fastMs = +e.target.value; save('extras'); fastTick().then(renderFast); };
    function renderFast() {
      const st = $('#gFast') && $('#gFastSt'); if (!st) return;
      const f = fastInfo, ms = f.ms ? `checking every ${f.ms} ms` : '';
      const txt = { off: 'Off · TradingView checks about once a second', nobroker: 'Waiting for your broker in TradingView', unsupported: 'Not available for this broker (works with Tradovate)',
        live: 'Paused · this is a live account (demo and prop only)', backoff: 'Slowed down for a minute · Tradovate answered with errors',
        idle: 'On · normal speed while you\'re flat', fast: 'On · fast' }[f.state] || 'Off';
      $('#gFastSt').textContent = txt + (ms && f.state !== 'off' ? ` · ${ms}` : '');
      $('#gFastSt').className = 'oco-st ' + (f.state === 'fast' || f.state === 'idle' ? 'ok' : f.state === 'off' ? '' : 'warn');
    }
    setInterval(() => { if (panel.classList.contains('open') && S.ui.tab === 'trading') { if (!S.extras.fastMs) fastTick(); renderFast(); } }, 1000);
    $('#gGlass').onchange = e => { S.ui.glass = e.target.checked; save(null); buildUI.applyBackdrop(); };
    $('#gDim').oninput = e => { S.ui.glassDim = +e.target.value; $('#gDimVal').textContent = e.target.value + '%'; buildUI.applyBackdrop(); };
    $('#gDim').onchange = () => save(null);
    /* ---- sidebar quick switches, theme, status ---- */
    function setQuick(id, on) {
      if (id === 'qSkins') { setSkins(on); return; }
      if (id === 'qScripts') { setScripts(on); return; }
      if (id === 'qSounds') { S.sounds.enabled = on; save('sounds'); applyMute(); }
      if (id === 'qStream') { S.extras.streamer = on; save('extras'); applyStreamer(); }
      renderAllUI();
    }
    for (const id of ['qSkins', 'qScripts', 'qSounds', 'qStream']) $('#' + id).onchange = e => setQuick(id, e.target.checked);
    function renderSettingsMisc() {
      $('#gFast').value = String(S.extras.fastMs || 0); renderFast();
      renderBtnColors(); $('#gEod').value = S.extras.eod || 'traded'; $('#gEodClose').value = S.extras.eodClose || '17:00';
      $('#gGlass').checked = S.ui.glass !== false; $('#gDim').value = S.ui.glassDim || 62; $('#gDimVal').textContent = (S.ui.glassDim || 62) + '%';
      if (root.activeElement !== $('#gName')) $('#gName').value = S.ui.name || '';
    }
    $('#gName').oninput = e => { S.ui.name = e.target.value.trim(); save(null); renderProfile(); };
    function renderProfile() {
      const n = S.ui.name || '';
      $('#meAv').textContent = (n || 'Wick').trim().charAt(0).toUpperCase();
      $('#meName').textContent = n || 'Wick';
      const t = S.ui.theme || 'auto';
      const ic = { auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 010 16z" fill="currentColor"/></svg>',
        dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z"/></svg>',
        light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' };
      const b = $('#thmBtn'); b.innerHTML = ic[t] || ic.auto; b.title = 'Theme: ' + t[0].toUpperCase() + t.slice(1) + ' · click to change';
    }
    $('#thmBtn').onclick = () => { const o = ['auto', 'dark', 'light']; S.ui.theme = o[(o.indexOf(S.ui.theme || 'auto') + 1) % 3]; save(null); applyTheme(); renderProfile(); };
    function applyMini() { panel.classList.toggle('mini', !!S.ui.navMini); $('#navMini').title = S.ui.navMini ? 'Expand sidebar' : 'Collapse sidebar'; }
    $('#navMini').onclick = () => { S.ui.navMini = !S.ui.navMini; save(null); applyMini(); };
    applyMini();
    $('#strBadge').onclick = () => { S.extras.streamer = false; save('extras'); applyStreamer(); renderAllUI(); };
    function themeIsLight() {
      const t = S.ui.theme || 'auto';
      if (t === 'light') return true;
      if (t === 'dark') return false;
      const h = document.documentElement;
      if (h.classList.contains('theme-light')) return true;
      if (h.classList.contains('theme-dark')) return false;
      return !(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    }
    let sentLight = null;
    function applyTheme() {
      const light = themeIsLight();
      panel.classList.toggle('light', light);
      if (WICK_HOME && bridge.up && sentLight !== light) { sentLight = light; bridgeSend({ t: 'cmd', name: 'theme', light }); }   // matches the window buttons
      root.querySelectorAll('#gTheme button').forEach(b => b.classList.toggle('on', b.dataset.v === (S.ui.theme || 'auto')));
    }
    root.querySelectorAll('#gTheme button').forEach(b => b.onclick = () => { S.ui.theme = b.dataset.v; save(null); applyTheme(); renderProfile(); });
    new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    $('#power').onclick = () => setAllOff(!S.extras.allOff);
    $('#powerOn').onclick = () => setAllOff(false);
    $('#gAllOff').onchange = e => setAllOff(e.target.checked);
    function renderOff() {
      const off = !!S.extras.allOff;
      panel.classList.toggle('alloff', off);
      fab.classList.toggle('alloff', off);
      $('#power').classList.toggle('off', off);
      $('#power').title = off ? 'Turn everything back on (Alt+Shift+X)' : 'Turn everything off (Alt+Shift+X)';
      $('#gAllOff').checked = off;
    }
    $('#gResetPos').onclick = () => { S.ui.x = S.ui.y = S.ui.px = S.ui.py = null; save(null); placePanel(); };
    function renderAppPage() {
      const st = bridge.status || {}, tv = st.tv || {}, cl = st.clients || {}, up = st.update || {};
      panel.classList.toggle('linked', bridge.up);
      panel.classList.toggle('hosted', window.__wickHost === 'app');
      $('#aLink').checked = !!S.ui.appLink || window.__wickHost === 'app';
      $('#aDot').classList.toggle('on', bridge.up);
      $('#aState').textContent = bridge.up ? (WICK_HOME ? 'Running' : 'Connected to the Wick app') : linkWanted() ? 'Looking for the Wick app…' : 'Not connected';
      const parts = [];
      if (cl.desktop) parts.push(`${cl.desktop} TradingView app window${cl.desktop === 1 ? '' : 's'}`);
      if (cl.browser) parts.push(`${cl.browser} browser tab${cl.browser === 1 ? '' : 's'}`);
      $('#aSub').textContent = bridge.up ? (parts.length ? 'Linked: ' + parts.join(' · ') : 'No TradingView windows linked yet.') + (st.trades != null ? ` · ${st.trades} trades, ${st.videos || 0} videos in the journal` : '')
        : linkWanted() ? 'Is the Wick app running? It starts from the Start menu or the tray.' : 'Turn this on if you use the Wick app.';
      if (!WICK_HOME) return;
      $('#aTv').textContent = !tv.found ? 'TradingView desktop app not found' : tv.linked ? 'Open with Wick' : tv.running ? 'Open without Wick' : 'Closed';
      $('#aTvSub').textContent = !tv.found ? 'Install it from tradingview.com/desktop, then click Open TradingView.' : tv.linked ? `${tv.charts || 0} chart window${tv.charts === 1 ? '' : 's'} with Wick loaded.` : tv.running ? 'Wick can reopen it with Wick in it (your positions and orders stay at your broker).' : 'Opens with Wick already in it.';
      $('#aOpenTv').textContent = tv.linked ? 'Show TradingView' : tv.running ? 'Reopen with Wick' : 'Open TradingView';
      $('#aOpenTv').disabled = !tv.found;
      $('#aTvAuto').checked = !!(st.prefs && st.prefs.tvOnStart);
      $('#aTvWatch').checked = !(st.prefs && st.prefs.tvWatch === false);
      $('#aLogin').checked = !!(st.prefs && st.prefs.login);
      $('#aErrs').checked = !st.prefs || st.prefs.errorReports !== false;
      { const au = st.auth; $('#aAuthRow').hidden = !(au && au.on && au.allowed);
        if (au && au.on) { $('#aAuth').textContent = `Signed in as ${au.name || 'tester'}${au.owner ? ' (owner)' : ''}`;
          $('#aAuthSub').textContent = au.state === 'grace' ? `Offline: Wick keeps working for ${Math.max(1, Math.round(au.graceLeft / 3600e3))} more hours without checking in.` : 'Wick checks your tester access every few minutes. Signing out stops Wick loading into TradingView.'; } }
      $('#aUpd').textContent = `Wick app ${st.appVersion ? 'v' + st.appVersion : ''} · script v${VERSION}`;
      $('#aUpdSub').textContent = up.note ? up.note : up.state === 'ready' ? `Version ${up.version} is ready. Restarting installs the newest version, even if you missed a few.` : up.state === 'downloading' ? `Downloading version ${up.version || ''}… ${up.pct ? Math.round(up.pct) + '%' : ''}` : up.state === 'checking' ? 'Checking…' : up.state === 'error' ? 'Couldn\'t check for updates: ' + (up.error || '') : up.state === 'none' ? 'You have the latest version.' : 'Updates install by themselves.';
      $('#aUpdBtn').textContent = up.state === 'ready' ? 'Restart to update' : 'Check now';
      $('#aUpdDl').hidden = up.state !== 'error';   // updating failed: the installer is one click away
      if (st.dataDir) $('#aData').textContent = 'Trades, videos and settings live on this PC: ' + st.dataDir;
    }
    // Notion journal (Wick app window only): the app sends the trades; this shows its state
    function renderNotion() {
      if (!WICK_HOME) return;
      const n = (bridge.status || {}).notion;
      if (!n) { $('#nzCard').hidden = true; return; }
      $('#nzCard').hidden = false;
      $('#nzOff').hidden = !!n.connected; $('#nzOn').hidden = !n.connected;
      $('#nzOldRow').style.display = n.oldFound && !n.connected ? '' : 'none';
      $('#nzMsg').textContent = n.msg || ''; $('#nzMsg2').textContent = n.error || n.note || ''; $('#nzMsg2Box').style.display = n.error || n.note ? '' : 'none';
      if (!n.connected) return;
      const ago = n.lastRun ? Math.max(0, Math.round((Date.now() - n.lastRun) / 60000)) : null;
      $('#nzState').textContent = `Connected to "${n.db || 'Trades'}"`;
      $('#nzSub').textContent = n.busy ? 'Sending…' : `${n.sent} trade${n.sent === 1 ? '' : 's'} sent${n.skipped ? ` · ${n.skipped} already in Notion` : ''}${n.pending ? ` · ${n.pending} waiting` : ''}${ago != null ? ` · checked ${ago ? ago + ' min ago' : 'just now'}` : ''}`;
      const a = $('#nzAcct'); if (root.activeElement !== a) a.value = n.account || 'Live';
    }
    if (WICK_HOME) {
      const appCmd2 = (name, extra) => bridgeSend({ t: 'cmd', name, ...extra });
      $('#nzGo').onclick = () => {
        const key = $('#nzKey').value.trim(), link = $('#nzLink').value.trim();
        if (!key || !link) { $('#nzMsg').textContent = 'Paste both the secret and the database link.'; return; }
        appCmd2('notionConnect', { token: key, link, account: $('#nzAcctNew').value, from: $('#nzFrom').value });
        $('#nzKey').value = ''; $('#nzMsg').textContent = 'Connecting…';
      };
      $('#nzOld').onclick = () => { appCmd2('notionUseOld', { from: $('#nzFrom').value }); $('#nzMsg').textContent = 'Connecting…'; };
      $('#nzSync').onclick = () => appCmd2('notionSync');
      $('#nzAcct').onchange = e => appCmd2('notionAccount', { account: e.target.value });
      $('#nzOff2').onclick = () => { if ($('#nzOff2').dataset.sure) { delete $('#nzOff2').dataset.sure; $('#nzOff2').textContent = 'Disconnect'; appCmd2('notionDisconnect'); } else { $('#nzOff2').dataset.sure = 1; $('#nzOff2').textContent = 'Click again to disconnect'; setTimeout(() => { delete $('#nzOff2').dataset.sure; $('#nzOff2').textContent = 'Disconnect'; }, 4000); } };
      setInterval(() => { if (panel.classList.contains('open') && S.ui.tab === 'journal') renderNotion(); }, 1500);
    }
    let lastLay = '';
    function renderDrawPage() {
      $('#dOn').checked = !!S.draw.on; $('#dUseTv').checked = !!S.draw.useTv; $('#dBar').checked = !!S.draw.bar;
      const all = Object.values(DR.items), sym = drSym(), here = all.filter(d => d.sym === sym).length;
      const by = {}; for (const d of all) (by[d.sym] = by[d.sym] || []).push(d);
      const syms = Object.keys(by).length;
      $('#dCount').textContent = `${all.length} Wick drawing${all.length === 1 ? '' : 's'}`;
      $('#dCountSub').textContent = WICK_HOME ? `On ${syms} symbol${syms === 1 ? '' : 's'}.` : `${here} on ${sym || 'this chart'} · ${syms} symbol${syms === 1 ? '' : 's'} in all${S.draw.hideAll ? ' · all hidden' : ''}`;
      $('#dHideAll').textContent = S.draw.hideAll ? 'Show all' : 'Hide all';
      $('#dDelAll').hidden = !all.length;
      // TradingView's own count on this chart, for its cap
      let tvN = null; try { if (!WICK_HOME) tvN = window.TradingViewApi.activeChart().getAllShapes().length; } catch (e) {}
      $('#dTvRow').hidden = tvN == null; if (tvN != null) $('#dTv').textContent = `TradingView's own drawings on this chart: ${tvN}`;
      const names = list => { const n = {}; for (const d of list) n[d.type] = (n[d.type] || 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([t, k]) => `${k} ${TOOL_TITLE[t] || t}`).join(' · '); };
      const hid = new Set(S.draw.hiddenSyms || []);
      const hidOne = k => by[k].filter(d => d.hidden).length;   // drawings hidden one at a time (More → Hide)
      $('#dList').innerHTML = Object.keys(by).sort((a, b) => (b === sym) - (a === sym) || by[b].length - by[a].length).map(k => `
        <div class="item dsym${hid.has(k) ? ' off' : ''}"><div class="txt"><b>${esc(k)}${k === sym && !WICK_HOME ? ' <span class="ptag">this chart</span>' : ''} · ${by[k].length}</b><small>${esc(names(by[k]))}${hid.has(k) ? ' · hidden' : ''}${hidOne(k) ? ` · ${hidOne(k)} hidden one by one` : ''}</small></div>
          ${WICK_HOME || k === sym ? '' : `<button class="btn" data-go="${esc(k)}" title="Open this symbol on the chart">Open</button>`}
          ${hidOne(k) ? `<button class="btn" data-sh="${esc(k)}" title="Show the drawings you hid with More → Hide">Show ${hidOne(k)} hidden</button>` : ''}
          <button class="btn" data-hs="${esc(k)}">${hid.has(k) ? 'Show' : 'Hide'}</button><button class="btn" data-rm="${esc(k)}">Remove</button></div>`).join('') || '<div class="item"><div class="txt"><small>No Wick drawings yet.</small></div></div>';
      $('#dList').querySelectorAll('[data-sh]').forEach(b => b.onclick = () => {
        const recs = Object.values(DR.items).filter(d => d.sym === b.dataset.sh && d.hidden);
        for (const d of recs) { delete d.hidden; d.upd = Date.now(); }
        if (recs.length) { drSave(recs); drKick(); }
        renderDrawPage();
      });
      $('#dList').querySelectorAll('[data-go]').forEach(b => b.onclick = () => { try { window.TradingViewApi.activeChart().setSymbol(b.dataset.go); } catch (e) {} setTimeout(renderDrawPage, 1200); });
      $('#dList').querySelectorAll('[data-hs]').forEach(b => b.onclick = () => { drHideSym(b.dataset.hs, !hid.has(b.dataset.hs)); renderDrawPage(); });
      $('#dList').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => sure(b, 'Remove', () => { drRemoveSym(b.dataset.rm); renderDrawPage(); }));
      $('#dClearSym').hidden = true;
      drTplRow();
      if (WICK_HOME) $('#dFound').textContent = 'Shown in TradingView (Chrome or the TradingView app).';
      else { const f = drDetectTv(); $('#dFound').textContent = DR_LIVE.map(t => `${DRAW_TOOLS[t].name} ${f[t] ? '✓' : '✗'}`).join(' · ') + (DR_LIVE.some(t => !f[t]) ? ' — tools with ✗ aren\'t on your toolbars right now (or have a different name); use Wick\'s toolbar for those.' : ''); }
    }
    $('#dOn').onchange = e => { S.draw.on = e.target.checked; save('draw'); drToolbarSync(); drKick(); };
    $('#dUseTv').onchange = e => { S.draw.useTv = e.target.checked; save('draw'); drMarkTvButtons(); };
    $('#dBar').onchange = e => { S.draw.bar = e.target.checked; save('draw'); drToolbarSync(); };
    const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    // click twice to remove (Undo on the drawing toolbar brings them back)
    function sure(b, label, go) {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Click again to remove'; setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.textContent = label; } }, 3000); return; }
      b.dataset.sure = ''; b.textContent = label; go();
    }
    // keep the tracker current while the page is open (drawings made, removed or synced from another window)
    let drPageSig = '';
    setInterval(() => {
      if (document.hidden || !panel.classList.contains('open') || S.ui.tab !== 'draw') { drPageSig = ''; return; }
      let tvN = ''; try { if (!WICK_HOME) tvN = window.TradingViewApi.activeChart().getAllShapes().length; } catch (e) {}
      const sig = [Object.values(DR.items).map(d => d.sym + (d.hidden ? '-' : '')).sort().join(), drSym(), S.draw.hideAll, (S.draw.hiddenSyms || []).join(), tvN].join('|');
      if (sig !== drPageSig) { if (drPageSig) renderDrawPage(); drPageSig = sig; }
    }, 1500);
    function drTplRow(msg) {
      const T = S.draw.templates || {}, n = Object.values(T).reduce((a, l) => a + l.length, 0), tvn = Object.values(T).reduce((a, l) => a + l.filter(t => t.tv).length, 0);
      const per = Object.entries(T).filter(([, l]) => l.length).map(([t, l]) => `${l.length} ${TOOL_TITLE[t] || t}`).join(' · ');
      $('#dTpl').textContent = `${n} drawing template${n === 1 ? '' : 's'} in Wick`;
      $('#dTplSub').textContent = msg || ((per ? per + '. ' : '') + (tvn ? `${tvn} copied from your TradingView templates${S.draw.tvTplAt ? ' (' + new Date(S.draw.tvTplAt).toLocaleString() + ')' : ''}; they stay in step every few hours. ` : '') + 'Pick one from the template button on a drawing\'s toolbar. TradingView\'s own templates are only read, never changed.');
      $('#dTplCopy').hidden = WICK_HOME;
    }
    $('#dTplCopy').onclick = async () => {
      const b = $('#dTplCopy'); b.disabled = true; b.textContent = 'Copying…';
      let r; try { r = await drImportTvTemplates(); } catch (e) { r = { err: String(e && e.message || e) }; }
      b.disabled = false; b.textContent = 'Copy from TradingView';
      if (r.err) return drTplRow(r.err);
      const tot = Object.values(r.per).reduce((a, x) => a + x, 0);
      drTplRow(`Copied ${tot} template${tot === 1 ? '' : 's'} (${r.added} new, ${r.updated} changed${r.removed ? ', ' + r.removed + ' removed' : ''})${r.kept.length ? '. Kept your own Wick template' + (r.kept.length > 1 ? 's' : '') + ' named ' + r.kept.join(', ') : ''}. Tools Wick doesn't have (e.g. Fib Retracement, Brush) keep theirs in TradingView.`);
    };
    $('#dHideAll').onclick = () => { drHideAll(!S.draw.hideAll); renderDrawPage(); };
    $('#dDelAll').onclick = () => sure($('#dDelAll'), 'Remove all', () => { drRemoveAll(); renderDrawPage(); });
    $('#dClearSym').onclick = () => {
      const b = $('#dClearSym');
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Click again to remove'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Remove all on this symbol'; }, 3000); return; }
      b.dataset.sure = ''; b.textContent = 'Remove all on this symbol';
      for (const d of drVisible()) drDelete(d.id);
      renderDrawPage();
    };
    buildUI.onAppStatus = () => {
      if (panel.classList.contains('open') && S.ui.tab === 'app') renderAppPage();
      if (panel.classList.contains('open') && S.ui.tab === 'journal') renderNotion();
      renderStatus();
      const lay = JSON.stringify((bridge.status && bridge.status.layout) || null);
      if (WICK_HOME && lay !== lastLay) {
        lastLay = lay;
        if (S.ui.tab === 'wall') { renderPreview(); renderPanels(); }
        if (S.ui.tab === 'candles') renderDetected();
      }
    };
    const appCmd = (name, extra) => bridgeSend({ t: 'cmd', name, ...extra });
    $('#aLink').onchange = e => {
      S.ui.appLink = e.target.checked; save(null);
      if (S.ui.appLink) { bridge.tries = 0; bridgeConnect(); } else bridgeStop();
      setTimeout(renderAppPage, 300);
    };
    $('#aOpenTv').onclick = () => appCmd('openTv');
    $('#aTvAuto').onchange = e => appCmd('pref', { key: 'tvOnStart', on: e.target.checked });
    $('#aTvWatch').onchange = e => appCmd('pref', { key: 'tvWatch', on: e.target.checked });
    $('#aLogin').onchange = e => appCmd('pref', { key: 'login', on: e.target.checked });
    $('#bugBtn').onclick = () => {
      if (WICK_HOME) return bugForm();
      const lbl = $('#bugBtn span'), say = t => { lbl.textContent = t; setTimeout(() => { lbl.textContent = 'Report a bug'; }, 4000); };
      if (appAlive()) { bridgeSend({ t: 'report' }); say('Opened in Wick'); } else say('Open the Wick app');
    };
    $('#aErrs').onchange = e => appCmd('pref', { key: 'errorReports', on: e.target.checked });
    $('#aAuthOut').onclick = () => { const b = $('#aAuthOut'); if (b.dataset.sure) { delete b.dataset.sure; b.textContent = 'Sign out'; appCmd('authSignOut'); } else { b.dataset.sure = 1; b.textContent = 'Click again to sign out'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Sign out'; }, 4000); } };
    $('#aUpdBtn').onclick = () => appCmd((bridge.status && bridge.status.update && bridge.status.update.state) === 'ready' ? 'installUpdate' : 'checkUpdate');
    $('#aFolder').onclick = () => appCmd('openData');
    setInterval(() => { if (panel.classList.contains('open') && S.ui.tab === 'app') renderAppPage(); }, 1500);
    if (WICK_HOME) {
      panel.classList.add('home'); fab.hidden = true; $('.x').hidden = true;
      if (!S.ui.tab || S.ui.tab === 'wall') S.ui.tab = 'home';
      setTimeout(() => toggle(true), 0);
    }
    function renderStatus() {
      if (WICK_HOME) {
        const st = bridge.status || {}, tv = st.tv || {}, cl = st.clients || {};
        $('#connDot').classList.toggle('on', !!tv.linked);
        $('#connName').textContent = tv.linked ? 'TradingView · with Wick' : tv.running ? 'TradingView · without Wick' : 'TradingView closed';
        const n = (cl.desktop || 0) + (cl.browser || 0);
        $('#connText').textContent = `${n} window${n === 1 ? '' : 's'} linked · Skins ${S.extras.allOff ? 'off' : skinsOn() ? 'on' : 'off'}`;
        const pill = $('#pill'); pill.className = 'pill' + (S.extras.allOff ? ' live' : tv.linked ? ' ok' : '');
        pill.textContent = S.extras.allOff ? '⏻ All off' : tv.linked ? '● TradingView' : 'Wick app';
        $('#strBadge').hidden = !S.extras.streamer || !!S.extras.allOff;
        $('#meVer').textContent = `App v${st.appVersion || '…'} · script v${VERSION}`;
        return;
      }
      let name = '', connected = false;
      try {
        const b = currentBroker();
        if (b) {
          const mi = typeof b.metainfo === 'function' ? b.metainfo() : null;
          name = (mi && (mi.title || mi.name || mi.id)) || '';
          if (name === 'Paper') name = 'Paper Trading';
          connected = typeof b.isConnected === 'function' ? !!b.isConnected() : true;
        }
      } catch (e) {}
      $('#connDot').classList.toggle('on', connected);
      let nCharts = 0; try { nCharts = containers().length; } catch (e) {}
      $('#connName').textContent = connected ? (name || 'Broker') : 'TradingView';
      $('#connText').textContent = `${connected ? 'Connected' : 'No broker'} · ${nCharts} chart${nCharts === 1 ? '' : 's'} · Skins ${S.extras.allOff ? 'off' : skinsOn() ? 'on' : 'off'}`;
      $('#connDot').title = $('#connName').textContent;
      $('#connText').title = $('#connText').textContent;
      const pill = $('#pill');
      pill.className = 'pill' + (S.extras.allOff ? ' live' : connected ? ' ok' : '');
      pill.textContent = S.extras.allOff ? '⏻ All off' : connected ? '● ' + (name || 'Connected') : 'Not trading';
      $('#strBadge').hidden = !S.extras.streamer || !!S.extras.allOff;
      const nOn = S.ind.list.filter(x => x.on).length;
      const badge = root.querySelector('[data-badge="ind"]');
      badge.hidden = !nOn; badge.textContent = nOn + ' on';
    }
    setInterval(() => { if (panel.classList.contains('open')) renderStatus(); }, 2000);
    function renderQuick() {
      $('#qSkins').checked = skinsOn();
      $('#qScripts').checked = !S.ind.paused;
      $('#qSounds').checked = !!S.sounds.enabled;
      $('#qStream').checked = !!S.extras.streamer;
    }
    applyTheme();

    function renderAllUI() { renderOff(); renderQuick(); renderStatus(); applyTheme(); renderSettingsMisc(); renderProfile(); applyMini(); renderWallUI(); renderCandleUI(); renderSoundUI(); renderIndUI(); renderJournal(); renderFolder(); protectStorage().then(renderFolder); renderRiskInputs(); renderRiskPages(); renderSize(); $('#xAds').checked = !!S.extras.hideAds; renderStreamUI(); showTab(S.ui.tab || 'wall'); }
    buildUI.refresh = () => { renderOff(); if (panel.classList.contains('open')) renderAllUI(); placeFab(); };
    renderOff();
  }

  /* =========================================================
   * Cross-tab sync + startup
   * ======================================================= */
  function applyPart(t) {
      S = readSettings();
      if (t === 'wall') { loadWallpaper(); refreshWall(); }
      if (t === 'candles') { rebuildLookup(); redraw(); }
      if (t === 'extras') { applyAds(); applyStreamer(); brkKick(); applyButtonColors(); }
      if (t === 'alloff') applyAllOff();
      if (t === 'journal' && buildUI.onJournal) buildUI.onJournal();
      if (t === 'risk') applyLock();
      if (t === 'sounds') applyMute();
      if (t === 'soundlist') bufferCache.clear();
      if (t === 'ind') startInd();
      if (t === 'drawings') { drLoad(); drKick(); }
      if (t === 'draw') { drToolbarSync(); drKick(); }
      buildUI.refresh && buildUI.refresh();
  }
  if (bc) bc.onmessage = e => {
    const m = e.data || {};
    if (m.type === 'drawings' && (m.recs || m.ids)) { drApplyRemote(m.recs, m.ids); buildUI.refresh && buildUI.refresh(); return; }
    applyPart(m.type);
  };

  /* =========================================================
   * Wick app link: shares settings, the journal, videos and the lockout
   * between Chrome, the TradingView desktop app and the Wick app window.
   * Talks only to the Wick app on this PC (127.0.0.1).
   * ======================================================= */
  function linkWanted() { return WICK_HOME || window.__wickHost === 'app' || !!S.ui.appLink; }
  function shareable(src) {
    const o = JSON.parse(JSON.stringify(src));
    for (const [k, ks] of Object.entries(LOCAL_KEYS)) for (const f of ks) if (o[k]) delete o[k][f];
    return o;
  }
  function bridgeSend(m) { if (bridge.up) try { bridge.ws.send(typeof m === 'string' || m instanceof ArrayBuffer ? m : JSON.stringify(m)); } catch (e) {} }
  function bridgeConnect() {
    clearTimeout(bridge.timer);
    if (bridge.ws || !linkWanted() || typeof WebSocket === 'undefined') return;
    let ws;
    try { ws = VIA_CDP ? cdpSocket() : new WebSocket(BRIDGE_WS); } catch (e) { bridgeRetry(); return; }
    bridge.ws = ws; ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      bridge.up = true; bridge.tries = 0; bridge.synced = false; bridge.openedAt = Date.now();
      bridgeSend({ t: 'hello', kind: WICK_HOME ? 'home' : IN_APP ? 'desktop' : 'browser', ver: VERSION, url: location.href,
        // the app window only takes the shared settings; TradingView windows bring yours
        settings: WICK_HOME ? null : shareable(S), settingsAt: WICK_HOME ? 0 : +localStorage.getItem('tvwp_settings_at') || 0, risk: lockInfo() });
      tradeSync();
      bridgeSend({ t: 'wsync' });
      { const have = {}; for (const d of Object.values(DR.items)) have[d.id] = d.upd || 0; bridgeSend({ t: 'dsync', have, tomb: Object.keys(DR.tomb) }); }
      wickErrs.send = m => { if (!bridge.up) return false; bridgeSend(m); return true; };
      for (const m of wickErrs.wait.splice(0)) bridgeSend(m);
      buildUI.refresh && buildUI.refresh();
    };
    ws.onmessage = e => { bridge.lastMsg = Date.now(); if (typeof e.data !== 'string') return; let m; try { m = JSON.parse(e.data); } catch (err) { return; } onBridge(m).catch(err => wickWarn('[Wick] app link', err)); };
    ws.onclose = () => { const was = bridge.up; bridge.ws = null; bridge.up = false; bridge.synced = false; if (was && buildUI.refresh) buildUI.refresh(); bridgeRetry(); };
    ws.onerror = () => {};
  }
  // In the TradingView desktop app, the Wick app talks to this page over the connection it loaded Wick through.
  function cdpSocket() {
    const sock = { readyState: 0, bufferedAmount: 0, binaryType: 'arraybuffer',
      send(d) {
        if (sock.readyState !== 1 || typeof window.__wickLink !== 'function') return;
        if (typeof d === 'string') { window.__wickLink('T' + d); return; }
        const u = new Uint8Array(d); let bin = '';
        for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        window.__wickLink('B' + btoa(bin));
      },
      close() { if (sock.readyState === 3) return; sock.readyState = 3; window.__wickLinkRecv = null; sock.onclose && sock.onclose(); } };
    window.__wickLinkRecv = data => { if (sock.readyState === 1 && sock.onmessage) sock.onmessage({ data }); };
    // the app calls this when it makes a fresh link to this page (e.g. after it restarted to update)
    window.__wickLinkReset = () => { sock.close(); bridge.tries = 0; };
    setTimeout(() => {
      if (typeof window.__wickLink === 'function') { sock.readyState = 1; sock.onopen && sock.onopen(); }
      else sock.close();
    }, 0);
    return sock;
  }
  // A video stored in the Wick app, fetched over the link (when this window can't load its address).
  function bridgeVideo(id) { return bridgeFile('video', id); }
  function bridgeFile(kind, id) {
    return new Promise((resolve, reject) => {
      bridge.vget = bridge.vget || {};
      const key = kind + ':' + id;
      bridge.vget[key] = { parts: [], resolve, reject, timer: setTimeout(() => { delete bridge.vget[key]; reject(new Error('timed out')); }, 300000) };
      bridgeSend({ t: 'vget', kind, id });
    });
  }
  // Wallpapers this window doesn't have yet come from the app, one at a time.
  function wallFetch(info) {
    if (!info || !info.id || bridge.fetching && bridge.fetching.has(info.id)) return;
    (bridge.fetching = bridge.fetching || new Set()).add(info.id);
    bridge.wq = (bridge.wq || Promise.resolve()).then(async () => {
      try {
        if (await DB.get(info.id)) return;
        const blob = await bridgeFile('wall', info.id);
        const rec = { ...info, blob }; delete rec.mime; delete rec.size;
        await DB.put(rec, true);
        bridge.walls.add(info.id);
        applyPart('wall');
        if (buildUI.onWalls) buildUI.onWalls();
      } catch (e) { wickWarn('[Wick] wallpaper download', e); }
      finally { bridge.fetching.delete(info.id); }
    });
  }
  // Looks for the app every 2 s for the first two minutes, then every 10 s; right away when you come back to the tab.
  // The desktop app's link can't tell when the Wick app went away: if it's been silent (the app pings every 4 s), reconnect.
  setInterval(() => { if (VIA_CDP && bridge.up && Date.now() - Math.max(bridge.lastMsg || 0, bridge.openedAt || 0) > 12000 && bridge.ws) bridge.ws.close(); }, 3000);
  // really hearing from the app (the desktop link can look open after the app is gone)
  function appAlive() { return bridge.up && (!VIA_CDP || Date.now() - (bridge.lastMsg || 0) < 10000); }
  function newerVer(a, b) { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; }
  function bridgeRetry() { clearTimeout(bridge.timer); if (linkWanted()) bridge.timer = setTimeout(bridgeConnect, ++bridge.tries <= 60 ? 2000 : 10000); }
  const bridgeNow = () => { if (!bridge.up && !bridge.ws && linkWanted()) { bridge.tries = 0; bridgeConnect(); } };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') bridgeNow(); });
  window.addEventListener('focus', bridgeNow);
  window.addEventListener('online', bridgeNow);
  // TradingView windows tell the app their chart layout and candle colors (the app window has no chart of its own).
  function chartLayout() {
    return { charts: containers().map(el => [el.clientWidth, el.clientHeight]), detected: { ...detected }, desktop: IN_APP };
  }
  if (!WICK_HOME) {
    let lastLayout = '';
    setInterval(() => {
      if (!bridge.up) { lastLayout = ''; return; }
      const l = chartLayout(), k = JSON.stringify(l);
      if (k !== lastLayout && l.charts.length) { lastLayout = k; bridgeSend({ t: 'layout', layout: l }); }
    }, 1500);
  }
  function bridgeStop() { clearTimeout(bridge.timer); if (bridge.ws) try { bridge.ws.close(); } catch (e) {} }
  function lockInfo() {
    const st = riskLoad();
    return { lockDay: st.lockDay ?? null, lockReason: st.lockReason || '', lockedAt: st.lockedAt || 0, unlocked: !!st.unlocked, unlockedAt: st.unlockedAt || 0, autoVoid: !!st.autoVoid, from: WICK_HOME ? 'Wick app' : IN_APP ? 'desktop app' : 'browser' };
  }
  // Apply a lock/unlock that happened somewhere else (same rules as the shared lockout file).
  function mergeLock(f) {
    if (!f) return;
    const today = tradingDay(Date.now()), st = riskLoad();
    const hereLocked = st.lockDay === today && !!st.lockReason;
    const thereToday = f.lockDay === today && !!f.lockReason;
    if (!thereToday) { if (hereLocked) bridgeSend({ t: 'risk', data: lockInfo() }); return; }
    if ((!hereLocked && !st.unlocked) || (st.autoVoid && st.unlocked && !f.unlocked && (f.lockedAt || 0) > (st.unlockedAt || 0))) {
      if (f.unlocked) return;
      st.lockDay = today; st.lockReason = /\(in the /.test(f.lockReason) ? f.lockReason : `${f.lockReason} (in the ${f.from || 'other window'})`; st.lockedAt = f.lockedAt || Date.now(); st.unlocked = false; st.autoVoid = false;
      riskSave(st); bc && bc.postMessage({ type: 'risk' }); playSound('tone:alarm'); applyLock();
    } else if (hereLocked && !st.unlocked && f.unlocked && (f.unlockedAt || 0) >= (st.lockedAt || 0) - 60000) {
      st.unlocked = true; st.unlockedAt = f.unlockedAt; st.autoVoid = !!f.autoVoid; riskSave(st); bc && bc.postMessage({ type: 'risk' }); applyLock();
    }
  }
  function applyRemoteSettings(data, at) {
    if (!data) return;
    const cur = JSON.parse(JSON.stringify(S)), next = JSON.parse(JSON.stringify(data));
    for (const [k, ks] of Object.entries(LOCAL_KEYS)) { next[k] = next[k] || {}; for (const f of ks) if (cur[k] && f in cur[k]) next[k][f] = cur[k][f]; }
    if (rulesFrozen()) { next.risk = cur.risk; next.prop = cur.prop; }   // locked: rules can't be loosened from another window either
    try { localStorage.setItem('tvwp_settings', JSON.stringify(next)); localStorage.setItem('tvwp_settings_at', String(at || Date.now())); } catch (e) {}
    const was = JSON.stringify(cur);
    S = readSettings();
    // this window's account keeps its own rules (the other window may be on another account)
    try { const id = S.prop.curAcct || S.prop.lastAcct, pa = S.prop.accts && id && S.prop.accts[id]; if (pa) for (const k of PROP_RULE_KEYS) if (k in pa) S.prop[k] = pa[k]; } catch (e) {}
    if (JSON.stringify(S) === was) return;
    for (const t of ['wall', 'candles', 'extras', 'alloff', 'sounds', 'ind', 'risk', 'journal', 'draw']) { try { applyPart(t); } catch (e) {} }
  }
  async function tradeSync() {
    const all = (await DB.tradesAll()) || [];
    const have = {}; for (const t of all) have[t.id] = t.upd || t.closeTime || 0;
    bridgeSend({ t: 'tsync', have });
  }
  async function onBridge(m) {
    if (m.t === 'settings') applyRemoteSettings(m.data, m.at);
    else if (m.t === 'risk') mergeLock(m.data);
    else if (m.t === 'prop') { remoteProp = { data: m.data, got: Date.now() }; }
    else if (m.t === 'trades') {
      let n = 0;
      for (const r of m.recs || []) {
        const cur = await DB.tradeGet(r.id);
        if (cur && (cur.upd || 0) >= (r.upd || 0)) continue;
        if (cur && cur.videoId && !r.videoId) r.videoId = cur.videoId;
        await DB.tradePut(r, true); n++;
      }
      if (n) { journalDirty = true; buildUI.onJournal && buildUI.onJournal(); bc && bc.postMessage({ type: 'journal' }); }
    } else if (m.t === 'tdel') {
      for (const id of m.ids || []) { await DB.tradeDel(id, true); }
      if ((m.ids || []).length) { journalDirty = true; buildUI.onJournal && buildUI.onJournal(); bc && bc.postMessage({ type: 'journal' }); }
    } else if (m.t === 'tsync') {
      // the app's answer: trades we're missing, ones it wants from us, deleted ones, and the videos it holds
      for (const id of m.tomb || []) await DB.tradeDel(id, true);
      await onBridge({ t: 'trades', recs: m.recs || [] });
      if ((m.want || []).length) {
        const recs = [];
        for (const id of m.want) { const r = await DB.tradeGet(id); if (r) recs.push(r); }
        for (let i = 0; i < recs.length; i += 200) bridgeSend({ t: 'trades', recs: recs.slice(i, i + 200), sync: true });
      }
      bridge.videos = new Set(m.videos || []);
      bridge.synced = true;
      journalDirty = true; buildUI.onJournal && buildUI.onJournal();
      for (const k of (await DB.videoKeys()) || []) if (!bridge.videos.has(String(k))) videoUpload(String(k));
    } else if (m.t === 'videos') { for (const id of m.ids || []) bridge.videos.add(id); buildUI.onJournal && buildUI.onJournal(); }
    else if (m.t === 'vdata') {
      const key = (m.kind || 'video') + ':' + m.id, job = bridge.vget && bridge.vget[key];
      if (!job) return;
      if (m.missing) { clearTimeout(job.timer); delete bridge.vget[key]; job.reject(new Error('missing')); return; }
      const bin = atob(m.b64), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      job.parts[m.i] = u; job.mime = m.mime;
      if (m.last) { clearTimeout(job.timer); delete bridge.vget[key]; job.resolve(new Blob(job.parts, { type: job.mime })); }
    }
    else if (m.t === 'wsync') {
      // the app's wallpaper library: get what's missing here, send what only this window has
      for (const id of m.tomb || []) { try { await DB.del(id, true); } catch (e) {} }
      bridge.walls = new Set((m.list || []).map(w => w.id));
      const local = new Set(((await DB.keys()) || []).map(String));
      for (const w of m.list || []) if (!local.has(w.id)) wallFetch(w);
      const tomb = new Set(m.tomb || []);
      for (const id of local) if (!bridge.walls.has(id) && !tomb.has(id)) fileUpload('wall', id);
      if ((m.tomb || []).length) applyPart('wall');
      if (buildUI.onWalls) buildUI.onWalls();
    }
    else if (m.t === 'dsync') {
      drApplyRemote(m.recs, m.tomb);
      const want = (m.want || []).map(id => DR.items[id]).filter(Boolean);
      if (want.length) bridgeSend({ t: 'dput', recs: want });
    }
    else if (m.t === 'dput') drApplyRemote(m.recs, null);
    else if (m.t === 'ddel') drApplyRemote(null, m.ids);
    else if (m.t === 'wnew') { if (m.wall) { bridge.walls.add(m.wall.id); wallFetch(m.wall); } }
    else if (m.t === 'wdel') {
      for (const id of m.ids || []) { bridge.walls.delete(id); try { await DB.del(id, true); } catch (e) {} }
      applyPart('wall'); if (buildUI.onWalls) buildUI.onWalls();
    }

    else if (m.t === 'fixCandles') { if (!WICK_HOME) { fixNeutralCandles(); } }
    else if (m.t === 'reportDetails' || m.t === 'reportDone') { bugForm.got && bugForm.got(m); }
    else if (m.t === 'status') { bridge.status = m; authGate(m.auth);
      if (WICK_HOME && m.reportAsk && m.reportAsk !== bugForm.asked) { bugForm.asked = m.reportAsk; if (Date.now() - m.reportAsk < 20000) bugForm(); } buildUI.onAppStatus && buildUI.onAppStatus(); }
  }
  // "Report a bug" (Wick app window; the button in a TradingView window opens it here)
  function bugForm() {
    if (!WICK_HOME) return;
    if (document.getElementById('wickBug')) return;
    const a = (bridge.status || {}).auth; if (a && a.on && !a.allowed) return;
    const el = document.createElement('div'); el.id = 'wickBug';
    const light = !!(document.getElementById('tvwp-host') && document.getElementById('tvwp-host').shadowRoot.querySelector('.panel.light'));
    el.innerHTML = `<style>
#wickBug{--bg:#1c1f29;--in:#232734;--ln:#353b4c;--tx:#e7e9ef;--mu:#9aa0b0;position:fixed;inset:0;z-index:2147483646;background:rgba(8,10,15,.62);color:var(--tx);font:14px 'Segoe UI',system-ui,sans-serif;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}
#wickBug.lt{--bg:#fff;--in:#f4f5f9;--ln:#d5d9e3;--tx:#1d2130;--mu:#666d80}
#wickBug *{box-sizing:border-box}#wickBug .box{width:520px;max-width:100%;max-height:100%;overflow:auto;background:var(--bg);border:1px solid var(--ln);border-radius:14px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.4)}
#wickBug h1{font-size:19px;margin:0 0 14px}#wickBug textarea{font:inherit;width:100%;height:120px;resize:vertical;border-radius:9px;padding:10px 12px;border:1px solid var(--ln);background:var(--in);color:var(--tx)}
#wickBug button{font:inherit;border-radius:9px;padding:8px 14px;border:1px solid var(--ln);background:var(--in);color:var(--tx);cursor:pointer}#wickBug button:disabled{opacity:.55;cursor:default}
#wickBug .pri,#wickBug .seg button.on{background:#5b6cff;border-color:#5b6cff;color:#fff}#wickBug .seg{display:flex;gap:6px;margin-bottom:12px}
#wickBug .r{display:flex;align-items:center;gap:10px;margin-top:12px}#wickBug .sp{flex:1}#wickBug label{display:flex;align-items:center;gap:8px;cursor:pointer}#wickBug input[type=checkbox]{width:16px;height:16px;accent-color:#5b6cff;margin:0}
#wickBug .mu{color:var(--mu);font-size:12.5px;line-height:1.45}#wickBug img{display:block;max-width:100%;max-height:170px;border-radius:8px;border:1px solid var(--ln);margin-top:12px}
#wickBug details{margin-top:14px}#wickBug summary{cursor:pointer;color:var(--mu);font-size:12.5px}#wickBug pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto;background:var(--in);border:1px solid var(--ln);border-radius:8px;padding:10px;font:11.5px Consolas,monospace;margin:8px 0 0}
#wickBug .msg{min-height:20px;margin-top:12px}#wickBug .bad{color:#f2495c}#wickBug .ok{color:#22a883}
</style><div class="box" role="dialog" aria-label="Report a bug"><h1>Report a bug</h1>
<div class="seg"><button data-k="bug" class="on">Something's broken</button><button data-k="idea">I have an idea</button></div>
<textarea maxlength="4000" placeholder="What happened, and what were you doing right before?"></textarea>
<label class="r" data-u><input type="checkbox"> This affected a real order or trade</label>
<div class="r"><button data-pick>Add a screenshot</button><span class="mu">or press Win+Shift+S, then paste it here with Ctrl+V</span><input type="file" accept="image/*" hidden></div>
<div data-shot hidden><img alt="Your screenshot"><div class="r"><span class="mu sp">Sent as shown. Crop out your balance first if you don't want it seen.</span><button data-rm>Remove</button></div></div>
<details><summary>What gets sent with it</summary><div class="mu" style="margin-top:8px">Your tester name and the text below. Account names, balances and prices are taken out.</div><pre>Loading…</pre></details>
<div class="msg" role="status"></div><div class="r" style="margin-top:4px"><span class="sp"></span><button data-x>Cancel</button><button class="pri" data-go>Send</button></div></div>`;
    if (light) el.classList.add('lt');
    document.body.appendChild(el);
    const q = s => el.querySelector(s), ta = q('textarea'), msg = (t, c) => { q('.msg').textContent = t; q('.msg').className = 'msg ' + (c || ''); };
    let type = 'bug', shot = '', timer = 0;
    const close = () => { clearTimeout(timer); el.remove(); bugForm.got = null; window.removeEventListener('paste', onPaste, true); };
    // big pictures are made smaller so they always go through
    async function take(file) {
      if (!file || !/^image\//.test(file.type)) return msg("That isn't a picture.", 'bad');
      try {
        const bmp = await createImageBitmap(file); let k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
        const cv = document.createElement('canvas');
        for (let i = 0; i < 4; i++, k *= .75) {
          cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
          const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
          shot = cv.toDataURL('image/jpeg', .85); if (shot.length < 2.6e6) break;
        }
        q('img').src = shot; q('[data-shot]').hidden = false; q('[data-pick]').textContent = 'Change screenshot'; msg('');
      } catch (e) { msg("Couldn't read that picture.", 'bad'); }
    }
    function onPaste(e) { const f = [...(e.clipboardData ? e.clipboardData.items : [])].find(i => i.kind === 'file' && /^image\//.test(i.type)); if (f) { e.preventDefault(); take(f.getAsFile()); } }
    window.addEventListener('paste', onPaste, true);
    q('input[type=file]').onchange = e => { take(e.target.files[0]); e.target.value = ''; };
    el.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' && !ta.value.trim() && !shot) close(); });
    el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.k) { type = b.dataset.k; for (const x of el.querySelectorAll('.seg button')) x.classList.toggle('on', x === b); q('[data-u]').style.display = type === 'idea' ? 'none' : ''; ta.placeholder = type === 'idea' ? 'What would make Wick better?' : 'What happened, and what were you doing right before?'; ta.focus(); }
      else if ('pick' in b.dataset) q('input[type=file]').click();
      else if ('rm' in b.dataset) { shot = ''; q('[data-shot]').hidden = true; q('[data-pick]').textContent = 'Add a screenshot'; }
      else if ('x' in b.dataset) close();
      else if ('go' in b.dataset) {
        if (ta.value.trim().length < 3) { msg(type === 'idea' ? 'Write your idea first.' : 'Write what went wrong first.', 'bad'); ta.focus(); return; }
        if (!bridge.up) return msg('Wick is still starting. Try again in a few seconds.', 'bad');
        q('[data-go]').disabled = true; msg('Sending…');
        bridgeSend({ t: 'cmd', name: 'reportSend', text: ta.value, type, urgent: type === 'bug' && q('[data-u] input').checked, shot });
        timer = setTimeout(() => { q('[data-go]').disabled = false; msg("This is taking a while. It's saved and Wick keeps trying, so you can close this.", ''); }, 60000);
      }
    });
    bugForm.got = m => {
      if (m.t === 'reportDetails') { q('pre').textContent = m.text; return; }
      clearTimeout(timer); msg(m.msg || '', m.ok ? 'ok' : 'bad');
      if (m.ok) { q('[data-go]').remove(); q('[data-x]').textContent = 'Close'; if (!m.waiting) timer = setTimeout(close, 2500); } else q('[data-go]').disabled = false;
    };
    bridgeSend({ t: 'cmd', name: 'reportDetails' });
    setTimeout(() => ta.focus(), 30);
  }
  // Tester sign-in screen (Wick app window only). The app keeps the pass; this page only shows the state and sends clicks.
  function authGate(a) {
    if (!WICK_HOME) return;
    let el = document.getElementById('wickAuth');
    const show = !!(a && a.on && !a.allowed);
    if (!show) { if (el) el.remove(); return; }
    const send = (name, extra) => bridgeSend({ t: 'cmd', name, ...(extra || {}) });
    if (!el) {
      el = document.createElement('div'); el.id = 'wickAuth';
      el.innerHTML = `<style>
#wickAuth{position:fixed;inset:0;z-index:2147483647;background:#15171e;color:#e7e9ef;font:14px 'Segoe UI',system-ui,sans-serif;display:flex;align-items:center;justify-content:center;-webkit-app-region:drag}
#wickAuth .box{width:360px;max-width:calc(100vw - 40px);background:#1c1f29;border:1px solid #2b3040;border-radius:14px;padding:26px 24px;-webkit-app-region:no-drag;box-shadow:0 20px 60px rgba(0,0,0,.4)}
#wickAuth h1{font-size:20px;margin:0 0 4px}#wickAuth p{color:#9aa0b0;margin:0 0 16px;line-height:1.45}
#wickAuth button,#wickAuth input{font:inherit;width:100%;box-sizing:border-box;border-radius:9px;padding:10px 12px;border:1px solid #353b4c;background:#232734;color:#e7e9ef}
#wickAuth button{cursor:pointer;margin-top:8px}#wickAuth button:disabled{opacity:.6;cursor:default}
#wickAuth .dc{background:#5865F2;border-color:#5865F2;color:#fff;font-weight:600}#wickAuth .pri{background:#5b6cff;border-color:#5b6cff;color:#fff}
#wickAuth .or{display:flex;align-items:center;gap:10px;color:#6b7183;font-size:12px;margin:16px 0 8px}#wickAuth .or:before,#wickAuth .or:after{content:'';flex:1;height:1px;background:#2b3040}
#wickAuth .msg{color:#f2495c;min-height:18px;margin-top:12px;font-size:13px}#wickAuth .link{background:none;border:0;color:#8b93ff;padding:4px;margin-top:6px}
#wickAuth .note{font-size:12px;color:#6b7183;margin-top:14px}
</style><div class="box"><h1 data-a="title">Sign in to Wick</h1><p data-a="sub"></p><div data-a="body"></div><div class="msg" data-a="msg"></div><div class="note">Signing in never touches your broker, TradingView or prop-firm logins.</div></div>`;
      document.body.appendChild(el);
      el.addEventListener('click', e => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const act = b.dataset.act;
        if (act === 'discord') send('authDiscord');
        else if (act === 'email') { const v = el.querySelector('[data-a="email"]').value.trim(); if (v) send('authEmail', { email: v }); }
        else if (act === 'code') { const v = el.querySelector('[data-a="code"]').value.replace(/\D/g, ''); if (v.length === 6) send('authCode', { code: v }); }
        else if (act === 'cancel') send('authCancel');
        else if (act === 'retry') send('authRetry');
        else if (act === 'update') send('installUpdate');
      });
      el.addEventListener('keydown', e => { if (e.key !== 'Enter') return; const i = e.target.dataset.a; if (i === 'email') el.querySelector('[data-act="email"]').click(); if (i === 'code') el.querySelector('[data-act="code"]').click(); });
    }
    // only rebuild the form when the screen changes (so typing isn't interrupted)
    const mode = a.state === 'update' ? 'update' : a.state === 'expired' ? 'offline' : a.busy === 'discord' ? 'waiting' : a.emailSent ? 'code' : 'start';
    const sig = mode + '|' + (a.busy || '') + '|' + (a.emailSent || '');
    const q = k => el.querySelector(`[data-a="${k}"]`);
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      const busy = !!a.busy;
      const esc = t => String(t || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      const titles = { start: 'Sign in to Wick', waiting: 'Finish in your browser', code: 'Check your email', offline: "Wick can't reach its server", update: 'Wick needs an update' };
      const subs = { start: 'Wick is in testing. Sign in with the Discord account or email Tony added to the tester list.', waiting: 'A Discord page opened in your browser. Click Authorize there, then come back here.',
        code: `We sent a 6-digit code to ${esc(a.emailSent)}. It works for 10 minutes.`, offline: "It's been more than 7 days since Wick last checked in. Connect to the internet and try again.",
        update: `This tester build needs Wick ${esc(a.minVersion)} or newer. The update downloads by itself; restart Wick when it's ready.` };
      q('title').textContent = titles[mode]; q('sub').innerHTML = subs[mode];
      q('body').innerHTML = mode === 'start' ? `<button class="dc" data-act="discord" ${busy ? 'disabled' : ''}>Sign in with Discord</button><div class="or">or</div><input data-a="email" type="email" placeholder="you@example.com" autocomplete="email" ${busy ? 'disabled' : ''}><button data-act="email" ${busy ? 'disabled' : ''}>${a.busy === 'email' ? 'Sending…' : 'Email me a code'}</button>`
        : mode === 'waiting' ? `<button data-act="discord">Open the Discord page again</button><button class="link" data-act="cancel">Cancel</button>`
        : mode === 'code' ? `<input data-a="code" inputmode="numeric" maxlength="6" placeholder="6-digit code" autocomplete="one-time-code" ${busy ? 'disabled' : ''}><button class="pri" data-act="code" ${busy ? 'disabled' : ''}>${a.busy === 'code' ? 'Checking…' : 'Sign in'}</button><button class="link" data-act="cancel">Use a different email</button>`
        : mode === 'offline' ? `<button class="pri" data-act="retry">Try again</button>`
        : `<button class="pri" data-act="update">Restart to update</button><button class="link" data-act="retry">Check again</button>`;
      const f = q('code') || q('email'); if (f && !busy) setTimeout(() => f.focus(), 30);
    }
    q('msg').textContent = a.msg || '';
  }
  // Videos go to the app in 512 KB pieces, one video at a time.
  function videoUpload(id) { fileUpload('video', id); }
  function fileUpload(kind, id) {
    const key = kind + ':' + id;
    if (!bridge.up || (kind === 'wall' ? bridge.walls : bridge.videos).has(id) || bridge.uploading.has(key)) return;
    bridge.uploading.add(key);
    bridge.sending = bridge.sending.then(async () => {
      try {
        const v = kind === 'wall' ? await DB.get(id) : await DB.videoGet(id);
        if (!v || !v.blob || !bridge.up) return;
        const ws = bridge.ws, size = v.blob.size, step = 512 * 1024;
        let meta = null;
        if (kind === 'wall') { meta = { ...v }; delete meta.blob; }
        bridgeSend({ t: 'vbegin', kind, id, meta, tradeId: v.tradeId, mime: v.mime || v.blob.type, size, started: v.started, ended: v.ended });
        for (let off = 0; off < size; off += step) {
          if (!bridge.up || bridge.ws !== ws) return;
          while (ws.bufferedAmount > 8 * 1048576) await sleepMs(50);
          ws.send(await v.blob.slice(off, off + step).arrayBuffer());
          if (VIA_CDP) await sleepMs(15);
        }
        bridgeSend({ t: 'vend', id });
        if (kind === 'wall') bridge.walls.add(id);
      } catch (e) { wickWarn('[Wick] upload', e); }
      finally { bridge.uploading.delete(key); }
    });
  }
  setTimeout(bridgeConnect, WICK_HOME || VIA_CDP ? 0 : 400);

  function start() {
    buildUI();
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    loadWallpaper();
    countNative();
    startInd();
    applyStreamer();
    brkPoll();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
