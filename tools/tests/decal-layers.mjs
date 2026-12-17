// 贴片分层的针对性测试（#313）：道具表面上叠着几层贴片——污渍（相乘、离墙 1.5 毫米）、标记（模板字、警戒漆带、弹坑，离墙 3 ~ 4 毫米）、
// 开枪打出来的弹孔。层和层只隔一两毫米，离远了、斜着看深度缓冲分不清谁在前，下面那层会闪到上面来
// （BAY 07 的 "Y07" 被熏黑的污渍盖住、忽明忽暗）。所以每层还要按顺序给深度偏移（polygonOffset）：污渍 -1 < 标记 -2 < 弹孔 -4。
// 查三样：
// 1. 分层的规矩：配置里点名的标记材质、污渍材质在模型里都找得到（改了 glb 的材质名会悄悄失效），偏移量按层排好；
//    名字像贴片的材质（decal / spray / stain）都登记了，新道具加了贴片不会漏
// 2. 标记不被污渍盖住：中央平台四面、几个距离、正看斜看，同一个机位画三遍——A 不画污渍、B 全画、C 污渍和标记都不画。
//    A 和 C 差得多的像素就是标记贴片；这些像素上 B 应该等于 A
// 3. 测试自己灵不灵（只打印，不判定）：把标记的偏移关掉再看最容易出事的机位，第 2 项应该报出问题
// 远处用长焦（视野 10 度，相当于开镜）看，字才有足够的像素；深度精度只跟距离有关，跟视野无关。
// 截图：tools/out/tests/decal-layers/（第 2 项差得最多的机位，有污渍 / 没污渍各一张）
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

// ---- 1. 分层的规矩 ----
const L = await p.evaluate(() => {
  const G = Game.Config.graphics, mats = new Map();
  game.scene.traverse((o) => { if (o.isMesh && o.material && o.material.name) mats.set(o.material.name, o.material); });
  const off = (m) => (m && m.polygonOffset ? [m.polygonOffsetFactor, m.polygonOffsetUnits] : [0, 0]);
  return {
    // outpost_ 开头的是哨所地图自己的模型（#340），货场里没有，由 tools/tests/outpost.mjs 查
    marks: G.markMaterials.filter((n) => !n.startsWith('outpost_')).map((n) => [n, mats.has(n), ...off(mats.get(n))]),
    stains: G.stainMaterials.filter((n) => !n.startsWith('outpost_')).map((n) => [n, mats.has(n), ...off(mats.get(n))]),
    holes: [off(game.effects.holes.material), off(game.weapon.decalMat)],
    // 模型里带透明度裁切 / 半透明、名字像贴片的材质：都应该在 markMaterials 或 stainMaterials 里
    unlisted: [...mats.values()].filter((m) => /decal|spray|stain/.test(m.name) && !G.markMaterials.includes(m.name) && !G.stainMaterials.includes(m.name)).map((m) => m.name),
  };
});
check(L.marks.length > 0 && L.marks.every((m) => m[1]), '配置里的标记贴片材质在模型里都找得到', L.marks);
check(L.stains.every((m) => m[1]), '配置里的污渍贴片材质在模型里都找得到', L.stains);
const maxOf = (a) => Math.max(...a.flatMap((m) => m.slice(-2))), minOf = (a) => Math.min(...a.flatMap((m) => m.slice(-2)));
check(maxOf(L.stains) < 0, '污渍贴片有深度偏移（不和墙抢深度）', L.stains);
check(maxOf(L.marks) < minOf(L.stains), '标记贴片的深度偏移比污渍大（压在污渍上面）', [L.marks, L.stains]);
check(maxOf(L.holes) < minOf(L.marks), '弹孔的深度偏移比标记大（打在字上面）', [L.holes, L.marks]);
check(L.unlisted.length === 0, '模型里名字像贴片的材质都登记在 markMaterials / stainMaterials 里', L.unlisted);

// ---- 2、3. 画出来比像素 ----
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
  // 机位：盯着 (tx, ty, tz)，从 (nx, nz) 方向绕着它转 yaw、离 d 米，眼睛高 1.7
  const place = (tx, ty, tz, nx, nz, d, yaw, fov) => {
    const a = Math.atan2(nx, nz) + yaw;
    cam.position.set(tx + Math.sin(a) * d, 1.7, tz + Math.cos(a) * d);
    cam.fov = fov;
    cam.lookAt(tx, ty, tz);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  };
  // 第 2 项：标记贴片的像素（A 和 C 亮度差 40 以上，而且上下左右也是，去掉边上半透明的一圈）上，B 和 A 差 12 以上的有几个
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
  // 四面：朝外的方向、这面墙离中心多远、最远能站多远（地图 36 × 52）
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
  // 第 3 项：关掉标记的偏移，再看平台南北两面斜看 12 米
  const saved = marks.map((m) => m.material.polygonOffset);
  for (const m of marks) m.material.polygonOffset = false;
  out.selfCheck = [];
  for (const [name, nx, nz, half] of faces.slice(0, 2)) {
    place(c.x + nx * half, 0.8, c.z + nz * half, nx, nz, 12, 0.6, 10);
    const A = shot(false, true), B = shot(true, true), C = shot(false, false);
    out.selfCheck.push({ face: name, ...covered(A, B, C) });
  }
  marks.forEach((m, i) => { m.material.polygonOffset = saved[i]; });
  for (const s of stains) s.visible = true;
  for (const m of marks) m.visible = true;
  return out;
});

check(r.stains > 0 && r.marks > 0, '平台有污渍贴片和标记贴片', [r.stains, r.marks]);
for (const f of ['+z', '-z', '+x', '-x']) {
  const vs = r.views.filter((v) => v.face === f);
  check(vs.reduce((s, v) => s + v.n, 0) > 2000, f + ' 面看得到标记贴片（测到了东西）', vs.map((v) => v.n));
  const bad = vs.filter((v) => v.bad > 0);
  check(bad.length === 0, f + ' 面的标记贴片不被污渍盖住（各个距离、正看斜看）', bad.map((v) => [v.dist, v.yaw, v.bad + '/' + v.n]));
}
// #355 以后污渍还靠模板缓冲避开不透明的标记（world.js），关掉深度偏移也盖不住，这里多半是 0
console.log('自检（关掉标记贴片的深度偏移；只打印不判定，不同显卡的深度精度不一样）：', JSON.stringify(r.selfCheck));
if (r.worst) {
  for (const k of ['withStain', 'noStain']) fs.writeFileSync(path.join(dir, k + '.png'), Buffer.from(r.worst[k].split(',')[1], 'base64'));
  console.log('差得最多的机位：', r.worst.face, r.worst.dist, r.worst.yaw, '截图在', dir);
}
await done(g, kit);
