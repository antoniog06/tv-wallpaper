// Release build only: signs the Wick script with the private key from the WICK_SIGN_KEY secret, checks the signature
// against the public key built into the app, and writes dist/wick.user.js + dist/wick.user.js.sig for the release.
// No key, or a key that doesn't match the app's public key = the build stops (no unsigned script is ever published).
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
let pem = String(process.env.WICK_SIGN_KEY || '').trim();
if (!pem) { console.error('WICK_SIGN_KEY secret is missing: add it in GitHub → Settings → Secrets and variables → Actions.'); process.exit(1); }
if (/BEGIN PUBLIC KEY/.test(pem)) { console.error('WICK_SIGN_KEY holds the PUBLIC key: it needs the contents of wick-sign-private.pem.'); process.exit(1); }
// pasted without its BEGIN / END lines (or with them on one line): rebuild the PEM around the key text
if (!/-----BEGIN PRIVATE KEY-----\s*\n/.test(pem)) {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  pem = `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
}
let key; try { key = require('crypto').createPrivateKey(pem); } catch (e) { console.error("WICK_SIGN_KEY isn't a readable private key (" + e.message + '). Paste the whole contents of wick-sign-private.pem.'); process.exit(1); }
const src = path.join(__dirname, '..', 'wick.user.js'), dist = path.join(__dirname, '..', 'dist');
const code = fs.readFileSync(src, 'utf8');
const sig = crypto.sign(null, Buffer.from(code, 'utf8'), key).toString('base64');
const { signedOk } = require('../src/script.js');
if (!signedOk(code, sig)) { console.error("The signing key doesn't match the public key in app/src/script.js: refusing to publish."); process.exit(1); }
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, 'wick.user.js'), code);
fs.writeFileSync(path.join(dist, 'wick.user.js.sig'), sig);
console.log('Signed wick.user.js (' + code.length + ' chars)');
