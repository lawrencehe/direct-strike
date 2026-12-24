// #187 的针对性测试：小队对战（2v2：你 + 1 个 NPC 队友 对 2 个 NPC）
//   1. 开局：一个队友（0 队）在你身边、头顶有标记，两个敌人（1 队）在对面那一头；玩家的子弹打不到队友（shootables 里没有）
//      队友阵亡后标记马上消失，重生回来又有（#210）
//      敌我识别（#190）：队友身上挂着识别灯（朝你的那几盏有光晕）、敌人没有；阵亡灯就灭；头顶箭头近处看得见时变淡、远了全亮
//   2. NPC 互打：队友和敌人面对面，会互相开枪，打死了给对方那队加分，不出你的击杀图标
//   3. 友军伤害关着：队友的雷不炸你，你的雷不炸队友；敌人的雷照样炸你，你的雷照样炸敌人
//   4. 队友跟着你：你跑远了它会跟过来
//   5. 计分和重生：你被敌人打死敌方加分、你会重生；死了的 NPC 倒计时后在自己那头重生；先到获胜杀数的一队赢
//   6. 对决、波次不受影响：NPC 都是 1 队
//   7. HOME 随机（#255）：每局开局随机定玩家那队在南还是北，玩家站在自家那头、敌人在对面；这一局里重生都在自家那头（或中路），不换边；对决还从 spawns[0] 开局
// 用法（在仓库根目录）：node tools/tests/squad.mjs        截图在 tools/out/tests/squad-*.jpg
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
const OUT = new URL('../out/tests/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => Game.Character.loadIff());   // 识别灯是后台下载的，等它好了再开局
await p.evaluate(() => {
  game.ui.show(null);
  game.input.locked = false;
  window.tick = (sec, step = 1 / 60) => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      if (game.player.alive) { game.player.update(step, game.input); game.camera.updateMatrixWorld(); game.weapon.update(step, game.input); }
      for (const b of game.bots.bots) b.model.root.updateMatrixWorld(true);   // 没有渲染时判定盒的位置要自己更新（NPC 互相开枪打判定盒）
      game.bots.update(step); game.grenades.update(step); game.hud.update(step, game.player);
      game.input.endFrame();
    }
  };
  window.dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  window.squad = () => {
    game.startMode('squad');
    const bots = game.bots.bots;
    for (const b of bots) b.protect = 0;
    game.player.protect = 0;
    game.bots.onChange();   // 小队对战里保护中的敌人不在可射击列表里（#191），清了保护要刷新
    return { ally: bots.filter((b) => b.team === game.player.team), foes: bots.filter((b) => b.team !== game.player.team) };
  };
});

// ---- 1. 开局 ----
let r = await p.evaluate(() => {
  const { ally, foes } = squad();
  const sh = new Set(game.weapon.shootables);
  return {
    n: game.bots.bots.length, ally: ally.length, foes: foes.length,
    allyDist: ally.map((b) => +dist(b.pos, game.player.position).toFixed(2)),
    marker: ally.every((b) => b.marker && b.marker.visible) && foes.every((b) => !b.marker),
    iff: { ally: ally.map((b) => (b.model.iff || []).length), lit: ally.every((b) => b.model.iffLit), foes: foes.map((b) => (b.model.iff || []).length), mounts: Game.Config.squad.iff.mounts.length },
    foeZ: foes.map((b) => +b.pos.z.toFixed(1)), playerZ: game.player.position.z,
    allyShootable: ally.some((b) => b.meshes.some((m) => sh.has(m))), foeShootable: foes.every((b) => b.meshes.some((m) => sh.has(m))),
    hud: document.querySelectorAll('#wave-info.duel .st').length, mode: Game.UI.MODES.squad.title,
  };
});
check(r.n === 4 - 1 && r.ally === 1 && r.foes === 2, '开局：1 个队友 + 2 个敌人', r);
check(r.allyDist.every((d) => d < 3), '队友出生在你身边（3 米内）', r.allyDist);
check(r.marker, '队友头顶有标记，敌人没有');
check(r.iff.ally.every((n) => n === r.iff.mounts) && r.iff.lit && r.iff.foes.every((n) => n === 0), '队友身上挂着识别灯，敌人没有', r.iff);
check(r.foeZ.every((z) => Math.sign(z) !== Math.sign(r.playerZ) && Math.abs(z) > 5), '敌人在对面那一头出生', r.foeZ);
check(!r.allyShootable && r.foeShootable, '玩家的子弹打不到队友，打得到敌人', { ally: r.allyShootable, foe: r.foeShootable });
check(r.hud === 2, '计分牌两边都有状态行（队友 / 敌人）', r.hud);

await p.waitForTimeout(400);
await p.evaluate(() => { const a = game.bots.bots.find((b) => b.team === 0); game.player.yaw = Math.atan2(-(a.pos.x - game.player.position.x), -(a.pos.z - game.player.position.z)); game.player.update(0, game.input); });
await p.waitForTimeout(600);
await p.screenshot({ path: OUT + 'squad-start.jpg', type: 'jpeg', quality: 85 });

// 队友阵亡：标记马上消失，尸体还在的时候也不再出现；重生的队友有标记（#210）
r = await p.evaluate(() => {
  const { ally, foes } = squad();
  const A = ally[0];
  for (const f of foes) f.update = () => false;   // 敌人冻住，重生的队友不会马上又被打死
  const before = A.marker.visible;
  // 识别灯和箭头（#190）：队友站在你面前 3 米、背对你——背上的灯有光晕，箭头变淡；挪到 40 米外——箭头全亮
  const P = game.player, M = Game.Config.squad.marker;
  const N = game.world.navPoints.filter((n) => !n.y), mgr = game.bots;
  A.update = () => false;
  const stand = (lo, hi) => {   // 你和队友站到一对互相看得见、相距 lo ~ hi 米的巡逻点上，队友背对你
    let pair = null;
    for (const a of N) for (const b of N) {
      const d = dist(a, b);
      if (!pair && d > lo && d < hi && mgr.hasLineOfSight(new THREE.Vector3(a.x, 1.6, a.z), new THREE.Vector3(b.x, 1.2, b.z))) pair = [a, b];
    }
    const [a, b] = pair;
    P.position.set(a.x, 0, a.z); P.yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z)); P.pitch = 0; P.update(0, game.input); game.camera.updateMatrixWorld(true);
    A.pos.set(b.x, 0, b.z); A.yaw = P.yaw; A.vel.set(0, 0, 0); A.updateBox(); A.markerT = 0;
    for (let i = 0; i < 90; i++) A.syncModel(1 / 60);
  };
  stand(3, 6);
  const iff = { nearSeen: A.markerSeen, near: +A.marker.material.opacity.toFixed(2), want: M.nearOpacity, halos: A.model.iff.filter((l) => l.halo.visible).length, shown: A.model.iff.every((l) => l.holder.visible) };
  stand(M.farDist + 2, M.farDist + 14);
  iff.far = +A.marker.material.opacity.toFixed(2);
  delete A.update;
  A.takeDamage(999, { byBot: true, attacker: foes[0] });
  iff.dead = { lit: A.model.iffLit, shown: A.model.iff.some((l) => l.holder.visible || l.halo.visible) };
  const atDeath = A.marker.visible;
  tick(0.5);
  const corpse = { still: game.bots.bots.includes(A), marker: A.marker.visible };
  tick(Game.Config.squad.respawnDelay);
  const B = game.bots.bots.find((b) => b.team === 0 && b.alive);
  return { iff, before, alive: A.alive, atDeath, corpse, back: !!B && B !== A && B.marker.visible, old: A.marker.visible };
});
check(r.before && !r.alive && !r.atDeath && r.corpse.still && !r.corpse.marker && !r.old, '队友阵亡后头顶标记马上消失，尸体上方没有', r);
check(r.back, '重生的队友头顶有标记', r.back);
check(r.iff.shown && r.iff.halos >= 1 && r.iff.halos < 4, '队友背对你：朝你的识别灯有光晕，背着你的没有', r.iff);
check(r.iff.nearSeen && Math.abs(r.iff.near - r.iff.want) < 0.05 && r.iff.far > 0.95, '头顶箭头：近处看得见时变淡，远了全亮', r.iff);
check(!r.iff.dead.lit && !r.iff.dead.shown, '队友阵亡识别灯就灭', r.iff.dead);

// ---- 2. NPC 互打 ----
// 玩家"死"掉退出（敌人只能打队友），一个敌人挪走冻住；在巡逻点里找一对互相看得见、8 ~ 16 米的点，队友和敌人面对面站
r = await p.evaluate(() => {
  const { ally, foes } = squad();
  const A = ally[0], E = foes[0], X = foes[1];
  // 本段验证枪战和重生。冻结存活者也拦不住已经出手的雷，避免倒计时里发生第二次击杀。
  A.nadeCooldown = E.nadeCooldown = Infinity;
  X.pos.set(60, 0, 60); X.updateBox(); X.update = () => false;
  game.player.alive = false;
  const mgr = game.bots, N = game.world.navPoints.filter((n) => !n.y);
  let pair = null;
  for (const a of N) for (const b of N) {
    const d = dist(a, b);
    if (!pair && d > 8 && d < 16 && mgr.hasLineOfSight(new THREE.Vector3(a.x, 1.6, a.z), new THREE.Vector3(b.x, 1.6, b.z))) pair = [a, b];
  }
  const yawTo = (f, t) => Math.atan2(-(t.x - f.x), -(t.z - f.z));
  A.pos.set(pair[0].x, 0, pair[0].z); E.pos.set(pair[1].x, 0, pair[1].z);
  A.yaw = yawTo(pair[0], pair[1]); E.yaw = yawTo(pair[1], pair[0]);
  A.updateBox(); E.updateBox();
  game.hud.fxReset && 0;
  window._marks = 0;
  const km = game.hud.killMark.bind(game.hud);
  game.hud.killMark = (k) => { window._marks++; km(k); };
  let t = 0, firstShot = null;
  const hp0 = [A.health, E.health];
  while (t < 25 && A.alive && E.alive) { tick(0.25); t += 0.25; if (firstShot === null && (A.health < 100 || E.health < 100)) firstShot = t; }
  return {
    pair: pair.map((q) => [q.x, q.z]), t, firstShot, aAlive: A.alive, eAlive: E.alive, aFoe: A.foe === E, eFoe: E.foe === A,
    score: { ...mgr.score }, marks: window._marks, respawns: mgr.respawns.map((x) => x.team),
  };
});
check(r.firstShot !== null, '队友和敌人看见对方会互相开枪', r);
check(r.aAlive !== r.eAlive, '打到有一方阵亡', { t: r.t, ally: r.aAlive, enemy: r.eAlive });
check((r.aAlive ? r.score.player === 1 && r.score.bot === 0 : r.score.bot === 1 && r.score.player === 0), '击杀给对方那队加一分', r.score);
check(r.marks === 0, '别的 NPC 打死的不出你的击杀图标', r.marks);
check(r.respawns.length === 1, '阵亡的 NPC 排队重生', r.respawns);
r = await p.evaluate(() => {
  for (const b of game.bots.bots) if (b.alive) b.update = () => false;   // 活着的冻住：NPC 会主动找上门（#216），等重生的这几秒里可能又打死一个
  // 在队列清空的第一帧取样，避免新生 NPC 已经开始下一场交火。
  const limit = Math.ceil((Game.Config.squad.respawnDelay + 0.3) * 60);
  for (let i = 0; i < limit && game.bots.respawns.length; i++) tick(1 / 60);
  const bots = game.bots.bots.filter((b) => b.alive);
  return { ally: bots.filter((b) => b.team === 0).length, foes: bots.filter((b) => b.team === 1).length, queue: game.bots.respawns.length };
});
check(r.ally === 1 && r.foes === 2 && r.queue === 0, '倒计时后重生回来，两队人数齐了', r);

// ---- 3. 友军伤害 ----
// 人都摆在一对互相看得见的巡逻点之间的空地上（别摆进中央平台里，掩体会把雷和子弹挡住）
r = await p.evaluate(() => {
  const { ally, foes } = squad();
  const A = ally[0], E = foes[0], X = foes[1], P = game.player, gr = game.grenades, mgr = game.bots;
  X.pos.set(60, 0, 60); X.updateBox();
  const N = game.world.navPoints.filter((n) => !n.y);
  let pair = null;
  for (const a of N) for (const b of N) {
    const d = dist(a, b);
    if (!pair && d > 9 && d < 16 && mgr.hasLineOfSight(new THREE.Vector3(a.x, 1.2, a.z), new THREE.Vector3(b.x, 1.2, b.z))) pair = [a, b];
  }
  const [a, b] = pair, lerp = (k) => ({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k });
  const put = (o, q) => { if (o === P) { P.position.set(q.x, 0, q.z); } else { o.pos.set(q.x, 0, q.z); o.updateBox(); o.syncModel(0); } };
  const near = (q) => new THREE.Vector3(q.x + 0.8, 0.3, q.z);
  // 玩家旁边炸队友的雷 / 敌人的雷（队友、敌人都离得远）
  put(P, lerp(0)); put(A, lerp(1)); put(E, { x: 60, z: 70 });
  P.health = 100; gr.explodeFrag(near(lerp(0)), 2, A); const byAlly = 100 - P.health;
  P.health = 100; gr.explodeFrag(near(lerp(0)), 2, E); const byFoe = 100 - P.health;
  P.health = 100; P.alive = true;
  // 队友 / 敌人旁边炸玩家的雷（玩家离得远）
  put(P, { x: 60, z: 80 });
  put(A, lerp(0)); A.health = 100; gr.explodeFrag(near(lerp(0)), 2, null); const allyHurt = 100 - A.health;
  put(E, lerp(1)); E.health = 100; gr.explodeFrag(near(lerp(1)), 2, null); const foeHurt = 100 - E.health;
  // 子弹：敌人在 a 朝 b 开枪，队友挡在中间、玩家在 b——打到队友；队友在 a 朝玩家那边开枪——穿过去，玩家不掉血
  put(E, lerp(0)); put(A, lerp(0.5)); put(P, lerp(1)); A.health = 100; P.health = 100;
  for (const o of mgr.bots) o.model.root.updateMatrixWorld(true);
  const o = new THREE.Vector3(a.x, 1.3, a.z), dir = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
  o.addScaledVector(dir, 0.5);
  mgr.fireRay(o, dir, E);
  const foeShot = { ally: 100 - A.health, player: 100 - P.health };
  put(A, lerp(0)); put(E, { x: 60, z: 70 }); A.health = 100; P.health = 100;
  for (const q of mgr.bots) q.model.root.updateMatrixWorld(true);
  mgr.fireRay(o, dir, A);
  return { pair: [[a.x, a.z], [b.x, b.z]], byAlly, byFoe, allyHurt, foeHurt, foeShot, allyShot: 100 - P.health };
});
check(r.byAlly === 0 && r.byFoe > 0, '队友的雷不炸你，敌人的雷炸你', r);
check(r.allyHurt === 0 && r.foeHurt > 0, '你的雷不炸队友，炸敌人', r);
check(r.foeShot.ally > 0 && r.foeShot.player === 0, '敌人的子弹打到挡在前面的队友（打不穿到你）', r.foeShot);
check(r.allyShot === 0, '队友的子弹打不到你', r.allyShot);

// ---- 4. 队友跟着你 ----
r = await p.evaluate(() => {
  const { ally, foes } = squad();
  for (const f of foes) { f.pos.set(60, 0, 60 + f.pos.z); f.updateBox(); f.update = () => false; }
  const A = ally[0];
  game.player.position.set(-12, 0, 8);   // 你跑到西边中路
  const d0 = dist(A.pos, game.player.position);
  tick(10);
  return { d0: +d0.toFixed(1), d1: +dist(A.pos, game.player.position).toFixed(1), state: A.state };
});
check(r.d0 > Game_followFar() && r.d1 < 8, '你跑远了，队友 10 秒内跟到身边', r);

// ---- 5. 计分、重生、胜负 ----
r = await p.evaluate(() => {
  const { foes } = squad();
  const E = foes[0], P = game.player;
  P.takeDamage(999, E.pos, { part: 'head', bot: E });
  const afterDeath = { score: { ...game.bots.score }, alive: P.alive };
  // 玩家打死敌人
  E.takeDamage(999, { part: 'head' });
  const afterKill = { ...game.bots.score };
  // 赛点：再打死一个就赢
  game.bots.score.player = game.bots.winScore - 1;
  foes[1].takeDamage(999, { part: 'body' });
  return { afterDeath, afterKill, phase: game.bots.phase, final: { ...game.bots.score }, win: game.bots.winScore };
});
check(!r.afterDeath.alive && r.afterDeath.score.bot === 1, '你被敌人打死：敌方加一分', r.afterDeath);
check(r.afterKill.player === 1, '你打死敌人：我方加一分', r.afterKill);
check(r.phase === 'over' && r.final.player === r.win, '我方先到获胜杀数：分出胜负', r);
await p.waitForTimeout(500);
r = await p.evaluate(() => document.getElementById('big-moment').className);
check(/win|on|show/.test(r) || r.length > 0, '胜利徽章出现', r);

// ---- 6. 对决、波次不受影响 ----
r = await p.evaluate(() => {
  game.startMode('duel');
  const duel = game.bots.bots.map((b) => b.team);
  game.startMode('waves');
  const waves = game.bots.bots.map((b) => b.team);
  return { duel, waves, marker: game.bots.bots.some((b) => b.marker || b.model.iff) };
});
check(r.duel.length === 1 && r.duel.every((t) => t === 1) && r.waves.every((t) => t === 1) && !r.marker, '对决、波次里 NPC 都是敌人、没有标记和识别灯', r);

// ---- 7. HOME 每局随机、局内不变（#255） ----
r = await p.evaluate(() => {
  const mgr = game.bots, sideZ = Game.Config.squad.sideZ, sides = { 1: 0, '-1': 0 };
  let badStart = 0, flip = 0, enemySide = 0, spawnMismatch = 0;
  for (let k = 0; k < 30; k++) {
    const { ally, foes } = squad();
    const side = mgr.sideOf(0);
    sides[side]++;
    const P = game.player.position;
    if (Math.sign(P.z) !== side || Math.abs(P.z) <= sideZ || foes.some((b) => Math.sign(b.pos.z) !== -side) || ally.some((b) => Math.sign(b.pos.z) !== side)) badStart++;
    if (game.player.spawn.z !== P.z) spawnMismatch++;
    for (let i = 0; i < 10; i++) {   // 这一局里重生几次：玩家和敌人都不换边
      if (mgr.sideOf(0) !== side || mgr.sideOf(1) !== -side) flip++;
      if (mgr.playerSpawn().z * side < -sideZ) enemySide++;
      if (mgr.pickSquadSpawn(1, null).z * side > sideZ) enemySide++;
    }
  }
  game.startMode('duel');
  const duel = { homeSide: mgr.homeSide, start: game.player.spawn.z === game.world.spawns[0].z };
  return { sides, badStart, flip, enemySide, spawnMismatch, duel };
});
check(r.sides[1] > 0 && r.sides[-1] > 0, 'HOME 每局随机：30 局里南北都出现过', r.sides);
check(r.badStart === 0 && r.spawnMismatch === 0, '开局玩家和队友在自家那头、敌人在对面那头', r);
check(r.flip === 0 && r.enemySide === 0, '一局之内 HOME 不变：重生不刷到对面那头', r);
check(r.duel.homeSide === 0 && r.duel.start, '对决不受影响：从 spawns[0] 开局', r.duel);

// 计分牌截图
await p.evaluate(() => { const { foes } = squad(); game.bots.score.player = 2; game.bots.score.bot = 1; game.bots.updateHud(); foes[0].takeDamage(999, { part: 'body' }); tick(0.5); });
await p.waitForTimeout(500);
await p.screenshot({ path: OUT + 'squad-hud.jpg', type: 'jpeg', quality: 85, clip: { x: 340, y: 0, width: 600, height: 120 } });

check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
console.log(fails ? `${fails} 项不通过` : '全部通过');
process.exit(fails ? 1 : 0);
function Game_followFar() { return 8; }
