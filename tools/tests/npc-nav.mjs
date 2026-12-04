// #92 的针对性测试：NPC 寻路（js/nav.js，格子 + A*）
//   1. 寻路格子建好了，耗时多少（开发机没有 GPU，只看数量级）
//   2. 负责人遇到的死角：卡车（TR1）和集装箱 C5 拼成的 L 形凹角，NPC 在角里、要去的地方在另一侧。
//      先关掉寻路（mgr.nav = null，等于原来的直线走 + 卡住绕一下）跑一遍，应该卡在角里；再开着寻路跑，应该走到
//      再按 #92 原来的复现方法（从 (0,0) 掩体里出发）走 5 次
//   3. 算出的路线：每一段直线都走得通，绕开 C5，不穿墙
//   4. 能算到中央平台顶上（走楼梯），路线的高度一路按台阶上去
//   4b. 集装箱顶（#141、#144）：C4、C5 挂着直梯，搜索玩家在箱顶上的位置时 NPC 爬梯子上去；巡逻点 N30、N31 在箱顶上，巡逻也能上去
//       （每道梯子的爬法细节在 tools/tests/ladder.mjs）
//   5. 随机抽 N 对能走到的点，NPC 按搜索走过去，都要在限定时间内到（统计成功率和耗时）
// 玩家放到地图外面（看不见、听不见），不推玩家的 update（同 npc-loadout-scan.mjs）。
// 用法（在仓库根目录）：node tools/tests/npc-nav.mjs
// 截图在 tools/out/tests/npc-nav-corner.jpg：俯视看 NPC 绕出死角后的位置
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
const OUT = new URL('../out/tests/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const g = await openGame({ width: 960, height: 540 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => {
  Game.Config.bots.situation.on = false;   // 这里测巡逻 / 搜索本身，不让 NPC 自己找目标（#216，见 npc-engage.mjs）
  game.ui.show(null);
  game.input.locked = false;
  game.startMode('duel');
  Game.Config.bots.skill.effects.searchTime.range = [60, 60];      // 测试里不让搜索中途结束
  Game.Config.bots.skill.effects.grenadeChance.range = [0, 0];
  const park = () => {
    game.player.alive = true;
    game.player.position.set(400, 0, 400);
    game.camera.position.set(400, 1.6, 400); game.camera.updateMatrixWorld();
  };
  window.tick = (sec, step = 1 / 60) => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      game.camera.updateMatrixWorld();
      game.bots.update(step);
      game.input.endFrame();
    }
  };
  // 放一个 NPC 在 (x, z)，搜索去 (tx, tz)，最多 limit 秒；返回走到没有、用了多久、最后在哪
  // 去箱顶这类高处：ty 是目标脚下高度，到了要求水平 1.5 米内、高度差 0.3 以内
  window.climb = (x, z, tx, ty, tz, mode, limit = 25) => {
    const m = game.bots;
    m.bots.forEach((b) => b.dispose());
    m.bots = [];
    m.pickGuns = () => ({ rifle: 'ak', pistol: 'beretta' });
    park();
    const b = m.spawnBot(Game.Bots.levelStats('average'), null);
    b.protect = 0;
    b.pos.set(x, 0, z); b.vel.set(0, 0, 0); b.updateBox();
    if (mode === 'search') {
      b.reachedSpot = (d) => d < 1;
      b.startSearch(new THREE.Vector3(tx, ty, tz));
      b.sinceSeen = 0;
    } else {
      b.state = 'patrol';
      b.waypoint = { x: tx, y: ty, z: tz };
      m.nextNavPoint = () => ({ x: tx, y: ty, z: tz });   // 到了也别换别的点
    }
    let t = 0, maxY = 0;
    const done = () => Math.hypot(b.pos.x - tx, b.pos.z - tz) < 1.5 && Math.abs(b.pos.y - ty) < 0.3;
    while (t < limit && !done()) { tick(0.25); t += 0.25; maxY = Math.max(maxY, b.pos.y); }
    return { ok: done(), t, at: [+b.pos.x.toFixed(2), +b.pos.y.toFixed(2), +b.pos.z.toFixed(2)], maxY: +maxY.toFixed(2), state: b.state };
  };
  window.walk = (x, z, tx, tz, limit = 20) => {
    const m = game.bots;
    m.bots.forEach((b) => b.dispose());
    m.bots = [];
    m.pickGuns = () => ({ rifle: 'ak', pistol: 'beretta' });
    park();
    const b = m.spawnBot(Game.Bots.levelStats('average'), null);
    b.protect = 0;
    b.pos.set(x, 0, z); b.vel.set(0, 0, 0); b.updateBox();
    b.reachedSpot = (d) => d < 1;   // 必须真走到（原逻辑 5 米内看得见就算查看过，会转去别的搜索点）
    b.startSearch(new THREE.Vector3(tx, 0, tz));
    b.sinceSeen = 0;
    let t = 0;
    const done = () => Math.hypot(b.pos.x - tx, b.pos.z - tz) < 2;
    while (t < limit && !done()) { tick(0.25); t += 0.25; }
    return { ok: done(), t, at: [+b.pos.x.toFixed(2), +b.pos.z.toFixed(2)], state: b.state };
  };
});

// 1. 格子
const info = await p.evaluate(() => ({ nodes: game.bots.nav.count, ms: +game.bots.nav.buildMs.toFixed(0) }));
check(info.nodes > 5000, '寻路格子建好了', info);

// 2. 死角：卡车 x 14.25~16.75, z -8.15~-0.45；C5 x 8.5~14.5, z -1.22~1.22，拼成朝西北开口的 L 形角。
//    NPC 在角里 (13.9, -2.7)，要去东南方向 C5 另一侧的 (16, 3)：直线方向正对着 C5 和卡车
const corner = { x: 13.9, z: -2.7, tx: 16, tz: 3 };
const before = await p.evaluate((c) => {
  const nav = game.bots.nav;
  game.bots.nav = null;   // 关掉寻路 = 原来的直线走
  const r = walk(c.x, c.z, c.tx, c.tz, 15);
  game.bots.nav = nav;
  return r;
}, corner);
// 对照只记录不判定：不寻路的 NPC 有时也能蹭出来
console.log('对照（不寻路）', before.ok ? '这次蹭出来了' : '卡在角里', JSON.stringify(before));
const after = await p.evaluate((c) => walk(c.x, c.z, c.tx, c.tz, 15), corner);
check(after.ok, '寻路：NPC 绕出死角走到另一侧', after);
await p.evaluate(() => {
  game.camera.position.set(12, 22, 0); game.camera.lookAt(12, 0, 0.5); game.camera.updateMatrixWorld();
});
await p.waitForTimeout(800);
await p.screenshot({ path: OUT + 'npc-nav-corner.jpg', type: 'jpeg', quality: 80 });

// 2b. #92 原来的复现：(0, 0) 在掩体里，NPC 出生后被随机推到某一边，去 (-9, 16.5)，以前有时贴着掩体一直不动
const orig = [];
for (let k = 0; k < 5; k++) orig.push(await p.evaluate(() => walk(0, 0, -9, 16.5, 20)));
check(orig.every((r) => r.ok), '#92 原复现：从 (0,0) 出发 5 次都走到 (-9, 16.5)', orig.map((r) => r.ok ? r.t : r.at));

// 3. 路线本身
const route = await p.evaluate((c) => {
  const nav = game.bots.nav;
  const path = nav.findPath({ x: c.x, y: 0, z: c.z }, { x: c.tx, y: 0, z: c.tz });
  if (!path) return null;
  let a = { x: c.x, y: 0, z: c.z }, clear = true;
  for (const q of path) {
    // 第一段从 NPC 实际位置出发，它可能比算路的半径更贴墙，用实际半径查
    // 从箱顶 / 平台边上往下跳（#141）：walkable 按"一路走过去"查，离开箱顶那一下贴着箱子算挡路，跳下去的段单独认
    const drop = a.y > 0.5 && (() => { const h = nav.standAt(q.x, q.z, a.y); return h !== null && h < a.y - 0.5; })();
    // 爬梯子的段（#144）不是走过去的，不查
    if (!q.ladder && !nav.walkable(a.x, a.y, a.z, q.x, q.z) && !drop && !(a.x === c.x && nav.standAt(q.x, q.z, 0) !== null)) clear = false;
    a = q;
  }
  const westOfC5 = path.some((q) => q.x < 8.6);   // 往西绕过 C5 的西头（东边卡车和墙之间太窄）
  const overRoof = path.some((q) => q.y > 2.5);    // 或者爬梯子翻过 C5 顶上（#144）
  return { n: path.length, clear, westOfC5, overRoof, path: path.map((q) => [+q.x.toFixed(1), +q.y.toFixed(1), +q.z.toFixed(1)]) };
}, corner);
check(route && route.clear && (route.westOfC5 || route.overRoof), '路线每段走得通、绕过 C5（从西头绕或爬梯子翻过箱顶）', route);

// 4. 中央平台顶上（训练场出生点 R1 在平台上）
const plat = await p.evaluate(() => {
  const r = game.world.rangeSpawn, nav = game.bots.nav;
  const t0 = performance.now();
  const path = nav.findPath({ x: 0, y: 0, z: -12 }, { x: r.x, y: r.y, z: r.z }, 1);
  const ms = performance.now() - t0;
  return path && { end: +path[path.length - 1].y.toFixed(2), want: r.y, n: path.length, ms: +ms.toFixed(1) };
});
check(plat && Math.abs(plat.end - plat.want) < 0.2, '能算到中央平台顶上（走楼梯）', plat);

// 4b. 集装箱顶（#141）
const roofs = await p.evaluate(() => game.world.navPoints.filter((n) => n.y > 2));
check(roofs.length === 2, '箱顶上有两个巡逻点（N30、N31）', roofs);
for (const r of roofs) {
  const path = await p.evaluate((r) => {
    const q = game.bots.nav.findPath({ x: 0, y: 0, z: r.z > 0 ? -12 : 12 }, r, 1);
    return q && +q[q.length - 1].y.toFixed(2);
  }, r);
  check(path !== null && Math.abs(path - r.y) < 0.2, `能算到箱顶 (${r.x}, ${r.z})`, path);
  const s = await p.evaluate((r) => climb(0, r.x < 0 ? -10 : 10, r.x, r.y, r.z, 'search'), r);
  check(s.ok, `搜索：玩家最后在箱顶 (${r.x}, ${r.z})，NPC 爬梯子上去`, s);
  const w = await p.evaluate((r) => climb(r.x < 0 ? -4 : 4, r.x < 0 ? 8 : -8, r.x, r.y, r.z, 'patrol'), r);
  check(w.ok, `巡逻：NPC 走到箱顶的巡逻点 (${r.x}, ${r.z})`, w);
}

// 5. 随机点对：从能走到的节点里抽，8 米以上
const N = 16;
const pairs = await p.evaluate((N) => {
  const nav = game.bots.nav, out = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  while (out.length < N) {
    const a = Math.floor(rnd() * nav.count), b = Math.floor(rnd() * nav.count);
    if (nav.nh[a] > 0.05 || nav.nh[b] > 0.05) continue;   // 都在地面上
    const P = (n) => ({ x: nav.x0 + nav.ni[n] * nav.cell, z: nav.z0 + nav.nj[n] * nav.cell });
    const A = P(a), B = P(b);
    if (Math.abs(A.x) > 17 || Math.abs(B.x) > 17 || Math.abs(A.z) > 23 || Math.abs(B.z) > 23) continue;   // 场地里面
    if (Math.hypot(A.x - B.x, A.z - B.z) < 8) continue;
    if (!nav.findPath({ ...A, y: 0 }, { ...B, y: 0 })) continue;
    out.push([A.x, A.z, B.x, B.z]);
  }
  return out;
}, N);
let ok = 0;
const slow = [];
for (const [x, z, tx, tz] of pairs) {
  const r = await p.evaluate(([x, z, tx, tz]) => walk(x, z, tx, tz, 30), [x, z, tx, tz]);
  if (r.ok) ok++; else slow.push({ from: [x, z], to: [tx, tz], ...r });
}
check(ok === N, `随机 ${N} 对点 NPC 都走到了`, { ok, fail: slow });

const ms = await p.evaluate(() => {
  const nav = game.bots.nav, t0 = performance.now();
  for (let k = 0; k < 20; k++) nav.findPath({ x: -15, y: 0, z: -21 }, { x: 15, y: 0, z: 21 });
  return +((performance.now() - t0) / 20).toFixed(1);
});
console.log('对角穿过整张图算一次路', ms, 'ms（开发机）');

check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
console.log(fails ? `失败 ${fails} 项` : '全部通过');
process.exit(fails ? 1 : 0);
