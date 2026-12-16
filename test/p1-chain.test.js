'use strict';
// T-P1-02 / T-P1-S1-08：四层证据链与链尖（S1-8 / SP-P1-02）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('../lib/external.js');
const Evi = require('../lib/evidence.js');
const H = require('./p0-helpers.js');

function full(root, id) {
  H.prepare(root, id);
  const rec = E.readRecord(root, id);
  const ex = H.execution(root, id);
  const ar = H.artifacts(root, id);
  const so = H.signoff(root, id, { decisionHash: rec.contentHash, executionHash: ex.contentHash, artifactManifestHash: ar.contentHash });
  return { rec, ex, ar, so };
}

test('T-P1-02-a 四层链的 sequence/previous 逐层一致', () => {
  const root = H.tmpRoot();
  try {
    const { rec, ex, ar, so } = full(root, 'c-a');
    assert.equal(ex.layerChain.sequence, 1);
    assert.equal(ex.layerChain.previous, rec.contentHash);
    assert.equal(ar.layerChain.sequence, 2);
    assert.equal(ar.layerChain.previous, ex.layerChain.layerTip);
    assert.equal(so.layerChain.sequence, 3);
    assert.equal(so.layerChain.previous, ar.layerChain.layerTip);
  } finally { H.clean(root); }
});

test('T-P1-02-b createSignoff 拒绝断链（整体替换 execution 后重算自己的哈希）', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'c-b');
    H.execution(root, 'c-b');
    H.artifacts(root, 'c-b');
    const exPath = path.join(Evi.evidenceDir(root, 'c-b'), 'execution.json');
    const ex = JSON.parse(fs.readFileSync(exPath, 'utf8'));
    ex.command = 'echo replaced';
    delete ex.contentHash;
    delete ex.layerChain;
    ex.contentHash = Evi.hashOf(ex, ['contentHash', 'layerChain']);
    ex.layerChain = { sequence: 1, kind: 'execution', previous: E.readRecord(root, 'c-b').contentHash, layerTip: 'sha256:' + '0'.repeat(64) };
    fs.writeFileSync(exPath, JSON.stringify(ex, null, 2));
    const r = Evi.createSignoff(root, 'c-b', { by: 'reviewer' });
    assert.equal(r.code, 2, r.message);
    assert.match(r.message, /chain/i);
  } finally { H.clean(root); }
});

test('T-P1-02-c chainTip 进入 signoff 与 delivery 且一致', () => {
  const root = H.tmpRoot();
  try {
    full(root, 'c-c');
    const so = Evi.readLatest(root, 'c-c', 'signoff').obj;
    const bundle = Evi.buildBundle(root, 'c-c');
    assert.equal(bundle.code, 0, bundle.message);
    assert.equal(bundle.bundle.chainTip, so.layerChain.layerTip);
    const verify = Evi.verifyBundle(root, 'c-c', { allowUntrusted: true });
    assert.equal(verify.code, 0, verify.errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-02-d 篡改 artifacts 文件 ⇒ 验包 2', () => {
  const root = H.tmpRoot();
  try {
    full(root, 'c-d');
    assert.equal(Evi.buildBundle(root, 'c-d').code, 0);
    fs.writeFileSync(path.join(root, 'dist', 'app.txt'), 'tampered\n');
    const verify = Evi.verifyBundle(root, 'c-d', { allowUntrusted: true });
    assert.equal(verify.code, 2);
    assert.ok(verify.errors.some((e) => /artifact hash mismatch|contentHash/.test(e)), verify.errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-02-e 逐层签名：写入即签，验包逐层验签', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'c-e');
    const key = path.join(root, 'k.pem');
    const gen = Evi.generateKey(key);
    assert.equal(gen.code, 0, gen.message);
    const ex = Evi.captureExecution(root, 'c-e', { chainKey: key });
    assert.equal(ex.code, 0, ex.message);
    assert.ok(ex.execution.layerChain.signature, 'execution layer must be signed');
    const ar = Evi.captureArtifacts(root, 'c-e', { paths: ['dist'], chainKey: key });
    assert.equal(ar.code, 0, ar.message);
    assert.ok(ar.artifacts.layerChain.signature);
    const so = Evi.createSignoff(root, 'c-e', { by: 'reviewer', chainKey: key });
    assert.equal(so.code, 0, so.message);
    assert.ok(so.signoff.layerChain.signature);
    assert.equal(Evi.buildBundle(root, 'c-e').code, 0);
    const verify = Evi.verifyBundle(root, 'c-e', { allowUntrusted: true });
    assert.equal(verify.code, 0, verify.errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-02-f 篡改逐层签名 ⇒ 验包 2', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'c-f');
    const key = path.join(root, 'k2.pem');
    Evi.generateKey(key);
    Evi.captureExecution(root, 'c-f', { chainKey: key });
    Evi.captureArtifacts(root, 'c-f', { paths: ['dist'], chainKey: key });
    Evi.createSignoff(root, 'c-f', { by: 'reviewer', chainKey: key });
    Evi.buildBundle(root, 'c-f');
    const soPath = path.join(Evi.evidenceDir(root, 'c-f'), 'signoff.json');
    const so = JSON.parse(fs.readFileSync(soPath, 'utf8'));
    so.layerChain.signature.value = Buffer.from('bad').toString('base64');
    fs.writeFileSync(soPath, JSON.stringify(so, null, 2));
    const verify = Evi.verifyBundle(root, 'c-f', { allowUntrusted: true });
    assert.equal(verify.code, 2);
    assert.ok(verify.errors.some((e) => /layer signature/i.test(e)), verify.errors.join('|'));
  } finally { H.clean(root); }
});
