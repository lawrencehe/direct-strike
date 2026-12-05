// 下蹲掩体的针对性测试（#224）：下蹲掩体高 1.2 米（docs/maps.md 的"掩体和障碍物"）
// 对每段下蹲掩体（沙袋墙 h=1.2、东道的油桶堆）的两面：人站在墙后半米，沿墙取中段几个位置（离墙头 1.15 米以内不算），
// 对面平地上的敌人（眼睛 1.6，和 NPC 一样）在 4 / 8 / 15 / 25 米外、正对和斜 25° 看过来：
// - 蹲着（头 1.05）：视线被这段掩体挡住
// - 站起来（眼睛 1.6、胸口 1.35）：视线不被这段掩体挡住（6 米以外的敌人）
// 只算这段掩体自己挡没挡（看命中点在不在它的范围里），别的东西挡住不算。高处（箱顶、平台）的敌人不管。
// 用法（在仓库根目录）：node tools/tests/cover.mjs
import fs from 'node:fs';
import path from 'node:path';
import { openGame, OUT } from '../lib/game-page.mjs';

const dir = path.join(OUT, 'tests/cover');
fs.mkdirSync(dir, { recursive: true });
const map = JSON.parse(fs.readFileSync('maps/yard.json', 'utf8')).layout;
// 每段掩体：中心、沿 x 的长度、沿 z 的厚度（范围用来判断命中点是不是打在它上面）
const covers = map.objects.filter((o) => o.type === 'sandbags' && o.h === 1.2 && !o.alongZ)
  .map((o) => ({ id: o.id, x: o.x, z: o.z, len: o.len, dep: 1.1 }));
const drums = map.objects.filter((o) => o.type === 'barrelLying' && o.y === 0.6);
if (drums.length) {
  const xs = drums.map((o) => o.x), zs = drums.map((o) => o.z);
  covers.push({ id: '油桶堆 ' + drums.map((o) => o.id).join('/'), x: (Math.min(...xs) + Math.max(...xs)) / 2, z: zs.reduce((a, b) => a + b) / zs.length, len: Math.max(...xs) - Math.min(...xs) + 0.9, dep: 0.7 });   // 上层的桶身东西向
}
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = true; for (const b of game.bots.bots) { b.pos.set(0, 0, 0); b.update = () => false; } });
check(covers.length >= 7, '地图里有下蹲掩体（4 段新沙袋、SB2、SB3、油桶堆）', covers.map((c) => c.id));

const res = await p.evaluate((covers) => {
  const ray = new THREE.Raycaster();
  const out = [];
  for (const c of covers) {
    const inside = (pt) => Math.abs(pt.x - c.x) <= c.len / 2 + 0.15 && Math.abs(pt.z - c.z) <= c.dep / 2 + 0.15 && pt.y <= 1.35;
    // 视线是否被这段掩体挡住：从 a 到 b 打射线，有命中点在掩体范围里（别的东西先挡住不算，只看这段掩体）
    const blocked = (a, b) => {
      const d = b.clone().sub(a), len = d.length();
      ray.set(a, d.normalize()); ray.far = len - 0.05;
      return ray.intersectObjects(game.world.shootables, false).some((h) => inside(h.point));
    };
    const r = { id: c.id, crouchSeen: [], standHidden: [] };
    for (const side of [-1, 1]) {
      // 沿墙取中段的几个位置：沙袋墙下宽上窄，顶层比底层短，墙头最后一米斜着看会从矮的那头擦过去（本来就这样），不算
      const half = Math.max(0, c.len / 2 - 1.15);
      for (const off of [-half, 0, half]) {
        const f = off, px = c.x + off, pz = c.z + side * (c.dep / 2 + 0.5);
        for (const D of [4, 8, 15, 25]) for (const ang of [0, 25, -25]) {
          const t = ang * Math.PI / 180, ex = px + Math.sin(t) * (D + c.dep + 0.5), ez = pz - side * Math.cos(t) * (D + c.dep + 0.5);
          const eye = new THREE.Vector3(ex, 1.6, ez);
          const tag = [side > 0 ? '南面' : '北面', f, D, ang].join(' ');
          if (!blocked(eye, new THREE.Vector3(px, 1.05, pz))) r.crouchSeen.push(tag);
          if (D >= 6 && (blocked(eye, new THREE.Vector3(px, 1.6, pz)) || blocked(eye, new THREE.Vector3(px, 1.35, pz)))) r.standHidden.push(tag);
        }
      }
    }
    out.push(r);
  }
  return out;
}, covers);
for (const r of res) {
  check(r.crouchSeen.length === 0, r.id + ' 蹲着被挡住', r.crouchSeen.slice(0, 6));
  check(r.standHidden.length === 0, r.id + ' 站起来胸口以上露出来', r.standHidden.slice(0, 6));
}

// 截图：几个下蹲掩体，从对面站着看
for (const c of covers) {
  const name = c.id.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'drums';
  await p.evaluate(([x, z, tx, tz]) => {
    const pl = game.player;
    pl.position.set(x, 0, z);
    pl.yaw = Math.atan2(-(tx - x), -(tz - z));
    pl.pitch = -0.12;
    pl.update(0, game.input);
  }, [c.x + 1.5, c.z + (c.z < 0 ? 6 : -6), c.x, c.z]);
  await p.waitForTimeout(900);
  await p.screenshot({ path: path.join(dir, name + '.png') });
}
console.log('截图', path.relative(process.cwd(), dir));
check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
process.exit(fails ? 1 : 0);
