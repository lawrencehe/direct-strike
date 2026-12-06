#!/usr/bin/env node
// Mac mini 资源体检（#233）：能不能用、快不快，和 docs/macmini.md 记的基准比。在开发机上跑：
//   tools/mac.sh doctor            全部检查（约 15 秒，会真传一次 8 MB 文件）
//   tools/mac.sh doctor --quick    不传文件、不空跑 mac.sh，只看连接、资源和密钥（约 5 秒）
//   tools/mac.sh doctor --json     结果另存 tools/out/macmini/doctor.json
// 每项打 ✓（正常）/ ⚠（能用但变差了）/ ✗（不能用），最后给结论；退出码 0 可用、1 能用但降级、2 不可用。
// 检查四块：
//   1. SSH 连接：常驻连接服务（ds-ssh-macmini）在不在、主连接能不能复用、24 小时内重连了几次、往返延迟、Tailscale 走哪条路
//   2. Mac 自身资源：CPU 负载和空闲、内存压力、交换区、磁盘余量、工具链版本
//   3. OSS：本机密钥（主文件和备份）、开发机 ⇄ OSS ⇄ Mac 四段实际传输的耗时和 MD5
//   4. 端到端：tools/mac.sh true 空跑耗时
// 阈值在下面 LIMIT 里，按 docs/macmini.md 的实测基准定。
import { execFile, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.chdir(ROOT);
const HOST = process.env.MAC_HOST || 'macmini';
const UNIT = 'ds-ssh-' + HOST + '.service';
const SOCK = (process.env.XDG_RUNTIME_DIR || '/tmp') + '/ds-ssh-%C';
const args = process.argv.slice(2);
const QUICK = args.includes('--quick'), JSON_OUT = args.includes('--json');

// 阈值：[⚠ 的界线, ✗ 的界线]。基准见 docs/macmini.md（#176、#192、#233）
const LIMIT = {
  rtt: [1.5, 5],          // 秒，经常驻连接跑一条 ssh true；正常 0.5 ~ 0.9
  restarts: [6, 30],      // 24 小时内常驻连接服务重启次数；网络正常时 0 ~ 2
  load: [4, 8],           // 1 分钟平均负载（M4 10 核）；平时 1 ~ 2，测帧率前要低
  memFree: [30, 10],      // 系统可用内存百分比（memory_pressure），低于界线
  swapMB: [2048, 6144],   // 交换区已用 MB
  diskGB: [30, 10],       // 家目录所在盘剩余 GB，低于界线
  oss: [5, 30],           // 秒，8 MB 单段传输；正常 0.5 ~ 1.5
  macTrue: [5, 20],       // 秒，tools/mac.sh true；正常 1 ~ 3
};
const OSS_SIZE = 8 << 20;

const rows = [];
let worst = 0;
const MARK = ['✓', '⚠', '✗'];
// 中文占两格，按显示宽度补空格对齐
const width = (s) => [...s].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0);
const pad = (s, n) => s + ' '.repeat(Math.max(1, n - width(s)));
const add = (group, name, level, value, hint = '') => {
  rows.push({ group, name, level: ['ok', 'warn', 'fail'][level], value, hint });
  worst = Math.max(worst, level);
  console.log(MARK[level] + ' ' + pad(name, 16) + value + (hint ? '\n    → ' + hint : ''));
};
const grade = (v, [w, f], lower = false) => (lower ? (v < f ? 2 : v < w ? 1 : 0) : (v > f ? 2 : v > w ? 1 : 0));
const sh = (cmd, a = [], opt = {}) => new Promise((res) => {
  const t0 = Date.now();
  execFile(cmd, a, { encoding: 'utf8', timeout: opt.timeout || 60000, maxBuffer: 64 << 20, env: { ...process.env, ...(opt.env || {}) } },
    (err, stdout, stderr) => res({ ok: !err, code: err ? (err.code ?? 1) : 0, out: (stdout || '').trim(), err: (stderr || '').trim(), sec: (Date.now() - t0) / 1000 }));
});
const ssh = (cmd, timeout) => sh('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ControlMaster=auto', '-o', 'ControlPath=' + SOCK, '-o', 'ControlPersist=300', HOST, cmd], { timeout });
const f1 = (x) => x.toFixed(1);
const section = (t) => console.log('\n== ' + t);

// ---------- 1. SSH 连接 ----------
section('SSH 连接');
const svc = await sh('systemctl', ['--user', 'is-active', UNIT]);
add('ssh', '常驻连接服务', svc.out === 'active' ? 0 : 1, svc.out || '没装',
  svc.out === 'active' ? '' : '装上：tools/mac.sh link install（没有它每次 mac.sh 都要多握手 4 ~ 10 秒）');
const master = await sh('ssh', ['-o', 'ControlPath=' + SOCK, '-O', 'check', HOST]);
add('ssh', '主连接可复用', master.ok ? 0 : 1, master.ok ? '是' : '否',
  master.ok ? '' : '服务在跑却没有主连接：tools/mac.sh link restart；还不行看 journalctl --user -u ' + UNIT);
const jr = await sh('journalctl', ['--user', '-u', UNIT, '--since', '-24h', '--no-pager', '-o', 'cat']);
const restarts = (jr.out.match(/Scheduled restart job/g) || []).length;
const nomux = (jr.out.match(/disabling multiplexing/g) || []).length;
add('ssh', '24 小时重连', grade(restarts, LIMIT.restarts), restarts + ' 次' + (nomux ? '，其中 ' + nomux + ' 次退成不复用' : ''),
  restarts > LIMIT.restarts[0] ? '网络不稳：看 journalctl --user -u ' + UNIT + ' 的断线时间' : '');
const rtts = [];
let sshFail = '';
for (let i = 0; i < 3; i++) { const r = await ssh('true', 30000); if (!r.ok) { sshFail = r.err.split('\n').at(-1) || '退出码 ' + r.code; break; } rtts.push(r.sec); }
if (sshFail) add('ssh', 'SSH 往返', 2, '连不上：' + sshFail, 'Mac 关机、Tailscale 掉线或网络断了；先 tailscale status 看 Mac 在不在线，Mac 用不了时退到 astra（tools/astra.sh）');
else { const m = rtts.sort((a, b) => a - b)[1]; add('ssh', 'SSH 往返', grade(m, LIMIT.rtt), f1(m) + ' 秒（3 次中位数，基准 0.4 ~ 0.9）', m > LIMIT.rtt[0] ? '跨境线路变慢；Tailscale 路线见下一行' : ''); }
const ip = (await sh('ssh', ['-G', HOST])).out.match(/^hostname (.+)$/m)?.[1];
if (ip) {
  const tp = await sh('tailscale', ['ping', '-c', '1', '--timeout', '5s', ip], { timeout: 10000 });
  const line = (tp.out + '\n' + tp.err).split('\n').find((l) => /pong|via|timeout|error/i.test(l)) || '查不到';
  const via = /peer-relay/.test(line) ? '自建中转（peer relay）' : /DERP\((\w+)\)/.test(line) ? '官方中转 ' + RegExp.$1 : /via \d/.test(line) ? '直连' : '';
  add('ssh', 'Tailscale 路线', tp.ok ? 0 : 1, (via ? via + '，' : '') + line.replace(/^.*?in /, '').trim(),
    /DERP/.test(line) ? '走官方中转会绕路（旧金山，400 ~ 800 ms）；自建中转见 docs/macmini.md 的"Tailscale"' : '');
}

// ---------- 2. Mac 自身资源 ----------
section('Mac 资源');
if (sshFail) add('mac', 'Mac 资源', 2, '连不上，查不了');
else {
  const SEP = '@@';
  const r = await ssh([
    'sysctl -n hw.ncpu', 'sysctl -n vm.loadavg', "top -l 1 -n 0 | grep 'CPU usage'", "memory_pressure | tail -1",
    'sysctl -n vm.swapusage', 'df -k ~ | tail -1', "uptime | sed 's/,.*//'",
    'export PATH=$HOME/.local/bin:$PATH; echo "node $(node -v 2>/dev/null || echo 没装)  blender $(blender -b --version 2>/dev/null | head -1 | cut -d" " -f2 || echo 没装)  chromium $(ls ~/Library/Caches/ms-playwright 2>/dev/null | grep -c chromium) 个"',
    "who | awk '{print $1}' | sort -u | tr '\\n' ' '", 'du -sk ~/direct-strike 2>/dev/null | cut -f1',
  ].join('; echo ' + SEP + '; '), 60000);
  const [ncpu, loadavg, cpu, mem, swap, df, up, tools, who, wsk] = r.out.split(SEP).map((s) => s.trim());
  const load = loadavg.replace(/[{}]/g, '').trim().split(/\s+/).map(Number);
  const idle = Number(cpu.match(/([\d.]+)% idle/)?.[1]);
  add('mac', 'CPU 负载', grade(load[0], LIMIT.load), load.join(' / ') + '（1/5/15 分钟，' + ncpu + ' 核）' + (Number.isFinite(idle) ? '，空闲 ' + idle + '%' : ''),
    load[0] > LIMIT.load[0] ? '有东西在占 CPU（出租方账号？别的会话的测试？），比帧率要等它降下来：ssh macmini "top -l 1 -o cpu -n 8"' : '');
  const free = Number(mem.match(/(\d+)%/)?.[1]);
  add('mac', '可用内存', grade(free, LIMIT.memFree, true), free + '%（memory_pressure，共 16 GB）', free < LIMIT.memFree[0] ? '内存紧，Blender 大模型和多个 Chromium 会慢或被杀' : '');
  const used = Number(swap.match(/used = ([\d.]+)M/)?.[1]);
  add('mac', '交换区', grade(used, LIMIT.swapMB), f1(used) + ' MB 已用', used > LIMIT.swapMB[0] ? '内存不够用、在换页，测出来的帧率不可信' : '');
  const d = df.split(/\s+/), availGB = Number(d[3]) / 1048576;
  add('mac', '磁盘剩余', grade(availGB, LIMIT.diskGB, true), f1(availGB) + ' GB（已用 ' + d[4] + '；我们的 ~/direct-strike 占 ' + f1(Number(wsk) / 1048576) + ' GB）',
    availGB < LIMIT.diskGB[0] ? '清理：tools/mac.sh prune 删掉本机已没有的 worktree 目录' : '');
  add('mac', '工具链', /没装/.test(tools) ? 1 : 0, tools, /没装/.test(tools) ? 'tools/mac.sh setup 重装' : '');
  add('mac', '开机 / 登录', 0, up.replace(/^\s*\S+\s+/, '') + '；登录的账号：' + who);
}

// ---------- 3. OSS ----------
section('OSS 中转');
const key = await sh('tools/macmini/oss-key.sh', ['status']);
const keyLines = key.out.split('\n');
const keyWarn = keyLines.filter((l) => /^⚠|^✗/.test(l));
add('oss', '本机密钥', key.ok ? (keyWarn.length ? 1 : 0) : 2,
  (keyLines.find((l) => /^验证/.test(l)) || keyLines.at(-1) || '').replace(/^验证\S+：/, ''),
  [...keyWarn.map((l) => l.replace(/^[⚠✗] /, '')), key.ok ? '' : '详细：tools/mac.sh oss-key status'].filter(Boolean).join('；'));
const oss = { };
if (!QUICK && key.ok && !sshFail) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-doctor-'));
  const src = path.join(tmp, 'a.bin'), back = path.join(tmp, 'b.bin');
  const data = randomBytes(OSS_SIZE); fs.writeFileSync(src, data);
  const md5 = createHash('md5').update(data).digest('hex');
  const K = 'tmp/doctor-' + os.hostname() + '-' + process.pid;
  const sign = async (...a) => (await sh('node', ['tools/macmini/oss.mjs', ...a])).out;
  const leg = (name, r, ok, extra = '') => {
    const mbps = (OSS_SIZE / 1048576) / r.sec;
    oss[name] = { sec: r.sec, ok };
    add('oss', name, ok ? grade(r.sec, LIMIT.oss) : 2, ok ? f1(r.sec) + ' 秒（' + f1(mbps) + ' MB/s）' + extra : '失败：' + (r.err || r.out).split('\n').at(-1),
      ok && r.sec > LIMIT.oss[0] ? '比基准（约 1 秒）慢很多：阿里云跨境加速或上海出口拥堵，过一会再测' : '');
    return ok;
  };
  try {
    let r = await sh('curl', ['-fsS', '-m', '120', '-o', '/dev/null', '-T', src, await sign('PUT', K + '/a', 600, 'accel')], { timeout: 130000 });
    if (leg('开发机 → OSS', r, r.ok)) {
      r = await ssh('curl -fsS -m 120 ' + JSON.stringify(await sign('GET', K + '/a', 600)) + ' -o /tmp/ds-doctor.bin && md5 -q /tmp/ds-doctor.bin', 130000);
      if (leg('OSS → Mac', r, r.ok && r.out === md5, r.ok && r.out !== md5 ? '' : '，MD5 一致')) {
        r = await ssh('curl -fsS -m 120 -o /dev/null -T /tmp/ds-doctor.bin ' + JSON.stringify(await sign('PUT', K + '/b', 600)), 130000);
        if (leg('Mac → OSS', r, r.ok)) {
          r = await sh('curl', ['-fsS', '-m', '120', '-o', back, await sign('GET', K + '/b', 600, 'accel')], { timeout: 130000 });
          const same = r.ok && createHash('md5').update(fs.readFileSync(back)).digest('hex') === md5;
          leg('OSS → 开发机', r, same, same ? '，MD5 一致' : '');
        }
      }
    }
  } finally {
    await ssh('rm -f /tmp/ds-doctor.bin', 30000);
    for (const k of ['a', 'b']) await sh('curl', ['-fsS', '-o', '/dev/null', '-X', 'DELETE', await sign('DELETE', K + '/' + k, 600, 'accel')]);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
} else if (!QUICK) add('oss', '传输测试', 2, '跳过：' + (sshFail ? 'Mac 连不上' : '密钥不能用'));

// ---------- 4. 端到端 ----------
if (!QUICK && !sshFail) {
  section('端到端');
  const r = await sh('tools/mac.sh', ['true'], { timeout: 120000 });
  const fellBack = /没有 OSS 密钥/.test(r.err);
  add('e2e', 'mac.sh 空跑', r.ok ? Math.max(grade(r.sec, LIMIT.macTrue), fellBack ? 1 : 0) : 2, r.ok ? f1(r.sec) + ' 秒（基准 1 ~ 3）' : '失败：' + r.err.split('\n').at(-1),
    fellBack ? 'remote.sh 没拿到 OSS 密钥，大文件会退回慢速直传' : /排队/.test(r.err) ? '有别的会话在用 Mac，排了队，耗时含等待' : '');
}

const verdict = ['可用', '能用，但有降级（看 ⚠ 那几行）', '不可用（看 ✗ 那几行）'][worst];
console.log('\n结论：Mac mini ' + verdict);
if (JSON_OUT) {
  fs.mkdirSync('tools/out/macmini', { recursive: true });
  fs.writeFileSync('tools/out/macmini/doctor.json', JSON.stringify({ at: new Date().toISOString(), verdict, level: worst, rows }, null, 2));
  console.log('已存 tools/out/macmini/doctor.json');
}
process.exit(worst);
