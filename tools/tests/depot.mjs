// #377 仓储站：实际走楼梯、爬梯、掉落，检查坑沿到出生点的视线。截图用于地图卡片。
import { mkdirSync } from 'node:fs';
import { openGame, OUT } from '../lib/game-page.mjs';
import { installTick, checker } from '../lib/test-kit.mjs';
const dir = OUT + '/tests/';
mkdirSync(dir, { recursive: true });
const kit = checker(), { check } = kit;
const g = await openGame({ width: 960, height: 540, cold: true });
const p = g.page;
await Promise.all([p.waitForNavigation({ waitUntil: 'commit' }), p.click('#map-pick button[data-key="depot"]')]);
await p.waitForFunction(() => window.Game?.Main?.ready || window.gameError);
check(await p.evaluate(() => Game.Config.map === 'depot' && document.querySelector('#map-name').textContent.includes('仓储站')), '首页选择仓储站');
await p.evaluate(() => Game.Main.load('duel').then(g => g.ui.goHome()));
await installTick(p);
const result = await p.evaluate(() => {
  game.ui.show(null);
  game.input.locked = false;
  game.startMode('squad');
  const teams = [game.player.position.z, ...game.bots.bots.map(b => b.pos.z)];
  game.startMode('range');
  document.getElementById('hud').style.display = 'none';
  const pl = game.player;
  const walk = (x, y, z, yaw, done) => {
    pl.position.set(x, y, z);
    pl.velocity.set(0, 0, 0);
    Object.assign(pl, { yaw, pitch: 0, onGround: true, onLadder: false, ladder: null, ladderCool: 0, fallTop: y, landSlow: 0, health: 100 });
    hold('KeyW');
    for (let i = 0; i < 300 && !done(pl.position); i++) tick(1 / 60);
    game.input.down.clear();
    return pl.position.toArray();
  };
  const up = q => q.y >= 2.99 && pl.onGround;
  const ascent = walk(-27, 0, 0, -Math.PI / 2, q => q.x >= -16 && up(q));
  const descent = walk(-16, 3, 0, Math.PI / 2, q => q.x <= -24 && q.y < .01 && pl.onGround);
  const stairs = [];
  const holes = [], doors = [], views = [], exposed = new Set();
  for (const s of [-1, 1]) {
    stairs.push(walk(-16, 3, 0, s > 0 ? Math.PI : 0, q => Math.abs(q.z) >= 4));
    stairs.push(walk(-28, 0, s * 12.8, -Math.PI / 2, up));
    doors.push(walk(-22.2, 3, s * 12.8, s > 0 ? 0 : Math.PI, q => Math.abs(q.z) < 11));
    holes.push(walk(-18.5, 3, s * 10, -Math.PI / 2, q => q.y < .01));
    let count = 0;
    for (let x = -27; x <= -14.75; x += .5) for (let z = .25; z <= 11.25; z += .5) {
      if (z > 7.6 && x > (z > 9.2 || z < 8 ? -17.8 : -16.6)) continue;
      const eye = new THREE.Vector3(x, 4.6, s * z);
      const sees = (a, b, c) => game.bots.hasLineOfSight(eye, new THREE.Vector3(a, b, c));
      if (sees(0, 3, s * 2)) count++;
      for (const o of game.world.map.entities) {
        if (o.type === 'spawn' && Math.abs(o.z) > 18 && sees(o.x, 1.6, o.z)) exposed.add(o.id + '@' + x + ',' + s*z);
      }
    }
    views.push(count);
  }
  const ladder = walk(-28.5, 0, 0, -Math.PI / 2, q => q.x > -27 && up(q));
  let loaded = false;
  game.scene.traverse(o => { if (o.userData.prop === 'depotBuilding') loaded = true; });
  return { teams, loaded, ascent, descent, stairs, doors, holes, ladder, views, exposed: [...exposed].slice(0,12), assault: !!game.world.assault };
});
check(result.teams.filter(z => z > 18).length === 2 && result.teams.filter(z => z < -18).length === 2, '小队开局南北各两人', result.teams);
check(result.loaded && !result.assault, '灰盒加载成功，使用普通南北对战规则');
check(result.ascent[0] >= -16 && result.ascent[1] >= 2.99, '从西门向东登上二楼平台', result.ascent);
check(result.descent[0] <= -24 && result.descent[1] < .01, '从东侧平台向西下到一楼', result.descent);
check(result.stairs.every((q, i) => Math.abs(q[1] - 3) < .01 && (i % 2 || Math.abs(q[2]) >= 4)), '内梯平台南北可通行，两座外梯都能上楼', result.stairs);
check(result.doors.every(q => Math.abs(q[2]) < 11 && q[1] > 2.99), '外梯平台能进二楼');
check(result.ladder[0] > -27 && result.ladder[1] > 2.99, '西侧高梯能翻进二楼');
check(result.holes.every(q => q[1] < .01), '两处坑沿都能掉回一楼');
check(!result.exposed.length && result.views.every(Boolean), '二楼能看到平台两翼，南北出生点都不暴露', [result.views, result.exposed]);
const shot = async (name, cam, look, type = 'jpeg') => {
  await p.evaluate(([c, l]) => {
    const pl = game.player;
    pl.alive = true;
    pl.position.set(c[0], c[1] - 1.6, c[2]); pl.velocity.set(0, 0, 0);
    pl.yaw = Math.atan2(-(l[0] - c[0]), -(l[2] - c[2]));
    pl.pitch = Math.atan2(l[1] - c[1], Math.hypot(l[0] - c[0], l[2] - c[2]));
    pl.update(0, game.input); game.camera.updateMatrixWorld();
    pl.alive = false;   // 不画手里的枪
  }, [cam, look]);
  await p.waitForTimeout(1500);
  await p.screenshot(type === 'png' ? { path: dir + 'depot-' + name + '.png', type } : { path: dir + 'depot-' + name + '.jpg', type, quality: 85 });
};
await shot('preview', [1, 9, 12], [-19, 2.5, 0], 'png');
await shot('stairs', [-26, 1.6, 0], [-19, 2.3, 0]);
await shot('hall', [-15, 1.6, -8], [-21, 1.6, 1]);
await shot('view', [-18.3, 4.6, 11], [0, 2, 2]);
check(!g.problems.length, '浏览器无报错', g.problems);
await g.close();
process.exit(kit.fails() ? 1 : 0);
