// 轮胎障碍物的针对性测试（#219、#224）：
// - 地图的 tires 点位用轮胎模型（tire-car-worn / tire-steel-rim / tire-truck-heavy.glb）摆一片：至少 3 个轮胎，都在点位 1 米半径里
// - 是障碍物不是掩体：每堆不超过 0.72 米（跳得上去，挡不住蹲着的人），碰撞方块也一样矮
// - 两侧都留路：东西两边到最近的别的碰撞盒至少 0.9 米（人宽 0.6）
// - 同一点位重新开一局摆法一样（种子随机）
// - 截图：tools/out/tests/tires/*.png
// 用法（在仓库根目录）：node tools/tests/tires.mjs
import fs from 'node:fs';
import path from 'node:path';
import { openGame, OUT } from '../lib/game-page.mjs';

const dir = path.join(OUT, 'tests/tires');
fs.mkdirSync(dir, { recursive: true });
const map = JSON.parse(fs.readFileSync('maps/yard.json', 'utf8')).layout;
const spots = map.objects.filter((o) => o.type === 'tires');
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = true; for (const b of game.bots.bots) { b.pos.set(15, 0, -22); b.update = () => false; } });

const probe = (spots) => {
  const r2 = (v) => Math.round(v * 1000) / 1000;
  const tires = [];
  game.scene.traverse((o) => {
    if (!['tireCar', 'tireRim', 'tireTruck'].includes(o.userData.prop)) return;
    o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(o, true);   // 逐顶点算：转过角度的轮胎用粗算的包围盒会撑大
    tires.push({ type: o.userData.prop, min: b.min.toArray().map(r2), max: b.max.toArray().map(r2) });
  });
  const boxes = game.world.colliders.map((c) => [c.min.toArray().map(r2), c.max.toArray().map(r2)]);
  return { tires, boxes };
};
const r = await p.evaluate(probe, spots);
for (const T of spots) {
  const near = (b) => Math.hypot((b[0][0] + b[1][0]) / 2 - T.x, (b[0][2] + b[1][2]) / 2 - T.z) < 1.05;
  const mine = r.tires.filter((q) => near([q.min, q.max]));
  check(mine.length >= 3, T.id + ' 用轮胎模型摆了一片', mine.map((q) => q.type));
  const top = Math.max(...mine.map((q) => q.max[1]));
  check(top <= 0.72 && mine.every((q) => q.min[1] > -0.03), T.id + ' 都落地、不超过 0.72 米（跳得上去）', top);
  const own = r.boxes.filter(near);
  check(own.length >= 2 && own.every((b) => b[1][1] <= 0.72), T.id + ' 碰撞方块都矮', own.map((b) => b[1][1]));
  // 两侧留路：轮胎这片的东西两边，在它的南北范围里，到最近的别的（比台阶高的）碰撞盒的距离
  const x0 = Math.min(...own.map((b) => b[0][0])), x1 = Math.max(...own.map((b) => b[1][0]));
  const z0 = Math.min(...own.map((b) => b[0][2])), z1 = Math.max(...own.map((b) => b[1][2]));
  const others = r.boxes.filter((b) => !own.includes(b) && b[1][1] > 0.45 && b[0][1] < 1.7 && b[0][2] < z1 && b[1][2] > z0);
  const west = Math.min(...others.filter((b) => b[1][0] <= x0 + 0.01).map((b) => x0 - b[1][0]));
  const east = Math.min(...others.filter((b) => b[0][0] >= x1 - 0.01).map((b) => b[0][0] - x1));
  check(west >= 0.9 && east >= 0.9, T.id + ' 东西两侧都留了路（≥ 0.9 米）', { west: +west.toFixed(2), east: +east.toFixed(2) });
}

await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = true; });
const again = await p.evaluate(probe, spots);
check(JSON.stringify(again.tires) === JSON.stringify(r.tires), '重开一局摆法一样');

const shots = [];
for (const T of spots) shots.push([T.id + '-south', T.x + 0.4, T.z + 3.6, T], [T.id + '-west', T.x - 3.4, T.z - 0.8, T]);
for (const [name, x, z, T] of shots) {
  await p.evaluate(([x, z, tx, tz]) => {
    const pl = game.player;
    pl.position.set(x, 0, z);
    pl.yaw = Math.atan2(-(tx - x), -(tz - z));
    pl.pitch = -0.3;
    pl.update(0, game.input);
  }, [x, z, T.x, T.z]);
  await p.waitForTimeout(1200);
  await p.screenshot({ path: path.join(dir, name + '.png') });
  console.log('截图', path.relative(process.cwd(), path.join(dir, name + '.png')));
}
check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
process.exit(fails ? 1 : 0);
