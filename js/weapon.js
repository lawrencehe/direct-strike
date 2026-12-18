// ============================================================
// 武器：切枪、射线检测（hitscan）射击、散布、后坐力、换弹、枪口火焰、弹孔、投掷动作
//
// 打中墙和道具：弹孔、尘土、碎屑由 effects.js 画（#259），这里算法线、分静止物体和靶子。
//
// hitscan 的意思是：子弹没有飞行时间，开枪的瞬间从眼睛发出一条射线，
// 射线第一个碰到的物体就是被打中的物体。CS 的步枪就是这么做的。
//
// 五个槽位：rifle 主武器、pistol 手枪、frag / flash / smoke 三种投掷物。
// 出生只有手枪，主武器在购买区买（economy.js 调 giveGun），死了主武器跟人一起没了（#90）。
// 枪的参数在 config.js 的 weapons 里，投掷物丢出去之后的事归 grenades.js 管。
// 切枪分两段：先收（当前武器往下沉），再掏（新武器抬起来），掏好之前不能开火。
//
// 换弹：打空了自动开始，按 R 随时开始；切枪会打断（子弹数不变，切回来空枪会自动再换）。
// 动作按进度分段（见 animate 和 Weapon.RELOAD）：抓弹匣 → 抽出 → 手下去拿新弹匣 → 插入拍实 →（空枪才有）拉机柄上膛 → 回位。
// 音效跟着动作的时间点响，被打断就不会再响。
//
// 瞄准镜（狙击枪，#110）：右键开 / 关，开着时镜头视野缩小（放大）、鼠标变慢、走得慢、枪模藏起来、HUD 画镜框。
// 栓动枪开一枪要拉栓（fireInterval），拉栓时自动退出镜子，拉完自动回到镜里；换弹、切枪、死了就关掉。
//
// 投掷物按真实手雷的两道保险：拉环是第一道，保险握片（被手握住）是第二道。
// 按住左键 = 拔掉拉环（hold），只要还攥着握片就不会开始计时，攥多久都不会炸；
// 松开 = 挥臂（swing），出手的瞬间握片弹开，引信才开始倒计时。
// ============================================================
const _world = new THREE.Matrix4(), _inst = new THREE.Matrix4(), _ray = new THREE.Raycaster(), _n = new THREE.Vector3();
const _sv = new THREE.Vector3(), _right = new THREE.Vector3();   // impactSound 用

Game.Weapon = class Weapon {
  constructor({ scene, camera, weaponCamera, player, audio, hud, effects, shootables, grenades }) {
    this.scene = scene;
    this.camera = camera;
    this.weaponCamera = weaponCamera;
    this.player = player;
    this.audio = audio;
    this.hud = hud;
    this.effects = effects;
    this.shootables = shootables;
    this.grenades = grenades;

    this.cooldown = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.reloadEmpty = false;   // 这次是空枪换弹：多一个拉机柄上膛的动作
    this.reloadCue = 0;         // 下一个该响的换弹音效（Weapon.RELOAD.cues 的下标）
    this.bloom = 0;       // 连射累积的散布
    this.kick = 0;        // 枪模后退动画（1 → 0）
    this.hurt = 0;        // 中弹时枪被震得一沉（#60，1 → 0）
    this.hurtSide = 1;
    this.flashTimer = 0;
    this.sway = new THREE.Vector2();
    this.scopeWant = false;   // 玩家想开镜（右键切换）；拉栓、换弹时暂时退出，拉完回来
    this.scopeT = 0;          // 开镜过渡 0 ~ 1
    this.cycleCue = 2;        // 拉栓音效响到第几个（0 拉开、1 推回，2 = 没在拉栓）

    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = Game.Config.weapons.maxRange;

    this.decals = [];   // 挂在会动的物体（训练场靶子）上的弹孔；静止物体上的弹孔在 effects.holes 里（#259）
    this.decalGeo = new THREE.PlaneGeometry(1, 1);
    this.decalMat = new THREE.MeshBasicMaterial({
      map: Game.Effects.holeTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });

    this.buildModels();

    this.hasRifle = false;        // 有没有主武器：出生没有，买了才有（#90）
    this.current = 'pistol';
    this.lastGun = 'pistol';      // 投掷完 / 按"上一把武器"时切回去
    this.previous = 'pistol';
    this.pending = null;          // 正在切向哪把
    this.switchT = 0;             // 切枪进度：0 = 就绪；> 0 表示正在收或掏
    this.switchPhase = null;      // 'out' | 'in'
    this.throwState = null;       // 投掷动作：null | 'hold'（拔了环、攥着握片）| 'swing'（挥臂）
    this.holdT = 0;               // 攥了多久
    this.swingT = 0;              // 挥臂进行了多久
    this.thrown = false;          // 手雷已经离手
    this.unlimitedThrowables = false;
    this.unlimitedAmmo = false;   // 训练场：备弹无限（main.js 按模式设）
    this.counts = {};
    this.restock();
    this.show('pistol');

    // 开枪瞬间照亮周围环境的光
    this.worldFlash = new THREE.PointLight(0xffc070, 0, 10);
    scene.add(this.worldFlash);

    this.refreshHud();
  }

  // 枪模和手臂由 gunmodel.js 提供（AK、M4、SG、手臂是 glb，默认手枪是几何体），这里只负责摆位置、摆手、挂枪口火焰。
  // 每把枪怎么摆、手握在哪，见文件末尾的 Weapon.VIEW
  buildModels() {
    this.guns = {};
    for (const slot of ['rifle', 'pistol']) this.buildGun(slot);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);

    // 投掷物：拿在手上是一个完整的模型，出手后 grenades.js 再造一个飞出去
    this.throwables = {};
    for (const kind of ['frag', 'flash', 'smoke']) {
      // 手雷立在手心里：转 90 度让保险握片贴着掌心，拉环朝向镜头
      const g = Game.GunModel.buildGrenade(kind);
      g.group.rotation.y = Math.PI / 2;
      const rig = new THREE.Group();
      rig.add(g.group);
      const arms = Game.GunModel.buildArms(rig);
      arms.hand('R', { R: Game.GunModel.GRIP_RADIUS[kind], pos: V(0, 0, 0), armDir: V(0.42, -0.62, 0.66) });
      this.throwables[kind] = {
        cfg: Game.Config.grenades[kind], model: rig, arms, grenade: g.group, scale: 0.8, pin: g.group.getObjectByName('pin'),
        basePos: new THREE.Vector3(0.12, -0.105, -0.3), baseRot: new THREE.Euler(0.15, 0.3, -0.25),
      };
    }

    for (const it of Object.values(this.throwables)) this.mount(it);
  }

  // 挂到枪模摄像机上，先摆在正确位置（第一次 animate 之前，比如菜单背景，也不能是一把巨大的枪）
  mount(it) {
    it.model.scale.setScalar(it.scale);
    it.model.position.copy(it.basePos);
    it.model.rotation.copy(it.baseRot);
    it.model.visible = false;
    this.weaponCamera.add(it.model);
    it.arms.solve();
  }

  // 按 config 里当前选的枪（上次买的那把）造 slot（'rifle' | 'pistol'）这一格：枪模、手臂、枪口火焰。
  // 买了枪就再调一次（fresh = true：新枪，枪里一个满弹匣、没有备弹），旧的模型拆掉（网格、贴图是共用的缓存，不释放）
  buildGun(slot, fresh = false) {
    const old = this.guns[slot];
    if (old) old.model.removeFromParent();

    const cfg = Game.Config.weapons[slot];
    const key = Game.Settings.get(slot);
    const view = Game.Weapon.VIEW[key] || Game.Weapon.VIEW[slot === 'rifle' ? 'ak' : 'beretta'];
    const gun = Game.GunModel.buildGun(slot);

    const flash = new THREE.Mesh(
      new THREE.PlaneGeometry(view.flashSize, view.flashSize),
      new THREE.MeshBasicMaterial({
        map: Game.Effects.flashTexture(), transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    flash.position.copy(gun.muzzle);
    flash.visible = false;
    gun.group.add(flash);

    const arms = Game.GunModel.buildArms(gun.group);
    arms.hand('R', view.right);
    const left = arms.hand('L', view.left);

    const it = this.guns[slot] = {
      key, cfg,
      ammo: old && !fresh && old.key === key ? old.ammo : cfg.magSize,                     // 枪里的
      reserve: old && !fresh && old.key === key ? old.reserve : this.startReserve(cfg),   // 备弹（训练场不看它）
      model: gun.group, scale: view.scale, arms, flash,
      basePos: view.basePos.clone(), baseRot: view.baseRot.clone(),
      bolt: gun.bolt, boltHome: gun.boltHome, boltKick: view.boltKick,
      mag: gun.mag, magHome: gun.magHome, magDrop: view.magDrop, magBack: view.magBack, magTilt: view.magTilt,
      leftHand: left, leftHome: left.position.clone(), leftGrab: view.leftGrab,
      kickBack: view.kickBack, kickUp: view.kickUp,
    };
    this.mount(it);
    if (old && this.current === slot) this.show(slot);
    if (this.hud && this.current) this.refreshHud();
  }

  isGun(key) { return key === 'rifle' || key === 'pistol'; }
  item(key) { return this.guns[key] || this.throwables[key]; }

  show(key) {
    for (const it of [...Object.values(this.guns), ...Object.values(this.throwables)]) it.model.visible = false;
    this.item(key).model.visible = true;
  }

  // ---- 子弹 ----
  // 开局 / 每条命的备弹
  startReserve(cfg) { return Game.Config.weapons.spareMags * cfg.magSize; }
  // 最多能带多少发（含枪里的）
  maxRounds(slot) { return Game.Config.weapons.maxMags * this.guns[slot].cfg.magSize; }
  // 还能再买多少发
  ammoRoom(slot) { const g = this.guns[slot]; return Math.max(0, this.maxRounds(slot) - g.ammo - g.reserve); }
  // 有备弹可以换（换弹不会凭空变出子弹）
  canReload(gun) { return gun.ammo < gun.cfg.magSize && (this.unlimitedAmmo || gun.reserve > 0); }
  // 这把枪一发都没了（枪里和备弹都空）
  outOfAmmo(gun) { return !this.unlimitedAmmo && gun.ammo === 0 && gun.reserve === 0; }

  // 买到子弹（economy.js）：进备弹，拿着的这把打空了会自动换上
  addAmmo(slot, rounds) {
    this.guns[slot].reserve += rounds;
    this.refreshHud();
  }

  // 投掷物还有没有
  hasThrowable(kind) { return this.unlimitedThrowables || this.counts[kind] > 0; }
  canEquip(key) { return key === 'rifle' ? this.hasRifle : this.isGun(key) || this.hasThrowable(key); }

  // 买到一把枪（economy.js，Game.Settings 里已经记成了这把）：换上新枪，枪里一个满弹匣、没有备弹，马上掏出来（和 CS 一样）
  giveGun(slot) {
    if (this.current === slot) { this.cancelReload(); this.unscope(); }
    this.buildGun(slot, true);
    if (slot === 'rifle') this.hasRifle = true;
    if (this.throwState) { this.refreshHud(); return; }   // 正攥着手雷：丢完再说
    if (this.current === slot && !this.pending) { this.switchPhase = 'in'; this.switchT = 0; this.audio.swap(); }   // 手上就是这一格：新枪从下面抬上来
    else this.select(slot);
    this.refreshHud();
  }

  // ---- 切枪 ----
  select(key) {
    if (this.throwState || !key) return;
    const target = this.pending || this.current;
    if (key === target) return;
    if (!this.canEquip(key)) { this.audio.empty(); return; }

    // 换弹被打断：子弹数不变，换回来要重新换
    this.cancelReload();
    this.flashTimer = 0;
    this.scopeWant = false;
    this.cycleCue = 2;

    this.pending = key;
    if (this.switchPhase !== 'out') {
      this.switchPhase = 'out';
      this.switchT = 0;
    }
    this.audio.swap();
    this.refreshHud();
  }

  // 滚轮：跳过用完的投掷物
  cycle(dir) {
    const order = Game.Weapon.ORDER;
    let i = order.indexOf(this.pending || this.current);
    for (let n = 0; n < order.length; n++) {
      i = (i + dir + order.length) % order.length;
      if (this.canEquip(order[i])) { this.select(order[i]); return; }
    }
  }

  updateSwitch(dt) {
    if (!this.switchPhase) return;
    const c = Game.Config.weapons;
    this.switchT += dt;
    if (this.switchPhase === 'out' && this.switchT >= c.switchOut) {
      if (this.pending !== this.current) {
        if (this.isGun(this.current)) this.lastGun = this.current;
        this.previous = this.current;
        this.current = this.pending;
      }
      this.pending = null;
      this.thrown = false;
      this.show(this.current);
      this.bloom = 0;
      this.switchPhase = 'in';
      this.switchT = 0;
      this.refreshHud();
    } else if (this.switchPhase === 'in' && this.switchT >= c.switchIn) {
      this.switchPhase = null;
      this.switchT = 0;
    }
  }

  // 切枪造成的下沉量 0 ~ 1
  switchDip() {
    const c = Game.Config.weapons;
    if (this.switchPhase === 'out') return Math.min(1, this.switchT / c.switchOut);
    if (this.switchPhase === 'in') return 1 - Math.min(1, this.switchT / c.switchIn);
    return 0;
  }

  // ---- 每帧 ----

  // 当前散布 = 基础 + 移动 + 空中 + 连射累积
  currentSpread() {
    const gun = this.guns[this.current];
    if (!gun) return 0.008;      // 拿着手雷时准星收拢
    const cfg = gun.cfg;
    const p = this.player;
    // 挂在梯子上（#144）：散布按跑动算，不算空中
    const moveRatio = p.onLadder ? 1 : Math.min(1, p.horizontalSpeed() / Game.Config.player.walkSpeed);
    const base = cfg.scope && this.scopeT >= 1 ? cfg.scope.spread : cfg.baseSpread;   // 狙击枪开镜才准
    const spread = base + cfg.moveSpread * moveRatio + (p.onGround || p.onLadder ? 0 : cfg.airSpread) + this.bloom;
    return spread * (1 - (1 - cfg.crouchSpreadMul) * p.crouchT);   // 蹲下更准
  }

  readInput(input) {
    const map = { slotRifle: 'rifle', slotPistol: 'pistol', slotFrag: 'frag', slotFlash: 'flash', slotSmoke: 'smoke' };
    for (const [action, key] of Object.entries(map)) {
      if (input.wasAction(action)) this.select(key);
    }
    if (input.wasAction('lastWeapon')) this.select(this.previous);
    if (input.wheel) this.cycle(input.wheel);
  }

  update(dt, input) {
    this.cooldown -= dt;
    const gun = this.guns[this.current];
    if (gun) this.bloom = Math.max(0, this.bloom - gun.cfg.bloomRecover * dt);

    this.readInput(input);
    this.updateSwitch(dt);

    const ready = !this.switchPhase;
    if (gun) this.updateGun(dt, input, gun, ready);
    else this.updateThrow(dt, input, ready);
    this.updateScope(dt);

    this.animate(dt);
    this.hud.setSpread(this.currentSpread());
  }

  updateGun(dt, input, gun, ready) {
    const cfg = gun.cfg;
    if (this.reloading && this.player.onLadder) this.cancelReload();   // 挂上梯子就停下换弹（#144），下来按 R 或打空再换
    if (this.reloading) {
      this.reloadTimer -= dt;
      this.playReloadCues(gun);
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        // 从备弹里补满弹匣（备弹不够一个弹匣就全装上）；训练场备弹无限
        const take = this.unlimitedAmmo ? cfg.magSize - gun.ammo : Math.min(cfg.magSize - gun.ammo, gun.reserve);
        gun.ammo += take;
        if (!this.unlimitedAmmo) gun.reserve -= take;
        this.refreshHud();
      }
      this.hud.setReload(this.reloading ? this.reloadProgress(gun) : null);
    }
    if (cfg.boltRack) this.playCycleCues(gun);
    if (!ready) return;

    if (cfg.scope && input.wasAction('aim') && !this.reloading) this.scopeWant = !this.scopeWant;
    if (input.wasAction('reload')) this.startReload();
    // 打空了自动换弹：等最后一发的后坐做完就开始，不用再扣一次扳机。切回一把空枪、空枪买到子弹也一样
    if (gun.ammo === 0 && !this.reloading && this.cooldown <= 0) this.startReload();

    // 全自动按住连发；半自动每次扣扳机只打一发
    // 中弹硬直时扣不了扳机（#60）
    const wantFire = cfg.auto ? input.isAction('fire') : input.wasAction('fire');
    if (wantFire && !this.player.stunned && !this.reloading && this.cooldown <= 0 && gun.ammo > 0) this.fire(gun);
    // 没子弹了还扣扳机：咔一声空响（按一下响一下，按住不连响）
    else if (gun.ammo === 0 && !this.reloading && input.wasAction('fire')) this.audio.empty();
  }

  // 投掷：按住拔环（握片还攥着，不计时），松开挥臂出手，出手时引信才开始走，动作做完切回枪
  updateThrow(dt, input, ready) {
    const cfg = Game.Config.grenades;
    const kind = this.current;
    if (!this.throwState) {
      if (ready && !this.player.stunned && !this.player.onLadder && input.wasAction('fire') && this.hasThrowable(kind)) {   // 梯子上不能扔（#144）
        this.throwState = 'hold';
        this.holdT = this.swingT = 0;
        this.thrown = false;
        this.audio.pullPin();
      }
      return;
    }

    if (this.throwState === 'hold') {
      this.holdT += dt;
      // 点一下也要把拉环动作做完才出手
      if (this.holdT >= cfg.pullTime && !input.isAction('fire')) {
        this.throwState = 'swing';
        this.swingT = 0;
      }
      return;
    }

    this.swingT += dt;
    if (!this.thrown && this.swingT >= cfg.releaseAt) {
      this.releaseGrenade();
      this.grenades.throw(kind);   // 引信从这一刻算，满时长
      this.audio.spoon();
      if (this.onThrow) this.onThrow();   // 小队对战里扔雷结束出生保护（main.js，#191）
    }
    if (this.swingT >= cfg.swingTime) this.finishThrow();
  }

  // 手雷离手：扣数量、藏起手里的模型
  releaseGrenade() {
    this.thrown = true;
    if (!this.unlimitedThrowables) this.counts[this.current]--;
    this.refreshHud();
  }

  // 手里已经空了，不用再做收枪动作，直接掏出上一把枪
  finishThrow() {
    this.throwState = null;
    this.pending = this.lastGun;
    this.switchPhase = 'out';
    this.switchT = Game.Config.weapons.switchOut;
    this.audio.swap();
    this.refreshHud();
  }

  // 玩家死了：手一松，拔了环的手雷掉在脚下，握片弹开，引信从这时开始走
  onPlayerDeath() {
    if (this.throwState && !this.thrown) {
      const kind = this.current;
      this.releaseGrenade();
      this.grenades.throw(kind, Game.Config.grenades[kind].fuse, true);
    }
    this.throwState = null;
    this.cancelReload();
    this.unscope();
  }

  // 新一局：只有手枪（主武器要买，#90），换弹匣、补投掷物、清空弹孔
  reset() {
    this.hasRifle = false;
    this.equipNow('pistol');
    this.refill();
    this.bloom = 0;
    this.decals.forEach((d) => d.removeFromParent());
    this.decals = [];
    this.effects.clearHoles();
  }

  // 重生：主武器跟上一条命一起没了，又只有手枪（#90）；子弹和投掷物回到开局的样子
  respawn() {
    this.hasRifle = false;
    this.equipNow('pistol');
    this.refill();
  }

  equipNow(key) {
    this.current = key;
    this.pending = null;
    this.switchPhase = null;
    this.switchT = 0;
    this.throwState = null;
    this.thrown = false;
    this.cancelReload();
    this.unscope();
    this.lastGun = key === 'rifle' || !this.hasRifle ? 'pistol' : 'rifle';
    this.previous = this.lastGun;
    this.show(key);
  }

  // 投掷物补到开局数量（grenades.*.count）。keep = true 时多买的不收走（波次之间），否则正好回到开局数量（重生、新一局）
  restock(keep = false) {
    for (const kind of Object.keys(this.throwables)) {
      const base = Game.Config.grenades[kind].count;
      this.counts[kind] = keep ? Math.max(this.counts[kind] || 0, base) : base;
    }
  }

  // 子弹和投掷物回到开局的样子（重生、新一局，keep = false）：枪里一个满弹匣 + spareMags 个备用弹匣，多买的随人一起没了。
  // 波次之间 keep = true：子弹至少补到开局那么多、枪里换满，多买的不收走
  refill(keep = false) {
    for (const g of Object.values(this.guns)) {
      const base = g.cfg.magSize + this.startReserve(g.cfg);
      const total = keep ? Math.max(g.ammo + g.reserve, base) : base;
      g.ammo = Math.min(g.cfg.magSize, total);
      g.reserve = total - g.ammo;
    }
    this.restock(keep);
    this.cancelReload();
    this.refreshHud();
  }

  // 买到一个投掷物（economy.js）
  addThrowable(kind) {
    this.counts[kind]++;
    this.refreshHud();
  }

  startReload() {
    const gun = this.guns[this.current];
    if (!gun || this.reloading || !this.canReload(gun) || this.player.onLadder) return;   // 梯子上不能换弹（#144），下来再换
    this.reloading = true;
    this.scopeWant = false;   // 换弹退出镜子，换完不自动回去（和 CS 一样）
    this.reloadTimer = gun.cfg.reloadTime;
    this.reloadEmpty = gun.ammo === 0;
    this.reloadCue = 0;
    this.refreshHud();
  }

  cancelReload() {
    if (!this.reloading) return;
    this.reloading = false;
    this.reloadTimer = 0;
    this.hud.setReload(null);
  }

  reloadProgress(gun) { return 1 - this.reloadTimer / gun.cfg.reloadTime; }

  // ---- 瞄准镜、拉栓（#110）----
  // 拉栓进度 0 ~ 1（开枪后 fireInterval 内），没在拉栓是 null
  cycleProgress(gun) {
    if (!gun.cfg.boltRack || this.cycleCue >= 2 && this.cooldown <= 0) return null;
    return Math.min(1, Math.max(0, 1 - this.cooldown / gun.cfg.fireInterval));
  }
  // 拉栓量 0 ~ 1：按 boltRack 的四个时间点拉开、停、推回
  cycleRack(gun) {
    const p = this.cycleProgress(gun);
    return p === null ? 0 : Game.Weapon.trap(p, gun.cfg.boltRack);
  }
  playCycleCues(gun) {
    const p = this.cycleProgress(gun);
    if (p === null) return;
    const [a, , c] = gun.cfg.boltRack;
    if (this.cycleCue === 0 && p >= a) { this.audio.rackBack(); this.audio.casing(0.3); this.cycleCue = 1; }
    if (this.cycleCue === 1 && p >= c) { this.audio.rackForward(); this.cycleCue = 2; }
  }

  // 开镜：想开（scopeWant）且手上是带镜的枪、没在换弹 / 切枪 / 拉栓，就过渡进去；条件不满足立刻退出
  updateScope(dt) {
    const gun = this.guns[this.current];
    const sc = gun && gun.cfg.scope;
    const on = !!sc && this.scopeWant && !this.reloading && !this.switchPhase && this.cooldown <= 0;
    this.scopeT = on ? Math.min(1, this.scopeT + dt / sc.time) : 0;
    this.applyScope(on ? sc : null);
  }

  // 立刻退出镜子（死了、重生、换枪）
  unscope() {
    this.scopeWant = false;
    this.scopeT = 0;
    this.applyScope(null);
  }

  // 按 scopeT 设镜头视野、灵敏度、移动速度、HUD 镜框
  applyScope(sc) {
    const t = sc ? this.scopeT * this.scopeT * (3 - 2 * this.scopeT) : 0;
    const zoom = sc ? 1 + (sc.zoom - 1) * t : 1;
    const base = THREE.MathUtils.degToRad(Game.Config.view.fov);
    const fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(base / 2) / zoom));
    if (Math.abs(this.camera.fov - fov) > 1e-4) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.player.lookScale = sc ? (1 / zoom) * (1 + (sc.sensitivity - 1) * t) : 1;
    this.player.speedScale = sc ? 1 + (sc.moveSlow - 1) * t : 1;
    const gun = this.guns[this.current];
    this.hud.setScope(this.scopeT >= 0.6, !gun || gun.cfg.crosshair !== false);
  }

  // 换弹音效：到了动作的时间点才响（不提前排好），中途切枪就不会再响
  playReloadCues(gun) {
    const cues = Game.Weapon.RELOAD[this.reloadEmpty ? 'empty' : 'normal'].cues;
    const p = this.reloadProgress(gun);
    while (this.reloadCue < cues.length && p >= cues[this.reloadCue].at) this.audio[cues[this.reloadCue++].sound]();
  }

  refreshHud() {
    const gun = this.guns[this.current];
    if (gun) {
      this.hud.setAmmo(gun.ammo, gun.cfg.magSize, this.unlimitedAmmo ? null : gun.reserve);
      this.hud.setReload(this.reloading ? this.reloadProgress(gun) : null);
    } else {
      this.hud.setThrowable(this.unlimitedThrowables ? '∞' : this.counts[this.current]);
    }
    const shown = this.pending || this.current;
    this.hud.setSlots(Game.Weapon.ORDER.map((key) => {
      const it = this.item(key);
      const out = { action: Game.Weapon.ACTIONS[key], name: it.cfg.name, on: key === shown };
      if (key === 'rifle' && !this.hasRifle) {   // 还没买主武器：这一格空着
        out.name = '主武器';
        out.none = true;
      } else if (!this.isGun(key)) {
        out.count = this.unlimitedThrowables ? '∞' : this.counts[key];
        out.empty = !this.hasThrowable(key);
      } else {
        out.empty = this.outOfAmmo(it);   // 一发都没了，这一格变暗（照样能切过去）
      }
      return out;
    }));
  }

  fire(gun) {
    const cfg = gun.cfg;
    gun.ammo--;
    if (this.onShot) this.onShot();   // main.js 接到 NPC 的"听声音"
    this.cooldown = cfg.fireInterval;
    this.cycleCue = 0;   // 栓动枪：开始拉栓（updateScope 看到 cooldown > 0 会退出镜子）

    // 1. 在准星周围的散布圆里随机取一个方向
    //    （先算散布再加累积，所以第一发总是最准的）
    const spread = this.currentSpread();
    this.bloom = Math.min(cfg.bloomMax, this.bloom + cfg.bloomPerShot);
    const r = spread * Math.sqrt(Math.random());
    const theta = Math.random() * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(theta) * r, Math.sin(theta) * r, -1)
      .normalize()
      .applyQuaternion(this.camera.quaternion);

    // 2. 发射射线：穿得过的东西穿过去，停在人或打不穿的东西上（#102，ballistics.js）
    this.raycaster.set(this.camera.position, dir);
    const power = cfg.penetration ?? 1;
    const shot = Game.Ballistics.trace(this.camera.position, dir, this.shootables, power, 120);
    const hit = shot.stop;

    if (this.onBullet) this.onBullet(this.camera.position, dir, shot.stopDist);   // 擦到 NPC 身边会暴露位置（#216）

    // 打穿的东西：入口、出口都冒尘土、留弹孔（出口按反着打进去算）
    for (const p of shot.passes) {
      this.addDecal(p.hit, dir, this.raycaster.ray);
      if (p.exit && p.thick > 0.01) this.addDecal(p.exit, dir.clone().negate(), p.exitRay);
    }

    this.hud.recordShot();
    if (hit) {
      const info = hit.object.userData;
      const head = info.part === 'head';
      if (info.target && info.target.onHit()) {
        this.hud.recordHit(head, false);
        head ? this.audio.headshot() : this.audio.hit();
      } else if (info.bot && info.part) {
        // 隔着东西打中：伤害按剩下的穿透力打折（#102）
        const dmg = shot.mul >= 1 ? cfg.damage[info.part] : Math.max(1, Math.round(cfg.damage[info.part] * shot.mul));
        const result = info.bot.takeDamage(dmg, {
          part: info.part, point: hit.point.clone(), dir: dir.clone(), force: cfg.knockback,
        });
        if (result) {
          this.hud.recordHit(head, result.killed);
          if (result.killed) this.audio.kill(head);
          else {
            head ? this.audio.headshot() : this.audio.hit();
            this.effects.bloodHit(hit.point, dir);   // 打死时的喷血由 NPC 自己触发
          }
        }
      }
      if (!info.bot) this.addDecal(hit, dir, this.raycaster.ray);   // 打中人冒血，打中别的留弹孔、冒尘土
    }

    // 3. 后坐力和效果
    this.player.addRecoil(cfg.recoilPitch, (Math.random() - 0.5) * cfg.recoilYaw);
    this.kick = 1;
    this.flashTimer = 0.04;
    gun.flash.rotation.z = Math.random() * Math.PI;
    this.audio.shot(this.current);
    if (!cfg.boltRack) this.audio.casing();   // 弹壳落地（#264）；栓动枪拉栓时才退壳，见 playCycleCues
    this.refreshHud();
  }

  // 打中墙、道具、地面（#259）：贴弹孔，冒一小团表面颜色的尘土和几粒碎屑（金属是火星）。
  // 静止物体的弹孔进 effects.holes（一个 InstancedMesh，一次绘制）；靶子会倒，弹孔挂在靶子上跟着走
  // 弹着点的声音（#264）：按离镜头的距离衰减，按在镜头左边还是右边分声道
  impactSound(point, metal) {
    const v = _sv.copy(point).sub(this.camera.position), d = v.length();
    const right = _right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.audio.impact(metal, d, d > 0.01 ? right.dot(v) / d : 0);
  }

  // ray：打中 hit 的那条射线（hit.distance 从它的起点算）；打穿后的出口是从背面反着打的射线（#102）
  addDecal(hit, dir, ray) {
    if (!hit.face) return;
    const visual = hit.object.userData.visual;
    if (visual) {
      // 打中的是看不见的代理方块：沿同一条射线在它前后 1.5 米内找模型真正的表面（只测这一个模型，每发一次）。
      // 找不到（从沙袋缝、车底空当穿进代理）就在代理上冒一团尘土，不留弹孔
      _ray.ray.copy(ray);
      _ray.near = Math.max(0, hit.distance - 1.5); _ray.far = hit.distance + 1.5;
      // 贴片（污渍、露砖、字）不算表面：弹孔落在它底下的模型面上、画在它上面（#358）
      const real = _ray.intersectObjects(visual, true).find((h) => h.face && h.object.visible && h.object.material.visible !== false && !h.object.material.userData.decal);
      if (!real) {
        this.effects.impact(hit.point, _n.copy(dir).negate(), dir, Game.Effects.surfaceInfo(null).color, false);
        this.impactSound(hit.point, false);
        return;
      }
      hit = real;
    }
    const obj = hit.object;
    _world.copy(obj.matrixWorld);
    if (obj.isInstancedMesh && hit.instanceId !== undefined) {   // 摆了很多份的模型：法线还要乘上这一份的摆放矩阵
      obj.getMatrixAt(hit.instanceId, _inst);
      _world.multiply(_inst);
    }
    const normal = hit.face.normal.clone().transformDirection(_world);
    if (normal.dot(dir) > 0) normal.negate();   // 双面的面片（篷布）从背面打中：朝向开枪的这边
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const fx = Game.Config.impactFx;
    const surf = Game.Effects.surfaceInfo(mat);
    this.effects.impact(hit.point, normal, dir, surf.color, surf.metal > fx.metalness);
    this.impactSound(hit.point, surf.metal > fx.metalness);
    if (mat && (mat.alphaTest > 0 || mat.transparent)) return;   // 伪装网这种镂空的：只冒尘土，不留弹孔

    if (!obj.userData.target) { this.effects.addHole(hit.point, normal); return; }
    const decal = new THREE.Mesh(this.decalGeo, this.decalMat);
    Game.Effects.holeMatrix(decal.matrix, hit.point, normal, fx.holeSize[0] + Math.random() * (fx.holeSize[1] - fx.holeSize[0]));
    decal.matrix.decompose(decal.position, decal.quaternion, decal.scale);
    decal.userData.isDecal = true;
    decal.renderOrder = Game.Config.graphics.decals.order.hole;
    this.scene.add(decal);
    obj.attach(decal);  // 挂到被打中的物体上，靶子倒下时弹孔跟着走

    this.decals.push(decal);
    if (this.decals.length > 80) this.decals.shift().removeFromParent();
  }

  // 枪模动画：开枪后坐、换弹下沉、切枪、投掷、转视角时的惯性晃动、走路晃动
  // 中弹（main.js 的 player.onDamage 调用）：枪被震得往下一沉、歪向一边
  onHurt(amount) {
    this.hurt = Math.min(1, Math.max(this.hurt, amount / 100 + 0.3));
    this.hurtSide = Math.random() < 0.5 ? 1 : -1;
  }

  animate(dt) {
    this.kick -= this.kick * Math.min(1, dt * 18);
    this.hurt -= this.hurt * Math.min(1, dt * 6);

    // 视角晃动：枪模稍微"跟不上"鼠标，显得有重量
    const look = this.player.lastLook;
    this.sway.x += (-look.x * 0.0006 - this.sway.x) * Math.min(1, dt * 10);
    this.sway.y += (look.y * 0.0006 - this.sway.y) * Math.min(1, dt * 10);
    this.sway.clampScalar(-0.04, 0.04);

    const bob = this.player.bobPhase;
    const moving = Math.min(1, this.player.horizontalSpeed() / Game.Config.player.walkSpeed) * (this.player.onGround ? 1 : 0);
    const crouch = this.player.crouchT;   // 下蹲时枪稍微抬高靠近一点
    const dipSwitch = this.switchDip();

    const it = this.item(this.current);
    const m = it.model;
    const dipHurt = this.hurt * Game.Config.hitReaction.gunDip;
    const swayX = this.sway.x + Math.cos(bob * 0.5) * 0.012 * moving - crouch * 0.02 + dipHurt * 0.4 * this.hurtSide;
    const swayY = this.sway.y - Math.abs(Math.sin(bob * 0.5)) * 0.01 * moving + crouch * 0.015 - dipSwitch * 0.26 - dipHurt;

    if (this.guns[this.current]) {
      // 换弹：按 Weapon.RELOAD 的时间段算出各个动作的进度（0 ~ 1），再叠到枪、弹匣、左手、机柄上
      const r = this.reloading ? Game.Weapon.reloadPose(this.reloadProgress(it), this.reloadEmpty) : Game.Weapon.REST_POSE;
      const dip = r.tilt;

      // 弹匣：往下往后抽出，越抽越快（像是被甩掉），抽到底就藏起来；新弹匣跟着左手从下面上来
      it.mag.position.set(it.magHome.x, it.magHome.y - r.mag * it.magDrop, it.magHome.z - r.mag * it.magBack);
      it.mag.rotation.x = r.mag * it.magTilt;
      it.mag.visible = r.mag < 0.98;

      // 左手：伸去抓弹匣 → 跟着弹匣出来 → 往下离开画面拿新弹匣 → 托着新弹匣插回去 → 回到护木
      it.leftHand.position.lerpVectors(it.leftHome, it.leftGrab, r.grab);
      it.leftHand.position.y -= r.mag * it.magDrop + r.away * 0.22;
      it.leftHand.position.z -= r.mag * it.magBack - r.away * 0.08;

      // 拉机柄 / 套筒：开枪时随后坐往后跳；空枪换弹最后拉到底再放开（上膛）；栓动枪开一枪拉一次栓
      const cycle = this.cycleRack(it);
      const boltKick = it.cfg.boltRack ? 0 : this.kick;   // 栓动枪开枪时枪栓不动，拉栓才动
      it.bolt.position.z = it.boltHome.z + Math.max(boltKick, r.rack * 1.4, cycle * 1.4) * it.boltKick;
      // 开镜：枪往画面中间、往上抬，过渡到一大半就藏起来（看镜框）
      const ads = this.scopeT * this.scopeT;
      m.visible = this.scopeT < 0.6;

      // jolt：新弹匣拍进去、机柄放开撞回去时，枪身被震一下
      m.position.set(
        it.basePos.x * (1 - ads) + swayX - dip * 0.02 + cycle * 0.01,
        it.basePos.y + swayY + dip * 0.035 + r.jolt * 0.012 + ads * 0.06 - cycle * 0.015,
        it.basePos.z + this.kick * it.kickBack + dip * 0.03 - r.jolt * 0.01
      );
      m.rotation.set(
        it.baseRot.x + this.kick * it.kickUp + dip * 0.2 + r.jolt * 0.06 - dipSwitch * 0.7,
        it.baseRot.y * (1 - ads) + this.sway.x * 2 + dip * 0.12,
        it.baseRot.z - dip * 0.55 - r.rack * 0.06 - cycle * 0.12   // 换弹时枪身朝内侧倾，弹匣和左手转到镜头这边；上膛 / 拉栓时微微一歪
      );

      this.flashTimer -= dt;
      const on = this.flashTimer > 0;
      it.flash.visible = on;
      this.worldFlash.intensity = on ? 2 : 0;
    } else {
      // 投掷：拉环时往后上方引，攥着不动；挥臂时向前上方甩出去。手雷离手后手还在，把动作做完
      const cfg = Game.Config.grenades;
      let back = 0, swing = 0;
      if (this.throwState === 'hold') {
        const p = Math.min(1, this.holdT / cfg.pullTime);
        back = p * p * (3 - 2 * p);
      } else if (this.throwState === 'swing') {
        const p = Math.min(1, this.swingT / cfg.swingTime);
        back = Math.max(0, 1 - p * 2.5);
        swing = Math.sin(p * Math.PI * 0.6) / Math.sin(Math.PI * 0.6);
      }
      if (it.pin) it.pin.visible = !this.throwState;
      it.grenade.visible = !this.thrown;
      m.position.set(
        it.basePos.x + swayX - swing * 0.05,
        it.basePos.y + swayY + back * 0.045 + swing * 0.2,
        it.basePos.z + back * 0.03 - swing * 0.3
      );
      m.rotation.set(
        it.baseRot.x - dipSwitch * 0.5 + back * 0.5 - swing * 1.1,
        it.baseRot.y + this.sway.x * 2,
        it.baseRot.z
      );
      this.worldFlash.intensity = 0;
    }
    this.worldFlash.position.copy(this.camera.position);
    it.arms.solve();   // 枪动完了再让手臂跟上
  }
};

// 滚轮切换的顺序，和按键动作的对应关系
Game.Weapon.ORDER = ['rifle', 'pistol', 'frag', 'flash', 'smoke'];
Game.Weapon.ACTIONS = { rifle: 'slotRifle', pistol: 'slotPistol', frag: 'slotFrag', flash: 'slotFlash', smoke: 'slotSmoke' };

// 换弹动作的时间表：都是换弹进度 p（0 ~ 1）上的区间，乘 reloadTime 就是秒。
// 空枪和非空枪总时长一样（NPC 用同一个 reloadTime），空枪把前面压缩一点，腾出最后一段拉机柄。
// 枪身回正（tilt 下降）要和左手回护木（grab 下降）同步，否则枪还歪着、左手已经回去，袖子会被拉得很长。
// 改了时间段要截图看看（docs/testing.md 的逐帧推进），手和弹匣要对得上。
//   tilt  枪身侧倾抬起 / 回位       grab  左手去抓弹匣 / 回护木
//   out   旧弹匣抽出               away  左手下去拿新弹匣（离开画面）     in  新弹匣插入
//   seat  拍实的震动               rack  拉机柄到底（空枪）               release  放开机柄撞回去
// cues 是音效的时间点，sound 是 audio.js 里的方法名
Game.Weapon.RELOAD = {
  normal: {
    tilt: [0, 0.14, 0.74, 0.92], grab: [0.04, 0.16, 0.74, 0.9], out: [0.16, 0.32], away: [0.3, 0.42, 0.5, 0.6],
    in: [0.56, 0.7], seat: [0.7, 0.08], rack: null,
    cues: [{ at: 0.17, sound: 'magOut' }, { at: 0.7, sound: 'magIn' }],
  },
  empty: {
    tilt: [0, 0.12, 0.6, 0.76], grab: [0.03, 0.13, 0.6, 0.74], out: [0.13, 0.27], away: [0.25, 0.35, 0.42, 0.5],
    in: [0.47, 0.6], seat: [0.6, 0.07], rack: [0.7, 0.8, 0.84],    // 机柄：0.7 开始拉，0.8 拉到底，停到 0.84 放开
    cues: [{ at: 0.14, sound: 'magOut' }, { at: 0.6, sound: 'magIn' }, { at: 0.72, sound: 'rackBack' }, { at: 0.84, sound: 'rackForward' }],
  },
};
Game.Weapon.REST_POSE = { tilt: 0, grab: 0, mag: 0, away: 0, jolt: 0, rack: 0 };
{
  const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  // 梯形：a → b 升到 1，c → d 降回 0
  const trap = (p, [a, b, c, d]) => smooth((p - a) / (b - a)) * (1 - smooth((p - c) / (d - c)));
  Game.Weapon.trap = trap;
  // 单个脉冲：从 t 开始，持续 w，先冲上去再衰减
  const pulse = (p, [t, w]) => (p < t || p > t + w ? 0 : Math.sin(((p - t) / w) * Math.PI) * (1 - (p - t) / w));

  // 换弹进度 p → 各个动作的量
  Game.Weapon.reloadPose = (p, empty) => {
    const T = empty ? Game.Weapon.RELOAD.empty : Game.Weapon.RELOAD.normal;
    // 弹匣：抽出时加速（平方），插入时减速，拍实
    const out = Math.min(1, Math.max(0, (p - T.out[0]) / (T.out[1] - T.out[0])));
    const inn = smooth((p - T.in[0]) / (T.in[1] - T.in[0]));
    const mag = p < T.in[0] ? out * out : 1 - inn;
    let rack = 0, jolt = pulse(p, T.seat);
    if (T.rack) {
      const [a, b, c] = T.rack;
      rack = p < a ? 0 : p < b ? smooth((p - a) / (b - a)) : p < c ? 1 : Math.max(0, 1 - (p - c) / 0.02);   // 放开时一下弹回
      jolt = Math.max(jolt, pulse(p, [c, 0.08]));
    }
    return { tilt: trap(p, T.tilt), grab: trap(p, T.grab), mag, away: trap(p, T.away), jolt, rack };
  };
}

// 每把枪在画面里怎么摆、手握在哪。key 和 config.js 的 loadout.rifle / loadout.pistol 一致（找不到时用 ak / beretta 的）。
// 坐标都是枪自己的局部坐标（-z 枪口，+y 上，单位米），握持坐标系见 gunmodel.js 的 buildArms：
//   right / left  右手、左手：R 握把半径，pos 握持中心，quat 握持方向，armDir 手臂伸出画面的方向
//   leftGrab      换弹时左手去抓弹匣的位置
//   scale / basePos / baseRot  枪模缩放和在画面右下角的位置、朝向（枪口略微朝准星方向内收）
//   boltKick      拉机柄 / 套筒开枪时往后跳多少；magDrop / magBack / magTilt 换弹时弹匣往下、往后抽多少，转多少
//   kickBack / kickUp  每发枪身后坐、上抬；flashSize 枪口火焰大小
// 换了枪模要重新对手的位置：用侧视截图检查手有没有握在握把和护木上（docs/architecture.md 的"已知的坑"）
{
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const tilt = (a) => new THREE.Quaternion().setFromEuler(new THREE.Euler(a, 0, 0));
  // 左手托护木（护木轴线是 z）：先摆成掌心正朝上，再绕护木轴往右转 SUPPORT_ROLL，让手从左下方斜着包住护木。
  // 掌心正朝上时手指横着朝右、手腕在护木正左边，小臂只能水平往左伸，手肘折在画面中间（#11）；
  // 转过来以后手腕到了护木左下方，小臂顺着从画面左下角伸出去，手肘在画面外。
  const SUPPORT_ROLL = 30 * Math.PI / 180;
  const cradle = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), SUPPORT_ROLL)
    .multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 1, 0), V(0, 0, -1), V(-1, 0, 0))));

  Game.Weapon.VIEW = {
    ak: {
      right: { R: 0.024, pos: V(0, -0.052, 0.13), quat: tilt(-0.25), armDir: V(0.35, -0.6, 0.72) },
      left: { R: 0.036, pos: V(0, 0.022, -0.215), quat: cradle, armDir: V(-0.62, -0.58, 0.53) },
      leftGrab: V(0, -0.13, -0.095),
      scale: 0.75, basePos: V(0.155, -0.15, -0.5), baseRot: new THREE.Euler(0.0, 0.07, 0.0),
      boltKick: 0.07, magDrop: 0.16, magBack: 0.05, magTilt: 0.5,
      kickBack: 0.06, kickUp: 0.05, flashSize: 0.26,
    },
    m4: {
      right: { R: 0.024, pos: V(0, -0.1, 0.11), quat: tilt(-0.35), armDir: V(0.35, -0.6, 0.72) },
      left: { R: 0.034, pos: V(0, 0.0, -0.2), quat: cradle, armDir: V(-0.62, -0.58, 0.53) },
      leftGrab: V(0, -0.13, -0.03),
      scale: 0.75, basePos: V(0.155, -0.15, -0.46), baseRot: new THREE.Euler(0.0, 0.07, 0.0),
      boltKick: 0.03, magDrop: 0.16, magBack: 0.02, magTilt: 0.3,
      kickBack: 0.055, kickUp: 0.045, flashSize: 0.24,
    },
    // 狙击枪（#110）：枪长 1.15 米，握把在 z = 0.12（build.py 的 GRIP_Z），左手托在护木中段；
    // 瞄准镜很高，枪摆得比步枪低一点、靠右一点，镜子不挡准星
    sniper: {
      right: { R: 0.024, pos: V(0, -0.068, 0.14), quat: tilt(-0.35), armDir: V(0.35, -0.6, 0.72) },
      left: { R: 0.036, pos: V(0, -0.004, -0.34), quat: cradle, armDir: V(-0.62, -0.58, 0.53) },
      leftGrab: V(0, -0.12, -0.04),
      scale: 0.62, basePos: V(0.15, -0.165, -0.47), baseRot: new THREE.Euler(0.0, 0.07, 0.0),
      boltKick: 0.07, magDrop: 0.16, magBack: 0.03, magTilt: 0.3,
      kickBack: 0.09, kickUp: 0.09, flashSize: 0.32,
    },
    // 默认手枪（#106）：负责人买的模型，assets-src/models/gun/pistol/build.py 加工，全长 0.217，握把中心约在 z = 0.04
    beretta: {
      right: { R: 0.026, pos: V(0, -0.046, 0.04), quat: tilt(-0.2), armDir: V(0.35, -0.6, 0.72) },
      // 双手持握：左手从另一侧包住握把和右手手指
      left: { R: 0.036, pos: V(0, -0.062, 0.035), quat: tilt(-0.2), armDir: V(-0.62, -0.5, 0.6) },
      leftGrab: V(0, -0.13, 0.045),
      scale: 0.72, basePos: V(0.105, -0.075, -0.34), baseRot: new THREE.Euler(0.02, 0.07, 0.0),
      boltKick: 0.036, magDrop: 0.13, magBack: 0.02, magTilt: 0,
      kickBack: 0.045, kickUp: 0.14, flashSize: 0.17,
    },
    sg: {
      right: { R: 0.026, pos: V(0, -0.04, 0.03), quat: tilt(-0.3), armDir: V(0.35, -0.6, 0.72) },
      left: { R: 0.036, pos: V(0, -0.056, 0.025), quat: tilt(-0.3), armDir: V(-0.62, -0.5, 0.6) },
      leftGrab: V(0, -0.13, 0.04),
      scale: 0.72, basePos: V(0.105, -0.075, -0.34), baseRot: new THREE.Euler(0.02, 0.07, 0.0),
      boltKick: 0.03, magDrop: 0.12, magBack: 0.03, magTilt: 0,
      kickBack: 0.045, kickUp: 0.14, flashSize: 0.17,
    },
  };
}
