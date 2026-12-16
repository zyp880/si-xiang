'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.resolve(__dirname, '..');
const manifestPath = path.join(root, 'manifest.json');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const old = new Map((m.sourceHashes || []).map((h) => [h.path, h]));
const paths = new Set(m.components.map((c) => c.path));
for (const f of ['LICENSE', 'package.json', 'README.md', 'README.zh.md', 'SKILL.md', 'SKILL.zh.md', 'vocab.json']) paths.add(f);

const hashes = [];
for (const rel of Array.from(paths).sort()) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) {
    console.warn('missing component:', rel);
    continue;
  }
  const sha = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
  const prev = old.get(rel);
  const sourcePath = prev ? prev.sourcePath : rel;
  const sourceSha = prev && prev.sourcePath !== rel ? prev.sourceSha256 : sha;
  const entry = {
    path: rel,
    sourcePath,
    sourceSha256: sourceSha,
    packagedSha256: sha,
  };
  if (prev && prev.transform) entry.transform = prev.transform;
  else entry.transform = 'none';
  hashes.push(entry);
}
m.sourceHashes = hashes;
m.version = pkg.version;
fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2) + '\n', 'utf8');
console.log('sealed', hashes.length, 'files; version', pkg.version);
