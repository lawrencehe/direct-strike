// 硬规矩的强制检查（#371）：.claude/hooks/guard.mjs 该拦的拦、该问的问、正常命令放行；.claude/settings.json 接上了它。
// 每条规则至少一例命中、一例长得像但不该命中的。用法：node tools/tests/claude-guard.mjs（纯 node，不开浏览器，1 秒）
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, RULES } from '../../.claude/hooks/guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let fails = 0;
const ok = (cond, name, v) => { if (!cond) fails++; console.log(cond ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };
const run = (command) => check({ tool_name: 'Bash', tool_input: { command } });

// [命令, 期望：'deny' | 'ask' | null, 期望命中的规则]
const CASES = [
  ['cd /home/donkey/paseo-relay && docker compose up -d', 'deny', 'relay-docker'],
  ['docker restart paseo-relay-caddy-1', 'deny', 'relay-docker'],
  ['docker compose -f /home/donkey/paseo-relay/docker-compose.yml down', 'deny', 'relay-docker'],
  ['docker logs paseo-relay-caddy-1 --since 10m', null],
  ['docker exec paseo-relay-caddy-1 caddy reload --config /etc/caddy/Caddyfile', null],
  ['cd /home/donkey/fps-conf && docker compose up -d', null],
  ['docker ps', null],

  ['cat deploy/Caddyfile >> /home/donkey/paseo-relay/Caddyfile', 'ask', 'relay-caddyfile'],
  ['cd /home/donkey/paseo-relay && sed -i s/a/b/ Caddyfile', 'ask', 'relay-caddyfile'],
  ['cp /home/donkey/paseo-relay/Caddyfile.bak-20261201 /home/donkey/paseo-relay/Caddyfile', 'ask', 'relay-caddyfile'],
  ['grep game.lightup /home/donkey/paseo-relay/Caddyfile', null],
  ['sed -i s/a/b/ deploy/Caddyfile', null],

  ['docker run -d -v /home/donkey/direct-strike:/srv caddy', 'deny', 'mount-repo'],
  ['docker run --mount type=bind,source=/home/donkey/direct-strike,target=/srv caddy', 'deny', 'mount-repo'],
  ['docker run -v $(pwd):/srv caddy', 'deny', 'mount-repo'],
  ['docker run -d -v /home/donkey/fps-site:/srv caddy', null],
  ['docker run -v /home/donkey/direct-strike/tools/out:/out img', null],

  ['git branch -D v1.30-old', 'deny', 'branch-delete'],
  ['git -C /home/donkey/direct-strike branch -d v1.30-old', 'deny', 'branch-delete'],
  ['git push origin --delete v1.30-old', 'deny', 'branch-delete'],
  ['git push origin :v1.30-old', 'deny', 'branch-delete'],
  ['git branch --show-current', null],
  ['git branch -a', null],
  ['git push -u origin v1.32-hard-rules', null],
  ['git push origin HEAD:refs/heads/v1.32-x', null],
  ['git worktree remove /home/donkey/direct-strike-issue-5', null],

  ['git tag -f v1.31', 'deny', 'tag-move'],
  ['git tag -d v1.31', 'deny', 'tag-move'],
  ['git push --force origin v1.31', 'deny', 'tag-move'],
  ['git push --force-with-lease origin v1.32-hard-rules', null],
  ['git tag --sort=-v:refname', null],
  ['git tag -a v1.33 -m x', null],
  ['git push origin v1.33', null],

  ['gh issue edit 51 --add-label 已上线', 'deny', 'label-live'],
  ['gh issue edit 51 --add-label 待验收 --remove-label Claude处理中', null],

  ['rm -rf refer/guns', 'deny', 'refer-delete'],
  ['rm -rf /home/donkey/direct-strike/refer', 'deny', 'refer-delete'],
  ['rm tools/out/refer-test.png', null],
  ['tools/drive.sh refer pull', null],
  ['ls refer/guns', null],

  ['rm -rf ~/direct-strike-data/devlogs/20261113-053518-c894f9', 'deny', 'devlog-readonly'],
  ['echo x > ~/direct-strike-data/devlogs/a/map.json', 'deny', 'devlog-readonly'],
  ['cp ~/direct-strike-data/devlogs/3f2a/map.json maps/yard.json', null],
  ['node tools/devlog/analyze.mjs c894f9 --at 12.5', null],

  ['cat ~/.config/direct-strike/oss.ini', 'deny', 'oss-key'],
  ['stat ~/.config/direct-strike/oss.ini', null],
  ['tools/mac.sh oss-key status', null],

  ['tools/mac.sh sudo ls', 'deny', 'mac-admin'],
  ['ssh macmini "cd x && brew install foo"', 'deny', 'mac-admin'],
  ['tools/mac.sh doctor --quick', null],
  ['sudo apt-get install -y jq', null],

  ['tripo make refer/props/a.jpg --model H3.1 -p delight=true -p texture_version=v3.5 --json --yes', 'ask', 'tripo-spend'],
  ['export TRIPO_CLIENT_APP=claude; tripo anim rig a.glb --json --yes', 'ask', 'tripo-spend'],
  ['TRIPO_CLIENT_APP=claude tripo redo', 'ask', 'tripo-spend'],
  ['tripo make refer/props/a.jpg --model H3.1 --dry-run --json', null],
  ['tripo anim check a.glb -o out --json --yes', null],
  ['tripo balance', null],

  ['tools/ship.sh -m msg.txt -c 51 --tag --skip-tests', 'ask', 'ship-skip'],
  ['cd /home/donkey/direct-strike-issue-5 && tools/ship.sh -c 5 --skip-verify', 'ask', 'ship-skip'],
  ['tools/ship.sh -v v1.33 -m msg.txt -c 51 --tag', null],

  ['tools/drive.sh share tools/out/preview/truck', 'ask', 'drive-share'],
  ['tools/drive.sh preview assets/models/props/truck.glb', null],
  ['tools/drive.sh push maps/yard', null],

  ['tools/rig.sh add-anim a.glb b.fbx --name Jump -o c.glb --force', 'ask', 'rig-force'],
  ['tools/rig.sh add-anim a.glb b.fbx --name Jump -o c.glb', null],

  ['git status --short && node tools/docs-index.mjs', null],
  ['git commit -F /tmp/msg.txt && git push -u origin v1.32-x', null],
];
for (const [command, want, id] of CASES) {
  const r = run(command);
  ok((r ? r.act : null) === want && (!id || r.hits.includes(id)), (want || '放行') + '  ' + command, r && r.hits);
}

// 拦和问同时命中：拦优先
const both = run('tools/ship.sh --skip-tests; git branch -D x');
ok(both && both.act === 'deny' && both.hits.join() === 'branch-delete', '同时命中时拦优先', both && both.hits);
// 带贴图生成没加去光照参数：问的时候提醒
const nd = run('tripo make a.jpg --model H3.1 --json --yes');
ok(nd && /delight=true/.test(nd.reason), 'tripo make 没带 delight=true 时提醒');
// 每条规则都有命中的例子
const covered = new Set(CASES.map((c) => c[2]).filter(Boolean));
ok(RULES.every((r) => covered.has(r.id)), '每条规则都有测试例子', RULES.map((r) => r.id).filter((i) => !covered.has(i)));
// 不是 Bash、读不懂的输入：放行
ok(check({ tool_name: 'Edit', tool_input: { file_path: 'x' } }) === null && check(null) === null, '别的工具和空输入放行');

// 真的按 hook 的方式跑一遍：标准输入给 JSON，标准输出是 Claude Code 认的格式
const hook = (stdin) => spawnSync(process.execPath, [path.join(ROOT, '.claude/hooks/guard.mjs')], { input: stdin, encoding: 'utf8' });
const d = hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git branch -D x' } }));
let out = null; try { out = JSON.parse(d.stdout); } catch {}
ok(d.status === 0 && out && out.hookSpecificOutput.hookEventName === 'PreToolUse' && out.hookSpecificOutput.permissionDecision === 'deny', '命令行：命中时输出 deny', d.stdout.slice(0, 80));
const p = hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git status' } }));
ok(p.status === 0 && p.stdout === '', '命令行：放行时不输出');
const bad = hook('不是 JSON');
ok(bad.status === 0 && bad.stdout === '', '命令行：输入坏了也放行、不报错');

// 设置文件：JSON 没坏（坏了整份设置都不生效），hook 接上了
let st = null; try { st = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8')); } catch {}
const pre = st && st.hooks && st.hooks.PreToolUse && st.hooks.PreToolUse.find((h) => h.matcher === 'Bash');
ok(!!pre && pre.hooks.some((h) => h.type === 'command' && /\.claude\/hooks\/guard\.mjs/.test(h.command)), '.claude/settings.json 的 PreToolUse(Bash) 接了 guard.mjs');
ok(!!st && Array.isArray(st.permissions.deny) && st.permissions.deny.length > 0 && st.env.TRIPO_CLIENT_APP === 'claude', '.claude/settings.json 有 deny 规则和 TRIPO_CLIENT_APP');

console.log(fails ? '失败 ' + fails + ' 项' : '全部通过');
process.exit(fails ? 1 : 0);
