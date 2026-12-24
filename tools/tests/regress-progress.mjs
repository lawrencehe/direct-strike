// 在临时目录运行真实的测试入口，缩短报告间隔，不启动浏览器或连接执行机。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'regress-progress-'));
try {
  const dir = path.join(root, 'tools');
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.copyFileSync(new URL('../run-tests.mjs', import.meta.url), path.join(dir, 'run-tests.mjs'));
  fs.writeFileSync(path.join(dir, 'tests/sample.mjs'), `
    console.log('PASS only-in-log');
    await new Promise(resolve => setTimeout(resolve, 150));
    console.error('FAIL simulated');
    process.exitCode = 1;
  `);
  fs.writeFileSync(path.join(dir, 'tests/mac-link.mjs'), 'throw Error("手工项不该运行")');
  fs.writeFileSync(path.join(dir, 'start.mjs'), `
    const interval = globalThis.setInterval;
    globalThis.setInterval = (fn, ms) => {
      if (ms !== 30000) throw Error('默认间隔应为 30 秒');
      return interval(fn, 20);
    };
    await import('./run-tests.mjs');
  `);
  const r = spawnSync(process.execPath, ['tools/start.mjs'], { cwd: root, encoding: 'utf8', timeout: 5000 });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /进度 1\/1.*sample.*日志 [1-9]\d* 字节/);
  assert.doesNotMatch(r.stdout, /only-in-log/);
  assert.match(r.stdout, /FAIL simulated/);
  const file = path.join(dir, 'out/tests/summary.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8')).results;
  assert.ok(data[0].skipped);
  assert.deepEqual([data[1].ok, data[1].passes, data[1].fails], [false, 1, 1]);
  console.log('PASS 定时报告进度，保留失败退出码、跳过项和断言统计，不转发原始通过日志');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
