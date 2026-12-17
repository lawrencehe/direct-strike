// #144 的针对性测试：集装箱外挂直梯（js/player.js 爬梯子、js/nav.js 梯子的边、js/bots.js NPC 爬梯子）
//   1. 地图里有 4 道梯子（C4、C5、C1、C6），C6 和 C7 + C8 对调了位置（C8 叠在 C7 上、往西错开不到 1 米，#165）
//   2. 玩家：贴着梯子平视按 W 爬上去，到顶接着往前迈上箱顶；爬的时候没有重力、速度不超过 climbSpeed
//   3. 玩家：在箱顶背对梯子按 S 退下箱沿，挂上梯子往下爬到地面（不是摔下去）
//   4. 玩家：半空中不按键挂着不动；看上方按 W 往上、往下看按 W 往下、S 往下；蹲着爬得慢
//   5. 玩家：空格向后跳下梯子；按 D 横着挪出梯子会掉下去
//   6. 梯子上：散布按跑动算、不能换弹、不能扔雷；能开枪
//   7. NPC：搜索 / 巡逻去 C1、C4、C5、C6 箱顶，走到梯子脚下爬上去；从箱顶下到地面
// 用法（在仓库根目录）：node tools/tests/ladder.mjs
// 截图在 tools/out/tests/ladder-*.jpg：玩家爬到一半往上看、NPC 爬梯子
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
  Game.Config.bots.skill.effects.searchTime.range = [60, 60];
  Game.Config.bots.skill.effects.grenadeChance.range = [0, 0];
  const I = game.input;
  window.hold = (...codes) => { I.down.clear(); for (const c of codes) I.down.add(c); };
  window.press = (c) => { I.pressed.add(c); I.down.add(c); };
  window.parkBots = () => { for (const b of game.bots.bots) { b.pos.set(60, 0, 60); b.updateBox(); b.update = () => false; } };
  // 只推玩家和武器（NPC 挪开）；rec 记下每帧的状态
  window.tick = (sec, rec, step = 1 / 60) => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      game.player.update(step, I); game.camera.updateMatrixWorld();
      game.weapon.update(step, I);
      if (rec) rec(game.player);
      I.endFrame();
    }
  };
  window.L = (id) => game.world.ladders.find((l) => l.id === id);
  // 站到梯子 id 前（离箱壁 d 米、高 y），面朝箱壁（back：背对箱壁），pitch 上下看
  window.place = (id, d, y, back = false, pitch = 0) => {
    const l = L(id), pl = game.player;
    pl.position.set(l.x + l.nx * d, y, l.z + l.nz * d);
    pl.velocity.set(0, 0, 0);
    pl.yaw = Math.atan2(l.nx, l.nz) + (back ? Math.PI : 0);
    pl.pitch = pitch;
    pl.onGround = y < 0.01; pl.onLadder = false; pl.ladderCool = 0; pl.crouching = false; pl.crouchT = 0;
    pl.protect = 0; pl.health = 100; pl.alive = true;
  };
  window.wallDist = (id) => { const l = L(id), q = game.player.position; return (q.x - l.x) * l.nx + (q.z - l.z) * l.nz; };
  window.r2 = (v) => Math.round(v * 100) / 100;
});

// 1. 地图
const lay = await p.evaluate(() => ({
  ladders: game.world.ladders.map((l) => [l.id, l.x, l.z, l.top]),
  c: Object.fromEntries(game.world.map.layout.objects.filter((o) => /^C[678]$/.test(o.id)).map((o) => [o.id, o.x])),
  stairs: game.world.map.layout.objects.some((o) => o.model === 'stairs'),
  model: game.scene.children.filter((o) => o.userData.prop === 'ladder').length,
}));
check(lay.ladders.length === 4 && !lay.stairs, '地图里 4 道梯子，没有钢楼梯了', lay.ladders);
check(lay.c.C6 > 0 && lay.c.C7 < 0 && Math.abs(lay.c.C8 - lay.c.C7) <= 1, 'C6 和 C7 + C8 对调了位置（C8 往西错开一点，#165）', lay.c);
check(lay.model === 4, '4 个梯子模型都摆上了', lay.model);

await p.evaluate(() => parkBots());

// 2. 往上爬到箱顶
for (const id of ['LD1', 'LD2', 'LD3', 'LD4']) {
  const up = await p.evaluate((id) => {
    place(id, 0.6, 0);
    hold('KeyW');
    let on = 0, maxVy = 0, t = 0, topT = null;
    tick(3, (pl) => {
      t += 1 / 60;
      if (pl.onLadder) { on++; maxVy = Math.max(maxVy, pl.velocity.y); }
      if (topT === null && pl.position.y > 2.55 && pl.onGround) { topT = t; hold(); }   // 站上箱顶就松手，不然一直往前走到箱子另一头掉下去
    });
    hold();
    const pl = game.player;
    return { on, maxVy: r2(maxVy), y: r2(pl.position.y), wall: r2(wallDist(id)), onGround: pl.onGround, topT: topT && r2(topT) };
  }, id);
  check(up.on > 20 && Math.abs(up.y - 2.6) < 0.01 && up.wall < 0 && up.onGround && up.maxVy <= 2.51,
    `${id}：平视按 W 爬上去、迈上箱顶`, up);
}

// 3. 从箱顶退下来，挂上梯子往下爬
const down = await p.evaluate(() => {
  place('LD2', -0.5, 2.6);   // 箱顶上，背对梯子（面朝箱顶里面）
  game.player.onGround = true;
  hold('KeyS');
  let on = 0, minVy = 0;
  tick(3, (pl) => { if (pl.onLadder) { on++; minVy = Math.min(minVy, pl.velocity.y); } });
  hold();
  return { on, minVy: r2(minVy), y: r2(game.player.position.y), wall: r2(wallDist('LD2')) };
});
check(down.on > 20 && down.y < 0.01 && down.minVy >= -2.51, '箱顶上按 S 退下箱沿：挂上梯子爬下来，不是摔下去', down);

// 4. 挂着不动、各个方向
const dirs = await p.evaluate(() => {
  const at = (pitch, keys, sec = 0.4, crouch = false) => {
    place('LD1', 0.35, 1.0, false, pitch);
    tick(0.05);                     // 先挂上
    if (crouch) { game.player.crouching = true; game.player.crouchT = 1; }
    hold(...keys);
    const y0 = game.player.position.y;
    tick(sec);
    hold();
    return { dy: r2(game.player.position.y - y0), on: game.player.onLadder };
  };
  return {
    idle: at(0, [], 1),
    flatW: at(0, ['KeyW']),
    upW: at(0.8, ['KeyW']),
    downW: at(-1.0, ['KeyW']),
    flatS: at(0, ['KeyS']),
    crouchW: at(0, ['KeyW', 'ControlLeft'], 0.4, true),
  };
});
check(dirs.idle.on && Math.abs(dirs.idle.dy) < 0.01, '半空不按键：挂着不动', dirs.idle);
check(dirs.flatW.dy > 0.8 && dirs.upW.dy > 0.5, '平视 / 看上方按 W：往上爬', [dirs.flatW, dirs.upW]);
check(dirs.downW.dy < -0.15 && dirs.flatS.dy < -0.8, '往下看按 W、平视按 S：往下爬', [dirs.downW, dirs.flatS]);
check(dirs.crouchW.dy > 0.2 && dirs.crouchW.dy < dirs.flatW.dy * 0.7, '蹲着爬得慢', dirs.crouchW);

// 5. 跳下、横着挪出去
const off = await p.evaluate(() => {
  place('LD1', 0.35, 1.2); tick(0.05);
  press('Space'); hold('Space');
  tick(0.1); hold();
  tick(1.0);
  const jump = { wall: r2(wallDist('LD1')), y: r2(game.player.position.y), on: game.player.onLadder };
  place('LD1', 0.35, 1.2); tick(0.05);
  hold('KeyD'); tick(1.0); hold();
  const side = { y: r2(game.player.position.y), on: game.player.onLadder };
  return { jump, side };
});
check(off.jump.wall > 1.2 && !off.jump.on && off.jump.y < 0.01, '空格：向后跳下梯子', off.jump);
check(!off.side.on && off.side.y < 0.01, '按 D 横着挪出梯子：掉下去', off.side);

// 6. 梯子上的武器
const wpn = await p.evaluate(() => {
  const W = game.weapon;
  W.select('rifle');
  const gun = W.guns.rifle || W.guns[W.current];
  if (!W.guns.rifle) W.select('pistol');
  tick(1.5);
  const cur = W.guns[W.current];
  place('LD1', 0.35, 1.2); tick(0.05);
  const spreadOn = W.currentSpread();
  const cfg = cur.cfg;
  const want = (cfg.baseSpread + cfg.moveSpread) * 1;
  cur.ammo = Math.max(1, cur.ammo - 2);
  press('KeyR'); tick(0.05);
  const reload = W.reloading;
  const ammo0 = cur.ammo;
  press('Mouse0'); tick(0.05); hold();
  const fired = cur.ammo < ammo0;
  W.select('frag'); tick(1.0);
  press('Mouse0'); tick(0.05); hold();
  const nade = W.throwState;
  return { spreadOn: r2(spreadOn * 1000), want: r2(want * 1000), reload, fired, nade, on: game.player.onLadder, gun: W.current, has: !!gun };
});
check(wpn.on && Math.abs(wpn.spreadOn - wpn.want) < 0.5, '梯子上散布按跑动算', wpn);
check(!wpn.reload && wpn.fired && !wpn.nade, '梯子上能开枪、不能换弹、不能扔雷', wpn);

await p.evaluate(() => { game.weapon.select('rifle'); hold(); });

// 截图：爬到一半往上看
await p.evaluate(() => {
  place('LD2', 0.4, 0.9, false, 0.5); tick(0.1);
  game.camera.updateMatrixWorld();
});
await p.waitForTimeout(1500);
await p.screenshot({ path: OUT + 'ladder-player.jpg', type: 'jpeg', quality: 80 });

// 7. NPC 爬梯子
await p.evaluate(() => {
  const park = () => {
    game.player.alive = true;
    game.player.position.set(400, 0, 400);
    game.camera.position.set(400, 1.6, 400); game.camera.updateMatrixWorld();
  };
  window.btick = (sec, step = 1 / 60) => {
    for (let t = 0; t < sec - 1e-9; t += step) { game.camera.updateMatrixWorld(); game.bots.update(step); game.input.endFrame(); }
  };
  window.npc = (x, y, z, tx, ty, tz, mode, limit = 30) => {
    const m = game.bots;
    m.bots.forEach((b) => b.dispose());
    m.bots = [];
    m.pickGuns = () => ({ rifle: 'ak', pistol: 'beretta' });
    park();
    const b = m.spawnBot(Game.Bots.levelStats('average'), null);
    b.protect = 0;
    b.pos.set(x, y, z); b.vel.set(0, 0, 0); b.updateBox();
    if (mode === 'search') {
      b.reachedSpot = (d) => d < 1;
      b.startSearch(new THREE.Vector3(tx, ty, tz));
      b.sinceSeen = 0;
    } else {
      b.state = 'patrol';
      b.waypoint = { x: tx, y: ty, z: tz };
      m.nextNavPoint = () => ({ x: tx, y: ty, z: tz });
    }
    let t = 0, climbed = 0, ladder = null;
    const done = () => Math.hypot(b.pos.x - tx, b.pos.z - tz) < 1.5 && Math.abs(b.pos.y - ty) < 0.3;
    while (t < limit && !done()) {
      for (let k = 0; k < 15; k++) { btick(1 / 60); if (b.climb) { climbed++; ladder = b.climb.l.id; } }
      t += 0.25;
    }
    window.lastBot = b;
    return { ok: done(), t, climbed, ladder, at: [r2(b.pos.x), r2(b.pos.y), r2(b.pos.z)] };
  };
});
// 箱顶的位置从地图里读（负责人在 Blender 里挪过集装箱，#317），只写 NPC 从哪出发
const roofs = [['C4', 'LD1', 0, 6], ['C5', 'LD2', 0, -6], ['C1', 'LD3', -9, 23], ['C6', 'LD4', 9, -23.5]];
for (const [c, id, sx, sz] of roofs) {
  const s = await p.evaluate(([c, sx, sz]) => { const o = game.world.map.layout.objects.find((o) => o.id === c); return npc(sx, 0, sz, o.x, 2.6, o.z, 'search'); }, [c, sx, sz]);
  check(s.ok && s.climbed > 30 && s.ladder === id, `搜索：NPC 爬 ${id} 上 ${c} 箱顶`, s);
}
const pat = await p.evaluate(() => npc(-4, 0, 8, -11.5, 2.6, 0, 'patrol'));
check(pat.ok && pat.climbed > 30, '巡逻：NPC 爬梯子去 C4 箱顶的巡逻点 N30', pat);
const dn = await p.evaluate(() => npc(-11.5, 2.6, 0, -6, 0, 6, 'search'));
check(dn.ok, 'NPC 从 C4 箱顶下到地面', dn);

// 截图：NPC 爬到一半
await p.evaluate(() => {
  const l = L('LD2');
  npc(9.4, 0, -6, 11.5, 2.6, 0, 'search', 0.25);
  const b = window.lastBot;
  for (let k = 0; k < 600 && !(b.climb && b.climb.phase === 'climb' && b.pos.y > 1.0); k++) btick(1 / 60);
  game.camera.position.set(l.x + l.nx * 3.5 + 1.5, 1.8, l.z + l.nz * 3.5);
  game.camera.lookAt(l.x, 1.6, l.z); game.camera.updateMatrixWorld();
  window.climbShot = { y: r2(b.pos.y), phase: b.climb && b.climb.phase };
});
await p.waitForTimeout(1500);
await p.screenshot({ path: OUT + 'ladder-npc.jpg', type: 'jpeg', quality: 80 });
console.log('NPC 截图时', JSON.stringify(await p.evaluate(() => window.climbShot)));

check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
console.log(fails ? `失败 ${fails} 项` : '全部通过');
process.exit(fails ? 1 : 0);
