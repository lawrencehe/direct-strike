// #355 的针对性测试：哨所主楼的墙面远看不闪（抢深度）。
// 贴片和墙、贴片和贴片只隔几毫米，离远了深度缓冲分不清谁在前，镜头一动，一个像素这一帧画的是这层、下一帧是那层，看着就是墙上一片一片地闪。
// 怎么查：同一个机位画几遍，每遍只把镜头的近裁剪面挪一点点（0.05 米上下千分之几）——画面上所有东西的位置不变，
// 只有深度缓冲里的数换了一种取整；两遍之间亮度变了的像素，就是靠取整的运气决定谁在前的像素（抢深度）。
// 机位是攻方从南边往主楼打的几个位置（出生点、中路、楼前，正看斜看），人眼高度，游戏的视野；远的机位再用长焦（相当于开镜）看一遍。
// 截图：tools/out/tests/outpost-flicker/（闪得最多的机位：画面一张、闪的像素标红一张）
// 用法（在仓库根目录）：node tools/tests/outpost-flicker.mjs        加 --parts 打印每类贴片各自闪多少（排查用）
import fs from 'node:fs';
import path from 'node:path';
import { openGame, OUT, ROOT } from '../lib/game-page.mjs';
import { checker, done } from '../lib/test-kit.mjs';
import { readTris, coplanar } from '../lib/coplanar.mjs';

const dir = path.join(OUT, 'tests/outpost-flicker');
fs.mkdirSync(dir, { recursive: true });
const PARTS = process.argv.includes('--parts');
const g = await openGame({ width: 1280, height: 720, mapFile: path.join(ROOT, 'maps/outpost.json') });
const p = g.page;
const kit = checker(), { check } = kit;

// ---- 1. 模型本身（不用开游戏）：没有叠在同一个平面上的面 ----
// 压缩 glb 时顶点坐标不能量化（tools/glb.mjs --float-position）：楼有四十多米，量化后一格两三毫米，贴片会被挪到墙面上、互相叠到一个平面上
const tris = await readTris(path.join(ROOT, 'assets/maps/outpost/props/outpost-building.glb'));
const where = (list) => list.slice(0, 5).map((x) => x.a + ' × ' + x.b + ' @ ' + x.at.map((n) => n.toFixed(2)).join(',') + ' 隔 ' + (x.gap * 1000).toFixed(2) + ' 毫米');
const is = (re) => (a, b) => re.test(a) && re.test(b);
const pair = (ra, rb) => (a, b) => (ra.test(a) && rb.test(b)) || (rb.test(a) && ra.test(b));
const walls = coplanar(tris, { want: is(/plaster|concrete|brick$|roof/) });
check(walls.length === 0, '墙、楼板、屋顶没有两层面叠在同一个平面上（方块搭接的地方只留一层）', where(walls));
const marks = coplanar(tris, { gap: 0.003, want: is(/decal|brick_patch/) });
check(marks.length === 0, '写深度的贴片（破损、露砖）互相不搭接', where(marks));
const onWall = coplanar(tris, { gap: 0.0012, want: pair(/stain|decal|brick_patch/, /plaster|concrete|brick$|roof/) });
check(onWall.length === 0, '贴片离墙面 1.2 毫米以上（坐标没被量化挪动）', where(onWall));
const other = coplanar(tris, { want: (a, b) => !/stain/.test(a + b) && !is(/plaster|concrete|brick$|roof/)(a, b) && !is(/decal|brick_patch/)(a, b) });
if (other.length) console.log('别的叠在一个平面上的面（只打印）：', other.length, where(other));

// ---- 2. 画面：近裁剪面挪一点点，主楼身上的像素不变 ----

await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = false; for (const b of game.bots.bots) { b.pos.set(80, 0, 80); b.update = () => false; } });
await p.waitForTimeout(1500);

const r = await p.evaluate((PARTS) => {
  const parts = {};   // 材质名 → 这种材质的物体
  game.scene.traverse((o) => {
    if (o.isMesh && o.material && /^outpost_/.test(o.material.name || '')) (parts[o.material.name] || (parts[o.material.name] = [])).push(o);
  });
  const R = game.renderer, gl = R.getContext();
  const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
  const cam = game.camera.clone();
  cam.aspect = W / H;
  const NEAR = cam.near;
  const shot = (near) => {
    cam.near = near; cam.updateProjectionMatrix();
    R.clear(); R.render(game.scene, cam);
    const px = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  };
  const lum = (px, i) => 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2];
  // 一个机位闪的像素：近裁剪面换 4 个值各画一遍，和第一遍比，亮度差 10 以上的像素（哪一遍差了都算）
  const flicker = (mask) => {
    // 只数主楼身上的像素（别的道具自己的毛病不归这个测试）：把主楼藏起来再画一遍，画面变了的像素就是主楼
    const all = Object.values(parts).flat().filter((o) => o.visible);
    for (const o of all) o.visible = false;
    const N = shot(NEAR);
    for (const o of all) o.visible = true;
    const A = shot(NEAR);
    const hit = mask || new Uint8Array(W * H);
    hit.fill(0);
    for (const k of [1.013, 0.983, 1.031]) {
      const B = shot(NEAR * k);
      for (let i = 0; i < W * H; i++) if (Math.abs(lum(A, i * 4) - lum(B, i * 4)) > 10 && Math.abs(lum(A, i * 4) - lum(N, i * 4)) > 6) hit[i] = 1;
    }
    // 只算成片的（自己和周围 8 个里至少 3 个都变了）：轮廓线上孤零零的单个像素是边缘取整的噪声，抢深度是一片一片的
    let n = 0;
    const keep = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!hit[i]) continue;
      let c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) c += hit[i + dy * W + dx];
      if (c >= 3) { keep[i] = 1; n++; }
    }
    hit.set(keep);
    cam.near = NEAR; cam.updateProjectionMatrix();
    return n;
  };
  // 机位：[名字, 眼睛 x, z, 盯着 x, y, z, 视野]。主楼南墙在 z = -14、x -8..16；场地南头 z = 26
  const FOV = game.camera.fov;
  const views = [
    ['南头出生点正对', 4, 24, 4, 3, -14, FOV], ['南头出生点正对（开镜）', 4, 24, 4, 3, -14, 20],
    ['南头西侧斜看', -14, 22, 6, 3, -14, FOV], ['南头西侧斜看（开镜）', -14, 22, 6, 3, -14, 20],
    ['中路平台南', 2, 8, 4, 3, -14, FOV], ['中路平台南（开镜）', 2, 8, 0, 3, -14, 20],
    ['中路西侧斜看', -15, 4, 6, 3, -14, FOV], ['中路东侧斜看', 22, 2, 2, 3, -14, FOV],
    ['楼前 12 米', 4, -2, 4, 3, -14, FOV], ['楼前 12 米斜看', -10, -4, 10, 3, -14, FOV], ['楼前东侧斜看', 20, -6, 0, 3, -14, FOV],
    ['楼前 5 米', 6, -9, 2, 2.5, -14, FOV], ['贴着南墙往东看', -7, -12.5, 16, 2, -14.5, FOV],
  ];
  // 标记贴片在模板缓冲里记 1、污渍碰到 1 不画（world.js）：查材质上设了
  const mat = (n) => (parts[n] ? parts[n][0].material : {});
  const stencil = { decal: mat('outpost_decal').stencilWrite && mat('outpost_decal').stencilZPass === THREE.ReplaceStencilOp, patch: mat('outpost_brick_patch').stencilWrite === true,
    stain: mat('outpost_stain').stencilWrite && mat('outpost_stain').stencilFunc === THREE.NotEqualStencilFunc };
  const out = { stencil, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.length])), size: [W, H], views: [] };
  const mask = new Uint8Array(W * H);
  let worst = null;
  for (const [name, ex, ez, tx, ty, tz, fov] of views) {
    cam.position.set(ex, 1.7, ez); cam.fov = fov; cam.lookAt(tx, ty, tz); cam.updateMatrixWorld();
    const v = { name, n: flicker(mask) };
    if (!worst || v.n > worst.n) {
      // 画面一张；闪的像素标红一张
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const ctx = c.getContext('2d'); ctx.drawImage(R.domElement, 0, 0);
      const plain = c.toDataURL('image/jpeg', 0.85);
      ctx.fillStyle = '#ff0030';
      for (let i = 0; i < W * H; i++) if (mask[i]) ctx.fillRect((i % W) - 1, H - 1 - Math.floor(i / W) - 1, 3, 3);
      worst = { ...v, plain, marked: c.toDataURL('image/jpeg', 0.85) };
    }
    if (PARTS) {
      v.without = {};
      for (const [k, list] of Object.entries(parts)) {
        for (const o of list) o.visible = false;
        v.without[k] = flicker();
        for (const o of list) o.visible = true;
      }
    }
    out.views.push(v);
  }
  out.worst = worst;
  return out;
}, PARTS);

console.log('主楼的材质和物体数：', JSON.stringify(r.parts), '画面', r.size.join(' × '));
for (const v of r.views) console.log(String(v.n).padStart(7), v.name, v.without ? '｜去掉某一类以后：' + JSON.stringify(v.without) : '');
check(Object.keys(r.parts).length >= 4, '找到了主楼的墙和贴片', r.parts);
check(r.stencil.decal && r.stencil.patch && r.stencil.stain, '破损贴片、露砖面片在模板缓冲里记号，污渍贴片避开它们（不靠深度分前后）', r.stencil);
// 允许零星几小撮（细缝、远处的边），成片地闪是上百个
const LIMIT = 25;
const bad = r.views.filter((v) => v.n > LIMIT);
check(bad.length === 0, '从南边各个位置看主楼，近裁剪面挪一点点画面不变（没有抢深度的像素，每个机位最多 ' + LIMIT + ' 个）', bad.map((v) => [v.name, v.n]));
if (r.worst && r.worst.n) {
  for (const k of ['plain', 'marked']) fs.writeFileSync(path.join(dir, k + '.jpg'), Buffer.from(r.worst[k].split(',')[1], 'base64'));
  console.log('闪得最多的机位：', r.worst.name, r.worst.n, '截图在', dir);
}
await done(g, kit);
