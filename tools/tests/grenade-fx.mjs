// 闪光弹、烟雾弹、手雷效果的回归测试（#180），数值读 config.js 的 grenades
//   1. 闪光：正对着的 NPC 被闪（blind），被闪时不开枪；集装箱挡着的 NPC 不被闪
//   2. 闪光：玩家正对着白屏久，背对着短很多
//   3. 烟雾：烟团起来后挡住 NPC 和玩家之间的视线，NPC 看不见玩家；烟散了又看得见
//   4. 手雷：伤害随距离衰减（开阔地 5 米约 damage × (1 - 5 / radius)），脚下必死
// （手雷按露出部位算、NPC 丢雷在 npc-grenade.mjs）
// 用法（在仓库根目录）：node tools/tests/grenade-fx.mjs
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick, done } from '../lib/test-kit.mjs';

const g = await openGame({ width: 960, height: 540 });
const p = g.page;
const kit = checker(), { check } = kit;
await installTick(p);
await p.evaluate(() => {
  Game.Config.bots.situation.on = false;   // 这里测巡逻 / 搜索本身，不让 NPC 自己找目标（#216，见 npc-engage.mjs）
  Game.Config.spawnProtect.time = 0;
  game.ui.show(null);
  game.input.locked = false;
  game.startMode('duel');
  window.bot = game.bots.bots[0];
  bot.realUpdate = bot.update;
  bot.update = () => false;
  window.botShots = 0;
  game.bots.fireRay = () => { botShots++; };   // NPC 开枪只计数，不打玩家
  // 南北中路（x = 0，#224 起；以前的 x = 5.7 被 SB10 挡住）：玩家 (0, 21) 朝北，NPC 在 (0, 13) 朝南（面对玩家）
  window.setup = () => {
    const pl = game.player;
    pl.position.set(0, 0, 21); pl.velocity.set(0, 0, 0); pl.yaw = 0; pl.pitch = 0; pl.health = Game.Config.player.maxHealth;
    bot.pos.set(0, 0, 13); bot.yaw = Math.PI; bot.blind = 0; bot.health = Game.Config.bots.health;
    bot.updateBox(); bot.syncModel(0);
    game.hud.flashTimer = 0; game.hud.flashPeak = 0;
    game.grenades.clear();
    tick(0.1);
  };
  // 在某点放一颗马上炸的雷（不飞）
  window.boom = (kind, x, y, z) => { game.grenades.launch(kind, new THREE.Vector3(x, y, z), new THREE.Vector3(), 0.02); tick(0.1); };
});

// 1. 闪光闪 NPC
const nb = await p.evaluate(() => {
  setup();
  boom('flash', 0, 1.2, 15);   // NPC 面前 2 米
  const blind = bot.blind;
  bot.update = bot.realUpdate; bot.alertTimer = 3;
  const s0 = botShots;
  tick(Math.min(1, blind * 0.8));
  const during = botShots - s0;
  bot.update = () => false;
  return { blind: +blind.toFixed(2), during, max: Game.Config.grenades.flash.botBlind };
});
check(nb.blind > nb.max * 0.6, '闪光在 NPC 面前炸：被闪', nb);
check(nb.during === 0, '被闪时 NPC 不开枪', nb);
const covered = await p.evaluate(() => {
  setup();
  const c = game.world.map.layout.objects.find((o) => o.id === 'C1');
  const d = c.alongZ ? 6 : 2.44;
  bot.pos.set(c.x + 1.5, 0, c.z - d / 2 - 1); bot.yaw = 0; bot.updateBox(); bot.syncModel(0);   // 箱子北面，背靠箱子
  bot.yaw = Math.PI;                                                                             // 面朝箱子（朝南）
  boom('flash', c.x + 1.5, 1.2, c.z + d / 2 + 1);                                                // 箱子南面炸
  return { blind: bot.blind };
});
check(covered.blind === 0, '集装箱挡着：NPC 不被闪', covered);

// 2. 闪光闪玩家
const pf = await p.evaluate(() => {
  setup(); bot.pos.set(30, 0, 30); bot.updateBox();
  boom('flash', 0, 1.4, 16);   // 玩家正前方 5 米
  const facing = game.hud.flashTimer;
  setup(); bot.pos.set(30, 0, 30); bot.updateBox();
  game.player.yaw = Math.PI; game.player.update(0, game.input); game.camera.updateMatrixWorld();
  boom('flash', 0, 1.4, 16);   // 背对
  return { facing: +facing.toFixed(2), away: +game.hud.flashTimer.toFixed(2) };
});
check(pf.facing > 1.5 && pf.away < pf.facing * 0.4, '玩家正对闪光白屏久，背对短很多', pf);

// 3. 烟雾挡视线
const sm = await p.evaluate(() => {
  setup();
  boom('smoke', 0, 0.1, 17);   // 两人中间
  tick(2);                        // 烟团长起来
  const eye = new THREE.Vector3(bot.pos.x, 1.6, bot.pos.z);
  const during = game.bots.hasLineOfSight(eye, game.camera.position);
  // NPC 正对着玩家、离得近，烟里 2 秒都发现不了
  bot.update = bot.realUpdate; bot.state = 'patrol'; bot.alertTimer = 0;
  const realMove = bot.move.bind(bot); bot.move = () => {};   // 站着别走出烟
  const s0 = botShots;
  tick(2);
  const r = { during, state: bot.state, shots: botShots - s0 };
  tick(Game.Config.grenades.smoke.duration);   // 烟散
  r.after = game.bots.hasLineOfSight(eye, game.camera.position);
  bot.move = realMove; bot.update = () => false;
  return r;
});
check(sm.during === false && sm.state !== 'combat' && sm.shots === 0, '烟雾挡住视线：NPC 看不见玩家、不开枪', sm);
check(sm.after === true, '烟散了视线恢复', sm.after);

// 4. 手雷伤害
const fr = await p.evaluate(() => {
  const C = Game.Config.grenades.frag;
  setup(); game.player.position.set(-30, 0, -30); game.player.update(0, game.input);
  boom('frag', 0, 0.2, 18);   // NPC (0, 13) 南面 5 米，开阔地
  const far = Game.Config.bots.health - bot.health;
  setup(); game.player.position.set(-30, 0, -30); game.player.update(0, game.input);
  boom('frag', 0, 0.2, 13.5);
  return { far: +far.toFixed(1), want: +(C.damage * (1 - 5 / C.radius)).toFixed(1), nearDead: !bot.alive };
});
check(Math.abs(fr.far - fr.want) < fr.want * 0.25, '手雷 5 米外：伤害按距离衰减', fr);
check(fr.nearDead, '手雷在脚下：必死', fr);

await done(g, kit);
