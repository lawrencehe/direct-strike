// #345 的针对性测试：固定购买区（哨所，maps/outpost.json 的 buy 实体）和弹药不足的提示
//   1. 地图：每队自家那头两个固定购买区；圈心站得住，从中央平台和对面的出生点看不到圈心
//   2. 小队对战、攻方：自家的两个都能买（不在出生点也行），守方的两个不能买、地上也不显示；出生点照旧能买
//   3. 小队对战、守方：反过来；楼内那个在一楼，站在二楼同一个位置不算
//   4. 对决：没有固定购买区，只有出生点能买
//   5. 弹药不足的提示：携带为 0 走出购买区提示"没带备弹"、几秒后收起；枪里也剩不多了提示"弹药不足"，买了备弹就收起；阵亡收起
// 用法（在仓库根目录）：node tools/tests/fixed-buy.mjs      截图在 tools/out/tests/fixed-buy-*.jpg
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick, done } from '../lib/test-kit.mjs';
const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = ROOT + 'tools/out/tests/';
mkdirSync(OUT, { recursive: true });
const kit = checker(), { check } = kit;

const g = await openGame({ width: 1280, height: 720, mapFile: ROOT + 'maps/outpost.json' });
const p = g.page;
await installTick(p);
await p.evaluate(() => {
  game.ui.show(null);
  game.input.locked = false;
  Game.Config.bots.situation.on = false;
  window.V = (x, y, z) => new THREE.Vector3(x, y, z);
  // 开一局：side 是玩家那队在哪头（'south' 攻方 / 'north' 守方）；NPC 都挪到场外不动
  window.begin = (mode, side) => {
    if (side) Game.Config.squad.homeSide = side;
    game.startMode(mode);
    for (const b of game.bots.bots) { b.pos.set(80, 0, 80); b.updateBox(); b.update = () => false; }
    game.bots.respawns = [];
  };
  window.place = (q, y = q.y || 0) => {
    const pl = game.player;
    pl.position.set(q.x, y + 0.02, q.z); pl.velocity.set(0, 0, 0);
    pl.onGround = true; pl.protect = 0; pl.health = 100; pl.fallTop = y; pl.landSlow = 0;
    game.input.down.clear();
    tick(0.2);
  };
  window.zone = (id) => game.economy.fixed.find((f) => f.id === id);
  window.cue = () => { const el = document.getElementById('buy-cue'); return { show: el.classList.contains('show'), poor: el.classList.contains('poor') }; };
  window.hint = () => { const el = document.getElementById('ammo-hint'); return { cls: el.className, text: el.className ? el.textContent : '' }; };
  window.state = () => ({ in: game.economy.inZone, cue: cue().show, shown: game.economy.fixed.filter((f) => f.group.visible).map((f) => f.id).join() });
});

// ---- 1. 地图 ----
let r = await p.evaluate(() => {
  begin('squad', 'south');
  const mgr = game.bots, sideZ = Game.Config.squad.sideZ;
  const mid = []; for (let x = -4.25; x <= 5.75; x += 1.25) for (let z = -4.25; z <= 4.75; z += 1.25) for (const y of [1.0, 1.7, 2.4, 3.1]) mid.push(V(x, y, z));
  return game.world.buys.map((b) => {
    const e = V(b.x, b.y + 1.6, b.z);
    const foes = game.world.spawns.filter((s) => s.z * Math.sign(b.z) < -sideZ).flatMap((s) => [V(s.x, s.y + 1.0, s.z), V(s.x, s.y + 1.7, s.z)]);
    return { id: b.id, side: Math.abs(b.z) > sideZ ? Math.sign(b.z) : 0, free: mgr.isFree(b),
      mid: mid.filter((t) => mgr.hasLineOfSight(e, t)).length, foes: foes.filter((t) => mgr.hasLineOfSight(e, t)).length };
  });
});
check(r.filter((b) => b.side === 1).length === 2 && r.filter((b) => b.side === -1).length === 2, '哨所每队自家那头两个固定购买区（南头攻方、北头守方）', r.map((b) => [b.id, b.side]));
check(r.every((b) => b.free), '圈心站得住（周围没有碰撞盒）', r.map((b) => [b.id, b.free]));
check(r.every((b) => b.mid === 0 && b.foes === 0), '站在圈心：看不到中央平台、看不到对面的出生点', r);

// ---- 2. 攻方 ----
r = await p.evaluate(() => {
  const e = game.economy, pl = game.player, o = {};
  o.role = game.bots.roleOf(pl.team);
  place(pl.spawn); o.spawn = state();
  const mine = e.fixed.filter((f) => f.z > 0), theirs = e.fixed.filter((f) => f.z < 0);
  o.mine = mine.map((f) => { place(f); return { id: f.id, far: Math.hypot(f.x - pl.spawn.x, f.z - pl.spawn.z) > e.radius, ...state(), bright: f.mat.opacity }; });
  // 在自家的固定购买区里真的买得到
  e.money = 4000; press('KeyB'); tick(1 / 60);
  o.menu = e.open;
  press('Digit1'); tick(1 / 60); press('Digit1'); tick(1 / 60);
  o.rifle = game.weapon.hasRifle; o.money = e.money;
  press('KeyB'); tick(1 / 60);
  o.dim = mine[0].mat.opacity;   // 人在 mine[1] 里，mine[0] 是平时的亮度
  o.theirs = theirs.map((f) => { place(f); const s = state(); press('KeyB'); tick(1 / 60); return { id: f.id, ...s, open: e.open, denied: document.getElementById('buy-cue').classList.contains('denied') }; });
  return o;
});
const F = await p.evaluate(() => Game.Config.economy.fixedZone);
check(r.role === 'attack' && r.spawn.in && r.spawn.cue, '攻方：出生点照旧能买', r.spawn);
check(r.mine.length === 2 && r.mine.every((m) => m.in && m.cue && m.shown.split(',').length === 2 && m.bright === F.activeOpacity) && r.mine.some((m) => m.far),
  '攻方：自家的两个固定购买区都在购买区里（不在出生点也行），左侧出购物车；地上只显示自家的两个，站在里面的亮', r.mine);
check(r.menu && r.rifle && r.money < 4000, '在固定购买区按 B 开菜单、买到主武器', { menu: r.menu, rifle: r.rifle, money: r.money });
check(r.dim === F.opacity, '不在里面的那个固定购买区是淡的（弱提示）', r.dim);
check(r.theirs.length === 2 && r.theirs.every((t) => !t.in && !t.cue && !t.open && t.denied), '攻方：守方的两个固定购买区不能买（按 B 是"这里买不了"）', r.theirs);
await p.evaluate(() => { const f = zone('BZ1'); place({ x: f.x + 2.2, z: f.z + 1.2 }); aim(f.x - 1, 0, f.z - 0.5); tick(0.1); });
await p.waitForTimeout(400);
await p.screenshot({ path: OUT + 'fixed-buy-attack.jpg', type: 'jpeg', quality: 85 });

// ---- 3. 守方 ----
r = await p.evaluate(() => {
  begin('squad', 'north');
  const e = game.economy, pl = game.player, o = {};
  o.role = game.bots.roleOf(pl.team);
  place(pl.spawn); o.spawn = state();
  o.mine = e.fixed.filter((f) => f.z < 0).map((f) => { place(f); return { id: f.id, ...state() }; });
  o.theirs = e.fixed.filter((f) => f.z > 0).map((f) => { place(f); return { id: f.id, ...state() }; });
  const inside = zone('BZ3');
  place(inside, 3); o.upstairs = { y: Math.round(pl.position.y * 10) / 10, far: Math.hypot(inside.x - pl.spawn.x, inside.z - pl.spawn.z) > e.radius || Math.abs(pl.spawn.y - 3) > 1.5, ...state() };
  return o;
});
check(r.role === 'defend' && r.spawn.in, '守方：出生点照旧能买', r.spawn);
check(r.mine.length === 2 && r.mine.every((m) => m.in && m.cue) && r.theirs.every((t) => !t.in && !t.cue), '守方：楼内、楼外两个能买，攻方的两个不能买', r);
check(r.upstairs.y > 2.5 && r.upstairs.far && !r.upstairs.in, '楼内的固定购买区在一楼：站在二楼同一个位置不算', r.upstairs);
await p.evaluate(() => { const f = zone('BZ3'); place({ x: f.x + 2.5, z: f.z + 0.8 }); aim(f.x - 1, 0, f.z); tick(0.1); });
await p.waitForTimeout(400);
await p.screenshot({ path: OUT + 'fixed-buy-defend.jpg', type: 'jpeg', quality: 85 });

// ---- 4. 对决没有固定购买区 ----
r = await p.evaluate(() => {
  begin('duel');
  const e = game.economy, pl = game.player;
  place(pl.spawn); const spawn = state();
  const far = e.fixed.filter((f) => Math.hypot(f.x - pl.spawn.x, f.z - pl.spawn.z) > e.radius + 1);
  return { spawn, fixed: far.map((f) => { place(f); return state(); }) };
});
check(r.spawn.in && r.fixed.length >= 3 && r.fixed.every((s) => !s.in && s.shown === ''), '对决：只有出生点能买，固定购买区不起作用、地上不显示', r);

// ---- 5. 弹药不足的提示 ----
r = await p.evaluate(() => {
  begin('squad', 'south');
  const e = game.economy, w = game.weapon, pl = game.player, L = Game.Config.economy.lowAmmo, o = {};
  place(pl.spawn);
  w.giveGun('rifle'); w.equipNow('rifle'); tick(0.2);
  const gun = w.guns.rifle;
  o.start = { ammo: gun.ammo, reserve: gun.reserve, hint: hint() };
  place({ x: pl.spawn.x, z: pl.spawn.z - 8 }); o.left = hint(); o.cue = cue().show;
  tick(L.leaveTime + 0.3); o.later = hint();
  gun.ammo = Math.floor(gun.cfg.magSize * L.magRatio); tick(0.1); o.low = hint();
  return o;
});
check(r.start.reserve === 0 && r.start.hint.cls === '', '刚买的枪携带为 0：站在购买区里不提示', r.start);
check(!r.cue && r.left.cls === 'none' && r.left.text === '没带备弹' && r.later.cls === '', '携带为 0 走出购买区：提示"没带备弹"，几秒后收起', r);
check(r.low.cls === 'low' && r.low.text === '弹药不足', '携带为 0、枪里剩不到三分之一：提示"弹药不足"', r.low);
await p.waitForTimeout(500);
await p.screenshot({ path: OUT + 'fixed-buy-low-ammo.jpg', type: 'jpeg', quality: 85 });
r = await p.evaluate(() => {
  const e = game.economy, w = game.weapon, pl = game.player, o = {};
  tick(5); o.stays = hint().cls;
  place(zone('BZ2'));                       // 回自家的固定购买区买一个弹匣
  e.money = 4000; w.addAmmo('rifle', e.rounds('rifle')); tick(0.1);
  o.bought = { reserve: w.guns.rifle.reserve, hint: hint().cls };
  place({ x: 0, z: 10 }); o.leftWithSpare = hint().cls;
  w.guns.rifle.reserve = 0; w.guns.rifle.ammo = 2; tick(0.1); o.lowAgain = hint().cls;
  w.equipNow('frag'); tick(0.3); o.nade = hint().cls;
  w.equipNow('rifle'); tick(0.3);
  pl.takeDamage(999, V(0, 1, 0)); tick(0.2);
  o.dead = hint().cls;
  begin('range'); place(game.player.spawn); w.guns.pistol.ammo = 1; tick(0.2); o.range = hint().cls;
  return o;
});
check(r.stays === 'low' && r.bought.reserve > 0 && r.bought.hint === '' && r.leftWithSpare === '', '"弹药不足"一直亮着，买了备弹就收起；带着备弹走出购买区不提示', r);
check(r.lowAgain === 'low' && r.nade === '' && r.dead === '' && r.range === '', '手上拿投掷物、阵亡、训练场（不限量）都不提示', r);

await done(g, kit);
