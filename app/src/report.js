// "Report a bug" and automatic error reports. Reports go to Wick's own server, signed in as you.
// Private things are taken out here, on your PC, before anything is sent: account names, balances, prices, amounts,
// emails, keys, chart links and your Windows user name. Your own words and screenshot are sent as you made them.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

function scrub(s) {
  return String(s == null ? '' : s)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/https?:\/\/[^\s"')\]]+/g, u => { try { const x = new URL(u); return x.protocol + '//' + x.host + (/^\/(chart)(\/|$)/.test(x.pathname) ? '/chart' : /\.js$/.test(x.pathname) ? '/…/' + x.pathname.split('/').pop().replace(/[0-9a-f]{12,}/g, '') : '') + (u.match(/\.js(:\d+:\d+)$/) || ['', ''])[1]; } catch (e) { return '[link]'; } })
    .replace(/([A-Za-z]:\\+Users\\+)[^\\/:*?"<>|\r\n]+/gi, '$1[you]').replace(/(\/(?:home|Users)\/)[^/\s]+/g, '$1[you]')
    .replace(/\b(ntn_|secret_|sk-|gh[pousr]_|Bearer\s+)[\w.~+/=-]+/gi, '[key]')
    .replace(/\b(?=\w*\d)[A-Za-z0-9_-]{28,}\b/g, '[id]')
    .replace(/\b[A-Z]{2,}[A-Za-z_-]*\d{4,}\w*/g, '[account]').replace(/\b[A-Z]\d{5,}\b/g, '[account]')
    .replace(/[-+−]?[$€£]\s?[-+−]?\d[\d,.]*(\s?[kKmM]\b)?/g, '[amount]')
    .replace(/(?<![\d.:v])[-+−]?\d{1,3}(,\d{3})+(\.\d+)?/g, '[number]')
    .replace(/(?<![\d.:v-])[-+−]?\d+\.\d+(?![\d.])/g, '[number]')
    .replace(/(?<![\d.:v-])\d{4,}(?![\d.:-])/g, '[number]');
}
// one log line: its time is kept as is, alerts and trade lines are left out completely
function logLine(l) {
  const m = l.match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\.\d+Z\s\s(.*)$/);
  if (!m) return '    ' + scrub(l).slice(0, 200);
  if (/^(alert:|msg )/.test(m[2])) return null;
  return m[1].slice(5).replace('T', ' ') + '  ' + scrub(m[2]).slice(0, 220);
}
// what can go wrong without it being a bug: no internet, a closed window, a sound Chrome won't play yet
const NOT_BUGS = /Failed to fetch|NetworkError|net::ERR_|ERR_INTERNET|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|NotAllowedError|AbortError|QuotaExceeded|timed out|timeout|ResizeObserver loop/i;

function createReporter({ userDir, logFile, auth, log, version, info, prefs, now }) {
  const clock = now || Date.now, file = path.join(userDir, 'reports.json');
  let st = { queue: [], sent: {}, day: '', n: 0 };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; if (!Array.isArray(st.queue)) st.queue = []; } catch (e) {}
  const save = () => { try { fs.writeFileSync(file + '.tmp', JSON.stringify(st)); fs.renameSync(file + '.tmp', file); } catch (e) { log('report: save failed: ' + e.message); } };
  const auto = () => prefs.errorReports !== false;

  function tail(max) {
    let txt = ''; try { const fd = fs.openSync(logFile, 'r'), size = fs.fstatSync(fd).size, n = Math.min(size, 60000), b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, size - n); fs.closeSync(fd); txt = b.toString('utf8'); } catch (e) {}
    return txt.split('\n').slice(1).filter(Boolean).map(logLine).filter(Boolean).slice(-max).join('\n');
  }
  // exactly this is shown to you under "What gets sent"
  function details() {
    const i = info();
    return [`Wick ${version} (script ${i.script}) on Windows ${os.release()}`, `TradingView app: ${i.tv}`, `Windows linked: ${i.clients}`, `Turned on: ${i.on.join(', ') || '-'}`, '', 'Recent log:', tail(40)].join('\n').slice(0, 13000);
  }

  let busy = null;
  function flush() {
    if (busy) return busy;
    busy = (async () => {
      while (st.queue.length) {
        const r = st.queue[0];
        if (clock() - r.at > 14 * 86400e3) { st.queue.shift(); save(); continue; }
        let res; try { res = await auth.request('/api/report', r.body, 45000); } catch (e) { return 'offline'; }
        if (res.status === 200) { st.queue.shift(); save(); log(`report: ${r.body.kind} sent`); r.done = 'sent'; continue; }
        if (res.status === 400 || res.status === 413) { st.queue.shift(); save(); log('report: refused (' + res.status + ')'); r.done = 'refused'; r.err = res.j.error; continue; }
        if (res.status === 429) { if (r.body.kind === 'error') { st.queue.shift(); save(); continue; } return 'busy'; }
        return res.status === 401 ? 'signed-out' : 'offline';
      }
      return 'sent';
    })().finally(() => { busy = null; });
    return busy;
  }
  async function bug({ text, type, urgent, shot }) {
    text = String(text || '').trim();
    if (text.length < 3) return { ok: false, msg: 'Write what went wrong first.' };
    const pic = /^data:image\/(jpeg|png);base64,/.test(shot || '') && shot.length < 3.4e6 ? shot : '';
    if (shot && !pic) return { ok: false, msg: 'That picture is too big. Try a smaller one.' };
    const r = { at: clock(), body: { id: crypto.randomBytes(16).toString('hex'), kind: 'bug', type: type === 'idea' ? 'idea' : 'bug', urgent: !!urgent, text: text.slice(0, 4000), shot: pic, version, where: 'Wick window', details: details() } };
    st.queue.push(r); if (st.queue.length > 20) st.queue.splice(0, st.queue.length - 20);
    save();
    if (busy) await busy;
    const how = await flush();
    if (r.done === 'sent') return { ok: true, msg: 'Sent. Thank you!' };
    if (r.done === 'refused') return { ok: false, msg: r.err || "The server didn't take it." };
    return { ok: true, waiting: true, msg: how === 'busy' ? 'Saved. You sent a lot at once, so it goes out within the hour.' : "Saved. Wick couldn't reach its server, so it sends this by itself later." };
  }
  // an error inside Wick: the same one is sent at most once a day from this PC, and 10 different ones a day at most
  function error({ where, msg, stack }) {
    if (!auto() || !auth.status().on || !auth.allowed()) return;
    msg = scrub(msg).slice(0, 300); stack = scrub(stack).split('\n').filter(l => /^\s*at /.test(l)).slice(0, 8).join('\n');
    if (!msg || NOT_BUGS.test(msg)) return;
    const sig = [String(where || '').slice(0, 40), msg.replace(/\d+/g, '#'), (stack.match(/at (?:async )?([\w.$<>]+)/g) || []).slice(0, 3).join('|')].join(' / ');
    const day = new Date(clock()).toISOString().slice(0, 10), key = crypto.createHash('sha1').update(sig).digest('hex');
    if (st.day !== day) { st.day = day; st.n = 0; st.sent = {}; }
    if (st.sent[key] || st.n >= 10) return;
    st.sent[key] = 1; st.n++;
    st.queue.push({ at: clock(), body: { id: crypto.randomBytes(16).toString('hex'), kind: 'error', sig, text: msg, version, where: String(where || '').slice(0, 40), details: `${msg}\n${stack}\n\n${details()}`.slice(0, 13500) } });
    if (st.queue.length > 20) st.queue.splice(st.queue.findIndex(x => x.body.kind === 'error'), 1);
    save(); flush().catch(() => {});
  }
  const timer = setInterval(() => { if (st.queue.length && auth.allowed()) flush().catch(() => {}); }, 5 * 60000); if (timer.unref) timer.unref();
  return { bug, error, details, flush, auto, waiting: () => st.queue.length };
}
module.exports = { createReporter, scrub, logLine };
