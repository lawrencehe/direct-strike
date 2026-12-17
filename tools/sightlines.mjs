#!/usr/bin/env node
// 高处能看见院子里多大面积（#333）：站在某一层（默认二楼，脚底 3 米）的每个能站人的位置往外看，
// 统计院子地面上"站着的人"（头 1.6 米或胸口 1.2 米露出来就算）有多少格被看见，按地图的区域分别算，再画一张图。
// 用来比改窗、加顶棚前后守方的视野；视线用游戏里 NPC 的那套（bots.hasLineOfSight），和实际一致。
//   tools/run.sh node tools/sightlines.mjs [--map maps/outpost.json] [--y 3] [--name 名字]
// 看的人：地图 assault.hold 范围里，这一层站得下、脚下有地板的位置（每 0.5 米一个）。
// 被看的：bounds 里地面上站得下的格子（每 1 米一个），hold 范围里的不算（那是贴着楼的最后几步，窗口正下方本来就都看得见）。
// 输出：tools/out/sight/<名字>.png（红 = 看得见，绿 = 看不见）和 .json
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { openGame, OUT } from './lib/game-page.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : d; };
const ROOT = new URL('../', import.meta.url).pathname;
const mapFile = path.resolve(ROOT, arg('map', 'maps/outpost.json'));
const Y = +arg('y', 3), name = arg('name', path.basename(mapFile, '.json') + '-y' + Y);
const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
if (!map.assault || !map.assault.hold) { console.error('错误: 地图没有 assault.hold（不是攻守地图）'); process.exit(2); }
const g = await openGame({ width: 640, height: 360, mapFile });
const p = g.page;
// 看的人和被看的格子
const setup = await p.evaluate(([Y, hold, b]) => {
  game.ui.show(null); game.input.locked = false;
  game.startMode('squad');
  const m = game.bots, R = Game.Config.player.radius, H = Game.Config.player.height;
  const free = (x, y, z) => { const box = new THREE.Box3(new THREE.Vector3(x - R, y + 0.05, z - R), new THREE.Vector3(x + R, y + H, z + R)); return !m.colliders.some((c) => Game.Physics.overlaps(box, c)); };
  const inHold = (x, z) => Math.abs(x - hold.x) <= hold.w / 2 && Math.abs(z - hold.z) <= hold.d / 2;
  const eyes = [], cells = [];
  for (let x = hold.x - hold.w / 2; x <= hold.x + hold.w / 2; x += 0.5) for (let z = hold.z - hold.d / 2; z <= hold.z + hold.d / 2; z += 0.5)
    if (free(x, Y, z) && (Y < 0.5 || !free(x, Y - 0.1, z))) eyes.push([x, z]);   // 脚下 0.1 米内有地板才算：矮一截的东西（外楼梯的护墙顶 2.8 米，够不着）不算这一层（#341）
  for (let x = b.minX + 0.5; x < b.maxX; x++) for (let z = b.minZ + 0.5; z < b.maxZ; z++) if (!inHold(x, z) && free(x, 0, z)) cells.push([x, z]);
  // 碰撞盒的占地（画图用）
  const boxes = m.colliders.filter((c) => c.min.y < 2.5 && c.max.y > 0.3 && c.max.x - c.min.x < 60 && c.max.z - c.min.z < 70).map((c) => [c.min.x, c.min.z, c.max.x, c.max.z, c.max.y]);
  window.__sl = { eyes, cells, eyeH: Y + Game.Config.player.eyeHeight };
  window.__see = (e, c) => { const m = game.bots, a = new THREE.Vector3(e[0], window.__sl.eyeH, e[1]); return m.hasLineOfSight(a, new THREE.Vector3(c[0], 1.6, c[1])) || m.hasLineOfSight(a, new THREE.Vector3(c[0], 1.2, c[1])); };
  return { eyes: eyes.length, cells, boxes };
}, [Y, map.assault.hold, map.bounds]);
// 先粗筛：每 4 格取一个格子，一个都看不到的位置（屋子深处）不用再算；看得多的排前面，后面一看到就停
const useful = await p.evaluate(() => {
  const { eyes, cells } = window.__sl, coarse = cells.filter((c, i) => i % 5 === 0);
  const sc = eyes.map((e) => coarse.reduce((n, c) => n + (window.__see(e, c) ? 1 : 0), 0));
  window.__sl.use = eyes.map((e, i) => [e, sc[i]]).filter((a) => a[1] > 0).sort((a, b) => b[1] - a[1]).map((a) => a[0]);
  return window.__sl.use.length;
});
const seen = [];
for (let i = 0; i < setup.cells.length; i += 150) {
  seen.push(...await p.evaluate(([i, n]) => window.__sl.cells.slice(i, i + n).map((c) => window.__sl.use.some((e) => window.__see(e, c))), [i, 150]));
}
// 一个人站一个位置能看见多少（抽样：位置每 1 米一个、格子每 3 个取一个）：上面的"看得见"是所有位置合起来的，一个人同时只能站一处
const per = await p.evaluate(() => {
  const { use, cells } = window.__sl, cs = cells.filter((c, i) => i % 3 === 0);
  const es = use.filter((e) => Number.isInteger(e[0]) && Number.isInteger(e[1]));
  const sc = es.map((e) => cs.reduce((n, c) => n + (window.__see(e, c) ? 1 : 0), 0) / cs.length);
  const k = sc.indexOf(Math.max(...sc));
  return { n: es.length, avg: sc.reduce((a, b) => a + b, 0) / Math.max(1, sc.length), max: sc[k] || 0, at: es[k] || null };
});
const problems = g.problems.slice();
await g.close();
const cells = setup.cells.map((c, i) => ({ x: c[0], z: c[1], seen: seen[i] }));
const pct = (l) => l.length ? Math.round(100 * l.filter((c) => c.seen).length / l.length) : 0;
const rows = [{ name: '整个院子', n: cells.length, pct: pct(cells) }];
for (const r of map.regions || []) {
  const l = cells.filter((c) => Math.abs(c.x - r.x) <= r.w / 2 && Math.abs(c.z - r.z) <= r.d / 2);
  if (l.length) rows.push({ id: r.id, name: r.name, n: l.length, pct: pct(l) });
}
console.log(map.name + '：脚底 ' + Y + ' 米的位置 ' + setup.eyes + ' 个（看得到外面的 ' + useful + ' 个），院子里能站人的格子 ' + cells.length + ' 个');
console.log('  一个人站一处：平均看得见 ' + Math.round(per.avg * 100) + '%，最好的位置（x ' + (per.at ? per.at[0] + '，z ' + per.at[1] : '-') + '）看得见 ' + Math.round(per.max * 100) + '%（抽样 ' + per.n + ' 个位置）');
for (const r of rows) console.log('  ' + r.name.padEnd(10, '　') + ' 看得见 ' + String(r.pct).padStart(3) + '%  （' + r.n + ' 格）');
// 图
const b = map.bounds, S = 14, X = (x) => ((x - b.minX) * S + 10).toFixed(1), Z = (z) => ((z - b.minZ) * S + 40).toFixed(1);
const W = (b.maxX - b.minX) * S + 20, Hh = (b.maxZ - b.minZ) * S + 70;
let svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + Hh + '" font-family="Noto Sans CJK SC, sans-serif"><rect width="100%" height="100%" fill="#f4f2ec"/>';
svg += '<text x="10" y="26" font-size="18" font-weight="bold" fill="#222">' + name + '：从脚底 ' + Y + ' 米的位置看院子，看得见 ' + rows[0].pct + '%</text>';
for (const c of cells) svg += '<rect x="' + X(c.x - 0.5) + '" y="' + Z(c.z - 0.5) + '" width="' + S + '" height="' + S + '" fill="' + (c.seen ? '#e53935' : '#43a047') + '" fill-opacity="' + (c.seen ? 0.55 : 0.45) + '"/>';
for (const [x0, z0, x1, z1, top] of setup.boxes) svg += '<rect x="' + X(x0) + '" y="' + Z(z0) + '" width="' + ((x1 - x0) * S).toFixed(1) + '" height="' + ((z1 - z0) * S).toFixed(1) + '" fill="' + (top > 2 ? '#3c4046' : '#8d8f93') + '"/>';
const h = map.assault.hold;
svg += '<rect x="' + X(h.x - h.w / 2) + '" y="' + Z(h.z - h.d / 2) + '" width="' + h.w * S + '" height="' + h.d * S + '" fill="none" stroke="#1565c0" stroke-width="2" stroke-dasharray="6 4"/>';
svg += '<text x="10" y="' + (Hh - 10) + '" font-size="13" fill="#333">红 = 楼上看得见站着的人，绿 = 看不见；深灰 = 高过 2 米的墙和箱子，浅灰 = 矮掩体；蓝框里是守区，不算。上北下南</text></svg>';
const dir = path.join(OUT, 'sight');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, name + '.svg'), svg);
fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify({ map: map.name, y: Y, eyes: setup.eyes, per, rows }, null, 1));
if (process.platform === 'darwin') await (await import('sharp')).default(path.join(dir, name + '.svg')).png().toFile(path.join(dir, name + '.png'));
else execFileSync('rsvg-convert', ['-o', path.join(dir, name + '.png'), path.join(dir, name + '.svg')]);
console.log('图: tools/out/sight/' + name + '.png');
console.log('页面报错 ' + problems.length + ' 条' + (problems.length ? '：' + problems.slice(0, 3).join(' | ') : ''));
process.exit(problems.length ? 1 : 0);
