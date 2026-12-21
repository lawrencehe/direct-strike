#!/usr/bin/env node
// 硬规矩的强制检查（#371）：Claude Code 每次跑 Bash 命令之前调它（.claude/settings.json 的 PreToolUse hook）。
// 命中"拦"的规则直接拒绝，命中"问"的弹出来等负责人点同意；别的放行。规矩本身写在 CLAUDE.md 和各个 skill 里，这里只是把它们变成机器检查。
// 只看 Claude 直接敲的命令：ship.sh、deploy.sh、runner.mjs 这些脚本内部跑的命令不经过这里。
// 加规则：往 RULES 里加一条，在 tools/tests/claude-guard.mjs 里补"该拦的"和"不该拦的"各一例。
// 手动试：echo '{"tool_name":"Bash","tool_input":{"command":"git branch -D x"}}' | node .claude/hooks/guard.mjs
import { fileURLToPath } from 'node:url';

// 把一条命令按 && || ; | 和换行拆成几段，去掉每段前面的环境变量、sudo 之类，git 的 -C / -c 也去掉，方便按"这一段在跑什么程序"判断。
// 拆得很粗（不管引号），引号里的 ; 也会被拆开：宁可多拦，被拦时会说明是哪条规矩。
export function segments(cmd) {
  return cmd.split(/\n|&&|\|\||;|\|/).map((s) => {
    s = s.trim().replace(/^[({]\s*/, '');
    for (let prev; prev !== s;) {
      prev = s;
      s = s.replace(/^[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+/, '').replace(/^(?:sudo|time|nohup|exec|command)\s+/, '');
    }
    return s.replace(/^git\s+(?:-[Cc]\s+\S+\s+)+/, 'git ');
  }).filter(Boolean);
}
const words = (s) => s.split(/\s+/).map((w) => w.replace(/^["']|["']$/g, ''));
const RELAY_STOP = /^docker\s+(?:compose\b.*\s(?:up|down|restart|stop|rm|kill|build|pull|create|start|pause)\b|(?:container\s+)?(?:stop|restart|rm|kill|start|pause|update|rename)\b)/;
const WRITES = /(?:>>?|\btee\b|\bsed\s.*-i|^cp\b|^mv\b|^rm\b|^install\b|^truncate\b)/;
const READS = /^(?:cat|head|tail|less|more|bat|nl|xxd|od|strings|base64|grep|rg|awk|sed|cut|sort|cp|scp|rsync)\b/;

// 每条：id、拦还是问、出处、对一段命令（seg）和整条命令（cmd）的判断、给 Claude 和负责人看的说明。
export const RULES = [
  { id: 'relay-docker', act: 'deny', src: 'CLAUDE.md 红线',
    test: (seg, cmd) => RELAY_STOP.test(seg) && (/paseo-relay/.test(seg) || /\bcd\s+\S*paseo-relay/.test(cmd)),
    why: '不动 /home/donkey/paseo-relay/ 的 relay 服务和它的 Caddy 容器（不重启、不重建）。改了它的 Caddyfile 只用 caddy reload。' },
  { id: 'relay-caddyfile', act: 'ask', src: 'CLAUDE.md 红线',
    test: (seg, cmd) => WRITES.test(seg) && (/paseo-relay\/Caddyfile(?![.\w-])/.test(seg) || (/\bcd\s+\S*paseo-relay/.test(cmd) && /(?:^|[\s/"'])Caddyfile(?![.\w-])/.test(seg))),
    why: '改 relay 的 Caddyfile 要先问负责人，改完只 caddy reload。' },
  { id: 'mount-repo', act: 'deny', src: 'CLAUDE.md 红线',
    test: (seg) => /^docker\b/.test(seg) && (/(?:-v|--volume|--mount)\s*=?\s*\S*\/home\/donkey\/direct-strike\/?(?=[:,"'\s]|$)/.test(seg) || /(?:-v|--volume)\s*=?\s*["']?(?:\.|\$\(pwd\)|\$PWD|\$\{PWD\})["']?:/.test(seg)),
    why: '不把仓库整个目录挂进容器（会暴露 .git 和 refer/）。线上只挂 deploy.sh 同步出去的 /home/donkey/fps-site。' },
  { id: 'branch-delete', act: 'deny', src: 'CLAUDE.md 约定',
    test: (seg) => (/^git\s+branch\b/.test(seg) && words(seg).some((w) => w === '--delete' || /^-[a-zA-Z]*[dD][a-zA-Z]*$/.test(w)))
      || (/^git\s+push\b/.test(seg) && words(seg).slice(2).some((w) => w === '--delete' || w === '-d' || /^:\S/.test(w))),
    why: '分支本地和远端都不删除，保留历史。' },
  { id: 'tag-move', act: 'deny', src: '/deploy',
    test: (seg) => (/^git\s+tag\b/.test(seg) && words(seg).some((w) => /^(?:-f|--force|-d|--delete)$/.test(w)))
      || (/^git\s+push\b/.test(seg) && words(seg).some((w) => /^(?:-f|--force|--force-with-lease\S*)$/.test(w)) && /--tags\b|refs\/tags\/|\sv\d+\.\d+(?=\s|$)/.test(seg)),
    why: '不移动、不删除已发布的 tag（回滚靠它）；要打新 tag 用新版本号。' },
  { id: 'label-live', act: 'deny', src: 'CLAUDE.md 约定',
    test: (seg) => /^gh\s+issue\s+edit\b/.test(seg) && /--add-label\s*=?\s*\S*已上线/.test(seg),
    why: '"已上线"标签只由 ship.sh 在上线成功后打。' },
  { id: 'refer-delete', act: 'deny', src: 'CLAUDE.md 约定',
    test: (seg) => /^rm\b/.test(seg) && words(seg).slice(1).some((w) => /^(?:\.\/|\/home\/donkey\/direct-strike[^/\s]*\/)?refer(?:\/|$)/.test(w)),
    why: 'refer/ 是负责人的创意草图和参考图，不要删。' },
  { id: 'devlog-readonly', act: 'deny', src: '/analyze',
    test: (seg) => /direct-strike-data\/devlogs/.test(seg) && (/^(?:rm|mv|truncate)\b/.test(seg) || /(?:>>?|\btee\b|\bsed\s.*-i)[^|]*direct-strike-data\/devlogs/.test(seg)),
    why: '负责人真机录的原始数据（~/direct-strike-data/devlogs/）只读不改、不删。' },
  { id: 'oss-key', act: 'deny', src: '/macmini',
    test: (seg) => READS.test(seg) && /direct-strike\/oss\.ini/.test(seg),
    why: 'OSS 密钥不读出来。看状态用 tools/mac.sh oss-key status（只显示头尾和指纹）。' },
  { id: 'mac-admin', act: 'deny', src: '/macmini',
    test: (seg, cmd) => /(?:tools\/mac\.sh|\bssh\s+(?:-\S+\s+)*macmini)\b[\s\S]*\b(?:sudo|reboot|shutdown|brew\s+(?:install|uninstall|upgrade|update|remove|reinstall|tap|link))\b/.test(cmd),
    why: 'Mac mini 是合租的机器：不用 sudo，不动 Homebrew，不重启。' },
  { id: 'tripo-spend', act: 'ask', src: '/tripo、CLAUDE.md',
    test: (seg) => /^tripo\s+(?:make|redo|model\s+texture|anim\s+rig)\b/.test(seg) && !/--dry-run\b/.test(seg),
    why: (seg) => '这条命令会花 Tripo 积分：先报价（命令、模型、预计积分），负责人同意再跑。'
      + (/^tripo\s+make\b/.test(seg) && !/delight=true/.test(seg) ? '注意：没带 -p delight=true -p texture_version=v3.5，带贴图生成一律要加（#169）。' : '') },
  { id: 'ship-skip', act: 'ask', src: '/deploy',
    test: (seg) => /(?:^|\/)ship\.sh\b/.test(seg) && /--skip-(?:tests|verify)\b/.test(seg),
    why: '--skip-tests / --skip-verify 只在 tools/regress.sh 哪台都跑不成、已经在别处跑完全套时用，结果写进提交说明。' },
  { id: 'drive-share', act: 'ask', src: 'CLAUDE.md 约定',
    test: (seg) => /(?:^|\/)drive\.sh\s+share\b/.test(seg),
    why: '负责人说要分享才放进云盘的 share/；只是给负责人看的预览用 tools/drive.sh preview。' },
  { id: 'rig-force', act: 'ask', src: '/rig',
    test: (seg) => /(?:^|\/)rig\.sh\b/.test(seg) && /--force\b/.test(seg),
    why: 'rig.sh 的 --force 不要随便加：实测会造成接近 1 米的骨骼偏差。' },
];

// 返回 null（放行）或 { act: 'deny' | 'ask', hits: [规则 id], reason }；有"拦"的就拦，否则有"问"的就问。
export function check(input) {
  const cmd = input && input.tool_name === 'Bash' && input.tool_input && input.tool_input.command;
  if (typeof cmd !== 'string' || !cmd) return null;
  const hits = [];
  for (const seg of segments(cmd)) {
    for (const r of RULES) {
      if (hits.some((h) => h.id === r.id) || !r.test(seg, cmd)) continue;
      hits.push({ id: r.id, act: r.act, text: (typeof r.why === 'function' ? r.why(seg) : r.why) + '（出处：' + r.src + '）' });
    }
  }
  if (!hits.length) return null;
  const act = hits.some((h) => h.act === 'deny') ? 'deny' : 'ask';
  const shown = hits.filter((h) => h.act === act);
  // 拦下来的都是保护类的规矩：可以问，不能自己做（docs/conventions.md 的"规矩的种类，和规矩过时了怎么办"）
  const tail = act === 'deny' ? ' 确实需要做，或者觉得这条规矩过时了：说明理由问负责人，不自己执行、不换个写法绕过去。' : '';
  return { act, hits: shown.map((h) => h.id), reason: shown.map((h) => h.text).join(' ') + tail };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let raw = '';
  process.stdin.on('data', (d) => (raw += d));
  process.stdin.on('end', () => {
    let res = null;
    try { res = check(JSON.parse(raw)); } catch { /* 读不懂输入就放行，不让 hook 自己的毛病挡住正常工作 */ }
    if (res) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: res.act, permissionDecisionReason: '[硬规矩 ' + res.hits.join(', ') + '] ' + res.reason } }));
  });
}
