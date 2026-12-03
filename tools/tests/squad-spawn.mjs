// #191 的针对性测试：小队对战的出生规则（负责人定的，规则见 docs/decisions.md 的"小队对战的出生"）
//   1. 人数上限：每队人数 = 自家那头的出生点数 − 1（货场 2v2），config 写多了也按上限开局
//   2. 出生圈的视线：自家那头每个出生点，站在出生圈（spawnProtect.squad.radius）里看不到中央平台和对面的出生区
//   3. 挑点：只在自家那头随机挑，避开敌人看得见 / 太近 / 有队友站着的点；自家都不安全退到中路；绝不刷到敌方那头
//   4. 出生保护：3 秒；走出出生圈、开枪、扔雷立刻结束；对决里还是 1.2 秒、出圈不结束
//   5. 保护中半透明、子弹穿过去（不能当肉盾）；结束后恢复
//   6. NPC 不打、不追保护中的敌人
//   7. 购买区和无敌范围分开（#203）：购买区所有模式一样大（economy.buyRadius），出了无敌光柱还能买；地上有购物车标识
//   8. 无敌光柱（#203）：保护中的玩家和 NPC 出生点上各立一根（半径 = spawnProtect.squad.radius），不跟人走，保护结束散掉；小队对战不罩护盾外壳，对决没有光柱
// 用法（在仓库根目录）：node tools/tests/squad-spawn.mjs     截图在 tools/out/tests/squad-spawn-{ghost,field,field-fp}.jpg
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
  // 截图用：在 at 周围找一个看得见它的机位（r 米远、h 米高），出生点都贴着掩体，随手定的机位常被挡住
  window.viewOf = (at, r, h) => {
    let best = null;
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * Math.PI * 2, c = V(at.x + Math.sin(a) * r, h, at.z + Math.cos(a) * r);
      if (Math.abs(c.x) > 17 || Math.abs(c.z) > 25) continue;
      const n = [0.1, 1.0, 1.8].filter((y) => game.bots.hasLineOfSight(c, V(at.x, y, at.z))).length + (game.bots.isFree(c) ? 1 : 0);
      if (!best || n > best.n) best = { c, n };
    }
    return best.c;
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
check(Math.abs(r.t0 - 1.2) < 1e-6 && r.out > 0 && !r.ghost && r.radius === Game_buyRadius(), '对决不变：1.2 秒、出圈不结束、不半透明、购买圈 3.5 米', r);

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

// ---- 7. 购买区和无敌范围分开（#203） ----
r = await p.evaluate(() => {
  const { ally, foes } = squad();
  [...ally, ...foes].forEach(park);
  const P = game.player, sp = P.spawn, R = Game.Config.spawnProtect.squad.radius, B = Game.Config.economy.buyRadius, E = game.economy;
  P.position.set(sp.x, 0, sp.z); tick(0.05);
  const mark = { visible: E.mark.children.length === Game.Config.economy.buyMark.count && E.markMat.opacity > 0.3, at: dist(E.mark.position, sp), ring: dist(E.ring.position, sp), outer: E.ring.geometry.parameters.outerRadius };
  // 走出光柱、还在购买区里：保护结束，照样能买
  P.position.set(sp.x + R + 0.5, 0, sp.z); tick(0.05);
  const mid = { protect: P.protect, inZone: E.inZone };
  E.money = 2000; E.openMenu('quick');
  const opened = E.menu;
  E.close();
  P.position.set(sp.x + B - 0.3, 0, sp.z); E.update(0.01); const inA = E.inZone;
  P.position.set(sp.x + B + 0.3, 0, sp.z); E.update(0.01); const inB = E.inZone;
  return { radius: E.radius, R, B, mark, mid, opened, inA, inB };
});
check(r.radius === r.B && r.mark.outer === r.B && r.B > r.R && r.inA && !r.inB, '小队对战的购买区和对决一样大（economy.buyRadius），比无敌范围大', r);
check(r.mid.protect === 0 && r.mid.inZone && r.opened === 'quick', '走出无敌光柱、还在购买区里：保护结束，照样能开购买菜单', r);
check(r.mark.visible && r.mark.at < 0.01 && r.mark.ring < 0.01, '购买区地上有一圈购物车标识，和环一起跟着出生点', r.mark);

// ---- 8. 无敌光柱（#203） ----
r = await p.evaluate(() => {
  const { ally, foes } = squad();
  const mgr = game.bots, P = game.player, C = Game.Config.spawnProtect.squad, E = foes[0];
  for (const b of mgr.bots) b.update = (dt) => { if (b.protect > 0) b.protect = Math.max(0, b.protect - dt); b.syncModel(dt); return false; };
  tick(0.1);
  const fp = mgr.fields.get(P), fe = mgr.fields.get(E);
  const start = {
    n: mgr.fields.size, people: mgr.bots.length + 1,
    player: !!fp && dist(fp.root.position, P.spawn), bot: !!fe && dist(fe.root.position, E.home),
    radius: fp && fp.wall.scale.x, height: fp && fp.wall.scale.y, inScene: !!fp && fp.root.parent === game.scene,
    shells: mgr.bots.filter((b) => b.shell).length,
  };
  // 人在光柱里挪动：光柱不跟着走；顶上的亮边随时间往下降
  const left0 = fp.wall.material.uniforms.left.value;
  P.position.set(P.spawn.x + C.radius * 0.6, 0, P.spawn.z); tick(1);
  const moved = { still: dist(fp.root.position, P.spawn), left0, left1: fp.wall.material.uniforms.left.value, protect: P.protect };
  // 走出去：开始散，散完拿掉
  P.position.set(P.spawn.x + C.radius + 0.3, 0, P.spawn.z); tick(1 / 60);
  const ending = fp.ending && mgr.fields.has(P);
  tick(C.field.breakTime + 0.05);
  const gone = !mgr.fields.has(P) && fp.root.parent === null;
  // 到时间：所有光柱都没了
  tick(C.time);
  const allGone = mgr.fields.size;
  // 重生：新出生点上重新立一根
  P.setSpawn(mgr.playerSpawn()); P.reset(mgr.protectTime()); tick(0.05);
  const again = mgr.fields.has(P) && dist(mgr.fields.get(P).root.position, P.spawn);
  // 换模式：光柱清掉，对决不用光柱、还是护盾外壳
  game.startMode('duel');
  const bot = mgr.bots[0];
  bot.update = (dt) => { bot.syncModel(dt); return false; };
  tick(0.1);
  return { start, moved, ending, gone, allGone, again, duel: { fields: mgr.fields.size, shell: !!bot.shell }, C: { radius: C.radius, height: C.field.height } };
});
// 开局的敌人位置会随机错开：无敌范围以实际站的地方算，不会一出生就在范围外丢了保护（#202）
{
  const lost = await p.evaluate(() => {
    let lost = 0;
    for (let i = 0; i < 30; i++) { squad(); game.bots.update(1 / 60); lost += game.bots.bots.filter((b) => !(b.protect > 0)).length; }
    return lost;
  });
  check(lost === 0, '开局 30 次：没有 NPC 一出生就丢了保护', lost);
}
check(r.start.n === r.start.people && r.start.player < 0.01 && r.start.bot < 0.01 && r.start.inScene, '开局每个人（玩家和 NPC）的出生点上各立一根无敌光柱', r.start);
check(r.start.radius === r.C.radius && r.C.radius === 1 && r.start.height === r.C.height, '光柱半径 1 米（直径 2 米）', r.start);
check(r.C.height + 0.04 <= 1.8, '光柱不比人高（NPC 1.8 米），不会从掩体上面露出来暴露出生点', r.C.height);
check(r.start.shells === 0, '小队对战的 NPC 不再罩护盾外壳', r.start.shells);
check(r.moved.still < 0.01 && r.moved.protect > 0 && r.moved.left1 < r.moved.left0 - 0.2, '人在光柱里走动：光柱不跟着走，顶上的亮边随时间下降', r.moved);
check(r.ending && r.gone, '走出光柱：光柱胀开散掉、从场景里拿掉', r);
check(r.allGone === 0, '3 秒到了所有光柱都消失', r.allGone);
check(r.again !== false && r.again < 0.01, '重生后在新的出生点上重新立一根', r.again);
check(r.duel.fields === 0 && r.duel.shell, '对决不变：没有光柱，NPC 还是护盾外壳', r.duel);

// 分出胜负时场上还有光柱：照样散掉，不能定格在那儿（分出胜负后 Manager.update 提前返回，原来光柱不再更新，人走出去很久还在，#203）
r = await p.evaluate(() => {
  const { ally, foes } = squad();
  const mgr = game.bots, P = game.player;
  [...ally, ...foes].forEach((b) => { b.update = () => false; });
  tick(0.1);
  const before = mgr.fields.size, roots = [...mgr.fields.values()].map((f) => f.root);
  mgr.phase = 'over';
  P.position.set(P.spawn.x + 3, 0, P.spawn.z);
  tick(Game.Config.spawnProtect.squad.field.breakTime + 0.05);
  return { before, after: mgr.fields.size, inScene: roots.filter((o) => o.parent).length };
});
check(r.before === 4 && r.after === 0 && r.inScene === 0, '分出胜负后光柱照样散掉，不定格在场上', r);

// 截图：保护中半透明的敌人
await p.evaluate(() => {
  const { ally, foes } = squad();
  park(ally[0], 1); park(foes[1], 0);
  const E = foes[0];
  E.update = (dt) => { E.protect = 3; game.bots.ghost(E) !== E.ghosted && (E.ghosted = true, E.model.setGhost(Game.Config.spawnProtect.squad.ghostOpacity)); E.updateShell(dt); E.syncModel(dt); return false; };
  game.player.alive = false;
  game.bots.updateFields(0.5);
  game.camera.position.copy(viewOf(E.pos, 4, 1.7));
  game.camera.lookAt(E.pos.x, 1.0, E.pos.z);
  game.camera.updateMatrixWorld();
});
await p.waitForTimeout(800);
await p.screenshot({ path: OUT + 'squad-spawn-ghost.jpg', type: 'jpeg', quality: 85 });

// 截图（#203）：自己的出生点——购买区的环、地上的购物车标识、无敌光柱（旁观视角和自己站在里面看）
const fieldShot = async (name, cam) => {
  await p.evaluate((cam) => {
    const { ally, foes } = squad();
    [...ally, ...foes].forEach(park);
    const P = game.player, sp = P.spawn;
    P.position.set(sp.x, 0, sp.z); tick(0.6);
    P.alive = false;   // 镜头不再跟着玩家
    const far = viewOf(sp, cam.r, cam.h);
    if (cam.inside) {   // 站在光柱里，朝开阔的那边看
      game.camera.position.set(sp.x, 1.6, sp.z);
      game.camera.lookAt(far.x, 0.9, far.z);
    } else {
      game.camera.position.copy(far);
      game.camera.lookAt(sp.x, 0.7, sp.z);
    }
    game.camera.updateMatrixWorld();
  }, cam);
  await p.waitForTimeout(600);
  await p.screenshot({ path: OUT + name + '.jpg', type: 'jpeg', quality: 85 });
};
await fieldShot('squad-spawn-field', { r: 6, h: 3 });
await fieldShot('squad-spawn-field-fp', { r: 4, h: 1.6, inside: true });

check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
console.log(fails ? `${fails} 项不通过` : '全部通过');
process.exit(fails ? 1 : 0);
function Game_buyRadius() { return 3.5; }
