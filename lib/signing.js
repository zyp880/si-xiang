'use strict';
// lib/signing.js — Ed25519 primitives shared by evidence layers and approvals.
//
// One implementation for both call sites: a fingerprint is the sha256 of the SPKI DER, a
// signature covers stableStringify(payload). This module does not decide trust — the
// trusted-signer/trusted-approver lists do that.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

function fingerprint(publicKey) {
  const der = publicKey.export({ type: 'spki', format: 'der' });
  return 'sha256:' + crypto.createHash('sha256').update(der).digest('hex');
}

function signPayload(payload, keyPath) {
  const key = crypto.createPrivateKey(fs.readFileSync(path.resolve(keyPath)));
  const publicKey = crypto.createPublicKey(key);
  const data = Buffer.from(stableStringify(payload), 'utf8');
  const value = crypto.sign(null, data, key);
  return {
    scheme: 'ed25519',
    keyFingerprint: fingerprint(publicKey),
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
    value: value.toString('base64'),
    signedAt: new Date().toISOString(),
  };
}

function verifyPayload(payload, signature) {
  if (!signature || signature.scheme !== 'ed25519' || typeof signature.publicKey !== 'string' || typeof signature.value !== 'string') return false;
  try {
    const publicKey = crypto.createPublicKey(signature.publicKey);
    if (fingerprint(publicKey) !== signature.keyFingerprint) return false;
    return crypto.verify(null, Buffer.from(stableStringify(payload), 'utf8'), publicKey, Buffer.from(signature.value, 'base64'));
  } catch (_) {
    return false;
  }
}

function generateKey(keyPath, opts) {
  opts = opts || {};
  const abs = path.resolve(keyPath);
  if (fs.existsSync(abs) && !opts.force) return { code: 2, message: 'key already exists (use --force to overwrite): ' + abs };
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const pair = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(abs, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), 'utf8');
  fs.writeFileSync(abs + '.pub', pair.publicKey.export({ type: 'spki', format: 'pem' }), 'utf8');
  try { fs.chmodSync(abs, 0o600); } catch (_) { /* Windows */ }
  return { code: 0, path: abs, publicPath: abs + '.pub', fingerprint: fingerprint(pair.publicKey), message: 'key generated: ' + abs + ' (' + fingerprint(pair.publicKey) + ')' };
}

function keyFingerprint(keyPath) {
  const key = crypto.createPrivateKey(fs.readFileSync(path.resolve(keyPath)));
  return fingerprint(crypto.createPublicKey(key));
}

module.exports = { stableStringify, fingerprint, signPayload, verifyPayload, generateKey, keyFingerprint };
