'use strict';
// lib/reconcile.js — declared vs measured: does what actually happened match what
// the record said would count as done? Reads the record and the evidence layers
// (execution / artifacts / signoff / delivery) and returns one of three verdicts:
//
//   aligned     every agreed check passed (exit 0)
//   drifted     something agreed to be true is not true (exit 2) — judge again, not "done"
//   unmeasured  evidence is missing; missing is not passing (exit 2)
//
// Nothing is written. The record schema is unchanged.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('./external.js');

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function readEvidence(root, taskId, kind) {
  const p = path.join(root, '.task-preflight', 'evidence', taskId, kind + '.json');
  if (!fs.existsSync(p)) return null;
  try { return E.readJson(p); } catch (_) { return null; }
}

function needApprovals(record) {
  return record.approval === 'dual' ? 2 : record.approval === 'single' ? 1 : 0;
}

/**
 * Compare a record's declaration against the evidence actually on disk.
 * @param {string} root working directory holding .task-preflight
 * @param {string} taskId
 * @returns {{code:number, taskId:string, verdict:string|null, error?:string, declared?:object, rows?:Array, info?:Array}}
 */
function reconcileRecord(root, taskId) {
  let record;
  try { record = E.readRecord(root, taskId); } catch (err) { return { code: 2, taskId, verdict: null, error: 'cannot read record: ' + err.message }; }
  if (!record) return { code: 2, taskId, verdict: null, error: 'no record for "' + taskId + '"' };
  if (!E.verifyRecordHash(record)) {
    return { code: 2, taskId, verdict: null, error: 'record contentHash mismatch (record was edited outside the tool)' };
  }

  const execution = readEvidence(root, taskId, 'execution');
  const artifacts = readEvidence(root, taskId, 'artifacts');
  const signoff = readEvidence(root, taskId, 'signoff');
  const delivery = readEvidence(root, taskId, 'delivery');

  const cmd = (record.verification && record.verification.command) || '';
  const artifactPath = (record.verification && record.verification.artifact) || '';
  const need = needApprovals(record);
  const approved = (Array.isArray(record.approvals) ? record.approvals : []).map((a) => a && a.by).filter(Boolean);

  const rows = [];
  if (record.status === 'rejected') {
    rows.push({ tag: 'fail', key: 'rejected' });
  }
  if (need === 0) {
    rows.push({ tag: 'ok', key: 'approval', need, got: 0, approvers: [] });
  } else {
    const got = E.distinctApprovers(record);
    rows.push({
      tag: got >= need ? 'ok' : 'fail',
      key: 'approval',
      need,
      got,
      approvers: approved,
      pending: record.status === 'pending_approval',
    });
  }

  if (!execution) {
    rows.push({ tag: 'todo', key: 'execution' });
  } else if (execution.command !== cmd) {
    rows.push({ tag: 'fail', key: 'execution', mismatch: true, actualCommand: execution.command });
  } else if (execution.exitCode === 0) {
    rows.push({ tag: 'ok', key: 'execution', startedAt: execution.startedAt, durationMs: execution.durationMs });
  } else {
    rows.push({ tag: 'fail', key: 'execution', exitCode: execution.exitCode, startedAt: execution.startedAt });
  }

  if (!artifactPath) {
    rows.push({ tag: 'todo', key: 'artifact', undeclared: true });
  } else if (!artifacts) {
    rows.push({ tag: 'todo', key: 'artifact', path: artifactPath });
  } else {
    const entry = (artifacts.files || []).find((f) => f && f.path === artifactPath);
    if (!entry) {
      rows.push({ tag: 'fail', key: 'artifact', missingFromList: true, path: artifactPath });
    } else {
      const abs = path.join(root, artifactPath);
      if (!fs.existsSync(abs)) {
        rows.push({ tag: 'fail', key: 'artifact', missingFile: true, path: artifactPath });
      } else {
        const nowSha = sha256File(abs);
        const recorded = String(entry.sha256 || '').replace(/^sha256:/, '');
        if (nowSha !== recorded) {
          rows.push({ tag: 'fail', key: 'artifact', changed: true, path: artifactPath });
        } else {
          rows.push({ tag: 'ok', key: 'artifact', path: artifactPath, sha: nowSha });
        }
      }
    }
  }

  const info = [];
  info.push(signoff
    ? { key: 'signoff', by: signoff.by || '?', role: signoff.role || '?', signed: !!signoff.signature }
    : { key: 'signoff' });
  if (delivery) info.push({ key: 'delivery', bundleHash: String(delivery.bundleHash || '') });

  const hasFail = rows.some((r) => r.tag === 'fail');
  const hasTodo = rows.some((r) => r.tag === 'todo');
  const verdict = hasFail ? 'drifted' : hasTodo ? 'unmeasured' : 'aligned';
  const code = verdict === 'aligned' ? 0 : 2;
  return { code, taskId, verdict, declared: { command: cmd, artifact: artifactPath, need }, rows, info };
}

const TEXT = {
  zh: {
    head: '对账：',
    declaredHead: '── 当初说好的（声明）',
    declaredDone: (cmd) => '  怎么算做完：运行 ' + cmd + '，退出码为 0',
    declaredArtifact: (p) => '  交付文件：' + (p || '（没写）'),
    declaredApproval: (need) => '  需要谁批准：' + (need === 0 ? '不需要别人批准' : '需要 ' + need + ' 个人批准'),
    measuredHead: '── 实际发生的（实测）',
    okMark: '✅ ', failMark: '❌ ', todoMark: '⏳ ', infoMark: '➖ ',
    approvalOkNone: () => '不需要别人批准',
    approvalOk: (r) => '有人批准了：' + r.approvers.join('、') + '（需要 ' + r.need + ' 人）',
    approvalFail: (r) => '还缺批准：已有 ' + r.got + ' 人，需要 ' + r.need + ' 人' + (r.pending ? '（状态：待批准）' : ''),
    rejected: () => '这条记录已被驳回——不能执行，也不能当完成',
    execTodo: (id) => '验证命令还没跑——没有执行证据（先跑 --exec ' + id + '）',
    execMismatch: (r) => '跑的命令和当初说好的不一致：实际是 ' + r.actualCommand,
    execOk: (r) => '验证命令跑过，退出码 0（' + r.startedAt + '，用时 ' + r.durationMs + 'ms）',
    execFail: (r) => '验证命令跑过但没通过：退出码 ' + r.exitCode + '（' + r.startedAt + '）',
    artifactUndeclared: () => '没声明交付文件',
    artifactTodo: (id) => '交付文件还没采集——没有产物证据（先跑 --artifacts ' + id + '）',
    artifactNotListed: (p) => '交付文件不在产物清单里：' + p,
    artifactMissing: (p) => '交付文件现在不在了：' + p,
    artifactChanged: (p) => '交付文件采集之后被改过（hash 变了）：' + p,
    artifactOk: (r) => '交付文件在，内容没变：' + r.path + '（sha256 ' + r.sha.slice(0, 12) + '…）',
    signoffNone: () => '签收：还没有人签收（这一步可选）',
    signoff: (r) => '签收：' + r.by + '（' + r.role + '，' + (r.signed ? '已签名' : '未签名') + '）',
    delivery: (r) => '交付包已打包：bundleHash ' + r.bundleHash.slice(0, 30) + '…',
    verdict: { aligned: '对得上', drifted: '对不上', unmeasured: '还没测' },
    tail: {
      aligned: '当初说好要验的都验了，而且都过了。',
      drifted: '有说好要过的项没过/对不上——按约定应当重新判定，不能当完成。',
      unmeasured: '没测的不能算通过——补齐实测证据后再对一次账。',
    },
  },
  en: {
    head: 'Reconcile: ',
    declaredHead: '── What was agreed (declared)',
    declaredDone: (cmd) => '  done means: run ' + cmd + ' — exit code 0',
    declaredArtifact: (p) => '  deliverable: ' + (p || '(not stated)'),
    declaredApproval: (need) => '  approval needed: ' + (need === 0 ? 'nobody else needs to approve' : need + (need === 1 ? ' person' : ' people') + ' must approve'),
    measuredHead: '── What actually happened (measured)',
    okMark: '[ok] ', failMark: '[fail] ', todoMark: '[todo] ', infoMark: '[info] ',
    approvalOkNone: () => 'nobody else needs to approve',
    approvalOk: (r) => 'approved by ' + r.approvers.join(', ') + ' (need ' + r.need + ')',
    approvalFail: (r) => 'still missing approval: ' + r.got + ' of ' + r.need + ' so far' + (r.pending ? ' (status: pending approval)' : ''),
    rejected: () => 'this record was rejected — it must not be executed or called done',
    execTodo: (id) => 'the verification command has not run yet — no execution evidence (run --exec ' + id + ' first)',
    execMismatch: (r) => 'the command that ran is not the one agreed: it was ' + r.actualCommand,
    execOk: (r) => 'the verification command ran and exited 0 (' + r.startedAt + ', ' + r.durationMs + ' ms)',
    execFail: (r) => 'the verification command ran but failed: exit code ' + r.exitCode + ' (' + r.startedAt + ')',
    artifactUndeclared: () => 'no deliverable declared',
    artifactTodo: (id) => 'the deliverable has not been captured yet — no artifact evidence (run --artifacts ' + id + ' first)',
    artifactNotListed: (p) => 'the deliverable is not in the artifact list: ' + p,
    artifactMissing: (p) => 'the deliverable file is missing now: ' + p,
    artifactChanged: (p) => 'the deliverable changed after it was captured (hash differs): ' + p,
    artifactOk: (r) => 'the deliverable is present and unchanged: ' + r.path + ' (sha256 ' + r.sha.slice(0, 12) + '…)',
    signoffNone: () => 'signoff: nobody has signed off yet (this step is optional)',
    signoff: (r) => 'signoff: ' + r.by + ' (' + r.role + ', ' + (r.signed ? 'signed' : 'unsigned') + ')',
    delivery: (r) => 'delivery bundle built: bundleHash ' + r.bundleHash.slice(0, 30) + '…',
    verdict: { aligned: 'aligned', drifted: 'drifted', unmeasured: 'unmeasured' },
    tail: {
      aligned: 'everything agreed to be checked was checked, and it all passed.',
      drifted: 'something agreed to be true is not true — by your own rule this must be judged again and cannot be called done.',
      unmeasured: 'unmeasured is not passed — gather the real evidence and reconcile again.',
    },
  },
};

function rowText(t, r, taskId) {
  if (r.key === 'rejected') return t.rejected(r);
  if (r.key === 'approval') {
    if (r.need === 0) return t.approvalOkNone(r);
    return r.tag === 'ok' ? t.approvalOk(r) : t.approvalFail(r);
  }
  if (r.key === 'execution') {
    if (r.tag === 'todo') return t.execTodo(taskId);
    if (r.mismatch) return t.execMismatch(r);
    return r.tag === 'ok' ? t.execOk(r) : t.execFail(r);
  }
  if (r.key === 'artifact') {
    if (r.undeclared) return t.artifactUndeclared(r);
    if (r.tag === 'todo') return t.artifactTodo(taskId);
    if (r.missingFromList) return t.artifactNotListed(r.path);
    if (r.missingFile) return t.artifactMissing(r.path);
    if (r.changed) return t.artifactChanged(r.path);
    return t.artifactOk(r);
  }
  return '';
}

/**
 * Render a reconcile result as plain-language text.
 * @param {object} res result of reconcileRecord
 * @param {{lang?: 'en'|'zh'}} [opts]
 */
function renderReconcile(res, opts = {}) {
  const lang = opts.lang === 'zh' ? 'zh' : 'en';
  const t = TEXT[lang];
  const d = res.declared || {};
  const out = [];
  out.push(t.head + res.taskId);
  out.push(t.declaredHead);
  out.push(t.declaredDone(d.command || ''));
  out.push(t.declaredArtifact(d.artifact));
  out.push(t.declaredApproval(d.need || 0));
  out.push(t.measuredHead);
  for (const r of res.rows || []) {
    const mark = r.tag === 'ok' ? t.okMark : r.tag === 'fail' ? t.failMark : t.todoMark;
    out.push('  ' + mark + rowText(t, r, res.taskId));
  }
  for (const i of res.info || []) {
    if (i.key === 'signoff') out.push('  ' + t.infoMark + (i.by ? t.signoff(i) : t.signoffNone(i)));
    else if (i.key === 'delivery') out.push('  ' + t.infoMark + t.delivery(i));
  }
  out.push('── ' + (lang === 'zh' ? '结论：' : 'Verdict: ') + t.verdict[res.verdict] + (lang === 'zh' ? '（' + res.verdict + '）' : ''));
  out.push('  ' + t.tail[res.verdict]);
  return out.join('\n') + '\n';
}

module.exports = { reconcileRecord, renderReconcile, needApprovals, readEvidence };
