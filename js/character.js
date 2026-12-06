// ============================================================
// NPC 的外观：加载 glTF 士兵模型、播放动画、摆持枪姿势、挂判定盒
//
// 形象每个 NPC 出生时从 config.js 的 loadout.npc 里随机挑（#90），只挑已经下载好的；都是 Mixamo 骨骼、带待机/走/跑动画。
// 默认的 ukrainian-soldier.glb 的动画是从 init_soldier.glb 移植过来的，加工流程见 assets-src/models/human/ukrainian-soldier/build.sh。
// 持枪姿势不是动画，而是每帧把手臂骨骼"掰"向枪上的握把位置（一个很简单的 IK）。
// 这样换成别的 Mixamo 骨骼模型时，不需要重做持枪动画。
//
// 走路不"滑步"的关键有两点，都在 SoldierModel.setMotion 里：
//   1. 动画不按自己的节奏播，而是由"走过的距离"驱动相位：脚踩地时的速度恰好等于位移速度。
//      走/跑两个动画按速度混合，并对齐脚步相位，所以从走到跑是连续的。
//      每个动画的步幅（一个循环走多远）在加载时自动量出来（measureGait）。
//   2. 腿朝移动方向、上半身扭向瞄准方向。NPC 横移时不再"正面朝你平移"，
//      而是斜着跨步、扭腰举枪；后退时倒放走路动画。原地转身时腿会跟着倒腾几步。
//
// 命中判定不直接打骨骼蒙皮（three.js 的射线不认蒙皮变形），而是在头、躯干、
// 四肢的骨骼上各挂一个看不见的方块，射线打这些方块。userData.part 告诉武器打中了哪里。
//
// 模型加载失败（比如直接双击 index.html 打开）时，退回到用方块拼的小人。
// ============================================================
Game.Character = (function () {
  const cfg = () => Game.Config.character;

  const cache = {};   // 文件路径 → Promise<{ gltf, gait } | null>，同一个模型只下载一次
  const ready = {};   // 文件路径 → { gltf, gait }：已经加载好的形象，NPC 出生时从这里随机挑（gait 是步幅，加载后量出来）

  // 加载一个形象（path 默认是 loadout.npc 里随机的一个）。返回 Promise<boolean>：false 表示加载失败
  function load(path) {
    if (!path) {
      const all = paths();
      path = all[Math.floor(Math.random() * all.length)];
    }
    if (!cache[path]) {
      cache[path] = Game.Assets.ensure(path).then(() => new Promise((resolve) => {
        if (!THREE.GLTFLoader) { resolve(null); return; }
        new THREE.GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(path, (gltf) => {
          gltf.scene.traverse((o) => {
            if (o.isMesh) {
              o.castShadow = o.receiveShadow = true;
              o.frustumCulled = false;   // 蒙皮动起来后包围球不准，关掉以免被误剔除
            }
          });
          resolve({ gltf, gait: measureGait(gltf) });
        }, undefined, (err) => {
          console.warn('NPC 模型加载失败，改用方块小人。用 start.sh 启动本地服务可以解决。', path, err);
          resolve(null);
        });
      }), () => null);
      cache[path].then((r) => { if (r) ready[path] = r; });
    }
    return cache[path].then((r) => !!r);
  }

  // 敌我识别灯（#190，config.squad.iff）：一个小 glb，里面按名字取 strobe / stick 两个物体。所有队友共用网格和材质
  let iff = null, iffLoad = null;
  function loadIff() {
    const I = Game.Config.squad.iff;
    if (!iffLoad) {
      iffLoad = Game.Assets.ensure(I.model).then(() => new Promise((resolve) => {
        if (!THREE.GLTFLoader) { resolve(false); return; }
        new THREE.GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(I.model, (gltf) => {
          // 发光部分不受光照和色调映射影响，晴天也是纯色；壳用模型自带的深色材质
          const glow = new THREE.MeshBasicMaterial({ color: I.color, toneMapped: false });
          const parts = {};
          gltf.scene.traverse((o) => {
            if (!o.isMesh) return;
            if (o.material.name === 'iff_glow') o.material = glow;
            o.userData.shared = true;
            o.castShadow = false;
          });
          for (const o of gltf.scene.children) parts[o.name] = o;
          // 光晕贴图：中间亮、往外淡的圆
          const c = document.createElement('canvas');
          c.width = c.height = 64;
          const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
          gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.75)');
          gr.addColorStop(0.5, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
          const halo = new THREE.SpriteMaterial({
            map: new THREE.CanvasTexture(c), color: I.color, opacity: I.glow.opacity, transparent: true,
            depthWrite: false, toneMapped: false, fog: false,   // 正常混合，不用叠加发光：叠加在天空、浅色墙前面会发白（#214）
          });
          iff = { parts, halo };
          resolve(true);
        }, undefined, (err) => { console.warn('识别灯模型加载失败，队友身上没有灯', err); resolve(false); });
      }), () => false);
    }
    return iffLoad;
  }

  // 所有形象的文件路径
  function paths() { return Object.values(Game.Config.loadout.npc).map((n) => n.model); }

  // 爆头打飞的头盔是不带蒙皮的普通网格（detachHelmet），着色器和人身上的不一样，第一次爆头会现编译卡一下。
  // 形象下载好后先编译一遍（#116）
  function precompileHelmets(renderer, scene, camera) {
    const names = Game.Config.hitFx.helmetMeshes, tmp = [];
    for (const { gltf } of Object.values(ready)) {
      gltf.scene.traverse((o) => {
        if (!o.isSkinnedMesh || !names.includes(o.name)) return;
        const m = new THREE.Mesh(o.geometry, o.material);
        m.position.set(camera.position.x, -50, camera.position.z);
        m.castShadow = true;
        tmp.push(m);
        scene.add(m);
      });
    }
    if (!tmp.length) return;
    renderer.compile(scene, camera);
    for (const m of tmp) scene.remove(m);
  }
  // 已经下载好的有几个、随机挑一个（没有就 null）
  // 返回 [路径, 资源]
  function pick() {
    const list = Object.entries(ready);
    return list.length ? list[Math.floor(Math.random() * list.length)] : null;
  }

  // Mixamo 骨骼名（不带前缀）。不同导出工具的前缀不一样：
  // "mixamorig:Head"、"mixamorigHead"、"Head" 都可能出现，findBone 会挨个试
  const B = {
    head: 'Head', spine: 'Spine1',
    lUpLeg: 'LeftUpLeg', rUpLeg: 'RightUpLeg', lLeg: 'LeftLeg', rLeg: 'RightLeg',
    lArm: 'LeftArm', lFore: 'LeftForeArm', lHand: 'LeftHand',
    rArm: 'RightArm', rFore: 'RightForeArm', rHand: 'RightHand',
  };
  const SPINE_BONES = ['Spine', 'Spine1', 'Spine2'];   // 扭腰时三节脊柱各分担三分之一
  const BONE_PREFIXES = ['mixamorig:', 'mixamorig', 'mixamorig_', ''];
  function findBone(model, name) {
    for (const p of BONE_PREFIXES) {
      const o = model.getObjectByName(p + name);
      if (o) return o;
    }
    return null;
  }

  const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const smoothstep = (a, b, x) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // 量步幅：把走/跑动画从头到尾采样一遍，看脚踩在地上那段时间脚相对身体的水平速度，
  // 这个速度就是动画"本来"的前进速度；乘以时长就是一个循环的步幅。
  // 同时记下左脚迈到最前面的时刻（相位），用来对齐走和跑，混合时两条腿才不会打架。
  function measureGait(gltf) {
    const c = cfg();
    const fallback = {
      walk: { stride: c.walkAnimSpeed * 1.0, footPhase: 0 },
      run: { stride: c.runAnimSpeed * 0.7, footPhase: 0 },
    };
    const foot = findBone(gltf.scene, 'LeftToeBase') || findBone(gltf.scene, 'LeftFoot');
    const hips = findBone(gltf.scene, 'Hips');
    if (!foot || !hips) return fallback;

    const mixer = new THREE.AnimationMixer(gltf.scene);
    const out = {};
    const fp = new THREE.Vector3(), hp = new THREE.Vector3();
    for (const name of ['Walk', 'Run', 'CrouchWalk']) {
      const clip = THREE.AnimationClip.findByName(gltf.animations, name);
      if (!clip) { if (name === 'CrouchWalk') continue; return fallback; }   // 没有下蹲动作的模型（#223）照样能用
      const action = mixer.clipAction(clip);
      action.play();
      const N = 90, dt = clip.duration / N;
      const samples = [];
      for (let i = 0; i <= N; i++) {
        mixer.setTime(i * dt);
        gltf.scene.updateMatrixWorld(true);
        foot.getWorldPosition(fp); hips.getWorldPosition(hp);
        samples.push({ x: fp.x, y: fp.y, z: fp.z, rel: fp.z - hp.z });
      }
      const minY = Math.min(...samples.map((s) => s.y));
      const speeds = [];
      let frontPhase = 0, frontRel = Infinity;
      for (let i = 1; i <= N; i++) {
        const a = samples[i - 1], b = samples[i];
        if (a.y < minY + 0.03 && b.y < minY + 0.03) speeds.push(Math.hypot(b.x - a.x, b.z - a.z) / dt);
        if (b.rel < frontRel) { frontRel = b.rel; frontPhase = i / N; }
      }
      speeds.sort((p, q) => p - q);
      const speed = speeds[Math.floor(speeds.length / 2)] || 0;
      out[name.toLowerCase()] = { stride: speed * clip.duration, footPhase: frontPhase, speed };
      action.stop();
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(gltf.scene);
    if (!(out.walk.stride > 0.3) || !(out.run.stride > 0.3)) return fallback;
    console.info(`NPC 步幅：走 ${out.walk.speed.toFixed(2)} m/s，跑 ${out.run.speed.toFixed(2)} m/s`);
    return out;
  }

  // 判定盒：挂在哪根骨头上、沿骨头方向偏多少、多大、算哪个部位
  // （size 是 [宽, 沿骨头的长, 厚]；大腿和小腿分开挂，站姿弯腿时盒子才贴着腿）
  const HITBOXES = [
    { bone: 'head', offset: 0.13, size: [0.22, 0.26, 0.24], part: 'head' },
    { bone: 'spine', offset: 0.1, size: [0.4, 0.5, 0.28], part: 'body' },
    { bone: 'lUpLeg', offset: 0.22, size: [0.2, 0.46, 0.22], part: 'leg' },
    { bone: 'rUpLeg', offset: 0.22, size: [0.2, 0.46, 0.22], part: 'leg' },
    { bone: 'lLeg', offset: 0.24, size: [0.16, 0.5, 0.18], part: 'leg' },
    { bone: 'rLeg', offset: 0.24, size: [0.16, 0.5, 0.18], part: 'leg' },
    { bone: 'lArm', offset: 0.26, size: [0.12, 0.52, 0.12], part: 'body' },
    { bone: 'rArm', offset: 0.26, size: [0.12, 0.52, 0.12], part: 'body' },
    { bone: 'lFore', offset: 0.14, size: [0.1, 0.28, 0.1], part: 'body' },
    { bone: 'rFore', offset: 0.14, size: [0.1, 0.28, 0.1], part: 'body' },
  ];

  // 枪在身体坐标系里的位置（原点在脚底，面朝 -z）
  const RIFLE_POS = new THREE.Vector3(0.16, 1.3, -0.12);
  // 手枪双手平举在胸前：握把在 (0.08, 1.35, -0.42) 附近，减去握把在枪里的位置就是枪的原点
  const PISTOL_POS = new THREE.Vector3(0.08, 1.4, -0.49);

  // NPC 手里的枪和玩家用同一套（config.js 的 loadout）：每个 NPC 出生时由 bots.js 随机挑一把主武器、一把副武器（#54）。
  // 枪都是 glb 枪模（AK、M4、SG、默认手枪 #106），克隆已经加载好的模型；
  // glb 还没下载完或加载失败时退回方块步枪 / 代码拼的保底手枪（gunmodel.js 的 buildPistol）。
  // 右手握把、左手托哪里，直接用第一人称的握持点（weapon.js 的 Weapon.VIEW[key].right / left），每把枪不用再量一遍。
  // 方块枪的握把在枪里的位置：glb 枪要摆到握把落在同一点，手臂姿势才和方块枪一样
  const BLOCK_GRIP = { rifle: new THREE.Vector3(0.02, -0.1, 0.06), pistol: new THREE.Vector3(0, -0.066, 0.075) };
  // 左手：第一人称是从侧上方托着护木 / 包住握把，第三人称把手往左下挪一点，托在护木下面
  const GUARD_SHIFT = { rifle: new THREE.Vector3(-0.03, -0.06, 0), pistol: new THREE.Vector3(-0.01, -0.004, -0.005) };

  // slot：'rifle' | 'pistol'，key：loadout 里的枪名。返回 { group, muzzle, grip, guard, stockZ, muzzleZ, offset }
  function buildGun(slot, key) {
    const entry = Game.Config.loadout[slot][key];
    const scene = entry && entry.model ? Game.GunModel.loadedGun(entry.model) : null;
    const view = Game.Weapon && Game.Weapon.VIEW[key];
    if (scene && view) return glbGun(slot, scene, view);
    return slot === 'rifle' ? buildRifle() : buildPistol();
  }

  function glbGun(slot, scene, view) {
    const g = scene.clone(true);   // 网格、材质共用缓存，只复制节点
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.shared = true; } });
    g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g);
    const at = (v) => { const o = new THREE.Object3D(); o.position.copy(v); g.add(o); return o; };
    const muzzle = g.getObjectByName('muzzle');
    const grip = at(view.right.pos);
    const guard = at(view.left.pos.clone().add(GUARD_SHIFT[slot]));
    // stockZ / muzzleZ：死后脱手掉落时，布娃娃用这两个点代表整把枪（见 ragdoll.js）
    return { group: g, muzzle, grip, guard, stockZ: box.max.z, muzzleZ: muzzle.position.z, offset: BLOCK_GRIP[slot].clone().sub(view.right.pos) };
  }

  // 默认手枪造一次，之后每个 NPC 克隆
  let pistolProto = null;
  function buildPistol() {
    if (!pistolProto) {
      pistolProto = Game.GunModel.buildPistol();
      pistolProto.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.shared = true; } });
    }
    const g = pistolProto.group.clone(true);
    const at = (x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); g.add(o); return o; };
    const muzzle = at(pistolProto.muzzle.x, pistolProto.muzzle.y, pistolProto.muzzle.z);
    const grip = at(0, -0.066, 0.075);
    const guard = at(-0.01, -0.07, 0.07);   // 左手从另一侧包住握把
    return { group: g, muzzle, grip, guard, stockZ: 0.1, muzzleZ: -0.15 };
  }

  // 两把枪都挂在 parent 下，只显示手上那把。guns = { rifle: key, pistol: key }。返回 { rifle, pistol }
  function buildGuns(parent, riflePos, pistolPos, keys) {
    const guns = { rifle: buildGun('rifle', keys.rifle), pistol: buildGun('pistol', keys.pistol) };
    guns.rifle.group.position.copy(riflePos);
    guns.pistol.group.position.copy(pistolPos);
    for (const g of Object.values(guns)) if (g.offset) g.group.position.add(g.offset);
    guns.pistol.group.visible = false;
    parent.add(guns.rifle.group, guns.pistol.group);
    return guns;
  }

  // 换枪 / 收枪：两种模型共用。key 是 'rifle' | 'pistol'，show = false 表示枪收起来（丢雷时）
  function equip(model, key, show = true) {
    model.rifle = model.guns[key];       // model.rifle 永远指"手上那把"，瞄准、枪口、布娃娃都用它
    for (const [k, g] of Object.entries(model.guns)) g.group.visible = show && k === key;
  }

  // 备用：glb 枪模没加载好时，用几个方块拼一把步枪，返回 { group, muzzle, grip, guard }
  function buildRifle() {
    const dark = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.5, metalness: 0.6 });
    const mid = new THREE.MeshStandardMaterial({ color: 0x45494f, roughness: 0.6, metalness: 0.4 });
    const g = new THREE.Group();
    const part = (w, h, d, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
    };
    part(0.06, 0.08, 0.4, 0, 0, -0.05, mid);        // 机匣
    part(0.03, 0.03, 0.34, 0, 0.015, -0.42, dark);  // 枪管
    part(0.05, 0.05, 0.18, 0, -0.005, -0.3, dark);  // 护木
    part(0.045, 0.14, 0.06, 0, -0.1, -0.1, dark);   // 弹匣
    part(0.04, 0.1, 0.045, 0, -0.08, 0.06, dark);   // 握把
    part(0.05, 0.07, 0.2, 0, -0.01, 0.25, mid);     // 枪托
    part(0.012, 0.03, 0.012, 0, 0.055, -0.22, dark);// 准星
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.015, -0.6); g.add(muzzle);
    const grip = new THREE.Object3D(); grip.position.set(0.02, -0.1, 0.06); g.add(grip);
    const guard = new THREE.Object3D(); guard.position.set(-0.03, -0.05, -0.3); g.add(guard);
    return { group: g, muzzle, grip, guard, stockZ: 0.3, muzzleZ: -0.55 };
  }

  // 让骨头的方向（骨头的局部 Y 轴）指向世界坐标里的 dir
  const _pq = new THREE.Quaternion(), _q = new THREE.Quaternion(), _qt = new THREE.Quaternion();
  const _Y = new THREE.Vector3(0, 1, 0), _Z = new THREE.Vector3(0, 0, 1);
  function aimBone(bone, dir, twist = 0) {
    bone.parent.getWorldQuaternion(_pq);
    _q.setFromUnitVectors(_Y, dir.normalize());
    if (twist) _q.multiply(new THREE.Quaternion().setFromAxisAngle(_Y, twist));
    bone.quaternion.copy(_pq.invert()).multiply(_q);
    bone.updateMatrixWorld(true);
  }

  // 中弹闪红：flash 从 1 往下褪，材质的自发光跟着变（强度在 config.hitFx，#116）
  function applyFlash(model, dt) {
    const fx = Game.Config.hitFx;
    model.flash = Math.max(0, model.flash - dt * fx.flashDecay);
    for (const m of model.flashMats) m.emissive.setRGB(model.flash * fx.flash, 0, 0);
  }

  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
  const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q1 = new THREE.Quaternion(), _e1 = new THREE.Euler();

  // ---------------- glTF 士兵 ----------------
  // 小队对战的出生保护（#191）：身体半透明。只改这个 NPC 自己的材质（flashMats，各自 clone 过的），枪的材质是共用的不动。
  // opacity = 1 恢复原样（记着原来的 transparent / opacity / depthWrite）
  function setGhost(mats, opacity) {
    for (const m of mats) {
      if (!m.userData.solid) m.userData.solid = { transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite };
      const s = m.userData.solid, on = opacity < 1;
      m.transparent = on || s.transparent;
      m.opacity = on ? s.opacity * opacity : s.opacity;
      m.depthWrite = on ? false : s.depthWrite;
      m.needsUpdate = true;
    }
  }

  class SoldierModel {
    constructor(guns, asset, opts = {}) {
      const { gltf } = asset;
      this.gait = asset.gait;
      this.root = new THREE.Group();
      this.root.rotation.order = 'YXZ';
      this.hitMeshes = [];
      this.flashMats = [];

      const model = THREE.SkeletonUtils.clone(gltf.scene);
      model.traverse((o) => {
        if (o.isMesh) {
          o.material = o.material.clone();   // 每个 NPC 自己的材质，受伤闪红互不影响
          this.flashMats.push(o.material);
        }
      });
      this.root.add(model);
      this.armature = model;

      this.bones = {};
      const missing = [];
      for (const [k, name] of Object.entries(B)) {
        this.bones[k] = findBone(model, name);
        if (!this.bones[k]) missing.push(name);
      }
      this.spine = SPINE_BONES.map((n) => findBone(model, n)).filter(Boolean);
      if (missing.length && !SoldierModel.warned) {
        SoldierModel.warned = true;
        console.warn('NPC 模型里找不到这些骨骼，持枪姿势和判定盒会不完整：', missing.join(', '));
      }

      // 动画：所有动作同时播放，用权重混合。走/跑/蹲着走的时间不让 mixer 推进（timeScale 0），
      // 而是每帧按走过的距离算出相位，直接设置 action.time。跳也是按离地的时间直接设置。
      // 下蹲、跳（#223）：CrouchIdle / CrouchWalk / Jump 三段，模型里没有就不蹲不跳（判定盒不变矮）
      this.mixer = new THREE.AnimationMixer(model);
      this.actions = {};
      this.weights = {};
      for (const name of ['Idle', 'Walk', 'Run', 'CrouchIdle', 'CrouchWalk', 'Jump']) {
        const clip = THREE.AnimationClip.findByName(gltf.animations, name);
        if (!clip) continue;
        const a = this.mixer.clipAction(clip);
        a.play();
        a.setEffectiveWeight(name === 'Idle' ? 1 : 0);
        if (name !== 'Idle' && name !== 'CrouchIdle') a.timeScale = 0;
        const key = name[0].toLowerCase() + name.slice(1);
        this.actions[key] = a;
        this.weights[key] = name === 'Idle' ? 1 : 0;
      }
      this.canCrouch = !!(this.actions.crouchIdle && this.actions.crouchWalk);
      this.canJump = !!this.actions.jump;
      this.stance = { crouch: 0, air: false, lean: 0 };   // bots.js 每帧给：蹲下的程度 0 ~ 1、离没离地、探身 -1 ~ 1
      this.jumpTime = -1;             // 跳的动作播到哪（秒），-1 = 没在跳
      this.jumpW = 0;                 // 跳的动作的权重
      this.lean = 0;
      this.phase = Math.random();     // 步行相位 0 ~ 1（一个完整循环 = 左右各迈一步）
      this.crPhase = Math.random();   // 蹲着走的相位
      this.legsYaw = 0;               // 腿（整个模型）朝向
      this.twist = 0;                 // 上半身相对腿的扭转
      this.initialized = false;

      // 枪挂在"躯干"组里，躯干跟着瞄准方向转，腿可以朝别处
      this.torso = new THREE.Group();
      this.root.add(this.torso);
      this.guns = buildGuns(this.torso, RIFLE_POS, PISTOL_POS, guns);
      equip(this, 'rifle');
      // 蹲下、跳起时枪跟着胸口走（#223）：记下站着待机时胸口在模型里的位置，之后按胸口偏离它多少挪躯干组
      this.chest = findBone(model, 'Spine2') || this.bones.spine;
      this.chestRef = new THREE.Vector3();
      if (this.chest) {
        this.mixer.update(0);
        this.root.updateMatrixWorld(true);
        this.root.worldToLocal(this.chest.getWorldPosition(this.chestRef));
      }

      // 判定盒
      const hitMat = cfg().showHitboxes
        ? new THREE.MeshBasicMaterial({ color: 0x00ff00, wireframe: true })
        : new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
      for (const h of HITBOXES) {
        const bone = this.bones[h.bone];
        if (!bone) continue;
        const holder = new THREE.Group();
        const s = bone.getWorldScale(_v1).x;      // 骨骼带缩放（Mixamo 是 0.01），要抵消掉
        holder.scale.setScalar(1 / s);
        const m = new THREE.Mesh(new THREE.BoxGeometry(...h.size), hitMat);
        m.position.y = h.offset;
        m.userData.part = h.part;
        holder.add(m);
        bone.add(holder);
        this.hitMeshes.push(m);
      }

      if (opts.iff) this.addIff();

      this.pitch = 0;
      this.flash = 0;
      this.dead = false;
      this.deathTime = 0;
      this.flinchT = 0;                         // 中弹往后缩：已经过了多久（#60）
      this.flinchAmt = 0;                       // 缩多大（0 = 没在缩）
      this.flinchAxis = new THREE.Vector3(1, 0, 0);   // 绕哪根轴缩（世界坐标，水平）
      this.flinchHead = false;
    }

    // 每帧由 bots.js 调用：世界坐标的水平速度 (vx, vz)、瞄准/面朝方向 aimYaw（yaw=0 朝 -z）
    setMotion(vx, vz, aimYaw, dt) {
      const c = cfg();
      const maxTwist = THREE.MathUtils.degToRad(c.maxTwist);
      const speed = Math.hypot(vx, vz);
      if (!this.initialized) { this.legsYaw = aimYaw; this.initialized = true; }

      // ---- 腿朝哪：移动时朝移动方向（但不能和瞄准方向差太多），站着时慢慢转回瞄准方向 ----
      let dir = 1, targetLegs = aimYaw;
      if (speed > 0.5) {
        let d = wrapAngle(Math.atan2(-vx, -vz) - aimYaw);
        if (Math.abs(d) > Math.PI * 0.6) { d = wrapAngle(d + Math.PI); dir = -1; }   // 后退：倒放走路
        targetLegs = aimYaw + THREE.MathUtils.clamp(d, -maxTwist, maxTwist);
      }
      const rate = (speed > 0.5 ? 10 : 5) * dt;
      const step = THREE.MathUtils.clamp(wrapAngle(targetLegs - this.legsYaw), -rate, rate);
      this.legsYaw = wrapAngle(this.legsYaw + step);
      let twist = wrapAngle(aimYaw - this.legsYaw);
      if (Math.abs(twist) > maxTwist) {           // 腰扭到头了，腿被"拽"着转
        twist = Math.sign(twist) * maxTwist;
        this.legsYaw = wrapAngle(aimYaw - twist);
      }
      this.twist = twist;
      this.root.rotation.y = this.legsYaw;
      this.torso.rotation.y = twist;

      // ---- 走/跑/待机/蹲权重 ----
      const turnShuffle = dt > 0 ? Math.min(1.0, Math.abs(step) / dt * 0.3) : 0;  // 原地转身时腿也倒腾一下
      const animSpeed = Math.max(speed, turnShuffle);
      const move = smoothstep(0.15, 0.8, animSpeed);
      const runMix = dir < 0 ? 0 : smoothstep(c.walkRunBlend[0], c.walkRunBlend[1], speed);
      const cr = this.canCrouch ? this.stance.crouch : 0, st = 1 - cr;
      // 蹲着原地转身不混蹲着走：蹲着走的姿势头高（约 1.45 米），会从下蹲掩体上冒出来（#223）
      const crMove = smoothstep(0.15, 0.8, speed);
      const target = { idle: (1 - move) * st, walk: move * (1 - runMix) * st, run: move * runMix * st,
        crouchIdle: (1 - crMove) * cr, crouchWalk: crMove * cr };
      this.updateJump(dt);
      const k = Math.min(1, dt * 10);
      for (const n of Object.keys(target)) {
        if (!this.actions[n]) continue;
        this.weights[n] += (target[n] - this.weights[n]) * k;
        this.actions[n].setEffectiveWeight(this.weights[n] * (1 - this.jumpW));
      }
      if (this.actions.jump) this.actions.jump.setEffectiveWeight(this.jumpW);
      this.lean += (this.stance.lean - this.lean) * Math.min(1, dt * 8);

      // ---- 相位：走了多远就播到哪，脚踩地时的速度 = 位移速度 ----
      const g = this.gait;
      const stride = THREE.MathUtils.lerp(g.walk.stride, g.run.stride, runMix);
      this.phase += dir * animSpeed * dt / stride;
      this.phase -= Math.floor(this.phase);
      const walk = this.actions.walk, run = this.actions.run;
      walk.time = this.phase * walk.getClip().duration;
      const runPhase = this.phase + (g.run.footPhase - g.walk.footPhase);
      run.time = (runPhase - Math.floor(runPhase)) * run.getClip().duration;
      if (this.canCrouch) {
        this.crPhase += dir * speed * dt / ((g.crouchwalk && g.crouchwalk.stride) || 0.9);
        this.crPhase -= Math.floor(this.crPhase);
        this.actions.crouchWalk.time = this.crPhase * this.actions.crouchWalk.getClip().duration;
      }
    }

    // bots.js 每帧给姿态（#223）：crouch 蹲下的程度 0 ~ 1，air 离没离地，lean 探身（-1 往左 ~ 1 往右，站立掩体侧面打）
    setStance(crouch, air, lean = 0) {
      this.stance.crouch = crouch; this.stance.air = air; this.stance.lean = lean;
    }

    // 跳的动作（Mixamo 的 Rifle Jump，0.6 秒：起跳、腾空、落地）。离地时从起跳之后播起，腾空的部分放慢、停在落地前；
    // 落地后把落地那段播完再淡出。动作本身不带位移，高度由 bots.js 的物理算
    updateJump(dt) {
      const a = this.actions.jump;
      if (!a) return;
      const dur = a.getClip().duration;
      if (this.stance.air) {
        if (this.jumpTime < 0) this.jumpTime = dur * 0.2;
        this.jumpTime = Math.min(dur * 0.72, this.jumpTime + dt * 0.8);
        this.jumpW = Math.min(1, this.jumpW + dt * 12);
      } else if (this.jumpTime >= 0) {
        this.jumpTime += dt;
        if (this.jumpTime >= dur) this.jumpTime = dur;
        if (this.jumpTime >= dur * 0.85) this.jumpW = Math.max(0, this.jumpW - dt * 8);
        if (this.jumpW <= 0) this.jumpTime = -1;
      }
      if (this.jumpTime >= 0) a.time = this.jumpTime;
    }

    // 枪口上下抬：point 是世界坐标里的目标点，null 表示平举
    aimAt(point) {
      let target = 0;
      if (point) {
        this.rifle.group.getWorldPosition(_v1);
        const dx = point.x - _v1.x, dz = point.z - _v1.z;
        target = Math.atan2(point.y - _v1.y, Math.hypot(dx, dz));
      }
      this.pitch += (THREE.MathUtils.clamp(target, -0.7, 0.7) - this.pitch) * 0.25;
      this.rifle.group.rotation.x = this.pitch;
    }

    getMuzzle(out) { return this.rifle.muzzle.getWorldPosition(out); }
    setWeapon(key, show = true) { equip(this, key, show); }
    setGhost(opacity) { setGhost(this.flashMats, opacity); }

    // 敌我识别灯（#190）：按 config.squad.iff.mounts 把灯挂到骨骼上。要在模型刚建好、还站直没动的时候挂：
    // mounts 的位置是"人站直时离骨骼多远"，这里换算成骨骼自己的坐标（骨骼带缩放，一起抵消掉），之后跟着骨骼动。
    // 光晕是 root 下的 Sprite，每帧在 updateIff 里挪到灯的位置（往镜头挪一点）、按距离定大小
    addIff() {
      if (!iff || this.iff) return;
      const I = Game.Config.squad.iff, rad = Math.PI / 180;
      this.root.updateMatrixWorld(true);
      this.iff = [];
      for (const mt of I.mounts) {
        const bone = findBone(this.armature, mt.bone), src = iff.parts[mt.part];
        if (!bone || !src) continue;
        const holder = new THREE.Group();
        _m1.compose(bone.getWorldPosition(_v1).add(_v2.fromArray(mt.pos)),
          _q1.setFromEuler(_e1.set(mt.rot[0] * rad, mt.rot[1] * rad, mt.rot[2] * rad, 'YXZ')), _v3.set(1, 1, 1));
        holder.matrix.copy(_m2.copy(bone.matrixWorld).invert()).multiply(_m1);
        holder.matrix.decompose(holder.position, holder.quaternion, holder.scale);
        const light = src.clone(true);
        light.position.set(0, 0, 0); light.quaternion.identity();
        holder.add(light);
        bone.add(holder);
        const halo = new THREE.Sprite(iff.halo);
        halo.userData.shared = true;
        halo.visible = false;
        this.root.add(halo);
        this.iff.push({ holder, halo, all: !!mt.all });
      }
    }

    // 灯开 / 关（阵亡就关，#190）
    setIff(on) {
      if (!this.iff) return;
      for (const l of this.iff) { l.holder.visible = on; if (!on) l.halo.visible = false; }
      this.iffOn = on;
    }
    get iffLit() { return !!this.iff && this.iff.length > 0 && this.iffOn !== false; }

    // 每帧：光晕跟着灯走。朝镜头的那几盏才亮（背对镜头的缩没），远处不小于 minScreen
    updateIff(dt, camera) {
      if (!this.iff || this.iffOn === false) return;
      const G = Game.Config.squad.iff.glow;
      const perMeter = 2 * Math.tan(camera.fov * Math.PI / 360);   // 1 米远处屏幕有多高（米）
      camera.getWorldPosition(_v4);
      for (const l of this.iff) {
        l.holder.updateWorldMatrix(true, false);
        const p = _v1.setFromMatrixPosition(l.holder.matrixWorld);
        const n = _v2.setFromMatrixColumn(l.holder.matrixWorld, 2).normalize();
        const to = _v3.copy(_v4).sub(p), d = to.length();
        to.multiplyScalar(1 / Math.max(d, 1e-3));
        const dot = n.dot(to);
        const f = l.all ? THREE.MathUtils.smoothstep(dot, -0.75, -0.2) : THREE.MathUtils.smoothstep(dot, -0.05, 0.4);
        l.halo.visible = f > 0.02;
        if (!l.halo.visible) continue;
        p.addScaledVector(to, Math.min(G.lift, d * 0.5));
        l.halo.position.copy(this.root.worldToLocal(p));
        l.halo.scale.setScalar(Math.max(G.size, d * perMeter * G.minScreen) * f);
      }
    }

    hitFlash() { this.flash = 1; }

    // 中弹往后缩（没死时）：上半身顺着子弹方向往后一仰再回来，打头时头多甩一下。
    // dir 是子弹 / 冲击的方向（世界坐标），amount 按伤害缩放（1 ≈ AK 打身体一枪）
    flinch(dir, amount, part) {
      const d = dir ? _v1.set(dir.x, 0, dir.z) : _v1.set(Math.sin(this.legsYaw), 0, Math.cos(this.legsYaw));   // 没方向就当从正面来
      if (d.lengthSq() < 1e-6) d.set(0, 0, 1);
      d.normalize();
      this.flinchAxis.set(0, 1, 0).cross(d).normalize();   // 绕"上 × 冲击方向"转，上半身就往冲击方向倒
      this.flinchT = 0;
      this.flinchAmt = amount;
      this.flinchHead = part === 'head';
    }

    // 往后缩的幅度随时间：0.06 秒内缩到最大，之后慢慢回来
    applyFlinch(dt) {
      if (this.flinchAmt <= 0) return;
      const c = Game.Config.hitReaction;
      this.flinchT += dt;
      const t = this.flinchT, T = c.botFlinchTime, rise = 0.06;
      if (t >= T) { this.flinchAmt = 0; return; }
      const env = t < rise ? t / rise : 1 - smoothstep(rise, T, t);
      const angle = c.botFlinch * this.flinchAmt * env;
      // 腰（第一节脊柱）和头各转一点：在骨骼父节点的坐标系里绕世界轴转
      const bend = (bone, a) => {
        if (!bone) return;
        bone.parent.getWorldQuaternion(_pq);
        const axis = _v2.copy(this.flinchAxis).applyQuaternion(_pq.invert());
        bone.quaternion.premultiply(_qt.setFromAxisAngle(axis, a));
        bone.updateMatrixWorld(true);
      };
      bend(this.spine[0], angle * 0.6);
      bend(this.bones.head, angle * (this.flinchHead ? 1.6 : 0.5));
    }

    // hit: { part, point, dir, force, vel, explosion, colliders }，详见 ragdoll.js
    die(hit = {}) {
      this.dead = true;
      this.setIff(false);   // 阵亡灯就灭（#190）
      for (const a of Object.values(this.actions)) a.paused = true;
      this.ragdoll = new Game.Ragdoll.Soldier(this.root, (n) => findBone(this.armature, n), this.rifle, hit);
      if (!this.ragdoll.ok) this.ragdoll = null;
    }

    // 爆头打飞头盔（#116）：把头盔网格按此刻的姿势烘成一个普通网格（世界坐标，中心在原点），
    // 原来的蒙皮网格藏起来。返回 { mesh, center }，没有头盔（或已经打飞了）返回 null。
    // 烘出来的网格和材质归调用方（effects.flyingProp）管，NPC 释放时不会动它
    detachHelmet() {
      const names = Game.Config.hitFx.helmetMeshes;
      let src = null;
      this.armature.traverse((o) => { if (!src && o.isSkinnedMesh && o.visible && names.includes(o.name)) src = o; });
      if (!src) return null;
      this.root.updateMatrixWorld(true);
      const g = src.geometry, n = g.attributes.position.count;
      const pos = new Float32Array(n * 3), v = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(g.attributes.position, i);
        src.boneTransform(i, v);           // 蒙皮变形后的局部坐标
        v.applyMatrix4(src.matrixWorld);
        pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      if (g.attributes.uv) geo.setAttribute('uv', g.attributes.uv.clone());
      if (g.index) geo.setIndex(g.index.clone());
      geo.computeBoundingBox();
      const center = geo.boundingBox.getCenter(new THREE.Vector3());
      geo.translate(-center.x, -center.y, -center.z);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const mat = src.material.clone();
      if (mat.emissive) mat.emissive.setRGB(0, 0, 0);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      src.visible = false;
      return { mesh, center };
    }

    // 血从哪流出来（世界坐标）
    woundPos(out) {
      if (this.ragdoll) return this.ragdoll.woundPos(out);
      return out.copy(this.root.position).setY(this.root.position.y + 0.3);
    }
    woundSpeed() { return this.ragdoll ? this.ragdoll.woundSpeed() : 0; }

    update(dt) {
      if (this.dead) {
        this.deathTime += dt;
        applyFlash(this, dt);
        const sinkAt = Game.Config.ragdoll.corpseTime - 1.2;
        if (this.deathTime > sinkAt) {
          if (this.ragdoll) this.ragdoll.sleeping = true;   // 骨骼不再动，整个模型慢慢沉进地里后移除
          this.root.position.y -= 0.5 * dt;
        } else if (this.ragdoll) {
          this.ragdoll.update(dt);
        }
        return;
      }
      this.mixer.update(dt);
      // 扭腰：脊柱的局部 Y 轴就是身体竖直方向，绕它转就是转上半身
      const per = this.twist / (this.spine.length || 1);
      for (const b of this.spine) b.quaternion.multiply(_qt.setFromAxisAngle(_Y, per));
      // 探身（#223）：脊柱绕身体前后的轴往一侧歪，枪跟着歪出去
      const lean = this.lean * THREE.MathUtils.degToRad(Game.Config.bots.cover.leanAngle);
      if (Math.abs(lean) > 1e-3) for (const b of this.spine) b.quaternion.multiply(_qt.setFromAxisAngle(_Z, lean / this.spine.length));
      this.root.updateMatrixWorld(true);
      this.followChest();
      this.applyFlinch(dt);
      this.poseArms();

      applyFlash(this, dt);
    }

    // 躯干组（枪）跟着胸口挪（#223）：蹲下、跳起时胸口离站着的位置多远就挪多远，探身时往外歪。
    // 站着走、跑时不挪（以前就是这样，枪不跟着步子上下颠）
    followChest() {
      const k = Math.min(1, (this.weights.crouchIdle || 0) + (this.weights.crouchWalk || 0) + this.jumpW);
      if (!this.chest || (k < 1e-3 && Math.abs(this.lean) < 1e-3)) {
        if (this.torso.position.lengthSq() || this.torso.rotation.z) { this.torso.position.set(0, 0, 0); this.torso.rotation.z = 0; this.torso.updateMatrixWorld(true); }
        return;
      }
      this.root.worldToLocal(this.chest.getWorldPosition(_v1)).sub(this.chestRef).multiplyScalar(k);
      const side = this.lean * Game.Config.bots.cover.lean * 0.4;   // 探身时枪往外挪一点（上半身歪出去的量）
      _v1.x += Math.cos(this.twist) * side; _v1.z -= Math.sin(this.twist) * side;
      this.torso.position.copy(_v1);
      this.torso.rotation.z = -this.lean * THREE.MathUtils.degToRad(Game.Config.bots.cover.leanAngle);
      this.torso.updateMatrixWorld(true);
    }

    // 把两条手臂掰到枪上：右手握把，左手托护木
    poseArms() {
      this.torso.getWorldQuaternion(_pq);
      const right = _v4.set(1, 0, 0).applyQuaternion(_pq);
      this.poseArm(this.bones.rArm, this.bones.rFore, this.bones.rHand, this.rifle.grip, right, 1);
      this.poseArm(this.bones.lArm, this.bones.lFore, this.bones.lHand, this.rifle.guard, right, -1);
    }

    poseArm(upper, fore, hand, targetObj, right, side) {
      if (!upper || !fore || !hand) return;
      const shoulder = upper.getWorldPosition(_v1);
      const target = targetObj.getWorldPosition(_v2);
      // 肘关节目标：肩和手的中点，往外、往下各偏一点，手臂才会自然弯曲
      const elbow = _v3.copy(shoulder).lerp(target, 0.5)
        .addScaledVector(right, side * 0.12)
        .add(new THREE.Vector3(0, -0.16, 0));
      aimBone(upper, elbow.clone().sub(shoulder));
      const forePos = fore.getWorldPosition(_v3);
      const dir = target.clone().sub(forePos);
      aimBone(fore, dir);
      aimBone(hand, dir.clone(), side * 1.2);
    }

    dispose() {
      this.mixer.stopAllAction();
      this.root.traverse((o) => {
        if (o.userData.shared) return;    // 手枪的网格和材质所有 NPC 共用，不能释放
        if (o.isMesh && !o.isSkinnedMesh) o.geometry.dispose();
        if (o.material && o.material.dispose) o.material.dispose();
      });
    }
  }

  // ---------------- 方块小人（备用） ----------------
  class BlockModel {
    constructor(guns) {
      const mats = {
        shirt: new THREE.MeshStandardMaterial({ color: 0x4f5a3c, roughness: 0.9 }),
        pants: new THREE.MeshStandardMaterial({ color: 0x3b3f46, roughness: 0.9 }),
        skin: new THREE.MeshStandardMaterial({ color: 0xc89a74, roughness: 0.8 }),
        helmet: new THREE.MeshStandardMaterial({ color: 0x2f3328, roughness: 0.7 }),
      };
      const root = new THREE.Group();
      root.rotation.order = 'YXZ';
      this.root = root;
      this.hitMeshes = [];
      this.flashMats = [mats.shirt, mats.pants, mats.skin];
      this.helmetMat = mats.helmet;

      const box = (w, h, d, x, y, z, mat, part, parent = root) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z);
        m.castShadow = true;
        m.userData.part = part;
        parent.add(m);
        this.hitMeshes.push(m);
        return m;
      };
      this.legs = [-0.12, 0.12].map((x) => {
        const hip = new THREE.Group();
        hip.position.set(x, 0.85, 0);
        root.add(hip);
        box(0.19, 0.85, 0.22, 0, -0.425, 0, mats.pants, 'leg', hip);
        return hip;
      });
      box(0.5, 0.62, 0.3, 0, 1.16, 0, mats.shirt, 'body');
      box(0.26, 0.28, 0.28, 0, 1.62, 0, mats.skin, 'head');
      box(0.32, 0.1, 0.34, 0, 1.79, 0, mats.helmet, 'head');
      box(0.12, 0.12, 0.45, 0.24, 1.3, -0.2, mats.shirt, 'body');
      box(0.12, 0.12, 0.4, -0.12, 1.3, -0.32, mats.shirt, 'body');

      this.guns = buildGuns(root, new THREE.Vector3(0.1, 1.36, -0.2), new THREE.Vector3(0.08, 1.42, -0.45), guns);
      equip(this, 'rifle');

      this.walkPhase = 0;
      this.speed = 0;
      this.pitch = 0;
      this.flash = 0;
      this.dead = false;
      this.deathTime = 0;
    }

    setMotion(vx, vz, aimYaw) {
      this.speed = Math.hypot(vx, vz);
      this.root.rotation.y = aimYaw;
    }

    // 方块小人没有下蹲动作（#223）：整个压扁一点，判定盒跟着变矮
    setStance(crouch) { this.root.scale.y = 1 - 0.36 * crouch; }

    // 方块小人没有骨骼：整个往后仰一下
    flinch(dir, amount) { this.flinchT = 0; this.flinchAmt = amount; }

    aimAt(point) {
      let target = 0;
      if (point) {
        this.rifle.group.getWorldPosition(_v1);
        target = Math.atan2(point.y - _v1.y, Math.hypot(point.x - _v1.x, point.z - _v1.z));
      }
      this.pitch += (THREE.MathUtils.clamp(target, -0.7, 0.7) - this.pitch) * 0.25;
      this.rifle.group.rotation.x = this.pitch;
    }

    getMuzzle(out) { return this.rifle.muzzle.getWorldPosition(out); }
    setWeapon(key, show = true) { equip(this, key, show); }
    setGhost(opacity) { setGhost([...this.flashMats, this.helmetMat], opacity); }
    setIff() {}              // 方块小人没有识别灯（#190），队友只看头顶的箭头
    updateIff() {}
    get iffLit() { return false; }
    hitFlash() { this.flash = 1; }

    // 备用小人没有骨骼，做不了布娃娃：朝子弹方向整个倒下，爆头 / 爆炸时带一点腾空
    die(hit = {}) {
      this.dead = true;
      this.flash = 0;
      for (const m of this.flashMats) m.emissive.setRGB(0, 0, 0);
      const d = hit.dir || new THREE.Vector3(0, 0, 1);
      const yaw = this.root.rotation.y;
      this.fallSign = -Math.sin(yaw) * d.x - Math.cos(yaw) * d.z > 0 ? 1 : -1;   // 子弹从背后来就往前扑
      const big = hit.part === 'head' || hit.explosion;
      this.fallV = new THREE.Vector3(d.x, 0, d.z).multiplyScalar(big ? 3 : 0.8);
      this.fallV.y = big ? 2.2 : 0;
      this.groundY = this.root.position.y;
    }

    woundPos(out) { return out.copy(this.root.position).setY(this.root.position.y + 0.3); }
    woundSpeed() { return 0; }

    update(dt) {
      if (this.dead) {
        this.deathTime += dt;
        const p = Math.min(1, this.deathTime / 0.45);
        this.root.rotation.x = this.fallSign * (Math.PI / 2) * p * p;
        this.fallV.y -= Game.Config.ragdoll.gravity * dt;
        this.root.position.addScaledVector(this.fallV, dt);
        if (this.root.position.y <= this.groundY) { this.root.position.y = this.groundY; this.fallV.set(0, 0, 0); }
        return;
      }
      if (this.flinchAmt > 0) {
        this.flinchT += dt;
        const T = Game.Config.hitReaction.botFlinchTime;
        this.root.rotation.x = this.flinchT < T ? -0.5 * Game.Config.hitReaction.botFlinch * this.flinchAmt * Math.sin(Math.PI * this.flinchT / T) : 0;
        if (this.flinchT >= T) this.flinchAmt = 0;
      }
      this.walkPhase += this.speed * dt * 3.2;
      const swing = Math.sin(this.walkPhase) * 0.6 * Math.min(1, this.speed / 2);
      this.legs[0].rotation.x = swing;
      this.legs[1].rotation.x = -swing;
      applyFlash(this, dt);
    }

    dispose() {
      this.root.traverse((o) => {
        if (o.userData.shared) return;
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }
  }

  // guns = { rifle: key, pistol: key }：手上拿哪两把枪（loadout 里的名字）
  // 形象从已经下载好的里随机挑一个（#90），一个都没有就用方块小人
  // model.label 是形象的名字（loadout.npc 的 name），死后对手卡片上写它（#162）
  // opts.iff：身上挂敌我识别灯（小队对战的队友，#190）
  function create(guns, opts = {}) {
    const p = pick();
    const model = p ? new SoldierModel(guns, p[1], opts) : new BlockModel(guns);
    const npc = p && Object.values(Game.Config.loadout.npc).find((n) => n.model === p[0]);
    model.label = npc ? npc.name : '敌人';
    return model;
  }

  return { load, loadIff, create, paths, precompileHelmets };
})();
