// 轮胎堆的针对性测试（#219）：
// - 地图的 tires 点位用轮胎模型（tire-car-worn / tire-steel-rim.glb 混着）堆出来，层数在 Config.props.tires.stack 范围里，最底下一层落地
// - 斜靠的轮胎（有的话）立着、着地，靠在堆旁边
// - 挡人：包住堆的方块；挡子弹：从侧面平射打得中
// - 同一点位重新开一局摆法一样（种子随机）
// - 从几个机位截图：tools/out/tests/tires/*.png
// 用法（在仓库根目录）：node tools/tests/tires.mjs
import fs from 'node:fs';
import path from 'node:path';
import { openGame, OUT } from '../lib/game-page.mjs';

const dir = path.join(OUT, 'tests/tires');
fs.mkdirSync(dir, { recursive: true });
const map = JSON.parse(fs.readFileSync('maps/yard.json', 'utf8')).layout;
const T = map.objects.find((o) => o.type === 'tires');
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = true; for (const b of game.bots.bots) { b.pos.set(15, 0, -22); b.update = () => false; } });

const probe = (T) => {
  const r2 = (v) => Math.round(v * 1000) / 1000;
  const tires = [];
  game.scene.traverse((o) => {
    if (!['tireCar', 'tireRim'].includes(o.userData.prop)) return;
    o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(o, true);   // 逐顶点算：转过角度的轮胎用粗算的包围盒会撑大
    tires.push({ type: o.userData.prop, min: b.min.toArray().map(r2), max: b.max.toArray().map(r2) });
  });
  const c = game.world.colliders.find((b) => b.containsPoint(new THREE.Vector3(T.x, 0.3, T.z)));
  const ray = new THREE.Raycaster();
  ray.set(new THREE.Vector3(T.x - 3, 0.4, T.z), new THREE.Vector3(1, 0, 0)); ray.far = 3;
  const hit = ray.intersectObjects(game.world.shootables, false).length > 0;
  return { tires, blocker: c && [c.min.toArray().map(r2), c.max.toArray().map(r2)], hit, cfg: Game.Config.props.tires };
};
const r = await p.evaluate(probe, T);
const near = (q) => Math.hypot((q.min[0] + q.max[0]) / 2 - T.x, (q.min[2] + q.max[2]) / 2 - T.z);
const stack = r.tires.filter((q) => near(q) < 0.15 && q.max[1] - q.min[1] < 0.4);
const lean = r.tires.filter((q) => !stack.includes(q));
check(stack.length >= r.cfg.stack[0] && stack.length <= r.cfg.stack[1], '轮胎堆用模型、层数在范围里', stack.map((q) => q.type));
check(stack.some((q) => Math.abs(q.min[1]) < 0.03), '最底下一层落地', stack.map((q) => q.min[1]));
const top = Math.max(...stack.map((q) => q.max[1]));
check(lean.length <= 1 && lean.every((q) => Math.abs(q.min[1]) < 0.05 && q.max[1] > 0.5 && near(q) < 1.1), '斜靠的轮胎着地、立着、在堆旁边', lean);
check(r.blocker && Math.abs(r.blocker[1][1] - top) < 0.1, '挡人的方块包住堆、高度和堆一样', [r.blocker, top]);
check(r.hit, '从侧面打得中轮胎堆');

// 重开一局：摆法应该一样
await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = true; });
const r2 = await p.evaluate(probe, T);
check(JSON.stringify(r2.tires) === JSON.stringify(r.tires), '重开一局摆法一样');

const shots = [['south', T.x + 0.3, T.z + 3.2], ['east', T.x + 3.2, T.z - 0.6], ['far', T.x + 7, T.z - 6]];
for (const [name, x, z] of shots) {
  await p.evaluate(([x, z, tx, tz]) => {
    const pl = game.player;
    pl.position.set(x, 0, z);
    pl.yaw = Math.atan2(-(tx - x), -(tz - z));
    pl.pitch = -0.32;
    pl.update(0, game.input);
  }, [x, z, T.x, T.z]);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: path.join(dir, name + '.png') });
  console.log('截图', path.relative(process.cwd(), path.join(dir, name + '.png')));
}
check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
process.exit(fails ? 1 : 0);
