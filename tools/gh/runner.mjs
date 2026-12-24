#!/usr/bin/env node
// GitHub 执行机（#284）：GitHub 托管的 macOS（虚拟 M1，有 Metal 虚拟 GPU），公开仓库不计分钟费，排队一般几秒。
// 做法：把当前 worktree（含没提交的改动，和 ship.sh 的 git add -A 一样，gitignore 的不带）做成一个快照提交，
// 加一份任务说明 .runner.json，推到临时分支 runner/…，触发 .github/workflows/runner.yml；一台跑完拉回一台的结果，全部跑完删掉临时分支。
// 快照推到的是公开仓库：和推分支一样，别把密钥放进没 gitignore 的文件。
//
// 用法（在仓库根目录或 worktree 里）：
//   node tools/gh/runner.mjs cmd <命令…>                       一台 Mac 跑一条命令，tools/out/ 拷回 tools/out/gh/（= tools/run.sh --on gh …）
//   node tools/gh/runner.mjs tests [--shards 4] [run-tests.mjs 的参数]   全套测试按上次的用时拆成几份同时跑（= tools/regress.sh --on gh）
//   node tools/gh/runner.mjs fps [基准，默认 origin/main] [--machines 3] [--rounds 20]  几台 Mac 上基准和当前交替量画一帧几毫秒（tools/gh/ab-bench.mjs）
// 环境变量 BLENDER=1 / 0：tests 时强制装 / 不装 Blender（默认看改动：改了地图工具、地图才跑 mapkit，和 Colab 一样）
// 只用免费的（负责人定）：发现会付费就停下、退出码 3，负责人同意后才设 GH_RUNNER_PAID_OK=1（见下面"只用免费的"）
// 退出码：cmd 是命令自己的；tests 0 全部通过 / 1 有失败；fps 0（有报错 1）；没跑成（推不上去、没排上、执行机出错没拿回结果）3，regress.sh 据此换下一台。
// 结果：cmd 在 tools/out/gh/，tests 在 tools/out/gh/tests/（logs/、summary.json），fps 在 tools/out/gh/fps/（fps.json）。
import { execFileSync, spawnSync } from 'node:child_process';
import { collectShard, summarizeShards } from './test-results.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'tools/out/gh');
const REPO = 'lawrencehe/direct-strike';
const log = (...a) => console.error('[gh]', ...a);
let pushed = false, runId = null;   // 推了临时分支没有、GitHub 上的任务号（cleanup、中断时用）
const die = (msg, code = 3) => { log(msg); cleanup(); process.exit(code); };
const run = (cmd, args, opt = {}) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 << 20, ...opt }).trim();
const git = (args, opt) => run('git', args, opt);
const gh = (args) => run('gh', args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const [mode, ...rest] = process.argv.slice(2);
if (!['cmd', 'tests', 'fps'].includes(mode) || (mode === 'cmd' && !rest.length)) {
  console.error(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 18).join('\n'));
  process.exit(2);
}
const opt = (name, d) => { const i = rest.indexOf('--' + name); if (i < 0) return d; const v = rest[i + 1]; rest.splice(i, 2); return v; };

// ---- 任务说明 ----
const reportId = mode === 'tests' ? opt('report-id') : undefined;
const checkpoint = data => { if (reportId) console.log(`[checkpoint ${reportId}] ${JSON.stringify(data)}`); };
let spec;
if (mode === 'cmd') {
  const q = (s) => /^[\w@%+=:,./-]+$/.test(s) ? s : "'" + s.replace(/'/g, "'\\''") + "'";
  spec = { mode, cmd: rest.map(q).join(' '), jobs: [{}] };
} else if (mode === 'fps') {
  const machines = +opt('machines', 3), rounds = +opt('rounds', 20);
  const ref = rest[0] || 'origin/main';
  if (ref.startsWith('origin/')) git(['fetch', '-q', 'origin', ref.slice(7)]);
  let base;
  try { base = git(['rev-parse', '--verify', ref + '^{commit}']); } catch { die('没有这个基准：' + ref, 2); }
  // 基准要在 GitHub 上取得到（执行机按提交号去拉）
  if (!git(['branch', '-r', '--contains', base]).trim()) die(`基准 ${ref} 不在 GitHub 上（没推送过），执行机拉不到`, 2);
  spec = { mode, base, baseRef: ref, rounds, jobs: Array.from({ length: machines }, () => ({})) };
} else {
  const shards = +opt('shards', 4);
  // 按目标平台列清单，避免把仅 Linux 的脚本记作缺失。
  let list;
  try { list = run(process.execPath, ['tools/run-tests.mjs', '--list', '--target-platform', 'darwin', ...rest]); }
  catch (e) { die(String(e.stderr || e.message), 2); }
  let names = list.split('\n').filter((l) => l.startsWith('跑')).map((l) => l.slice(1).trim().split('（')[0].trim());
  // Blender 只有 mapkit 要（brew 装一次 2 ~ 4 分钟）：改了地图工具、地图、地图载入才跑，和 tools/colab/tests.sh 一样
  let need = process.env.BLENDER;
  const explicit = rest.includes('--only');
  if (need === undefined) {
    if (explicit) need = names.includes('mapkit') ? '1' : '0';
    else {
      try { git(['fetch', '-q', 'origin', 'main']); } catch {}
      const changed = [git(['diff', '--name-only', 'origin/main...HEAD']), git(['diff', '--name-only', 'HEAD']), git(['ls-files', '-o', '--exclude-standard'])].join('\n');
      need = /^(tools\/mapkit\/|tools\/tests\/mapkit\.mjs|tools\/map-check\.mjs|maps\/|js\/world\.js|js\/devlog\.js)/m.test(changed) ? '1' : '0';
    }
  }
  if (need !== '1' && names.includes('mapkit')) { names = names.filter((n) => n !== 'mapkit'); log('没改地图工具，跳过 mapkit（要跑加 BLENDER=1）'); }
  if (!names.length) die('没有要跑的测试', 2);
  // 按上次在这里跑的用时分（没有记录的按 20 秒），最长的先放进最空的那份
  let last = {};
  try { for (const r of JSON.parse(fs.readFileSync(path.join(OUT, 'tests/summary.json'), 'utf8')).results) if (r.seconds) last[r.name] = r.seconds; } catch {}
  const jobs = [];
  if (names.includes('mapkit')) { jobs.push({ only: ['mapkit'], blender: 1, est: 0 }); names = names.filter((n) => n !== 'mapkit'); }
  const parts = Array.from({ length: Math.max(1, Math.min(shards, names.length)) }, () => ({ only: [], est: 0 }));
  for (const n of [...names].sort((a, b) => (last[b] || 20) - (last[a] || 20))) {
    const p = parts.reduce((a, b) => (b.est < a.est ? b : a));
    p.only.push(n); p.est += last[n] || 20;
  }
  jobs.push(...parts.filter((p) => p.only.length));
  spec = { mode, jobs };
  checkpoint({ plan: jobs.flatMap(j => j.only) });
}

// ---- 只用免费的（负责人定，#284）：公开仓库 + 标准规格的托管机器不计费。发现要付费就停下，负责人同意了才继续 ----
// 跑之前查：仓库还是公开的、工作流里的机器都是标准规格（不是 -large / -xlarge 这类收费的）、以前没发现过计费；
// 跑完查 GitHub 记的计费时长（actions/runs/<id>/timing 的 billable），不是 0 就记下标记，之后都不再用，直到负责人同意
const PAID_MARK = path.join(os.homedir(), '.cache/direct-strike/gh-billable');
const PAID_OK = process.env.GH_RUNNER_PAID_OK === '1';   // 负责人同意付费后才设
{
  const stop = (why) => die(`⚠ GitHub 执行机可能要付费：${why}。按规定先停下，等负责人同意（同意后：${PAID_MARK} 删掉或设 GH_RUNNER_PAID_OK=1）`);
  if (!PAID_OK) {
    if (fs.existsSync(PAID_MARK)) stop('以前发现过计费（' + fs.readFileSync(PAID_MARK, 'utf8').trim().split('\n')[0] + '）');
    let vis = '';
    try { vis = gh(['api', `repos/${REPO}`, '--jq', '.visibility']); } catch (e) { die('查不到仓库信息：' + String(e.stderr || e.message).slice(0, 200)); }
    if (vis !== 'public') stop(`仓库是 ${vis}，不是公开的，托管机器按分钟收费`);
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/runner.yml'), 'utf8');
    const labels = [...wf.matchAll(/runs-on:\s*(\S+)/g)].map((m) => m[1]);
    const bad = labels.filter((l) => !/^(ubuntu|macos)-(latest|\d+)$/.test(l));
    if (bad.length) stop(`工作流用了 ${bad.join('、')}，不是免费的标准规格`);
  }
}

// ---- 快照提交，推临时分支 ----
const short = git(['rev-parse', '--short', 'HEAD']);
const dirty = spawnSync('git', ['diff', '--quiet', 'HEAD'], { cwd: ROOT }).status !== 0 || git(['ls-files', '-o', '--exclude-standard']) !== '';
const curBranch = git(['branch', '--show-current']) || 'HEAD';
const branch = `runner/${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${mode}-${process.pid}`;
const FPS_NOISE = 3;   // 比渲染开销时多少以内算误差：同一份代码比自己实测出来的范围（#284）
const desc = { cmd: () => spec.cmd.slice(0, 60), tests: () => `全套测试 ${spec.jobs.length} 份`, fps: () => `比渲染开销（基准 ${spec.baseRef}，${spec.jobs.length} 台，每台 ${spec.rounds} 轮交替）` }[mode]();
const title = `${desc} · ${curBranch}@${short}${dirty ? '+改动' : ''}`;
function cleanup() {
  if (pushed) { spawnSync('git', ['push', '-q', 'origin', '--delete', branch], { cwd: ROOT, stdio: 'ignore' }); pushed = false; }
}
process.on('SIGINT', () => { if (runId) spawnSync('gh', ['run', 'cancel', String(runId)], { stdio: 'ignore' }); die('中断，已取消', 130); });
process.on('SIGTERM', () => { if (runId) spawnSync('gh', ['run', 'cancel', String(runId)], { stdio: 'ignore' }); die('被终止，已取消', 143); });
{
  const idx = path.join(os.tmpdir(), `ds-gh-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: idx };
  try {
    git(['read-tree', 'HEAD'], { env });
    git(['add', '-A'], { env });
    const blob = git(['hash-object', '-w', '--stdin'], { input: JSON.stringify(spec, null, 2) });
    git(['update-index', '--add', '--cacheinfo', `100644,${blob},.runner.json`], { env });
    const tree = git(['write-tree'], { env });
    const commit = git(['commit-tree', tree, '-p', 'HEAD', '-m', title]);
    git(['push', '-q', 'origin', `${commit}:refs/heads/${branch}`]);
    pushed = true;
  } catch (e) { die('快照推不上去：' + String(e.stderr || e.message).slice(0, 300)); }
  finally { fs.rmSync(idx, { force: true }); }
}
log(`推了 ${curBranch}@${short}${dirty ? '（含没提交的改动）' : ''}，${title.split(' · ')[0]}，等 GitHub 排上…`);

// ---- 等 run 出现，再一份一份收结果 ----
const T0 = Date.now();
for (let k = 0; k < 40 && !runId; k++) {
  await sleep(4000);
  try { runId = JSON.parse(gh(['run', 'list', '--repo', REPO, '--branch', branch, '--workflow', 'runner.yml', '--json', 'databaseId', '--limit', '1']))[0]?.databaseId; } catch {}
}
if (!runId) die('等了 2 分多钟 GitHub 也没起这个任务（Actions 出问题了？）');
log(`任务 https://github.com/${REPO}/actions/runs/${runId}`);

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-gh-'));
const got = new Map();   // 第几份 → { dir, rc }
const seen = new Map();
const shards = new Map();
let view;
const deadline = Date.now() + 110 * 60e3;
for (;;) {
  try { view = JSON.parse(gh(['run', 'view', String(runId), '--repo', REPO, '--json', 'status,conclusion,jobs'])); } catch { await sleep(10000); continue; }
  for (const j of view.jobs) {
    const m = j.name.match(/第 (\d+) 份/); if (!m) continue;
    const i = +m[1], st = j.status === 'completed' ? 'done' : j.status;
    if (seen.get(i) !== st) {
      seen.set(i, st);
      if (st === 'in_progress') log(`第 ${i} 份开始跑（排队 ${Math.round((Date.parse(j.startedAt) - T0) / 1000)} 秒）`);
    }
    if (st === 'done' && !got.has(i)) {
      const dir = path.join(TMP, String(i));
      spawnSync('gh', ['run', 'download', String(runId), '--repo', REPO, '-n', `out-${i}`, '-D', dir], { stdio: 'ignore' });
      const rcf = path.join(dir, 'gh-rc');
      const raw = fs.existsSync(rcf) ? fs.readFileSync(rcf, 'utf8').trim() : '';
      const rc = /^\d+$/.test(raw) ? Number(raw) : null;
      got.set(i, { dir, rc, conclusion: j.conclusion });
      report(i, dir, rc, j);
    }
  }
  if (view.status === 'completed') break;
  if (Date.now() > deadline) { spawnSync('gh', ['run', 'cancel', String(runId)], { stdio: 'ignore' }); die('超过 110 分钟还没跑完，已取消'); }
  await sleep(12000);
}
cleanup();
const wall = Math.round((Date.now() - T0) / 1000);
try {
  const b = JSON.parse(gh(['api', `repos/${REPO}/actions/runs/${runId}/timing`])).billable || {};
  const ms = Object.values(b).reduce((a, x) => a + (x.total_ms || 0), 0);
  if (ms > 0) {
    fs.mkdirSync(path.dirname(PAID_MARK), { recursive: true });
    fs.writeFileSync(PAID_MARK, `${new Date().toISOString()} 任务 ${runId} 计费 ${Math.round(ms / 1000)} 秒：${JSON.stringify(b)}\n`);
    log(`⚠ 这次 GitHub 计费了 ${Math.round(ms / 1000)} 秒（https://github.com/${REPO}/actions/runs/${runId}）。已停用 GitHub 执行机，以后的测试退到 Colab / astra；告诉负责人，同意付费才删 ${PAID_MARK}`);
  }
} catch { log('查不到这次的计费时长（timing 接口），下次跑前留意'); }
if (!view.jobs.length) die(`GitHub 一台都没起（多半是 .github/workflows/runner.yml 写错了），看 https://github.com/${REPO}/actions/runs/${runId}`);

function report(i, dir, rc, j) {
  const secs = Math.round((Date.parse(j.completedAt) - Date.parse(j.startedAt)) / 1000);
  if (mode === 'tests') {
    let summary;
    try { summary = JSON.parse(fs.readFileSync(path.join(dir, 'tests/summary.json'), 'utf8')); } catch {}
    const shard = collectShard(spec.jobs[i].only, rc, summary);
    shards.set(i, shard);
    for (const r of shard.results) {
      if (r.skipped) { log(`跳过 ${r.name}（${r.skipped}）`); continue; }
      checkpoint({ name: r.name, ok: r.ok });
      console.log(`${r.ok ? '✓' : '✗'}  ${r.name.padEnd(20)} ${String(r.seconds).padStart(4)} 秒  ${r.passes} 项通过${r.fails ? `、${r.fails} 项失败` : ''}${r.timedOut ? '、超时' : ''}`);
      if (!r.ok) for (const l of r.detail ?? []) console.log('     ' + l.slice(0, 220));
    }
    if (shard.missing.length) log(`第 ${i} 份缺结果：${shard.missing.join('、')}`);
  } else if (rc === null) {
    log(`第 ${i} 份没跑成（${j.conclusion}，没拿回结果），看 https://github.com/${REPO}/actions/runs/${runId}`);
  } else if (mode === 'cmd') {
    const f = path.join(dir, 'gh-cmd.log');
    if (fs.existsSync(f)) process.stdout.write(fs.readFileSync(f, 'utf8'));
  } else log(`第 ${i} 台跑完（${secs} 秒）`);
}

// ---- 汇总 ----
if (mode === 'cmd') {
  const g = got.get(0);
  if (!g || g.rc == null) die('没拿回结果');
  fs.mkdirSync(OUT, { recursive: true });
  fs.cpSync(g.dir, OUT, { recursive: true });
  log(`用时 ${wall} 秒，输出在 tools/out/gh/`);
  process.exit(g.rc);
}
if (mode === 'tests') {
  const dest = path.join(OUT, 'tests');
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.join(dest, 'logs'), { recursive: true });
  const { plan, results, missing, code } = summarizeShards(spec.jobs, shards);
  for (const [, g] of got) {
    const lg = path.join(g.dir, 'tests/logs');
    if (fs.existsSync(lg)) fs.cpSync(lg, path.join(dest, 'logs'), { recursive: true });
  }
  fs.writeFileSync(path.join(dest, 'summary.json'), JSON.stringify({ reportId, plan, missing, platform: 'darwin', runner: 'gh', when: new Date().toISOString(), seconds: wall, runId, results }, null, 2));
  const ran = results.filter((r) => !r.skipped), bad = ran.filter((r) => !r.ok);
  if (missing.length) log('测试不全：' + missing.join('、'));
  console.log(`回归测试：${ran.length - bad.length} 个通过，${bad.length} 个失败，${results.length - ran.length} 个跳过，用时 ${Math.floor(wall / 60)} 分 ${wall % 60} 秒（GitHub 的 Mac，${spec.jobs.length} 份同时跑）${bad.length ? '（失败：' + bad.map((r) => r.name).join('、') + '）' : ''}`);
  process.exit(code);
}
// fps：每台上基准和当前两边同时开着、按机位快速交替量（tools/gh/ab-bench.mjs），每台给一个"当前 ÷ 基准"；几台再取中位数。
// 不同机器之间绝对值能差 70%，只比同一台上的比值（#284）
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const machines = [];
for (const [i, g] of [...got].sort((a, b) => a[0] - b[0])) {
  let r; try { r = JSON.parse(fs.readFileSync(path.join(g.dir, 'fps/ab.json'), 'utf8')); } catch { log(`第 ${i} 台没有测速结果`); continue; }
  machines.push({ machine: i, gpu: r.gpu, spots: r.spots, total: r.total, problems: r.problems });
}
if (!machines.length) die('一台的测速结果都没拿回来');
const names = machines[0].spots.map((s) => s.name);
const sign = (d) => `${d > 0 ? '+' : ''}${d}%`;
console.log(`\n比渲染开销：当前 ${curBranch}@${short}${dirty ? '+改动' : ''} 对比 ${spec.baseRef}（${spec.base.slice(0, 7)}），${machines.length} 台 GitHub 的 Mac，每台 ${spec.rounds} 轮交替`);
console.log('每台：各机位 基准 → 当前 的毫秒数（各轮比值的中位数）；正数是变慢');
for (const m of machines) {
  console.log(`  第 ${m.machine} 台：${m.spots.map((s) => `${s.name} ${s.base}→${s.head}（${sign(s.diffPct)}）`).join('，')}；合计 ${sign(m.total.diffPct)}（这台各轮的四分位距 ${m.total.iqrPct}%）`);
  if (m.problems?.length) console.log('           报错：' + m.problems.slice(0, 2).join(' | '));
}
const summary = {};
for (const [k, n] of [...names, '合计'].entries()) summary[n] = +med(machines.map((m) => (n === '合计' ? m.total.diffPct : m.spots[k].diffPct))).toFixed(1);
console.log(`${machines.length} 台取中位数：` + Object.entries(summary).map(([n, d]) => `${n} ${sign(d)}`).join('，'));
// 结论：合计的中位数超过误差、而且每台的方向都一样，才算真的变了（同一份代码比自己：中位数 +0.8%、各台 -2.6% ~ +2.8% 有正有负；
// 阴影贴图 2048 → 4096：中位数 +5.5%、三台都是正的，#284）
const d = summary['合计'], same = machines.every((m) => Math.sign(m.total.diffPct) === Math.sign(d));
console.log(Math.abs(d) <= FPS_NOISE ? `结论：差别在误差内（合计 ${sign(d)}，±${FPS_NOISE}% 以内当误差）`
  : same ? `结论：${d > 0 ? '变慢' : '变快'}了约 ${Math.abs(d)}%（${machines.length} 台方向一致）`
  : `结论：合计 ${sign(d)}，但几台方向不一致，当误差看；拿不准就加 --machines 5 重跑`);
fs.mkdirSync(path.join(OUT, 'fps'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'fps/fps.json'), JSON.stringify({ base: spec.baseRef, baseSha: spec.base, head: `${curBranch}@${short}${dirty ? '+' : ''}`, rounds: spec.rounds, runId, summary, machines }, null, 2));
log(`用时 ${wall} 秒，结果在 tools/out/gh/fps/fps.json`);
process.exit(machines.some((m) => m.problems?.length) ? 1 : 0);
