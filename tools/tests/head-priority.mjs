// #326 的回归测试：子弹只要穿过头部判定盒就算爆头
//   判定盒是挂在骨头上的方块，NPC 举枪时上身前倾，从背后看躯干 / 手臂的盒子挡在头的盒子前面一截。
//   1. 玩家站在 NPC 背后 8 米，平射一片射线：每条穿过头部判定盒的都算头（Ballistics.trace），其中确实有被别的盒子挡在前面的
//   2. 没穿过头部判定盒的还是按原来的部位算（打躯干是身体）
//   3. 真的开一枪：瞄被挡住的那一点，伤害是爆头的 100
//   4. NPC 打 NPC 用的 Ballistics.preferHead：同一条射线的交点里有头就取头
// 两种带 Mixamo 骨架的形象（乌克兰士兵、特种兵）各测一遍，遮挡只在它们身上出现。
// 用法（在仓库根目录）：node tools/tests/head-priority.mjs
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick, done } from '../lib/test-kit.mjs';

const g = await openGame({ width: 960, height: 540 });
const p = g.page;
const kit = checker(), { check } = kit;
await installTick(p);
await p.evaluate(async () => {
  await Promise.all(Game.Character.paths().map((path) => Game.Character.load(path)));
  Game.Config.spawnProtect.time = 0;
  game.ui.show(null);
  game.input.locked = false;
  window.hits = [];
  // 开一局对决，直到 NPC 是带名为 mesh 的网格的形象；NPC 站在南北中路、背对玩家、举枪瞄着前方，玩家在它身后 8 米
  window.setup = (mesh) => {
    let has = false;
    for (let i = 0; i < 60 && !has; i++) {
      game.startMode('duel');
      game.bots.bots[0].model.root.traverse((o) => { if (o.name === mesh) has = true; });
    }
    if (!has) return false;
    window.bot = game.bots.bots[0];
    bot.update = () => false;
    const w = game.weapon;
    w.hasRifle = true; w.equipNow('rifle'); w.refreshHud();
    w.currentSpread = () => 0;   // 测判定，不要散布
    const pl = game.player, m = bot.model;
    pl.position.set(0, 0, 21); pl.velocity.set(0, 0, 0); pl.yaw = 0; pl.pitch = 0;
    bot.pos.set(0, 0, 13); bot.health = Game.Config.bots.health;
    bot.yaw = 0; bot.updateBox(); bot.syncModel(0);   // yaw = 0 面朝 -z（和玩家一样），正好背对玩家
    for (let i = 0; i < 45; i++) {
      m.setStance(0, false, 0); m.setMotion(0, 0, bot.yaw, 1 / 60);
      m.aimAt(new THREE.Vector3(0, 1.5, 1)); m.update(1 / 60);
    }
    tick(0.6);   // 切枪做完（NPC 的 update 换掉了，姿势不变）
    game.scene.updateMatrixWorld(true);
    const td = bot.takeDamage.bind(bot);
    hits.length = 0;
    bot.takeDamage = (amount, hit) => { hits.push({ amount, part: hit.part }); return td(amount, hit); };
    return true;
  };
  // 从镜头的位置朝头部判定盒周围平射一片射线
  window.scan = () => {
    const m = bot.model, cam = game.camera.position.clone();
    const head = m.hitMeshes.find((h) => h.userData.part === 'head');
    const hc = head.getWorldPosition(new THREE.Vector3());
    const ray = new THREE.Raycaster(); ray.far = 30;
    const dir = new THREE.Vector3(0, 0, -1), o = new THREE.Vector3();
    const out = { through: 0, counted: 0, hidden: 0, wrong: 0, bodyOnly: 0, bodyOk: 0, sample: null, helper: 0 };
    for (let x = -0.3; x <= 0.3001; x += 0.02) for (let y = -0.6; y <= 0.3001; y += 0.02) {
      o.set(hc.x + x, hc.y + y, cam.z);
      ray.set(o, dir);
      const raw = ray.intersectObjects(m.hitMeshes, false);
      if (!raw.length) continue;
      const shot = Game.Ballistics.trace(o, dir, game.weapon.shootables, 1, 30);
      const part = shot.stop && shot.stop.object.userData.bot === bot ? shot.stop.object.userData.part : null;
      if (raw.some((h) => h.object.userData.part === 'head')) {
        out.through++;
        if (part === 'head') out.counted++;
        if (raw[0].object.userData.part !== 'head') {
          out.hidden++;
          if (Game.Ballistics.preferHead(raw).object.userData.part === 'head') out.helper++;
          if (!out.sample) out.sample = [o.x, o.y, hc.z];
        }
      } else {
        out.bodyOnly++;
        if (part === raw[0].object.userData.part) out.bodyOk++;
        if (part === 'head') out.wrong++;
      }
    }
    return out;
  };
});

for (const [name, mesh] of [['乌克兰士兵', 'Hats'], ['特种兵', 'vanguard_visor']]) {
  console.log('--- ' + name);
  const found = await p.evaluate((mesh) => setup(mesh), mesh);
  check(found, name + '：找到这个形象');
  if (!found) continue;
  const r = await p.evaluate(() => scan());
  check(r.hidden > 0, '从背后看，头部判定盒有一截被别的盒子挡在前面', { 穿过头的射线: r.through, 被挡住的: r.hidden });
  check(r.through > 0 && r.counted === r.through, '穿过头部判定盒的射线全部算头', { 穿过: r.through, 算头: r.counted });
  check(r.helper === r.hidden, 'preferHead（NPC 打 NPC 也用它）：交点里有头就取头', { 被挡住的: r.hidden, 取到头: r.helper });
  check(r.bodyOnly > 0 && r.bodyOk === r.bodyOnly && r.wrong === 0, '没穿过头部判定盒的按原来的部位算', { 射线: r.bodyOnly, 部位对: r.bodyOk, 误算成头: r.wrong });
  if (!r.sample) continue;
  const shot = await p.evaluate((s) => {
    const cam = game.camera.position;
    aim(s[0], s[1], s[2]);
    // 镜头和这一点不一定同高，这条线不是平射：先看它是不是也被挡住，不是就跳过（平射的检查已经覆盖）
    const dir = new THREE.Vector3(s[0], s[1], s[2]).sub(cam).normalize();
    const ray = new THREE.Raycaster(cam.clone(), dir); ray.far = 30;
    const raw = ray.intersectObjects(bot.model.hitMeshes, false).map((h) => h.object.userData.part);
    hits.length = 0;
    press('Mouse0'); tick(0.1);
    return { raw, hits: hits.slice(), dmg: Game.Config.weapons.rifle.damage.head };
  }, r.sample);
  if (shot.raw.includes('head') && shot.raw[0] !== 'head') {
    check(shot.hits.length === 1 && shot.hits[0].part === 'head' && shot.hits[0].amount === shot.dmg, '真的开一枪打被挡住的那一点：算爆头、伤害 ' + shot.dmg, shot);
  } else {
    console.log('SKIP 从镜头的高度打过去这一点没有被挡住（平射的检查已经覆盖）', JSON.stringify(shot.raw));
  }
}

await done(g, kit);
