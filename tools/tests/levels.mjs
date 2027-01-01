// #397 的针对性测试：关卡模式（定额过关）
//   1. 首页：模式列表第一个是"关卡"，新玩家默认选它；每关一个按钮，写着这一关的地图、定额、对手；地图和对手等级不单独选
//   2. 进第 1 关：简报写第几关和定额；出第一批（batch 个），对手等级按关卡表；计分牌 0 / 定额
//   3. 打死一批：计数加一，歇 batchPause 秒出下一批；新的一批出在离玩家远的地方；离定额不够一批只出差的那几个
//   4. 被 NPC 自己的雷炸死的不算数
//   5. 玩家阵亡：会重生（不结算），已杀的数清零，阵亡次数加一，场上的敌人还在
//   6. 杀够定额：过关 → 结算"过关"，有"下一关"；进度存进浏览器；点"下一关"（同一张地图）直接开下一关
//   7. 过关后解锁鼠标（暂停键）也是"过关"，不会因为阵亡次数多判成失败
//   8. 首页：打通过的带勾；选着别的地图的关卡时换回这张地图上第一个没打通的
//   9. 下一关在别的地图：存下关卡和地图、刷新页面，回到首页选着下一关
// 用法（在仓库根目录）：node tools/tests/levels.mjs      截图在 tools/out/tests/levels-*.jpg
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick, done } from '../lib/test-kit.mjs';
const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = ROOT + 'tools/out/tests/';
mkdirSync(OUT, { recursive: true });
const kit = checker(), { check } = kit;

const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
await installTick(p);
const C = await p.evaluate(() => ({ levels: Game.Config.levels, fx: Game.Config.eventFx, minDist: Game.Config.spawnPick.minDist, map: Game.Config.map }));
await p.evaluate(() => {
  Game.Config.spawnProtect.time = 0;
  // 打死一个活着的敌人（玩家打的）；NPC 站着不动，免得它们把玩家打死
  window.kill = (hit = {}) => {
    const b = game.bots.bots.find((x) => x.alive);
    if (b) b.takeDamage(999, { part: 'head', dir: new THREE.Vector3(0, 0, -1), point: b.pos.clone().setY(1.6), ...hit });
    return !!b;
  };
  window.freeze = () => { for (const b of game.bots.bots) if (!b._frozen) { b._frozen = true; const u = b.update.bind(b); b.update = (dt) => (b.alive ? false : u(dt)); } };
  window.alive = () => game.bots.bots.filter((b) => b.alive).length;
  window.board = () => document.getElementById('wave-info').textContent.replace(/\s+/g, ' ').trim();
});

// ---- 1. 首页 ----
let r = await p.evaluate(() => ({
  modes: [...document.querySelectorAll('#mode-list .mode')].map((b) => b.dataset.mode),
  on: [...document.querySelectorAll('#mode-list .mode.on')].map((b) => b.dataset.mode).join(),
  saved: Game.Settings.get('mode'),
  btns: document.querySelectorAll('#level-pick button').length,
  sel: [...document.querySelectorAll('#level-pick button.on')].map((b) => b.textContent).join(),
  info: document.getElementById('level-info').textContent,
  level: getComputedStyle(document.getElementById('opt-level')).display,
  bot: getComputedStyle(document.getElementById('opt-bot')).display,
  duel: getComputedStyle(document.getElementById('opt-duel')).display,
  mapPick: getComputedStyle(document.getElementById('map-pick')).display === 'none',
  title: document.getElementById('mode-title').textContent,
}));
check(r.modes[0] === 'levels' && r.on === 'levels' && r.saved === 'levels' && r.title === '关卡', '首页：模式列表第一个是关卡，新玩家默认选它', r);
const L0 = C.levels.list[0];
check(r.btns === C.levels.list.length && r.sel === '1' && r.info.includes(`击杀 ${L0.quota} 人`), '每关一个按钮，选着第 1 关，下面写着这一关的定额', r);
check(r.level !== 'none' && r.bot === 'none' && r.duel === 'none' && r.mapPick, '关卡模式不单独选地图、杀数、对手等级', r);
await p.screenshot({ path: OUT + 'levels-home.jpg', type: 'jpeg', quality: 85 });

// ---- 2. 进第 1 关 ----
r = await p.evaluate(() => {
  game.ui.onDeploy('levels');
  const brief = { screen: game.ui.screen, map: document.getElementById('brief-map').textContent, goal: document.getElementById('brief-goal').textContent };
  game.input.onLockChange(true);
  freeze(); tick(0.1);
  const B = game.bots;
  return { brief, mode: B.mode, phase: B.phase, alive: alive(), skill: B.level, quota: B.winScore, board: board(), hud: game.hud.levelInfo };
});
check(r.brief.screen === 'brief' && /第 1 关/.test(r.brief.map) && r.brief.goal.includes(`击杀 ${L0.quota} 个敌人`), '简报写第 1 关和定额', r.brief);
check(r.mode === 'levels' && r.phase === 'fighting' && r.alive === L0.batch && r.skill === L0.skill && r.quota === L0.quota, '开局出第一批，对手等级和定额按关卡表', r);
check(r.hud.kills === 0 && r.hud.quota === L0.quota && r.board.includes('/ ' + L0.quota), '计分牌：0 / 定额', r.board);

// ---- 3. 打死一批 → 下一批；批量和出生位置（改一张测试用的关卡：定额 5、每批 2 个）----
r = await p.evaluate((pause) => {
  Game.Config.levels.list[0] = { ...Game.Config.levels.list[0], quota: 5, batch: 2 };
  game.startMode('levels'); freeze();
  const B = game.bots, o = { first: alive() };
  kill(); tick(0.1);
  o.afterOne = { kills: B.score.player, alive: alive(), phase: B.phase };
  kill(); tick(0.1);
  o.cleared = { kills: B.score.player, alive: alive(), phase: B.phase };
  tick(pause - 0.3);
  o.waiting = alive();
  tick(0.5); freeze();
  o.second = { alive: alive(), phase: B.phase };
  const pl = game.player.position;
  o.dist = B.bots.filter((b) => b.alive).map((b) => +Math.hypot(b.pos.x - pl.x, b.pos.z - pl.z).toFixed(1));
  o.spots = new Set(B.bots.filter((b) => b.alive).map((b) => b.home)).size;
  kill(); kill(); tick(pause + 0.3); freeze();
  o.last = { kills: B.score.player, alive: alive() };
  o.board = board();
  return o;
}, C.levels.batchPause);
check(r.first === 2 && r.afterOne.kills === 1 && r.afterOne.alive === 1 && r.afterOne.phase === 'fighting', '每批 2 个：打死一个计 1，另一个还在，不出新的', r.afterOne);
check(r.cleared.kills === 2 && r.cleared.phase === 'pause' && r.waiting === 0 && r.second.alive === 2 && r.second.phase === 'fighting', `一批死光：歇 ${C.levels.batchPause} 秒再出下一批`, r);
check(r.dist.every((d) => d >= C.minDist) && r.spots === 2, `新的一批出在离玩家 ${C.minDist} 米以外，两个人不在同一个点`, r.dist);
check(r.last.kills === 4 && r.last.alive === 1, '离定额只差 1 个：最后一批只出 1 个', r.last);

// ---- 4. NPC 自己的雷炸死的不算 ----
r = await p.evaluate((pause) => {
  const B = game.bots, before = B.score.player;
  kill({ byBot: true, explosion: true, part: 'body' }); tick(0.1);
  const o = { before, after: B.score.player, phase: B.phase };
  tick(pause + 0.3); freeze();
  o.next = alive();
  return o;
}, C.levels.batchPause);
check(r.after === r.before && r.phase === 'pause' && r.next === 1, '被 NPC 的雷炸死的不算击杀，照样出下一批补上', r);
await p.waitForTimeout(600);
await p.screenshot({ path: OUT + 'levels-hud.jpg', type: 'jpeg', quality: 85 });

// ---- 5. 玩家阵亡：清零、会重生 ----
r = await p.evaluate(() => {
  const B = game.bots, pl = game.player, before = { ...B.score }, foes = alive();
  pl.takeDamage(999, pl.position.clone().add(new THREE.Vector3(0, 0, -5)), {});
  tick(0.3);
  return { before, after: { ...B.score }, foes, foesAfter: alive(), phase: B.phase, alive: pl.alive, board: board(),
    respawn: document.getElementById('death-card') ? document.getElementById('death-card').textContent : '' };
});
check(r.before.player === 4 && r.after.player === 0 && r.after.bot === r.before.bot + 1, '阵亡：已杀的数清零，阵亡次数加一', r);
check(r.phase === 'fighting' && r.foesAfter === r.foes, '阵亡不结束这一关，场上的敌人还在', r);
await p.waitForTimeout((C.fx.death.cardDelay + C.fx.resultDelay) * 1000 + 800);
check(await p.evaluate(() => game.ui.screen) !== 'result', '阵亡后不出结算（等重生）', await p.evaluate(() => game.ui.screen));

// ---- 6. 杀够定额：过关、结算、下一关 ----
r = await p.evaluate((pause) => {
  localStorage.removeItem('x');
  game.startMode('levels'); freeze();
  const B = game.bots;
  game.player.takeDamage(999, game.player.position.clone().add(new THREE.Vector3(0, 0, -5)), {});   // 先死两次：阵亡次数比定额多也是过关
  B.onPlayerKilled(); B.onPlayerKilled(); B.onPlayerKilled(); B.onPlayerKilled(); B.onPlayerKilled();
  for (let i = 0; i < 12 && B.phase !== 'over'; i++) { while (kill()) {} tick(pause + 0.3); freeze(); }
  return { phase: B.phase, score: { ...B.score }, time: B.clearTime, done: Game.Settings.get('levelsDone'),
    saved: JSON.parse(localStorage.getItem('direct-strike.settings.v1') || '{}').levelsDone, moment: document.getElementById('big-moment').textContent };
}, C.levels.batchPause);
check(r.phase === 'over' && r.score.player === 5 && r.time > 0, '杀够定额：过关', r);
check(r.done.includes(0) && r.saved && r.saved.includes(0) && /过关/.test(r.moment), '通关进度存进浏览器，屏幕中间出"过关"', r);
// ---- 7. 这时候解锁鼠标：也是"过关" ----
await p.evaluate(() => { game.ui.show(null); game.input.onLockChange(false); });
r = await p.evaluate(() => ({ screen: game.ui.screen, title: document.getElementById('result-title').textContent, cls: document.getElementById('result-title').className,
  score: document.getElementById('result-score').textContent, cells: document.getElementById('result-stats').textContent,
  next: getComputedStyle(document.getElementById('btn-next')).display !== 'none', again: document.getElementById('btn-again').classList.contains('primary') }));
check(r.screen === 'result' && r.title === '过关' && r.cls === 'win' && /第\s*1\s*关/.test(r.score), '结算：过关（阵亡次数比击杀多也不判失败）', r);
check(r.next && !r.again && /阵亡/.test(r.cells) && /用时/.test(r.cells), '结算有"下一关"（主按钮），写着阵亡次数和用时', r);
await p.screenshot({ path: OUT + 'levels-result.jpg', type: 'jpeg', quality: 85 });
r = await p.evaluate(() => {
  document.getElementById('btn-next').click();
  freeze();
  const B = game.bots, L = Game.Config.levels;
  return { cur: L.current, idx: B.lvIndex, mode: B.mode, phase: B.phase, alive: alive(), batch: L.list[1].batch, quota: B.winScore, q: L.list[1].quota, kills: B.score.player };
});
check(r.cur === 1 && r.idx === 1 && r.mode === 'levels' && r.phase === 'fighting' && r.alive === r.batch && r.quota === r.q && r.kills === 0, '点"下一关"：同一张地图直接开第 2 关', r);

// ---- 8. 首页：带勾；别的地图的关卡换回这张地图的 ----
r = await p.evaluate(() => {
  game.ui.onQuit();
  const L = Game.Config.levels;
  const other = L.list.findIndex((l) => l.map !== Game.Config.map);
  const o = { done: [...document.querySelectorAll('#level-pick button.done')].map((b) => b.textContent).join(), other };
  Game.Settings.set('level', other);
  game.ui.renderMode();
  o.cur = L.current; o.map = L.list[L.current].map;
  o.sel = [...document.querySelectorAll('#level-pick button.on')].map((b) => b.textContent).join();
  return o;
});
check(r.done === '1', '首页：打通过的第 1 关带勾', r.done);
check(r.other > 0 && r.map === C.map && r.cur === 1 && r.sel === '2', '选着别的地图的关卡：换成这张地图上第一个没打通的（第 2 关）', r);

// ---- 9. 下一关在别的地图：刷新页面 ----
const lastHere = C.levels.list.map((l) => l.map).lastIndexOf(C.map);
const nextMap = C.levels.list[lastHere + 1] && C.levels.list[lastHere + 1].map;
if (nextMap) {
  await p.evaluate((i) => {
    Game.Settings.set('level', i);
    game.ui.onDeploy('levels'); game.input.onLockChange(true); freeze();
    const B = game.bots;
    for (let k = 0; k < 40 && B.phase !== 'over'; k++) { while (kill()) {} tick(Game.Config.levels.batchPause + 0.3); freeze(); }
    game.ui.show(null); game.input.onLockChange(false);
  }, lastHere);
  const before = await p.evaluate(() => ({ screen: game.ui.screen, next: getComputedStyle(document.getElementById('btn-next')).display !== 'none' }));
  check(before.screen === 'result' && before.next, `打通这张地图的最后一关（第 ${lastHere + 1} 关）：有"下一关"`, before);
  let dialog = false;
  p.on('dialog', (d) => { dialog = true; d.accept().catch(() => {}); });
  await Promise.all([p.waitForNavigation({ waitUntil: 'commit', timeout: 60000 }).catch(() => {}), p.evaluate(() => document.getElementById('btn-next').click())]);
  await p.waitForFunction(() => (window.Game && Game.Main && Game.Main.ready) || window.gameError, null, { timeout: 180000 });
  r = await p.evaluate(() => ({ map: Game.Config.map, cur: Game.Config.levels.current, mode: Game.Settings.get('mode'),
    sel: [...document.querySelectorAll('#level-pick button.on')].map((b) => b.textContent).join(),
    on: [...document.querySelectorAll('#mode-list .mode.on')].map((b) => b.dataset.mode).join(), err: window.gameError || null }));
  check(r.map === nextMap && r.cur === lastHere + 1 && r.on === 'levels' && r.sel === String(lastHere + 2) && !r.err && !dialog,
    `下一关在 ${nextMap}：刷新页面换地图（不弹"确定离开"），首页选着第 ${lastHere + 2} 关`, { ...r, dialog });
  await p.screenshot({ path: OUT + 'levels-next-map.jpg', type: 'jpeg', quality: 85 });
} else check(false, '关卡表里没有第二张地图，第 9 项没测');

await done(g, kit);
