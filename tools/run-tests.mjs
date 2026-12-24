#!/usr/bin/env node
// 回归测试一键全跑（#180）：tools/tests/ 下的测试逐个跑（不并行），汇总通过 / 失败 / 用时，有失败退出码 1。
// 一般经 tools/regress.sh 在执行机上跑（Colab 优先、跑不成退 astra，tools/runners.conf，#271）；ship.sh 上线前自动跑，docs/testing.md 的"回归测试"。
//
// 用法：node tools/run-tests.mjs [--only a,b] [--skip a,b] [--list]
//   --only / --skip  按脚本名（不带 .mjs）挑着跑
//   --list           只列出会跑哪些、跳过哪些
// 每个测试的完整输出在 tools/out/tests/logs/<名字>.log，汇总在 tools/out/tests/summary.json。
//
// tools/tests/ 里新加的 .mjs 自动进全跑，不用登记；只有下面这几种要写进 SUITE：
//   manual：不进全跑的，写原因：只出图出视频、不判断通过与否的；要特定环境、只能手动跑的
//   timeout：比默认（DEFAULT_TIMEOUT）慢的
//   only：只能在某个平台跑（process.platform），别的平台记"跳过"并写原因
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = path.join(ROOT, 'tools/tests');
const LOGS = path.join(ROOT, 'tools/out/tests/logs');
const DEFAULT_TIMEOUT = 300;   // 秒
const PROGRESS_MS = 30_000;   // 长测试每 30 秒报告一次，不再单独连执行机取日志

const SUITE = {
  'sandbag-ghost': { manual: '只出连续截图，人看（#133）' },
  'sandbag-ghost-rec': { manual: '只录视频，人看（#133）' },
  'mac-link': { manual: '要从开发机真连 Mac mini，改 tools/macmini/link.sh 时手动跑（#199）' },
  'mapkit': { timeout: 600 },
  'deploy-lock': { only: 'linux', why: '测的是开发机上的发布排队锁（flock），发布只在开发机上（#263、#284）' },
};

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1].split(',').filter(Boolean) : null;
}
const only = arg('only'), skip = arg('skip') || [];
const all = fs.readdirSync(TESTS).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4)).sort();
for (const n of [...(only || []), ...skip]) if (!all.includes(n)) { console.error(`没有这个测试：${n}`); process.exit(2); }

const platform = process.argv.includes('--list') ? arg('target-platform')?.[0] || process.platform : process.platform;
const plan = [];
for (const name of all) {
  const s = SUITE[name] || {};
  let why = null;
  if (only && !only.includes(name)) continue;
  if (skip.includes(name)) why = '--skip';
  else if (s.manual && !only) why = `不进全跑：${s.manual}`;
  else if (s.only && s.only !== platform) why = `只在 ${s.only} 上跑：${s.why || ''}`;
  plan.push({ name, timeout: s.timeout || DEFAULT_TIMEOUT, why });
}
if (process.argv.includes('--list')) {
  for (const t of plan) console.log(t.why ? `跳过 ${t.name}（${t.why}）` : `跑   ${t.name}（超时 ${t.timeout} 秒）`);
  process.exit(0);
}

fs.mkdirSync(LOGS, { recursive: true });
const reportId = process.argv.includes('--report-id') ? process.argv[process.argv.indexOf('--report-id') + 1] : undefined;
const report = data => {
  if (reportId) console.log(`[checkpoint ${reportId}] ${JSON.stringify(data)}`);
};
const names = plan.filter(t => !t.why).map(t => t.name);
report({ plan: names });
const run = (t, index) => new Promise((resolve) => {
  const t0 = Date.now();
  const log = fs.createWriteStream(path.join(LOGS, `${t.name}.log`));
  const child = spawn(process.execPath, [path.join(TESTS, `${t.name}.mjs`)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let lastOutput = t0, bytes = 0;
  const take = (d) => {
    lastOutput = Date.now();
    bytes += d.length;
    out += d;
    log.write(d);
  };
  child.stdout.on('data', take); child.stderr.on('data', take);
  // 只发摘要，避免把脚本的原始日志发到公开的执行机控制台。
  const progress = setInterval(() => {
    const now = Date.now();
    const elapsed = Math.floor((now - t0) / 1000);
    const idle = Math.floor((now - lastOutput) / 1000);
    console.log(`· [进度 ${index}/${names.length}] ${t.name} 已运行 ${elapsed}/${t.timeout} 秒，日志 ${bytes} 字节，${idle} 秒无新输出`);
  }, PROGRESS_MS);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, t.timeout * 1000);
  child.on('close', (code) => {
    clearInterval(progress);
    clearTimeout(timer); log.end();
    const lines = out.split('\n');
    const fails = lines.filter((l) => /^FAIL\b/.test(l));
    const passes = lines.filter((l) => /^PASS\b/.test(l)).length;
    const ok = !timedOut && code === 0;
    // 退出码非 0 却没有 FAIL 行（脚本中途报错）：带上输出的最后几行
    const detail = fails.length ? fails : lines.filter(Boolean).slice(-6);
    resolve({ name: t.name, ok, code, timedOut, seconds: Math.round((Date.now() - t0) / 1000), passes, fails: fails.length, detail: ok ? [] : detail });
  });
});

const results = [];
let index = 0;
const t0 = Date.now();
for (const t of plan) {
  if (t.why) { results.push({ name: t.name, skipped: t.why }); console.log(`·  ${t.name.padEnd(20)} 跳过（${t.why}）`); continue; }
  const r = await run(t, ++index);
  results.push(r);
  report({ name: r.name, ok: r.ok });
  console.log(`${r.ok ? '✓' : '✗'}  ${r.name.padEnd(20)} ${String(r.seconds).padStart(4)} 秒  ${r.passes} 项通过${r.fails ? `、${r.fails} 项失败` : ''}${r.timedOut ? '、超时' : ''}`);
  if (!r.ok) for (const l of r.detail) console.log(`     ${l.slice(0, 220)}`);
}
const ran = results.filter((r) => !r.skipped), bad = ran.filter((r) => !r.ok);
const total = Math.round((Date.now() - t0) / 1000);
fs.writeFileSync(path.join(ROOT, 'tools/out/tests/summary.json'),
  JSON.stringify({ reportId, plan: names, platform: process.platform, when: new Date().toISOString(), seconds: total, results }, null, 2));
console.log(`回归测试：${ran.length - bad.length} 个通过，${bad.length} 个失败，${results.length - ran.length} 个跳过，用时 ${Math.floor(total / 60)} 分 ${total % 60} 秒${bad.length ? '（失败：' + bad.map((r) => r.name).join('、') + '）' : ''}`);
process.exit(bad.length ? 1 : 0);
