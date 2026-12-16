'use strict';
// T-P0-04：签名信任 fail-closed（S1-1 / D-D）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('../lib/external.js');
const Evi = require('../lib/evidence.js');
const H = require('./p0-helpers.js');

function signedChain(root, id) {
  H.prepare(root, id);
  const key = path.join(root, 'k.pem');
  Evi.generateKey(key);
  Evi.captureExecution(root, id, {});
  H.artifacts(root, id);
  const so = Evi.createSignoff(root, id, { by: 'alice', keyPath: key });
  assert.equal(so.code, 0, so.message);
  assert.equal(Evi.buildBundle(root, id).code, 0);
  return { key, fp: so.signoff.signature.keyFingerprint };
}

test('T-P0-04-a 自签 + require-signature + 无 trusted ⇒ exit 2', () => {
  const root = H.tmpRoot();
  try {
    signedChain(root, 's-a');
    const r = Evi.verifyBundle(root, 's-a', { requireSignature: true });
    assert.equal(r.code, 2, JSON.stringify(r.errors));
    assert.ok(r.errors.some((e) => /trusted-signers/i.test(e)), JSON.stringify(r.errors));
  } finally { H.clean(root); }
});

test('T-P0-04-b 可信清单匹配 ⇒ exit 0', () => {
  const root = H.tmpRoot();
  try {
    const { fp } = signedChain(root, 's-b');
    const trusted = path.join(root, 'trusted.json');
    fs.writeFileSync(trusted, JSON.stringify({ [fp]: { name: 'alice' } }), 'utf8');
    const r = Evi.verifyBundle(root, 's-b', { trustedSigners: trusted, requireSignature: true });
    assert.equal(r.code, 0, JSON.stringify(r.errors));
  } finally { H.clean(root); }
});

test('T-P0-04-b2 可信清单 name 为空 ⇒ 拒绝（不能靠空名通过）', () => {
  const root = H.tmpRoot();
  try {
    const { fp } = signedChain(root, 's-b2');
    const trusted = path.join(root, 'trusted.json');
    fs.writeFileSync(trusted, JSON.stringify({ [fp]: { name: '' } }), 'utf8');
    const r = Evi.verifyBundle(root, 's-b2', { trustedSigners: trusted, requireSignature: true });
    assert.equal(r.code, 2, JSON.stringify(r.errors));
  } finally { H.clean(root); }
});

test('T-P0-04-c 未签名 bundle 默认拒绝；--allow-untrusted 放行并标注', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 's-c');
    Evi.captureExecution(root, 's-c', {});
    H.artifacts(root, 's-c');
    assert.equal(Evi.createSignoff(root, 's-c', { by: 'alice' }).code, 0);
    assert.equal(Evi.buildBundle(root, 's-c').code, 0);
    const strict = Evi.verifyBundle(root, 's-c', {});
    assert.equal(strict.code, 2, JSON.stringify(strict.errors));
    assert.ok(strict.errors.some((e) => /unsigned/i.test(e)), JSON.stringify(strict.errors));
    const escaped = Evi.verifyBundle(root, 's-c', { allowUntrusted: true });
    assert.equal(escaped.code, 0, JSON.stringify(escaped.errors));
    assert.ok(escaped.warnings.some((w) => /allow-untrusted/i.test(w)), JSON.stringify(escaped.warnings));
  } finally { H.clean(root); }
});

test('T-P0-04-d require-signature + allow-untrusted 但无可信清单 ⇒ 明确标注放行', () => {
  const root = H.tmpRoot();
  try {
    signedChain(root, 's-d');
    const r = Evi.verifyBundle(root, 's-d', { requireSignature: true, allowUntrusted: true });
    assert.equal(r.code, 0, JSON.stringify(r.errors));
    assert.ok(r.warnings.some((w) => /trust/i.test(w)), JSON.stringify(r.warnings));
  } finally { H.clean(root); }
});
