// 军用卡车的针对性测试（#155、#268）：
// - 卡车用的是模型（military-truck.glb），落地、车头朝北，大小和挡人的方块对得上
// - 挡人：整车一块方块；挡子弹：篷布、驾驶室、保险杠、车轮打得中，篷布的破洞打不穿；车底车轮之间能打过去
// - 货斗里有货（弹药箱、油桶模型 + 暗色货堆），从车尾看不是空的
// - 从几个机位截图：tools/out/tests/truck/*.png（车头 3/4、贴着车头、侧面、车尾远近）
// 用法（在仓库根目录）：node tools/tests/truck.mjs
import fs from 'node:fs';
import path from 'node:path';
import { openGame, OUT } from '../lib/game-page.mjs';

const dir = path.join(OUT, 'tests/truck');
fs.mkdirSync(dir, { recursive: true });
const map = JSON.parse(fs.readFileSync('maps/yard.json', 'utf8')).layout;
const T = map.objects.find((o) => o.type === 'truck');
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = true; for (const b of game.bots.bots) { b.pos.set(-15, 0, 22); b.update = () => false; } });

const r = await p.evaluate((T) => {
  const out = { models: [], cargo: 0 };
  game.scene.traverse((o) => {
    if (o.userData.prop === 'truck') {
      const b = new THREE.Box3().setFromObject(o);
      out.models.push({ min: b.min.toArray(), max: b.max.toArray() });
    }
    if (o.userData.prop === 'truckCargo') out.cargo += o.count;
  });
  // 挡人的方块：包住卡车位置的那个
  const c = game.world.colliders.find((b) => b.containsPoint(new THREE.Vector3(T.x, 1, T.z)));
  out.blocker = c && [c.min.toArray(), c.max.toArray()];
  // 子弹：从车左侧（-x）往 +x 平着打，看打不打得中
  const ray = new THREE.Raycaster();
  // 射线长 5.6，停在车右侧 1.6 米：卡车东边 2.5 米就是围栏，别打到它
  const shoot = (y, z) => { ray.set(new THREE.Vector3(T.x - 4, y, T.z + z), new THREE.Vector3(1, 0, 0)); ray.far = 5.6; return ray.intersectObjects(game.world.shootables, false).length > 0; };
  out.hits = {
    tarpHigh: shoot(2.6, 1.5), tarpLow: shoot(1.8, 2.5), cab: shoot(2.0, -2.3), bumper: shoot(0.76, -3.43),
    frontWheel: shoot(0.5, -2.45), rearWheel: shoot(0.5, 1.75), underChassis: shoot(0.25, 0.6), overTop: shoot(3.2, 1.5),
  };
  return out;
}, T);
check(r.models.length === 1, '卡车用模型显示', r.models.length);
const m = r.models[0];
if (m) {
  const [x0, y0, z0] = m.min, [x1, y1, z1] = m.max;
  check(Math.abs(y0) < 0.05 && Math.abs(y1 - 3.13) < 0.1, '落地、高约 3.1 米', [y0, y1]);
  check(Math.abs(z1 - z0 - 7.1) < 0.1 && Math.abs((z0 + z1) / 2 - T.z) < 0.1 && Math.abs((x0 + x1) / 2 - T.x) < 0.1, '长 7.1、摆在地图的位置', [x0, z0, x1, z1]);
}
check(r.blocker && Math.abs(r.blocker[1][0] - r.blocker[0][0] - 2.5) < 0.01 && Math.abs(r.blocker[1][2] - r.blocker[0][2] - 7.1) < 0.01, '挡人的方块 2.5 × 7.1', r.blocker);
const h = r.hits;
check(h.tarpHigh && h.tarpLow && h.cab && h.bumper && h.frontWheel && h.rearWheel, '篷布、驾驶室、保险杠、车轮挡子弹', h);
check(!h.underChassis && !h.overTop, '车底车轮之间、车顶上方打得过去', h);
check(r.cargo >= 10, '货斗里有货', r.cargo);

const shots = [
  ['rear', T.x - 0.6, T.z + 7.5],
  ['rear-close', T.x - 0.3, T.z + 5.2],
  ['side', T.x - 6.5, T.z - 0.5],
  ['front34', T.x - 5.5, T.z - 8.5],
  ['front-close', T.x - 1.0, T.z - 4.7],   // 贴着车头看保险杠和格栅：棱有没有倒角、贴图糊不糊（#268）
];
for (const [name, x, z] of shots) {
  await p.evaluate(([x, z, tx, tz, close]) => {
    const pl = game.player;
    pl.position.set(x, 0, z);
    pl.yaw = Math.atan2(-(tx - x), -(tz - z));
    pl.pitch = close ? -0.3 : -0.08;
    pl.update(0, game.input);
  }, [x, z, T.x, T.z + (name.startsWith('rear') ? 1.5 : name === 'front-close' ? -3.4 : 0), name === 'front-close']);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: path.join(dir, `${name}.png`) });
  console.log('截图', path.relative(process.cwd(), path.join(dir, `${name}.png`)));
}
check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
process.exit(fails ? 1 : 0);
