// 下蹲掩体的针对性测试（#224）：下蹲掩体高 1.2 米（docs/maps.md 的"掩体和障碍物"）
// 对每段下蹲掩体（沙袋墙 h=1.2、西道 / 东道油桶堆里码两层的每一小堆，#236；A1、A2 的弹药箱堆，#283）的两面：人站在墙后半米，沿墙取中段几个位置（离墙头 1.15 米以内不算），
// 对面平地上的敌人（眼睛 1.6，和 NPC 一样）在 4 / 8 / 15 / 25 米外、正对和斜 25° 看过来（站到场地外面的不算，贴墙那面没有敌人）：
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
// 每段掩体：中心、长边沿哪个轴（axis 'x' / 'z'）、沿长边的长度、厚度（范围用来判断命中点是不是打在它上面）
const covers = map.objects.filter((o) => o.type === 'sandbags' && o.h === 1.2 && !o.alongZ)
  .map((o) => ({ id: o.id, x: o.x, z: o.z, axis: 'x', len: o.len, dep: 1.1 }));
// 油桶堆（#236）：横放的桶按距离（桶心 1 米以内）连成一小堆，码了第二层的那堆算一段下蹲掩体；
// 长边沿上层桶身的方向（上层首尾相接，顶上是一条平的 1.2 米），厚度是整堆的宽
const lying = map.objects.filter((o) => o.type === 'barrelLying');
const group = lying.map((_, i) => i);
const root = (i) => (group[i] === i ? i : (group[i] = root(group[i])));
for (let i = 0; i < lying.length; i++) for (let j = 0; j < i; j++) {
  if (Math.hypot(lying[i].x - lying[j].x, lying[i].z - lying[j].z) < 1) group[root(i)] = root(j);
}
const piles = {};
lying.forEach((o, i) => (piles[root(i)] ||= []).push(o));
for (const pile of Object.values(piles)) {
  const top = pile.filter((o) => o.y === 0.6);
  if (!top.length) continue;
  const axis = Math.abs(Math.sin(top[0].rot ?? 0.4)) < 0.5 ? 'x' : 'z', cross = axis === 'x' ? 'z' : 'x';
  const span = (os, k) => [Math.min(...os.map((o) => o[k])), Math.max(...os.map((o) => o[k]))];
  const [a0, a1] = span(top, axis), [c0, c1] = span(pile, cross);
  covers.push({ id: '油桶堆 ' + pile.map((o) => o.id).join('/'), [axis]: (a0 + a1) / 2, [cross]: (c0 + c1) / 2, axis, len: a1 - a0 + 0.9, dep: c1 - c0 + 0.6 });
}
// 弹药箱堆（#248、#283）：地上的 line 堆（2.2 × 0.76，三层 1.2 米）当一段下蹲掩体查，两面都要挡得住；
// 堆的规则是"乱但不能透"，碰撞每个箱子一个方块，所以这里查的就是箱子之间有没有漏缝。台上的堆（y 不是 0）在高处，不查
for (const o of map.objects.filter((q) => q.type === 'ammoCrates' && q.pile && !q.y)) {
  const turn = Math.abs(Math.sin(o.rot || 0)) > 0.5;
  covers.push({ id: `${o.id} 弹药箱`, x: o.x, z: o.z, axis: turn ? 'z' : 'x', len: 2.2, dep: 0.76 });
}
const B = JSON.parse(fs.readFileSync('maps/yard.json', 'utf8')).bounds;
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => { game.startMode('duel'); game.ui.show(null); game.input.locked = true; for (const b of game.bots.bots) { b.pos.set(0, 0, 0); b.update = () => false; } });
check(covers.length >= 12, '地图里有下蹲掩体（4 段新沙袋、SB2、SB3、西道 / 东道的油桶堆、A1 / A2 弹药箱）', covers.map((c) => c.id));

const res = await p.evaluate(([covers, B]) => {
  const ray = new THREE.Raycaster();
  const out = [];
  for (const c of covers) {
    // u 沿长边、v 沿厚度：长边沿 x 时 (u, v) = (x, z)，沿 z 时 (u, v) = (z, x)
    const zx = c.axis === 'z', U = (pt) => (zx ? pt.z : pt.x), V = (pt) => (zx ? pt.x : pt.z);
    const at = (u, y, v) => (zx ? new THREE.Vector3(v, y, u) : new THREE.Vector3(u, y, v));
    const inside = (pt) => Math.abs(U(pt) - U(c)) <= c.len / 2 + 0.15 && Math.abs(V(pt) - V(c)) <= c.dep / 2 + 0.15 && pt.y <= 1.35;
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
        const f = off, pu = U(c) + off, pv = V(c) + side * (c.dep / 2 + 0.5);
        for (const D of [4, 8, 15, 25]) for (const ang of [0, 25, -25]) {
          const t = ang * Math.PI / 180, eu = pu + Math.sin(t) * (D + c.dep + 0.5), ev = pv - side * Math.cos(t) * (D + c.dep + 0.5);
          const eye = at(eu, 1.6, ev);
          if (eye.x < B.minX + 0.3 || eye.x > B.maxX - 0.3 || eye.z < B.minZ + 0.3 || eye.z > B.maxZ - 0.3) continue;   // 站到场地外面了（贴墙那面）
          const tag = [zx ? (side > 0 ? '东面' : '西面') : (side > 0 ? '南面' : '北面'), f, D, ang].join(' ');
          if (!blocked(eye, at(pu, 1.05, pv))) r.crouchSeen.push(tag);
          if (D >= 6 && (blocked(eye, at(pu, 1.6, pv)) || blocked(eye, at(pu, 1.35, pv)))) r.standHidden.push(tag);
        }
      }
    }
    out.push(r);
  }
  return out;
}, [covers, B]);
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
