// #223 的针对性测试：NPC 下蹲、跳、用掩体
//   1. 五个形象都带 CrouchIdle / CrouchWalk / Jump；蹲下后头的判定盒顶低于 1.2 米的下蹲掩体，站着高于 1.7
//   2. 寻路：有跳上障碍物的边；不加跳的代价时穿过轮胎 T1 的路线带 jump，NPC 走过去真的跳上去（离地 0.3 米以上）、走到另一侧
//   3. 掩体点：nav.covers 里下蹲掩体、站立掩体的点都有
//   4. 下蹲掩体：玩家站在西道沙袋墙 SB2 北面远处，NPC 在南面看见玩家、交战，去 SB2 后面蹲下躲；
//      躲着时玩家的眼睛看不到它的头，也看不到它的眼睛；之后站起来开枪，再蹲回去
//   5. 站立掩体：玩家在 C5 北面，NPC 只能找站立掩体时躲到 C5 南面，探身时往一侧挪出去、上半身歪出去、开枪
//   6. 找一次掩体的耗时（开发机没有 GPU，只看数量级）
// 玩家不掉血（takeDamage 换掉），不推玩家的 update（同 npc-nav.mjs）。
// 用法（在仓库根目录）：node tools/tests/npc-cover.mjs
// 截图在 tools/out/tests/npc-cover-*.jpg：玩家视角看蹲在 SB2 后面的 NPC、侧面看、站立掩体探身
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
const OUT = new URL('../out/tests/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const g = await openGame({ width: 960, height: 540 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };
const shot = async (name) => { await p.waitForTimeout(600); await p.screenshot({ path: OUT + 'npc-cover-' + name + '.jpg', type: 'jpeg', quality: 80 }); };

await p.evaluate(async () => {
  Game.Config.bots.situation.on = false;
  game.ui.show(null);
  game.input.locked = false;
  game.startMode('duel');
  Game.Config.bots.skill.effects.grenadeChance.range = [0, 0];
  await Promise.all(Game.Character.paths().map((x) => Game.Character.load(x)));
  game.player.takeDamage = () => {};
  window.tick = (sec, step = 1 / 60, each = null) => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      game.camera.updateMatrixWorld();
      game.bots.update(step);
      game.input.endFrame();
      if (each) each();
    }
  };
  // 玩家站在 (x, z)，朝 (lx, lz) 看
  window.place = (x, z, lx, lz) => {
    const P = game.player;
    P.alive = true; P.position.set(x, 0, z);
    game.camera.position.set(x, 1.6, z); game.camera.lookAt(lx, 1.2, lz); game.camera.updateMatrixWorld();
  };
  window.fresh = (x, z, stats = 'elite') => {
    const m = game.bots;
    m.bots.forEach((b) => b.dispose());
    m.bots = [];
    m.pickGuns = () => ({ rifle: 'ak', pistol: 'beretta' });
    const b = m.spawnBot(Game.Bots.levelStats(stats), null);
    b.protect = 0;
    b.pos.set(x, 0, z); b.vel.set(0, 0, 0); b.updateBox();
    return b;
  };
  // 让 NPC 盯上玩家（看得见），并且马上考虑找掩体
  window.engage = (b) => {
    const P = game.player;
    b.foe = b.intelOf = P; b.seesPlayer = true; b.hasIntel = true; b.state = 'combat';
    b.lastSeen.copy(P.position); b.sinceSeen = 0; b.reaction = 0;
    b.ab.coverChance = 1; b.coverThink = 0;
  };
  window.headTop = (b) => {
    const h = b.model.hitMeshes.find((m) => m.userData.part === 'head');
    b.model.root.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(h);
  };
});

// 1. 动作和蹲下的高度
const models = await p.evaluate(() => {
  const seen = {};
  for (let k = 0; k < 60 && Object.keys(seen).length < Game.Character.paths().length; k++) {
    const b = fresh(0, 30);
    const label = b.model.label;
    if (seen[label]) continue;
    const run = (c, sec) => { for (let t = 0; t < sec; t += 1 / 60) { b.model.setStance(c, false, 0); b.model.setMotion(0, 0, 0, 1 / 60); b.model.update(1 / 60); } };
    run(0, 1); const stand = headTop(b).max.y;
    run(1, 1.5); const crouch = headTop(b).max.y;
    seen[label] = { crouch: b.model.canCrouch, jump: b.model.canJump, stand: +stand.toFixed(2), crouched: +crouch.toFixed(2) };
  }
  return seen;
});
check(Object.keys(models).length === 5 && Object.values(models).every((m) => m.crouch && m.jump), '五个形象都带下蹲、跳的动作', models);
check(Object.values(models).every((m) => m.stand > 1.7 && m.crouched < 1.2), '站着头顶 > 1.7，蹲下头顶 < 1.2（躲得进下蹲掩体）',
  Object.fromEntries(Object.entries(models).map(([k, m]) => [k, [m.stand, m.crouched]])));

// 2. 跳
const jump = await p.evaluate(() => {
  const m = game.bots, nav = m.nav, N = Game.Config.bots.nav;
  const free = new Game.Nav.Grid(game.world.colliders, { cell: N.cell, radius: 0.3 + N.margin, height: 1.8, step: Game.Config.bots.stepHeight,
    support: 0.3, ladders: game.world.ladders || [], jumpStep: Game.Config.bots.jump.maxStep, jumpCost: 0 });
  // 起点、终点从地图里找，不写死：轮胎点位负责人在 Blender 里挪过（#317），而且轮胎是按点位坐标做种子随机摆的，点位一挪形状就变。
  // 在两片轮胎的每块碰撞上试"贴着它从这边走到那边"（南北、东西两个方向），取第一条要跳的路线；离远了绕过去和翻过去差不多长，寻路会挑绕的
  let from = null, to = null, path = null, jumps = 0, via = null;
  for (const T of game.world.map.layout.objects.filter((o) => o.type === 'tires')) {
    const own = game.world.colliders.filter((c) => c.max.y <= 0.72 && c.max.y > 0.3 && Math.hypot((c.min.x + c.max.x) / 2 - T.x, (c.min.z + c.max.z) / 2 - T.z) < 1.05);
    for (const c of own) {
      const cx = (c.min.x + c.max.x) / 2, cz = (c.min.z + c.max.z) / 2;
      for (const [f, t] of [[{ x: cx, y: 0, z: c.min.z - 0.8 }, { x: cx, y: 0, z: c.max.z + 0.8 }], [{ x: c.min.x - 0.8, y: 0, z: cz }, { x: c.max.x + 0.8, y: 0, z: cz }]]) {
        const pth = free.findPath(f, t), n = pth ? pth.filter((q) => q.jump).length : 0;
        if (!path || (n > 0 && !jumps)) { from = f; to = t; path = pth; jumps = n; via = T.id; }
        if (jumps) break;
      }
      if (jumps) break;
    }
    if (jumps) break;
  }
  // NPC 按这张不怕跳的格子走过去
  m.nav = free;
  place(400, 400, 400, 390);
  const b = fresh(from.x, from.z);
  b.reachedSpot = (d) => d < 0.8;
  b.startSearch(new THREE.Vector3(to.x, 0, to.z)); b.sinceSeen = 0;
  let t = 0, maxY = 0, airborne = 0;
  while (t < 12 && Math.hypot(b.pos.x - to.x, b.pos.z - to.z) > 0.8) {
    tick(1 / 30, 1 / 60, () => { maxY = Math.max(maxY, b.pos.y); if (b.model.jumpW > 0.5) airborne++; });
    t += 1 / 30;
  }
  m.nav = nav;
  return { links: nav.jumpLink.size, via, jumps, path: path && path.map((q) => [+q.x.toFixed(1), +q.y.toFixed(2), +q.z.toFixed(1), q.jump ? 'J' : '']),
    arrived: Math.hypot(b.pos.x - to.x, b.pos.z - to.z) <= 0.8, t: +t.toFixed(1), maxY: +maxY.toFixed(2), jumpPoseFrames: airborne };
});
check(jump.links > 0, '寻路格子里有跳上障碍物的边', jump.links);
check(jump.jumps > 0, '不加跳的代价时，贴着轮胎翻过去的路线要跳', jump.path);
check(jump.arrived && jump.maxY >= 0.3 && jump.jumpPoseFrames > 0, 'NPC 跳上轮胎走到另一侧（离地 0.3 米以上、播了跳的动作）', jump);

// 3. 掩体点
const covers = await p.evaluate(() => {
  const c = game.bots.nav.covers;
  return { crouch: c.filter((q) => q.kind === 'crouch').length, stand: c.filter((q) => q.kind === 'stand').length };
});
check(covers.crouch > 50 && covers.stand > 50, '寻路格子里记下了下蹲掩体、站立掩体的点', covers);

// 4. 下蹲掩体 SB2（-16.5, -10.5，东西向，长 3）：玩家在北面 13 米外，NPC 在南面
const crouch = await p.evaluate(() => {
  place(-16.5, -23.5, -16.5, -10);
  const b = fresh(-14.2, -6.8);
  b.yaw = Math.PI;   // 面朝北（yaw 0 朝 -z）
  engage(b);
  const log = { phases: [], hiddenChecks: 0, hiddenOk: 0, shots: 0, standShots: 0 };
  let last = '', shotAt = b.shotAt;
  const eye = game.camera.position;
  tick(14, 1 / 60, () => {
    const c = b.cover;
    const ph = c ? c.kind + ':' + c.phase : (b.state);
    if (ph !== last) { log.phases.push(ph); last = ph; }
    if (c && c.kind === 'crouch' && c.phase === 'hide' && b.crouchT >= 1) log.hideT = (log.hideT || 0) + 1 / 60; else log.hideT = 0;
    if (log.hideT > 0.3) {
      // 躲好了（蹲到底、动作混合完）：玩家的眼睛看不到它的头顶和眼睛
      const top = headTop(b), head = top.getCenter(new THREE.Vector3()); head.y = top.max.y - 0.03;
      log.hiddenChecks++;
      if (!game.bots.hasLineOfSight(eye, head) && !game.bots.hasLineOfSight(eye, game.bots.eyeOf(b))) log.hiddenOk++;
      else if ((log.seen = log.seen || []).length < 4) log.seen.push({ hideT: +log.hideT.toFixed(2), pos: [+b.pos.x.toFixed(2), +b.pos.z.toFixed(2)], head: +top.max.y.toFixed(2), eye: +game.bots.eyeOf(b).y.toFixed(2), yaw: +b.yaw.toFixed(2), cover: [+c.x.toFixed(2), +c.z.toFixed(2)] });
      if (!log.at) log.at = { pos: [+b.pos.x.toFixed(2), +b.pos.z.toFixed(2)], head: +top.max.y.toFixed(2) };
    }
    if (b.shotAt !== shotAt) { shotAt = b.shotAt; log.shots++; if (c && c.phase === 'peek' && b.crouchT < 0.2) log.standShots++; }
  });
  return log;
});
check(crouch.phases.includes('crouch:hide') && crouch.hiddenChecks > 30, 'NPC 跑到 SB2 后面蹲下躲', crouch);
check(crouch.hiddenOk === crouch.hiddenChecks, '蹲着时玩家看不到它的头顶和眼睛', [crouch.hiddenOk, crouch.hiddenChecks, crouch.at, crouch.seen]);
check(crouch.phases.includes('crouch:peek') && crouch.standShots > 0, '站起来开枪', { phases: crouch.phases, shots: crouch.shots, standShots: crouch.standShots });
check(crouch.phases.filter((x) => x === 'crouch:hide').length >= 2, '打完又蹲回去', crouch.phases);
// 截图：再跑到蹲好的时候
await p.evaluate(() => {
  place(-16.5, -23.5, -16.5, -10);
  const b = fresh(-14.2, -6.8); b.yaw = Math.PI; engage(b);
  for (let k = 0; k < 600 && !(b.cover && b.cover.phase === 'hide' && b.crouchT >= 1); k++) tick(1 / 60);
  tick(0.4);
  window.cb = b;
});
await shot('crouch-front');
await p.evaluate(() => {
  const b = cb;
  game.camera.position.set(b.pos.x + 4, 1.7, b.pos.z - 2.5); game.camera.lookAt(b.pos.x, 0.8, b.pos.z - 0.3); game.camera.updateMatrixWorld();
});
await shot('crouch-side');

// 5. 站立掩体：玩家在 C5（x 8.5 ~ 14.5，z -1.22 ~ 1.22）北面，NPC 在南面，只让它找站立掩体
const stand = await p.evaluate(() => {
  const nav = game.bots.nav, all = nav.covers;
  nav.covers = all.filter((q) => q.kind === 'stand');
  place(11.5, -13, 11.5, 0);
  const b = fresh(7.2, 4.5);
  b.yaw = 0;
  engage(b);
  const log = { phases: [], shots: 0, leanMax: 0, peekSide: 0 };
  let last = '', shotAt = b.shotAt;
  tick(12, 1 / 60, () => {
    const c = b.cover;
    const ph = c ? c.kind + ':' + c.phase : b.state;
    if (ph !== last) { log.phases.push(ph); last = ph; }
    if (c && c.phase === 'peek') { log.peekSide = c.side; log.leanMax = Math.max(log.leanMax, Math.abs(b.model.lean)); }
    if (c && c.phase === 'hide' && !log.hideAt) log.hideAt = [+b.pos.x.toFixed(2), +b.pos.z.toFixed(2)];
    if (b.shotAt !== shotAt) { shotAt = b.shotAt; log.shots++; }
    if (c && c.phase === 'peek' && Math.abs(b.model.lean) > 0.8 && !window.sb) window.sb = b;
  });
  nav.covers = all;
  return log;
});
check(stand.phases.includes('stand:hide') && stand.phases.includes('stand:peek'), 'NPC 躲到 C5 后面，再探身出去', stand);
check(stand.leanMax > 0.8 && stand.peekSide !== 0 && stand.shots > 0, '探身时上半身歪出去、开枪', stand);
await p.evaluate(() => {
  place(11.5, -13, 11.5, 0);
  const b = fresh(7.2, 4.5); b.yaw = 0; engage(b);
  const nav = game.bots.nav, all = nav.covers;
  nav.covers = all.filter((q) => q.kind === 'stand');
  for (let k = 0; k < 900 && !(b.cover && b.cover.phase === 'peek' && Math.abs(b.model.lean) > 0.9); k++) tick(1 / 60);
  nav.covers = all;
  game.camera.position.set(b.pos.x - 2.5, 1.7, b.pos.z + 3.5); game.camera.lookAt(b.pos.x, 1.1, b.pos.z); game.camera.updateMatrixWorld();
});
await shot('stand-peek');

// 6. 找一次掩体的耗时
const cost = await p.evaluate(() => {
  place(-16.5, -23.5, -16.5, -10);
  const b = fresh(-14.2, -6.8); engage(b);
  const t0 = performance.now();
  let n = 0;
  for (let k = 0; k < 50; k++) if (b.findCover()) n++;
  return { ms: +((performance.now() - t0) / 50).toFixed(2), found: n };
});
check(cost.found === 50 && cost.ms < 8, '找一次掩体的耗时（开发机没有 GPU，只看数量级）', cost);

await g.close();
console.log(fails ? `${fails} 项失败` : '全部通过');
process.exit(fails ? 1 : 0);
