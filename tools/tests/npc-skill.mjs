// #154 的针对性测试：NPC 能力分层（六项能力 → 实际数值）、首页选的等级生效、各等级实测的命中率和开第一枪的时间
//   1. 等级从弱到强（菜鸟 → 平庸 → 硬茬 → 精锐 → 逆天）：散布、反应时间越来越小，视野、转身越来越大
//   2. "平庸"（能力 50 左右）和原来不分等级的 NPC 差不多：散布约 0.04、反应约 0.5 ~ 0.9 秒
//   3. 设置里选了等级 → 对决开局的 NPC 用这个等级的六项能力；波次第 2 波每项加 waveStep
//   4. 实测（地图外空地，玩家站着不动 / 跑动，15 米）：命中率、爆头率、从进入视野到开第一枪的时间，逐级变强
//   5. 首页：对手一栏有四个按钮，点了换等级、雷达图跟着变；截图 tools/out/tests/npc-skill-home.png
// 用法（在仓库根目录）：node tools/tests/npc-skill.mjs
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
const OUT = new URL('../out/tests/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };
const ORDER = ['rookie', 'average', 'tough', 'elite', 'godlike'];

// 1、2：数值
const ab = await p.evaluate((order) => order.map((k) => Game.Bots.abilities(Game.Bots.levelStats(k))), ORDER);
const mono = (f, dir) => ab.every((a, i) => i === 0 || (dir > 0 ? f(a) > f(ab[i - 1]) : f(a) < f(ab[i - 1])));
check(mono((a) => a.spread, -1), '散布逐级变小', ab.map((a) => +a.spread.toFixed(4)));
check(mono((a) => a.reactionTime[0], -1), '反应时间逐级变短', ab.map((a) => a.reactionTime.map((v) => +v.toFixed(2))));
check(mono((a) => a.viewAngle, 1), '视野逐级变宽', ab.map((a) => Math.round(a.viewAngle)));
check(mono((a) => a.turnSpeed, 1), '转身逐级变快', ab.map((a) => +a.turnSpeed.toFixed(1)));
check(mono((a) => a.headChance, 1), '瞄头概率逐级变大', ab.map((a) => +a.headChance.toFixed(2)));
const avg = ab[1];
check(avg.spread > 0.03 && avg.spread < 0.05 && avg.reactionTime[0] > 0.4 && avg.reactionTime[1] < 1, '平庸 ≈ 原来的 NPC', { spread: avg.spread, reaction: avg.reactionTime });

// 3：设置 → 开局的 NPC
const r3 = await p.evaluate(() => {
  game.ui.show(null);
  game.input.locked = false;
  Game.Settings.set('botLevel', 'godlike');
  game.startMode('duel');
  const duel = { ...game.bots.bots[0].stats };
  Game.Settings.set('botLevel', 'rookie');
  game.startMode('waves');
  const w1 = { ...game.bots.bots[0].stats };
  game.bots.bots.forEach((b) => b.dispose()); game.bots.bots = [];
  game.bots.nextWave();
  const w2 = { ...game.bots.bots[0].stats };
  return { duel, w1, w2, god: Game.Config.bots.skill.levels.godlike.stats, rookie: Game.Config.bots.skill.levels.rookie.stats, step: Game.Config.bots.skill.waveStep };
});
check(JSON.stringify(r3.duel) === JSON.stringify(r3.god), '对决：NPC 用选的等级（逆天）', r3.duel);
check(JSON.stringify(r3.w1) === JSON.stringify(r3.rookie), '波次第 1 波 = 选的等级（菜鸟）', r3.w1);
check(Object.keys(r3.w1).every((k) => r3.w2[k] === Math.min(100, r3.w1[k] + r3.step)), '波次第 2 波每项 + waveStep', r3.w2);

// 4：实测。地图外的空地上，NPC 不动（move 换成空的），面朝玩家
const sim = await p.evaluate((order) => {
  game.startMode('duel');
  const m = game.bots;
  const pl = game.player;
  const out = {};
  const place = () => {
    pl.alive = true; pl.health = 100;
    pl.position.set(400, 0, 400);
    game.camera.position.set(400, pl.height, 400); game.camera.updateMatrixWorld();
  };
  // 反应时间区间有重叠。每级用相同的随机序列比较，避免少量独立抽样让两个中位数打平。
  const originalRandom = Math.random;
  const sample = (seed) => {
    Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  };
  const measure = (key) => {
    sample(154);
    const res = { still: 0, run: 0, head: 0, first: [] };
    // 命中率：直接调 shoot()，看射线打不打得中玩家的碰撞盒
    for (const moving of [false, true]) {
      m.bots.forEach((b) => b.dispose()); m.bots = [];
      const b = m.spawnBot(Game.Bots.levelStats(key), null);
      b.pos.set(400, 0, 415); b.vel.set(0, 0, 0); b.updateBox(); b.syncModel(0);
      place();
      pl.horizontalSpeed = () => (moving ? Game.Config.player.walkSpeed : 0);
      let hits = 0, heads = 0;
      const N = 400;
      m.fireRay = (o, dir) => {
        const ray = new THREE.Ray(o, dir);
        const hp = ray.intersectBox(pl.getBox(), new THREE.Vector3());
        if (hp) { hits++; if (hp.y - pl.position.y > pl.height - 0.25) heads++; }
      };
      sample(moving ? 202 : 101);
      for (let i = 0; i < N; i++) b.shoot();
      res[moving ? 'run' : 'still'] = hits / N;
      if (!moving) res.head = heads / N;
      delete pl.horizontalSpeed;
    }
    // 开第一枪的时间：各等级每轮用同一个种子，不同轮次的反应时间仍有变化
    for (let trial = 0; trial < 8; trial++) {
      m.bots.forEach((b) => b.dispose()); m.bots = [];
      const b = m.spawnBot(Game.Bots.levelStats(key), null);
      b.pos.set(400, 0, 415); b.updateBox();
      b.yaw = Math.atan2(-0, -(-1)) + 0.7;   // 偏离"朝向玩家"0.7 弧度（40 度），在每个等级的视野里
      b.move = () => {};
      b.protect = 0;
      b.perceiveTimer = 0;   // 一出来就看一次，量的是反应 + 转身，不是巡逻时恰好扭头看别处
      place();
      let fired = -1, t = 0;
      m.fireRay = () => { if (fired < 0) fired = t; };
      const step = 1 / 60;
      sample(26837 * (trial + 1));
      for (; t < 4 && fired < 0; t += step) { game.camera.updateMatrixWorld(); b.update(step); }
      res.first.push(fired);
    }
    return res;
  };
  try {
    for (const key of order) out[key] = measure(key);
  } finally {
    Math.random = originalRandom;
  }
  return out;
}, ORDER);
const med = (a) => { const s = [...a].filter((x) => x >= 0).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 99; };
for (const k of ORDER) console.log('   ', k, '命中率(站着)', sim[k].still.toFixed(2), '命中率(跑动)', sim[k].run.toFixed(2), '爆头率', sim[k].head.toFixed(2), '开第一枪(秒，中位数)', med(sim[k].first).toFixed(2), sim[k].first.map((v) => +v.toFixed(2)).join(' '));
const series = (f) => ORDER.map((k) => f(sim[k]));
check(ORDER.every((k) => sim[k].first.every((v) => v >= 0)), '每级每轮都在 4 秒内开枪');
const inc = (a) => a.every((v, i) => i === 0 || v >= a[i - 1]);
check(inc(series((s) => s.still)), '站着不动时命中率逐级变高', series((s) => +s.still.toFixed(2)));
check(inc(series((s) => s.run)), '跑动时命中率逐级变高', series((s) => +s.run.toFixed(2)));
check(series((s) => med(s.first)).every((v, i, a) => i === 0 || v < a[i - 1]), '开第一枪逐级变快', series((s) => +med(s.first).toFixed(2)));
const gaps = series((s) => s.still).slice(1).map((v, i, a) => +(v - series((s) => s.still)[i]).toFixed(2));
check(Math.max(...gaps) < 0.3, '相邻两级站着的命中率差得不太多（< 30%）', gaps);
check(sim.godlike.still > 0.85 && sim.rookie.still < sim.godlike.still * 0.75, '逆天和菜鸟拉得开', { god: sim.godlike.still, rookie: sim.rookie.still });

// 5：首页
const r5 = await p.evaluate(async () => {
  game.bots.stop();
  game.ui.show('home');
  const btns = [...document.querySelectorAll('#bot-level button')];
  const area = () => document.querySelector('#bot-radar .area').getAttribute('points');
  btns[0].click(); const a0 = area(); const n0 = document.getElementById('bot-name').textContent;
  btns[btns.length - 1].click(); const a3 = area(); const n3 = document.getElementById('bot-name').textContent;
  btns[3].click();
  return { n: btns.length, a0, a3, n0, n3, level: Game.Config.bots.skill.level, shown: getComputedStyle(document.getElementById('opt-bot')).display };
});
check(r5.n === 5 && r5.n0 === '菜鸟' && r5.n3 === '逆天' && r5.a0 !== r5.a3 && r5.level === 'elite', '首页对手按钮换等级、雷达图跟着变', r5);
await g.page.screenshot({ path: OUT + 'npc-skill-home.png' });

await g.close();
console.log(fails ? `${fails} 项失败` : '全部通过');
process.exit(fails ? 1 : 0);
