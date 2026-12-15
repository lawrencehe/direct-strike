// #324 的针对性测试：哨所地图（maps/outpost.json，货场往东扩、加一栋两层的灰盒小楼）
//   1. 地图：借用货场的素材（id 是 yard）、场地往东扩、小楼的楼板在 3 米高
//   2. 玩家：从一楼东厅走室内楼梯上二楼；二楼头顶有屋顶，跳起来会被挡住
//   3. 玩家：从集装箱 C9 的箱顶一步跨上二楼露台；从露台走进二楼室内
//   4. 寻路：地面到二楼室内、露台、C9 箱顶都有路；露台的路不经过梯子时走的是室内楼梯
//   5. NPC：搜索二楼室内的点，自己走楼梯上去；巡逻去露台的巡逻点；从二楼下到地面
//   6. 首页能选地图：选了刷新页面，换成哨所
// 用法（在仓库根目录）：node tools/tests/outpost.mjs
// 截图在 tools/out/tests/outpost-*.jpg：楼外、一楼室内看楼梯、二楼露台往货场看
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
import { checker } from '../lib/test-kit.mjs';
const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = ROOT + 'tools/out/tests/';
mkdirSync(OUT, { recursive: true });
const kit = checker(), { check } = kit;

const g = await openGame({ width: 960, height: 540, mapFile: ROOT + 'maps/outpost.json' });
const p = g.page;
await p.evaluate(() => {
  Game.Config.bots.situation.on = false;   // 测走路本身，不让 NPC 自己找目标（见 ladder.mjs）
  game.ui.show(null);
  game.input.locked = false;
  game.startMode('duel');
  Game.Config.bots.skill.effects.searchTime.range = [60, 60];
  Game.Config.bots.skill.effects.grenadeChance.range = [0, 0];
  const I = game.input;
  window.hold = (...codes) => { I.down.clear(); for (const c of codes) I.down.add(c); };
  window.press = (c) => { I.pressed.add(c); I.down.add(c); };
  window.r2 = (v) => Math.round(v * 100) / 100;
  window.parkBots = () => { for (const b of game.bots.bots) { b.pos.set(60, 0, 60); b.updateBox(); b.update = () => false; } };
  window.tick = (sec, rec, step = 1 / 60) => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      game.player.update(step, I); game.camera.updateMatrixWorld();
      game.weapon.update(step, I);
      if (rec) rec(game.player);
      I.endFrame();
    }
  };
  // 玩家站到 (x, y, z)，面朝 (tx, tz)
  window.place = (x, y, z, tx, tz) => {
    const pl = game.player;
    pl.position.set(x, y, z); pl.velocity.set(0, 0, 0);
    pl.yaw = Math.atan2(-(tx - x), -(tz - z)); pl.pitch = 0;
    pl.onGround = true; pl.onLadder = false; pl.ladderCool = 0; pl.crouching = false; pl.crouchT = 0;
    pl.protect = 0; pl.health = 100; pl.alive = true;
  };
  window.at = () => { const q = game.player.position; return [r2(q.x), r2(q.y), r2(q.z)]; };
});

// 1. 地图
const lay = await p.evaluate(() => {
  const m = game.world.map;
  const slab = m.layout.objects.find((o) => o.type === 'box' && /二楼楼板/.test(o.note || ''));
  return { id: m.id, name: m.name, maxX: m.bounds.maxX, yard: m.yard, floor: slab.pos[1] + slab.size[1],
    c9: !!m.layout.objects.find((o) => o.id === 'C9'), ladders: game.world.ladders.length, spawns: game.world.spawns.length };
});
check(lay.id === 'yard' && lay.maxX === 34 && lay.yard.x === 8, '借用货场的素材，场地往东扩到 x = 34', lay);
check(lay.floor === 3 && lay.c9 && lay.ladders === 5, '小楼二楼地面高 3 米，C9 和它的直梯在', lay);
const F = lay.floor;
await p.evaluate(() => parkBots());

// 2. 走室内楼梯上二楼
const up = await p.evaluate(() => {
  place(29.9, 0, 5.5, 29.9, -6);
  hold('KeyW');
  let maxStep = 0, last = 0, topT = null, t = 0;
  tick(8, (pl) => {
    t += 1 / 60;
    maxStep = Math.max(maxStep, pl.position.y - last); last = pl.position.y;
    if (topT === null && pl.position.y > 2.99 && pl.onGround) { topT = t; hold(); }
  });
  hold();
  const res = { at: at(), topT: topT && r2(topT), maxStep: r2(maxStep), onGround: game.player.onGround };
  // 头顶有屋顶：原地跳，头顶不超过屋顶底面
  press('Space'); let top = 0;
  tick(1.2, (pl) => { top = Math.max(top, pl.position.y + pl.height); });
  hold();
  res.jumpTop = r2(top);
  return res;
});
check(Math.abs(up.at[1] - F) < 0.01 && up.onGround && up.topT !== null && up.topT < 6, '按住 W 走室内楼梯上到二楼', up);
check(up.maxStep <= Game_step(), '上楼是一级一级走上去的（每帧抬高不超过台阶高度）', up.maxStep);
check(up.jumpTop <= 5.8 + 0.01 && up.jumpTop > F + 1.7 + 0.5, '二楼室内跳起来：头顶被屋顶挡住', up.jumpTop);
function Game_step() { return 0.45 + 0.01; }

// 3. C9 箱顶 → 露台 → 二楼室内
const roof = await p.evaluate(() => {
  const c = game.world.map.layout.objects.find((o) => o.id === 'C9');
  place(23.2, 2.6, c.z, 23.2, 0);
  hold('KeyW'); tick(1.6); hold();
  const terrace = at();
  place(23, 3, 0, 30, 0);
  hold('KeyW'); tick(1.5); hold();
  return { terrace, room: at() };
});
check(Math.abs(roof.terrace[1] - F) < 0.01 && roof.terrace[2] > -6.7, '从 C9 箱顶一步跨上二楼露台', roof.terrace);
check(Math.abs(roof.room[1] - F) < 0.01 && roof.room[0] > 25.6, '从露台走门进二楼室内', roof.room);

// 4. 寻路
const paths = await p.evaluate(() => {
  const nav = game.bots.nav;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const go = (a, b) => {
    const a0 = V(...a);
    const path = nav.findPath(a0, V(...b));
    if (!path || !path.length) return null;
    const e = path[path.length - 1];
    // 路线上每一段直线都真的走得到下一个拐角所在的那一层（拉直不能把楼梯抄掉，#324）
    // 第一段从实际位置出发（可能比算路的半径更贴墙）不查，从第一个拐角查起；爬梯子、跳、往下掉的段不是走过去的，也不查（同 npc-nav.mjs）
    let c = path[0], legs = true;
    for (const q of path.slice(1)) { if (!q.ladder && !q.jump && q.y >= c.y - 0.5 && !nav.walkable(c.x, c.y, c.z, q.x, q.z, q.y)) legs = false; c = q; }
    return { n: path.length, end: [r2(e.x), r2(e.y), r2(e.z)], ladder: path.some((q) => q.ladder), legs, mid: path.filter((q) => q.y > 0.1 && q.y < e.y - 0.1).length };
  };
  return {
    room: go([15, 0, 4], [27.3, 3, 0]),
    terrace: go([19.5, 0, 0], [23, 3, 2.5]),
    c9: go([19.5, 0, 0], [24, 2.6, -8.24]),
    down: go([27.3, 3, 0], [15, 0, 4]),
    cells: nav.count, buildMs: Math.round(nav.buildMs),
  };
});
const endAt = (q, x, y, z) => q && Math.hypot(q.end[0] - x, q.end[2] - z) < 1 && Math.abs(q.end[1] - y) < 0.05;
check(endAt(paths.room, 27.3, F, 0) && !paths.room.ladder && paths.room.legs, '寻路：货场 → 二楼室内，走室内楼梯（每段直线都走得到那一层）', paths.room);
check(endAt(paths.terrace, 23, F, 2.5) && paths.terrace.legs, '寻路：正门外 → 二楼露台', paths.terrace);
check(endAt(paths.c9, 24, 2.6, -8.24) && paths.c9.ladder, '寻路：正门外 → C9 箱顶，爬直梯 LD5', paths.c9);
check(endAt(paths.down, 15, 0, 4), '寻路：二楼室内 → 货场', paths.down);
console.log('寻路格子', paths.cells, '个节点，建格子', paths.buildMs, 'ms');

// 截图
const shot = async (name, pos, look) => {
  await p.evaluate(([pos, look]) => {
    place(pos[0], pos[1], pos[2], look[0], look[2]);
    game.player.pitch = Math.atan2(look[1] - (pos[1] + 1.6), Math.hypot(look[0] - pos[0], look[2] - pos[2]));
    tick(0.05);
  }, [pos, look]);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: OUT + name, type: 'jpeg', quality: 80 });
};
await shot('outpost-outside.jpg', [13.5, 2.6, 6], [26, 2.5, -1]);
await shot('outpost-stairs.jpg', [26.3, 0, 5.6], [30, 1.6, 0]);
await shot('outpost-terrace.jpg', [24.3, 3, 4], [0, 1, -3]);
await shot('outpost-room2.jpg', [26, 3, -5.8], [30, 4, 3]);

// 5. NPC 上下楼
await p.evaluate(() => {
  const park = () => { game.player.alive = true; game.player.position.set(400, 0, 400); game.camera.position.set(400, 1.6, 400); game.camera.updateMatrixWorld(); };
  window.btick = (sec, step = 1 / 60) => { for (let t = 0; t < sec - 1e-9; t += step) { game.camera.updateMatrixWorld(); game.bots.update(step); game.input.endFrame(); } };
  window.npc = (x, y, z, tx, ty, tz, mode, limit = 40) => {
    const m = game.bots;
    m.bots.forEach((b) => b.dispose());
    m.bots = [];
    m.pickGuns = () => ({ rifle: 'ak', pistol: 'beretta' });
    park();
    const b = m.spawnBot(Game.Bots.levelStats('average'), null);
    b.protect = 0;
    b.pos.set(x, y, z); b.vel.set(0, 0, 0); b.updateBox();
    if (mode === 'search') {
      b.reachedSpot = (d) => d < 1 && Math.abs(b.pos.y - b.searchPos.y) < 0.3;   // 走到那一层才算到（楼板底下不算）
      b.startSearch(new THREE.Vector3(tx, ty, tz));
      b.sinceSeen = 0;
    } else {
      b.state = 'patrol';
      b.waypoint = { x: tx, y: ty, z: tz };
      m.nextNavPoint = () => ({ x: tx, y: ty, z: tz });
    }
    let t = 0, climbed = 0, maxY = 0;
    const done = () => Math.hypot(b.pos.x - tx, b.pos.z - tz) < 1.5 && Math.abs(b.pos.y - ty) < 0.3;
    while (t < limit && !done()) {
      for (let k = 0; k < 15; k++) { btick(1 / 60); if (b.climb) climbed++; maxY = Math.max(maxY, b.pos.y); }
      t += 0.25;
    }
    window.lastBot = b;
    return { ok: done(), t, climbed, maxY: r2(maxY), at: [r2(b.pos.x), r2(b.pos.y), r2(b.pos.z)] };
  };
});
const n1 = await p.evaluate(() => npc(15, 0, 4, 27.3, 3, 0, 'search'));
check(n1.ok && n1.climbed === 0, '搜索：NPC 从货场进楼、走楼梯上二楼室内（不爬梯子）', n1);
const n2 = await p.evaluate(() => npc(19.5, 0, -4, 23, 3, 2.5, 'patrol'));
check(n2.ok, '巡逻：NPC 去二楼露台的巡逻点 N35', n2);
const n3 = await p.evaluate(() => npc(27.3, 3, 0, 15, 0, 4, 'search'));
check(n3.ok, 'NPC 从二楼室内下到货场', n3);
const n4 = await p.evaluate(() => npc(32.6, 0, 0, 23, 0, 1.5, 'search'));
check(n4.ok, 'NPC 从后巷绕进一楼西厅', n4);

// 首页地图卡片的预览图（docs/ui.md 的"地图预览图"）：高处俯瞰，不画界面和枪。缩成 640×360 的 webp 放 assets/ui/maps/outpost.webp
await p.evaluate(() => {
  parkBots();
  document.getElementById('hud').style.display = 'none';
  place(7, 11, 19, 25, -3);
  game.player.pitch = -0.42;
  tick(0.02);
  game.player.alive = false;   // 不画手里的枪
});
await p.waitForTimeout(1500);
await p.screenshot({ path: OUT + 'outpost-preview.png', type: 'png' });

check(g.problems.length === 0, '控制台没有报错', g.problems.slice(0, 3));
await g.close();

// 6. 首页选地图：停在首页，点"哨所"→ 刷新 → 换成哨所；再点回货场
const h = await openGame({ width: 1280, height: 720, cold: true });
const q = h.page;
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
