// 发布排队锁（#263）：tools/deploy-lock.sh 让几个会话的发布一个一个来。用临时锁文件，不碰真的发布锁。
//   1. 同时起 3 个拿锁的任务（各占 2 秒），时间段不能重叠，后来的打印"⏳ 发布排队"
//   2. 已经拿着锁的进程里再调用（DS_DEPLOY_LOCK_HELD=1）不重复拿，不会自己等自己（ship.sh 里调 deploy.sh）
//   3. 排队超过 DEPLOY_LOCK_WAIT 秒报错退出，退出码非 0，不执行命令
// 用法：node tools/tests/deploy-lock.mjs（纯 bash，哪台执行机都行，约 10 秒）
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOCKSH = path.join(ROOT, 'tools/deploy-lock.sh');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-lock-'));
const env = { ...process.env, DEPLOY_LOCK: path.join(dir, 'deploy.lock'), DS_DEPLOY_LOCK_HELD: '' };
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

// 1. 三个同时抢
const job = (i) => new Promise((resolve) => {
  const p = spawn(LOCKSH, ['bash', '-c', `echo "S $(date +%s%N)"; sleep 2; echo "E $(date +%s%N)"`], { env });
  let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => resolve({ i, code, out }));
});
const rs = await Promise.all([0, 1, 2].map(job));
const spans = rs.map((r) => ({ s: +(r.out.match(/^S (\d+)/m) || [])[1], e: +(r.out.match(/^E (\d+)/m) || [])[1] })).sort((a, b) => a.s - b.s);
check(rs.every((r) => r.code === 0) && spans.every((x) => x.s && x.e), '三个任务都跑完', rs.map((r) => r.code));
check(spans[0].e <= spans[1].s && spans[1].e <= spans[2].s, '一个做完下一个才开始，不重叠', spans.map((x) => [(x.s - spans[0].s) / 1e9, (x.e - spans[0].s) / 1e9].map((t) => t.toFixed(1))));
check(rs.filter((r) => /⏳ 发布排队/.test(r.out)).length === 2, '后来的两个打印"⏳ 发布排队"');
check(rs.filter((r) => /✓ 轮到发布了/.test(r.out)).length === 2, '排到的打印"✓ 轮到发布了"');

// 2. 拿着锁的进程里再调用：不能自己等自己（给 10 秒，超时就是死锁）
const nested = spawnSync(LOCKSH, ['bash', '-c', `${LOCKSH} echo inner-ok`], { env: { ...env, DEPLOY_LOCK_WAIT: '5' }, encoding: 'utf8', timeout: 10000 });
check(nested.status === 0 && /inner-ok/.test(nested.stdout), '拿着锁的进程里再调用不死锁', (nested.stdout + nested.stderr).trim().split('\n').at(-1));

// 3. 前面的一直不放，排队超时报错、不执行命令
const holder = spawn(LOCKSH, ['sleep', '6'], { env });
await new Promise((r) => setTimeout(r, 500));
const waited = spawnSync(LOCKSH, ['echo', 'should-not-run'], { env: { ...env, DEPLOY_LOCK_WAIT: '2' }, encoding: 'utf8', timeout: 15000 });
check(waited.status !== 0 && !/should-not-run/.test(waited.stdout) && /排队超过/.test(waited.stdout), '排队超时报错退出、不执行命令', waited.stdout.trim().split('\n').at(-1));
check(/sleep 6/.test(fs.readFileSync(env.DEPLOY_LOCK + '.who', 'utf8')), '锁文件旁边记着前面是谁');
holder.kill();

fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `失败 ${fails} 项` : '全部通过');
process.exit(fails ? 1 : 0);
