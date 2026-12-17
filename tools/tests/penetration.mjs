// 子弹穿透（#102）：js/ballistics.js 的 trace、玩家开枪、NPC 开枪、NPC 隔墙扫射
//   1. 摆几块测试用的方块算账：木板穿过去按 enter + 厚度 × perMeter 扣、实心的正面打不穿、擦过实心方块的角能过、网几乎不减、地面打不穿；
//      手枪打不穿油桶正中、打得穿桶边，狙击枪打得穿
//   2. 地图上的东西算对了类：倒着的油桶 barrel、弹药箱堆和集装箱 solid（负责人定"保守"，弹药箱打不穿）、铁丝网 net、地面 ground
//   3. 玩家隔着木板打 NPC：伤害按剩下的穿透力打折；隔着实心方块打不中
//   4. NPC 隔着木板打玩家：同样打折；隔着实心方块打不中
//   5. NPC 隔墙扫射：看着玩家时中间放下木板 → 朝那里点射、打得到，扫完去搜；换成实心方块 → 不扫，直接去搜
// 数值都读 config.js（penetration.materials、weapons.*.penetration、bots.wallbang），不写死。
// 用法（在仓库根目录）：node tools/tests/penetration.mjs
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick, done } from '../lib/test-kit.mjs';

const g = await openGame({ width: 960, height: 540 });
const p = g.page;
const kit = checker(), { check } = kit;
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;
await installTick(p);

await p.evaluate(() => {
  Game.Config.spawnProtect.time = 0;
  game.ui.show(null);
  game.input.locked = false;
  game.startMode('duel');
  window.bot = game.bots.bots[0];
  window.M = Game.Config.penetration.materials;
  window.inv = new THREE.MeshBasicMaterial({ visible: false });   // 和 world.js 的代理方块一样：看不见、只有正面
  // 测试用的方块：w × h × d，底面中心在 (x, y, z)
  window.slab = (w, h, d, x, y, z, pen) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), inv);
    m.position.set(x, y + h / 2, z);
    if (pen) m.userData.pen = pen;
    m.updateMatrixWorld(true);
    return m;
  };
  window.T = (objs, from, to, power) => {
    const o = new THREE.Vector3(...from), dir = new THREE.Vector3(...to).sub(o).normalize();
    const r = Game.Ballistics.trace(o, dir, objs, power, 50);
    return { stop: !!r.stop, mul: +r.mul.toFixed(3), passes: r.passes.length, thick: r.passes.map((s) => +s.thick.toFixed(3)) };
  };
});

// ---- 1. 算账 ----
const one = await p.evaluate(() => {
  const out = {};
  const R = Game.Config.weapons.rifle.penetration, P = Game.Config.weapons.pistol.penetration;
  const S = Game.Config.loadout.rifle.sniper.penetration;
  out.power = { R, P, S };
  out.wood = T([slab(2, 2, 0.3, 0, 0, 0, 'wood')], [0, 1, 5], [0, 1, -5], R);
  out.solid = T([slab(2, 2, 1, 0, 0, 0)], [0, 1, 5], [0, 1, -5], R);
  // 擦角：射线贴着实心方块的东北角斜着过，只在里面走几厘米
  // 线 x − z = 1.99 斜着切过 (1, −1) 这个角，在方块里只走 0.01 × √2 ≈ 1.4 厘米
  out.graze = T([slab(2, 2, 2, 0, 0, 0)], [0.99 + 3, 1, -1 + 3], [0.99 - 3, 1, -1 - 3], R);
  const net = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ alphaTest: 0.5, side: THREE.DoubleSide }));
  net.position.set(0, 1.5, 0); net.updateMatrixWorld(true);
  out.net = T([net], [0, 1, 5], [0, 1, -5], P);
  const ground = slab(10, 0.1, 10, 0, -0.1, 0, 'ground');
  out.ground = T([ground], [0, 1, 0], [0, -1, 0.01], S);
  // 立着的油桶：半径 0.3 的圆柱
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 18), inv);
  drum.position.set(0, 0.45, 0); drum.userData.pen = 'barrel'; drum.updateMatrixWorld(true);
  out.drumPistolMid = T([drum], [0, 0.5, 5], [0, 0.5, -5], P);
  out.drumPistolEdge = T([drum], [0.27, 0.5, 5], [0.27, 0.5, -5], P);
  out.drumRifleMid = T([drum], [0, 0.5, 5], [0, 0.5, -5], R);
  out.drumSniperMid = T([drum], [0, 0.5, 5], [0, 0.5, -5], S);
  return out;
});
const { R, P, S } = one.power;
const M = await p.evaluate(() => M);
check(R > P && S > R, '枪分档：手枪 < 步枪 < 狙击', one.power);
check(!one.wood.stop && near(one.wood.thick[0], 0.3) && near(one.wood.mul, (R - M.wood.enter - 0.3 * M.wood.perMeter) / R), '步枪打穿 0.3 米木板，按 enter + 厚度 × perMeter 扣', one.wood);
check(one.solid.stop && one.solid.passes === 0, '步枪打不穿 1 米实心方块', one.solid);
check(!one.graze.stop && one.graze.passes === 1 && one.graze.thick[0] < R / M.solid.perMeter && one.graze.mul > 0.5, '擦过实心方块的角：几厘米，穿得过去', one.graze);
check(!one.net.stop && near(one.net.thick[0], 0) && near(one.net.mul, (P - M.net.enter) / P), '网：厚度 0，手枪也几乎不减', one.net);
check(one.ground.stop, '地面：狙击也打不穿', one.ground);
check(one.drumPistolMid.stop, '手枪打不穿油桶正中', one.drumPistolMid);
check(!one.drumPistolEdge.stop, '手枪打得穿油桶边', one.drumPistolEdge);
check(!one.drumRifleMid.stop && one.drumRifleMid.mul > 0.3 && one.drumRifleMid.mul < 0.7, '步枪打穿油桶正中，剩一半左右', one.drumRifleMid);
check(!one.drumSniperMid.stop && one.drumSniperMid.mul > one.drumRifleMid.mul, '狙击打穿油桶，剩得比步枪多', one.drumSniperMid);

// ---- 2. 地图上的东西 ----
const kinds = await p.evaluate(() => {
  const k = Game.Ballistics.kindOf, S = game.world.shootables, count = {};
  for (const o of S) { const x = k(o); count[x] = (count[x] || 0) + 1; }
  // 每类找一个代表：倒着的油桶（圆柱、带 barrel）、铁丝网（PlaneGeometry、镂空）、地面
  const lying = S.filter((o) => o.userData.pen === 'barrel');
  const nets = S.filter((o) => k(o) === 'net');
  const ground = S.filter((o) => k(o) === 'ground');
  // 弹药箱堆 A1：yard.json 里 ammoCrates 带 pile 的，取第一个，从它北边 3 米水平打穿它的中心
  const map = game.world.map || null;
  return { count, lying: lying.length, nets: nets.length, ground: ground.length };
});
const yard = await p.evaluate(async () => (await fetch('maps/yard.json')).json());
const O = yard.layout.objects;
check(kinds.lying >= O.filter((o) => o.type === 'barrelLying').length, '倒着的油桶都算 barrel', kinds);
check(kinds.nets > 0 && kinds.ground >= 2, '铁丝网算 net、地面算 ground', kinds);
// 实心掩体：从两边水平打穿弹药箱堆、集装箱、砖墙、沙袋墙的中心，都应该停住（狙击也一样）
const solids = await p.evaluate((objs) => {
  const out = [];
  const S = game.world.shootables;
  for (const o of objs) {
    const y = (o.y || 0) + (o.type === 'container' ? 1.3 : 0.5);
    // 沿南北方向打穿：从北 6 米打到南 6 米
    const from = [o.x + 0.05, y, o.z - 6], to = [o.x + 0.05, y, o.z + 6];
    const r = Game.Ballistics.trace(new THREE.Vector3(...from), new THREE.Vector3(...to).sub(new THREE.Vector3(...from)).normalize(), S, Game.Config.loadout.rifle.sniper.penetration, 12);
    out.push({ id: o.id, type: o.type, stop: !!r.stop, kind: r.stop ? Game.Ballistics.kindOf(r.stop.object) : null });
  }
  return out;
}, O.filter((o) => ['ammoCrates', 'container', 'brickWall', 'sandbags'].includes(o.type) && !o.y).slice(0, 12));
check(solids.length > 4 && solids.every((s) => s.stop && s.kind === 'solid'), '弹药箱堆、集装箱、砖墙、沙袋墙：狙击正面也打不穿', solids);

// ---- 3. 玩家隔着东西打 NPC ----
const playerShot = await p.evaluate(() => {
  const w = game.weapon, pl = game.player;
  w.hasRifle = true; w.equipNow('rifle'); w.refreshHud();
  bot.update = () => false;
  const hits = [];
  const td = bot.takeDamage.bind(bot);
  bot.takeDamage = (amount, hit) => { hits.push({ amount, part: hit.part }); bot.health = 100; return td(0, hit); };
  const shootBody = (wall) => {
    pl.position.set(0, 0, 21); pl.velocity.set(0, 0, 0);
    bot.pos.set(0, 0, 13); bot.yaw = Math.PI; bot.health = 100; bot.updateBox(); bot.syncModel(0);
    tick(0.6); game.scene.updateMatrixWorld(true);
    if (wall) game.weapon.shootables.push(wall);
    const mesh = bot.model.hitMeshes.find((o) => o.userData.part === 'body' && o.parent.parent === bot.model.bones.spine);
    const c = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
    aim(c.x, c.y, c.z);
    hits.length = 0;
    press('Mouse0'); tick(1 / 60);
    if (wall) game.weapon.shootables.splice(game.weapon.shootables.indexOf(wall), 1);
    return hits.slice();
  };
  const dmg = Game.Config.weapons.rifle.damage.body;
  return { dmg, open: shootBody(null), wood: shootBody(slab(3, 3, 0.3, 0, 0, 17, 'wood')), solid: shootBody(slab(3, 3, 0.5, 0, 0, 17)) };
});
const woodMul = (R - M.wood.enter - 0.3 * M.wood.perMeter) / R;
check(playerShot.open.length === 1 && playerShot.open[0].amount === playerShot.dmg, '空地上打身体：满伤害', playerShot.open);
check(playerShot.wood.length === 1 && playerShot.wood[0].amount === Math.round(playerShot.dmg * woodMul), `隔着 0.3 米木板：伤害 × ${woodMul.toFixed(2)}`, playerShot.wood);
check(playerShot.solid.length === 0, '隔着实心方块：打不中', playerShot.solid);

// ---- 4. NPC 隔着东西打玩家 ----
const botShot = await p.evaluate(() => {
  const pl = game.player, mgr = game.bots;
  const got = [];
  const td = pl.takeDamage.bind(pl);
  pl.takeDamage = (amount, from, hit) => { got.push({ amount, part: hit.part }); };
  const fire = (wall) => {
    pl.position.set(0, 0, 21); pl.crouching = false; pl.height = Game.Config.player.height;
    bot.pos.set(0, 0, 13); bot.weapon = 'rifle';
    if (wall) mgr.obstacles.push(wall);
    const o = new THREE.Vector3(0, 1.3, 13.4), dir = new THREE.Vector3(0, 1.2, 21).sub(o).normalize();
    got.length = 0;
    mgr.fireRay(o, dir, bot);
    if (wall) mgr.obstacles.splice(mgr.obstacles.indexOf(wall), 1);
    return got.slice();
  };
  const r = { dmg: bot.gun.rifle.damage.body * Game.Config.bots.damageMul, pen: bot.gun.rifle.penetration,
    open: fire(null), wood: fire(slab(3, 3, 0.3, 0, 0, 17, 'wood')), solid: fire(slab(3, 3, 0.5, 0, 0, 17)) };
  pl.takeDamage = td;
  return r;
});
check(botShot.pen === R, 'NPC 的步枪穿透力和玩家的一样', botShot.pen);
check(botShot.open.length === 1 && near(botShot.open[0].amount, botShot.dmg, 1e-6), 'NPC 空地上打玩家：满伤害', botShot.open);
// NPC 的枪口比玩家胸口高一点，子弹斜着穿过木板，厚度比 0.3 米略长，伤害差零点几
check(botShot.wood.length === 1 && near(botShot.wood[0].amount, botShot.dmg * woodMul, 0.3), 'NPC 隔着木板打玩家：同样打折', botShot.wood);
check(botShot.solid.length === 0, 'NPC 隔着实心方块：打不中', botShot.solid);

// ---- 5. NPC 隔墙扫射 ----
const wallbang = async (pen) => p.evaluate((pen) => {
  const pl = game.player, mgr = game.bots, W = Game.Config.bots.wallbang;
  // 换一个新的 NPC，让它自己 update（看见 → 丢失 → 扫射 / 搜索）
  mgr.reset && mgr.reset();
  game.startMode('duel');
  const b = mgr.bots[0];
  window.bot = b;
  b.ab.wallbangChance = 1;   // 测行为本身，不看概率
  b.ab.coverChance = 0;      // 不去找掩体（躲掩体时看不见是故意的，不扫射）
  b.ab.grenadeChance = 0;
  b.nades = { frag: 0, flash: 0, smoke: 0 };
  b.ammo.rifle = 30; b.weapon = 'rifle';
  b.ab.strafeChance = 0;
  pl.position.set(0, 0, 21); pl.velocity.set(0, 0, 0); pl.yaw = 0; pl.pitch = 0;
  b.pos.set(0, 0, 13); b.yaw = Math.PI; b.vel.set(0, 0, 0);
  const hits = [];
  const td = pl.takeDamage.bind(pl);
  pl.takeDamage = (amount) => { hits.push(amount); };
  const shots = [];
  const fr = mgr.fireRay.bind(mgr);
  mgr.fireRay = (o, d, who) => { shots.push(+(Math.atan2(d.x, d.z)).toFixed(3)); return fr(o, d, who); };
  const run = (sec) => { for (let t = 0; t < sec; t += 1 / 30) { b.pos.x = 0; b.pos.z = Math.max(12, Math.min(14, b.pos.z)); tick(1 / 30); } };
  // 看见玩家、进入交战
  run(1.5);
  const sawFirst = b.state === 'combat';
  // 中间放下一整面墙（挡视线），NPC 下一次"看"就丢失目标
  const wall = slab(6, 3, 0.3, 0, 0, 17, pen);
  game.world.shootables.push(wall);
  const shots0 = shots.length, hits0 = hits.length;
  b.perceiveTimer = 0;
  run(1 / 30);
  const started = !!b.wallbang;
  run(W.time[1] + 0.5);
  const r = { sawFirst, started, shots: shots.length - shots0, hits: hits.length - hits0, state: b.state, still: !!b.wallbang };
  game.world.shootables.splice(game.world.shootables.indexOf(wall), 1);
  pl.takeDamage = td; mgr.fireRay = fr;
  return r;
}, pen);
const wb1 = await wallbang('wood');
check(wb1.sawFirst && wb1.started, 'NPC 看着的人躲到木板后面：开始隔墙扫射', wb1);
check(wb1.shots >= 2 && wb1.hits >= 1, 'NPC 隔着木板点射，打得到玩家', wb1);
check(!wb1.still && wb1.state === 'search', '扫完去搜', wb1);
const wb2 = await wallbang(null);
check(wb2.sawFirst && !wb2.started && wb2.shots === 0 && wb2.state === 'search', '躲到实心墙后面：不扫射，直接去搜', wb2);

await done(g, kit);
