// 三角面统计：进对决后数场景里每类东西有多少三角面（按道具归类），再看几个机位一帧实际画多少、阴影占多少。
// 用法（在仓库根目录）：tools/run.sh node tools/tri-report.mjs（三角面是数出来的，和 GPU 无关，哪台都一样）
import { chromium } from 'playwright';
import { startServer, GL_ARGS } from './lib/game-page.mjs';

const { server, port } = await startServer();
const browser = await chromium.launch({ args: GL_ARGS });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(180000);
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.Game && Game.Main && Game.Main.ready);
await page.evaluate(() => Game.Main.load('duel'));
await page.waitForFunction(() => window.game && window.game.startMode);
await page.waitForLoadState('networkidle').catch(() => {});
const out = await page.evaluate(() => {
  game.startMode('duel'); game.ui.show(null); game.input.locked = false;
  const trisOf = (m) => {
    const g = m.geometry; if (!g || !g.attributes.position) return 0;
    const n = g.index ? g.index.count : g.attributes.position.count;
    return Math.floor(n / 3) * (m.isInstancedMesh ? m.count : 1);
  };
  const botRoots = new Set(game.bots.bots.map((b) => b.model.root));
  const groups = {};
  const add = (key, m) => {
    const g = (groups[key] = groups[key] || { tris: 0, meshes: 0, shadowTris: 0, hidden: 0, roots: new Set() });
    const t = trisOf(m);
    let vis = true; for (let p = m; p; p = p.parent) if (!p.visible) vis = false;
    if (!vis) { g.hidden += t; return; }
    g.tris += t; g.meshes++; if (m.castShadow) g.shadowTris += t;
  };
  const tally = (scene, prefix) => scene.traverse((m) => {
    if (!(m.isMesh || m.isPoints || m.isLine)) return;
    let key = null, root = null;
    for (let p = m; p; p = p.parent) {
      if (botRoots.has(p)) { key = 'NPC'; root = p; break; }
      if (p.userData && p.userData.prop) { key = '道具:' + p.userData.prop; root = p; break; }
    }
    if (!key) {
      let top = m; while (top.parent && top.parent !== scene) top = top.parent;
      key = prefix + (top.name || m.name || (m.geometry && m.geometry.type) || m.type) + (m.isMesh ? '' : '(' + m.type + ')');
      root = top;
    }
    add(key, m); groups[key].roots.add(root.uuid);
  });
  tally(game.scene, '场景:'); tally(game.weaponScene, '手上:');
  const table = Object.entries(groups).map(([k, g]) => ({ k, tris: g.tris, n: g.roots.size, meshes: g.meshes, shadowTris: g.shadowTris, hidden: g.hidden })).sort((a, b) => b.tris - a.tris);

  // 机位实测
  const W = game.world, pl = game.player, R = game.renderer, info = R.info;
  const spots = [['出生点朝中央', W.spawns[0].x, W.spawns[0].z, 0], ['中央平台旁', 3, 6, 0.8], ['北边朝南', 0, -20, Math.PI], ['东道朝西', 15, 0, Math.PI / 2]];
  const lights = []; game.scene.traverse((o) => { if (o.isLight && o.castShadow) lights.push(o); });
  const shot = (withBots, withShadow, world = true, weapon = true) => {
    for (const b of game.bots.bots) b.model.root.visible = withBots;
    for (const l of lights) l.castShadow = withShadow;
    const res = [];
    info.autoReset = false;
    for (const [name, x, z, yaw] of spots) {
      pl.position.set(x, 0, z); pl.yaw = yaw; pl.pitch = -0.05; pl.update(0, game.input);
      game.camera.updateMatrixWorld();
      info.reset(); R.clear();
      if (world) R.render(game.scene, game.camera);
      R.clearDepth();
      if (weapon) R.render(game.weaponScene, game.weaponCamera);
      res.push({ name, tris: info.render.triangles, calls: info.render.calls });
    }
    info.autoReset = true;
    for (const b of game.bots.bots) b.model.root.visible = true;
    for (const l of lights) l.castShadow = true;
    return res;
  };
  return { table, views: { 全部不含NPC: shot(false, true), 不含NPC无阴影: shot(false, false), 含NPC: shot(true, true), 只画手上: shot(false, true, false, true) }, bots: game.bots.bots.length, shadowLights: lights.length };
});
console.log(JSON.stringify(out, null, 1));
await browser.close(); server.close();
