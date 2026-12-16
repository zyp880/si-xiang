'use strict';
// 干净环境安装探针（· SP-P0-01）
//
// 【它治什么】"包内 40/40 哈希匹配"只证明包自洽；它不证明**把包复制到别处**还能跑。
//   本探针把已构建的包复制到临时目录，按用户真实形态跑三件：
//     ① --help                     → exit 0（入口可执行）
//     ② --delegate ... --dry-run   → exit 0（包内运行时可达，不落盘）
//     ③ 真 delegate + --check      → 0（干净工作区里写读闭环成立）
//   另加一条**负控制**：空受判面 --check → exit 2 + "no decision record found"
//   （空受判面不是"通过"；工具必须如实报失败 —— 否则"三探针绿"就是自欺）。
//
// 用法：node open/si-xiang/test/clean-env-probe.js [--pack <包目录>]
// 退出码：0 全部符合预期 · 2 任一探针不符 · 3 复制/IO 失败

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
// 包目录由仓根推出来（不写死含中文的绝对路径 —— 公开产品源码的零术语判据会扫到）。
const DEFAULT_PACK = path.resolve(ROOT, '..', 'lingjing-open', 'skills-pack', 'si-xiang');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function run(bin, args, cwd) {
  return spawnSync(process.execPath, [bin, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 120000,
    windowsHide: true,
  });
}

function main() {
  const pack = path.resolve(arg('--pack') || DEFAULT_PACK);
  if (!fs.existsSync(path.join(pack, 'bin', 'preflight.js'))) {
    console.error('❌ 包不存在或不完整：' + pack + '（先 node scripts/open-pack.js --build-skill si-xiang）');
    return 3;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'si-xiang-clean-'));
  const installed = path.join(tmp, 'skill');
  const work = path.join(tmp, 'work');
  const empty = path.join(tmp, 'empty');
  const results = [];
  try {
    fs.cpSync(pack, installed, { recursive: true });
    fs.mkdirSync(work, { recursive: true });
    fs.mkdirSync(empty, { recursive: true });
    const bin = path.join(installed, 'bin', 'preflight.js');

    const help = run(bin, ['--help'], work);
    results.push({
      name: 'P1 --help',
      ok: help.status === 0 && /Usage:/.test(help.stdout),
      detail: 'exit=' + help.status,
    });

    const dry = run(bin, ['--delegate', path.join(installed, 'examples', 'task-known.json'), '--root', work, '--dry-run'], work);
    results.push({
      name: 'P2 --delegate --dry-run',
      ok: dry.status === 0 && /dry run/.test(dry.stdout),
      detail: 'exit=' + dry.status,
    });

    const real = run(bin, ['--delegate', path.join(installed, 'examples', 'task-known.json'), '--root', work], work);
    const check = run(bin, ['--check', '--task', 'example-known', '--root', work], work);
    results.push({
      name: 'P3 delegate + check',
      ok: real.status === 0 && check.status === 0,
      detail: 'delegate=' + real.status + ' check=' + check.status,
    });

    const emptyCheck = run(bin, ['--check', '--root', empty], work);
    results.push({
      name: 'N1 空受判面 --check（负控制）',
      ok: emptyCheck.status === 2 && /no decision record found/.test(emptyCheck.stdout + emptyCheck.stderr),
      detail: 'exit=' + emptyCheck.status,
    });

    for (const r of results) console.log((r.ok ? '✓ ' : '❌ ') + r.name + ' · ' + r.detail);
    const bad = results.filter((r) => !r.ok);
    console.log(bad.length ? '❌ 干净环境探针失败 ' + bad.length + ' 项' : '✅ 干净环境探针全部符合预期（3 正 + 1 负控制）');
    return bad.length ? 2 : 0;
  } catch (e) {
    console.error('❌ 探针 IO 失败：' + (e && e.message ? e.message : e));
    return 3;
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* best effort */ }
  }
}

process.exit(main());
