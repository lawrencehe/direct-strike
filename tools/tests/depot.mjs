// #377 仓储站：实际走楼梯、掉落，检查坑沿到出生点的视线。截图用于地图卡片。
import { mkdirSync } from 'node:fs';
import { openGame, OUT } from '../lib/game-page.mjs';
import { installTick, checker } from '../lib/test-kit.mjs';
const dir = OUT + '/tests/';
mkdirSync(dir, { recursive: true });
const kit = checker(), { check } = kit;
const g = await openGame({ width: 960, height: 540, cold: true });
const p = g.page;
await p.click('#mode-list [data-mode="duel"]');   // 默认的关卡模式里地图由关卡定、不显示选地图（#397），先切到对决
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
  const east = walk(5, 0, 0, Math.PI / 2, q => q.x < 1.5);
  const west = walk(-5, 0, 0, -Math.PI / 2, q => q.x > -3.2 || q.y > .01);
  const covered = [-1.7, 0, 1.7].every(z => {
    const sees = y => game.bots.hasLineOfSight(new THREE.Vector3(-7, y, z), new THREE.Vector3(0, y, z));
    return !sees(2.4) && sees(3);
  });
  const up = q => q.y >= 2.99 && pl.onGround;
  const ascent = walk(-27, 0, 0, -Math.PI / 2, q => q.x >= -19.2 && up(q));
  const descent = walk(-19.2, 3, 0, Math.PI / 2, q => q.x <= -25 && q.y < .01 && pl.onGround);
  const stairs = [];
  const fill = walk(-19.2, 3, 0, -Math.PI / 2, q => q.x > -15 || q.y < 2.99);
  const flanks = [], doors = [], edges = [], views = [], exposed = new Set();
  for (const s of [-1, 1]) {
    stairs.push(walk(-19.2, 3, 0, s > 0 ? Math.PI : 0, q => Math.abs(q.z) >= 4));
    stairs.push(walk(-28, 0, s * 12.8, -Math.PI / 2, up));
    doors.push(walk(-22.2, 3, s * 12.8, s > 0 ? 0 : Math.PI, q => Math.abs(q.z) < 11));
    const edge = walk(-18.5, 3, s * 10, -Math.PI / 2, q => q.x > -15 || q.y < 2.99);
    edges.push(edge);
    flanks.push(walk(-18.5, 3, s * 2, -Math.PI / 2, q => q.x > -15 || q.y < 2.99));
    let count = 0;
    for (let x = -27; x <= -14.75; x += .5) for (let z = .25; z <= 11.25; z += .5) {
      const eye = new THREE.Vector3(x, 4.6, s * z);
      const sees = (a, b, c) => game.bots.hasLineOfSight(eye, new THREE.Vector3(a, b, c));
      if (sees(0, 3, s * 2)) count++;
      for (const o of game.world.map.entities) {
        if (o.type === 'spawn' && Math.abs(o.z) > 18 && sees(o.x, 1.6, o.z)) exposed.add(o.id + '@' + x + ',' + s*z);
      }
    }
    views.push(count);
  }
  const objects = game.world.map.layout.objects;
  const ladder = objects.some(o => o.type === 'ladder' && o.x === -28);
  const ends = objects.filter(o => ['X143', 'X198'].includes(o.id)).map(o => o.size[1] - 3);
  let loaded = false;
  // 楼梯的踢面（#393）：三座楼梯每一级的立面都画出来了——从踢面前 5 厘米往里打一条线，要马上打到模型（建模脚本删"看不见的面"时误删过 2 米以上的几级）
  const building = [];
  game.scene.traverse(o => { if (o.userData.prop === 'depotBuilding') building.push(o); });
  game.scene.updateMatrixWorld(true);
  const steps = objects.filter(o => o.model === 'depotBuilding' && o.material === 'concreteDark' && o.size && o.size[0] === 0.3 && o.pos[1] === 0);
  steps.push(...objects.filter(o => ['X141', 'X196'].includes(o.id)).map(o => ({ id: o.id, pos: [o.pos[0] - 0.65, 0, o.pos[2]], size: [0.3, 3] })));      // 外梯顶上的平台：朝楼梯的那个立面
  const rc = new THREE.Raycaster(), risers = [];
  for (const o of steps) for (const dz of [-0.6, 0, 0.6]) {
    rc.set(new THREE.Vector3(o.pos[0] - 0.15 - 0.05, o.size[1] - 0.1, o.pos[2] + dz), new THREE.Vector3(1, 0, 0));
    const hit = rc.intersectObjects(building, true)[0];
    if (!hit || hit.distance > 0.06) risers.push([o.id, dz, hit ? +hit.distance.toFixed(2) : null]);
  }
  // 西楼的模型（#389）：配置里点名的 depot_ 材质都在模型里——墙、楼板、砖是平铺的底 + 顶点色，污渍相乘，贴片不写深度、不投影子；碰撞方块看不见
  const G = Game.Config.graphics, mats = new Map(), mine = (n) => n.startsWith('depot_');
  game.scene.traverse(o => { if (o.userData.prop === 'depotBuilding') { loaded = true; o.traverse(m => { if (m.isMesh) mats.set(m.material.name, { mat: m.material, vcol: !!m.geometry.attributes.color, shadow: m.castShadow }); }); } });
  const art = {
    tiled: Object.keys(G.tiled.materials).filter(mine).map(n => [n, mats.has(n) && !!mats.get(n).mat.userData.tiled && mats.get(n).vcol && !mats.get(n).mat.map]),
    stains: G.stainMaterials.filter(mine).map(n => [n, mats.has(n) && !!mats.get(n).mat.userData.stain && !mats.get(n).shadow]),
    marks: Object.keys(G.decals.materials).filter(mine).map(n => [n, mats.has(n) && !!mats.get(n).mat.userData.decal && !mats.get(n).mat.depthWrite && !mats.get(n).shadow]),
    labels: Object.keys(G.labelMaterials).filter(mine).map(n => [n, mats.has(n) && !!mats.get(n).mat.userData.label]),
    visibleBox: game.scene.children.filter(o => o.isMesh && o.geometry.type === 'BoxGeometry' && o.material.visible !== false && o.position.x > -28.1 && o.position.x < -13.9 && Math.abs(o.position.z) < 13.9 && o.position.y > 0.5).map(o => [o.name, o.material.name, ...o.position.toArray().map(v => +v.toFixed(1))]),
  };
  return { teams, loaded, art, steps: steps.length, risers, east, west, covered, ascent, descent, stairs, doors, edges, flanks, fill, ends, ladder, views, exposed: [...exposed].slice(0,12), assault: !!game.world.assault };
});
check(result.teams.filter(z => z > 18).length === 2 && result.teams.filter(z => z < -18).length === 2, '小队开局南北各两人', result.teams);
check(result.loaded && !result.assault, '西楼模型加载成功，使用普通南北对战规则');
const art = result.art;
check(art.tiled.length >= 4 && art.tiled.every(t => t[1]), '西楼的墙、楼板、砖是平铺的底 + 顶点色（#389）', art.tiled);
check(art.stains.length && art.stains.every(t => t[1]) && art.marks.length >= 4 && art.marks.every(t => t[1]) && art.labels.length && art.labels.every(t => t[1]), '西楼的污渍相乘、不投影子，贴片不写深度，模板字用配置里的漆色', art);
check(result.steps === 44 && !result.risers.length, '三座楼梯每一级的踢面都在（#393）', [result.steps, result.risers.slice(0, 8)]);
check(art.visibleBox.length === 0, '西楼的方块只管碰撞，不画出来', art.visibleBox.slice(0, 6));
check(result.east[0] < 1.5 && Math.abs(result.east[1] - 1.4) < .01, '东梯能走上中央平台', result.east);
check(result.west[0] > -3.2 && result.west[1] < .01, '西侧平地直抵台基，无残留台阶', result.west);
check(result.covered, '平台西沿弹药箱挡住蹲姿视线，站立可对射');
check(result.ascent[0] >= -19.2 && result.ascent[1] >= 2.99, '从西门向东登上二楼平台', result.ascent);
check(result.descent[0] <= -25 && result.descent[1] < .01, '从东侧平台向西下到一楼', result.descent);
check(result.stairs.every((q, i) => Math.abs(q[1] - 3) < .01 && (i % 2 || Math.abs(q[2]) >= 4)), '内梯平台南北可通行，两座外梯都能上楼', result.stairs);
check(result.doors.every(q => Math.abs(q[2]) < 11 && q[1] > 2.99), '外梯平台能进二楼');
check(result.edges.every(q => q[0] > -15 && q[1] > 2.99), '旧窗口下方楼板完整', result.edges);
check(!result.ladder, '西侧无直梯');
check(result.flanks.every(q => q[0] > -15 && q[1] > 2.99), '破口两侧可直接走到东墙', result.flanks);
check(result.ends.length === 2 && result.ends.every(h => Math.abs(h - 1.4) < .01), '外梯端板与肩膀齐平');
check(result.fill[0] > -15 && result.fill[1] > 2.99, '破口里面的楼板补上了：从内梯出口一直走到破口下沿的残墙前，不掉下去（#394）', result.fill);
check(!result.exposed.length && result.views.every(n => n > 4), '二楼看中路的站位增加，南北出生点不暴露', [result.views, result.exposed]);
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
await shot('platform', [-8, 3.6, 3.8], [0, 1.65, 0]);
await shot('east', [-6, 5.5, 2], [-14, 4, 0]);
await shot('breach', [-21, 5.1, .4], [-14, 3.6, 0]);
await shot('view', [-17.65, 4.6, 0], [0, 3, 0]);
await shot('outer-stairs', [-22.2, 4.6, 12.9], [0, 2, 11]);
// 西楼的表面（#389）：正面、北头、南外梯、后巷、一楼大厅、二楼
await shot('front', [-3, 1.7, -5], [-14, 3.2, -1]);
await shot('north', [-10, 1.7, -21], [-20, 3, -12]);
await shot('south-stairs', [-30, 1.9, 19], [-23, 2.2, 13]);
await shot('alley', [-31.3, 1.7, 9], [-28, 2.6, 0]);
await shot('lobby', [-15.2, 1.6, 0.6], [-21, 1.5, 5]);
await shot('upper', [-25, 4.6, -8], [-15, 4.4, 0]);
check(!g.problems.length, '浏览器无报错', g.problems);
await g.close();
process.exit(kit.fails() ? 1 : 0);
