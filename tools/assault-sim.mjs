#!/usr/bin/env node
// 攻守地图的平衡数据（#329）：同等级的 NPC 3v3 自动对打若干局，统计攻方 / 守方各赢几局、杀数、攻方从哪个入口进楼、人死在哪。
// 玩家不参加（那一队补一个 NPC），所以是纯 NPC 的结果：只能看地图和 NPC 战术有没有明显偏向一边，真人的手感还得试玩。
//   tools/run.sh node tools/assault-sim.mjs [--games 12] [--level 2] [--score 10] [--map maps/outpost.json]
// level：对手等级 0 菜鸟 ~ 4 逆天（两队一样）；score：先到几杀算赢
import { openGame } from './lib/game-page.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : d; };
const ROOT = new URL('../', import.meta.url).pathname;
const games = +arg('games', 12), level = arg('level', null), score = +arg('score', 10);
const g = await openGame({ width: 640, height: 360, mapFile: ROOT + arg('map', 'maps/outpost.json') });
const p = g.page;
await p.evaluate(([level, score]) => {
  game.ui.show(null);
  game.input.locked = false;
  if (level !== null) Game.Config.bots.skill.level = +level;
  Game.Config.duel.winScore = score;
  game.bots.onDuelEnd = null;
}, [level, score]);
const rows = [];
for (let i = 0; i < games; i++) {
  const r = await p.evaluate((i) => {
    const m = game.bots, P = game.player;
    Game.Config.squad.homeSide = i % 2 ? 'north' : 'south';   // 玩家那队（补了一个 NPC）轮流当攻方、守方
    game.startMode('squad');
    const me = P.team, role = m.roleOf(me);
    // 玩家不参加：挪到场外、算阵亡，他那队补一个 NPC
    P.position.set(200, 0, 200); P.alive = false;
    m.spawnBot(m.bots[0].stats, m.foesOf({ team: me }).map((f) => f.position), [], me);
    const entries = {}, seenEntry = new Set();
    let t = 0, firstIn = null, deathsIn = 0, deaths = 0, holdAtk = 0, samples = 0;
    const dead = new Set();
    const dt = 1 / 30;
    while (m.phase !== 'over' && t < 900) {
      m.update(dt); game.grenades.update(dt); t += dt;
      for (const b of m.bots) {
        if (b.role === 'attack' && b.entry && !seenEntry.has(b)) { seenEntry.add(b); const e = b.entry, k = e.y > 4 ? '楼顶豁口' : e.y > 1 ? (e.x < 8 ? '西箱顶' : '东箱顶') : e.z < -24 ? '北门' : e.x < 0 ? '西门' : e.x > 16 ? '东门' : '正门'; entries[k] = (entries[k] || 0) + 1; }
        if (!b.alive && !dead.has(b)) { dead.add(b); deaths++; if (m.inHold(b.pos)) deathsIn++; }
        if (b.alive && b.role === 'attack' && m.inHold(b.pos) && b.pos.x > -4 && b.pos.x < 20 && b.pos.z > -28 && b.pos.z < -14) { if (firstIn === null) firstIn = t; }
      }
      if (Math.round(t / dt) % 30 === 0) { samples++; if (m.bots.some((b) => b.alive && b.role === 'attack' && b.pos.x > -4 && b.pos.x < 20 && b.pos.z > -28 && b.pos.z < -14)) holdAtk++; }
    }
    const mine = m.score.player, theirs = m.score.bot;
    const atk = role === 'attack' ? mine : theirs, def = role === 'attack' ? theirs : mine;
    return { atk, def, t: Math.round(t), firstIn: firstIn && Math.round(firstIn), entries, deathsIn, deaths, inside: Math.round(100 * holdAtk / Math.max(1, samples)), over: m.phase === 'over' };
  }, i);
  rows.push(r);
  console.log('第 ' + (i + 1) + ' 局  攻 ' + r.atk + ' : ' + r.def + ' 守   ' + r.t + ' 秒，攻方第一次进楼 ' + (r.firstIn === null ? '没进去' : r.firstIn + ' 秒') + '，有攻方在楼里的时间 ' + r.inside + '%，楼里（含贴楼的箱子）阵亡 ' + r.deathsIn + '/' + r.deaths + (r.over ? '' : '  （超时没打完）'));
}
const sum = (f) => rows.reduce((a, r) => a + f(r), 0);
const ent = {};
for (const r of rows) for (const [k, v] of Object.entries(r.entries)) ent[k] = (ent[k] || 0) + v;
const aw = rows.filter((r) => r.atk > r.def).length, dw = rows.filter((r) => r.def > r.atk).length;
console.log('\n合计 ' + rows.length + ' 局：攻方赢 ' + aw + '，守方赢 ' + dw + (rows.length - aw - dw ? '，平 ' + (rows.length - aw - dw) : ''));
console.log('杀数：攻方 ' + sum((r) => r.atk) + '，守方 ' + sum((r) => r.def) + '；平均一局 ' + Math.round(sum((r) => r.t) / rows.length) + ' 秒');
console.log('阵亡地点：楼里（含贴楼的箱子）' + sum((r) => r.deathsIn) + ' / ' + sum((r) => r.deaths) + '；有攻方在楼里的时间平均 ' + Math.round(sum((r) => r.inside) / rows.length) + '%');
console.log('攻方选的入口：' + Object.entries(ent).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join('，'));
console.log('页面报错 ' + g.problems.length + ' 条' + (g.problems.length ? '：' + g.problems.slice(0, 3).join(' | ') : ''));
await g.close();
process.exit(g.problems.length ? 1 : 0);
