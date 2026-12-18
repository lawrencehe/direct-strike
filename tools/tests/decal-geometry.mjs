// 贴片闪烁的专项测试之一（#355，负责人定：贴图后闪烁是研发时的特别关注项）：不开游戏，直接查 assets/maps/*/props/ 下每个带贴片的模型的几何。
// 贴片 = 材质名带 decal / spray / stain / patch / label / number 的面片，贴在底面外一两毫米。两种摆法离远了一定闪（抢深度）：
//   1. 贴片离底面不到 0.8 毫米（多半是压缩时坐标量化把它挪过去了：几十米大的模型要用 glb.mjs --float-position）
//   2. 两片写深度的贴片（decal / patch，MASK 或不透明）搭在一起、前后只隔不到 3 毫米（摆的时候要互相避开）
// 新模型、改过的模型必须是 0。KNOWN 是这条测试加进来之前就有的（货场的三个道具，#357 跟着），只许少不许多；修好一个就把它从 KNOWN 里删掉。
// 画面上的检查（真的画出来、挪近裁剪面看哪些像素变）是 tools/tests/outpost-flicker.mjs。
// 用法（在仓库根目录）：node tools/tests/decal-geometry.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/game-page.mjs';
import { checker } from '../lib/test-kit.mjs';
import { readTris, coplanar } from '../lib/coplanar.mjs';

const KNOWN = {   // 文件 → [离底面太近的对数, 写深度的贴片搭接的对数]
  'yard/props/brick-wall.glb': [6, 2],
  'yard/props/central-platform.glb': [0, 35],
  'yard/props/military-truck.glb': [10, 0],
};
const DECAL = /decal|spray|stain|patch|label|number/, SOLID = /decal|patch/;
const kit = checker(), { check } = kit;
const show = (list) => list.slice(0, 4).map((x) => x.a + ' × ' + x.b + ' @ ' + x.at.map((n) => n.toFixed(2)).join(',') + ' 隔 ' + (x.gap * 1000).toFixed(2) + ' 毫米');
let scanned = 0;
const maps = path.join(ROOT, 'assets/maps');
for (const map of fs.readdirSync(maps)) {
  const dir = path.join(maps, map, 'props');
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.glb')).sort()) {
    const tris = await readTris(path.join(dir, f));
    if (!tris.some((t) => DECAL.test(t.mat))) continue;
    scanned++;
    const name = map + '/props/' + f, [k1, k2] = KNOWN[name] || [0, 0];
    const near = coplanar(tris, { gap: 0.0008, want: (a, b) => DECAL.test(a) !== DECAL.test(b) });
    const lap = coplanar(tris, { gap: 0.003, want: (a, b) => SOLID.test(a) && SOLID.test(b) });
    check(near.length <= k1, name + '：贴片离底面 0.8 毫米以上' + (k1 ? '（已知 ' + k1 + ' 对，#357）' : ''), [near.length, ...show(near)]);
    check(lap.length <= k2, name + '：写深度的贴片互相不搭接' + (k2 ? '（已知 ' + k2 + ' 对，#357）' : ''), [lap.length, ...show(lap)]);
    if (KNOWN[name] && (near.length < k1 || lap.length < k2)) console.log('  ' + name + ' 比 KNOWN 少了（' + near.length + ', ' + lap.length + '），把 KNOWN 改小');
  }
}
check(scanned >= 4, '扫到了带贴片的模型', scanned);
console.log(kit.fails() ? `失败 ${kit.fails()} 项` : '全部通过');
process.exit(kit.fails() ? 1 : 0);
