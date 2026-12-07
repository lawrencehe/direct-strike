// #216 的针对性测试：NPC 一出生就有目标（bots.js 的 engage）、记忆、脚步声
//   1. 玩家蹲在敌方老窝打死 NPC：重生避开那一带（小队对战改从中路出生，绝不去玩家那头），面朝目标、不巡逻
//   2. 记忆只用死前知道的位置，不看玩家现在在哪；玩家死过就作废
//   3. 绕路：绕路点和上次死的方向差得够开、玩家看不见；走得到记忆的位置
//   4. 没有线索：按出生规则推算（对决开局去玩家起点，小队对战去敌方那头），搜完换下一个点，不闲逛
//   5. 声音：阵亡期间的枪声算数；脚步声跑动听得见、蹲走听不见、太远听不见
//   6. 队友在开枪：看得见才知道，按枪口方向推测，不读队友的目标
//   7. 我方队友跟着玩家，不自己跑去找人；波次没有线索时巡逻
//   8. 弹道擦身知道从哪打来；看见队友尸体就换方向进攻、绕开那一带；玩家重生避开杀他的 NPC
// 用法（在仓库根目录）：node tools/tests/npc-engage.mjs
import { openGame } from '../lib/game-page.mjs';
const g = await openGame({ width: 960, height: 540 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => {
  game.ui.show(null);
  game.input.locked = false;
  const E = Game.Config.bots.skill.effects;
  E.recallChance.range = [1, 1];
  E.grenadeChance.range = [0, 0];
  Game.Config.squad.homeSide = 'south';   // 下面按开局前算好的那一头摆人，HOME 固定在南边；HOME 随机本身在 squad.mjs 里测（#255）
  window.dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  window.V = (x, y, z) => new THREE.Vector3(x, y, z);
  window.place = (q) => { const P = game.player; P.position.set(q.x, q.y || 0, q.z); P.velocity.set(0, 0, 0); game.camera.position.set(q.x, (q.y || 0) + 1.6, q.z); game.camera.updateMatrixWorld(); };
  window.far = () => place({ x: 400, z: 400 });
  window.tick = (sec, step = 1 / 30) => { for (let t = 0; t < sec - 1e-9; t += step) game.bots.update(step); };
  window.foesNow = () => game.bots.bots.filter((b) => b.alive && b.team !== game.player.team);
  window.park = (b, i) => { b.pos.set(60 + i * 5, 0, 60); b.updateBox(); b.update = () => false; };
  // 玩家在 at，NPC 在 from 看见过玩家，被打死
  window.killAt = (b, from, at) => {
    place(at);
    b.protect = 0; b.pos.set(from.x, 0, from.z); b.updateBox();
    b.foe = b.intelOf = game.player; b.hasIntel = true; b.seesPlayer = true; b.lastSeen.set(at.x, 0, at.z);
    b.takeDamage(999, { part: 'body' });
  };
});

// ---- 1. 蹲老窝 ----
let r = await p.evaluate(() => {
  const mgr = game.bots, M = Game.Config.bots.memory, S = Game.Config.squad;
  const side = mgr.sideOf(1), own = game.world.spawns.filter((s) => s.z * side > S.sideZ);
  const out = [];
  for (const camp of own) {
    const o = { camp: [camp.x, camp.z], n: 0, close: 0, enemySide: 0, mid: 0, idle: 0, face: 0 };
    for (let i = 0; i < 15; i++) {
      game.startMode('squad');
      mgr.bots.forEach((b, k) => park(b, k));
      const b = foesNow()[0];
      killAt(b, { x: camp.x, z: camp.z - side * 4 }, camp);
      const before = new Set(mgr.bots);
      tick(S.respawnDelay + 0.05);
      const n = mgr.bots.find((x) => !before.has(x));
      if (!n) continue;
      o.n++;
      if (dist(n.home, camp) < M.spawnAvoid) o.close++;
      if (n.home.z * side < -S.sideZ) o.enemySide++;
      if (Math.abs(n.home.z) <= S.sideZ) o.mid++;
      if (n.state === 'patrol') o.idle++;
      if (dist(n.lastSeen, camp) < 0.1) o.face++;
    }
    out.push(o);
  }
  return out;
});
for (const o of r) check(o.n === 15 && o.close === 0 && o.enemySide === 0 && o.idle === 0 && o.face === 15, '小队对战：玩家蹲在敌方出生点，NPC 重生避开那一带、直接去找他', o);
check(r.some((o) => o.mid > 0), '自家的点都不合适时从中路出生', r.map((o) => o.mid));

// ---- 2. 不透视、作废 ----
r = await p.evaluate(() => {
  const mgr = game.bots, D = Game.Config.duel.respawnDelay, N = game.world.navPoints.filter((n) => !n.y);
  const at = N[0], other = N.reduce((a, b) => (dist(b, at) > dist(a, at) ? b : a));
  game.startMode('duel');
  killAt(mgr.bots[0], { x: at.x + 1, z: at.z }, at);
  place(other);
  tick(D + 0.04);
  let b = mgr.bots.find((x) => x.alive);
  const moved = { toMem: +dist(b.lastSeen, at).toFixed(2), state: b.state };
  game.startMode('duel');
  mgr.clock = 5;
  killAt(mgr.bots[0], { x: at.x + 1, z: at.z }, at);
  mgr.hearPlayer(game.player.position);
  mgr.onPlayerKilled();
  const cleared = mgr.memory === null && !mgr.shots.has(game.player);
  tick(D + 0.04);
  b = mgr.bots.find((x) => x.alive);
  return { moved, cleared, guessing: b.guessing, state: b.state };
});
check(r.moved.toMem < 0.1 && r.moved.state === 'search', '玩家换了位置：NPC 去的还是记忆里的位置（不透视）', r.moved);
check(r.cleared && r.guessing && r.state === 'search', '玩家死过：记忆和旧枪声作废，改去推算的出生点', r);

// ---- 3. 绕路、走得到 ----
r = await p.evaluate(() => {
  const mgr = game.bots, M = Game.Config.bots.memory, N = game.world.navPoints.filter((n) => !n.y);
  const wrap = (a) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
  const res = { via: 0, bad: 0, reached: 0, runs: 0, slow: [] };
  for (let i = 0; i < N.length; i++) {
    const at = N[i];
    game.startMode('duel'); far();
    const b = mgr.bots[0]; b.protect = 0;
    const s = game.world.spawns[i % game.world.spawns.length];
    if (dist(s, at) < 12) continue;
    b.pos.set(s.x, 0, s.z); b.updateBox(); mgr.clock = 5;
    const died = { x: at.x + (s.x - at.x) * 0.3, z: at.z + (s.z - at.z) * 0.3 };   // 上次就死在这个方向
    b.dangers.clear(); b.flanking = false;
    b.engage({ foe: game.player, pos: V(at.x, 0, at.z), diedAt: V(died.x, 0, died.z) });
    if (b.flanking) {
      res.via++;
      const q = b.searchPos, ang = wrap(Math.atan2(q.x - at.x, q.z - at.z) - Math.atan2(died.x - at.x, died.z - at.z));
      if (ang < M.flankAngle * Math.PI / 180 - 0.01 || mgr.spawnSeen(V(at.x, 1.6, at.z), q)) res.bad++;
    }
    res.runs++;
    let t = 0, ok = false;
    while (t < 40 && !ok) { tick(0.25); t += 0.25; ok = !b.flanking && (dist(b.pos, at) < 5.5 || b.searchVisited.length > 0); if (b.state !== 'search') break; }
    if (ok) res.reached++; else res.slow.push([at.x, at.z, +dist(b.pos, at).toFixed(1), b.state]);
  }
  return res;
});
check(r.via > 0 && r.bad === 0, '绕路点避开上次死的方向、在敌人看不见的地方', r);
check(r.runs > 5 && r.reached >= r.runs * 0.9, '绕过去后走得到记忆的位置', r);

// ---- 4. 没有线索 ----
r = await p.evaluate(() => {
  const mgr = game.bots, S = Game.Config.squad;
  game.startMode('duel');
  const d = mgr.bots[0], duel = { state: d.state, to: +dist(d.lastSeen, game.world.spawns[0]).toFixed(2) };
  game.startMode('squad'); far();
  tick(0.1);
  const side = mgr.sideOf(0);
  const squad = foesNow().map((b) => ({ state: b.state, home: b.lastSeen.z * side > S.sideZ }));
  // 一直找不到人：90 秒里不闲逛，查过好几个点
  game.startMode('duel'); far();
  const b = mgr.bots[0], seen = new Set(); let idle = 0, n = 0;
  for (let t = 0; t < 90; t += 0.5) { tick(0.5); n++; if (b.state === 'patrol') idle++; seen.add(b.searchOrigin.x.toFixed(1) + ',' + b.searchOrigin.z.toFixed(1)); }
  return { duel, squad, idle, n, spots: seen.size };
});
check(r.duel.state === 'search' && r.duel.to < 0.1, '对决开局：直奔玩家的起点', r.duel);
check(r.squad.every((o) => o.state === 'search' && o.home), '小队对战开局：敌人去玩家那头的出生点', r.squad);
check(r.idle <= 3 && r.spots >= 3, '找不到人时一个个点查过去，不闲逛', r);

// ---- 5. 声音 ----
r = await p.evaluate(() => {
  const mgr = game.bots, F = Game.Config.footstep, P = game.player, N = game.world.navPoints.filter((n) => !n.y);
  const D = Game.Config.duel.respawnDelay;
  // 阵亡期间开枪（听力范围调大，保证重生在哪都听得到）
  const H = Game.Config.bots.skill.effects.hearRange, oldH = H.range;
  H.range = [100, 100];
  game.startMode('duel'); mgr.clock = 5;
  const at = N[0];
  killAt(mgr.bots[0], { x: at.x + 1, z: at.z }, at);
  tick(1);
  const shot = N.find((n) => dist(n, at) > 8 && dist(n, at) < 14);
  place(shot); mgr.hearPlayer(P.position);
  tick(D - 1 + 0.04);
  const b = mgr.bots.find((x) => x.alive);
  const gun = { d: +dist(b.lastSeen, shot).toFixed(2), err: b.ab.hearError, mem: +dist(at, shot).toFixed(1) };
  H.range = oldH;
  // 脚步：NPC 在地图外的空地，背对玩家
  const step = (d, speed, crouch) => {
    game.startMode('duel');
    const n = mgr.bots[0]; n.update = () => false; n.protect = 0;
    n.pos.set(400, 0, 400); n.updateBox(); n.state = 'patrol'; n.hasIntel = false;
    place({ x: 400, z: 400 + d });
    P.velocity.set(speed, 0, 0); P.onGround = true; P.crouchT = crouch ? 1 : 0;
    tick(1.5);
    P.velocity.set(0, 0, 0); P.crouchT = 0;
    return n.state === 'search' ? +dist(n.lastSeen, P.position).toFixed(2) : null;
  };
  const C = Game.Config.player;
  return { gun, run: step(12, C.sprintSpeed), walk: step(8, C.walkSpeed), crouch: step(5, C.crouchSpeed, true), still: step(5, 0), away: step(F.radius[1] * 1.2, C.sprintSpeed) };
});
check(r.gun.d <= r.gun.err + 0.01, '阵亡期间听到的枪声：重生后去开枪的地方', r.gun);
check(r.run !== null && r.walk !== null, '跑、走的脚步 NPC 听得见', r);
check(r.crouch === null && r.still === null && r.away === null, '蹲着走、站着不动、太远：听不见', r);

// ---- 6. 看队友 ----
r = await p.evaluate(() => {
  const mgr = game.bots, N = game.world.navPoints.filter((n) => !n.y);
  game.startMode('squad'); far(); mgr.clock = 20;
  const [a, m] = foesNow();
  let pair = null;
  for (const x of N) for (const y of N) if (!pair && dist(x, y) > 5 && dist(x, y) < 12 && mgr.hasLineOfSight(V(x.x, 1.6, x.z), V(y.x, 1.6, y.z))) pair = [x, y];
  a.pos.set(pair[0].x, 0, pair[0].z); m.pos.set(pair[1].x, 0, pair[1].z);
  a.yaw = Math.atan2(-(m.pos.x - a.pos.x), -(m.pos.z - a.pos.z));
  m.foe = game.player; m.lastSeen.set(-15, 0, -20);   // 队友知道的位置，不该被读到
  const quiet = a.watchMates();
  m.shotAt = mgr.clock;
  const w = a.watchMates();
  const dx = w ? w.pos.x - m.pos.x : 0, dz = w ? w.pos.z - m.pos.z : 0, l = Math.hypot(dx, dz);
  const along = l < 0.05 || (dx * -Math.sin(m.yaw) + dz * -Math.cos(m.yaw)) / l > 0.99;
  a.yaw += Math.PI;
  return { quiet: quiet === null, seen: !!w, along, foe: w && w.foe, behind: a.watchMates() === null, max: l <= Game.Config.bots.situation.mateAhead + 0.01 };
});
check(r.quiet && r.behind, '队友没开枪、或自己没看着他：什么都不知道', r);
check(r.seen && r.along && r.foe === null && r.max, '看见队友在开枪：按他枪口的方向推测，不读他的目标', r);

// ---- 6b. 弹道、危险点、夹击 ----
r = await p.evaluate(() => {
  const mgr = game.bots, N = game.world.navPoints.filter((n) => !n.y), M = Game.Config.bots.memory, P = game.player;
  const wrap = (a) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
  // 弹道：80 米外（听不见枪声），擦身而过的知道，偏 6 米的不知道
  const bullet = (off) => {
    game.startMode('duel'); mgr.clock = 5;
    const b = mgr.bots[0]; b.update = () => false; b.state = 'patrol'; b.pos.set(400, 0, 400); b.updateBox();
    place({ x: 400, z: 480 });
    mgr.bulletPassed(V(400 + off, 1.2, 480), V(0, 0, -1), 120, P);
    return b.state === 'search' ? +dist(b.lastSeen, P.position).toFixed(2) : null;
  };
  const near = bullet(1), wide = bullet(6);
  // 队友死在进攻路上：看得见尸体才知道，知道了就换方向，路线绕开
  let body = { tried: 0, unseen: 0, flank: 0, badAngle: 0, through: 0, direct: 0 };
  for (const at of N) for (const s of N) {
    if (body.tried >= 25 || dist(at, s) < 14 || dist(at, s) > 24) continue;
    game.startMode('squad'); far(); mgr.clock = 20;
    const [a, m] = foesNow();
    a.pos.set(s.x, 0, s.z); a.updateBox(); a.state = 'patrol'; a.dangers.clear();
    const path = mgr.nav.findPath(a.pos, V(at.x, 0, at.z)) || [];
    const c = path.length > 1 ? path[0] : { x: (s.x + at.x) / 2, z: (s.z + at.z) / 2 };
    if (dist(c, s) < 6 || dist(c, at) < 6) continue;
    m.pos.set(c.x, 0, c.z); m.alive = false;
    a.yaw = Math.atan2(c.x - a.pos.x, c.z - a.pos.z);          // 背对尸体
    if (!a.spotBodies()) body.unseen++;
    a.yaw += Math.PI;
    if (!a.spotBodies()) continue;
    body.tried++;
    a.startSearch(V(at.x, 0, at.z));
    if (!a.flanking) { body.direct++; continue; }
    body.flank++;
    const q = a.searchPos;
    if (wrap(Math.atan2(q.x - at.x, q.z - at.z) - Math.atan2(c.x - at.x, c.z - at.z)) < M.flankAngle * Math.PI / 180 - 0.01) body.badAngle++;
    const R = Game.Config.bots.nav.dangerRadius, len = (pts) => { let o = a.pos, n = 0; for (const x of pts) { const k = Math.ceil(dist(o, x) / 0.25); for (let i = 1; i <= k; i++) if (Math.hypot(o.x + (x.x - o.x) * i / k - c.x, o.z + (x.z - o.z) * i / k - c.z) < R) n++; o = x; } return n; };
    const plain = len(mgr.nav.findPath(a.pos, q) || []), safe = len(mgr.nav.findPath(a.pos, q, 3, [c]) || []);
    if (safe > plain) body.through++;
  }
  // 玩家重生避开杀他的 NPC
  const S = Game.Config.squad, side = mgr.sideOf(0), own = game.world.spawns.filter((x) => x.z * side > S.sideZ);
  let close = 0, enemy = 0, free = 0;
  for (let i = 0; i < 30; i++) {
    game.startMode('squad');
    const [k, o] = foesNow(); mgr.bots.forEach((b, j) => { if (b !== k) park(b, j); });
    const camp = own[i % 3];
    k.update = () => false; k.pos.set(camp.x, 0, camp.z); k.updateBox();
    P.lastHit = { bot: k }; P.alive = false; mgr.onPlayerKilled();
    k.pos.set(0, 0, -side * 24);                               // 之后走开了，玩家记的还是原来的位置
    const sp = mgr.playerSpawn();
    if (dist(sp, camp) < M.spawnAvoid) close++;
    if (sp.z * side < -S.sideZ) enemy++;
    k.alive = false; if (mgr.playerSpawn().z * side > S.sideZ) free++;   // 杀他的死了：照常在自家出生
    P.alive = true;
  }
  return { near, wide, body, player: { close, enemy, free } };
});
check(r.near !== null && r.near < 1 && r.wide === null, '子弹擦身而过：听不见枪声也知道从哪打来的；离得远的子弹不知道', [r.near, r.wide]);
check(r.body.tried >= 10 && r.body.unseen >= r.body.tried, '队友的尸体没看见就不知道', r.body);
check(r.body.flank >= r.body.tried * 0.6 && r.body.badAngle === 0 && r.body.through === 0, '看见队友死在那条路上：换个方向进攻，路线不穿过那一带', r.body);
check(r.player.close === 0 && r.player.enemy === 0 && r.player.free === 30, '玩家重生避开杀他的 NPC 那一带，他死了就照常', r.player);

// ---- 7. 我方队友、波次 ----
r = await p.evaluate(() => {
  const mgr = game.bots;
  game.startMode('squad');
  foesNow().forEach(park);
  const ally = mgr.bots.find((b) => b.team === game.player.team);
  tick(2);
  const follow = { state: ally.state, d: +dist(ally.pos, game.player.position).toFixed(1) };
  game.startMode('waves'); far(); tick(0.5);
  return { follow, waves: mgr.bots.map((b) => b.state) };
});
check(r.follow.state === 'patrol' && r.follow.d < Game_followFar(), '我方队友还是跟着玩家', r.follow);
check(r.waves.every((s) => s === 'patrol'), '波次没有线索时巡逻', r.waves);

check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
console.log(fails ? `${fails} 项不通过` : '全部通过');
process.exit(fails ? 1 : 0);
function Game_followFar() { return 10; }
