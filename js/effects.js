// ============================================================
// 短暂的视觉效果：NPC 的弹道轨迹（曳光）、枪口火光、血、爆炸，子弹打中墙和道具的弹孔、尘土、碎屑（#259）
// 每个效果有一个寿命，寿命内逐渐变透明，到期自动删除。
//
// 血分三层：
//   血雾   中弹瞬间的一小团（Sprite）
//   血滴   飞出去受重力下落的小点，落地时留下血迹（一个 Points 共用，不产生额外绘制调用）
//   血泊   尸体下面慢慢渗开的一滩（平铺在地面的贴图，半径随时间变大）
// ============================================================
const _exit = new THREE.Vector3();
const _p = new THREE.Vector3(), _v = new THREE.Vector3(), _r = new THREE.Vector3(), _s = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _c = new THREE.Color(), _c2 = new THREE.Color(), _gray = new THREE.Color(0.55, 0.53, 0.5);
const _spark = new THREE.Color(1, 0.75, 0.35), _fallback = new THREE.Color(0.4, 0.4, 0.4);

Game.Effects = class Effects {
  constructor(scene, colliders = []) {
    this.scene = scene;
    this.colliders = colliders;
    this.items = [];
    this.flashMat = new THREE.SpriteMaterial({
      map: Game.Effects.flashTexture(), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.buildDroplets();
    this.stains = [];
    this.props = [];       // 打飞的头盔（#116）
    this.camera = null;    // main.js 设置：血雾按距离放大用
    this.stainGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.buildHoles();
    this.buildChips();
  }

  // 弹孔贴图（#259）：中间黑洞，外面一圈碎裂的深色边、几道放射状小裂纹、最外面一圈淡淡的擦痕。
  // 程序画（特效不走 Blender），随机转角和大小，一张就看不出重复
  static holeTexture() {
    if (Game.Effects._holeTex) return Game.Effects._holeTex;
    const s = 128, h = s / 2, c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    const blob = (r, jitter, n) => {
      g.beginPath();
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2, rr = r * (1 - jitter / 2 + Math.random() * jitter);
        g.lineTo(h + Math.cos(a) * rr, h + Math.sin(a) * rr);
      }
      g.fill();
    };
    // 擦痕：外圈几团很淡的灰
    const scuff = g.createRadialGradient(h, h, s * 0.12, h, h, s * 0.48);
    scuff.addColorStop(0, 'rgba(30,27,24,0.45)'); scuff.addColorStop(1, 'rgba(30,27,24,0)');
    g.fillStyle = scuff; blob(s * 0.47, 0.35, 18);
    // 放射状裂纹
    g.strokeStyle = 'rgba(15,13,12,0.75)'; g.lineCap = 'round';
    for (let i = 0, n = 6 + Math.floor(Math.random() * 3); i < n; i++) {
      const a = Math.random() * Math.PI * 2, r1 = s * (0.26 + Math.random() * 0.16);
      g.lineWidth = 1 + Math.random() * 1.5;
      g.beginPath(); g.moveTo(h + Math.cos(a) * s * 0.12, h + Math.sin(a) * s * 0.12);
      const b = a + (Math.random() - 0.5) * 0.5;
      g.lineTo(h + Math.cos(b) * r1, h + Math.sin(b) * r1); g.stroke();
    }
    // 碎裂的边：参差的深灰
    g.fillStyle = 'rgba(38,34,31,0.92)'; blob(s * 0.2, 0.55, 14);
    // 黑洞，边缘带一点渐变
    const core = g.createRadialGradient(h, h, 0, h, h, s * 0.13);
    core.addColorStop(0, 'rgba(4,4,4,1)'); core.addColorStop(0.75, 'rgba(8,8,8,1)'); core.addColorStop(1, 'rgba(20,18,16,0.9)');
    g.fillStyle = core; blob(s * 0.13, 0.25, 12);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    Game.Effects._holeTex = tex;
    return tex;
  }

  // ---------- 弹孔（#259） ----------
  // 贴在静止物体上的弹孔都在这一个 InstancedMesh 里：每个 2 个三角面，全部一次绘制。环形缓冲，满了覆盖最早的
  buildHoles() {
    const cap = Game.Config.impactFx.holeMax;
    this.holeMat = new THREE.MeshBasicMaterial({
      map: Game.Effects.holeTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.holeMat, cap);
    this.holes.count = 0;
    this.holes.frustumCulled = false;   // 弹孔散在全图，单个网格的包围球不对
    this.holes.renderOrder = Game.Config.graphics.decals.order.hole;   // 静态贴片之后、烟和血雾之前画（world.js 的"贴片怎么画"，#358）
    this.holes.userData.isDecal = true;
    this.holeNext = 0;
    this.scene.add(this.holes);
  }

  // 弹孔的世界矩阵：贴在 point，朝 normal，绕法线随机转、随机大小
  static holeMatrix(out, point, normal, size) {
    _q.setFromUnitVectors(_z, normal);
    _q2.setFromAxisAngle(_z, Math.random() * Math.PI * 2);
    _q.multiply(_q2);
    _exit.copy(point).addScaledVector(normal, 0.004);
    return out.compose(_exit, _q, _s.set(size, size, size));
  }

  addHole(point, normal) {
    const [a, b] = Game.Config.impactFx.holeSize;
    const i = this.holeNext;
    this.holeNext = (i + 1) % this.holes.instanceMatrix.count;
    this.holes.setMatrixAt(i, Game.Effects.holeMatrix(_m, point, normal, a + Math.random() * (b - a)));
    this.holes.count = Math.max(this.holes.count, i + 1);
    this.holes.instanceMatrix.needsUpdate = true;
  }

  clearHoles() {
    this.holes.count = 0;
    this.holeNext = 0;
  }

  // ---------- 碎屑和火星（#259） ----------
  // 和血滴一样一个 Points 共用（一次绘制），每粒自带颜色（按被打中的表面，火星是亮橙）
  buildChips() {
    const cap = this.chipCap = 160;
    this.chipPos = new Float32Array(cap * 3).fill(-999);
    this.chipVel = new Float32Array(cap * 3);
    this.chipCol = new Float32Array(cap * 3);
    this.chipLife = new Float32Array(cap);
    this.chipNext = 0;
    this.chipAlive = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.chipPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.chipCol, 3));
    this.chipMesh = new THREE.Points(geo, new THREE.PointsMaterial({
      size: Game.Config.impactFx.chipSize, sizeAttenuation: true, vertexColors: true,
      map: Game.Effects.smokeTexture(), alphaTest: 0.35,   // 圆点，不是方块
    }));
    this.chipMesh.frustumCulled = false;
    this.scene.add(this.chipMesh);
  }

  emitChip(p, v, col, life) {
    const i = this.chipNext, j = i * 3;
    this.chipNext = (i + 1) % this.chipCap;
    this.chipPos[j] = p.x; this.chipPos[j + 1] = p.y; this.chipPos[j + 2] = p.z;
    this.chipVel[j] = v.x; this.chipVel[j + 1] = v.y; this.chipVel[j + 2] = v.z;
    this.chipCol[j] = col.r; this.chipCol[j + 1] = col.g; this.chipCol[j + 2] = col.b;
    this.chipLife[i] = life;
    this.chipAlive = this.chipCap;
    this.chipMesh.geometry.attributes.color.needsUpdate = true;
  }

  updateChips(dt) {
    if (!this.chipAlive) return;
    const P = this.chipPos, V = this.chipVel, L = this.chipLife, g = 11 * dt;
    let alive = 0;
    for (let i = 0; i < this.chipCap; i++) {
      if (L[i] <= 0) continue;
      L[i] -= dt;
      const j = i * 3;
      V[j + 1] -= g;
      P[j] += V[j] * dt; P[j + 1] += V[j + 1] * dt; P[j + 2] += V[j + 2] * dt;
      if (L[i] <= 0 || P[j + 1] < 0 || (V[j + 1] < 0 && this.boxAt(P[j], P[j + 1], P[j + 2]))) {
        L[i] = 0; P[j + 1] = -999; continue;
      }
      alive++;
    }
    this.chipAlive = alive;
    this.chipMesh.geometry.attributes.position.needsUpdate = true;
  }

  // 子弹打中墙、道具、地面：一小团尘土 + 几粒碎屑（金属换成火星、再闪一下）。弹孔另由 addHole 贴
  // point 打中的点，normal 表面朝外的法线，dir 子弹方向，color 表面颜色（THREE.Color），metal 是不是金属
  impact(point, normal, dir, color, metal = false) {
    const fx = Game.Config.impactFx;
    _p.copy(point).addScaledVector(normal, 0.05);
    // 尘土：表面颜色往浅灰拉一半（扬起的灰比表面亮、颜色淡，红漆集装箱冒的不该是粉的），远了按距离放大
    _c.copy(color).lerp(_gray, 0.5);
    let k = 1;
    if (this.camera) k = Math.max(1, this.camera.position.distanceTo(point) * fx.dustMinAngle / fx.dust);
    if (!metal || Math.random() < 0.6) {
      this.puff(_p, Game.Effects.smokeTexture(), {
        size: fx.dust * k, grow: fx.dustGrow * k, rise: 0.25, life: fx.dustLife, color: _c.getHex(), opacity: fx.dustOpacity,
      });
    }
    if (metal) {
      const s = this.puff(_p, Game.Effects.flashTexture(), { size: 0.12 * k, life: 0.06, additive: true });
      s.material.color.setHex(0xffd090);
    }
    // 碎屑：沿表面法线弹出来，往子弹的反射方向偏一点
    const [n0, n1] = fx.chips, n = n0 + Math.floor(Math.random() * (n1 - n0 + 1));
    _r.copy(dir).reflect(normal);
    for (let i = 0; i < n; i++) {
      const spark = metal && i % 2 === 0;
      const sp = fx.chipSpeed * (0.4 + Math.random()) * (spark ? 1.6 : 1);
      _v.copy(normal).multiplyScalar(0.6).addScaledVector(_r, 0.5);
      _v.x += (Math.random() - 0.5) * 0.9; _v.y += Math.random() * 0.7; _v.z += (Math.random() - 0.5) * 0.9;
      _v.normalize().multiplyScalar(sp);
      if (spark) this.emitChip(_p, _v, _spark, fx.chipLife * 0.35);
      else {
        _c2.copy(color).multiplyScalar(0.55 + Math.random() * 0.35);   // 碎屑比表面暗一点，带点深浅
        this.emitChip(_p, _v, _c2, fx.chipLife);
      }
    }
  }

  // 被打中表面大致是什么样（#259）：color = 材质颜色 × 贴图的平均色，metal = metalness × 金属度贴图的平均值
  // （glb 的材质 metalness 常是 1、靠贴图分区，只看 metalness 会把沙袋也当金属）。按材质算一次存起来
  static surfaceInfo(material) {
    const m = Array.isArray(material) ? material[0] : material;
    if (!m) return { color: _fallback, metal: 0 };
    if (m.userData.impact) return m.userData.impact;
    const color = m.color ? m.color.clone() : _fallback.clone();
    const avg = Game.Effects.textureAverage(m.map);
    if (avg) {
      if (m.map.encoding === THREE.sRGBEncoding) avg.convertSRGBToLinear();
      color.multiply(avg);
    }
    let metal = m.metalness || 0;
    const mm = metal && Game.Effects.textureAverage(m.metalnessMap);
    if (mm) metal *= mm.b;                    // glTF 的金属度在 B 通道
    return (m.userData.impact = { color, metal });
  }

  // 贴图缩到 8×8 求平均色；读不了（还没加载、跨域）返回 null
  static textureAverage(tex) {
    const img = tex && tex.image;
    if (!img || !(img.width || img.videoWidth)) return null;
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 8;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data;
      let r = 0, gg = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4 * 255;
      return new THREE.Color(r / n, gg / n, b / n);
    } catch (e) { return null; }
  }

  // 枪口火焰贴图：中心发白、向外变橙的星形（玩家和 NPC 共用）
  static flashTexture() {
    if (Game.Effects._flashTex) return Game.Effects._flashTex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,220,1)');
    grad.addColorStop(0.3, 'rgba(255,190,80,0.9)');
    grad.addColorStop(1, 'rgba(255,120,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? 12 : 32;
      g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    g.fill();
    Game.Effects._flashTex = new THREE.CanvasTexture(c);
    return Game.Effects._flashTex;
  }

  static bloodTexture() {
    if (!Game.Effects._bloodTex) Game.Effects._bloodTex = Game.Textures.softDisc('rgba(140,10,10,0.9)', 'rgba(90,0,0,0)');
    return Game.Effects._bloodTex;
  }

  static smokeTexture() {
    if (!Game.Effects._smokeTex) Game.Effects._smokeTex = Game.Textures.softDisc('rgba(255,255,255,0.85)', 'rgba(255,255,255,0)');
    return Game.Effects._smokeTex;
  }

  // 血迹贴图：一大块不规则的血，外面溅几个小点。画几张随机用，看起来不重复
  static stainTextures() {
    if (Game.Effects._stainTex) return Game.Effects._stainTex;
    const make = () => {
      const s = 256, c = document.createElement('canvas');
      c.width = c.height = s;
      const g = c.getContext('2d');
      g.fillStyle = 'rgb(58,3,5)';
      // 用多个偏移的圆叠成不规则的边缘
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2, d = Math.random() * s * 0.2;
        const r = s * (0.08 + Math.random() * 0.13);
        g.beginPath(); g.arc(s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, r, 0, Math.PI * 2); g.fill();
      }
      for (let i = 0; i < 22; i++) {
        const a = Math.random() * Math.PI * 2, d = s * (0.3 + Math.random() * 0.18);
        g.beginPath(); g.arc(s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, 1 + Math.random() * 5, 0, Math.PI * 2); g.fill();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    };
    Game.Effects._stainTex = [make(), make(), make()];
    return Game.Effects._stainTex;
  }

  // 爆炸焦痕
  static scorchTexture() {
    if (!Game.Effects._scorchTex) {
      Game.Effects._scorchTex = Game.Textures.softDisc('rgba(10,10,10,0.95)', 'rgba(10,10,10,0)');
      Game.Effects._scorchTex.encoding = THREE.sRGBEncoding;
    }
    return Game.Effects._scorchTex;
  }

  tracer(from, to) {
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const mat = new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.items.push({ obj: line, life: 0.08, max: 0.08 });
  }

  muzzleFlash(pos) {
    const sprite = new THREE.Sprite(this.flashMat.clone());
    sprite.position.copy(pos);
    sprite.scale.setScalar(0.45);
    this.scene.add(sprite);
    this.items.push({ obj: sprite, life: 0.05, max: 0.05 });
  }

  // 一张会扩大、上升、淡出的 Sprite：血雾、爆炸火球和爆炸烟都用它
  puff(pos, tex, { size = 1, grow = 0, rise = 0, life = 0.3, color = 0xffffff, additive = false, opacity = 1 } = {}) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false, color,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    sprite.position.copy(pos);
    sprite.scale.setScalar(size);
    sprite.material.rotation = Math.random() * Math.PI * 2;
    this.scene.add(sprite);
    this.items.push({ obj: sprite, life, max: life, grow, rise, opacity });
    return sprite;
  }

  // 血雾远了按距离放大，保证在屏幕上至少占 hitFx.mistMinAngle 的视角（#116）。没有相机时不放大
  mistScale(pos, size) {
    if (!this.camera) return 1;
    const min = this.camera.position.distanceTo(pos) * Game.Config.hitFx.mistMinAngle;
    return Math.max(1, min / size);
  }

  // 打中 NPC 时冒出的一小团血雾
  bloodPuff(pos, size = 0.25 + Math.random() * 0.15, life = 0.25, { rise = 0, opacity = 1 } = {}) {
    const k = this.mistScale(pos, size);
    this.puff(pos, Game.Effects.bloodTexture(), { size: size * k, grow: size * k * 1.2, life, rise, opacity });
  }

  // 中弹没死：入口一小团血雾，子弹穿出去的背后再冒一小股，加少量血滴
  bloodHit(point, dir) {
    this.bloodPuff(point);
    const s = Game.Config.hitFx.exitMist;
    this.bloodPuff(_exit.copy(point).addScaledVector(dir, 0.22), s * (0.8 + Math.random() * 0.4), 0.35, { opacity: 0.8 });
    this.spray(point, dir, 7, 2.2);
  }

  // 打死：更大的一团，血滴也多。
  // 爆头时头后面再叠几团血雾，停留更久、慢慢往下沉，一眼认得出是爆头（#116）
  bloodBurst(point, dir, head) {
    this.bloodPuff(point, head ? 0.6 : 0.42, head ? 0.45 : 0.35);
    this.spray(point, dir, head ? 46 : 22, head ? 4.6 : 3);
    if (!head) return;
    const fx = Game.Config.hitFx, [a, b] = fx.headMist;
    for (let i = 0; i < 3; i++) {
      _exit.copy(point).addScaledVector(dir, 0.15 + i * 0.18);
      _exit.x += (Math.random() - 0.5) * 0.12; _exit.y += (Math.random() - 0.5) * 0.12; _exit.z += (Math.random() - 0.5) * 0.12;
      this.bloodPuff(_exit, a + Math.random() * (b - a), fx.headMistLife * (0.7 + i * 0.15), { rise: -0.12, opacity: 0.85 - i * 0.15 });
    }
  }

  // 尸体伤口往外流：按时间连续冒血滴
  bleed(pos, dt, rate = 16) {
    this.bleedAcc = (this.bleedAcc || 0) + rate * dt;
    const n = Math.floor(this.bleedAcc);
    this.bleedAcc -= n;
    for (let i = 0; i < n; i++) {
      this.emitDrop(pos.x, pos.y, pos.z, (Math.random() - 0.5) * 1.2, Math.random() * 1.2, (Math.random() - 0.5) * 1.2);
    }
  }

  // 大部分顺着子弹方向喷出去，少量往回溅
  spray(point, dir, count, speed) {
    for (let i = 0; i < count; i++) {
      const s = (Math.random() < 0.22 ? -0.5 : 1) * speed * (0.35 + Math.random());
      this.emitDrop(point.x, point.y, point.z,
        dir.x * s + (Math.random() - 0.5) * speed * 0.7,
        dir.y * s + (Math.random() - 0.2) * speed * 0.6,
        dir.z * s + (Math.random() - 0.5) * speed * 0.7);
    }
  }

  // ---------- 打飞的头盔（#116） ----------
  // mesh 已经在世界坐标（中心在 pos）；简单刚体：重力、翻滚，碰到平面弹几下停住，
  // 撞到集装箱侧面就弹回来。和尸体一样留 ragdoll.corpseTime 秒，最后沉进地里移除
  flyingProp(mesh, pos, dir, baseVel) {
    const fx = Game.Config.hitFx, r = (a) => a[0] + Math.random() * (a[1] - a[0]);
    const h = new THREE.Vector3(dir.x, 0, dir.z);
    if (h.lengthSq() < 1e-6) h.set(0, 0, 1);
    h.normalize().multiplyScalar(r(fx.helmetPush));
    const vel = h.setY(r(fx.helmetLift));
    if (baseVel) vel.add(baseVel);
    const spin = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(r(fx.helmetSpin));
    mesh.position.copy(pos);
    mesh.geometry.computeBoundingSphere();
    this.scene.add(mesh);
    this.props.push({ mesh, vel, spin, radius: mesh.geometry.boundingSphere.radius * 0.6, age: 0, resting: false });
    while (this.props.length > 12) this.removeProp(this.props.shift());
  }

  updateProps(dt) {
    if (!this.props.length) return;
    const g = Game.Config.ragdoll.gravity, fx = Game.Config.hitFx;
    const life = Game.Config.ragdoll.corpseTime, sinkAt = life - 1.2;
    for (const p of this.props) {
      p.age += dt;
      const m = p.mesh;
      if (p.age > sinkAt) { m.position.y -= 0.5 * dt; continue; }
      if (p.resting) continue;
      p.vel.y -= g * dt;
      const ox = m.position.x, oz = m.position.z;
      m.position.addScaledVector(p.vel, dt);
      // 撞到箱子侧面：退回去，水平速度反向衰减
      const c = this.boxAt(m.position.x, m.position.y, m.position.z);
      if (c && m.position.y < c.max.y - 0.15) {
        m.position.x = ox; m.position.z = oz;
        p.vel.x *= -0.3; p.vel.z *= -0.3;
      }
      const ground = this.groundAt(m.position.x, m.position.z, m.position.y + 0.3) + p.radius;
      if (m.position.y < ground) {
        m.position.y = ground;
        if (p.vel.y < -1.2) {
          p.vel.y *= -fx.helmetBounce;
          p.vel.x *= 0.5; p.vel.z *= 0.5;
          p.spin.multiplyScalar(0.5);
        } else {
          p.vel.set(0, 0, 0);
          p.resting = true;
        }
      }
      const w = p.spin.length();
      if (w > 1e-3 && !p.resting) m.rotateOnWorldAxis(_exit.copy(p.spin).divideScalar(w), w * dt);
    }
    for (let i = this.props.length - 1; i >= 0; i--) {
      if (this.props[i].age >= life) this.removeProp(this.props.splice(i, 1)[0]);
    }
  }

  removeProp(p) {
    this.scene.remove(p.mesh);
    p.mesh.geometry.dispose();
    p.mesh.material.dispose();
  }

  // ---------- 血滴 ----------
  buildDroplets() {
    const cap = this.dropCap = 400;
    this.dropPos = new Float32Array(cap * 3).fill(-999);
    this.dropVel = new Float32Array(cap * 3);
    this.dropLife = new Float32Array(cap);
    this.dropNext = 0;
    this.dropAlive = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.dropPos, 3));
    this.dropMesh = new THREE.Points(geo, new THREE.PointsMaterial({
      map: Game.Effects.bloodTexture(), color: 0xc01515, size: 0.075, sizeAttenuation: true,
      transparent: true, depthWrite: false, alphaTest: 0.08,
    }));
    this.dropMesh.frustumCulled = false;
    this.scene.add(this.dropMesh);
  }

  emitDrop(x, y, z, vx, vy, vz) {
    const i = this.dropNext;
    this.dropNext = (i + 1) % this.dropCap;
    this.dropPos[i * 3] = x; this.dropPos[i * 3 + 1] = y; this.dropPos[i * 3 + 2] = z;
    this.dropVel[i * 3] = vx; this.dropVel[i * 3 + 1] = vy; this.dropVel[i * 3 + 2] = vz;
    this.dropLife[i] = 2.5;
    this.dropAlive = this.dropCap;     // 有活动血滴就要逐个检查
  }

  updateDroplets(dt) {
    if (!this.dropAlive) return;
    const P = this.dropPos, V = this.dropVel, L = this.dropLife;
    const g = 11 * dt;
    let alive = 0;
    for (let i = 0; i < this.dropCap; i++) {
      if (L[i] <= 0) continue;
      L[i] -= dt;
      const j = i * 3;
      V[j + 1] -= g;
      P[j] += V[j] * dt; P[j + 1] += V[j + 1] * dt; P[j + 2] += V[j + 2] * dt;
      const c = this.boxAt(P[j], P[j + 1], P[j + 2]);
      if (c || L[i] <= 0) {
        // 落到平面上：一部分留下一小点血迹
        if (c && P[j + 1] > c.max.y - 0.25 && Math.random() < 0.5) {
          this.addStain(P[j], c.max.y, P[j + 2], 0.025 + Math.random() * 0.06, { life: 18 });
        }
        L[i] = 0;
        P[j + 1] = -999;
        continue;
      }
      alive++;
    }
    this.dropAlive = alive;
    this.dropMesh.geometry.attributes.position.needsUpdate = true;
  }

  boxAt(x, y, z) {
    for (const c of this.colliders) {
      if (x > c.min.x && x < c.max.x && y > c.min.y && y < c.max.y && z > c.min.z && z < c.max.z) return c;
    }
    return null;
  }

  // (x, z) 处 y 以下最高的表面高度
  groundAt(x, z, y) {
    let top = -Infinity;
    for (const c of this.colliders) {
      if (x >= c.min.x && x <= c.max.x && z >= c.min.z && z <= c.max.z && c.max.y <= y && c.max.y > top) top = c.max.y;
    }
    return top === -Infinity ? 0 : top;
  }

  // ---------- 血迹、血泊、焦痕 ----------
  // radius 是最终半径；spread > 0 时用这么多秒慢慢渗开
  addStain(x, y, z, radius, { life = 25, spread = 0, tex = null, opacity = 0.95 } = {}) {
    const textures = Game.Effects.stainTextures();
    const mat = new THREE.MeshStandardMaterial({
      map: tex || textures[Math.floor(Math.random() * textures.length)],
      transparent: true, depthWrite: false, roughness: 0.28, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    mat.opacity = opacity;
    const mesh = new THREE.Mesh(this.stainGeo, mat);
    mesh.position.set(x, y + 0.008, z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.receiveShadow = true;
    const size = radius * 2 / 0.7;      // 贴图里的血只占中间约 70%
    mesh.scale.setScalar(spread ? size * 0.12 : size);
    this.scene.add(mesh);
    this.stains.push({ mesh, life, max: life, size, spread, age: 0, opacity });
    while (this.stains.length > 70) this.removeStain(this.stains.shift());
    return mesh;
  }

  // 尸体下面的血泊：根据脚下平台大小收一收，不要悬空挂在集装箱边上
  bloodPool(pos, radius) {
    const y = this.groundAt(pos.x, pos.z, pos.y + 0.4);
    let r = radius;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const dx = Math.cos(a), dz = Math.sin(a);
      for (let d = 0.2; d <= radius; d += 0.2) {
        if (this.groundAt(pos.x + dx * d, pos.z + dz * d, y + 0.01) < y - 0.01) { r = Math.min(r, d); break; }
      }
    }
    return this.addStain(pos.x, y, pos.z, Math.max(0.2, r), { life: 30, spread: 6 });
  }

  removeStain(s) {
    this.scene.remove(s.mesh);
    s.mesh.material.dispose();
  }

  updateStains(dt) {
    for (const s of this.stains) {
      s.life -= dt;
      s.age += dt;
      if (s.spread) {
        // 先快后慢地渗开
        const p = Math.min(1, s.age / s.spread);
        s.mesh.scale.setScalar(s.size * (0.12 + 0.88 * (1 - (1 - p) ** 3)));
      }
      if (s.life < 3) s.mesh.material.opacity = s.opacity * Math.max(0, s.life / 3);
      if (s.life <= 0) this.removeStain(s);
    }
    this.stains = this.stains.filter((s) => s.life > 0);
  }

  // ---------- 爆炸 ----------
  explosion(pos) {
    const smoke = Game.Effects.smokeTexture();
    this.puff(pos, Game.Effects.flashTexture(), { size: 3.6, grow: 5, life: 0.22, additive: true });
    this.puff(pos, smoke, { size: 2.2, grow: 5, life: 0.28, additive: true, color: 0xff9a40 });
    for (let i = 0; i < 9; i++) {
      const p = pos.clone();
      p.x += (Math.random() - 0.5) * 1.6; p.z += (Math.random() - 0.5) * 1.6; p.y += Math.random() * 0.9;
      const c = 0x20 + Math.floor(Math.random() * 0x28);
      this.puff(p, smoke, {
        size: 1.2 + Math.random(), grow: 1.2 + Math.random(), rise: 0.7 + Math.random() * 0.9,
        life: 1.3 + Math.random() * 1.1, color: (c << 16) | (c << 8) | c, opacity: 0.85,
      });
    }
    this.addStain(pos.x, this.groundAt(pos.x, pos.z, pos.y + 0.3), pos.z, 1.1, { life: 30, tex: Game.Effects.scorchTexture(), opacity: 0.8 });
  }

  // 闪光弹：一团纯白的光
  flashBang(pos) {
    this.puff(pos, Game.Effects.smokeTexture(), { size: 5, grow: 12, life: 0.3, additive: true });
  }

  update(dt) {
    for (const it of this.items) {
      it.life -= dt;
      it.obj.material.opacity = Math.max(0, it.life / it.max) * (it.opacity === undefined ? 1 : it.opacity);
      if (it.grow) it.obj.scale.addScalar(it.grow * dt);
      if (it.rise) it.obj.position.y += it.rise * dt;
      if (it.life <= 0) this.dispose(it);
    }
    this.items = this.items.filter((it) => it.life > 0);
    this.updateDroplets(dt);
    this.updateChips(dt);
    this.updateStains(dt);
    this.updateProps(dt);
  }

  clear() {
    this.items.forEach((it) => this.dispose(it));
    this.items = [];
    this.stains.forEach((s) => this.removeStain(s));
    this.stains = [];
    this.props.forEach((p) => this.removeProp(p));
    this.props = [];
    this.dropLife.fill(0);
    this.dropPos.fill(-999);
    this.dropAlive = 0;
    this.dropMesh.geometry.attributes.position.needsUpdate = true;
    this.chipLife.fill(0);
    this.chipPos.fill(-999);
    this.chipAlive = 0;
    this.chipMesh.geometry.attributes.position.needsUpdate = true;
    this.clearHoles();
  }

  // 第一次出现新材质时要现编译着色器，会卡一下，而第一次通常就是第一次击杀。开局先编译好
  precompile(renderer, camera) {
    const pos = camera.position.clone();
    this.addStain(pos.x, -50, pos.z, 1, { life: 1 });
    this.puff(new THREE.Vector3(pos.x, -50, pos.z), Game.Effects.smokeTexture(), { life: 0.01 });
    renderer.compile(this.scene, camera);
    this.removeStain(this.stains.pop());
    this.dispose(this.items.pop());
  }

  dispose(it) {
    this.scene.remove(it.obj);
    if (it.obj.geometry && !it.obj.isSprite) it.obj.geometry.dispose();
    it.obj.material.dispose();
  }
};
