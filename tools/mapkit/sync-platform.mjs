// 把中央平台的碰撞（assets-src/maps/yard/props/central-platform/build.py 写出的 colliders.json）同步进对应地图的 M1（#283）
// 碰撞是按建模脚本里的尺寸算出来的，改了平台的形体重新跑 build.py，再跑这个，不要手改地图里 M1 的 colliders。
// 用法（在仓库根目录）：node tools/mapkit/sync-platform.mjs [depot]
import fs from 'node:fs';

const map = process.argv[2] || 'yard';
if (!['yard', 'depot'].includes(map)) throw new Error('只支持 yard 或 depot');
const SRC = `assets-src/maps/${map}/props/central-platform/colliders.json`;
const MAP = `maps/${map}.json`;
const cols = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const lines = fs.readFileSync(MAP, 'utf8').split('\n');
const i = lines.findIndex((l) => l.includes('"id": "M1"'));
if (i < 0) throw new Error(MAP + ' 里没有 M1');
let j = i;
if (!/"colliders": \[\] \},?$/.test(lines[i])) {
  while (j < lines.length && !/^\s*\] \},?$/.test(lines[j])) j++;
  if (j >= lines.length) throw new Error('找不到 M1 的 colliders 结尾');
}
const comma = /,\s*$/.test(lines[j]) ? ',' : '';
// 排版和 Blender 地图工具导出的一样（{ "size": [5.7, 1.4, 7.3], ... }），往返导出逐字节相同
const fmt = (c) => '        { ' + JSON.stringify(c).slice(1, -1).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/,(-?\d)/g, ', $1') + ' }';
const head = lines[i].replace(/"colliders": \[.*$/, '"colliders": [');
const block = [head, ...cols.map((c, k) => fmt(c) + (k < cols.length - 1 ? ',' : '')), '      ] }' + comma];
lines.splice(i, j - i + 1, ...block);
fs.writeFileSync(MAP, lines.join('\n'));
JSON.parse(fs.readFileSync(MAP, 'utf8'));
console.log('M1 碰撞', cols.length, '个，已写进', MAP);
