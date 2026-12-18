#!/usr/bin/env node
// 检查 docs/ideas.md、docs/todo.md 这两页索引和 GitHub 对不对得上（规约见 docs/conventions.md 的"文档规约"，#360）：
//   开着的 想法 issue 都在 ideas.md 里；开着的 bug / 需求 / 待确认 和没打标签的 issue 都在 todo.md 里；
//   两页里列的 issue 没有已经关掉的。对不上就列出来、退出码 1。/wrap 和 /deploy 整理文档时跑。
// 用法（在仓库根目录）：node tools/docs-index.mjs        需要 gh 已登录
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const open = JSON.parse(execFileSync('gh', ['issue', 'list', '--state', 'open', '--limit', '500', '--json', 'number,title,labels'], { cwd: ROOT, encoding: 'utf8' }))
  .map((x) => ({ n: x.number, t: x.title, lab: x.labels.map((l) => l.name) }))
  .filter((x) => !x.lab.includes('Claude处理中'));   // 正在做的这一条不用进待办：做完就关了
const openSet = new Set(JSON.parse(execFileSync('gh', ['issue', 'list', '--state', 'open', '--limit', '500', '--json', 'number'], { cwd: ROOT, encoding: 'utf8' })).map((x) => x.number));
// 索引里的条目：表格行开头的 "| #123 |"
const listed = (file) => new Set([...fs.readFileSync(path.join(ROOT, 'docs', file), 'utf8').matchAll(/^\| #(\d+) \|/gm)].map((m) => +m[1]));
const ideas = listed('ideas.md'), todo = listed('todo.md');
const isIdea = (x) => x.lab.includes('想法');
let bad = 0;
const report = (title, list) => { if (!list.length) return; bad += list.length; console.log('✗ ' + title); for (const l of list) console.log('    ' + l); };
report('开着的 想法 issue 不在 docs/ideas.md 里：', open.filter((x) => isIdea(x) && !ideas.has(x.n)).map((x) => '#' + x.n + ' ' + x.t));
report('开着的 issue 不在 docs/todo.md 里：', open.filter((x) => !isIdea(x) && !todo.has(x.n)).map((x) => '#' + x.n + ' [' + x.lab.join(',') + '] ' + x.t));
report('docs/ideas.md 里列的 issue 已经关了或不是想法了（删掉这一行）：', [...ideas].filter((n) => !openSet.has(n) || (open.find((x) => x.n === n) && !isIdea(open.find((x) => x.n === n)))).map((n) => '#' + n));
report('docs/todo.md 里列的 issue 已经关了（删掉这一行）：', [...todo].filter((n) => !openSet.has(n)).map((n) => '#' + n));
console.log(bad ? '索引和 GitHub 有 ' + bad + ' 处对不上' : '✓ ideas.md（' + ideas.size + ' 条）、todo.md（' + todo.size + ' 条）和 GitHub 对得上');
process.exit(bad ? 1 : 0);
