// #329 的针对性测试：哨所第二版（maps/outpost.json，灰盒）——主楼在北侧，小队对战一攻一守 3v3
//   1. 地图：借用货场的素材、场地往东往北扩、写了 assault（守方在北头）、二楼地面 3 米
//   2. 玩家：走室内楼梯上二楼；走东侧的外楼梯上二楼（#341），西墙没有门洞、跳不上护墙
//   3. 楼顶：爬北墙的高梯从豁口翻进去，直接掉到二楼、不掉血；从豁口、二楼怎么跳都上不了屋顶
//   4. 手雷：站在 C11 箱顶、站在后巷地面高抛，都能扔进屋顶的大洞、落在二楼
//   5. 摔伤：从箱顶、二楼下来轻微掉血、腿软；从中央平台跳下来不掉；NPC 一样；摔不死
//   6. 寻路：地面 → 二楼（室内楼梯、东侧外楼梯）、楼顶豁口（高梯）；有梯子时不从会摔伤的高处往下跳
//   7. 小队对战：3v3；守方都出生在楼里（含二楼），攻方在南头；备用点只在自家的点都不安全时用，再不行才用中路
//   8. NPC：守方各占一个守位、不出楼；攻方会分头选入口、进楼；指定走楼顶豁口的能爬高梯翻进二楼
//   9. 首页能选地图：选了刷新页面，换成哨所
// #333（第三版，削弱守方）：
//  12. 豁口、屋顶的洞、高梯在西北角（#348，从东北角挪过来）；二楼的出生点在东北角、不围墙；小队对战里每个出生点地上有标记
//  11. 3 个人守 5 路（#363）：东门、一楼北窗砌上了，正门里的铁门还在（#346）、铁柜去掉了；二楼东窗的窗台和人一样高，站着看不到外面、跳起来才看得到
//  10. 二楼的视野：西南角被炸开（南墙、楼板各缺一块；#337 西墙补上了，南墙的豁口收到 3 米、留 0.8 米的下沿），人只能站在坑沿，看得到西路和中路、看不到东路；站在坑沿全身露在外面；
//      坑里踩空掉到一楼，一楼踩着碎块也跳不上二楼；东西两路的走廊里面看不到、顶上不去、走得通；NPC 攻方会穿走廊
// #337（第四版，收窄）：东路收 8 米（场地 x 到 26）、主楼西移 4 米（x -8..16）、西路油桶堆东移、C4 / C5 叠成双层没有梯子
// #353（给守方加砝码）：
//  13. 大厅两根柱子加粗到 1.2 米见方（挡得住一个人）；室内楼梯朝大厅一侧有实心护墙，楼南面外头看不到下楼的人
// 用法（在仓库根目录）：node tools/tests/outpost.mjs      截图在 tools/out/tests/outpost-*.jpg
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick } from '../lib/test-kit.mjs';
const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = ROOT + 'tools/out/tests/';
mkdirSync(OUT, { recursive: true });
const kit = checker(), { check } = kit;

const g = await openGame({ width: 960, height: 540, mapFile: ROOT + 'maps/outpost.json' });
const p = g.page;
await installTick(p);
await p.evaluate(() => {
  game.ui.show(null);
  game.input.locked = false;
  Game.Config.bots.situation.on = false;
  game.startMode('duel');
  window.r2 = (v) => Math.round(v * 100) / 100;
  window.V = (x, y, z) => new THREE.Vector3(x, y, z);
  window.parkBots = () => { for (const b of game.bots.bots) { b.pos.set(80, 0, 80); b.updateBox(); b.update = () => false; } };
  window.place = (x, y, z, tx, tz) => {
    const pl = game.player;
    pl.position.set(x, y, z); pl.velocity.set(0, 0, 0);
    pl.yaw = Math.atan2(-(tx - x), -(tz - z)); pl.pitch = 0;
    pl.onGround = true; pl.onLadder = false; pl.ladder = null; pl.ladderCool = 0; pl.crouching = false; pl.crouchT = 0;
    pl.protect = 0; pl.health = 100; pl.alive = true; pl.fallTop = y; pl.landSlow = 0;
    game.input.down.clear();
  };
  window.at = () => { const q = game.player.position; return [r2(q.x), r2(q.y), r2(q.z)]; };
  window.inHouse = (q) => q.x > -8 && q.x < 16 && q.z > -28 && q.z < -14;
  parkBots();
});

// 1. 地图
const lay = await p.evaluate(() => {
  const m = game.world.map, w = game.world;
  const solid = (x, y, z) => game.bots.colliders.some((c) => c.containsPoint(new THREE.Vector3(x, y, z)));
  return { id: m.id, bounds: m.bounds, stack: { c4: solid(-11.3, 4, 0), c5: solid(11.3, 4, -0.55) }, westShut: solid(-7.85, 4, -21) && !solid(-9.24, 1.3, -21), southWall: solid(16.95, 6, -20.05) && solid(16.95, 0.5, -20.05), assault: w.assault, ladders: w.ladders.map((l) => l.id), spawns: w.spawns.length,
    up: w.spawns.filter((s) => s.y > 0).length, backup: w.spawns.filter((s) => s.backup).length,
    guard: w.navPoints.filter((n) => n.role === 'guard').length, entry: w.navPoints.filter((n) => n.role === 'entry').length };
});
check(lay.id === 'yard' && lay.bounds.maxX === 26 && lay.bounds.minZ === -36, '借用货场的素材，场地往东扩到 x = 26、往北扩到 z = -36', lay.bounds);
check(lay.assault && lay.assault.defender === 'north' && lay.guard >= 8 && lay.entry === 5, '攻守地图：守方在北头，有守位和 5 个入口（正门、西门、北门、东侧外楼梯、楼顶豁口，#363）', lay);
check(!lay.ladders.includes('LD5') && !lay.ladders.includes('LD6') && lay.westShut && lay.southWall, '东西两侧的集装箱和直梯去掉了，二楼西墙的门洞砌上，外楼梯南头的墙封到屋檐（#341）', lay);
check(lay.up === 2 && lay.backup === 1 && lay.ladders.includes('LD7'), '二楼有 2 个出生点、1 个备用点，北墙的高梯在', lay);
check(!lay.ladders.includes('LD1') && !lay.ladders.includes('LD2') && lay.stack.c4 && lay.stack.c5, 'C4 / C5 没有梯子，上面各叠着一个集装箱（#337）', { ladders: lay.ladders, stack: lay.stack });

// 1b. 主楼的模型（#340）：加载上了，配置里点名的哨所材质都在模型里——墙、楼板、砖、铁皮顶换成了平铺的底、带顶点色，污渍是相乘的，破损贴片有深度偏移；碰撞方块看不见
const art = await p.evaluate(() => {
  const G = Game.Config.graphics, T = G.tiled, mats = new Map();
  let model = null;
  game.scene.traverse((o) => { if (o.userData.prop === 'outpostBuilding') model = o; });
  if (model) model.traverse((m) => { if (m.isMesh) mats.set(m.material.name, { mat: m.material, vcol: !!m.geometry.attributes.color, shadow: m.castShadow }); });
  const mine = (n) => n.startsWith('outpost_');
  return {
    model: !!model,
    tiled: Object.keys(T.materials).filter(mine).map((n) => [n, mats.has(n) && !!mats.get(n).mat.userData.tiled && mats.get(n).vcol && !mats.get(n).mat.map]),
    stains: G.stainMaterials.filter(mine).map((n) => [n, mats.has(n) && !!mats.get(n).mat.userData.stain && !mats.get(n).shadow]),
    marks: Object.keys(G.decals.materials).filter(mine).map((n) => [n, mats.has(n) && !!mats.get(n).mat.userData.decal && !mats.get(n).mat.depthWrite && !mats.get(n).shadow]),
    names: [...mats.keys()],
    visibleBox: game.scene.children.filter((o) => o.isMesh && o.geometry.type === 'BoxGeometry' && o.material.visible !== false && o.position.x > -7 && o.position.x < 15 && o.position.z > -27 && o.position.z < -15 && o.position.y > 0.5).length,
  };
});
check(art.model && art.tiled.length >= 4 && art.tiled.every((t) => t[1]), '主楼的模型加载上了，墙、楼板、砖、铁皮顶是平铺的底 + 顶点色（#340）', art);
check(art.stains.length && art.stains.every((t) => t[1]) && art.marks.length && art.marks.every((t) => t[1]), '主楼的污渍贴片是相乘的、不投影子，贴片都不写深度（按顺序画，#358）', { stains: art.stains, marks: art.marks });
check(art.visibleBox === 0, '主楼的方块只管碰撞，不再画出来', art.visibleBox);

// 2. 室内楼梯、东侧的外楼梯
const walk = await p.evaluate(() => {
  place(-1.6, 0, -22.05, 6, -22.05);
  hold('KeyW');
  let maxStep = 0, last = 0;
  for (let i = 0; i < 360 && !(game.player.position.y > 2.99 && game.player.onGround); i++) { tick(1 / 60); maxStep = Math.max(maxStep, game.player.position.y - last); last = game.player.position.y; }
  const stair = { at: at(), maxStep: r2(maxStep), hp: game.player.health };
  // 东侧外楼梯（#341）：从北头起步往南走到平台，再转身进东墙的门洞
  place(16.8, 0, -27, 16.8, -10);
  hold('KeyW');
  maxStep = 0; last = 0;
  for (let i = 0; i < 360 && !(game.player.position.y > 2.99 && game.player.onGround); i++) { tick(1 / 60); maxStep = Math.max(maxStep, game.player.position.y - last); last = game.player.position.y; }
  const ext = { at: at(), maxStep: r2(maxStep), hp: game.player.health };
  place(16.8, 3, -21, -4, -21);
  hold('KeyW'); tick(1.2);
  const door = { at: at() };
  // 护墙跳不上去：在平台和楼梯中段朝外边走边跳，脚底到不了护墙顶
  let top = 0;
  for (const [x, y, z] of [[16.8, 3, -21], [16.8, 1.6, -23.75], [16.8, 3, -21.5]]) {
    place(x, y, z, x + 5, z);
    tick(0.05); hold('KeyW'); press('Space');
    for (let i = 0; i < 120; i++) { tick(1 / 60); if (game.player.onGround) top = Math.max(top, game.player.position.y - y); if (i % 20 === 19) press('Space'); }
  }
  // 从地面也跳不进楼梯（护墙最矮处 1.6 米）
  place(19.5, 0, -25.7, 10, -25.7);
  tick(0.05); hold('KeyW'); press('Space');
  let side = 0;
  for (let i = 0; i < 120; i++) { tick(1 / 60); if (game.player.onGround) side = Math.max(side, game.player.position.y); if (i % 20 === 19) press('Space'); }
  // 二楼里面朝西墙原来的门洞走：出不去
  place(-6, 3, -21, -14, -21);
  hold('KeyW'); tick(1.2);
  return { stair, ext, door, parapet: r2(top), side: r2(side), west: { at: at() } };
});
check(Math.abs(walk.stair.at[1] - 3) < 0.01 && walk.stair.maxStep <= 0.46 && walk.stair.hp === 100, '按住 W 走室内楼梯上到二楼（一级一级上）', walk.stair);
check(Math.abs(walk.ext.at[1] - 3) < 0.01 && walk.ext.at[2] > -22.2 && walk.ext.maxStep <= 0.46 && walk.ext.hp === 100, '按住 W 走东侧外楼梯上到平台（一级一级上，#341）', walk.ext);
check(Math.abs(walk.door.at[1] - 3) < 0.01 && walk.door.at[0] < 15.6, '从外楼梯的平台走进二楼（东墙的门洞）', walk.door);
check(walk.parapet < 0.5 && walk.side < 0.1, '外楼梯的护墙跳不上去，从地面也翻不进楼梯', { parapet: walk.parapet, side: walk.side });
check(Math.abs(walk.west.at[1] - 3) < 0.01 && walk.west.at[0] > -7.7, '二楼西墙没有门洞了：从里面走不出去（#341）', walk.west);

// 3. 楼顶豁口
const roof = await p.evaluate(() => {
  place(-5, 0, -28.5, -5, -20);
  hold('KeyW');
  let top = 0, t = 0, landed = null, onLadder = 0;
  for (let i = 0; i < 600 && landed === null; i++) {
    tick(1 / 60); t += 1 / 60;
    const q = game.player.position;
    top = Math.max(top, q.y);
    if (game.player.onLadder) onLadder += 1 / 60;
    if (top > 4 && game.player.onGround && q.y < 3.1 && q.z > -27.7) landed = t;
  }
  const res = { at: at(), landed: landed && r2(landed), top: r2(top), onLadder: r2(onLadder), hp: game.player.health };
  // 上不了屋顶：从豁口的墙头、从二楼洞口底下，朝各个方向边走边跳，脚底始终到不了屋顶（6.2）
  let best = 0;
  const tryFrom = (x, y, z) => {
    for (let a = 0; a < 8; a++) {
      place(x, y, z, x + Math.sin(a * Math.PI / 4) * 5, z + Math.cos(a * Math.PI / 4) * 5);
      tick(0.05);
      hold('KeyW'); press('Space');
      for (let i = 0; i < 90; i++) { tick(1 / 60); if (game.player.onGround) best = Math.max(best, game.player.position.y); if (i % 20 === 19) press('Space'); }
    }
  };
  tryFrom(-5, 4.5, -27.85); tryFrom(-4.4, 4.5, -27.85); tryFrom(-5.6, 4.5, -27.85); tryFrom(-2, 3, -25); tryFrom(-6.5, 3, -24);
  tryFrom(-2.6, 3.6, -24.6); tryFrom(-5.6, 3.9, -23.4);
  res.best = r2(best);
  return res;
});
check(roof.landed !== null && Math.abs(roof.at[1] - 3) < 0.01 && roof.top > 4.4 && roof.top < 5.0, '爬北墙的高梯到豁口，翻进去直接掉到二楼', roof);
check(roof.hp === 100 && roof.onLadder > 1.4, '从豁口掉进二楼不掉血；爬梯子要一秒半以上（这段时间不能还手）', { hp: roof.hp, onLadder: roof.onLadder });
check(roof.best < 5.6, '从豁口的墙头、二楼洞口底下和碎楼板上怎么跳都上不了屋顶（站到过的最高处）', roof.best);

// 4. 手雷扔进大洞
const nade = await p.evaluate(() => {
  const G = Game.Config.grenades, gr = game.grenades;
  const inHole2F = (q) => q.x > -7.7 && q.x < 0 && q.z > -27.7 && q.z < -22 && q.y > 3 && q.y < 4.5;
  // 从 from（脚底）朝 (yaw 偏角, pitch 仰角) 扔，返回落进二楼的组合数和其中一组
  const sweep = (from) => {
    const pos = V(from.x, from.y + 1.5, from.z);
    let n = 0, flat = 0, total = 0, one = null;
    for (let pd = 30; pd <= 80; pd += 2) for (let yd = -20; yd <= 20; yd += 2) {
      const yaw = Math.atan2(-4 - from.x, -25.6 - from.z) + yd * Math.PI / 180, pitch = pd * Math.PI / 180;
      const vel = V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(G.throwSpeed);
      const end = gr.simulate(pos, vel, G.frag.fuse);
      total++;
      if (inHole2F(end)) { n++; if (pd <= 45) flat++; one = one || { pitch: pd, yaw: yd, end: [r2(end.x), r2(end.y), r2(end.z)] }; }
    }
    return { n, flat, total, one };
  };
  return { c11: sweep({ x: -1.4, y: 2.6, z: -31.2 }), north: sweep({ x: -5, y: 0, z: -33 }), west: sweep({ x: -15, y: 0, z: -25 }), south: sweep({ x: -2, y: 0, z: -8 }) };
});
check(nade.c11.n >= 20, '站在 C11 箱顶西头：很多角度都能把雷扔进屋顶的大洞（落在二楼）', nade.c11);
check(nade.north.n >= 3, '站在后巷地面高抛：能扔进大洞（难，但做得到）', nade.north);
check(nade.c11.flat >= 5 && nade.north.flat === 0, '箱顶上能从豁口平着扔进去（仰角 45° 以内），地面只能高抛', { c11: nade.c11.flat, north: nade.north.flat, west: nade.west.n, south: nade.south.n });

// 5. 摔伤
const fall = await p.evaluate(() => {
  const drop = (x, y, z, tx, tz, jump) => {
    place(x, y, z, tx, tz);
    tick(0.05);
    hold('KeyW'); if (jump) press('Space');
    let slow = 0;
    for (let i = 0; i < 150; i++) { tick(1 / 60); slow = Math.max(slow, game.player.landSlow); if (game.player.onGround && game.player.position.y < 0.01 && i > 10) break; }
    release('KeyW');
    return { hp: r2(game.player.health), slow: r2(slow), y: r2(game.player.position.y) };
  };
  const res = {
    box: drop(-6.3, 2.6, 18.6, -6.3, 10),            // C1 箱顶往北走下来（C4 / C5 叠了两层上不去了，#337）
    boxJump: drop(-6.3, 2.6, 18.6, -6.3, 10, true),
  };
  // 中央平台（1.4 米）跳起来再下来，最高 2.45 米：不掉血
  place(0, 2.45, 9, 0, 20); game.player.onGround = false; tick(1.2);
  res.platform = { hp: game.player.health, slow: r2(game.player.landSlow), y: r2(game.player.position.y) };
  // 二楼：从窗台外沿掉下去
  place(4, 3, -13.6, 4, -5); game.player.onGround = false; tick(1.5);
  res.floor2 = { hp: r2(game.player.health), y: r2(game.player.position.y) };
  // 腿软时走得慢
  place(-6.3, 2.6, 18.6, -6.3, 10); hold('KeyW');
  for (let i = 0; i < 150 && !(game.player.landSlow > 0); i++) tick(1 / 60);
  const z0 = game.player.position.z; tick(0.4); const slowV = Math.abs(game.player.position.z - z0) / 0.4;
  tick(1); const z1 = game.player.position.z; tick(0.4); const fastV = Math.abs(game.player.position.z - z1) / 0.4;
  res.speed = { slow: r2(slowV), normal: r2(fastV) };
  // 摔不死
  place(4, 3, -13.6, 4, -5); game.player.health = 5; game.player.onGround = false; tick(1.5);
  res.low = { hp: game.player.health, alive: game.player.alive };
  // NPC
  const b = game.bots.bots[0];
  place(40, 0, 40, 0, 0);
  b.pos.set(4, 3, -13.6); b.vel.set(0, 0, 0); b.fallTop = 3; b.protect = 0; b.onGround = false; b.health = 100;
  for (let i = 0; i < 90; i++) b.move(1 / 60, 0, 0, 0);
  res.bot = { hp: r2(b.health), y: r2(b.pos.y), slow: b.landSlow > 0 };
  parkBots();
  return res;
});
check(fall.box.hp < 100 && fall.box.hp >= 85 && fall.box.slow > 0.4, '从集装箱顶走下来：轻微掉血（约 10）、腿软半秒', fall.box);
check(fall.boxJump.hp < fall.box.hp, '从箱顶跳起来再下来：掉得更多', fall.boxJump);
check(fall.floor2.hp < 90 && fall.floor2.hp >= 80, '从二楼掉下来：掉 13 左右', fall.floor2);
check(fall.platform.hp === 100 && fall.platform.slow === 0, '从中央平台（1.4 米）跳下来不掉血', fall.platform);
check(fall.speed.slow < fall.speed.normal * 0.6, '腿软时走得慢', fall.speed);
check(fall.low.hp === 1 && fall.low.alive, '摔不死（最少剩 1 点血）', fall.low);
check(fall.bot.hp < 90 && fall.bot.hp >= 80 && fall.bot.slow, 'NPC 从二楼掉下来一样掉血、腿软', fall.bot);

// 6. 寻路
const paths = await p.evaluate(() => {
  const nav = game.bots.nav;
  const go = (a, b) => {
    const path = nav.findPath(V(...a), V(...b));
    if (!path || !path.length) return null;
    const e = path[path.length - 1];
    let drop = 0, y = a[1];
    for (const q of path) { if (!q.ladder) drop = Math.max(drop, y - q.y); y = q.y; }
    return { n: path.length, foot: path.some((q) => Math.abs(q.x - 16.8) < 0.8 && q.z < -25 && q.y < 1), end: [r2(e.x), r2(e.y), r2(e.z)], ladders: path.filter((q) => q.ladder).map((q) => q.ladder.id), drop: r2(drop),
      stairFoot: path.some((q) => q.x < -1 && q.x > -2.5 && q.z < -21.2 && q.z > -22.9 && q.y < 0.5), pit: path.some((q) => q.x < -3.5 && q.z > -18.5 && q.z < -14 && q.x > -8) };
  };
  return {
    room: go([8, 0, 0], [9.4, 3, -26.2]),
    ext: go([20, 0, -8], [16.8, 3, -21]),
    extDown: go([16.8, 3, -21], [20, 0, -8]),
    roof: go([-5, 0, -33], [-5, 4.5, -27.5]),
    roofIn: go([-5, 4.5, -27.5], [1.5, 3, -24.5]),
    down: go([1, 2.6, -31.2], [20, 0, -10]),
    out: go([4, 3, -17], [4, 0, -6]),
    cells: nav.count, buildMs: Math.round(nav.buildMs),
  };
});
const endAt = (q, x, y, z) => q && Math.hypot(q.end[0] - x, q.end[2] - z) < 1 && Math.abs(q.end[1] - y) < 0.05;
check(endAt(paths.room, 9.4, 3, -26.2) && !paths.room.ladders.length, '寻路：货场 → 二楼东北角的出生点，不爬梯子', paths.room);
check(endAt(paths.ext, 16.8, 3, -21) && !paths.ext.ladders.length && paths.ext.foot && paths.extDown && paths.extDown.foot && !paths.extDown.ladders.length, '寻路：东道 ↔ 东侧外楼梯的平台，上下都从楼梯北头走（#341）', { up: paths.ext, down: paths.extDown });
check(endAt(paths.roof, -5, 4.5, -27.5) && paths.roof.ladders.includes('LD7'), '寻路：后巷 → 楼顶豁口，爬高梯 LD7', paths.roof);
check(endAt(paths.roofIn, 1.5, 3, -24.5) && !paths.roofIn.ladders.length && paths.roofIn.drop > 1.4, '寻路：豁口 → 二楼，直接跳进去', paths.roofIn);
check(paths.down && paths.down.ladders.includes('LD8') && paths.down.drop < 2.5, '寻路：从 C11 箱顶下来走梯子，不往下跳（会摔伤）', paths.down);
// 室内楼梯有护墙后（#353）是一条直的夹道，路线拉直成"楼梯口 → 楼梯脚"两个点，中间差 3 米不是往下跳：按"经过楼梯脚、不经过坑"判断
check(endAt(paths.out, 4, 0, -6) && paths.out.stairFoot && !paths.out.pit && !paths.out.ladders.length, '寻路：二楼 → 货场，走室内楼梯（经过楼梯脚），不跳窗、不跳坑', paths.out);
console.log('    寻路格子', paths.cells, '个节点，建格子', paths.buildMs, 'ms');

// 7. 小队对战的出生
const sq = await p.evaluate(() => {
  const out = {};
  const run = (home) => {
    Game.Config.squad.homeSide = home;
    game.startMode('squad');
    const m = game.bots, me = game.player.team;
    const info = (a) => ({ x: r2(a.position.x), y: r2(a.position.y), z: r2(a.position.z), role: a.role });
    return { n: m.bots.length, role: m.roleOf(me), player: at(),
      mates: m.bots.filter((b) => b.team === me).map(info), foes: m.bots.filter((b) => b.team !== me).map(info) };
  };
  out.attack = run('south');
  out.defend = run('north');
  // 备用点和中路：守方挑点，敌人站在不同的地方
  const m = game.bots, def = game.player.team;
  for (const b of m.bots) { b.pos.set(80, 0, 80 + Math.random()); b.updateBox(); b.update = () => false; }
  game.player.position.set(80, 0, 70);
  const pick = (avoid, n = 40) => { const c = {}; for (let i = 0; i < n; i++) { const s = m.pickSquadSpawn(def, avoid.map((a) => V(...a)), [], null); c[s.id] = (c[s.id] || 0) + 1; } return c; };
  out.far = pick([[0, 0, 20], [9, 0, 16]]);
  out.inside = pick([[-6.4, 0, -15.5], [14.4, 0, -15.5], [-6.4, 3, -15.5], [4, 3, -19], [12, 3, -20]]);
  out.overrun = pick([[-6.4, 0, -15.5], [14.4, 0, -15.5], [-6.4, 3, -15.5], [4, 3, -19], [12, 3, -20], [13, 0, -31]]);
  Game.Config.squad.homeSide = 'random';
  return out;
});
const inHouse = (q) => q.x > -8 && q.x < 16 && q.z > -28 && q.z < -14;
check(sq.attack.n === 5 && sq.defend.n === 5, '小队对战是 3v3（你 + 2 个队友 对 3 个敌人）', { attack: sq.attack.n, defend: sq.defend.n });
check(sq.attack.role === 'attack' && sq.attack.player[2] > 5 && sq.attack.mates.every((b) => b.z > 5 && b.role === 'attack') && sq.attack.foes.every((b) => inHouse(b) && b.role === 'defend'),
  '你在南头时是攻方：你和队友出生在南头，敌人都出生在楼里', sq.attack);
check(sq.defend.role === 'defend' && inHouse({ x: sq.defend.player[0], z: sq.defend.player[2] }) && sq.defend.mates.every((b) => inHouse(b) && b.role === 'defend') && sq.defend.foes.every((b) => b.z > 5 && b.role === 'attack'),
  '你在北头时是守方：你和队友出生在楼里，敌人在南头', sq.defend);
const ids = (c) => Object.keys(c).sort().join(',');
check(ids(sq.far) === 'S13,S14,S15,S16', '敌人离得远：守方只在楼里的 4 个点里挑（不用备用点）', sq.far);
check(ids(sq.inside) === 'S17', '敌人进了楼、楼里的点都不安全：用楼北的备用点', sq.inside);
check(Object.keys(sq.overrun).every((k) => ['S7', 'S8', 'S9'].includes(k)), '备用点也不安全：到中路的点出生（从外面往回打）', sq.overrun);

// 8. NPC 的攻守
const npc = await p.evaluate(() => {
  const out = {};
  Game.Config.bots.situation.on = true;
  Game.Config.squad.homeSide = 'south';   // 你是攻方，敌人守楼
  game.startMode('squad');
  const m = game.bots, me = game.player.team;
  // 玩家和队友挪走、不参与：只看守方
  game.player.position.set(80, 0, 80); game.player.protect = 999;
  const mates = m.bots.filter((b) => b.team === me), foes = m.bots.filter((b) => b.team !== me);
  for (const b of mates) { b.pos.set(80, 0, 85 + Math.random()); b.updateBox(); b._update = b.update; b.update = () => false; }
  let outside = 0, n = 0;
  const atPost = foes.map(() => 0);
  for (let i = 0; i < 40 * 30; i++) {
    m.update(1 / 30);
    foes.forEach((b, k) => { if (b.post && Math.hypot(b.post.x - b.pos.x, b.post.z - b.pos.z) < 1 && Math.abs(b.post.y - b.pos.y) < 0.1) atPost[k] += 1 / 30; });
    if (i % 15 === 0) for (const b of foes) { n++; if (!m.inHold(b.pos)) outside++; }
  }
  out.atPost = atPost.map(r2);
  out.guard = { outside, n, posts: foes.map((b) => b.post && [b.post.x, b.post.y, b.post.z, r2(Math.hypot(b.post.x - b.pos.x, b.post.z - b.pos.z)), r2(b.pos.y)]), states: foes.map((b) => b.state) };
  out.distinct = new Set(foes.map((b) => b.post && b.post.src)).size;
  // 守方听到楼外的枪声：不出楼，换到朝那边的守位
  for (const b of foes) b.hear(V(8, 0, 2), null, 0, true);
  out.heard = foes.map((b) => ({ state: b.state, post: b.post && [b.post.x, b.post.z] }));
  for (let i = 0; i < 10 * 30; i++) m.update(1 / 30);
  out.afterHear = foes.every((b) => m.inHold(b.pos));
  // 攻方挑入口：多挑几次，要分散
  const a = mates[0]; a.pos.set(0, 0, 20);
  const cnt = {};
  for (let i = 0; i < 400; i++) { const e = m.pickEntry(a); const k = e.x + ',' + e.y + ',' + e.z; cnt[k] = (cnt[k] || 0) + 1; }
  out.entries = cnt;
  // 攻方进楼：守方挪走，队友从南头出发，看多久进到楼里
  for (const b of foes) { b.pos.set(80, 0, 60 + Math.random()); b.updateBox(); b.update = () => false; b.alive = true; }
  const S = game.world.spawns.filter((s) => s.z > 5);
  mates.forEach((b, i) => { b.update = b._update; b.pos.set(S[i].x, 0, S[i].z); b.fallTop = 0; b.updateBox(); b.state = 'patrol'; b.engageT = 0; b.entry = null; b.path = null; });
  const tIn = mates.map(() => null);
  for (let i = 0; i < 90 * 30 && tIn.some((t) => t === null); i++) { m.update(1 / 30); mates.forEach((b, k) => { if (tIn[k] === null && inHouse(b.pos)) tIn[k] = r2(i / 30); }); }
  out.enter = { tIn, entry: mates.map((b) => b.entry && [b.entry.x, b.entry.y, b.entry.z]) };
  // 指定走楼顶豁口
  const b = mates[0], roofE = game.world.navPoints.find((q) => q.role === 'entry' && q.y > 4);
  b.pos.set(-14.5, 0, -30); b.fallTop = 0; b.updateBox(); b.health = 100; b.state = 'patrol'; b.entry = roofE; b.path = null; b.climb = null;
  b.startSearch(V(1.5, 3, -24.5)); b.hunting = true; b.searchTimer = 200;
  let top = 0, t = null;
  for (let i = 0; i < 60 * 30 && t === null; i++) { m.update(1 / 30); top = Math.max(top, b.pos.y); if (top > 4.4 && b.onGround && Math.abs(b.pos.y - 3) < 0.05 && inHouse(b.pos)) t = r2(i / 30); }
  out.roof = { t, top: r2(top), hp: b.health, at: [r2(b.pos.x), r2(b.pos.y), r2(b.pos.z)], state: b.state };
  Game.Config.squad.homeSide = 'random';
  return out;
});
check(npc.guard.outside === 0 && npc.atPost.every((t) => t > 5), '守方 40 秒里没人出楼，每个人都在守位上站了 5 秒以上（守一阵换一个）', { atPost: npc.atPost, ...npc.guard });
check(npc.distinct === 3, '三个守方各守各的位置', npc.distinct);
check(npc.heard.every((h) => h.state === 'patrol' && h.post) && npc.afterHear, '守方听到楼外的枪声：不出去找，换守位', npc.heard);
const used = Object.keys(npc.entries);
check(used.length === 5 && Math.min(...Object.values(npc.entries)) >= 8, '攻方挑入口：5 个入口都会被挑到（近的多、要爬的少）', npc.entries);
check(npc.enter.tIn.every((t) => t !== null && t < 80), '两个攻方队友（没人拦）都在 80 秒内进了楼', npc.enter);
check(npc.roof.t !== null && npc.roof.top > 4.4 && npc.roof.hp === 100, 'NPC 走楼顶豁口：爬高梯、翻进去落在二楼，不掉血', npc.roof);

// 10. 二楼的视野和东西两路的走廊（#333）
const sight = await p.evaluate(() => {
  Game.Config.bots.situation.on = false;
  game.startMode('duel'); parkBots();
  const m = game.bots, R = 0.3;
  const free = (x, y, z) => { const b = new THREE.Box3(V(x - R, y + 0.05, z - R), V(x + R, y + 1.7, z + R)); return !m.colliders.some((c) => Game.Physics.overlaps(b, c)); };
  // 二楼所有站得下的位置（每 0.4 米一个）的眼睛
  const eyes = [];
  for (let x = -7.6; x <= 15.6; x += 0.4) for (let z = -27.6; z <= -14.4; z += 0.4) if (free(x, 3, z) && !free(x, 2.7, z)) eyes.push(V(x, 4.6, z));
  const seen = (x, z) => eyes.some((e) => m.hasLineOfSight(e, V(x, 1.6, z)) || m.hasLineOfSight(e, V(x, 1.2, z)));
  const lane = (x, z0, z1) => { const l = []; for (let z = z0; z >= z1; z -= 1) if (free(x, 0, z) && seen(x, z)) l.push(z); return l; };
  const out = { eyes: eyes.length,
    mid: [[-6, -8], [-8, -3], [-7, -5]].map(([x, z]) => seen(x, z)),
    west: lane(-13.5, 7, -10), east: lane(19.5, 7, -10), eastFar: lane(22.3, 7, -10),   // 再往北的最后两三米归东西窄窗管
    inWest: [3, 1, -1, -7, -11].filter((z) => seen(-16.7, z)), inWestAll: (() => { const l = []; for (let z = 4.5; z >= -12.5; z -= 0.5) if ([-17.3, -16.7, -16.1].some((x) => seen(x, z))) l.push(z); return l; })(), inEast: [6.5, 1.5, -3.5, -8.5].filter((z) => seen(24.6, z)),   // 走廊避开门洞（z -5）北侧 3 米：楼西移后从坑沿斜着穿过门洞能看到那一段（#337）；货棚只看有墙的那几段，缺口本来就会被看到
    sideW: seen(-13, -17.1), sideE: seen(24, -17.1) };
  // 西南角的坑（#333）：坑沿两个守位（东沿 N50、北沿 N52，脚底 3 米）的人从脚到头露几处；坑里没有楼板；楼梯口看得到坑沿的人
  const los = (a, b) => m.hasLineOfSight(V(...a), V(...b));
  const from = { platform: [0.75, 3.0, 0.25], platformSide: [-5.6, 1.6, 0.25], westLane: [-13.5, 1.6, -6], front: [-6, 1.6, -4], westFar: [-13.5, 1.6, 6], wall: [-6, 1.6, -12.5] };
  const body = (x, z) => [[x, 3.3, z], [x, 4.2, z], [x, 4.6, z]];
  const lips = { east: [-4.4, -16.5], north: [-7, -18.7] };
  out.exposed = Object.fromEntries(Object.entries(lips).map(([n, [x, z]]) => [n, Object.fromEntries(Object.entries(from).map(([k, e]) => [k, body(x, z).filter((q) => los(e, q)).length]))]));
  out.sees = Object.fromEntries(Object.entries(lips).map(([n, [x, z]]) => [n, Object.entries(from).filter(([k, e]) => los([x, 4.6, z], e)).map(([k]) => k)]));
  out.back = los([2.5, 4.6, -20.5], [-4.4, 4.2, -16.5]);
  out.holeFloor = [[-6, -15], [-7, -17], [-5.6, -16.5]].filter(([x, z]) => !free(x, 2.7, z)).length;
  // 踩空：从坑的东沿（N50 那里）往西走，掉到一楼，掉血不死
  place(-4.4, 3, -16.5, -9, -16.5); hold('KeyW'); for (let i = 0; i < 180 && !(game.player.onGround && game.player.position.y < 1.5); i++) tick(1 / 60); release('KeyW');
  out.fallIn = { at: at(), hp: game.player.health };
  // 爬不上来：站在碎块顶上（1.0）、一楼地面上、西门外、南墙外，朝各个方向助跑起跳，落脚最高到哪
  let top = 0;
  for (const [sx, sy, sz] of [[-6, 1, -14.7], [-6.6, 1, -14.9], [-5.4, 1, -14.9], [-7.2, 0.5, -14.7], [-6.8, 0, -17], [-10, 0, -15.8], [-6, 0, -12.5]]) for (const [tx, tz] of [[-5.1, -10], [-14, -16.9], [-5.1, -25], [4, -16.9], [-10, -12], [2, -12], [2, -22]]) for (const run of [0.05, 0.2]) {
    place(sx, sy, sz, tx, tz); tick(0.05);
    hold('KeyW'); hold('ControlLeft'); tick(run); press('Space');
    for (let i = 0; i < 90; i++) { tick(1 / 60); const q = game.player.position; if (game.player.onGround && q.x > -8.1 && q.x < 16 && q.z > -28 && q.z < -13.9) top = Math.max(top, q.y); }
    release('KeyW'); release('ControlLeft');
  }
  out.climbTop = r2(top);
  // 走廊走得通：从南口按住 W 走到北口
  const thru = (x, z0, z1) => { place(x, 0, z0, x, z1 - 5); hold('KeyW'); for (let i = 0; i < 600 && game.player.position.z > z1; i++) tick(1 / 60); release('KeyW'); return at(); };
  out.walkW = thru(-16.7, 5.5, -13.5); out.walkE = thru(24.6, 8.5, -12.5);
  return out;
});
check(sight.eyes > 500 && sight.mid.every(Boolean) && sight.west.length >= 6, '二楼（西南角的坑沿）看得到中路靠西的一半和西路', { eyes: sight.eyes, mid: sight.mid, west: sight.west.length });
check(sight.east.length === 0 && sight.eastFar.length === 0, '二楼的任何位置都看不到东路上站着的人（货棚南口到离北口两三米这一段，断墙夹着视线）', { east: sight.east, eastFar: sight.eastFar });
check(sight.inWest.length === 0 && sight.inEast.length === 0, '西路走廊、东路货棚有墙的几段里面，二楼看不到', { w: sight.inWest, e: sight.inEast, 走廊里看得到的z: sight.inWestAll });
check(sight.exposed.north.platform >= 2 && sight.exposed.north.platformSide >= 1 && sight.exposed.east.westLane >= 1 && sight.exposed.east.front === 0, '站在坑沿的人没有贴身的掩体：北沿对中央平台台上露出上半身、对平台侧面露出头，东沿对西路露出头；豁口有 0.8 米的下沿，楼前近处看不到他（#337）', sight.exposed);
check(sight.holeFloor === 0 && sight.fallIn.at[1] < 1.5 && sight.fallIn.hp < 100 && sight.fallIn.hp >= 80 && sight.back, '坑里没有楼板：踩空掉到一楼（掉血不死）；楼梯口上来的人看得到坑沿的人', { holeFloor: sight.holeFloor, fallIn: sight.fallIn, back: sight.back, sees: sight.sees });
check(sight.climbTop < 2.5, '一楼踩着碎块助跑起跳也上不了二楼（3.0）和一楼的墙头（2.7）', sight.climbTop);
check(!sight.sideW && !sight.sideE, '二楼站着看不到楼的正西（西墙补上了，#337）和正东（东窗的窗台抬到 1.7 米，#363）', { w: sight.sideW, e: sight.sideE });
check(sight.walkW[2] <= -13.5 && Math.abs(sight.walkW[0] + 16.7) < 0.8 && sight.walkE[2] <= -12.5 && Math.abs(sight.walkE[0] - 24.6) < 0.8, '两条走廊从南口一路走得到北口', { w: sight.walkW, e: sight.walkE });

const laneT = await p.evaluate(() => {
  const out = {};
  Game.Config.bots.situation.on = true;
  Game.Config.squad.homeSide = 'south';
  game.startMode('squad');
  const m = game.bots, me = game.player.team, A = Game.Config.bots.assault;
  game.player.position.set(80, 0, 80); game.player.protect = 999;
  const mates = m.bots.filter((b) => b.team === me), foes = m.bots.filter((b) => b.team !== me);
  for (const b of foes) { b.pos.set(80, 0, 60 + Math.random()); b.updateBox(); b.update = () => false; }
  const E = (x, z) => game.world.navPoints.find((n) => n.role === 'entry' && n.x === x && n.z === z);
  const westDoor = E(-6.6, -15.8), eastStair = E(16.8, -21), front = E(4, -15.6);   // 东门封了（#363），东路货棚通向外楼梯
  out.approach = game.world.navPoints.filter((n) => n.role === 'approach').map((n) => n.lane).sort().join(',');
  const use = A.laneUse; A.laneUse = 1;
  const pts = (l) => l.map((n) => [n.x, n.z]);
  out.west = pts(m.pickLane({ pos: V(-9, 0, 22) }, westDoor));
  out.east = pts(m.pickLane({ pos: V(19, 0, 22.9) }, eastStair));
  out.front = pts(m.pickLane({ pos: V(0, 0, 24) }, front));
  out.half = pts(m.pickLane({ pos: V(-16.5, 0, 0) }, westDoor));   // 在走廊中段出生：不回头走南口那个点
  A.laneUse = 0; out.never = pts(m.pickLane({ pos: V(-9, 0, 22) }, westDoor)); A.laneUse = 1;
  // 真走一遍：两个队友各走一条走廊
  const run = (b, from, entry, want) => {
    b.pos.set(from[0], 0, from[1]); b.fallTop = 0; b.updateBox(); b.health = 100; b.state = 'patrol'; b.path = null; b.entry = entry; b.lane = m.pickLane(b, entry);
    b.startSearch(V(4, 0, -19));
    const near = want.map(() => 99); let inside = 0, t = null;
    for (let i = 0; i < 80 * 30 && t === null; i++) {
      m.update(1 / 30);
      want.forEach((w, k) => { near[k] = Math.min(near[k], Math.hypot(b.pos.x - w[0], b.pos.z - w[1])); });
      if (Math.abs(b.pos.x - want[0][0]) < 1.1 && b.pos.z < want[0][1] && b.pos.z > want[1][1]) inside += 1 / 30;
      if (inHouse(b.pos)) t = r2(i / 30);
    }
    return { t, near: near.map(r2), inside: r2(inside), left: b.lane.length, at: [r2(b.pos.x), r2(b.pos.z)], state: b.state };
  };
  mates[1].pos.set(80, 0, 90); mates[1].updateBox(); const u1 = mates[1].update; mates[1].update = () => false;
  out.runW = run(mates[0], [-9, 22], westDoor, [[-16.7, 3.5], [-16.7, -11.5]]);
  mates[0].pos.set(80, 0, 90); mates[0].updateBox(); mates[0].update = () => false; mates[1].update = u1;
  out.runE = run(mates[1], [19, 22.9], eastStair, [[24.6, 6.5], [24.6, -10.5]]);
  A.laneUse = use; Game.Config.squad.homeSide = 'random';
  return out;
});
check(laneT.approach === 'east,east,west,west', '地图里有东西两条走廊的路点（各 2 个）', laneT.approach);
check(laneT.west.length === 2 && laneT.west[0][1] > laneT.west[1][1] && laneT.east.length === 2 && laneT.east[0][1] > laneT.east[1][1], '攻方去西门 / 东侧外楼梯：先穿同侧的走廊，从南口那个点走到北口那个点', { west: laneT.west, east: laneT.east });
check(laneT.front.length === 0 && laneT.never.length === 0, '去正门的不绕去走廊；laneUse 是 0 时谁都不走', { front: laneT.front, never: laneT.never });
check(laneT.half.length === 1 && laneT.half[0][1] < 0, '在走廊中段（中路出生点 S9）出发的不回头，只走北口那个点', laneT.half);
check(laneT.runW.t !== null && laneT.runW.near.every((d) => d < 1.2) && laneT.runW.inside > 3, 'NPC 真的从西路走廊里穿过去，再进楼', laneT.runW);
check(laneT.runE.t !== null && laneT.runE.near.every((d) => d < 1.2) && laneT.runE.inside > 3, 'NPC 真的从东路货棚里穿过去，再走外楼梯进楼', laneT.runE);

// 截图（不画界面和枪）：楼的南面、后巷看高梯和豁口、一楼大厅、二楼往洞口看；preview 是首页地图卡片的预览图
// （docs/ui.md 的"地图预览图"，缩成 640×360 的 webp 放 assets/ui/maps/outpost.webp）
await p.evaluate(() => { game.startMode('range'); document.getElementById('hud').style.display = 'none'; });
// 11. 3 个人守 5 路（#363）：东门、一楼北窗砌上了；正门里的铁门还在（#346，打不穿），顶着它的铁柜去掉了，正门照样走得进来；
//     二楼东窗没有窗罩，窗台 1.7 米（和人一样高）：站着看不到外面，跳起来才看得到
const five = await p.evaluate(() => {
  const m = game.bots, S = game.world.shootables, los = (a, b) => m.hasLineOfSight(V(...a), V(...b));
  const solid = (x, y, z) => m.colliders.some((c) => c.containsPoint(V(x, y, z)));
  const sn = Game.Config.loadout.rifle.sniper.penetration;
  const r = Game.Ballistics.trace(V(-7.85, 1.4, -15.4), V(1, 0, 0), S, sn, 30);
  const out = {
    eastDoor: [0.3, 1.1, 2.0].every((y) => solid(15.85, y, -15.8)), northWin: [1.2, 1.6, 2.1].every((y) => solid(5.5, y, -27.85)),
    westDoor: !solid(-7.85, 1.1, -15.8), northDoor: !solid(0, 1.1, -27.85), frontDoor: !solid(4, 1.1, -14.15),
    southWins: !solid(-2.5, 1.6, -14.15) && !solid(10.5, 1.6, -14.15), northWin2: !solid(4.5, 4.6, -27.85),
    cabinet: solid(3.05, 1, -16.3), door: { stop: !!r.stop, at: r.stop ? r2(-7.85 + r.stopDist) : null, kind: r.stop ? Game.Ballistics.kindOf(r.stop.object) : null },
    hood: solid(16.45, 4.5, -17.65) || solid(16.45, 4.5, -16.55) || solid(16.45, 6.1, -17.1),
    sill: solid(15.85, 4.65, -17.1) && !solid(15.85, 4.75, -17.1), lintel: !solid(15.85, 5.15, -17.1) && solid(15.85, 5.25, -17.1),
  };
  // 从正门外走进大厅
  place(4, 0, -12.5, 4, -20); hold('KeyW'); for (let i = 0; i < 90; i++) tick(1 / 60); game.input.down.clear();
  out.walkIn = at();
  // 大厅西半边 → 东半边：原来铁柜的位置（z -16.3）直接走得过去
  place(0.5, 0, -16.3, 12, -16.3); hold('KeyW'); for (let i = 0; i < 90; i++) tick(1 / 60); game.input.down.clear();
  out.cross = at();
  // 二楼东窗：楼正东地面上站着的人（x 18 ~ 25，对着窗和偏南偏北各 3 米）。屋里离窗 0.5 / 1 / 2 / 3 米各站一次：站着看得到几个；原地跳一次，看得到人的时间
  const foes = []; for (let x = 18; x <= 25; x += 1) for (const z of [-20, -17.1, -14]) foes.push([x, 1.6, z]);
  const eye = () => { const q = game.player.position; return [q.x, q.y + Game.Config.player.eyeHeight, q.z]; };
  const sees = () => foes.filter((f) => los(eye(), f)).length;
  out.win = [0.5, 1, 2, 3].map((back) => {
    place(15.7 - back, 3, -17.1, 30, -17.1); tick(0.05);
    const stand = sees();
    press('Space');
    let t = 0, best = 0, top = 0;
    for (let i = 0; i < 90; i++) { tick(1 / 60); const n = sees(); if (n) t += 1 / 60; best = Math.max(best, n); top = Math.max(top, game.player.position.y - 3); if (i > 10 && game.player.onGround) break; }
    game.input.down.clear();
    return { back, stand, jumpT: r2(t), best, top: r2(top) };
  });
  // 反过来：楼正东地面上的人看不到屋里站着的人的头
  out.lookIn = foes.filter((f) => [14.7, 13.7, 12.7].some((x) => los(f, [x, 4.6, -17.1]) || los(f, [x, 4.2, -17.1]))).length;
  return out;
});
check(five.eastDoor && five.northWin && five.westDoor && five.northDoor && five.frontDoor && five.southWins && five.northWin2,
  '东门、一楼北窗砌上了；正门、西门、北门、南面两扇窗、二楼的北窗还在（#363）', five);
check(!five.cabinet && five.door.stop && five.door.kind === 'plate' && Math.abs(five.door.at - 3.2) < 0.1, '铁柜去掉了，正门里的铁门还在、狙击也打不穿（plate）', { cabinet: five.cabinet, door: five.door });
check(five.walkIn[2] < -16 && Math.abs(five.walkIn[0] - 4) < 0.6 && five.cross[0] > 5, '正门照样走得进来；大厅里原来铁柜的位置直接走得过去', { walkIn: five.walkIn, cross: five.cross });
check(!five.hood && five.sill && five.lintel, '二楼东窗没有窗罩，窗台 1.7 米（4.7）、窗顶 2.2 米（5.2）', { hood: five.hood, sill: five.sill, lintel: five.lintel });
check(five.win.every((w) => w.stand === 0) && five.lookIn === 0, '二楼东窗：站着看不到楼正东地面上的人，外面也看不到屋里站着的人', { win: five.win, lookIn: five.lookIn });
check(five.win.some((w) => w.jumpT > 0 && w.best > 0), '二楼东窗：跳起来看得到楼正东的人（看得到的时间见数据）', five.win);
console.log('    二楼东窗跳起来看：', JSON.stringify(five.win));

// 12. 豁口挪到西北角，二楼出生点开阔、有地面标记（#348）
const nw = await p.evaluate(() => {
  const m = game.bots, w = game.world, solid = (x, y, z) => m.colliders.some((c) => c.containsPoint(V(x, y, z)));
  const los = (a, b) => m.hasLineOfSight(V(...a), V(...b));
  const up = w.spawns.filter((s) => s.y > 0);
  Game.Config.squad.homeSide = 'north';
  game.startMode('squad');
  const marks = m.marks ? m.marks.group.children.map((c) => [r2(c.position.x), r2(c.position.y), r2(c.position.z)]) : [];
  game.startMode('duel');
  const out = { breachW: !solid(-4.5, 5, -27.85) && solid(-4.5, 4, -27.85), eastShut: solid(12.5, 5, -27.85), holeW: !solid(-4, 6.1, -25.5), roofE: solid(12, 6.1, -25.5),
    ladder: w.ladders.find((l) => l.id === 'LD7').x, roomGone: !solid(-5.65, 4, -23) && !solid(2, 4, -26.65), rail: solid(1, 3.5, -22.9),
    up: up.map((s) => [s.id, s.x, s.z]), open: up.map((s) => [[4, 4.6, -20], [14.4, 4.6, -21], [1, 4.6, -25]].filter((e) => los(e, [s.x, 4.6, s.z])).length),
    underHole: up.filter((s) => s.x < 0).length, marks: marks.length, spawns: w.spawns.length, markUp: marks.filter((q) => q[1] > 3).length, marksAfter: !!m.marks };
  Game.Config.squad.homeSide = 'random';
  parkBots();
  return out;
});
check(nw.breachW && nw.eastShut && nw.holeW && nw.roofE && nw.ladder === -5, '豁口、屋顶的洞、高梯在北墙西头，东头的墙和屋顶补上了（#348）', nw);
check(nw.roomGone && nw.rail && nw.up.length === 2 && nw.underHole === 0 && nw.open.every((n) => n >= 2), '二楼西北屋拆了（楼梯口北边有栏杆）；二楼两个出生点在东北角、不在洞底下，周围是开阔的（大厅、东门洞、北边都看得到）', nw);
check(nw.marks === nw.spawns && nw.markUp === 2 && !nw.marksAfter, '小队对战里每个出生点地上都有标记（二楼的在二楼地面），换模式就收掉', { marks: nw.marks, spawns: nw.spawns, up: nw.markUp });

const shot = async (name, cam, look, type = 'jpeg') => {
  await p.evaluate(([c, l]) => {
    const pl = game.player;
    pl.alive = true;
    pl.position.set(c[0], c[1] - 1.6, c[2]); pl.velocity.set(0, 0, 0);
    pl.yaw = Math.atan2(-(l[0] - c[0]), -(l[2] - c[2]));
    pl.pitch = Math.atan2(l[1] - c[1], Math.hypot(l[0] - c[0], l[2] - c[2]));
    pl.update(0, game.input); game.camera.updateMatrixWorld();
    pl.alive = false;   // 不画手里的枪
  }, [cam, look]);
  await p.waitForTimeout(1500);
  await p.screenshot(type === 'png' ? { path: OUT + 'outpost-' + name + '.png', type } : { path: OUT + 'outpost-' + name + '.jpg', type, quality: 85 });
};
await shot('south', [4, 5, 6], [4, 3, -14]);
await shot('north', [22, 3, -34.5], [11, 4, -27]);
await shot('hall', [-6, 1.6, -15.5], [10, 1.2, -21]);
await shot('floor2', [-3, 4.6, -16], [12, 4.2, -25]);
await shot('west', [-13.5, 3.2, 12], [-16.7, 1.4, -8]);
await shot('east', [19.5, 3.2, 16], [24.6, 1.4, -8]);
await shot('stack', [-3, 1.7, 9], [-11.5, 2.6, 0]);              // 攻方视角看叠了两层的 C4 和东移的油桶堆（#337）
await shot('east-lane', [20, 1.7, 17], [20, 1.5, -15]);         // 攻方视角看收窄后的东路
await shot('stairs', [22, 1.7, -32], [16.5, 2.2, -22]);              // 东侧外楼梯：从东北角看，北头起步往南上（#341）
await shot('stairs-south', [22, 1.7, -8], [17, 3, -21]);           // 攻方从东路过来看到的：南头的墙和护墙，看不到楼梯上的人
await shot('stairs-top', [14, 4.6, -21], [24, 2, -22]);            // 二楼门洞里往外看平台
await shot('breach', [-14, 1.7, -4], [-7, 3.6, -15.5]);          // 从西南面的地面看炸开的墙角
await shot('breach-in', [1, 4.6, -19.6], [-6.5, 3.2, -15.5]);    // 二楼大厅往坑看
await shot('breach-view', [-4.4, 4.6, -16.5], [-13, 0, -2]);      // 坑的东沿往外看（西路）
await shot('breach-view-n', [-7, 4.6, -18.7], [0, 1.5, 0]);      // 坑的北沿往外看（中路）
await shot('breach-1f', [0, 1.6, -19], [-7, 2.6, -14.5]);        // 一楼大厅往西南角看：头顶是坑，墙角堆着碎块
await p.evaluate(() => { Game.Config.squad.homeSide = 'south'; game.startMode('squad'); for (const b of game.bots.bots) { b.pos.set(80, 0, 80); b.updateBox(); b.update = () => false; } });
await shot('nw-breach-in', [5, 4.6, -20.5], [-4.5, 4.2, -26.5]);     // 二楼大厅往西北角看：豁口、屋顶的洞、碎楼板（#348）
await shot('nw-breach-out', [-9, 1.6, -36], [-4.5, 4.5, -28]);       // 后巷看北墙西头：高梯和豁口，旁边是 C11
await shot('ne-spawn', [7.5, 4.6, -21.5], [11.5, 3, -26]);           // 二楼东北角的两个出生点和地面标记
await shot('door-hall', [8.5, 1.6, -19.5], [3.2, 1.1, -15.6]);     // 大厅里看正门的铁门（#346；铁柜 #363 去掉了）
await shot('door-west', [-7.2, 1.6, -15.8], [16, 1.4, -15.8]);    // 西门里往东看：东门砌上了（#363）
await shot('door-east', [15.2, 1.6, -15.8], [-8, 1.4, -15.8]);    // 大厅东头（背靠东墙）往西门看
await shot('east-wall', [25, 1.7, -8], [16, 2.6, -17]);            // 东路看楼的东墙：门砌上了，二楼一扇高窗（#363）
await shot('east-window', [11.5, 4.6, -17.1], [16, 4.9, -17.1]);   // 二楼屋里看东窗：窗台和人一样高
await shot('north-wall', [8, 1.7, -35], [3, 1.6, -28]);            // 后巷看北墙：只剩北门（#363）
await shot('door-front', [4.6, 1.6, -10.5], [3.6, 1.2, -16]);     // 正门外往里看
await shot('preview', [-15, 12, 12], [4, 1, -19], 'png');

check(g.problems.length === 0, '控制台没有报错', g.problems.slice(0, 3));
// 13. 给守方加砝码（#353）：大厅两根柱子加粗到挡得住一个人；室内楼梯朝大厅一侧有实心护墙，下楼时窗外打不到
const cover = await p.evaluate(() => {
  game.startMode('duel'); parkBots();
  const m = game.bots, los = (a, b) => m.hasLineOfSight(V(...a), V(...b));
  const solid = (x, y, z) => m.colliders.some((c) => c.containsPoint(V(x, y, z)));
  const out = { thick: [[-2.55, -18.5], [-1.45, -18.5], [-2, -19.05], [9.45, -18.5], [10.55, -18.5], [10, -17.95]].every(([x, z]) => solid(x, 1.4, z)) };
  // 柱子：人贴着柱子北面站（碰撞宽 0.6），窗外 4 ~ 8 米、整个窗宽里的人看不到他的任何一处；往旁边挪 1.5 米就看得到（窗是通的）
  const shooters = (x0, x1) => { const l = []; for (let x = x0; x <= x1 + 1e-6; x += 0.5) for (const z of [-10, -6]) l.push([x, 1.6, z]); return l; };
  const body = (x, z) => [-0.28, 0, 0.28].flatMap((dx) => [0.3, 0.9, 1.5, 1.7].map((y) => [x + dx, y, z]));
  const hid = (px, sh) => sh.reduce((n, e) => n + body(px, -19.4).filter((q) => los(e, q)).length, 0);
  out.pillarW = hid(-2, shooters(-4, 0)); out.pillarE = hid(10, shooters(8, 12));
  out.beside = hid(-3.5, shooters(-4, 0));
  // 楼梯：院子里每 2 米站一个人（眼睛 1.6 米），数有多少个位置看得到每一级上的人（站着的只算楼板以下的部分）。[站着, 蹲着]
  const eyes = []; for (let x = -17; x <= 25; x += 2) for (let z = -13; z <= 24; z += 2) eyes.push(V(x + 0.5, 1.6, z));
  const stairs = () => { const s = []; for (let i = 0; i < 14; i++) { const x = -0.85 + 0.3 * i, y = 0.2 * (i + 1); let stand = 0, crouch = 0;
    for (const e of eyes) { let a = false, b = false;
      for (const z of [-22.5, -22.05, -21.6]) { for (const h of [0.3, 0.9, 1.3, 1.65]) if (!a && y + h < 2.75 && m.hasLineOfSight(e, V(x, y + h, z))) a = true; for (const h of [0.3, 0.7, 1.05]) if (!b && y + h < 2.75 && m.hasLineOfSight(e, V(x, y + h, z))) b = true; }
      if (a) stand++; if (b) crouch++; }
    s.push([stand, crouch]); } return s; };
  out.eyes = eyes.length;
  out.stairs = stairs();
  // 对照：把护墙从挡视线的东西里拿掉再量一遍（原来的样子）
  const all = m.obstacles, bb = new THREE.Box3();
  const guard = all.filter((o) => { bb.setFromObject(o); return Math.abs(bb.min.z + 21.25) < 0.02 && Math.abs(bb.max.z + 20.95) < 0.02 && bb.min.y < 0.1 && bb.min.x > -1.1 && bb.max.x < 3.3; });
  out.guard = guard.length;
  m.obstacles = all.filter((o) => !guard.includes(o));
  out.bare = stairs();
  m.obstacles = all;
  // 护墙：下半段比踏步高 1.3 米以上，上半段封到楼板底；楼梯脚朝西敞开，二楼楼梯口的栏杆还在
  out.wall = { low: solid(-0.7, 1.65, -21.1) && !solid(-0.7, 1.75, -21.1), mid: solid(0.5, 2.45, -21.1), top: solid(2, 2.75, -21.1), foot: !solid(-1.3, 0.5, -22.05), rail: solid(1, 3.5, -21.2) };
  // 从大厅朝楼梯中段边走边跳：翻不过护墙
  place(0, 0, -19.8, 0, -23); tick(0.05); hold('KeyW'); press('Space');
  let top = 0, north = 0;
  for (let i = 0; i < 150; i++) { tick(1 / 60); const q = game.player.position; if (game.player.onGround) top = Math.max(top, q.y); north = Math.min(north, q.z); if (i % 20 === 19) press('Space'); }
  game.input.down.clear();
  out.hop = { top: r2(top), north: r2(north) };
  return out;
});
const sum = (a, k, from, to) => a.slice(from, to).reduce((n, s) => n + s[k], 0);
check(cover.thick && cover.pillarW === 0 && cover.pillarE === 0 && cover.beside > 0, '大厅两根柱子 1.2 米见方：贴着柱子站的人，窗外整个窗宽里都看不到（往旁边挪 1.5 米就看得到）（#353）', { thick: cover.thick, w: cover.pillarW, e: cover.pillarE, beside: cover.beside });
// 第 7 级往上（踏步 1.4 米以上）人的眼睛还在二楼楼板上面，看不到外面：这几级是"身体刚出来就被打"的地方。护墙在这一段封到楼板底，正对着看不到；
// 远处西南方向斜着还能越过护墙矮的前几段看到一点（斜的护墙都这样），所以不要求是 0，要求比没有护墙少四分之三以上、最上面几级少九成以上
const blind = [sum(cover.stairs, 0, 6, 14), sum(cover.bare, 0, 6, 14)], upper = [sum(cover.stairs, 0, 8, 14), sum(cover.bare, 0, 8, 14)];
check(cover.guard === 4 && blind[1] > 100 && blind[0] <= blind[1] * 0.25 && upper[0] <= upper[1] * 0.1, '室内楼梯上半段（人还看不到外面的那几级）：院子里看得到楼梯上的人的位置，有护墙 ' + blind[0] + ' 个、没有护墙 ' + blind[1] + ' 个（共 ' + cover.eyes + ' 个位置 × 6 级）（#353）', { stairs: cover.stairs, bare: cover.bare });
check(sum(cover.stairs, 0, 0, 6) > 0 && sum(cover.stairs, 0, 0, 6) < sum(cover.bare, 0, 0, 6) && sum(cover.stairs, 1, 0, 6) < sum(cover.bare, 1, 0, 6) * 0.2, '室内楼梯下半段：护墙比踏步高 1.3 ~ 1.5 米，站着露出头和肩（看得出去、打得出去），蹲下挡住（只剩楼梯脚敞口那个方向）', { stairs: cover.stairs.slice(0, 6), bare: cover.bare.slice(0, 6) });
check(Object.values(cover.wall).every(Boolean) && cover.hop.top < 0.5 && cover.hop.north > -21, '护墙跟着楼梯升高、上半段封顶，楼梯脚朝西敞开，二楼楼梯口的栏杆还在；从大厅翻不过护墙', { wall: cover.wall, hop: cover.hop });

await g.close();

// 9. 首页选地图：停在首页，点"哨所"→ 刷新 → 换成哨所；再点回货场
const h = await openGame({ width: 1280, height: 720, cold: true });
const q = h.page;
await q.click('#mode-list [data-mode="duel"]');   // 默认的关卡模式里地图由关卡定、不显示选地图（#397），先切到对决（存进设置，刷新后还是对决）
const before = await q.evaluate(() => ({ map: Game.Config.map, name: document.getElementById('map-name').textContent,
  btns: [...document.querySelectorAll('#map-pick button')].map((b) => [b.dataset.key, b.textContent, b.classList.contains('on')]) }));
check(before.map === 'yard' && before.btns.length === Object.keys(await q.evaluate(() => Game.Config.maps)).length && before.btns.find((b) => b[2])[0] === 'yard',
  '首页默认是货场，地图卡片上有选地图的按钮', before);
await Promise.all([q.waitForNavigation({ waitUntil: 'commit' }), q.click('#map-pick button[data-key="outpost"]')]);
await q.waitForFunction(() => (window.Game && Game.Main && Game.Main.ready) || window.gameError, null, { timeout: 180000 });
const after = await q.evaluate(() => ({ map: Game.Config.map, name: document.getElementById('map-name').textContent, err: window.gameError || null,
  on: document.querySelector('#map-pick button.on').dataset.key }));
check(after.map === 'outpost' && after.on === 'outpost' && /哨所/.test(after.name) && !after.err, '点"哨所"：刷新后换成哨所地图', after);
await q.waitForTimeout(500);
await q.screenshot({ path: OUT + 'outpost-home.jpg', type: 'jpeg', quality: 80 });
await Promise.all([q.waitForNavigation({ waitUntil: 'commit' }), q.click('#map-pick button[data-key="yard"]')]);
await q.waitForFunction(() => (window.Game && Game.Main && Game.Main.ready) || window.gameError, null, { timeout: 180000 });
check(await q.evaluate(() => Game.Config.map) === 'yard', '点"货场"：换回货场');
check(h.problems.length === 0, '首页没有报错（两张地图的预览图都在）', h.problems.slice(0, 3));
await h.close();
console.log(kit.fails() ? '失败 ' + kit.fails() + ' 项' : '全部通过');
process.exit(kit.fails() ? 1 : 0);
