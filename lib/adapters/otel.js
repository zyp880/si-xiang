'use strict';
// lib/adapters/otel.js — reference-only trace/eval adapter.
//
// This is NOT an OpenTelemetry integration: no package is imported, nothing is exported
// over the network, and no decision record is written. It only turns an execution summary
// into a small span object and hands it to an exporter the caller installs. Without an
// exporter the call is an explicit no-op (emitted:false), never a silent success.

const ADAPTER_VERSION = '1.0';

function buildReference(opts = {}) {
  const traceId = typeof opts.traceId === 'string' && opts.traceId.trim() ? opts.traceId.trim() : null;
  const evalId = typeof opts.evalId === 'string' && opts.evalId.trim() ? opts.evalId.trim() : null;
  return { referenceVersion: ADAPTER_VERSION, kind: 'reference', traceId, evalId };
}

function buildSpan(execution, extra = {}) {
  const ex = execution || {};
  return {
    name: 'task-preflight.execution',
    attributes: {
      'si-xiang.task_id': ex.taskId || null,
      'si-xiang.run_id': ex.runId || null,
      'si-xiang.exit_code': ex.exitCode == null ? null : ex.exitCode,
      'si-xiang.trace_id': ex.traceId || null,
      'si-xiang.eval_id': ex.evalId || null,
      'si-xiang.stdout_sha256': ex.stdout && ex.stdout.sha256 ? ex.stdout.sha256 : null,
    },
    startTime: ex.startedAt || null,
    endTime: ex.endedAt || null,
    ...extra,
  };
}

/**
 * Emit a span through a caller-provided exporter.
 * @param {object} execution
 * @param {{exporter?: {export:function}}} opts
 * @returns {{emitted:boolean, span:object, reason?:string}}
 */
function emitSpan(execution, opts = {}) {
  const span = buildSpan(execution, opts.extra || {});
  const exporter = opts.exporter;
  if (!exporter || typeof exporter.export !== 'function') {
    return { emitted: false, span, reason: 'no exporter supplied (reference-only adapter)' };
  }
  exporter.export(span);
  return { emitted: true, span };
}

module.exports = { ADAPTER_VERSION, buildReference, buildSpan, emitSpan };
