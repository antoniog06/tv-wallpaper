// The Wick script that runs inside TradingView. The app ships with a copy and fetches newer ones from the latest
// GitHub release. A downloaded script is only used if it carries a valid signature from Wick's release build
// (Ed25519, key held only in the build's secrets): someone who got into the GitHub account or the download path
// can't get their code into your trading session. The copy inside the installer is trusted as installed.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REL = 'https://github.com/antoniog06/tv-wallpaper/releases/latest/download/';
// Public half of the release signing key. Only the release build has the private half.
const PUBLIC_KEY = process.env.WICK_TEST_PUBKEY || `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA1GYbr60jpvIH9ypOupm0aQlaRqFarQ34lq9MzAxsNLQ=
-----END PUBLIC KEY-----`;
const verOf = code => { const m = /@version\s+([\d.]+)/.exec(code || ''); return m ? m[1] : '0'; };
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 4; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
function signedOk(code, sigB64) {
  try {
    if (!code || !sigB64) return false;
    return crypto.verify(null, Buffer.from(code, 'utf8'), crypto.createPublicKey(PUBLIC_KEY), Buffer.from(String(sigB64).trim(), 'base64'));
  } catch (e) { return false; }
}

function scriptManager({ bundled, cacheFile, fetch, log, base }) {
  const url = base || REL;
  let code = '';
  const load = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
  const a = load(bundled), b = load(cacheFile), bSig = load(cacheFile + '.sig');
  // a downloaded copy is used again only if its signature still checks out (an older unsigned one is dropped)
  const bOk = b && signedOk(b, bSig);
  if (b && !bOk) log('saved script copy has no valid signature: using the one that came with the app');
  code = bOk && newer(verOf(b), verOf(a)) ? b : a;
  async function update() {
    try {
      const get = async name => { const r = await fetch(url + name + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error(name + ' HTTP ' + r.status); return r.text(); };
      const [next, sig] = await Promise.all([get('wick.user.js'), get('wick.user.js.sig')]);
      if (!/==UserScript==/.test(next) || !newer(verOf(next), verOf(code))) return false;
      if (!signedOk(next, sig)) { log(`script ${verOf(next)} refused: its signature doesn't match Wick's release key`); return false; }
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile + '.sig', String(sig).trim());
      fs.writeFileSync(cacheFile, next);
      code = next; log('script updated to ' + verOf(next) + ' (signature checked)');
      return true;
    } catch (e) { log('script update check failed: ' + e.message); return false; }
  }
  return { code: () => code, version: () => verOf(code), update };
}
module.exports = { scriptManager, verOf, signedOk };
