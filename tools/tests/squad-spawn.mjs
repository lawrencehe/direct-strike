// #191 的针对性测试：小队对战的出生规则（负责人定的，规则见 docs/decisions.md 的"小队对战的出生"）
//   1. 人数上限：每队人数 = 自家那头的出生点数 − 1（货场 2v2），config 写多了也按上限开局
//   2. 出生圈的视线：自家那头每个出生点，站在出生圈（spawnProtect.squad.radius）里看不到中央平台和对面的出生区
//   3. 挑点：只在自家那头随机挑，避开敌人看得见 / 太近 / 有队友站着的点；自家都不安全退到中路；绝不刷到敌方那头
//   4. 出生保护：3 秒；走出出生圈、开枪、扔雷立刻结束；对决里还是 1.2 秒、出圈不结束
//   5. 保护中半透明、子弹穿过去（不能当肉盾）；结束后恢复
//   6. NPC 不打、不追保护中的敌人
//   7. 购买圈：小队对战里和出生圈一样大，对决不变
// 用法（在仓库根目录）：node tools/tests/squad-spawn.mjs     截图在 tools/out/tests/squad-spawn-ghost.jpg
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
const OUT = new URL('../out/tests/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => {
  game.ui.show(null);
  game.input.locked = false;
  window.tick = (sec, step = 1 / 60) => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      if (game.player.alive) { game.player.update(step, game.input); game.camera.updateMatrixWorld(); game.weapon.update(step, game.input); }
      for (const b of game.bots.bots) b.model.root.updateMatrixWorld(true);
      game.bots.update(step); game.grenades.update(step); game.hud.update(step, game.player); game.economy.update(step);
      game.input.endFrame();
    }
  };
  window.dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  window.V = (x, y, z) => new THREE.Vector3(x, y, z);
  window.squad = () => {
    game.startMode('squad');
    const bots = game.bots.bots;
    return { ally: bots.filter((b) => b.team === game.player.team), foes: bots.filter((b) => b.team !== game.player.team) };
  };
  // 在巡逻点里找一对互相看得见、lo ~ hi 米的空地
  window.openPair = (lo, hi) => {
    const N = game.world.navPoints.filter((n) => !n.y);
    for (const a of N) for (const b of N) {
      const d = dist(a, b);
      if (d > lo && d < hi && game.bots.hasLineOfSight(V(a.x, 1.3, a.z), V(b.x, 1.3, b.z))) return [a, b];
    }
    return null;
  };
  window.put = (o, q) => { if (o === game.player) game.player.position.set(q.x, 0, q.z); else { o.pos.set(q.x, 0, q.z); o.updateBox(); o.syncModel(0); o.model.root.updateMatrixWorld(true); } };
  window.park = (b, i) => { put(b, { x: 60 + i * 5, z: 60 }); b.update = () => false; };
});

// ---- 1. 人数上限 ----
let r = await p.evaluate(() => {
  const S = Game.Config.squad, old = S.size, side = game.bots.sideOf(0);
  const own = game.world.spawns.filter((s) => s.z * side > S.sideZ).length;
  const size = game.bots.squadSize();
  S.size = 5;
  const { ally, foes } = squad();
  const capped = { size: game.bots.squadSize(), ally: ally.length + 1, foes: foes.length };
  S.size = old;
  return { own, size, capped, tag: Game.UI.MODES.squad.tags()[0] };
});
check(r.own === 3 && r.size === 2, '货场每头 3 个出生点，每队最多 2 人', r);
check(r.capped.size === 2 && r.capped.ally === 2 && r.capped.foes === 2, 'config 写 5v5 也按上限 2v2 开局', r.capped);
check(r.tag === '2v2', '首页标签按上限写', r.tag);

// ---- 2. 出生圈的视线 ----
r = await p.evaluate(() => {
  squad();
  const mgr = game.bots, R = Game.Config.spawnProtect.squad.radius, sideZ = Game.Config.squad.sideZ;
  const mid = []; for (let x = -4.25; x <= 5.75; x += 1.25) for (let z = -4.25; z <= 4.75; z += 1.25) for (const y of [1.0, 1.7, 2.4, 3.1]) mid.push(V(x, y, z));
  const strip = (sz) => { const o = []; for (let x = -17; x <= 17; x += 1.5) for (let z = 21; z <= 26; z += 1.25) for (const y of [1.0, 1.7]) o.push(V(x, y, z * sz)); return o; };
  return game.world.spawns.filter((s) => Math.abs(s.z) > sideZ).map((s) => {
    const eyes = [{ x: s.x, z: s.z }];
    for (const [rr, n] of [[R / 2, 6], [R, 12]]) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; eyes.push({ x: s.x + Math.sin(a) * rr, z: s.z + Math.cos(a) * rr }); }
    const en = strip(-Math.sign(s.z));
    let m = 0, n = 0;
    for (const q of eyes.filter((q) => mgr.isFree(q))) {
      const e = V(q.x, 1.6, q.z);
      for (const t of mid) if (mgr.hasLineOfSight(e, t)) m++;
      for (const t of en) if (mgr.hasLineOfSight(e, t)) n++;
    }
    return { at: [s.x, s.z], mid: m, enemy: n };
  });
});
check(r.length === 6 && r.every((o) => o.mid === 0 && o.enemy === 0), '自家那头的出生点：站在出生圈里看不到中央平台和对面出生区', r);

// ---- 3. 挑点 ----
r = await p.evaluate(() => {
  squad();
  const mgr = game.bots, sideZ = Game.Config.squad.sideZ, S = game.world.spawns;
  game.bots.bots.forEach(park);   // 人都挪开：站着人的点不挑（下面单独测）
  game.player.position.set(60, 0, 90);
  const res = {};
  for (const team of [0, 1]) {
    const side = mgr.sideOf(team);
    const own = S.filter((s) => s.z * side > sideZ);
    // 没有敌人：自家 3 个点随机
    const cnt = new Map(); let last = null, enemySide = 0, repeat = 0;
    for (let i = 0; i < 300; i++) { const s = mgr.pickSquadSpawn(team, null, [], last); if (s === last) repeat++; last = s; cnt.set(s, (cnt.get(s) || 0) + 1); if (s.z * side < -sideZ) enemySide++; }
    const spread = own.map((s) => cnt.get(s) || 0);
    // 敌人蹲在自家某个点上：不挑那个点，也不挑它看得见的点
    const camp = own[1], eye = V(camp.x, 1.6, camp.z);
    let bad = 0;
    for (let i = 0; i < 200; i++) { const s = mgr.pickSquadSpawn(team, [camp]); if (s === camp || mgr.spawnSeen(eye, s) || dist(s, camp) < Game.Config.squad.spawnNear || s.z * side < -sideZ) bad++; }
    // 自家都不安全（spawnNear 调大）：退到中路，不去敌方那头
    const C = Game.Config.squad, oldN = C.spawnNear;
    const foe = { x: own[0].x, z: own[0].z };
    C.spawnNear = Math.max(...own.map((s) => dist(s, foe))) + 0.1;
    const mids = new Set();
    for (let i = 0; i < 100; i++) { const s = mgr.pickSquadSpawn(team, [foe]); mids.add(Math.abs(s.z) <= sideZ ? 'mid' : s.z * side > 0 ? 'own' : 'enemy'); }
    // 哪儿都不安全：在自家 + 中路里挑，还是不去敌方那头
    C.spawnNear = 999;
    const worst = new Set();
    for (let i = 0; i < 50; i++) { const s = mgr.pickSquadSpawn(team, [foe, { x: 0, z: 0 }, { x: 0, z: -side * 20 }]); worst.add(s.z * side < -sideZ ? 'enemy' : 'ok'); }
    C.spawnNear = oldN;
    res[team] = { spread, enemySide, repeat, bad, fallback: [...mids], worst: [...worst] };
  }
  // 队友站着的点不挑
  const { ally } = squad();
  const side = mgr.sideOf(0), own = S.filter((s) => s.z * side > sideZ);
  put(ally[0], own[2]);
  let onMate = 0;
  for (let i = 0; i < 100; i++) if (mgr.playerSpawn() === own[2]) onMate++;
  res.onMate = onMate;
  return res;
});
for (const t of [0, 1]) {
  const o = r[t];
  check(o.enemySide === 0 && o.spread.every((n) => n >= 45) && o.repeat === 0, `${t ? '敌方' : '我方'}：没有威胁时在自家 3 个点里随机、不连着重复`, o);
  check(o.bad === 0, `${t ? '敌方' : '我方'}：敌人蹲在自家一个点上，不挑那个点和它看得见、离它近的点`, o.bad);
  check(o.fallback.join() === 'mid', `${t ? '敌方' : '我方'}：自家都不安全时退到中路的点`, o.fallback);
  check(!o.worst.includes('enemy'), `${t ? '敌方' : '我方'}：哪儿都不安全也不刷到敌方那头`, o.worst);
}
check(r.onMate === 0, '队友站着的点不挑', r.onMate);

// ---- 4. 出生保护：时长、出圈、开枪、扔雷 ----
r = await p.evaluate(() => {
  const { foes } = squad();
  const P = game.player, R = Game.Config.spawnProtect.squad.radius;
  const start = { player: P.protect, max: P.protectMax, bots: game.bots.bots.map((b) => b.protect) };
  foes.forEach(park);
  for (const b of game.bots.bots) if (b.team === 0) park(b, 3);
  const sp = P.spawn;
  P.position.set(sp.x + R * 0.8, 0, sp.z); tick(0.05);
  const inside = P.protect;
  P.position.set(sp.x + R + 0.3, 0, sp.z); tick(0.05);
  const outside = P.protect;
  P.reset(game.bots.protectTime()); P.position.set(sp.x, 0, sp.z); tick(0.05);
  game.weapon.onShot(); const shot = P.protect;
  P.reset(game.bots.protectTime()); tick(0.05);
  game.weapon.onThrow(); const thrown = P.protect;
  // 跳起来（#191：跳起来眼睛变高，能从掩体顶上看出去）
  P.reset(game.bots.protectTime()); P.position.set(sp.x, 0, sp.z); tick(0.05);
  const beforeJump = P.protect;
  P.velocity.y = Game.Config.player.jumpSpeed; P.onGround = false; tick(0.05);
  const jumped = P.protect;
  // NPC 走出出生圈
  const b = game.bots.spawnBot(Game.Bots.levelStats('average'), null, [], 1);
  b.update = Object.getPrototypeOf(b).update.bind(b);
  const h = b.home;
  put(b, { x: h.x + R * 0.5, z: h.z }); game.bots.update(1 / 60); const bIn = b.protect;
  put(b, { x: h.x + R + 0.3, z: h.z }); game.bots.update(1 / 60); const bOut = b.protect;
  // 到时间结束
  P.reset(game.bots.protectTime()); P.position.set(sp.x, 0, sp.z);
  tick(Game.Config.spawnProtect.squad.time + 0.1);
  return { start, inside, outside, shot, thrown, beforeJump, jumped, bIn, bOut, timeUp: P.protect };
});
check(r.start.player === 3 && r.start.max === 3 && r.start.bots.every((t) => t === 3), '小队对战出生保护 3 秒（玩家和 NPC）', r.start);
check(r.inside > 0 && r.outside === 0, '玩家走出出生圈：保护立刻结束（圈里不结束）', r);
check(r.bIn > 0 && r.bOut === 0, 'NPC 走出出生圈：保护立刻结束', r);
check(r.shot === 0 && r.thrown === 0, '开枪、扔雷：保护立刻结束', r);
check(r.beforeJump > 0 && r.jumped === 0, '跳起来：保护立刻结束（站着不动不结束）', r);
check(r.timeUp === 0, '3 秒到了结束', r.timeUp);
// 出生时会在出生点附近随机错开一点，不能错到圈外，否则一出生保护就没了（#201）
r = await p.evaluate(() => {
  const R = Game.Config.spawnProtect.squad.radius;
  let n = 0, out = 0, max = 0;
  const see = (b) => { const d = Math.hypot(b.pos.x - b.home.x, b.pos.z - b.home.z); n++; max = Math.max(max, d); if (d > R - 0.2) out++; };
  for (let i = 0; i < 12; i++) squad().foes.forEach(see);                                        // 开局
  for (let i = 0; i < 60; i++) { const b = game.bots.spawnBot(Game.Bots.levelStats('average'), null, [], i % 2); see(b); b.dispose(); game.bots.bots.pop(); }   // 重生
  return { n, out, max: +max.toFixed(2), R };
});
check(r.n > 80 && r.out === 0, 'NPC 开局和重生都站在自己的出生圈里（离圈边至少 0.2 米）', r);
r = await p.evaluate(() => {
  game.startMode('duel');
  const P = game.player, bot = game.bots.bots[0];
  bot.update = () => false;
  const t0 = P.protect;
  P.position.set(P.spawn.x + 2.5, 0, P.spawn.z); tick(0.05);
  return { t0, out: P.protect, bot: bot.protect, ghost: game.bots.ghost(bot), radius: game.economy.radius };
});
check(Math.abs(r.t0 - 1.2) < 1e-6 && r.out > 0 && !r.ghost && r.radius === Game_buyRadius(), '对决不变：1.2 秒、出圈不结束、不半透明、购买圈 3 米', r);

// ---- 5. 半透明、子弹穿过 ----
r = await p.evaluate(() => {
  const { ally, foes } = squad();
  const A = ally[0], E = foes[0], X = foes[1], P = game.player, mgr = game.bots;
  park(X, 0);
  const sh = () => new Set(game.weapon.shootables);
  E.protect = 3; tick(1 / 60);
  const ghostE = { op: E.model.flashMats[0].opacity, shootable: E.meshes.some((m) => sh().has(m)) };
  E.protect = 0; tick(1 / 60);
  const solidE = { op: E.model.flashMats[0].opacity, shootable: E.meshes.some((m) => sh().has(m)) };
  // 敌人朝队友开枪，保护中的玩家挡在中间：子弹穿过玩家打到队友
  const [a, b] = openPair(9, 16), lerp = (k) => ({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k });
  for (const o of [A, E]) o.update = () => false;
  put(E, lerp(0)); put(P, lerp(0.5)); put(A, lerp(1));
  P.protect = 3; A.protect = 0; A.health = 100; P.health = 100;
  const o = V(a.x, 1.3, a.z), dir = V(b.x - a.x, 0, b.z - a.z).normalize();
  o.addScaledVector(dir, 0.5);
  mgr.fireRay(o, dir, E);
  const throughPlayer = { ally: 100 - A.health, player: 100 - P.health };
  // 保护中的队友挡在中间：子弹穿过队友打到玩家
  put(A, lerp(0.5)); put(P, lerp(1)); A.protect = 3; P.protect = 0; A.health = 100; P.health = 100;
  mgr.fireRay(o, dir, E);
  const throughAlly = { ally: 100 - A.health, player: 100 - P.health };
  return { ghostE, solidE, throughPlayer, throughAlly, opacity: Game.Config.spawnProtect.squad.ghostOpacity };
});
check(r.ghostE.op < 1 && !r.ghostE.shootable, '保护中的敌人：半透明，玩家的子弹穿过去', r.ghostE);
check(r.solidE.op === 1 && r.solidE.shootable, '保护结束：恢复不透明，打得到', r.solidE);
check(r.throughPlayer.ally > 0 && r.throughPlayer.player === 0, '保护中的玩家挡不住子弹（打到后面的队友）', r.throughPlayer);
check(r.throughAlly.player > 0 && r.throughAlly.ally === 0, '保护中的队友挡不住子弹（打到后面的你）', r.throughAlly);

// ---- 6. NPC 不打、不追保护中的敌人 ----
r = await p.evaluate(() => {
  const { ally, foes } = squad();
  const E = foes[0], P = game.player;
  park(foes[1], 0); park(ally[0], 1);
  const [a, b] = openPair(8, 14);
  put(E, a); put(P, b); P.setSpawn(b);   // 你就站在自己的出生圈里
  E.yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
  E.foe = null; E.seesPlayer = false;
  P.protect = 3; P.protectMax = 3; P.health = 100;
  let targeted = false;
  for (let i = 0; i < 60; i++) { P.protect = 3; tick(1 / 30); P.position.set(b.x, 0, b.z); if (E.foe === P) targeted = true; }
  const during = { targeted, hp: P.health };
  // NPC 没有目标时照常巡逻，会走到箱子后面、转过身去：发现你之前每帧放回原处、面朝你
  const hold = () => { put(E, a); E.yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z)); };
  P.protect = 0;
  let t = 0; while (t < 3 && E.foe !== P) { hold(); tick(1 / 30); P.position.set(b.x, 0, b.z); t += 1 / 30; }
  return { during, after: E.foe === P, t: +t.toFixed(2) };
});
check(!r.during.targeted && r.during.hp === 100, 'NPC 看着保护中的你：不当目标、不开枪', r.during);
check(r.after, '保护结束后 NPC 马上发现你', r);

// ---- 7. 购买圈 ----
r = await p.evaluate(() => {
  squad();
  const P = game.player, sp = P.spawn, R = Game.Config.spawnProtect.squad.radius;
  P.position.set(sp.x + R - 0.3, 0, sp.z); game.economy.update(0.01); const inA = game.economy.inZone;
  P.position.set(sp.x + R + 0.3, 0, sp.z); game.economy.update(0.01); const inB = game.economy.inZone;
  return { radius: game.economy.radius, inA, inB, R };
});
check(r.radius === r.R && r.R === 1 && r.inA && !r.inB, '小队对战的购买圈和出生圈一样大（半径 1 米、直径 2 米）', r);

// 截图：保护中半透明的敌人
await p.evaluate(() => {
  const { ally, foes } = squad();
  park(ally[0], 1); park(foes[1], 0);
  const E = foes[0];
  E.update = (dt) => { E.protect = 3; game.bots.ghost(E) !== E.ghosted && (E.ghosted = true, E.model.setGhost(Game.Config.spawnProtect.squad.ghostOpacity)); E.updateShell(dt); E.syncModel(dt); return false; };
  game.player.alive = false;
  game.camera.position.set(E.pos.x + 2.5, 1.6, E.pos.z + Math.sign(E.pos.z) * -2.5);
  game.camera.lookAt(E.pos.x, 1.0, E.pos.z);
  game.camera.updateMatrixWorld();
});
await p.waitForTimeout(800);
await p.screenshot({ path: OUT + 'squad-spawn-ghost.jpg', type: 'jpeg', quality: 85 });

check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
console.log(fails ? `${fails} 项不通过` : '全部通过');
process.exit(fails ? 1 : 0);
function Game_buyRadius() { return 3; }
