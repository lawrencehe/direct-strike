
// 找模型里"叠在同一个平面上"的三角面：同朝向、平面间距小于 gap、在平面里真的有重叠面积（不是只挨着边）
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

export async function readTris(file) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(file);
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const M = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const name = prim.getMaterial()?.getName() || '', pos = prim.getAttribute('POSITION'), idx = prim.getIndices();
      const P = [];
      for (let i = 0; i < pos.getCount(); i++) { const v = pos.getElement(i, []); P.push([M[0]*v[0]+M[4]*v[1]+M[8]*v[2]+M[12], M[1]*v[0]+M[5]*v[1]+M[9]*v[2]+M[13], M[2]*v[0]+M[6]*v[1]+M[10]*v[2]+M[14]]); }
      const n = idx ? idx.getCount() : P.length;
      for (let i = 0; i + 2 < n; i += 3) out.push({ mat: name, node: node.getName(), p: [0, 1, 2].map((k) => P[idx ? idx.getScalar(i + k) : i + k]) });
    }
  }
  return out;
}

// 两个平面里的三角形（各自往里缩 shrink 米）有没有重叠：分离轴
function overlap2(A, B, shrink) {
  for (const [T, U] of [[A, B], [B, A]]) for (let i = 0; i < 3; i++) {
    const a = T[i], b = T[(i + 1) % 3], c = T[(i + 2) % 3];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0]; const l = Math.hypot(nx, ny); if (l < 1e-9) return false; nx /= l; ny /= l;
    const side = (c[0] - a[0]) * nx + (c[1] - a[1]) * ny;      // T 在这条边的哪一侧
    const s = Math.sign(side) || 1;
    // U 全在另一侧（留 2 × shrink 的余量）就是分开的
    if (U.every((q) => ((q[0] - a[0]) * nx + (q[1] - a[1]) * ny) * s < 2 * shrink)) return false;
  }
  return true;
}

// pairs(a.mat, b.mat) → 要不要查这一对；返回 [{ a, b, gap, at }]
export function coplanar(tris, { gap = 0.0006, shrink = 0.002, want = () => true } = {}) {
  const groups = new Map();
  for (const t of tris) {
    const [a, b, c] = t.p;
    const u = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], v = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
    const n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
    const len = Math.hypot(...n); if (len < 1e-8) continue;
    const ax = n.map((x) => Math.abs(x / len)).findIndex((x) => x > 0.9999); if (ax < 0) continue;   // 只查横平竖直的面（墙、楼板）
    const o = [0, 1, 2].filter((k) => k !== ax);
    t.d = a[ax]; t.q = t.p.map((p) => [p[o[0]], p[o[1]]]);
    t.lo = [0, 1].map((k) => Math.min(...t.q.map((q) => q[k]))); t.hi = [0, 1].map((k) => Math.max(...t.q.map((q) => q[k])));
    const key = ax + ':' + Math.sign(n[ax]);
    (groups.get(key) || groups.set(key, []).get(key)).push(t);
  }
  const found = [];
  for (const list of groups.values()) {
    list.sort((p, q) => p.d - q.d);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].d - list[i].d < gap; j++) {
      const p = list[i], q = list[j];
      if (!want(p.mat, q.mat)) continue;
      if (p.hi[0] <= q.lo[0] + shrink || q.hi[0] <= p.lo[0] + shrink || p.hi[1] <= q.lo[1] + shrink || q.hi[1] <= p.lo[1] + shrink) continue;
      if (!overlap2(p.q, q.q, shrink)) continue;
      const at = [0, 1, 2].map((k) => (p.p[0][k] + p.p[1][k] + p.p[2][k]) / 3);
      found.push({ a: p.mat, b: q.mat, gap: q.d - p.d, at });
    }
  }
  return found;
}
