// ============================================================
// 子弹穿透（#102）：玩家和 NPC 的子弹共用
//
// 子弹是一条射线。three.js 一次算出它和所有物体的交点（按距离排好），这里从近到远一个个过：
//   - 打到人（NPC 的判定盒、训练场的靶子）就停，伤害按剩下的穿透力打折；
//   - 打到东西，算子弹在里面走了多远（厚度），扣掉「enter + 厚度 × perMeter」（Game.Config.penetration.materials），
//     扣得起就穿过去接着飞，扣不起就停在这个东西上。
// 厚度：从远处沿反方向对这一个物体再打一条射线，碰到的第一个面就是出口（看不见的代理方块只有正面，正着打碰不到背面）。
// 双面的薄片（铁丝网、篷布）反着打碰到的是同一个面，厚度就是 0。
// 物体算哪一类看 userData.pen（world.js 登记）；没写的按 solid，镂空的材质（alphaTest / 透明）按 net。
// ============================================================
Game.Ballistics = (function () {
  const _ray = new THREE.Raycaster();
  const _back = new THREE.Raycaster();
  const _sphere = new THREE.Sphere();
  const _neg = new THREE.Vector3();
  const _from = new THREE.Vector3();
  const HEAD_REACH = 1;   // 头优先（#326）只在打中的那个盒子后面这么多米内找头的盒子：同一个人的盒子不会离得更远

  // 物体算哪一类：body（人，打到就停）或 penetration.materials 里的一项
  function kindOf(obj) {
    const u = obj.userData;
    if (u.part || u.target) return 'body';
    if (u.pen) return u.pen;
    const m = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (m && (m.alphaTest > 0 || m.transparent)) return 'net';
    return 'solid';
  }

  // 从入口 hit 沿 dir 穿过这个物体，出口在哪：{ dist 出口离起点多远, hit 出口（反着打的那条射线上的交点）, ray 那条反向射线 }
  function exitOf(hit, dir) {
    const obj = hit.object;
    const geo = obj.geometry;
    if (!geo) return { dist: hit.distance, hit: null, ray: null };
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    _sphere.copy(geo.boundingSphere).applyMatrix4(obj.matrixWorld);
    const span = _sphere.radius * 2 + 0.01;   // 比物体还长，反向射线的起点一定在物体外面
    _back.set(_from.copy(hit.point).addScaledVector(dir, span), _neg.copy(dir).negate());
    _back.near = 0;
    _back.far = span;
    const back = _back.intersectObject(obj, false).find((h) => hit.instanceId === undefined || h.instanceId === hit.instanceId);
    if (!back) return { dist: hit.distance, hit: null, ray: null };
    return { dist: hit.distance + span - back.distance, hit: back, ray: _back.ray.clone() };
  }

  // 打中人时头优先（#326）：判定盒是挂在骨头上的方块，人前倾时躯干、手臂的盒子会挡在头的盒子前面（从背后看最明显）。
  // 同一条射线只要还穿过同一个人的头部判定盒，就按打中头算。hits 是按距离排好的交点，i 是打中人的那一个；返回该算的那个交点
  function preferHead(hits, i = 0) {
    const first = hits[i];
    if (!first) return first;
    const u = first.object.userData;
    if (!u.bot || u.part === 'head') return first;
    for (let j = i + 1; j < hits.length && hits[j].distance - first.distance < HEAD_REACH; j++) {
      const v = hits[j].object.userData;
      if (v.bot === u.bot && v.part === 'head') return hits[j];
    }
    return first;
  }

  // 打一发：origin / dir（单位向量）是射线，objects 是能打到的东西，power 是这把枪的穿透力（weapons.*.penetration），far 最远多远
  // 返回：
  //   stop     子弹停在哪（打中的人，或者打不穿的东西；飞出去了就是 null）
  //   body     stop 是不是人
  //   stopDist 停下的距离（没停就是 far）
  //   power    停下时（打中人时）还剩多少穿透力；mul = power / 枪的穿透力，打中人时伤害乘它
  //   passes   打穿的东西：[{ hit 入口, exit 出口（反向射线上的交点，可能没有）, exitRay 那条反向射线, dist 入口距离, thick 厚度, after 穿过后剩多少 }]
  function trace(origin, dir, objects, power, far = 120) {
    const M = Game.Config.penetration.materials;
    _ray.set(origin, dir);
    _ray.near = 0;
    _ray.far = far;
    const hits = _ray.intersectObjects(objects, false);
    const passes = [], seen = new Set();
    let left = power;
    const done = (stop, body) => ({ stop, body, stopDist: stop ? stop.distance : far, power: left, mul: power > 0 ? left / power : 0, passes });
    for (const h of hits) {
      const key = h.instanceId === undefined ? h.object.id : h.object.id + ':' + h.instanceId;
      if (seen.has(key)) continue;   // 同一个东西的第二个交点（已经算过厚度了）
      seen.add(key);
      const kind = kindOf(h.object);
      if (kind === 'body') return done(preferHead(hits, hits.indexOf(h)), true);
      const m = M[kind] || M.solid;
      if (m.enter >= left) return done(h, false);
      const ex = exitOf(h, dir);
      const thick = Math.max(0, ex.dist - h.distance);
      const cost = m.enter + thick * m.perMeter;
      if (cost >= left) return done(h, false);
      left -= cost;
      passes.push({ hit: h, exit: ex.hit, exitRay: ex.ray, dist: h.distance, thick, after: left });
    }
    return done(null, false);
  }

  // 子弹飞到 dist 时还剩多少穿透力（NPC 的子弹：先算墙，再看人在哪个距离上，#102）
  function powerAt(result, power, dist) {
    let p = power;
    for (const s of result.passes) if (s.dist < dist) p = s.after;
    return p;
  }

  return { trace, powerAt, kindOf, preferHead };
})();
