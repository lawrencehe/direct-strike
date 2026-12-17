// ============================================================
// NPC 寻路（#92）：把地图划成格子，用 A* 算路径
//
// 为什么要它：NPC 原来朝目标直线走，两个箱子夹出的凹角（比如卡车和集装箱拼成的 L 形）挡在中间时，
//   直线方向两边都是墙，往哪边"绕一下"都出不去，就卡死在角里。
//
// 格子：
//   每 nav.cell 米一个格点，格点上能不能站人按真实碰撞盒算（和 physics.js、tools/map-check.mjs 同一套规则）：
//   NPC 的脚放在这里，比脚底高不超过 stepHeight 的东西能直接踩上去（台阶、平台的楼梯；竖直的梯子另外连边，见下），
//   再往上一个身高之内不能有东西。半径比 NPC 实际的大 nav.margin，路线离墙留一点余量，不贴着墙蹭。
//   同一个格点可以有几层（地面、平台顶上），所以一个"节点"是 (列, 行, 高度)。
//   只保留从地面能走到的节点（箱子顶上上不去的不算）。走下平台边缘是允许的（掉下去），爬上去只能走台阶或梯子。
//   梯子（#144）：格子连不上竖直的梯子，所以每道梯子在"梯子脚下"和"箱顶上梯子那头"两个节点之间加一对边（上、下各一条），
//   这条边记在 ladderLink 里，算出的路线上经过梯子的那个点带 ladder、climb（1 往上 / -1 往下），NPC 走到那里就切成爬梯子（bots.js）。
//   跳（#223）：一步跨不上去、但不高于 jumpStep 的东西（轮胎、两层弹药箱这类障碍物）可以跳上去。这种边多算 jumpCost 米，
//   绕得开就绕；记在 jumpLink 里，路线上跳上去落脚的那个点带 jump，NPC 走到它跟前就起跳（bots.js 的 steer）。跳下来不用跳，和走下平台边一样。
//
// A*（A-star）：从起点往外一圈圈试，每次先展开"已走的路 + 到终点的直线估计"最小的那个格子，
//   碰到终点就停，沿记下的来路倒推回去就是最短路。估计值不会高估真实距离，所以找到的一定是最短的；
//   又因为优先往终点方向试，比漫无目的地往外扩快得多。
//
// 拉直：A* 的路是一格一格的锯齿，先去掉同方向的中间点，再从当前点往后找"直线走得过去"的最远的点，
//   最后剩下几个拐角，NPC 一个拐角一个拐角地走。
// ============================================================
Game.Nav = (function () {
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

  // 二叉堆（A* 的待展开列表，按 f 值从小到大取）
  class Heap {
    constructor() { this.ids = []; this.keys = []; }
    get size() { return this.ids.length; }
    push(id, key) {
      const ids = this.ids, keys = this.keys;
      let i = ids.length;
      ids.push(id); keys.push(key);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (keys[p] <= key) break;
        ids[i] = ids[p]; keys[i] = keys[p]; i = p;
      }
      ids[i] = id; keys[i] = key;
    }
    pop() {
      const ids = this.ids, keys = this.keys;
      const top = ids[0], lastId = ids.pop(), lastKey = keys.pop();
      const n = ids.length;
      if (n) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= n) break;
          if (c + 1 < n && keys[c + 1] < keys[c]) c++;
          if (keys[c] >= lastKey) break;
          ids[i] = ids[c]; keys[i] = keys[c]; i = c;
        }
        ids[i] = lastId; keys[i] = lastKey;
      }
      return top;
    }
  }

  class Grid {
    // colliders：world.colliders（Box3 数组）；opts：{ cell, radius, height, step, support, ladders }
    // radius 是留了余量的半径（离墙远一点），support 是 NPC 真实的半径，脚底下踩着什么按它算（见 standAt）
    // ladders：world.ladders（#144），每道梯子连一对上下的边
    // jumpStep：跳得上去的最大高度（比脚底高多少，#223），0 = 不会跳；jumpCost：跳一次当成多走几米
    // dropSafe / dropCost：往下掉超过 dropSafe 米（会摔伤，#329）当成多走 dropCost 米
    constructor(colliders, { cell, radius, height, step, support = radius, ladders = [], jumpStep = 0, jumpCost = 0, dropSafe = Infinity, dropCost = 0 }) {
      const t0 = performance.now();
      Object.assign(this, { cell, radius, height, step, support, jumpStep, jumpCost, dropSafe, dropCost });
      this.jumpLink = new Set();
      // 地面本身（顶面在 0）不算障碍；范围取其余碰撞盒的外包，限制在 ±150 米内
      this.solid = colliders.filter((c) => c.max.y > 0.001).filter((c) => c.max.x - c.min.x < 300 && c.max.z - c.min.z < 300);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const c of this.solid) {
        x0 = Math.min(x0, c.min.x); x1 = Math.max(x1, c.max.x);
        z0 = Math.min(z0, c.min.z); z1 = Math.max(z1, c.max.z);
      }
      if (!this.solid.length) { x0 = z0 = -20; x1 = z1 = 20; }
      x0 = Math.max(x0, -150); z0 = Math.max(z0, -150); x1 = Math.min(x1, 150); z1 = Math.min(z1, 150);
      this.x0 = x0; this.z0 = z0;
      this.nx = Math.ceil((x1 - x0) / cell) + 1;
      this.nz = Math.ceil((z1 - z0) / cell) + 1;

      // 每个格点附近可能碰到的碰撞盒（外扩半径 + 一格），查询时只看这几个
      const reach = radius + cell;
      this.near = new Array(this.nx * this.nz);
      for (let k = 0; k < this.near.length; k++) this.near[k] = null;
      this.solid.forEach((c, idx) => {
        const i0 = Math.max(0, Math.floor((c.min.x - reach - x0) / cell)), i1 = Math.min(this.nx - 1, Math.ceil((c.max.x + reach - x0) / cell));
        const j0 = Math.max(0, Math.floor((c.min.z - reach - z0) / cell)), j1 = Math.min(this.nz - 1, Math.ceil((c.max.z + reach - z0) / cell));
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          const k = j * this.nx + i;
          (this.near[k] || (this.near[k] = [])).push(idx);
        }
      });

      // 节点：(列, 行, 高度)。layers[列行] = 这一格的节点编号列表
      this.ni = []; this.nj = []; this.nh = [];
      this.layers = new Map();
      this.edges = [];   // edges[id] = [邻居 id, 代价, 邻居 id, 代价, ...]
      const stack = [];
      const visit = (i, j, y, jump = false) => {
        if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
        const h = this.standAt(x0 + i * cell, z0 + j * cell, y, this.radius, this.support, jump ? this.jumpStep : this.step);
        if (h === null) return -1;
        let id = this.nodeAt(i, j, h);
        if (id < 0) {
          id = this.ni.length;
          this.ni.push(i); this.nj.push(j); this.nh.push(h);
          const k = j * this.nx + i;
          const l = this.layers.get(k);
          if (l) l.push(id); else this.layers.set(k, [id]);
          stack.push(id);
        }
        return id;
      };
      // 种子：所有站得住的地面格点（地图里可能有几块互不相通的区域，各自都要有）
      for (let i = 0; i < this.nx; i++) for (let j = 0; j < this.nz; j++) visit(i, j, 0);
      // 梯子顶上（箱顶，离箱壁 0.55 米）也当种子：箱顶上只有爬梯子才上得去
      const spot = (l, off) => [Math.round((l.x + l.nx * off - x0) / cell), Math.round((l.z + l.nz * off - z0) / cell)];
      for (const l of ladders) visit(...spot(l, -0.55), l.top);
      while (stack.length) {
        const id = stack.pop();
        const i = this.ni[id], j = this.nj[id], h = this.nh[id];
        const out = [];
        const ok = [];
        for (let d = 0; d < 8; d++) {
          const [di, dj] = DIRS[d];
          // 斜着走：两个直角方向都要走得通，不切墙角
          if (d >= 4 && !(ok[di > 0 ? 0 : 1] && ok[dj > 0 ? 2 : 3])) continue;
          let nb = visit(i + di, j + dj, h), jump = false;
          // 走不上去就试试跳（只试直的四个方向，跳上去的点比脚底高出一步以上才算跳）
          if (nb < 0 && d < 4 && this.jumpStep > this.step) {
            nb = visit(i + di, j + dj, h, true);
            jump = nb >= 0 && this.nh[nb] > h + this.step + 0.01;
            if (nb >= 0 && !jump) nb = -1;
          }
          ok[d] = nb >= 0 && !jump;
          if (nb >= 0) {
            // 往下掉超过 dropSafe 米会摔伤（#329）：多算 dropCost 米，有梯子、楼梯就走梯子、楼梯，没别的路照样跳
            out.push(nb, cell * (d >= 4 ? Math.SQRT2 : 1) + (jump ? this.jumpCost : 0) + (h - this.nh[nb] > this.dropSafe ? this.dropCost : 0));
            if (jump) this.jumpLink.add(id * 1e6 + nb);
          }
        }
        this.edges[id] = out;
      }
      // 梯子的边：脚下（离箱壁 0.65 米的地面节点）↔ 箱顶（离箱壁 0.55 米）。代价按爬的高度算贵一点，平路绕得过去就不爬
      this.ladderLink = new Map();
      for (const l of ladders) {
        const pick = (off, y) => {
          const [i, j] = spot(l, off);
          for (let r = 0; r <= 3; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
            const id = this.nodeAt(i + di, j + dj, y);
            if (id >= 0) return id;
          }
          return -1;
        };
        const a = pick(0.65, l.y0), b = pick(-0.55, l.top);
        if (a < 0 || b < 0) continue;
        const cost = (l.top - l.y0) * 2 + 1;
        this.edges[a].push(b, cost); this.edges[b].push(a, cost);
        this.ladderLink.set(a * 1e6 + b, { ladder: l, climb: 1 });
        this.ladderLink.set(b * 1e6 + a, { ladder: l, climb: -1 });
      }
      this.count = this.ni.length;
      this.covers = this.findCovers();
      this.g = new Float32Array(this.count);
      this.from = new Int32Array(this.count);
      this.stamp = new Uint32Array(this.count);   // 第几次搜索碰过这个节点，省得每次清空数组
      this.closed = new Uint32Array(this.count);
      this.search = 0;
      this.buildMs = performance.now() - t0;
    }

    // 从高度 y 走到 (x, z) 后脚踩在多高；站不下（撞墙、头顶有东西）返回 null。
    // 比脚底高 step 以内的顶面能踩上去，所以台阶和平台楼梯算得出来。
    // 脚底下踩着哪个面按真实半径（support）算，和 physics.js 一样：只要身体的方块压到台阶边就踩上去了。
    // 以前按加了余量的半径算，窄台阶（以前集装箱的钢楼梯，每级深 0.35，#141）上会以为站在高一级上，
    // 算出一步跨不上去的路（NPC 在第 4 级，路线却从"第 5 级"往箱顶走，走下台阶撞墙）。
    // 挡路的只算踩不上去的东西（比脚底高出 step 以上）；踩得上去的矮台阶不挡，走过去会自动上台阶，也和 physics.js 一样
    standAt(x, z, y, radius = this.radius, support = radius === this.radius ? this.support : radius, step = this.step) {
      const i = Math.round((x - this.x0) / this.cell), j = Math.round((z - this.z0) / this.cell);
      if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return null;
      const list = this.near[j * this.nx + i];
      if (!list) return 0;
      const S = this.solid;
      let top = 0;
      for (const k of list) {
        const b = S[k];
        if (x + support > b.min.x && x - support < b.max.x && z + support > b.min.z && z - support < b.max.z &&
            b.max.y <= y + step + 0.01 && b.max.y > top) top = b.max.y;
      }
      for (const k of list) {
        const b = S[k];
        if (x + radius > b.min.x && x - radius < b.max.x && z + radius > b.min.z && z - radius < b.max.z &&
            b.max.y > top + 0.01 && b.min.y < top + this.height) {
          // 比脚底高、但在 step 以内又不在脚底下的（离得近的台阶）：踩得上去，不算挡路
          if (b.max.y <= top + step + 0.01 && b.min.y <= top + 0.01) continue;
          return null;
        }
      }
      return top;
    }

    // 贴着掩体的点（#223，bots.js 的 findCover 用）：每 0.5 米取一个能站的点，离它 radius + 0.25 米以内有个东西
    //   顶面比脚底高 1.0 ~ 1.45 米 → 下蹲掩体（kind 'crouch'），高 1.8 米以上 → 站立掩体（'stand'）。
    // 这里只看"旁边有没有这么高的东西"，挡不挡得住某个方向的敌人交战时再用视线检查（mgr.coverTest）
    findCovers() {
      const out = [], S = this.solid, reach = this.radius + 0.25;
      for (let id = 0; id < this.ni.length; id++) {
        const i = this.ni[id], j = this.nj[id], h = this.nh[id];
        if (i % 2 || j % 2) continue;
        const list = this.near[j * this.nx + i];
        if (!list) continue;
        const x = this.x0 + i * this.cell, z = this.z0 + j * this.cell;
        const lows = [], talls = [];
        for (const k of list) {
          const b = S[k];
          const dx = Math.max(b.min.x - x, 0, x - b.max.x), dz = Math.max(b.min.z - z, 0, z - b.max.z);
          if (Math.hypot(dx, dz) > reach) continue;
          const top = b.max.y - h;
          if (top >= 1.0 && top <= 1.45 && b.min.y < h + 1.0) lows.push(b.max.y);
          else if (top >= 1.8 && b.min.y < h + 1.5) talls.push(b);
        }
        // 低的那块上面还叠着高的（地图边上的围墙分成上下两段碰撞盒），是墙不是下蹲掩体
        if (lows.some((y) => !talls.some((b) => b.min.y <= y + 0.05))) out.push({ x, y: h, z, kind: 'crouch' });
        if (talls.length) out.push({ x, y: h, z, kind: 'stand' });
      }
      return out;
    }

    nodeAt(i, j, h) {
      const l = this.layers.get(j * this.nx + i);
      if (l) for (const id of l) if (Math.abs(this.nh[id] - h) < 0.05) return id;
      return -1;
    }

    // 离 (x, y, z) 最近的节点（一圈圈往外找，最远 maxDist 米）；高度差大的（另一层）算远一点
    nearest(x, y, z, maxDist = 2) {
      const ci = Math.round((x - this.x0) / this.cell), cj = Math.round((z - this.z0) / this.cell);
      const R = Math.ceil(maxDist / this.cell);
      let best = -1, bestD = Infinity;
      for (let r = 0; r <= R; r++) {
        for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;   // 只看这一圈
          const l = this.layers.get(j * this.nx + i);
          if (!l || i < 0 || i >= this.nx) continue;
          for (const id of l) {
            const dx = this.x0 + i * this.cell - x, dz = this.z0 + j * this.cell - z;
            const d = Math.hypot(dx, dz) + Math.abs(this.nh[id] - y) * 3;
            if (d < bestD) { bestD = d; best = id; }
          }
        }
        if (best >= 0 && bestD <= r * this.cell) break;   // 再往外的一圈不会更近了
      }
      return best;
    }

    // 从 a 直线走到 b 走不走得通（脚从 a.y 开始，沿途按台阶规则上下）。
    // by：b 的高度。给了就要求走到头正好站在这一层——楼板底下能走人的地方（哨所的小楼，#324），
    // 直线从一楼走到"二楼那个点"的正下方不算走到了，不然拉直会把楼梯那几个拐角抄掉，NPC 走到楼板底下就以为到了
    walkable(ax, ay, az, bx, bz, by = null) {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(len / (this.cell * 0.5)));
      let y = ay;
      for (let s = 1; s <= n; s++) {
        const t = s / n;
        const h = this.standAt(ax + (bx - ax) * t, az + (bz - az) * t, y);
        if (h === null) return false;
        y = h;
      }
      return by === null || Math.abs(y - by) < 0.05;
    }

    // A*：从 from 到 to 的路径（拉直后的拐角点数组 [{x, y, z}, ...]，最后一个是终点）。走不到返回 null。
    // 终点不在可走的格子上（贴着箱子、在墙里）时，改去 snap 米内最近的可走点
    // avoid：危险点数组（#216），周围 nav.dangerRadius 米走起来更贵，有别的路就绕开；没有就不影响
    findPath(from, to, snap = 3, avoid = null) {
      const N = Game.Config.bots.nav, R = N.dangerRadius;
      const risky = (x, z) => avoid.some((p) => Math.hypot(p.x - x, p.z - z) < R);
      // 拉直时不能抄近路穿过危险点
      const cuts = (a, b) => {
        const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5);
        for (let i = 1; i < n; i++) if (risky(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return true;
        return false;
      };
      const s = this.nearest(from.x, from.y || 0, from.z, 2);
      const e = this.nearest(to.x, to.y || 0, to.z, snap);
      if (s < 0 || e < 0) return null;
      const { ni, nj, nh, edges, g, from: prev, stamp, closed, cell } = this;
      const id = ++this.search;
      const ei = ni[e], ej = nj[e];
      const H = (n) => {   // 八方向的直线估计（不会高估）
        const dx = Math.abs(ni[n] - ei), dz = Math.abs(nj[n] - ej);
        return cell * (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz));
      };
      const open = new Heap();
      g[s] = 0; prev[s] = -1; stamp[s] = id;
      open.push(s, H(s));
      let found = false;
      while (open.size) {
        const n = open.pop();
        if (closed[n] === id) continue;
        closed[n] = id;
        if (n === e) { found = true; break; }
        const out = edges[n];
        for (let k = 0; k < out.length; k += 2) {
          const m = out[k];
          if (closed[m] === id) continue;
          const ng = g[n] + out[k + 1] * (avoid && risky(this.x0 + ni[m] * cell, this.z0 + nj[m] * cell) ? 1 + N.dangerCost : 1);
          if (stamp[m] !== id || ng < g[m]) {
            stamp[m] = id; g[m] = ng; prev[m] = n;
            open.push(m, ng + H(m));
          }
        }
      }
      if (!found) return null;

      // 倒推出格点路径，去掉同方向的中间点只留拐角
      const raw = [];
      for (let n = e; n >= 0; n = prev[n]) raw.push(n);
      raw.reverse();
      const pt = (n) => ({ x: this.x0 + ni[n] * cell, y: nh[n], z: this.z0 + nj[n] * cell });
      const link = (a, b) => this.ladderLink.get(a * 1e6 + b) || (this.jumpLink.has(a * 1e6 + b) ? { jump: true } : null);
      const corners = [raw[0]];
      for (let k = 1; k < raw.length - 1; k++) {
        const a = raw[k - 1], b = raw[k], c = raw[k + 1];
        if (ni[b] - ni[a] !== ni[c] - ni[b] || nj[b] - nj[a] !== nj[c] - nj[b] || nh[b] !== nh[a] || link(a, b) || link(b, c)) corners.push(b);
      }
      if (raw.length > 1) corners.push(raw[raw.length - 1]);

      // 经过梯子的点（梯子另一头）带上 ladder、climb
      const pts = corners.map((n, k) => {
        const q = pt(n), L = k > 0 && link(corners[k - 1], n);
        if (L && L.ladder) { q.ladder = L.ladder; q.climb = L.climb; }
        if (L && L.jump) q.jump = true;
        return q;
      });
      // 拉直：从当前点往后找直线走得通的最远拐角；不能越过梯子，也不能越过梯子前面那个点（梯子脚下 / 箱顶上梯子那头）
      const out = [];
      let a = { x: from.x, y: from.y || 0, z: from.z };
      let k = 0;
      while (k < pts.length) {
        let far = k;
        let li = k;
        while (li < pts.length && !pts[li].ladder) li++;
        const last = li < pts.length ? li - 1 : pts.length - 1;
        for (let m = last; m > k; m--) {
          if (this.walkable(a.x, a.y, a.z, pts[m].x, pts[m].z, pts[m].y) && !(avoid && cuts(a, pts[m]))) { far = m; break; }
        }
        out.push(pts[far]);
        a = pts[far];
        k = far + 1;
      }
      return out;
    }
  }

  return { Grid };
})();
