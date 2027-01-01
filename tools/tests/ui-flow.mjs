// 一局的完整流程的回归测试（#180）：首页 → 简报 → 战斗 → 暂停 → 结算 → 回首页，三个模式各走一遍
//   1. 首页选杀数：按钮生效、存下来；进入对决 → 简报 → 锁鼠标进战斗
//   2. 按住 Tab 才显示战绩，松开收起（#118）
//   3. 解锁鼠标 → 暂停界面写着比分和"先到几杀"；再锁上回到战斗
//   4. 对决打到杀数：分出胜负 → 结算界面"胜利"、比分；回首页后 NPC 收掉、场景回到训练场
//   5. 波次（首页不显示，#239，规则还在，直接开）：清完一波回满血，休息 wavePause 秒后来下一波、多 perWave 个；阵亡 → 结算"阵亡"
//   6. 首页没有波次选项，存的模式是波次时退回对决；训练场只有地图，没有靶子、没有 NPC（#239）
//   7. 设置改视野：立刻生效、存下来
// 指针锁定在无头浏览器里拿不到真的，用 input.onLockChange 走游戏自己的"锁上 / 解锁"流程（真的锁定在 input-focus.mjs）
// 用法（在仓库根目录）：node tools/tests/ui-flow.mjs
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick, done } from '../lib/test-kit.mjs';

const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
const kit = checker(), { check } = kit;
await installTick(p);
await p.evaluate(() => { Game.Config.spawnProtect.time = 0; });
const scr = () => p.evaluate(() => game.ui.screen);

// 1. 首页选杀数 → 进入对决
check(await scr() === 'home', '打开是首页', await scr());
const pick = await p.evaluate(() => {
  const b = [...document.querySelectorAll('#duel-len [data-n]')].find((x) => Number(x.dataset.n) === 10);
  if (!b) return null;
  b.click();
  return { score: Game.Config.duel.winScore, saved: JSON.parse(localStorage.getItem('direct-strike.settings.v1') || '{}').winScore, on: b.classList.contains('on') };
});
check(pick && pick.score === 10 && pick.saved === 10 && pick.on, '首页选"10 杀"：生效、存下来、按钮亮', pick);
const tiers = await p.evaluate(() => ({ opts: [...document.querySelectorAll('#duel-len [data-n]')].map((x) => Number(x.dataset.n)) }));
check(tiers.opts.join() === '5,10,20', '获胜杀数的档位是 5 / 10 / 20（#350）', tiers);
await p.evaluate(() => game.ui.onDeploy('duel'));
const brief = await p.evaluate(() => ({ screen: game.ui.screen, active: game.bots.active, mode: game.bots.mode, goal: document.getElementById('brief-goal').textContent }));
check(brief.screen === 'brief' && brief.active && brief.mode === 'duel' && /10 次击杀/.test(brief.goal), '进入对决：先出简报，目标写 10 杀', brief);
await p.evaluate(() => game.input.onLockChange(true));
check(await scr() === null, '锁上鼠标：进入战斗', await scr());

// 2. Tab 战绩
const tab = await p.evaluate(() => {
  const el = document.getElementById('stats');
  const before = el.classList.contains('on');
  hold('Tab'); tick(1 / 60);
  const held = el.classList.contains('on');
  release('Tab'); tick(1 / 60);
  return { before, held, after: el.classList.contains('on') };
});
check(!tab.before && tab.held && !tab.after, '战绩平时隐藏，按住 Tab 显示，松开收起', tab);

// 3. 暂停
await p.evaluate(() => game.input.onLockChange(false));
const pause = await p.evaluate(() => ({ screen: game.ui.screen, info: document.getElementById('pause-info').textContent }));
check(pause.screen === 'pause' && /比分/.test(pause.info) && /先到 10 杀/.test(pause.info), '解锁鼠标：暂停界面有比分和杀数', pause);
await p.evaluate(() => game.input.onLockChange(true));
check(await scr() === null, '再锁上：回到战斗', await scr());

// 4. 打到 10 杀 → 胜利
const C = await p.evaluate(() => ({ duel: Game.Config.duel, fx: Game.Config.eventFx, bots: Game.Config.bots }));
for (let i = 0; i < 10; i++) {
  await p.evaluate((wait) => {
    const b = game.bots.bots.find((x) => x.alive);
    if (b) b.takeDamage(999, { part: 'head', dir: new THREE.Vector3(0, 0, -1), point: b.pos.clone().setY(1.6) });
    tick(wait);
  }, i < 9 ? C.duel.respawnDelay + 0.5 : 0.1);
}
const over = await p.evaluate(() => ({ phase: game.bots.phase, score: { ...game.bots.score } }));
check(over.phase === 'over' && over.score.player === 10 && over.score.bot === 0, '打到 10 杀：分出胜负', over);
// 结算由真实时间的定时器触发（慢动作 + resultDelay）
await p.waitForFunction(() => game.ui.screen === 'result', null, { timeout: (C.fx.slowmo.time + C.fx.resultDelay) * 1000 + 15000 }).catch(() => {});
const res = await p.evaluate(() => ({ screen: game.ui.screen, title: document.getElementById('result-title').textContent, score: document.getElementById('result-score').textContent.replace(/\s/g, ''),
  next: getComputedStyle(document.getElementById('btn-next')).display }));
check(res.screen === 'result' && res.title === '胜利' && res.score === '10:0' && res.next === 'none', '结算界面：胜利 10 : 0，没有"下一关"（只有关卡有，#397）', res);
await p.evaluate(() => game.ui.onQuit());
const home = await p.evaluate(() => ({ screen: game.ui.screen, active: game.bots.active, npcs: game.bots.bots.filter((b) => b.model.root.visible).length }));
check(home.screen === 'home' && !home.active && home.npcs === 0, '回首页：NPC 收掉，场景回到训练场', home);

// 5. 波次
const waves = await p.evaluate(() => {
  game.ui.onDeploy('waves'); game.input.onLockChange(true);
  const B = game.bots, cfg = Game.Config.bots;
  const w1 = { wave: B.wave, total: B.total };
  game.player.health = 40;
  for (const b of B.bots.filter((x) => x.alive)) b.takeDamage(999, { part: 'head', dir: new THREE.Vector3(0, 0, -1), point: b.pos.clone().setY(1.6) });
  tick(0.2);
  const cleared = { phase: B.phase, hp: game.player.health };
  tick(cfg.wavePause + 0.3);
  return { w1, cleared, w2: { wave: B.wave, total: B.total, alive: B.bots.filter((x) => x.alive).length }, first: cfg.firstWave, per: cfg.perWave };
});
check(waves.w1.wave === 1 && waves.w1.total === waves.first, `第 1 波 ${waves.first} 个敌人`, waves.w1);
check(waves.cleared.phase === 'pause' && waves.cleared.hp === 100, '清完一波：休息、回满血', waves.cleared);
check(waves.w2.wave === 2 && waves.w2.total === waves.first + waves.per && waves.w2.alive === waves.w2.total, `休息完来第 2 波，多 ${waves.per} 个`, waves.w2);
await p.evaluate(() => { game.player.takeDamage(999, game.player.position.clone().add(new THREE.Vector3(0, 0, -5)), {}); tick(0.5); });
await p.waitForFunction(() => game.ui.screen === 'result', null, { timeout: (C.fx.death.cardDelay + C.fx.resultDelay) * 1000 + 15000 }).catch(() => {});
const dead = await p.evaluate(() => ({ screen: game.ui.screen, title: document.getElementById('result-title').textContent, score: document.getElementById('result-score').textContent }));
check(dead.screen === 'result' && dead.title === '阵亡' && /第\s*2\s*波/.test(dead.score), '波次里阵亡：结算"阵亡"，坚持到第 2 波', dead);
await p.evaluate(() => game.ui.onQuit());

// 6. 首页没有波次；训练场只有地图（#239）
const menu = await p.evaluate(() => {
  const modes = [...document.querySelectorAll('#mode-list .mode')].map((b) => b.dataset.mode);
  Game.Settings.set('mode', 'duel');
  Game.Settings.set('mode', 'waves');   // 存的值不认波次（读存档也是同一个校验），退回 / 保持对决
  return { modes, mode: Game.Settings.get('mode') };
});
check(menu.modes.join() === 'levels,duel,squad,range', '首页模式只有关卡（#397）、对决、小队对战、训练场', menu.modes);
check(menu.mode === 'duel', '模式存不进波次（以前存的退回对决）', menu.mode);
const range = await p.evaluate(() => {
  game.ui.onDeploy('range'); game.input.onLockChange(true);
  tick(0.5);
  return { targets: game.targets.length, shown: game.targets.filter((t) => t.root.visible).length, bots: game.bots.active };
});
check(range.targets === 0 && !range.bots, '训练场只有地图：没有靶子、没有 NPC', range);
await p.evaluate(() => game.ui.onQuit());

// 7. 视野设置
const fov = await p.evaluate(() => {
  const old = Game.Config.view.fov;
  Game.Settings.set('fov', 90);
  const r = { cam: game.camera.fov, saved: JSON.parse(localStorage.getItem('direct-strike.settings.v1')).fov };
  Game.Settings.set('fov', old);
  return r;
});
check(fov.cam === 90 && fov.saved === 90, '设置改视野：镜头立刻变、存下来', fov);

await done(g, kit);
