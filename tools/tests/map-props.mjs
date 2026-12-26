// 地图道具模型的针对性测试（#50 第 2 步、#98、#100）：
// - 集装箱、隔离墩、沙袋墙、中央战术平台、油桶、弹药箱都用上了模型（不是退回的方块），数量和地图文件一致
// - 模型摆的位置和大小跟碰撞盒对得上（模型的包围盒和地图里的尺寸差不超过几厘米）；
//   沙袋墙压缩后靠节点变换还原坐标，摆错会陷进高台里，这里一并检查
// - 每种颜色的集装箱用自己的颜色贴图
// - 碰撞盒和换模型前一样（看不见的方块），地图检查不受影响
// - 从几个机位截图：tools/out/tests/map-props/*.png
// 用法（在仓库根目录）：node tools/tests/map-props.mjs
import fs from 'node:fs';
import path from 'node:path';
import { openGame, OUT } from '../lib/game-page.mjs';

const dir = path.join(OUT, 'tests/map-props');
fs.mkdirSync(dir, { recursive: true });
const map = JSON.parse(fs.readFileSync('maps/yard.json', 'utf8')).layout;
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = true; });

const props = await p.evaluate(() => {
  const out = [];
  game.scene.traverse((o) => {
    if (!o.userData.prop) return;
    const b = new THREE.Box3().setFromObject(o);
    const maps = new Set();
    o.traverse((m) => { if (m.isMesh && m.material.map) maps.add(m.material.map.uuid); });
    const mats = new Set();
    o.traverse((m) => { if (m.isMesh) mats.add(m.material.uuid); });
    out.push({ type: o.userData.prop, min: b.min.toArray(), max: b.max.toArray(), maps: [...maps], mats: [...mats], paint: o.userData.paint });
  });
  return out;
});
const count = (t) => map.objects.filter((o) => o.type === t).length;
// 中央战术平台：模型摆上了，落在地面上，盖住台面的碰撞盒
const plat = props.filter((q) => q.type === 'centralPlatform');
// 台面的碰撞写在平台模型的 colliders 里（相对模型，#115），换成世界坐标：碰撞按最近的 90° 转
const deck = (() => {
  const m = map.objects.find((o) => o.type === 'model' && o.model === 'centralPlatform');
  const k = m && m.colliders.find((c) => c.note === '台面');
  if (!k) return null;
  const q = ((Math.round((m.rot || 0) / (Math.PI / 2)) % 4) + 4) % 4, c = [1, 0, -1, 0][q], s = [0, 1, 0, -1][q];
  const [w, h, d] = k.size;
  return { size: q % 2 ? [d, h, w] : [w, h, d], pos: [m.x + c * k.pos[0] + s * k.pos[2], k.pos[1], m.z - s * k.pos[0] + c * k.pos[2]] };
})();
check(plat.length === 1, '中央战术平台用模型显示', plat.length);
// 近看清晰（#301）：道具模型的贴图开了各向异性过滤；大平面（水泥台、楼梯）是平铺的底 + 顶点色，不带整面的大图；
// 污渍贴片换成了相乘的材质、不投影子
{
  const G = await p.evaluate(() => {
    const C = Game.Config.graphics, T = C.tiled;
    const here = (n) => !/^(outpost|depot)_/.test(n);   // outpost_、depot_ 开头的是哨所、仓储站自己的模型（#340、#389），货场里没有，由 tools/tests/outpost.mjs、depot.mjs 查
    const out = { want: C.propAnisotropy, names: Object.keys(T.materials).filter(here), stains: C.stainMaterials.filter(here), aniso: [], tiled: {}, stain: {} };
    game.scene.traverse((o) => {
      if (!o.userData.prop) return;
      o.traverse((m) => {
        if (!m.isMesh) return;
        const mat = m.material;
        if (mat.map && mat.normalMap) out.aniso.push(mat.map.anisotropy);
        if (T.materials[mat.name]) {
          const t = out.tiled[mat.name] || (out.tiled[mat.name] = { on: true, map: false, vcol: true });
          t.on = t.on && !!mat.userData.tiled; t.map = t.map || !!mat.map; t.vcol = t.vcol && !!m.geometry.attributes.color && mat.vertexColors;
        }
        if (C.stainMaterials.includes(mat.name)) {
          out.stain[mat.name] = { multiply: mat.blending === THREE.MultiplyBlending && !mat.depthWrite, shadow: m.castShadow, size: mat.map && mat.map.image.width };
        }
      });
    });
    return out;
  });
  check(G.aniso.length > 0 && G.aniso.every((a) => a === G.want), '道具模型的贴图各向异性 = graphics.propAnisotropy', [G.want, Math.min(...G.aniso)]);
  check(G.names.every((n) => G.tiled[n] && G.tiled[n].on && G.tiled[n].vcol), '配置里点名的材质都换成了平铺的底，模型带顶点色', G.tiled);
  check(G.names.every((n) => G.tiled[n] && !G.tiled[n].map), '平铺底的材质不带整面的大图', G.tiled);
  check(G.stains.every((n) => G.stain[n] && G.stain[n].multiply && !G.stain[n].shadow), '污渍贴片是相乘的材质、不投影子', G.stain);
}
// 文字贴片（#301 第三步）：集装箱箱号、卡车门上的白字是贴在表面外的面片，用单独一张高清的字图（不再烘在整个道具的大图里）；
// 每个箱子的贴片用自己箱号那一行（UV 挪过了），不投影子
{
  const Lb = await p.evaluate(() => {
    const names = Object.keys(Game.Config.graphics.labelMaterials).filter((n) => !/^(outpost|depot)_/.test(n));   // 仓储站西楼的模板字由 depot.mjs 查（#389）
    const out = { names, found: {}, rows: [] };
    game.scene.traverse((o) => {
      if (!o.userData.prop) return;
      o.traverse((m) => {
        if (!m.isMesh || !names.includes(m.material.name)) return;
        const f = out.found[m.material.name] || (out.found[m.material.name] = { n: 0, label: true, shadow: false, blend: true, w: 0 });
        f.n++; f.label = f.label && !!m.material.userData.label; f.shadow = f.shadow || m.castShadow; f.blend = f.blend && m.material.transparent;
        f.w = m.material.map ? m.material.map.image.width : 0;
        if (m.material.name === 'container_label') {
          const ds = typeof m.userData.ds === 'string' ? JSON.parse(m.userData.ds) : m.userData.ds;
          const uv = m.geometry.attributes.uv, map = m.material.map;
          let lo = 9;
          for (let i = 0; i < uv.count; i++) { const v = uv.getY(i) * map.repeat.y + map.offset.y; if (v < ds.fixed - 1e-4) lo = Math.min(lo, v); }
          out.rows.push(Math.floor(lo / ds.row + 0.02));
        }
      });
    });
    return out;
  });
  const labels = [...new Set(map.objects.filter((o) => o.type === 'container').map((o) => o.label))];
  check(Lb.names.every((n) => Lb.found[n] && Lb.found[n].label && Lb.found[n].blend && !Lb.found[n].shadow), '文字贴片（箱号、车门白字）用上了、是半透明贴片、不投影子', Lb.found);
  check((Lb.found.container_label || {}).n === count('container') && (Lb.found.container_label || {}).w >= 2048, '每个集装箱都有箱号贴片，字图 ≥ 2048', Lb.found.container_label);
  check([...new Set(Lb.rows)].sort((a, b) => a - b).join() === labels.map((_, i) => i).join(), '每个箱号用图集里自己那一行', [Lb.rows, labels.length]);
}
if (plat[0] && deck) {
  const [w, , d] = deck.size, [x, , z] = deck.pos;
  const b = plat[0];
  check(Math.abs(b.min[1]) < 0.05 && b.min[0] < x - w / 2 + 0.3 && b.max[0] > x + w / 2 - 0.3 && b.min[2] < z - d / 2 + 0.3 && b.max[2] > z + d / 2 - 0.3,
    '平台模型落地、盖住台面的碰撞盒', [b.min, b.max]);
}
// 叠在另一道上面的沙袋墙（#132）不单独显示：下面那道摆的是 1.8 米高的模型
const sbKey = (o) => [o.x, o.z, o.len, !!o.alongZ].join();
const sbAt = (o, y) => map.objects.some((q) => q.type === 'sandbags' && sbKey(q) === sbKey(o) && Math.abs((q.y || 0) - y) < 0.01);
const sbUpper = (o) => sbAt(o, (o.y || 0) - 0.9);
const sbTall = (o) => !sbUpper(o) && sbAt(o, (o.y || 0) + 0.9);
for (const t of ['container', 'jersey', 'sandbags']) {
  const want = t === 'sandbags' ? map.objects.filter((o) => o.type === t && !sbUpper(o)).length : count(t);
  check(props.filter((q) => q.type === t).length === want, `${t} 全部用模型显示`, [props.filter((q) => q.type === t).length, want]);
}

// 模型包围盒和地图尺寸对比（锁杆、吊环、袋子鼓出来一点，容差放宽到 0.12 米）
const near = (a, b, tol = 0.12) => Math.abs(a - b) <= tol;
function expect(o) {
  const y = o.y || 0;
  if (o.type === 'container') { const [w, d] = o.alongZ ? [2.44, 6] : [6, 2.44]; return { x: o.x, z: o.z, y, w, h: 2.6, d }; }
  if (o.type === 'jersey') { const [w, d] = o.alongX ? [2.4, 0.56] : [0.56, 2.4]; return { x: o.x, z: o.z, y, w, h: 0.84, d }; }
  return null;
}
for (const o of map.objects.filter((q) => ['container', 'jersey'].includes(q.type))) {
  const e = expect(o);
  const m = props.find((q) => q.type === o.type && near((q.min[0] + q.max[0]) / 2, e.x, 0.2) && near((q.min[2] + q.max[2]) / 2, e.z, 0.2) && near(q.min[1], e.y, 0.2));
  const size = m && [m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]].map((v) => +v.toFixed(2));
  const ok = m && near(m.min[1], e.y, 0.05) && near(size[0], e.w) && near(size[1], e.h) && near(size[2], e.d);
  check(ok, `${o.type} (${o.x}, ${e.y}, ${o.z}) 位置和大小对得上`, size || '没找到');
}
// 沙袋墙（#132）：随手垒的，两头长短不齐、下宽上窄。落地；长度和 len 差不超过 0.4 米，
// 高约 0.9（叠起来的约 1.8、高墙按地图的 h，#141；包围盒算上翘起来的扎口），墙底厚 0.85 ~ 1.3 米（叠起来的和高墙到 1.5，原来整齐码的是 0.6）
for (const o of map.objects.filter((q) => q.type === 'sandbags' && !sbUpper(q))) {
  const y = o.y || 0, H = o.h || (sbTall(o) ? 1.8 : 0.9);
  const m = props.find((q) => q.type === 'sandbags' && near((q.min[0] + q.max[0]) / 2, o.x, 0.3) && near((q.min[2] + q.max[2]) / 2, o.z, 0.3) && near(q.min[1], y, 0.1));
  const size = m && [m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]].map((v) => +v.toFixed(2));
  const [along, across] = size ? (o.alongZ ? [size[2], size[0]] : [size[0], size[2]]) : [];
  const ok = m && near(m.min[1], y, 0.05) && near(along, o.len, 0.4) && size[1] > H - 0.05 && size[1] < H + 0.2 && across > 0.85 && across < (H > 1 ? 1.5 : 1.3);
  check(ok, `沙袋墙 (${o.x}, ${y}, ${o.z}) 落地，长、高、厚对得上`, size || '没找到');
}

// 油桶（#98）：每个桶一个模型，立着的落地、高 0.9、直径约 0.6（转了角度的包围盒最大 0.62 × √2），和碰撞圆柱对得上；倒着的躺在地上，码第二层的（y: 0.6）躺在下层上面（#236）
const drums = props.filter((q) => q.type === 'drum');
check(drums.length === count('barrel') + count('barrelLying'), '油桶全部用模型显示', [drums.length, count('barrel') + count('barrelLying')]);
for (const o of map.objects.filter((q) => q.type === 'barrel')) {
  const m = drums.find((q) => near((q.min[0] + q.max[0]) / 2, o.x, 0.1) && near((q.min[2] + q.max[2]) / 2, o.z, 0.1));
  const size = m && [m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]].map((v) => +v.toFixed(2));
  check(m && near(m.min[1], 0, 0.03) && near(size[1], 0.9, 0.03) && size[0] < 0.9 && size[2] < 0.9, `油桶 (${o.x}, ${o.z}) 位置和大小对得上`, size || '没找到');
}
for (const o of map.objects.filter((q) => q.type === 'barrelLying')) {
  const y = o.y || 0;
  const m = drums.find((q) => near((q.min[0] + q.max[0]) / 2, o.x, 0.15) && near((q.min[2] + q.max[2]) / 2, o.z, 0.15) && near(q.min[1], y, 0.1));
  check(m && near(m.min[1], y, 0.04) && near(m.max[1], y + 0.62, 0.05), `倒着的油桶 (${o.x}, ${y}, ${o.z}) 躺在${y ? '下层上面' : '地上'}`, m ? [m.min, m.max] : '没找到');
}
// 油桶漆色（#100）：每种颜色一份材质，同色的桶共用
const paints = new Set(map.objects.filter((q) => q.type === 'barrel' || q.type === 'barrelLying').map((q) => q.material || 'barrelRed'));
const paintMats = new Set(drums.map((q) => q.mats.join()));
check(drums.every((q) => q.paint) && paintMats.size === paints.size, '油桶按地图的颜色上漆（红 / 蓝 / 灰各一份材质）', [paintMats.size, [...paints]]);

// 弹药箱堆（#283）：脚本码好的整堆模型，每堆一个；位置、占地、高度和地图对得上（line：2.2 × 0.76、高 1.2；deck：4.6 长、高 1.2，摆在平台台面上）
const piles = props.filter((q) => q.type === 'ammoPile');
check(piles.length === count('ammoCrates'), '弹药箱堆全部用模型显示', [piles.length, count('ammoCrates')]);
for (const o of map.objects.filter((q) => q.type === 'ammoCrates')) {
  const y = o.y || 0, deck = /^deck/.test(o.pile), turn = Math.abs(Math.sin(o.rot || 0)) > 0.5;
  const m = piles.find((q) => near((q.min[0] + q.max[0]) / 2, o.x, 0.3) && near((q.min[2] + q.max[2]) / 2, o.z, 0.3) && near(q.min[1], y, 0.1));
  const [L, top] = deck ? [4.6, 1.2] : [2.2, 1.2];
  const along = m && (turn ? m.max[2] - m.min[2] : m.max[0] - m.min[0]), across = m && (turn ? m.max[0] - m.min[0] : m.max[2] - m.min[2]);
  check(m && near(m.max[1], y + top, 0.08) && along > L - 0.25 && along < L + 0.3 && across > 0.6 && across < 1.0,
    `弹药箱堆 ${o.id} 位置和大小对得上`, m ? [m.min.map((v) => +v.toFixed(2)), m.max.map((v) => +v.toFixed(2))] : '没找到');
}
// 出生点的砖墙（#283）：模型落地、长 5、高 2
const walls = props.filter((q) => q.type === 'brickWall');
check(walls.length === count('brickWall'), '砖墙用模型显示', [walls.length, count('brickWall')]);
for (const o of map.objects.filter((q) => q.type === 'brickWall')) {
  const m = walls.find((q) => near((q.min[0] + q.max[0]) / 2, o.x, 0.3) && near((q.min[2] + q.max[2]) / 2, o.z, 0.5));
  check(m && near(m.min[1], 0, 0.05) && near(m.max[1], 2, 0.05) && m.max[0] - m.min[0] > 4.9, `砖墙 ${o.id} 落地、长 5、高 2`, m ? [m.min, m.max] : '没找到');
}
// 挡子弹：堆和墙前 1.5 米朝它打水平射线，低处打得到，顶上方 0.15 米打不到（箱子之间不透，#283 的"乱但不能透"）
const shots3 = await p.evaluate((objs) => objs.map((o) => {
  const ray = new THREE.Raycaster();
  const turn = Math.abs(Math.sin(o.rot || 0)) > 0.5;
  return [0.3, 0.7, o.top - 0.1, o.top + 0.15].map((h) => {
    const from = turn ? new THREE.Vector3(o.x - 1.5, o.y + h, o.z) : new THREE.Vector3(o.x, o.y + h, o.z - 1.5);
    ray.set(from, turn ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1)); ray.far = 3;
    return ray.intersectObjects(game.world.shootables, false).some((q) => q.point.distanceTo(from) < 2.2);
  });
}), map.objects.filter((q) => q.type === 'ammoCrates' || q.type === 'brickWall').map((o) => ({ ...o, y: o.y || 0, top: o.type === 'brickWall' ? 2.0 : 1.2 })));
check(shots3.every(([a, b, c, d]) => a && b && c && !d), '弹药箱堆、砖墙挡子弹：顶以下打不穿，顶上方打不到', shots3);

// 每种颜色的集装箱用不同的颜色贴图
const cmaps = new Set(props.filter((q) => q.type === 'container').map((q) => q.maps.join()));
const colors = new Set(map.objects.filter((o) => o.type === 'container').map((o) => o.color));
check(cmaps.size === colors.size, '每种颜色的集装箱一张颜色贴图', [cmaps.size, colors.size]);

// 碰撞盒：每个道具都有一个和地图尺寸一样的看不见的方块
const boxes = await p.evaluate(() => game.world.colliders.map((b) => [...b.min.toArray(), ...b.max.toArray()]));
let proxyOk = 0, proxyAll = 0;
for (const o of map.objects.filter((q) => ['container', 'jersey'].includes(q.type))) {
  proxyAll++;
  const e = expect(o);
  const w = o.type === 'jersey' ? (o.alongX ? 2.4 : 0.5) : e.w, d = o.type === 'jersey' ? (o.alongX ? 0.5 : 2.4) : e.d;
  const h = o.type === 'jersey' ? 0.85 : e.h;
  if (boxes.some((b) => near(b[0], e.x - w / 2, 0.01) && near(b[3], e.x + w / 2, 0.01) && near(b[2], e.z - d / 2, 0.01)
    && near(b[5], e.z + d / 2, 0.01) && near(b[1], e.y, 0.01) && near(b[4], e.y + h, 0.01))) proxyOk++;
}
check(proxyOk === proxyAll, '集装箱、隔离墩的碰撞盒和换模型前的方块一样', [proxyOk, proxyAll]);
// 沙袋墙挡人的方块（#132）：每道一个，长 len、高 h，厚度取墙底（叠起来的两道一样厚，墙上没有能站的台阶）
const sbBoxes = map.objects.filter((q) => q.type === 'sandbags').map((o) => {
  const y = o.y || 0;
  const c = o.h >= 2 ? 0.1 : 0.01;   // 单边收坡的出生点掩体（#191）截面不对称，挡人的方块中心偏一点
  const b = boxes.find((b) => near((b[0] + b[3]) / 2, o.x, c) && near((b[2] + b[5]) / 2, o.z, c) && near(b[1], y, 0.01) && near(b[4], y + (o.h || 0.9), 0.01));
  if (!b) return null;
  const [along, across] = o.alongZ ? [b[5] - b[2], b[3] - b[0]] : [b[3] - b[0], b[5] - b[2]];
  return near(along, o.len, 0.01) && across > 0.85 && across < (o.h ? 1.5 : 1.3) ? +across.toFixed(2) : null;
});
check(sbBoxes.every((v) => v), '沙袋墙挡人的方块：长 len、高 0.9（高墙按 h）、厚度取墙底', sbBoxes);
const stacks = map.objects.filter((q) => q.type === 'sandbags' && sbUpper(q)).map((o) =>
  sbBoxes[map.objects.filter((q) => q.type === 'sandbags').indexOf(o)] === sbBoxes[map.objects.filter((q) => q.type === 'sandbags').findIndex((q) => sbKey(q) === sbKey(o) && !sbUpper(q))]);
check(stacks.every(Boolean), '叠起来的两道沙袋墙挡人的方块一样厚', stacks);
// 挡子弹：在墙前 1.5 米朝墙打水平射线，低处打得到（墙底），墙顶上方 0.15 米打不到
const shots2 = await p.evaluate((objs) => objs.map((o) => {
  const ray = new THREE.Raycaster();
  const res = [];
  for (const h of [0.2, (o.top || 0.9) + 0.15]) {
    const from = o.alongZ ? new THREE.Vector3(o.x - 1.5, (o.y || 0) + h, o.z) : new THREE.Vector3(o.x, (o.y || 0) + h, o.z - 1.5);
    const dir = o.alongZ ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    ray.set(from, dir); ray.far = 3;
    res.push(ray.intersectObjects(game.world.shootables, false).length > 0);
  }
  return res;
}), map.objects.filter((q) => q.type === 'sandbags' && !sbUpper(q)).map((o) => ({ ...o, top: o.h || (sbTall(o) ? 1.8 : 0.9) })));
check(shots2.every(([lo, hi]) => lo && !hi), '沙袋墙挡子弹：墙底打得到，墙头上方打不到', shots2);

const shots = [
  ['container', -4, 19, 0.75, -0.05],
  ['container-door', 14, 1.5, 2.2, -0.05],
  ['platform', 1, 11, 0, 0.05],
  ['jersey', 2, 9.6, 0.3, -0.45],
  ['sandbag', 0, 10.5, Math.PI, -0.2],
  ['drums', -12, 3.8, 0.95, -0.3],
  ['crates', -15, -16.3, 0, -0.25],
  ['brick', 0, 18.5, 0, -0.05],
  ['deck', 0, 0, 0, -0.1],
];
for (const [name, x, z, yaw, pitch] of shots) {
  await p.evaluate(([x, z, yaw, pitch]) => {
    const pl = game.player;
    pl.position.set(x, 0, z); pl.yaw = yaw; pl.pitch = pitch;
    pl.update(0, game.input);
  }, [x, z, yaw, pitch]);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: path.join(dir, `${name}.png`) });
  console.log('截图', path.relative(process.cwd(), path.join(dir, `${name}.png`)));
}

check(g.problems.length === 0, '控制台没有报错', g.problems.slice(0, 3));
await g.close();
console.log(fails ? `失败 ${fails} 项` : '全部通过');
process.exit(fails ? 1 : 0);
