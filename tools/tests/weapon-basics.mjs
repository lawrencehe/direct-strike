// 枪的基础数值的回归测试（#180），数值读 config.js 的 weapons / loadout
//   1. 打 NPC 的头、身体、腿：命中部位对、伤害按 damage（AK 和手枪各打一遍）
//   2. 步枪按住连发：射速按 fireInterval，子弹一发一发扣；每发加 bloomPerShot 的散布、枪口上跳，停火后散布恢复
//      （现在的 AK 数值每秒恢复的散布 bloomRecover 比连发累积的多，按住连发散布不会越打越大，测试只查每发加上去了）
//   3. 手枪半自动：按住只打一发，再扣一下才打下一发
//   4. AK 和 M4 只换外观：loadout 里只有名字、模型、枪声，射速、弹匣、伤害都一样
// 用法（在仓库根目录）：node tools/tests/weapon-basics.mjs
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick, done } from '../lib/test-kit.mjs';

const g = await openGame({ width: 960, height: 540 });
const p = g.page;
const kit = checker(), { check } = kit;
await installTick(p);
await p.evaluate(() => {
  Game.Config.spawnProtect.time = 0;   // 测伤害本身，关掉出生保护（spawn-protect.mjs 单独测）
  game.ui.show(null);
  game.input.locked = false;
  game.startMode('duel');
  window.bot = game.bots.bots[0];
  bot.update = () => false;
  const w = game.weapon;
  w.hasRifle = true; w.equipNow('rifle'); w.refreshHud();
  // 玩家在南北中路（x = 0，#224 起；以前的 x = 5.7 被 SB10 挡住）往北看，NPC 站在 8 米外，侧身对着玩家（打腿时不让枪和胳膊挡在前面）
  window.setup = () => {
    const pl = game.player;
    pl.position.set(0, 0, 21); pl.velocity.set(0, 0, 0); pl.yaw = 0; pl.pitch = 0;
    bot.pos.set(0, 0, 13); bot.yaw = Math.PI; bot.health = Game.Config.bots.health;
    bot.updateBox(); bot.syncModel(0); game.scene.updateMatrixWorld(true);
    tick(0.6);   // 站稳、散布恢复、切枪做完
    game.scene.updateMatrixWorld(true);
  };
  window.hits = [];
  const td = bot.takeDamage.bind(bot);
  bot.takeDamage = (amount, hit) => { hits.push({ amount, part: hit.part }); return td(amount, hit); };
  // 瞄准 NPC 身上某个部位的命中方块（character.js 的 HITBOXES）中心开一枪
  window.shootPart = (part, bone) => {
    setup();
    const B = bot.model.bones;
    const mesh = bot.model.hitMeshes.find((o) => o.userData.part === part && (!bone || o.parent.parent === B[bone]));
    const box = mesh && new THREE.Box3().setFromObject(mesh);
    if (!box) return { part, err: '没找到命中方块' };
    const c = box.getCenter(new THREE.Vector3());
    aim(c.x, c.y, c.z);
    hits.length = 0;
    const hp = bot.health;
    press('Mouse0'); tick(1 / 60);
    return { part, got: hits.map((h) => h.part), amount: hits[0] && hits[0].amount, hp0: hp, hp: bot.health, alive: bot.alive };
  };
});

// 1. 部位和伤害
for (const slot of ['rifle', 'pistol']) {
  await p.evaluate((s) => { game.weapon.equipNow(s); game.weapon.refreshHud(); }, slot);
  const dmg = await p.evaluate((s) => Game.Config.weapons[s].damage, slot);
  for (const part of ['body', 'leg']) {
    const r = await p.evaluate((pt) => shootPart(pt, pt === 'leg' ? 'lLeg' : 'spine'), part);
    check(r.got.length === 1 && r.got[0] === part && r.amount === dmg[part] && r.hp === r.hp0 - dmg[part], `${slot} 打${part === 'body' ? '身体' : '腿'}：${dmg[part]} 点`, r);
  }
}
// 爆头放最后（一枪死）
const head = await p.evaluate(() => { game.weapon.equipNow('rifle'); game.weapon.refreshHud(); return shootPart('head'); });
check(head.got[0] === 'head' && head.amount === 100 && !head.alive, '步枪爆头：100 点，一枪死', head);

// 2. 连发：枪口朝天打，不打到东西
const auto = await p.evaluate(() => {
  const w = game.weapon, pl = game.player, gun = w.guns.rifle;
  game.bots.stop();
  pl.position.set(0, 0, 21); pl.velocity.set(0, 0, 0); pl.yaw = 0; pl.pitch = 0.6;
  gun.ammo = gun.cfg.magSize; gun.reserve = 0; w.refreshHud();
  tick(0.5);
  const shots0 = game.hud.stats.shots, ammo0 = gun.ammo;
  press('Mouse0'); tick(1 / 60);
  const one = { bloom: +w.bloom.toFixed(4), recoil: +pl.recoilPitch.toFixed(4) };   // 一发之后（还没怎么恢复）
  hold('Mouse0'); tick(1); release('Mouse0');
  const r = { shots: game.hud.stats.shots - shots0, used: ammo0 - gun.ammo, one, perShot: gun.cfg.bloomPerShot, kick: gun.cfg.recoilPitch };
  tick(2);
  r.bloomAfter = +w.bloom.toFixed(4);
  r.recoilAfter = +pl.recoilPitch.toFixed(4);
  r.cfg = { fireInterval: gun.cfg.fireInterval, bloomMax: gun.cfg.bloomMax };
  return r;
});
const perSec = Math.round(1 / auto.cfg.fireInterval);
// 射速：开火冷却按帧扣，60 帧下 0.1 秒要 7 帧才到（浮点误差），实际约 514 发 / 分而不是 600（#184）。
// 修好之前这里按"不少于 8 发"查，并打印实测射速
console.log(`步枪实测射速约 ${Math.round(auto.shots / (1 + 1 / 60) * 60)} 发 / 分（配置 ${Math.round(60 / auto.cfg.fireInterval)}）`);
check(auto.shots >= perSec - 2 && auto.shots <= perSec + 2 && auto.used === auto.shots, `步枪按住 1 秒打 ${perSec} 发左右，子弹一发一扣`, auto);
check(Math.abs(auto.one.bloom - auto.perShot) < auto.perShot * 0.1 && auto.bloomAfter === 0, '开一枪散布加 bloomPerShot，停火后恢复', auto);
check(Math.abs(auto.one.recoil - auto.kick) < auto.kick * 0.2 && auto.recoilAfter < auto.kick * 0.2, '开一枪枪口上跳 recoilPitch，停火后回正', auto);

// 3. 手枪半自动
const semi = await p.evaluate(() => {
  const w = game.weapon, gun = w.guns.pistol;
  w.equipNow('pistol'); gun.ammo = gun.cfg.magSize; w.refreshHud();
  tick(0.5);
  const s0 = game.hud.stats.shots;
  hold('Mouse0'); press('Mouse0'); tick(1); release('Mouse0');
  const held = game.hud.stats.shots - s0;
  tick(0.3); press('Mouse0'); tick(0.3);
  return { held, again: game.hud.stats.shots - s0 - held };
});
check(semi.held === 1 && semi.again === 1, '手枪按住只打一发，再扣一下再打一发', semi);

// 4. AK 和 M4
const guns = await p.evaluate(() => {
  const L = Game.Config.loadout.rifle;
  const extra = (k) => Object.keys(L[k]).filter((f) => !['name', 'model', 'sound'].includes(f));
  return { ak: extra('ak'), m4: extra('m4') };
});
check(guns.ak.length === 0 && guns.m4.length === 0, 'AK 和 M4 的 loadout 只有名字、模型、枪声，数值都用 weapons.rifle', guns);

await done(g, kit);
