// 贴片分层的针对性测试（#313）：中央平台墙上的标记贴片（模板字、警示漆带、弹坑，不透明、离墙 3 ~ 4 毫米）
// 压在污渍贴片（相乘、离墙 1.5 毫米）上面。两层只隔一两毫米，离远了深度缓冲分不清谁在前，
// 污渍会时而画到字上面（BAY 07 的 "Y07" 忽明忽暗）。这里从四面、几个距离、正着斜着各看一眼：
// 标记贴片盖住的像素，有没有污渍都应该一样。
// 做法：同一个机位画三遍——A 不画污渍、B 全画、C 污渍和标记都不画。A 和 C 差得多的像素就是标记贴片；这些像素上 B 应该等于 A。
// 远处用长焦（视野 10 度，相当于开镜）看，字才有足够的像素；深度精度只跟距离有关，跟视野无关。
// 截图：tools/out/tests/decal-layers/（差得最多的那个机位，有污渍 / 没污渍各一张）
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

const r = await p.evaluate(() => {
  const stains = [], marks = [];
  game.scene.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    if (o.material.name === 'platform_stain') stains.push(o);
    if (o.material.name === 'platform_decal') marks.push(o);
  });
  const out = { stains: stains.length, marks: marks.length, views: [] };
  if (!stains.length || !marks.length) return out;
  const box = new THREE.Box3();
  for (const m of marks) box.expandByObject(m);
  const c = box.getCenter(new THREE.Vector3());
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
  let worst = null;
  // 四面：朝外的方向、这面墙离中心多远、最远能站多远（地图 36 × 52）
  const faces = [['+z', 0, 1, (box.max.z - box.min.z) / 2, 24], ['-z', 0, -1, (box.max.z - box.min.z) / 2, 24],
    ['+x', 1, 0, (box.max.x - box.min.x) / 2, 14], ['-x', -1, 0, (box.max.x - box.min.x) / 2, 14]];
  for (const [name, nx, nz, half, far] of faces) {
    for (const dist of [6, 12, 18, far]) {
      if (dist > far) continue;
      for (const yaw of [0, 0.6]) {
        // 机位：离墙 dist，绕平台中心转 yaw（斜着看），眼睛高 1.7
        const a = Math.atan2(nx, nz) + yaw, d = half + dist;
        cam.position.set(c.x + Math.sin(a) * d, 1.7, c.z + Math.cos(a) * d);
        cam.fov = dist <= 6 ? 40 : 10;
        cam.lookAt(c.x + nx * half, 0.8, c.z + nz * half);
        cam.updateProjectionMatrix(); cam.updateMatrixWorld();
        const A = shot(false, true), B = shot(true, true), C = shot(false, false);
        // 标记贴片的像素：A 和 C 亮度差 40 以上，而且上下左右也是（去掉边上半透明的一圈）
        const isMark = new Uint8Array(W * H);
        for (let k = 0; k < W * H; k++) isMark[k] = Math.abs(lum(A, k * 4) - lum(C, k * 4)) > 40 ? 1 : 0;
        let n = 0, bad = 0;
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
          const k = y * W + x;
          if (!(isMark[k] && isMark[k - 1] && isMark[k + 1] && isMark[k - W] && isMark[k + W])) continue;
          n++;
          if (Math.abs(lum(A, k * 4) - lum(B, k * 4)) > 12) bad++;
        }
        const v = { face: name, dist, yaw, n, bad };
        out.views.push(v);
        if (bad && (!worst || bad > worst.bad)) {
          worst = { ...v };
          shot(true, true); worst.withStain = R.domElement.toDataURL('image/png');
          shot(false, true); worst.noStain = R.domElement.toDataURL('image/png');
        }
      }
    }
  }
  for (const s of stains) s.visible = true;
  for (const m of marks) m.visible = true;
  out.worst = worst;
  return out;
});

check(r.stains > 0 && r.marks > 0, '平台有污渍贴片和标记贴片', [r.stains, r.marks]);
for (const f of ['+z', '-z', '+x', '-x']) {
  const vs = r.views.filter((v) => v.face === f);
  check(vs.reduce((s, v) => s + v.n, 0) > 2000, f + ' 面看得到标记贴片（测到了东西）', vs.map((v) => v.n));
  const bad = vs.filter((v) => v.bad > 0);
  check(bad.length === 0, f + ' 面的标记贴片不被污渍盖住（各个距离、正看斜看）', bad.map((v) => [v.dist, v.yaw, v.bad + '/' + v.n]));
}
if (r.worst) {
  for (const k of ['withStain', 'noStain']) fs.writeFileSync(path.join(dir, k + '.png'), Buffer.from(r.worst[k].split(',')[1], 'base64'));
  console.log('差得最多的机位：', r.worst.face, r.worst.dist, r.worst.yaw, '截图在', dir);
}
await done(g, kit);
