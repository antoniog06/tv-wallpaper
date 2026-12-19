// Where the tester list and sign-in sessions live: Upstash Redis (connected through Vercel's marketplace) in
// production, an in-memory copy for local tests. Only small JSON records; no trading data ever comes here.
'use strict';

function memoryStore() {
  const kv = new Map(), exp = new Map(), sets = new Map();
  const alive = k => { const e = exp.get(k); if (e && e < Date.now()) { kv.delete(k); exp.delete(k); return false; } return kv.has(k); };
  return {
    async get(k) { return alive(k) ? JSON.parse(kv.get(k)) : null; },
    async set(k, v, ttlSec) { kv.set(k, JSON.stringify(v)); if (ttlSec) exp.set(k, Date.now() + ttlSec * 1000); else exp.delete(k); },
    async del(k) { kv.delete(k); exp.delete(k); },
    async incr(k, ttlSec) { const n = (alive(k) ? JSON.parse(kv.get(k)) : 0) + 1; kv.set(k, JSON.stringify(n)); if (n === 1) exp.set(k, Date.now() + ttlSec * 1000); return n; },
    async sadd(k, m) { if (!sets.has(k)) sets.set(k, new Set()); sets.get(k).add(m); },
    async srem(k, m) { if (sets.has(k)) sets.get(k).delete(m); },
    async smembers(k) { return [...(sets.get(k) || [])]; }
  };
}

// Upstash's REST API: one POST per command, ["SET", key, value] etc.
function upstashStore(url, token, fetchFn) {
  const f = fetchFn || fetch;
  const cmd = async (...args) => {
    const r = await f(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    const j = await r.json();
    if (j.error) throw new Error('store: ' + j.error);
    return j.result;
  };
  return {
    async get(k) { const v = await cmd('GET', k); return v == null ? null : JSON.parse(v); },
    async set(k, v, ttlSec) { return ttlSec ? cmd('SET', k, JSON.stringify(v), 'EX', String(ttlSec)) : cmd('SET', k, JSON.stringify(v)); },
    async del(k) { return cmd('DEL', k); },
    async incr(k, ttlSec) { const n = await cmd('INCR', k); if (n === 1) await cmd('EXPIRE', k, String(ttlSec)); return n; },
    async sadd(k, m) { return cmd('SADD', k, m); },
    async srem(k, m) { return cmd('SREM', k, m); },
    async smembers(k) { return (await cmd('SMEMBERS', k)) || []; }
  };
}

function storeFromEnv(env) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL, token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (url && token) return upstashStore(url, token);
  if (env.WICK_DEV === '1') return memoryStore();
  throw new Error('No database connected: add Upstash Redis to this Vercel project.');
}
module.exports = { memoryStore, upstashStore, storeFromEnv };
