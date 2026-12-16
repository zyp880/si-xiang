'use strict';
// T-P1-04：trace/eval 引用适配器（SP-P1-04）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const A = require('../lib/adapters/otel.js');
const H = require('./p0-helpers.js');

test('T-P1-04-a buildReference 只产出引用', () => {
  const r = A.buildReference({ traceId: 't-1', evalId: 'e-1' });
  assert.deepEqual(r, { referenceVersion: '1.0', kind: 'reference', traceId: 't-1', evalId: 'e-1' });
});

test('T-P1-04-b 无 exporter 是显式 no-op', () => {
  const r = A.emitSpan({ taskId: 'x', runId: 'r', exitCode: 0 });
  assert.equal(r.emitted, false);
  assert.match(r.reason, /exporter/);
  assert.equal(r.span.attributes['si-xiang.task_id'], 'x');
});

test('T-P1-04-c 注入 exporter 才导出 span', () => {
  const seen = [];
  const r = A.emitSpan({ taskId: 'x', runId: 'r', exitCode: 2, stdout: { sha256: 'sha256:' + 'a'.repeat(64) } }, { exporter: { export: (s) => seen.push(s) } });
  assert.equal(r.emitted, true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].attributes['si-xiang.exit_code'], 2);
});

test('T-P1-04-d 适配器不写 decision record / 不碰仓库', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'ad-1');
    const before = JSON.stringify(fs.readdirSync(root).sort());
    A.emitSpan({ taskId: 'ad-1' }, { exporter: { export() {} } });
    assert.equal(JSON.stringify(fs.readdirSync(root).sort()), before);
  } finally { H.clean(root); }
});
