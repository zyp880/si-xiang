'use strict';
// lib/policy.js — externalised policy with fail-closed validation.
//
// A policy may only tighten the built-in truth table, never relax it:
//   tier approvals must be >= the built-in value; dirty must stay "fail-closed".
// Unknown keys are rejected (a typo must not silently fall back to a default).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const POLICY_VERSION = '1.0';
const DEFAULT_PATH = path.join(__dirname, '..', 'policy.json');
const TIERS = ['A0', 'A1', 'A2', 'A3'];
const TOP_KEYS = new Set(['policyVersion', 'tiers', 'dirty', 'retention']);
const TIER_KEYS = new Set(['approvals', 'notify']);

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

function hashPolicy(policy) {
  return 'sha256:' + crypto.createHash('sha256').update(stableStringify(policy), 'utf8').digest('hex');
}

function defaultPolicy() {
  return JSON.parse(fs.readFileSync(DEFAULT_PATH, 'utf8'));
}

function validatePolicy(policy) {
  const errors = [];
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) return ['policy must be an object'];
  for (const k of Object.keys(policy)) if (!TOP_KEYS.has(k)) errors.push('unknown policy key: ' + k);
  if (policy.policyVersion !== POLICY_VERSION) errors.push('policyVersion must be ' + POLICY_VERSION);
  const base = defaultPolicy();
  if (!policy.tiers || typeof policy.tiers !== 'object' || Array.isArray(policy.tiers)) {
    errors.push('tiers must be an object');
  } else {
    for (const k of Object.keys(policy.tiers)) if (!TIERS.includes(k)) errors.push('unknown tier: ' + k);
    for (const tier of TIERS) {
      const t = policy.tiers[tier];
      if (!t || typeof t !== 'object' || Array.isArray(t)) { errors.push('tiers.' + tier + ' is missing'); continue; }
      for (const k of Object.keys(t)) if (!TIER_KEYS.has(k)) errors.push('unknown tiers.' + tier + ' key: ' + k);
      if (!Number.isInteger(t.approvals) || t.approvals < 0 || t.approvals > 2) errors.push('tiers.' + tier + '.approvals must be an integer 0..2');
      else if (t.approvals < base.tiers[tier].approvals) errors.push('tiers.' + tier + '.approvals would be weaker than the built-in policy (' + t.approvals + ' < ' + base.tiers[tier].approvals + ')');
      if (typeof t.notify !== 'boolean') errors.push('tiers.' + tier + '.notify must be a boolean');
      else if (t.notify === false && base.tiers[tier].notify === true) errors.push('tiers.' + tier + '.notify would be weaker than the built-in policy (true -> false)');
    }
  }
  if (policy.dirty !== 'fail-closed') errors.push('dirty must stay "fail-closed" (relaxing it is not allowed)');
  if (!Number.isInteger(policy.retention) || policy.retention < 1 || policy.retention > 1000) errors.push('retention must be an integer 1..1000');
  return errors;
}

/**
 * Load a policy file (or the built-in policy when file is null).
 * @returns {{code:number, policy:object|null, hash:string|null, errors:string[], path:string|null}}
 */
function loadPolicy(file) {
  let policy;
  try {
    policy = file ? JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) : defaultPolicy();
  } catch (err) {
    return { code: 2, policy: null, hash: null, errors: ['cannot read policy: ' + err.message], path: file || null };
  }
  const errors = validatePolicy(policy);
  if (errors.length) return { code: 2, policy: null, hash: null, errors, path: file || null };
  return { code: 0, policy, hash: hashPolicy(policy), errors: [], path: file || null };
}

function tierApprovals(policy, tier) {
  const p = policy || defaultPolicy();
  return p.tiers && p.tiers[tier] ? p.tiers[tier].approvals : 0;
}

function tierNotify(policy, tier) {
  const p = policy || defaultPolicy();
  return !!(p.tiers && p.tiers[tier] && p.tiers[tier].notify);
}

/** Policy is valid only if it is at least as strict as the built-in table. */
function assertNotWeaker(policy) { return validatePolicy(policy); }

module.exports = {
  POLICY_VERSION, TIERS, defaultPolicy, validatePolicy, loadPolicy,
  tierApprovals, tierNotify, assertNotWeaker, hashPolicy, stableStringify,
};
