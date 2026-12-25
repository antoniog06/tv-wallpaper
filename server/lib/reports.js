// Bug and error reports from signed-in testers: each one is kept in the database for 90 days (text only),
// added to Tony's "Wick bugs" database in Notion (with the screenshot) and pinged to a private Discord channel.
// If Notion isn't set up yet or is down, the report waits and is added later.
'use strict';
const crypto = require('crypto');
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const KEEP = 90 * 86400;
const RID_RE = /^[A-Za-z0-9_-]{16,40}$/;
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n);
const chunks = (s, n = 1900) => { const o = []; for (let i = 0; i < s.length && o.length < 40; i += n) o.push(s.slice(i, i + n)); return o; };

function createReports({ store, env, fetchFn, clock }) {
  const f = fetchFn || fetch;
  const NOTION = String(env.NOTION_API || 'https://api.notion.com').replace(/\/$/, '');
  const notionOn = () => !!(env.NOTION_TOKEN && dbId());
  const dbId = () => { const m = String(env.NOTION_BUGS_DB || '').replace(/-/g, '').match(/[0-9a-f]{32}/i); return m ? m[0] : ''; };
  const hook = () => { const h = String(env.DISCORD_WEBHOOK || '').trim(); return /^https:\/\/(\w+\.)?discord(app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(h) || env.WICK_DEV === '1' ? h : ''; };

  async function call(url, opt, ms = 12000) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try { return await f(url, { ...opt, signal: ctl.signal }); } finally { clearTimeout(t); }
  }
  async function notion(method, p, body) {
    const form = typeof FormData !== 'undefined' && body instanceof FormData;
    const r = await call(NOTION + p, { method, headers: { Authorization: 'Bearer ' + env.NOTION_TOKEN, 'Notion-Version': '2022-06-28', ...(form ? {} : { 'Content-Type': 'application/json' }) }, body: body ? (form ? body : JSON.stringify(body)) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`notion ${r.status} ${j.code || ''}`);
    return j;
  }

  // a picture is only accepted if it really is a JPEG or PNG
  function picture(b64) {
    if (!b64) return null;
    const buf = Buffer.from(String(b64).replace(/^data:[^,]*,/, ''), 'base64');
    if (buf.length > 3e6) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { buf, type: 'image/jpeg', name: 'screenshot.jpg' };
    if (buf.slice(0, 8).toString('hex') === '89504e470d0a1a0a') return { buf, type: 'image/png', name: 'screenshot.png' };
    return null;
  }

  // Fill in only the columns that exist with the type we expect, so renaming or deleting one never breaks reports.
  function columns(schema, r) {
    const out = {}, put = (name, type, v) => { if (schema[name] && schema[name].type === type && v != null && v !== '') out[name] = v; };
    const title = Object.keys(schema).find(k => schema[k].type === 'title') || 'Name';
    out[title] = { title: [{ text: { content: r.title } }] };
    put('Status', 'select', { select: { name: 'New' } });
    if (schema.Status && schema.Status.type === 'status') { const o = ((schema.Status.status || {}).options || []).find(x => /^new$|not started/i.test(x.name)); if (o) out.Status = { status: { name: o.name } }; }
    put('Type', 'select', { select: { name: r.type } });
    put('Priority', 'select', { select: { name: r.urgent ? 'High' : 'Normal' } });
    put('Reported by', 'rich_text', { rich_text: [{ text: { content: r.who } }] });
    put('Version', 'rich_text', { rich_text: [{ text: { content: r.version || '?' } }] });
    put('Where', 'rich_text', { rich_text: [{ text: { content: r.where || '' } }] });
    put('Times seen', 'number', { number: r.count || 1 });
    put('Last seen', 'date', { date: { start: new Date(r.last || r.at).toISOString() } });
    return out;
  }
  const para = t => ({ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ text: { content: t } }] } });
  const head = t => ({ object: 'block', type: 'heading_3', heading_3: { rich_text: [{ text: { content: t } }] } });
  const code = t => ({ object: 'block', type: 'code', code: { language: 'plain text', rich_text: chunks(t).map(c => ({ text: { content: c } })) } });
  async function toNotion(r, pic) {
    const db = await notion('GET', '/v1/databases/' + dbId());
    const children = chunks(r.text).map(para);
    let picNote = r.hadShot && !pic ? 'A screenshot was attached, but it could not be saved.' : '';
    if (pic) {
      try {
        const up = await notion('POST', '/v1/file_uploads', { mode: 'single_part', filename: pic.name, content_type: pic.type });
        const form = new FormData(); form.append('file', new Blob([pic.buf], { type: pic.type }), pic.name);
        await notion('POST', `/v1/file_uploads/${up.id}/send`, form);
        children.push({ object: 'block', type: 'image', image: { type: 'file_upload', file_upload: { id: up.id } } });
      } catch (e) { console.error('report screenshot:', e.message); picNote = 'A screenshot was attached, but Notion did not take it.'; }
    }
    if (picNote) children.push(para(picNote));
    if (r.details) children.push(head('Details from Wick'), code(r.details));
    return notion('POST', '/v1/pages', { parent: { database_id: dbId() }, properties: columns(db.properties || {}, r), children });
  }
  async function ping(r) {
    if (!hook()) return;
    const body = { username: 'Wick bugs', allowed_mentions: { parse: [] },        // a report can never ping @everyone
      embeds: [{ title: `${r.urgent ? '🔴 Affected a trade: ' : ''}${r.title}`.slice(0, 250), url: r.url || undefined, description: r.text.slice(0, 1200), color: r.urgent ? 0xF2495C : r.type === 'Idea' ? 0x5B6CFF : 0xF5A524,
        fields: [{ name: 'Type', value: r.type, inline: true }, { name: 'From', value: r.who.slice(0, 100) || '?', inline: true }, { name: 'Version', value: r.version || '?', inline: true }] }] };
    const x = await call(hook(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 8000);
    if (!x.ok) throw new Error('discord ' + x.status);
  }
  const put = r => store.set('report:' + r.id, r, KEEP);
  async function file(r, pic) {
    if (!notionOn()) { await store.sadd('repq', r.id); return; }
    try { const pg = await toNotion(r, pic); r.page = pg.id; r.url = pg.url || ''; await put(r); await store.srem('repq', r.id); }
    catch (e) { console.error('report to notion:', e.message); await store.sadd('repq', r.id); }
  }
  // reports that couldn't be added earlier
  async function flush(skip) {
    if (!notionOn()) return;
    for (const id of (await store.smembers('repq')).filter(x => x !== skip).slice(0, 4)) {
      const r = await store.get('report:' + id);
      if (!r || r.page) { await store.srem('repq', id); continue; }
      await file(r, null);
      if (!r.page) return;       // still down
    }
  }

  // body comes from Wick; who sent it comes from their sign-in, never from the body
  async function add(tester, body) {
    const isErr = body.kind === 'error', at = clock(), rid = String(body.id || '');
    if (!RID_RE.test(rid)) return { status: 400, error: 'Bad report.' };
    const text = clean(body.text, isErr ? 2000 : 4000);
    if (text.length < 3) return { status: 400, error: 'Write what went wrong first.' };
    const seenKey = 'rid:' + sha(tester.id + rid);
    if (await store.get(seenKey)) return { status: 200, id: rid, again: true };       // a retry of one we already have
    if ((await store.incr(`rl:rep:${isErr ? 'e' : 'b'}:${tester.id}`, isErr ? 86400 : 3600)) > (isErr ? 25 : 15)) return { status: 429, error: "That's a lot of reports at once. Try again in an hour." };
    const who = tester.name || tester.discord || tester.email || '?', version = clean(body.version, 20), where = clean(body.where, 60), details = clean(body.details, 14000);

    if (isErr) {      // the same error from anyone is one entry with a count
      const key = 'err:' + sha(clean(body.sig, 400) || text), was = await store.get(key), r = was && await store.get('report:' + was);
      if (r) {
        r.count = (r.count || 1) + 1; r.last = at; r.version = version || r.version;
        const names = new Set(String(r.who).split(', ')); names.add(who); r.who = [...names].slice(0, 25).join(', ');
        await put(r); await store.set(key, r.id, KEEP); await store.sadd('reports', r.id); await store.set(seenKey, 1, 7 * 86400);
        if (r.page && notionOn()) try { const db = await notion('GET', '/v1/databases/' + dbId()), c = columns(db.properties || {}, r), up = {}; for (const k of ['Times seen', 'Last seen', 'Reported by', 'Version']) if (c[k]) up[k] = c[k]; await notion('PATCH', '/v1/pages/' + r.page, { properties: up }); } catch (e) { console.error('report count:', e.message); }
        return { status: 200, id: r.id };
      }
    }
    const pic = isErr ? null : picture(body.shot);
    const r = { id: at.toString(36) + crypto.randomBytes(5).toString('hex'), at, last: at, count: 1, tid: tester.id, who, version, where, text, details, urgent: !isErr && !!body.urgent, hadShot: !!body.shot && !isErr,
      type: isErr ? 'Automatic error' : body.type === 'idea' ? 'Idea' : 'Bug', title: text.split('\n')[0].slice(0, 110) };
    await put(r); await store.sadd('reports', r.id);
    if (isErr) await store.set('err:' + sha(clean(body.sig, 400) || text), r.id, KEEP);
    await store.set(seenKey, 1, 7 * 86400);                 // saved: from here on a retry must not add it twice
    await file(r, pic);
    try { await ping(r); } catch (e) { console.error('report ping:', e.message); }
    try { await flush(r.id); } catch (e) { console.error('report flush:', e.message); }
    return { status: 200, id: r.id };
  }
  async function list() {
    try { await flush(); } catch (e) { console.error('report flush:', e.message); }
    const ids = (await store.smembers('reports')).sort().reverse(), out = [];
    for (const id of ids.slice(0, 30)) { const r = await store.get('report:' + id); if (r) out.push({ id, at: r.at, last: r.last, count: r.count, type: r.type, who: r.who, version: r.version, text: r.text, urgent: r.urgent, url: r.url || '' }); else await store.srem('reports', id); }
    return { reports: out, total: ids.length, notion: notionOn(), discord: !!hook(), waiting: (await store.smembers('repq')).length };
  }
  return { add, list };
}
module.exports = { createReports };
