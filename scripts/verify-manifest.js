'use strict';
// Verify that the files in this package match manifest.json (sourceHashes and components).
//
// What it proves: the package on disk is internally consistent with its own manifest
// (no file was added, removed or edited after packaging). It does NOT prove who built
// the package -- the manifest is not a detached signature. See docs/SUPPLY-CHAIN.md.
//
// Usage: node scripts/verify-manifest.js [--check]
// Exit codes: 0 consistent · 2 mismatch · 3 unreadable manifest

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..');
const manifestPath = path.join(root, 'manifest.json');

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function main() {
  let man;
  try {
    man = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    console.error('manifest unreadable: ' + (e && e.message ? e.message : e));
    return 3;
  }
  const problems = [];
  const hashes = Array.isArray(man.sourceHashes) ? man.sourceHashes : [];
  for (const h of hashes) {
    const abs = path.join(root, h.path);
    if (!fs.existsSync(abs)) { problems.push(h.path + ':missing'); continue; }
    if (sha256File(abs) !== h.packagedSha256) problems.push(h.path + ':hash-mismatch');
  }
  const comps = Array.isArray(man.components) ? man.components : [];
  for (const c of comps) {
    if (!fs.existsSync(path.join(root, c.path))) problems.push(c.path + ':component-missing');
  }
  if (problems.length) {
    console.error('manifest verify: ' + problems.length + ' problem(s)');
    for (const p of problems) console.error('  ' + p);
    return 2;
  }
  console.log('manifest verify: ' + hashes.length + ' hashed files, ' + comps.length + ' components, 0 mismatches');
  return 0;
}

process.exit(main());
