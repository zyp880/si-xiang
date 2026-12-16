'use strict';
// Run the node:test suite without pipe-based child capture. DSH's Windows sandbox denies
// piped stdio for child processes; --test-isolation=none keeps the tests in one process,
// and stdio: 'inherit' avoids the pipe entirely.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const testDir = path.join(__dirname, '..', 'test');
const files = fs.readdirSync(testDir).filter((f) => f.endsWith('.test.js')).map((f) => path.join(testDir, f));
const args = ['--test'];
if (process.allowedNodeEnvironmentFlags && process.allowedNodeEnvironmentFlags.has('--test-isolation')) {
  args.push('--test-isolation=none');
}
args.push(...files);

const r = spawnSync(process.execPath, args, { stdio: 'inherit', windowsHide: true });
if (r.error) {
  process.stderr.write('test runner failed: ' + r.error.message + '\n');
  process.exit(1);
}
process.exit(r.status == null ? 1 : r.status);
