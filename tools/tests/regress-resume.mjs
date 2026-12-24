// #379：只用临时仓库和假执行机，覆盖混合失败、断线、补测和快照失效。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

import { collectShard, summarizeShards } from '../gh/test-results.mjs';

const jobs = [{ only: ['a', 'b'] }, { only: ['c'] }];
const success = { name: 'a', ok: true };
for (const failure of [true, false]) for (const absent of [true, false]) {
  const shards = new Map();
  shards.set(0, collectShard(jobs[0].only, failure ? 1 : 0, { results: [success, { name: 'b', ok: !failure }] }));
  if (!absent) shards.set(1, collectShard(['c'], 0, { results: [{ name: 'c', ok: true }] }));
  const s = summarizeShards(jobs, shards);
  assert.equal(s.code, failure ? 1 : absent ? 3 : 0);
  assert.deepEqual(s.missing, absent ? ['c'] : []);
}
console.log('PASS GitHub 分组通过、失败、缺组和失败同时缺组');
for (const rows of [null, {}, { results: [] }, { results: [success, success] }]) {
  assert.deepEqual(collectShard(['a'], 0, rows).missing, ['a']);
}
assert.deepEqual(collectShard(['a', 'b'], 0, { results: [success] }).missing, ['b']);
assert.deepEqual(collectShard(['a'], 1, { results: [success] }).missing, ['a']);
assert.equal(collectShard(['a'], null, { results: [{ name: 'a', ok: false }] }).results[0].ok, false);
console.log('PASS 缺报告、重复、少项或退出码矛盾不放行，缺退出码仍保留失败');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-resume-'));
const run = (rc, ...args) => {
  const r = spawnSync('bash', ['tools/regress.sh', ...args], { cwd: root, encoding: 'utf8', timeout: 15000 });
  assert.equal(r.status, rc, r.stdout + r.stderr);
  return r.stdout + r.stderr;
};
try {
  fs.mkdirSync(path.join(root, 'tools/tests'), { recursive: true });
  const put = (name, data) => fs.writeFileSync(path.join(root, name), data);
  for (const f of ['regress.sh', 'regress.mjs', 'run-tests.mjs']) {
    const src = new URL('../' + f, import.meta.url);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(root, 'tools', f));
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  put('.gitignore', 'tools/out/\n');
  put('tools/runners.conf', 'TESTS_ON="local fallback"\n');
  put('tools/tests/a.mjs', 'console.log("PASS a")');
  put('tools/tests/b.mjs', 'if (!process.env.RECHECK) { console.error("FAIL b"); process.exitCode=1 }');
  put('tools/tests/c.mjs', 'console.log("PASS c")');
  // 模拟远端在 a、b 已上报后断线，最终报告来不及回传。
  put('tools/astra.sh', `#!/bin/bash
if [ -n "$BROKEN" ]; then
  id=\${!#}
  echo "[checkpoint $id] "'{"plan":["a","b","c"]}'
  echo "[checkpoint $id] "'{"name":"a","ok":true}'
  if [ "$BROKEN" = mixed ]; then echo "[checkpoint $id] "'{"name":"b","ok":false}'; fi
  exit 255
fi
"$@"
rc=$?
mkdir -p tools/out/astra
cp -R tools/out/tests tools/out/astra/
exit $rc
`);
  fs.chmodSync(path.join(root, 'tools/astra.sh'), 0o700);
  const state = () => JSON.parse(fs.readFileSync(path.join(root, 'tools/out/regress/checkpoint.json')));
  const original = process.env.RECHECK;
  delete process.env.RECHECK;
  assert.match(run(1), /FAIL b/);
  process.env.RECHECK = '1';
  const retry = run(0, '--retry-failed');
  assert.match(retry, /✓ +b /);
  assert.doesNotMatch(retry, /✓ +[ac] /);
  console.log('PASS 失败项单独复测，不重复已通过项');
  assert.equal(state().attempts[0].done.b, false);
  assert.match(fs.readFileSync(path.join(root, 'tools/out/regress', state().attempts[0].id, 'b.log'), 'utf8'), /FAIL b/);
  put('tools/runners.conf', 'TESTS_ON="astra local"\n');
  process.env.BROKEN = 'mixed';
  const mixed = run(1);
  assert.match(mixed, /测试失败：b/);
  assert.match(mixed, /结果缺失：c/);
  assert.doesNotMatch(mixed, /在 local/);
  delete process.env.BROKEN;
  assert.match(run(3, '--retry-failed'), /结果缺失：c/);
  assert.match(run(0, '--resume'), /本次补测：c/);
  assert.deepEqual(state().done, { a: true, b: true, c: true });
  console.log('PASS 断线前已失败不换机，单项通过仍报告缺项，补齐后通过');
  process.env.BROKEN = 'partial';
  assert.match(run(3), /结果缺失：b、c/);
  delete process.env.BROKEN;
  assert.match(run(2, '--on', 'local', '--resume'), /执行机与断点不一致/);
  put('new-file', 'new');
  assert.match(run(2, '--resume'), /代码快照已变化/);
  fs.unlinkSync(path.join(root, 'new-file'));
  assert.match(run(0, '--resume'), /本次补测：b、c/);
  assert.match(run(2, '--resume'), /没有符合条件/);
  console.log('PASS 拒绝换机拼接和未跟踪文件变化，忽略旧汇总，只补未完成项');
  put('tools/astra.sh', '#!/bin/bash\nexit 255\n');
  assert.match(run(0), /在 local 上跑/);
  assert.equal(state().runner, 'local');
  console.log('PASS 未收到任何测试结果时仍按配置换机');
  if (original == null) delete process.env.RECHECK; else process.env.RECHECK = original;
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
