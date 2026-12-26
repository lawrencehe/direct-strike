// 贴片分层的针对性测试（#313、#358）：模型表面上的东西分三层——模型面、静态贴片（污渍 → 漆 → 破损）、开枪打出来的弹孔。
// 贴片不写深度，只和模型面比一次深度；贴片之间谁盖住谁靠画的先后（js/world.js 的"贴片怎么画"，配置在 graphics.decals）。
// 查四样：
// 1. 规矩：配置里登记的贴片材质在场景里都找得到，都是"不写深度、进半透明那一批、同一个深度偏移、不投影子"，renderOrder 等于它那一层的；
//    层的顺序 污渍 < 漆 < 破损 < 弹孔 < 0（特效）；场景里名字像贴片的材质都登记了；卡车的弹孔贴片从 truck_glass 里拆出来了、玻璃照常写深度
// 2. 同一个物体里叠着的贴片：三角面按离墙远近排好了（远的后画）
// 3. 弹孔：朝污渍、破损贴片开枪，弹孔照样留下（落在贴片底下的模型面上、画在贴片后面）
// 4. 画面：中央平台四面、几个距离、正看斜看，标记贴片（模板字、漆带、弹坑）盖住的像素有没有污渍都一样（污渍不会盖到字上面）
// 截图：tools/out/tests/decal-layers/（第 4 项差得最多的机位，有污渍 / 没污渍各一张）
// 用法（在仓库根目录）：node tools/tests/decal-layers.mjs
import fs from 'node:fs';
import path from 'node:path';
import { openGame, OUT } from '../lib/game-page.mjs';
import { checker, done } from '../lib/test-kit.mjs';

const dir = path.join(OUT, 'tests/decal-layers');
fs.mkdirSync(dir, { recursive: true });
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
const kit = checker(), { check } = kit;

await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = false; for (const b of game.bots.bots) { b.pos.set(-15, 0, 22); b.update = () => false; } });
await p.waitForTimeout(1500);

// ---- 1、2. 规矩 ----
const L = await p.evaluate(() => {
  const D = Game.Config.graphics.decals, found = {};
  const all = new Set();
  game.scene.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.name) return;
    const m = o.material, n = m.name;
    all.add(n);
    if (!D.materials[n]) return;
    const f = found[n] || (found[n] = { layer: D.materials[n], ok: true, why: [], sorted: true, tris: 0 });
    const bad = (cond, why) => { if (cond) { f.ok = false; if (!f.why.includes(why)) f.why.push(why); } };
    bad(m.userData.decal !== D.materials[n], '没按贴片处理');
    bad(m.depthWrite, '写深度'); bad(!m.transparent, '不在半透明那一批');
    bad(!m.polygonOffset || m.polygonOffsetFactor !== D.offset || m.polygonOffsetUnits !== D.offset, '深度偏移不对');
    bad(o.renderOrder !== D.order[D.materials[n]], 'renderOrder 不是这一层的');
    bad(o.castShadow, '投影子'); bad(m.stencilWrite, '还在用模板缓冲');
    // 三角面的顺序：朝向相同的一组里，沿法线的位置不往回走
    const geo = o.geometry, pos = geo.attributes.position, idx = geo.index;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3();
    let key0 = null, d0 = -Infinity;
    for (let t = 0; idx && t < idx.count; t += 3) {
      a.fromBufferAttribute(pos, idx.getX(t)); b.fromBufferAttribute(pos, idx.getX(t + 1)); c.fromBufferAttribute(pos, idx.getX(t + 2));
      nn.subVectors(b, a).cross(c.sub(a)).normalize();
      const key = Math.round(nn.x * 10) * 441 + Math.round(nn.y * 10) * 21 + Math.round(nn.z * 10), d = a.dot(nn);
      if (key === key0 && d < d0 - 1e-7) f.sorted = false;
      key0 = key; d0 = d; f.tris++;
    }
  });
  const here = Object.keys(D.materials).filter((n) => !/^(outpost|depot)_/.test(n));   // outpost_、depot_ 开头的是哨所、仓储站自己的模型，由 tools/tests/outpost.mjs、depot.mjs 查
  return {
    order: D.order, found, missing: here.filter((n) => !found[n]),
    holes: [game.effects.holes.renderOrder, game.effects.holeMat.depthWrite, game.effects.holeMat.polygonOffsetFactor],
    glass: (() => { let g = null; game.scene.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'truck_glass' && o.geometry.index) g = [o.geometry.index.count / 3, o.material.depthWrite, !!o.material.userData.decal]; }); return g; })(),
    unlisted: [...all].filter((n) => /decal|spray|stain|patch|label|number|salt/.test(n) && !D.materials[n]),
  };
});
const O = L.order;
check(O.stain < O.paint && O.paint < O.damage && O.damage < O.hole && O.hole < 0, '层的顺序：污渍 < 漆 < 破损 < 弹孔 < 0（烟、血雾这些特效从 0 起）', O);
check(L.missing.length === 0, '配置里登记的贴片材质在场景里都找得到', L.missing);
const wrong = Object.entries(L.found).filter(([, f]) => !f.ok).map(([n, f]) => [n, f.why]);
check(Object.keys(L.found).length >= 8 && wrong.length === 0, '贴片都不写深度、进半透明那一批、同一个深度偏移、renderOrder 是自己那一层的、不投影子', wrong.length ? wrong : Object.keys(L.found));
check(L.unlisted.length === 0, '场景里名字像贴片的材质都登记在 graphics.decals.materials 里', L.unlisted);
check(L.found.truck_decal && L.found.truck_decal.tris >= 20 && L.glass && L.glass[0] >= 20 && L.glass[1] && !L.glass[2], '卡车的弹孔贴片从 truck_glass 里拆成了 truck_decal；玻璃是实物、照常写深度', [L.found.truck_decal && L.found.truck_decal.tris, L.glass]);
const unsorted = Object.entries(L.found).filter(([, f]) => !f.sorted).map(([n]) => n);
check(unsorted.length === 0, '同一个物体里的贴片三角面按离墙远近排好（远的后画）', unsorted);
check(L.holes[0] === O.hole && L.holes[1] === false && L.holes[2] < 0, '弹孔排在静态贴片后面画、不写深度', L.holes);

// ---- 3. 朝贴片开枪照样留弹孔 ----
const S = await p.evaluate(() => {
  const out = {};
  const ray = new THREE.Raycaster();
  for (const name of ['platform_stain', 'platform_decal', 'brick_wall_decal']) {
    let mesh = null;
    game.scene.traverse((o) => { if (!mesh && o.isMesh && o.material && o.material.name === name) mesh = o; });
    if (!mesh) { out[name] = '没找到'; continue; }
    mesh.updateWorldMatrix(true, false);
    const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let done = null;
    // 挑一个竖着的面（墙上的贴片），从它正前方 2 米朝它开一枪
    for (let t = 0; t < idx.count && !done; t += 3) {
      a.fromBufferAttribute(pos, idx.getX(t)).applyMatrix4(mesh.matrixWorld); b.fromBufferAttribute(pos, idx.getX(t + 1)).applyMatrix4(mesh.matrixWorld); c.fromBufferAttribute(pos, idx.getX(t + 2)).applyMatrix4(mesh.matrixWorld);
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
      if (Math.abs(n.y) > 0.3) continue;
      const mid = new THREE.Vector3().add(a).add(b).add(c).multiplyScalar(1 / 3);
      for (const s of [1, -1]) {
        const dirv = n.clone().multiplyScalar(-s), from = mid.clone().addScaledVector(n, 2 * s);
        ray.set(from, dirv); ray.near = 0; ray.far = 4;
        const hit = ray.intersectObjects(game.world.shootables, false)[0];
        if (!hit || Math.abs(hit.distance - 2) > 0.3) continue;
        const before = game.effects.holes.count;
        game.weapon.addDecal(hit, dirv, ray.ray);
        done = { added: game.effects.holes.count - before, dist: +hit.distance.toFixed(3) };
        break;
      }
    }
    out[name] = done || '没有打得到的面';
  }
  return out;
});
for (const [n, v] of Object.entries(S)) check(v && v.added === 1, '朝 ' + n + ' 开枪：弹孔留下了', v);

// ---- 4. 画出来比像素：标记不被污渍盖住 ----
const r = await p.evaluate(() => {
  const stains = [], marks = [];
  game.scene.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    if (o.material.name === 'platform_stain') stains.push(o);
    if (o.material.name === 'platform_decal') marks.push(o);
  });
  const out = { stains: stains.length, marks: marks.length, views: [] };
  if (!stains.length || !marks.length) return out;
  const R = game.renderer, gl = R.getContext();
  const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
  const cam = game.camera.clone();
  cam.aspect = W / H;
  const shot = (showStain, showMark) => {
    for (const s of stains) s.visible = showStain;
    for (const m of marks) m.visible = showMark;
    R.clear(); R.render(game.scene, cam);
    const px = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  };
  const lum = (px, i) => 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2];
  const place = (tx, ty, tz, nx, nz, d, yaw, fov) => {
    const a = Math.atan2(nx, nz) + yaw;
    cam.position.set(tx + Math.sin(a) * d, 1.7, tz + Math.cos(a) * d);
    cam.fov = fov;
    cam.lookAt(tx, ty, tz);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  };
  // 标记贴片的像素（A 不画污渍 和 C 都不画 亮度差 40 以上，而且上下左右也是，去掉边上半透明的一圈）上，B 全画 和 A 差 12 以上的有几个
  const covered = (A, B, C) => {
    const isMark = new Uint8Array(W * H);
    for (let k = 0; k < W * H; k++) isMark[k] = Math.abs(lum(A, k * 4) - lum(C, k * 4)) > 40 ? 1 : 0;
    let n = 0, bad = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const k = y * W + x;
      if (!(isMark[k] && isMark[k - 1] && isMark[k + 1] && isMark[k - W] && isMark[k + W])) continue;
      n++;
      if (Math.abs(lum(A, k * 4) - lum(B, k * 4)) > 12) bad++;
    }
    return { n, bad };
  };
  const box = new THREE.Box3();
  for (const m of marks) box.expandByObject(m);
  const c = box.getCenter(new THREE.Vector3());
  let worst = null;
  const faces = [['+z', 0, 1, (box.max.z - box.min.z) / 2, 24], ['-z', 0, -1, (box.max.z - box.min.z) / 2, 24],
    ['+x', 1, 0, (box.max.x - box.min.x) / 2, 14], ['-x', -1, 0, (box.max.x - box.min.x) / 2, 14]];
  for (const [name, nx, nz, half, far] of faces) {
    for (const dist of [6, 12, 18, far]) {
      if (dist > far) continue;
      for (const yaw of [0, 0.6]) {
        place(c.x + nx * half, 0.8, c.z + nz * half, nx, nz, dist, yaw, dist <= 6 ? 40 : 10);
        const A = shot(false, true), B = shot(true, true), C = shot(false, false);
        const v = { face: name, dist, yaw, ...covered(A, B, C) };
        if (v.bad && (!worst || v.bad > worst.bad)) {
          worst = { ...v };
          shot(true, true); worst.withStain = R.domElement.toDataURL('image/png');
          shot(false, true); worst.noStain = R.domElement.toDataURL('image/png');
        }
        out.views.push(v);
      }
    }
  }
  out.worst = worst;
  for (const s of stains) s.visible = true;
  for (const m of marks) m.visible = true;
  return out;
});

check(r.stains > 0 && r.marks > 0, '平台有污渍贴片和标记贴片', [r.stains, r.marks]);
for (const f of ['+z', '-z', '+x', '-x']) {
  const vs = r.views.filter((v) => v.face === f);
  check(vs.reduce((s, v) => s + v.n, 0) > 2000, f + ' 面看得到标记贴片（测到了东西）', vs.map((v) => v.n));
  // 贴片进了半透明那一批（#358），图里半透明的像素（掉漆的字、毛边）会透出底下带污渍的墙，这是对的；所以允许千分之五，成片被盖住是百分之几十
  const bad = vs.filter((v) => v.bad > v.n * 0.005);
  check(bad.length === 0, f + ' 面的标记贴片不被污渍盖住（各个距离、正看斜看；半透明的边允许千分之五）', bad.map((v) => [v.dist, v.yaw, v.bad + '/' + v.n]));
}
if (r.worst) {
  for (const k of ['withStain', 'noStain']) fs.writeFileSync(path.join(dir, k + '.png'), Buffer.from(r.worst[k].split(',')[1], 'base64'));
  console.log('差得最多的机位：', r.worst.face, r.worst.dist, r.worst.yaw, '截图在', dir);
}
await done(g, kit);
