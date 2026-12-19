// Vercel entry: every path is routed here (see vercel.json) and handed to lib/app.js.
'use strict';
const { createApp } = require('../lib/app');
const { storeFromEnv } = require('../lib/store');
let app;
module.exports = async (req, res) => {
  if (!app) app = createApp({ store: storeFromEnv(process.env), env: process.env });
  const url = new URL(req.url, 'http://x');
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const out = await app.handle({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers, body: body || {}, ip });
  for (const [k, v] of Object.entries(out.headers || {})) res.setHeader(k, v);
  res.statusCode = out.status;
  res.end(out.body);
};
