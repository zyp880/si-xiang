'use strict';
// T-P1-S2-04：归档保留与清理（S2-4）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Evi = require('../lib/evidence.js');
const H = require('./p0-helpers.js');

function writeExecution(root, id, n) {
  return Evi.writeLatest(root, id, 'execution', H.execution(root, id, { runId: 'run-' + id + '-' + n }), { retention: 2 });
}

test('T-P1-S2-04-a 同 kind 超限裁剪最旧归档', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'r-1');
    for (let i = 0; i < 5; i++) writeExecution(root, 'r-1', i);
    const files = Evi.archiveFiles(root, 'r-1', 'execution');
    assert.equal(files.length, 2, files.map((f) => f.name).join(','));
    assert.equal(fs.existsSync(path.join(Evi.evidenceDir(root, 'r-1'), 'execution.json')), true);
  } finally { H.clean(root); }
});

test('T-P1-S2-04-b delivery 引用的归档不被 prune', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'r-2');
    writeExecution(root, 'r-2', 1);
    writeExecution(root, 'r-2', 2);
    const archives = Evi.archiveFiles(root, 'r-2', 'execution');
    const protectedName = archives[0].name;
    const dir = Evi.evidenceDir(root, 'r-2');
    fs.writeFileSync(path.join(dir, 'delivery-test.json'), JSON.stringify({ execution: { path: 'execution/' + protectedName } }, null, 2));
    const r = Evi.pruneEvidence(root, 'r-2', { keep: 1 });
    assert.equal(r.code, 0);
    assert.equal(fs.existsSync(path.join(dir, protectedName)), true, 'protected archive must survive');
  } finally { H.clean(root); }
});

test('T-P1-S2-04-b2 自动裁剪同样保护 delivery 引用的归档', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'r-4');
    writeExecution(root, 'r-4', 1);
    writeExecution(root, 'r-4', 2);
    const dir = Evi.evidenceDir(root, 'r-4');
    const archives = Evi.archiveFiles(root, 'r-4', 'execution');
    const protectedName = archives[0].name;
    fs.writeFileSync(path.join(dir, 'delivery-test.json'), JSON.stringify({ execution: { path: 'x/' + protectedName } }, null, 2));
    // 写入触发自动裁剪（retention=1）；保护集必须仍然存活
    Evi.writeLatest(root, 'r-4', 'execution', H.execution(root, 'r-4', { runId: 'e-last' }), { retention: 1 });
    assert.equal(fs.existsSync(path.join(dir, protectedName)), true, 'automatic prune must respect delivery references');
  } finally { H.clean(root); }
});

test('T-P1-S2-04-c dry-run 只列不删', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'r-3');
    for (let i = 0; i < 4; i++) writeExecution(root, 'r-3', i);
    const before = Evi.archiveFiles(root, 'r-3', 'execution').length;
    const r = Evi.pruneEvidence(root, 'r-3', { keep: 1, dryRun: true });
    assert.ok(r.removed.length >= 1);
    assert.equal(Evi.archiveFiles(root, 'r-3', 'execution').length, before);
  } finally { H.clean(root); }
});
