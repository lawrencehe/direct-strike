// #259 的针对性测试：子弹打中墙、道具、地面的效果
//   1. 打地面 / 集装箱 / 沙袋墙：留一个弹孔（在 effects.holes 这一个 InstancedMesh 里，不新建网格），弹孔贴在打中的点、朝表面外侧；
//      冒一团尘土（Sprite）、溅几粒碎屑（共用的 Points）
//   1b. 道具（集装箱、沙袋墙）的子弹判定是看不见的代理方块：弹孔要落在模型真正的表面上
//   2. 连打 100 发：弹孔最多 holeMax 个，场景里弹孔还是一个物体（一次绘制）
//   3. 换一局弹孔清空
//   4. 地图上的材质按金属度分得对：沙袋、地面不是金属
// 用法（在仓库根目录）：node tools/tests/bullet-impact.mjs
// 截图在 tools/out/tests/bullet-impact/：<道具>-impact（打中瞬间的尘土、碎屑）、<道具>-holes（弹孔）、ground（地上的弹孔）
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick, done } from '../lib/test-kit.mjs';
const OUT = new URL('../out/tests/bullet-impact/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
const kit = checker(), { check } = kit;
const shot = async (name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}${name}.jpg`, type: 'jpeg', quality: 85 }); };
await installTick(p);
await p.evaluate(() => {
  Game.Config.spawnProtect.time = 0;
  game.ui.show(null);
  game.input.locked = false;
  game.startMode('duel');
  for (const b of game.bots.bots) { b.pos.set(60, 0, 60); b.updateBox(); b.update = () => false; }
  const w = game.weapon;
  w.unlimitedAmmo = true;
  w.equipNow('pistol'); w.refreshHud();
  window.impacts = [];
  const orig = game.effects.impact.bind(game.effects);
  game.effects.impact = (pt, n, d, c, metal) => { impacts.push({ pt: pt.clone(), n: n.clone(), metal }); return orig(pt, n, d, c, metal); };
  // 对准 (x, y, z) 开一枪，返回射线打中的东西
  window.fireAt = (x, y, z) => {
    aim(x, y, z); game.scene.updateMatrixWorld(true);
    w.bloom = 0; w.cooldown = 0; w.reloading = false;
    const gun = w.guns[w.current]; gun.ammo = gun.cfg.magSize;   // 不让它换弹
    press('Mouse0'); tick(1 / 60);
    return impacts[impacts.length - 1];
  };
  window.decalMeshes = () => { let n = 0; game.scene.traverse((o) => { if (o.userData.isDecal && o !== game.effects.holes) n++; }); return n; };
  window.place = (x, z, yaw, pitch = 0) => {
    const pl = game.player;
    pl.position.set(x, 0, z); pl.velocity.set(0, 0, 0); pl.yaw = yaw; pl.pitch = pitch;
    tick(0.5); game.scene.updateMatrixWorld(true);
  };
});

// 1. 打地面
let r = await p.evaluate(() => {
  place(0, 21, 0);
  game.effects.clear();
  const n0 = game.effects.items.length, d0 = decalMeshes();
  const pos = game.camera.position;
  const hit = fireAt(pos.x + 0.3, 0, pos.z - 3);
  const H = game.effects.holes, m = new THREE.Matrix4();
  H.getMatrixAt(0, m);
  const hp = new THREE.Vector3().setFromMatrixPosition(m);
  const z = new THREE.Vector3(0, 0, 1).transformDirection(m);
  return {
    hit: !!hit, holes: H.count, dist: hit ? +hp.distanceTo(hit.pt).toFixed(3) : null, up: +z.y.toFixed(3),
    puffs: game.effects.items.length - n0, chips: game.effects.chipAlive, newMeshes: decalMeshes() - d0,
  };
});
check(r.hit && r.holes === 1, '打地面：一个弹孔', r);
check(r.dist !== null && r.dist < 0.01 && r.up > 0.99, '弹孔贴在打中的点、朝上', r);
check(r.puffs >= 1 && r.chips > 0, '冒尘土、溅碎屑', r);
check(r.newMeshes === 0, '静止物体上的弹孔不新建网格', r);
await p.evaluate(() => { aim(game.camera.position.x, 0.2, game.camera.position.z - 3); tick(1); });
await shot('ground');

// 2. 打墙：集装箱侧面、沙袋墙各打一圈，截图（打中瞬间的尘土、碎屑；散了之后的弹孔）
await p.evaluate(() => {
  // 道具的子弹判定是看不见的代理方块，userData.visual 指向它的模型（#259）
  const propOf = (o) => (o.userData.visual ? o.userData.visual[0].userData.prop : '');
  // 站到某类道具（prop 名匹配 re）的一个侧面前 dist 米，正对着它；射线确认打得到的才算
  window.faceProp = (re, dist = 1.6) => {
    const meshes = game.weapon.shootables.filter((o) => re.test(propOf(o)));
    for (const m of meshes) {
      const box = new THREE.Box3().setFromObject(m), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = c.x + dx * (s.x / 2 + dist), z = c.z + dz * (s.z / 2 + dist);
        if (Math.abs(x) > 17 || Math.abs(z) > 25) continue;
        place(x, z, Math.atan2(dx, dz));
        const pos = game.camera.position, f = new THREE.Vector3(0, 0, -1).applyQuaternion(game.camera.quaternion);
        const tgt = pos.clone(); tgt.y = Math.min(pos.y, box.max.y - 0.4);
        // 偏开中心 0.4 米：集装箱门的两扇正好在中心对缝，射线会从缝里穿过去（只冒尘土、不留弹孔）
        const dir = new THREE.Vector3(c.x + dz * 0.4 - pos.x, tgt.y - pos.y, c.z + dx * 0.4 - pos.z).normalize();
        const h = new THREE.Raycaster(pos.clone(), dir, 0, dist + 1).intersectObjects(game.weapon.shootables, false)[0];
        if (h && re.test(propOf(h.object))) { aim(h.point.x, h.point.y, h.point.z); return { prop: propOf(h.object), point: h.point.clone(), f: dir, visual: h.object.userData.visual }; }
      }
    }
    return null;
  };
  window.ring = (spot) => {
    const side = new THREE.Vector3(-spot.f.z, 0, spot.f.x);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const t = spot.point.clone().addScaledVector(side, Math.cos(a) * 0.3);
      t.y += Math.sin(a) * 0.2;
      fireAt(t.x, t.y, t.z); tick(0.04);
    }
    aim(spot.point.x, spot.point.y, spot.point.z);
  };
});
for (const [name, re] of [['container', /container/i], ['sandbags', /sandbag/i]]) {
  r = await p.evaluate((src) => {
    game.effects.clear();
    const spot = faceProp(new RegExp(src, 'i'));
    if (!spot) return null;
    const n0 = impacts.length;
    fireAt(spot.point.x, spot.point.y, spot.point.z);
    const hit = impacts[n0];
    const m = new THREE.Matrix4(); game.effects.holes.getMatrixAt(0, m);
    const zAxis = new THREE.Vector3(0, 0, 1).transformDirection(m);
    // 弹孔在模型真正的表面上：从眼睛朝弹孔对模型打一条射线，第一个交点就是弹孔
    const hp = new THREE.Vector3().setFromMatrixPosition(m), eye = game.camera.position.clone();
    const vh = new THREE.Raycaster(eye, hp.clone().sub(eye).normalize()).intersectObjects(spot.visual, true)[0];
    const res = { onModel: vh ? +Math.abs(vh.distance - eye.distanceTo(hp)).toFixed(3) : null, prop: spot.prop, holes: game.effects.holes.count, metal: hit && hit.metal, facing: +(-zAxis.dot(spot.f)).toFixed(3), dist: hit && +new THREE.Vector3().setFromMatrixPosition(m).distanceTo(hit.pt).toFixed(3) };
    ring(spot);
    return res;
  }, re.source);
  check(r && r.holes === 1 && r.facing > 0.3 && r.dist < 0.01, `打${name}：弹孔贴在打中的点、朝开枪的这边`, r);
  check(r && r.onModel !== null && r.onModel < 0.02, `打${name}：弹孔在模型表面上，不悬在看不见的判定方块上`, r);
  await shot(`${name}-impact`);
  await p.evaluate(() => tick(1.2));
  await shot(`${name}-holes`);
}

// 3. 连打 100 发
r = await p.evaluate(() => {
  const pos = game.camera.position, f = new THREE.Vector3(0, 0, -1).applyQuaternion(game.camera.quaternion);
  const side = new THREE.Vector3(-f.z, 0, f.x);
  for (let i = 0; i < 100; i++) {
    const t = pos.clone().addScaledVector(f, 1.6); t.y -= 0.3;
    t.addScaledVector(side, (Math.random() - 0.5) * 0.8); t.y -= Math.random() * 0.5;   // 只往下打：墙顶上是铁丝网（镂空，不留弹孔）
    fireAt(t.x, t.y, t.z);
  }
  let holeObjs = 0; game.scene.traverse((o) => { if (o === game.effects.holes) holeObjs++; });
  return { count: game.effects.holes.count, max: Game.Config.impactFx.holeMax, holeObjs, meshes: decalMeshes(), chipCap: game.effects.chipCap, chips: game.effects.chipAlive };
});
check(r.count === r.max && r.holeObjs === 1 && r.meshes === 0, '连打 100 发：弹孔封顶，还是一个物体', r);

// 4. 换一局清空
r = await p.evaluate(() => { game.startMode('duel'); return game.effects.holes.count; });
check(r === 0, '换一局弹孔清空', r);

// 5. 材质分类：列出地图上被当成金属的材质，沙袋、地面不能算金属
r = await p.evaluate(() => {
  const metal = new Set(), not = new Set();
  for (const o of game.weapon.shootables) {
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const name = mats[0].name || o.userData.prop || o.name || o.type;
    const info = Game.Effects.surfaceInfo(mats[0]);
    (info.metal > Game.Config.impactFx.metalness ? metal : not).add(name);
  }
  return { metal: [...metal], not: [...not].slice(0, 40) };
});
console.log('金属:', JSON.stringify(r.metal));
console.log('非金属:', JSON.stringify(r.not));
check(!r.metal.some((n) => /sand|ground|yard|bag/i.test(n)), '沙袋、地面不算金属', r.metal);

await done(g, kit);
