// 地图布局的回归测试（#180）：maps/ 下每张地图跑一遍 tools/map-check.mjs
// （出生点、巡逻点不卡住、走得到，碰撞盒不明显穿插；俯视图在 tools/out/map/）。改地图、改碰撞、改寻路都会碰到
// 用法（在仓库根目录）：node tools/tests/map-layout.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

let fails = 0;
for (const f of fs.readdirSync('maps').filter((x) => x.endsWith('.json')).sort()) {
  const r = spawnSync(process.execPath, ['tools/map-check.mjs', '--map', `maps/${f}`], { encoding: 'utf8', timeout: 240000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const ok = r.status === 0;
  if (!ok) fails++;
  console.log(ok ? 'PASS' : 'FAIL', `map-check ${f}`, ok ? '' : JSON.stringify(out.trim().split('\n').slice(-8)));
}
console.log(fails ? `失败 ${fails} 项` : '全部通过');
process.exit(fails ? 1 : 0);
