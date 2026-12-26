// 贴片闪烁专项测试之一（#355、#358，负责人定：贴图后闪烁是研发时的特别关注项）：不开游戏，直接查 assets/maps/*/props/ 下每个模型的几何。
// 贴片 = 登记在 js/config.js 的 graphics.decals.materials 里的材质（污渍、字、喷漆、破损、弹坑），是浮在模型面外一两毫米的面片。
// 贴片不写深度、互相之间靠画的先后分（world.js 的"贴片怎么画"），所以贴片和贴片叠着、离得多近都没关系；只剩"贴片对模型面"靠深度，查这一样：
//   1. 贴片离它底下的模型面 0.8 毫米以上（太近多半是压缩时坐标量化把它挪过去了：几十米大的模型要用 glb.mjs --float-position）
//   2. 模型里名字像贴片的材质（decal / spray / stain / patch / label / number / salt）都登记了——没登记的会按普通物体画、写深度，离远了闪
//   3. 模型面自己：两层面叠在同一个平面上（方块搭的模型，方块搭接的地方）。只查哨所主楼（WALLS）
// 画面上的检查（真的画出来、挪近裁剪面看哪些像素变）是 tools/tests/decal-flicker.mjs。
// 用法（在仓库根目录）：node tools/tests/decal-geometry.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/game-page.mjs';
import { checker } from '../lib/test-kit.mjs';
import { readTris, coplanar } from '../lib/coplanar.mjs';

// 读游戏的配置（js/config.js 是给浏览器的脚本：往 window.Game 上挂 Config）
const sandbox = { window: {}, navigator: { userAgent: '' }, localStorage: { getItem: () => null, setItem() {} }, location: { search: '', hash: '' }, document: {} };
sandbox.window = sandbox; sandbox.Game = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/config.js'), 'utf8'), sandbox);
const D = (sandbox.Game.Config || sandbox.window.Game.Config).graphics.decals;
const registered = new Set([...Object.keys(D.materials), ...Object.keys(D.split)]);
const LOOKS = /decal|spray|stain|patch|label|number|salt/;
// 模型面叠面要查的模型 → 哪些材质算墙
const WALLS = { 'outpost/props/outpost-building.glb': /plaster|concrete|brick$|roof/, 'depot/props/depot-building.glb': /plaster|concrete|brick$/ };

const kit = checker(), { check } = kit;
const show = (list) => list.slice(0, 4).map((x) => x.a + ' × ' + x.b + ' @ ' + x.at.map((n) => n.toFixed(2)).join(',') + ' 隔 ' + (x.gap * 1000).toFixed(2) + ' 毫米');
let scanned = 0;
const seen = new Set();
const maps = path.join(ROOT, 'assets/maps');
for (const map of fs.readdirSync(maps)) {
  const dir = path.join(maps, map, 'props');
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.glb')).sort()) {
    const name = map + '/props/' + f;
    const tris = await readTris(path.join(dir, f));
    const mats = [...new Set(tris.map((t) => t.mat))];
    for (const m of mats) if (registered.has(m)) seen.add(m);
    const unlisted = mats.filter((m) => LOOKS.test(m) && !registered.has(m));
    if (unlisted.length || mats.some((m) => registered.has(m))) check(unlisted.length === 0, name + '：名字像贴片的材质都登记在 graphics.decals 里', unlisted);
    const isDecal = (m) => !!D.materials[m];   // 要按 UV 拆的材质（卡车的 truck_glass，实物和贴片混着）这里分不开，不查它离底面多远
    if (mats.some(isDecal)) {
      scanned++;
      const near = coplanar(tris, { gap: 0.0008, want: (a, b) => isDecal(a) !== isDecal(b) && !D.split[a] && !D.split[b] });
      check(near.length === 0, name + '：贴片离底下的模型面 0.8 毫米以上', [near.length, ...show(near)]);
    }
    if (WALLS[name]) {
      const re = WALLS[name], walls = coplanar(tris, { want: (a, b) => re.test(a) && re.test(b) });
      check(walls.length === 0, name + '：墙、楼板、屋顶没有两层面叠在同一个平面上（方块搭接的地方只留一层）', show(walls));
    }
  }
}
check(scanned >= 4, '扫到了带贴片的模型', scanned);
const missing = Object.keys(D.materials).filter((m) => !seen.has(m) && !Object.values(D.split).some((s) => s.to === m));
check(missing.length === 0, '配置里登记的贴片材质在模型里都找得到（改了 glb 的材质名会悄悄失效）', missing);
console.log(kit.fails() ? '失败 ' + kit.fails() + ' 项' : '全部通过');
process.exit(kit.fails() ? 1 : 0);
