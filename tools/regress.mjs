// #379：记录当前工作树最近一次回归进度。首次失败阻止发布，补测只接受同一工作树快照。
import fs from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';

const [defaults, ...args] = process.argv.slice(2);
const log = s => console.error('[regress] ' + s);
const stop = (s, code = 2) => { log(s); process.exit(code); };
const dir = 'tools/out/regress';
const file = dir + '/checkpoint.json';
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const snapshot = () => {
  // 包括未暂存、未跟踪文件和删除。不能只比较 HEAD，也不能按 mtime 判断。
  const hash = createHash('sha256');
  const files = execFileSync('git', ['ls-files', '-coz', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 16 << 20 });
  for (const f of files.split('\0').filter(Boolean).sort()) {
    const st = fs.lstatSync(f, { throwIfNoEntry: false });
    if (!st) continue;
    const data = st.isSymbolicLink() ? fs.readlinkSync(f, 'buffer') : fs.readFileSync(f);
    hash.update(JSON.stringify([f, st.mode, data.length])).update(data);
  }
  return hash.digest('hex');
};

const on = args[0] === '--on' ? args.splice(0, 2)[1] : null;
if (args.includes('--report-id')) stop('--report-id 由回归入口分配');
if (on === undefined || on === '' || args.includes('--on')) stop('请在开头传 --on 执行机');
const mode = args.find(x => x === '--resume' || x === '--retry-failed');
let previous, targets;
if (mode) {
  if (args.length !== 1) stop('补测只能搭配前置 --on，不能修改原测试清单');
  previous = read(file);
  if (!previous?.plan?.length) stop('没有可用的回归断点');
  if (on && previous.runner !== on) stop('执行机与断点不一致，请用原执行机补测');
  if (snapshot() !== previous.snapshot) stop('代码快照已变化，请重新运行回归');
  targets = previous.plan.filter(n => previous.done[n] === false || (mode === '--resume' && previous.done[n] == null));
  if (!targets.length) stop('没有符合条件的补测项');
  args.splice(0, 1, '--only', targets.join(','));
  log('本次补测：' + targets.join('、'));
}

const commands = {
  gh: [process.execPath, 'tools/gh/runner.mjs', 'tests'],
  colab: ['tools/colab/tests.sh'],
  astra: ['tools/astra.sh', 'node', 'tools/run-tests.mjs'],
  mac: ['tools/mac.sh', 'node', 'tools/run-tests.mjs'],
  local: [process.execPath, 'tools/run-tests.mjs'],
};
const order = previous ? [previous.runner] : on ? [on] : defaults.trim().split(/\s+/);
for (const runner of order) {
  if (!Object.hasOwn(commands, runner)) stop('不认识的执行机：' + runner);
  const [cmd, ...prefix] = commands[runner];
  const logs = runner === 'local' ? 'tools/out/tests' : 'tools/out/' + runner + '/tests';
  const id = randomUUID();
  const state = previous ?? { runner, snapshot: snapshot(), plan: [], done: {}, attempts: [] };
  const attempt = { id, when: new Date().toISOString(), done: {} };
  state.attempts.push(attempt);
  const save = () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file + '.' + id, JSON.stringify(state, null, 2));
    fs.renameSync(file + '.' + id, file);
  };
  if (!previous && !args.includes('--list')) save();
  const extra = [];
  if (runner === 'astra' && !args.includes('--only')) {
    const skip = args.indexOf('--skip');
    if (skip < 0) extra.push('--skip', 'mapkit');
    else args[skip + 1] += ',mapkit';
  }
  if (!args.includes('--list')) extra.push('--report-id', id);
  log('在 ' + runner + ' 上跑回归测试…');
  const child = spawn(cmd, [...prefix, ...args, ...extra], { stdio: ['inherit', 'pipe', 'inherit'] });
  const interrupt = () => child.kill('SIGINT');
  const terminate = () => child.kill('SIGTERM');
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', terminate);
  const exited = new Promise(resolve => {
    child.on('error', e => log(e.message));
    child.on('close', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 143)));
  });
  // 只接收本轮事件。每完成一项就原子写盘，即使最终汇总还没传回来也能续跑。
  const tag = '[checkpoint ' + id + '] ';
  for await (const line of createInterface({ input: child.stdout })) {
    if (!line.startsWith(tag)) { console.log(line); continue; }
    let event;
    try { event = JSON.parse(line.slice(tag.length)); } catch { continue; }
    if (Array.isArray(event?.plan) && !previous) state.plan = event.plan;
    if (event && state.plan.includes(event.name) && typeof event.ok === 'boolean') {
      attempt.done[event.name] = event.ok;
      state.done[event.name] = event.ok;
    }
    if (state.plan.length) save();
  }
  const rc = await exited;
  process.off('SIGINT', interrupt);
  process.off('SIGTERM', terminate);
  if ([2, 130, 143].includes(rc) || args.includes('--list')) process.exit(rc);
  const summary = read(logs + '/summary.json');
  const current = summary?.reportId === id && Array.isArray(summary.plan) && Array.isArray(summary.results);
  if (current) {
    if (!previous) state.plan = summary.plan;
    for (const r of summary.results) {
      if (!r || !/^[\w-]+$/.test(r.name)) continue;
      if (state.plan.includes(r.name) && !r.skipped && typeof r.ok === 'boolean') {
        attempt.done[r.name] = state.done[r.name] = r.ok;
        if (!r.ok) {
          const dst = dir + '/' + id;
          fs.mkdirSync(dst, { recursive: true });
          fs.writeFileSync(dst + '/' + r.name + '.json', JSON.stringify(r, null, 2));
          const src = logs + '/logs/' + r.name + '.log';
          if (fs.existsSync(src)) fs.copyFileSync(src, dst + '/' + r.name + '.log');
        }
      }
    }
  }
  attempt.code = rc;
  if (state.plan.length) save();
  const failed = state.plan.filter(n => state.done[n] === false);
  const missing = state.plan.filter(n => state.done[n] == null);
  log('执行机 ' + runner + '，日志在 ' + logs + '/');
  if (failed.length) log('测试失败：' + failed.join('、'));
  if (missing.length) log('结果缺失：' + missing.join('、'));
  if (failed.length || rc === 1) stop('测试失败，停止换机。用 --retry-failed 复测，或用 --resume 同时补缺。', 1);
  if (!rc && current && !missing.length && (targets ?? state.plan).every(n => attempt.done[n])) {
    if (snapshot() !== state.snapshot) stop('测试过程中代码快照已变化，请重新跑全套', 3);
    if (previous) log('补测完成，保留原始失败记录。发布仍需全套回归。');
    process.exit(0);
  }
  if (!missing.length && state.plan.length) stop('未取得对应的完整汇总，请检查回传，不能按通过处理。', 3);
  if (previous || Object.keys(state.done).length) stop('执行中断，已保留断点。用 --resume 补缺。', 3);
  log('执行机没有返回有效结果，尝试下一台');
}
stop('哪台执行机都没跑成（试过：' + order.join('、') + '）', 3);
