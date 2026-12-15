// #97、#145 的针对性测试：出生点和出生保护
//   1. 出生点都不是开阔地：从地图中央、对面的出生点看过来，至少挡住一半视线（#50，不要求完全挡死）
//   2. 挑出生点（#145）：避开对方看得见的点和近处、随机、不连着重复；都不行时退到看不见的点里最远的；玩家和 NPC 重生都走这套
//   3. 波次：NPC 都离玩家够远，位置不卡在掩体里
//   4. 玩家出生保护：不掉血、屏幕边缘泛蓝，到时间消失后正常掉血；开枪提前结束（血条旁的盾牌在 event-fx.mjs，#162）
//   5. NPC 出生保护：打不掉血（没有命中提示）、罩着护盾外壳（#162，原来是闪烁）；到时间后外壳散掉；NPC 开枪提前结束
// 用法（在仓库根目录）：node tools/tests/spawn-protect.mjs
// 截图在 tools/out/tests/：spawn-cover（南中出生点朝中央看）、spawn-npc（出生点上的 NPC，从掩体背后看）
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
const OUT = new URL('../out/tests/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const Game_minDist = 15 - 1.5;   // config.js 的 spawnPick.minDist，波次位置会错开 ±1 米
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => {
  game.ui.show(null);
  game.input.locked = false;
  window.tick = (sec, step = 1 / 60) => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      if (game.player.alive) { game.player.update(step, game.input); game.camera.updateMatrixWorld(); game.weapon.update(step, game.input); }
      game.bots.update(step); game.hud.update(step, game.player);
      game.input.endFrame();
    }
  };
  window.dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  window.farthest = (from) => Math.max(...game.world.spawns.map((s) => dist(s, from)));
});

// ---- 1. 出生点和掩体 ----
// 规则（#50）：出生点不能是一片开阔空地，有障碍物挡住一部分视线就行，不要求完全挡死。
// 从地图中央（地面、平台上）和对面的出生点看站着的人头，至少挡住一半（中路的点 #145 以 z 正负分南北）
let r = await p.evaluate(() => {
  game.startMode('duel');
  const mgr = game.bots, S = game.world.spawns;
  const eye = (pt, y = 1.6) => new THREE.Vector3(pt.x, y, pt.z);
  const res = [];
  for (const s of S) {
    const from = [eye({ x: 0, z: 0 }), eye({ x: 0, z: 0 }, 3.0), ...S.filter((o) => Math.sign(o.z) !== Math.sign(s.z)).map((o) => eye(o))];
    const blocked = from.filter((f) => !mgr.hasLineOfSight(f, eye(s, 1.7))).length;
    res.push({ at: [s.x, s.z], blocked, of: from.length });
  }
  return { n: S.length, res };
});
check(r.n >= 4 && r.n <= 9, '出生点 4 ~ 9 个', r.n);
check(r.res.every((o) => o.blocked >= o.of / 2), '每个出生点都不是开阔地：一半以上的视线被挡住', r.res);

// ---- 2. 挑出生点（#145）：避开对方看得见的点和近处，随机，不连着重复 ----
// 对方站在这些位置（蹲点）各挑 300 次：挑中的点都看不见、够远；至少分到 2 个点，最多的不超过 80%；不连着两次同一个点
r = await p.evaluate(() => {
  game.startMode('duel');
  const mgr = game.bots, S = game.world.spawns, cfg = Game.Config.spawnPick;
  const spots = [{ x: 0, z: 23.5 }, { x: 0, z: -23.5 }, { x: -12, z: 17 }, { x: 12, z: -17 }, { x: 0, z: 0, y: 1.4 }, { x: -15, z: 8 }, { x: 15, z: -8 }];
  return spots.map((sp) => {
    const avoid = new THREE.Vector3(sp.x, sp.y || 0, sp.z), eye = avoid.clone().setY((sp.y || 0) + 1.6);
    const ok = S.filter((s) => !mgr.spawnSeen(eye, s) && Math.hypot(s.x - sp.x, s.z - sp.z) >= cfg.minDist).length;
    const cnt = {}; let last = null, repeat = 0, bad = 0;
    for (let i = 0; i < 300; i++) {
      const s = mgr.pickSpawn(avoid, [], last);
      if (s === last) repeat++;
      last = s;
      const k = 'S' + (S.indexOf(s) + 1);
      cnt[k] = (cnt[k] || 0) + 1;
      if (ok && (mgr.spawnSeen(eye, s) || Math.hypot(s.x - sp.x, s.z - sp.z) < cfg.minDist)) bad++;
    }
    return { at: [sp.x, sp.z], ok, cnt, repeat, bad, top: Math.max(...Object.values(cnt)) / 300 };
  });
});
for (const o of r) console.log('   对方在', JSON.stringify(o.at), '可用', o.ok, '个点，分布', JSON.stringify(o.cnt));
check(r.every((o) => o.bad === 0), '挑中的点对方都看不见、离对方够远', r.map((o) => [o.at, o.bad]));
check(r.filter((o) => o.ok >= 2).every((o) => Object.keys(o.cnt).length >= 2 && o.top <= 0.8 && o.repeat === 0), '有两个以上可用点时：随机分到多个点、不连着重复', r);
// 都看得见 / 都太近时退一步：看不见的里挑最远
r = await p.evaluate(() => {
  const mgr = game.bots, cfg = Game.Config.spawnPick, old = cfg.minDist;
  cfg.minDist = 999;
  const avoid = new THREE.Vector3(-12, 0, 17), eye = avoid.clone().setY(1.6);
  const s = mgr.pickSpawn(avoid);
  cfg.minDist = old;
  const hidden = game.world.spawns.filter((o) => !mgr.spawnSeen(eye, o)).map((o) => Math.hypot(o.x - avoid.x, o.z - avoid.z));
  return { d: Math.hypot(s.x - avoid.x, s.z - avoid.z), max: Math.max(...hidden), seen: mgr.spawnSeen(eye, s) };
});
check(!r.seen && Math.abs(r.d - r.max) < 1e-6, '没有够远的点：退到看不见的点里最远的', r);
// 玩家重生、NPC 重生都走这套规则
r = await p.evaluate(() => {
  game.startMode('duel');
  const mgr = game.bots, bot = mgr.bots[0], pl = game.player, cfg = Game.Config.spawnPick;
  const chk = (s, from) => ({ at: [s.x, s.z], seen: mgr.spawnSeen(new THREE.Vector3(from.x, from.y + 1.6, from.z), s), d: Math.hypot(s.x - from.x, s.z - from.z) });
  const start = chk(bot.pos, pl.position);
  bot.pos.set(12, 0, -17);
  const pRe = chk(mgr.playerSpawn(), bot.pos);
  pl.position.set(-12, 0, 17);
  const b2 = mgr.spawnBot(Game.Bots.levelStats('average'), pl.position);
  const bRe = chk(b2.pos, pl.position);
  return { start, pRe, bRe, min: cfg.minDist };
});
check([r.start, r.pRe, r.bRe].every((o) => !o.seen && o.d >= r.min), '对决开局、玩家重生、NPC 重生：对方看不见、够远', r);

// ---- 3. 波次 ----
r = await p.evaluate(() => {
  const old = Game.Config.bots.firstWave;
  Game.Config.bots.firstWave = 7;   // 人比出生点多，看会不会挤进掩体
  game.startMode('waves');
  Game.Config.bots.firstWave = old;
  const pl = game.player;
  return game.bots.bots.map((b) => ({ x: +b.pos.x.toFixed(2), z: +b.pos.z.toFixed(2), d: +dist(b.pos, pl.position).toFixed(1), free: game.bots.isFree(b.pos) }));
});
check(r.length === 7 && r.every((b) => b.d >= Game_minDist), '波次：NPC 都离玩家够远', r);
check(r.every((b) => b.free), '波次：没有卡在掩体里', r.filter((b) => !b.free));

// ---- 4. 玩家出生保护 ----
r = await p.evaluate(() => {
  game.startMode('duel');
  const pl = game.player, bot = game.bots.bots[0];
  bot.update = () => false;   // NPC 别动
  const op = () => +document.getElementById('spawn-protect').style.opacity;
  tick(0.1);
  pl.takeDamage(50, bot.pos);
  const during = { hp: pl.health, hud: op(), protect: pl.protect };
  tick(1.3);
  const end = { hud: op(), protect: pl.protect };
  pl.takeDamage(50, bot.pos);
  const after = pl.health;
  // 开枪提前结束
  pl.reset(); tick(0.1);
  const before = pl.protect;
  game.weapon.onShot();
  return { during, end, after, before, shot: pl.protect, time: Game.Config.spawnProtect.time };
});
check(r.during.hp === 100 && r.during.hud > 0.9, '玩家出生保护中：不掉血、HUD 显示', r.during);
check(r.end.protect === 0 && r.end.hud === 0 && r.after === 50, '保护结束：HUD 消失、正常掉血', r);
check(r.before > 0 && r.shot === 0, '玩家开枪：出生保护提前结束', r);

// ---- 5. NPC 出生保护 ----
r = await p.evaluate(() => {
  game.startMode('duel');
  const bot = game.bots.bots[0];
  game.player.position.set(0, 0, 21);
  const res = bot.takeDamage(50, { part: 'body' });
  const vis = new Set(), shell = new Set();
  bot.updateFiring = () => {};   // 这一秒里不让它开枪：NPC 自己开枪会提前结束保护、外壳散掉，这一项就偶尔失败（#329 发布时在 Colab 上碰到）
  for (let i = 0; i < 30; i++) { tick(1 / 30); vis.add(bot.model.root.visible); shell.add(!!bot.shell); }
  delete bot.updateFiring;
  // 推到保护结束、外壳散完（breakTime）。原来固定推 0.4 秒，只有 NPC 提前开枪结束保护时才够（#180）
  tick(bot.protect + Game.Config.spawnProtect.shell.breakTime + 0.1);
  const end = { protect: bot.protect, visible: bot.model.root.visible, shell: !!bot.shell };
  const res2 = bot.takeDamage(50, { part: 'body' });
  // NPC 开枪提前结束
  const b2 = game.bots.spawnBot(Game.Bots.levelStats('average'), game.player.position);
  const before = b2.protect;
  game.bots.fireRay(b2.pos.clone().setY(1.5), new THREE.Vector3(0, 0, 1), b2);
  return { res, vis: [...vis], shell: [...shell], end, hp: bot.health, killed: res2 && res2.killed, before, shot: b2.protect };
});
check(r.res === null, 'NPC 出生保护中：打不掉血（返回 null，没有命中提示）', r.res);
check(r.vis.join() === 'true' && r.shell.join() === 'true', 'NPC 出生保护中：不闪烁、一直罩着护盾外壳', r);
check(r.end.protect === 0 && r.end.visible && !r.end.shell && r.hp === 50, '保护结束：外壳散掉、正常掉血', r);
check(r.before > 0 && r.shot === 0, 'NPC 开枪：出生保护提前结束', r);

// 截图：出生点上的 NPC / 南中出生点朝中央看
await p.evaluate(() => {
  game.startMode('duel');
  const bot = game.bots.bots[0];
  bot.update = (dt) => { bot.protect = 0.9; bot.syncModel(dt); return false; };
  bot.protect = 0.9; bot.model.root.visible = true;
  game.player.alive = false;
  // 从围栏那一侧（掩体背后）看出生点上的 NPC
  const side = Math.sign(bot.pos.z), sx = Math.sign(bot.pos.x) || 1;
  game.camera.position.set(bot.pos.x - sx * 2.5, 1.7, bot.pos.z + side * 2.2);
  game.camera.lookAt(bot.pos.x, 1.0, bot.pos.z);
  game.camera.updateMatrixWorld();
});
await p.waitForTimeout(500);
await p.screenshot({ path: `${OUT}spawn-npc.jpg`, type: 'jpeg', quality: 85 });
await p.evaluate(() => {
  game.startMode('duel');
  game.bots.bots[0].update = () => false;
  game.player.setSpawn(game.world.spawns[0]); game.player.reset();
  game.input.locked = true;   // 让真实游戏循环更新玩家和 HUD
});
await p.waitForTimeout(600);
await p.screenshot({ path: `${OUT}spawn-cover.jpg`, type: 'jpeg', quality: 85 });

check(!g.problems.length, '没有页面报错', g.problems);
await g.close();
console.log(fails ? `\n${fails} 项失败` : '\n全部通过');
process.exit(fails ? 1 : 0);
