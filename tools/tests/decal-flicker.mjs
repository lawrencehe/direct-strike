// 贴片闪烁专项测试之二（#355、#358）：画出来查。三张地图里带贴片的道具（中央平台、砖墙、卡车、集装箱）和哨所主楼，表面不闪（不抢深度）。
// 怎么查：同一个机位画几遍，每遍只把镜头的近裁剪面挪千分之几——画面上所有东西的位置不变，只有深度缓冲里的数换了一种取整；
// 两遍之间亮度变了的成片像素，就是靠取整的运气决定谁在前的像素，游戏里镜头一动它们就闪。
// 每个机位数两样：
//   贴片上的（硬指标）：把贴片藏起来再画一遍，画面变了的像素是贴片盖住的地方；这些像素不许闪
//   道具身上别的地方的：哨所主楼是硬指标（方块搭接处叠着的面，#355）；货场的道具只打印（格栅、伪装网、栏杆自己的毛病，#357）
// 机位：货场每种道具挑一个，四面各一近一远（远的用长焦，相当于开镜）；哨所是攻方从南边打主楼的 13 个位置。
// 截图：tools/out/tests/decal-flicker/<地图>-plain.jpg / -marked.jpg（闪得最多的机位，闪的像素标红）
// 用法（在仓库根目录）：node tools/tests/decal-flicker.mjs [--map yard|outpost|depot]
import fs from 'node:fs';
import path from 'node:path';
import { openGame, OUT, ROOT } from '../lib/game-page.mjs';
import { checker } from '../lib/test-kit.mjs';

const dir = path.join(OUT, 'tests/decal-flicker');
fs.mkdirSync(dir, { recursive: true });
const only = process.argv.includes('--map') ? process.argv[process.argv.indexOf('--map') + 1] : null;
const kit = checker(), { check } = kit;
const LIMIT = 25;   // 一个机位最多几个成片的像素（零星几小撮是细缝、远处的边）
let problems = [];

// 哨所：攻方从南边看主楼。[名字, 眼睛 x, z, 盯着 x, y, z, 视野（0 = 游戏的视野）]。主楼南墙在 z = -14、x -8..16；场地南头 z = 26
const OUTPOST_VIEWS = [
  ['南头出生点正对', 4, 24, 4, 3, -14, 0], ['南头出生点正对（开镜）', 4, 24, 4, 3, -14, 20],
  ['南头西侧斜看', -14, 22, 6, 3, -14, 0], ['南头西侧斜看（开镜）', -14, 22, 6, 3, -14, 20],
  ['中路平台南', 2, 8, 4, 3, -14, 0], ['中路平台南（开镜）', 2, 8, 0, 3, -14, 20],
  ['中路西侧斜看', -15, 4, 6, 3, -14, 0], ['中路东侧斜看', 22, 2, 2, 3, -14, 0],
  ['楼前 12 米', 4, -2, 4, 3, -14, 0], ['楼前 12 米斜看', -10, -4, 10, 3, -14, 0], ['楼前东侧斜看', 20, -6, 0, 3, -14, 0],
  ['楼前 5 米', 6, -9, 2, 2.5, -14, 0], ['贴着南墙往东看', -7, -12.5, 16, 2, -14.5, 0],
];

// 仓储站的西楼（#389）：中路、南北两头、后巷、屋里
const DEPOT_VIEWS = [
  ['平台西侧看正面', -10, 2, -14, 3.5, 0, 0], ['平台西侧看 DEPOT 2（开镜）', -5, 4, -14, 4.8, -8, 20],
  ['中路东侧斜看北段', 8, 6, -14, 3.5, -6, 0], ['东路远看南段（开镜）', 14, -4, -14, 4.5, 6, 20],
  ['楼前 6 米', -8, -4, -14, 3, 0, 0], ['贴着东墙往北看', -13.2, 10, -14.1, 2.5, -6, 0],
  ['南头斜看', -10, 22, -20, 3, 12, 0], ['南头出生点（开镜）', -6, 24, -19, 4.5, 12, 20], ['北头斜看', -10, -22, -20, 3, -12, 0],
  ['后巷往北看', -30, 10, -28, 2.5, -4, 0], ['一楼大厅往西南看', -15.5, 1, -23, 1.6, 6, 0], ['一楼西门往东看', -27, 0, -15, 1.8, 3, 0],
];

async function run(name, mapFile, { props, views, strictProp }) {
  const g = await openGame({ width: 1280, height: 720, ...(mapFile ? { mapFile } : {}) });
  const p = g.page;
  await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = false; for (const b of game.bots.bots) { b.pos.set(80, 0, 80); b.update = () => false; } });
  await p.waitForTimeout(1500);
  const r = await p.evaluate(({ props, views }) => {
    // 要查的道具：每种挑一个（props 里点名的类型）；它身上的贴片 = 材质带 userData.decal 的物体
    const roots = [];
    game.scene.traverse((o) => { if (o.userData.prop && props.includes(o.userData.prop) && !roots.some((q) => q.userData.prop === o.userData.prop)) roots.push(o); });
    const meshes = [], decals = [];
    for (const root of roots) root.traverse((m) => { if (m.isMesh) { meshes.push(m); if (m.material.userData.decal) decals.push(m); } });
    const R = game.renderer, gl = R.getContext();
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const cam = game.camera.clone();
    cam.aspect = W / H;
    const NEAR = cam.near, FOV = game.camera.fov;
    const shot = (near) => {
      cam.near = near; cam.updateProjectionMatrix();
      R.clear(); R.render(game.scene, cam);
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px;
    };
    const lum = (px, i) => 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2];
    const hidden = (list, fn) => { const on = list.filter((o) => o.visible); for (const o of on) o.visible = false; const v = fn(); for (const o of on) o.visible = true; return v; };
    // 成片的才算：自己和周围 8 个里至少 3 个都中了（轮廓线上孤零零的单个像素是边缘取整的噪声）
    const clustered = (hit) => {
      const keep = new Uint8Array(W * H); let n = 0;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!hit[i]) continue;
        let c = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) c += hit[i + dy * W + dx];
        if (c >= 3) { keep[i] = 1; n++; }
      }
      return { keep, n };
    };
    const look = (v) => {
      const P = hidden(meshes, () => shot(NEAR));     // 没有这些道具的画面
      const D = hidden(decals, () => shot(NEAR));     // 没有贴片的画面
      const A = shot(NEAR);
      const diff = new Uint8Array(W * H), under = new Uint8Array(W * H);
      for (const k of [1.013, 0.983, 1.031]) {
        const B = shot(NEAR * k);
        for (let i = 0; i < W * H; i++) if (Math.abs(lum(A, i * 4) - lum(B, i * 4)) > 10) diff[i] = 1;
        // 贴片藏起来也在闪的像素：是底下的模型面自己在抢深度（卡车车窗后面的衬板，#357），透过半透明的贴片看得到，不算贴片的
        const B2 = hidden(decals, () => shot(NEAR * k));
        for (let i = 0; i < W * H; i++) if (Math.abs(lum(D, i * 4) - lum(B2, i * 4)) > 10) under[i] = 1;
      }
      cam.near = NEAR; cam.updateProjectionMatrix();
      const underNear = (i) => under[i] || under[i - 1] || under[i + 1] || under[i - W] || under[i + W];
      const onDecal = new Uint8Array(W * H), onProp = new Uint8Array(W * H);
      let seen = 0;
      for (let i = 0; i < W * H; i++) {
        const isDecal = Math.abs(lum(A, i * 4) - lum(D, i * 4)) > 6, isProp = Math.abs(lum(A, i * 4) - lum(P, i * 4)) > 6;
        if (isDecal) seen++;
        if (diff[i] && isDecal && !underNear(i)) onDecal[i] = 1; else if (diff[i] && (isProp || isDecal)) onProp[i] = 1;
      }
      const a = clustered(onDecal), b = clustered(onProp);
      return { name: v.name, decal: a.n, prop: b.n, seen, mask: [a.keep, b.keep] };
    };
    // 机位：点名的（哨所）+ 每个道具四面各一近一远
    const list = (views || []).map(([name, ex, ez, tx, ty, tz, fov]) => ({ name, eye: [ex, 1.7, ez], at: [tx, ty, tz], fov: fov || FOV }));
    // 眼睛不出场地（玩家到不了铁丝网外面）
    const bd = game.world.map.bounds, inX = (x) => Math.min(bd.maxX - 1, Math.max(bd.minX + 1, x)), inZ = (z) => Math.min(bd.maxZ - 1, Math.max(bd.minZ + 1, z));
    if (!views) for (const root of roots) {
      const box = new THREE.Box3().setFromObject(root), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
      for (const [dn, dx, dz] of [['南', 0, 1], ['北', 0, -1], ['东', 1, 0], ['西', -1, 0]]) {
        const half = (dx ? s.x : s.z) / 2, ty = Math.min(c.y, 1.6);
        list.push({ name: root.userData.prop + ' ' + dn + '面 6 米', eye: [inX(c.x + dx * (half + 6) + dz * 2), 1.7, inZ(c.z + dz * (half + 6) + dx * 2)], at: [c.x, ty, c.z], fov: FOV });
        list.push({ name: root.userData.prop + ' ' + dn + '面 22 米（开镜）', eye: [inX(c.x + dx * (half + 22) + dz * 3), 1.7, inZ(c.z + dz * (half + 22) + dx * 3)], at: [c.x, ty, c.z], fov: 20 });
      }
    }
    const out = { roots: roots.map((o) => o.userData.prop), decals: [...new Set(decals.map((m) => m.material.name))], views: [] };
    let worst = null;
    for (const v of list) {
      cam.position.set(...v.eye); cam.fov = v.fov; cam.lookAt(...v.at); cam.updateMatrixWorld();
      const q = look(v);
      if (!worst || q.decal * 1000 + q.prop > worst.score) {
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        const ctx = c.getContext('2d'); ctx.drawImage(R.domElement, 0, 0);
        const plain = c.toDataURL('image/jpeg', 0.85);
        for (const [k, color] of [[1, '#ffb000'], [0, '#ff0030']]) {      // 红：贴片上的；橙：道具别的地方的
          ctx.fillStyle = color;
          for (let i = 0; i < W * H; i++) if (q.mask[k][i]) ctx.fillRect((i % W) - 1, H - 1 - Math.floor(i / W) - 1, 3, 3);
        }
        worst = { score: q.decal * 1000 + q.prop, name: q.name, plain, marked: c.toDataURL('image/jpeg', 0.85) };
      }
      delete q.mask;
      out.views.push(q);
    }
    out.worst = worst;
    return out;
  }, { props, views: views || null });
  console.log('【' + name + '】道具：', r.roots.join('、'), '｜贴片材质：', r.decals.join('、'));
  for (const v of r.views) console.log(String(v.decal).padStart(6), String(v.prop).padStart(6), String(v.seen).padStart(8), ' ' + v.name);
  console.log('（三列：贴片上闪的像素、道具别处闪的像素、这个机位看得到的贴片像素）');
  check(r.roots.length === props.length, name + '：要查的道具都在场景里', r.roots);
  for (const prop of props) {
    const vs = views ? r.views : r.views.filter((v) => v.name.startsWith(prop + ' '));
    check(vs.reduce((s, v) => s + v.seen, 0) > 3000, name + ' ' + prop + '：机位看得到它的贴片（测到了东西）', vs.reduce((s, v) => s + v.seen, 0));
  }
  const bad = r.views.filter((v) => v.decal > LIMIT);
  check(bad.length === 0, name + '：贴片上没有抢深度的像素（每个机位最多 ' + LIMIT + ' 个）', bad.map((v) => [v.name, v.decal]));
  const badProp = r.views.filter((v) => v.prop > LIMIT);
  if (strictProp) check(badProp.length === 0, name + '：道具别的地方也没有抢深度的像素', badProp.map((v) => [v.name, v.prop]));
  else if (badProp.length) console.log('  道具别处有抢深度的像素（只打印，不是贴片的问题，#357）：', JSON.stringify(badProp.map((v) => [v.name, v.prop])));
  if (r.worst && r.worst.score) {
    for (const k of ['plain', 'marked']) fs.writeFileSync(path.join(dir, name + '-' + k + '.jpg'), Buffer.from(r.worst[k].split(',')[1], 'base64'));
    console.log('  闪得最多的机位：', r.worst.name, '截图 ' + name + '-marked.jpg');
  }
  problems = problems.concat(g.problems);
  await g.close();
}

if (!only || only === 'yard') await run('yard', null, { props: ['centralPlatform', 'brickWall', 'truck', 'container'], strictProp: false });
if (!only || only === 'depot') await run('depot', path.join(ROOT, 'maps/depot.json'), { props: ['centralPlatform'], strictProp: false });
if (!only || only === 'depot') await run('depot-building', path.join(ROOT, 'maps/depot.json'), { props: ['depotBuilding'], views: DEPOT_VIEWS, strictProp: true });
if (!only || only === 'outpost') await run('outpost', path.join(ROOT, 'maps/outpost.json'), { props: ['outpostBuilding'], views: OUTPOST_VIEWS, strictProp: true });
check(problems.length === 0, '控制台没有报错', problems.slice(0, 3));
console.log(kit.fails() ? '失败 ' + kit.fails() + ' 项' : '全部通过');
process.exit(kit.fails() ? 1 : 0);
