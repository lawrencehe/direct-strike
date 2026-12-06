// 到 Mac mini 的常驻 SSH 连接的看护（tools/macmini/link.sh run，#199）。
// 要从开发机真连 Mac（握手四五次，共约半分钟），所以不进全跑，改 tools/macmini/link.sh 时手动跑：node tools/tests/mac-link.mjs
// 用临时的套接字路径，不碰正在跑的 ds-ssh-macmini 服务。
//   1. 复现 #199：ssh 握手期间套接字被别人先建了（两条 ssh 抢着当主连接），它退成不带复用的普通连接，通着但没有主连接
//      （这条不成立了说明 OpenSSH 的行为变了，看护可以重新考虑）
//   2. 同样的情况下 link.sh run 不会假活着：几秒内退出，退出码非 0（systemd 会重启它）
//   3. 重启后（死套接字还留着）能当上主连接
//   4. 运行中套接字没了：看护在一个间隔内发现并退出，不留下 ssh 进程
//   5. 收到 TERM 干净退出：退出码 0，套接字和 ssh 进程都不留
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';

const HOST = process.env.MAC_HOST || 'macmini';
const CHECK = 2;   // 看护间隔调短，测试不用等 10 秒
const dir = fs.mkdtempSync(path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), 'ds-lt-'));
const pattern = path.join(dir, 's-%C');
const sock = /^controlpath (.+)$/m.exec(execFileSync('ssh', ['-G', '-o', 'ControlPath=' + pattern, HOST], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[1];

let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, sec) => { for (const t0 = Date.now(); Date.now() - t0 < sec * 1000; await sleep(300)) if (fn()) return true; return false; };
const alive = () => spawnSync('ssh', ['-o', 'ControlPath=' + pattern, '-O', 'check', HOST]).status === 0;
const leftover = () => spawnSync('pgrep', ['-f', dir], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean).length;
// 死套接字：绑定后就关掉，文件留着但没人听
const PLANT = 'import socket,sys,os,time\np=sys.argv[1]\nend=time.time()+float(sys.argv[2])\nwhile True:\n  if not os.path.exists(p):\n    s=socket.socket(socket.AF_UNIX); s.bind(p); s.close()\n  if time.time()>=end: break\n  time.sleep(0.05)\n';
const stale = () => { fs.rmSync(sock, { force: true }); execFileSync('python3', ['-c', PLANT, sock, '0']); };
// 抢在握手完成之前把套接字占住：ssh 启动时会删掉连不上的旧套接字，所以握手期间每 50 毫秒看一次，没了就再放一个
const race = () => spawn('python3', ['-c', PLANT, sock, '60'], { stdio: 'ignore' });
const start = (cmd, args, env = {}) => {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.stdout.on('data', (d) => { p.out += d; }); p.stderr.on('data', (d) => { p.out += d; });
  p.done = new Promise((r) => p.on('exit', (code, sig) => { p.ended = true; r(code ?? sig); }));
  return p;
};
const link = () => start('tools/macmini/link.sh', ['run'], { MAC_HOST: HOST, MAC_LINK_SOCK: pattern, MAC_LINK_CHECK: String(CHECK) });

const within = (p, sec) => Promise.race([p.done, sleep(sec * 1000).then(() => 'timeout')]);
const ready = (p) => until(() => /主连接可用/.test(p.out) || p.ended, 50).then(() => !p.ended && alive());
let planter;
try {
  // 1. 复现
  planter = race();
  const bare = start('ssh', ['-N', '-o', 'BatchMode=yes', '-o', 'ControlMaster=auto', '-o', 'ControlPath=' + pattern, '-o', 'ControlPersist=no', '-o', 'ConnectTimeout=30', HOST]);
  await until(() => /disabling multiplexing/.test(bare.out) || bare.ended, 45);
  await sleep(1000);
  check(/disabling multiplexing/.test(bare.out) && !bare.ended && !alive(), '复现：握手期间套接字被占，直接起的 ssh 通着但没有主连接', bare.out.trim().split('\n').at(-1));
  bare.kill(); await bare.done;

  // 2. 同样的情况，run 要退出
  fs.rmSync(sock, { force: true });
  let p = link();
  const code1 = await within(p, 45);
  check(typeof code1 === 'number' && code1 !== 0, '握手期间套接字被占：link.sh run 退出，退出码非 0', [code1, p.out.trim().split('\n').at(-1)]);
  if (!p.ended) { p.kill('SIGKILL'); await p.done; }
  planter.kill(); planter = null;

  // 3. 重启后当上主连接（死套接字还在）
  stale();
  p = link();
  check(await ready(p), '重启后（死套接字还留着）有主连接', p.out.trim().split('\n').at(-1));

  // 4. 运行中套接字没了
  fs.rmSync(sock, { force: true });
  const code = await within(p, CHECK + 5);
  check(typeof code === 'number' && code !== 0, '套接字没了：看护在一个间隔内退出，退出码非 0', code);
  check(await until(() => leftover() === 0, 5), '退出后不留 ssh 进程', leftover());
  if (!p.ended) { p.kill('SIGKILL'); await p.done; }

  // 5. TERM
  p = link();
  check(await ready(p), '干净的环境下 run 起来后有主连接');
  p.kill('SIGTERM');
  const code2 = await within(p, 5);
  check(code2 === 0, '收到 TERM 马上退出，退出码 0', code2);
  check(await until(() => leftover() === 0 && !fs.existsSync(sock), 5), 'TERM 之后套接字和 ssh 进程都不留', { leftover: leftover(), sock: fs.existsSync(sock) });
  if (!p.ended) { p.kill('SIGKILL'); await p.done; }
} finally {
  planter?.kill();
  spawnSync('pkill', ['-f', dir]);
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(fails ? fails + ' 项失败' : '全部通过');
process.exit(fails ? 1 : 0);
