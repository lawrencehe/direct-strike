// ============================================================
// NPC + 对战模式管理（1v1 对决 / 小队对战 / 波次）
//
// 阵营（#187）：每个 NPC 有 team，玩家是 0 队。对决、波次里 NPC 都是 1 队（敌人）；小队对战里还有和玩家同队的队友 NPC。
//   NPC 不再只盯着玩家：感知时在所有活着的敌人（对方队的玩家和 NPC）里挑一个当目标（this.foe），
//   开枪、追击、丢雷、听枪声都对着它。对决、波次里敌人只有玩家，行为和以前一样。
//
// 每个 NPC 是一个"状态机"，在几种状态之间切换：
//   patrol（巡逻）  ：在地图标好的巡逻点之间走，没发现玩家
//   combat（交战）  ：看见玩家 → 反应一下 → 转身、左右横移、点射
//   search（搜索）  ：玩家躲起来了 → 去推算的玩家位置找，没找到就去附近"从这看不到"的点接着找（#54）
//   dead（阵亡）    ：布娃娃倒下、流血，几秒后消失（见 ragdoll.js）
//
// 装备和玩家一样（config.js 的 weapons 和 grenades）：
//   AK 打空了，玩家离得近就掏手枪，远了就换弹；脱离交战后收起手枪、把 AK 换满。
//   手雷 / 闪光：玩家躲起来后，等一小会儿再判断玩家躲到了哪：
//     按玩家消失时的移动方向往前推（推到墙就停），玩家开枪会暴露位置（听声音）。
//     出手前用 grenades.simulate 把几种角度、力度都预演一遍（反弹、滚动、引信都算），
//     挑爆点离目标最近、视线没被挡住的那一种；怎么丢都炸不到就不丢，留着。
//   丢闪光后背过身去，免得闪到自己。烟雾：血少时丢在自己和玩家之间，然后后撤。
//
// 张望（#54）：没看见玩家时（巡逻、搜索）视线不只盯着脚下的路，每隔一会儿往左右扫一眼，
//   有线索（推算 / 听到的位置）时多往那边看；确定玩家在哪（刚看见、刚听到枪声、刚被打）时才直奔过去、只盯着那边。
//   视线就是 NPC 的朝向，感知用的也是它，所以张望能更早发现从侧面摸过来的玩家。
//
// 能力分层（#154）：每个 NPC 带六项能力（枪法 / 反应 / 察觉 / 跟枪 / 身法 / 战术，0 ~ 100），
//   出生时 abilities() 按 config.bots.skill.effects 换算成实际数值 this.ab，AI 里散布、反应、视野、转身…都读它。
//
// "看见"的判断（感知）有三个条件，全部满足才算看见：
//   1. 距离够近   2. 在视野角度内（背后看不见）   3. 中间没有墙挡着（射线检测）
//
// 下蹲、跳、掩体（#223，config.bots.crouch / jump / cover）：
//   身高、眼睛高度跟着蹲下的程度（crouchT）变：碰撞盒、别人瞄准的高度、看见别人 / 被别人看见都按蹲下的算，判定盒挂在骨骼上跟着动作变矮。
//   跳：寻路（nav.js）把矮障碍物当成跳得上去的格子，路线上落脚的点带 jump，走到跟前起跳，落到上面再走下来。
//   掩体：寻路格子建好时记下所有"贴着下蹲掩体 / 站立掩体"的点（nav.covers），交战中按战术能力隔一会儿考虑一次，
//   挑附近对目标藏得住、又打得出去的点跑过去（findCover），然后 躲 → 打 → 躲 来回几次（coverStep）：
//   下蹲掩体蹲下躲、站起来打；站立掩体贴墙躲、往旁边挪一步探身打。躲着看不见目标时不算丢了目标（不转去搜索），
//   探出来一阵还看不见、目标绕到侧面掩体挡不住了、目标太近，就离开掩体。
//
// 外观（模型、动画、判定盒）在 character.js 里，这里只管"脑子"和位置。
// ============================================================
Game.Bots = (function () {
  const RADIUS = 0.3;
  const HEIGHT = 1.8;
  const EYE = 1.6;

  const rand = (a, b) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(rand(a, b + 1));

  // 把角度限制在 -π ~ π，用于计算"还要转多少度"
  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  // 朝向 (dx, dz) 方向所需的 yaw（和玩家用同一套约定：yaw=0 朝 -z）
  const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
  const _eye = new THREE.Vector3(), _seg = new THREE.Vector3(), _toEye = new THREE.Vector3();   // bulletSounds 用

  // NPC 能力（#154）：六项能力（0 ~ 100）→ 这个 NPC 实际用的数值（config.bots.skill.effects）。
  // 范围是 [最小, 最大] 的（反应时间、点射发数…）两端各自插值，用的时候再在里面随机
  function abilities(stats) {
    const out = {};
    for (const [k, e] of Object.entries(Game.Config.bots.skill.effects)) {
      const t = Math.pow(THREE.MathUtils.clamp((stats[e.stat] ?? 50) / 100, 0, 1), e.curve || 1);
      const [a, b] = e.range;
      out[k] = Array.isArray(a) ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] : a + (b - a) * t;
    }
    return out;
  }
  // 某个等级的六项能力，每项再加 bonus（波次越往后越强），封顶 100
  function levelStats(level, bonus = 0) {
    const L = Game.Config.bots.skill.levels;
    const base = (L[level] || L[Game.Config.bots.skill.level] || Object.values(L)[0]).stats;
    const s = {};
    for (const k of Object.keys(base)) s[k] = Math.min(100, base[k] + bonus);
    return s;
  }

  // ---------------- 单个 NPC ----------------
  class Bot {
    constructor(manager, x, z, yaw, stats, guns, team = 1) {
      this.mgr = manager;
      this.team = team;                // 阵营（#187）：1 = 敌方；和玩家同队（0）就是队友
      this.foe = null;                 // 现在盯着的敌人（玩家或对方的 NPC），见 currentFoe / perceive
      this.stats = stats;              // 六项能力 0 ~ 100（#154）
      this.ab = abilities(stats);      // 由能力算出的实际数值：散布、反应、视野…
      this.pos = new THREE.Vector3(x, 0, z);
      this.vel = new THREE.Vector3();
      this.yaw = yaw;
      this.health = Game.Config.bots.health;
      this.alive = true;
      this.protect = manager.protectTime();   // 出生保护的剩余秒数（#97）：不掉血、罩着护盾外壳（#162），自己开枪就结束
      this.home = null;                // 这条命的出生点（小队对战走出它的出生圈就结束保护，#191）
      this.ghosted = false;            // 现在是不是半透明（小队对战的出生保护，#191）
      this.shell = null;               // 护盾外壳（#162）：出生时罩上，保护结束时胀开散掉
      this.shellBreak = -1;            // 外壳散掉的进度（秒），-1 = 还没开始
      this.fromPlayer = { hits: 0, dmg: 0 };   // 被玩家打中几次、掉了多少血（死后对手卡片上"你打中他"，#162）
      this.hitsOnPlayer = 0;                  // 打中玩家几次
      this.state = 'patrol';

      this.waypoint = null;
      this.seesPlayer = false;         // 看不看得见目标（this.foe）。名字沿用对决时代，目标不一定是玩家（#187）
      this.lastSeen = new THREE.Vector3();
      this.lastSeenVel = new THREE.Vector3();   // 最后看见时目标的水平速度（推算目标躲到了哪）
      this.sinceSeen = 0;              // 离最后一次看见（或听见）目标过了几秒
      this.nadeDelay = 0;              // 丢失视线后等多久才决定丢不丢雷
      this.alertTimer = 0;            // 被打后的一段时间里，背后也"看得见"
      this.perceiveTimer = Math.random() * 0.2;
      this.reaction = 0;
      this.burstLeft = 0;
      this.fireTimer = 0;
      this.strafeDir = 0;
      this.strafeTimer = 0;
      this.searchTimer = 0;
      this.searchOrigin = new THREE.Vector3();   // 这次搜索的出发点：推算 / 听到的玩家位置
      this.searchPos = new THREE.Vector3();      // 现在要去查看的点
      this.searchVisited = [];                   // 这次搜索已经看过的点
      this.searchPause = 0;                      // 到了一个点，站住张望的剩余时间
      this.pauseYaw = 0;                         // 站住张望时以哪个方向为中心
      this.hasIntel = false;                     // 知不知道玩家大概在哪（看见过、听见过、被打过）
      this.intelOf = null;                       // lastSeen 是谁的位置（currentFoe 会换成最近的敌人，不能用 foe 代替，#216）
      this.flanking = false;                     // 按上一条命的记忆绕路中：先去绕路点，再去记忆的位置（#216）
      this.recallNade = false;                   // 绕到位后还可以朝那个位置考虑丢一次雷（#216）
      this.hunting = false;                      // 这次搜索是自己判断的（engage）：离得远时跑过去（#216）
      this.guessing = false;                     // 这次搜索去的是推算的出生点，没有实际线索（#216）
      this.shotAt = -Infinity;                   // 上次开枪的时刻（mgr.clock），看得见他的队友据此判断那边在交火（#216）
      this.dangers = new Map();                  // 危险点：自己上次死的地方、亲眼看到的队友尸体，谁 → { pos, t }（#216）
      this.engageT = 0;                          // 隔多久再判断一次去哪（没有线索时不用每帧查）
      this.stepHeardAt = -Infinity;              // 上次听到脚步的时刻（#216）
      this.scanTimer = 0;                        // 张望：多久后换一个方向看
      this.scanOffset = 0;                       // 张望：视线偏离"中心方向"多少弧度
      this.scanSide = Math.random() < 0.5 ? 1 : -1;

      this.progressTimer = 0;          // 卡住检测
      this.progressFrom = this.pos.clone();
      this.detour = null;
      this.detourTimer = 0;
      this.detourSide = 1;
      this.stuckCount = 0;
      this.path = null;                // 寻路（#92）：A* 算出的拐角点，沿着走
      this.pathIdx = 0;
      this.pathGoal = new THREE.Vector3();
      this.repathT = 0;
      this.climb = null;               // 正在爬梯子（#144）：{ l 梯子, up, phase: 'align' | 'climb' | 'mount' }
      this.crouchT = 0;                // 蹲下的程度 0 站 ~ 1 蹲（#223），按 crouch.time 平滑过渡
      this.onGround = true;
      this.airT = 0;                   // 离地多久了（走下台阶的一瞬间不算跳）
      this.jumped = false;             // 这次离地是自己跳的
      this.fallTop = 0;                // 这次离地以来到过的最高处（脚底高度），落地时算摔了多高（#329）
      this.landSlow = 0;               // 摔了以后腿软的剩余时间：走得慢（#329）
      this.role = manager.roleOf(team); // 攻守地图的小队对战（#329）：'defend' 守楼 / 'attack' 攻楼；别的都是 null
      this.post = null;                // 守方：现在守的位置（world.navPoints 里 role 是 guard 的点）
      this.postUntil = 0;              // 守到什么时候（mgr.clock）换一个位置
      this.entry = null;               // 攻方：这条命打算从哪个入口进楼（role 是 entry 的点），定了不换
      this.lane = [];                  // 攻方：去入口前先穿过的走廊路点（role 是 approach 的点，#333），按顺序走，走一个去掉一个
      this.cover = null;               // 正在用的掩体（#223）：{ x, y, z, kind: 'crouch' | 'stand', peek, side, phase: 'go' | 'hide' | 'peek', t, cycles, max }
      this.coverThink = rand(0.5, 1.5); // 多久后考虑一次要不要找掩体

      this.deathTimer = 0;
      this.aimPoint = new THREE.Vector3();
      this.blind = 0;                  // 被闪光弹致盲的剩余时间
      this.stun = 0;                   // 中弹硬直的剩余时间：站住、不开枪、不丢雷（#60）
      this.stunCool = 0;               // 这段时间内再中弹不会再硬直

      // 装备：和玩家同一套枪，每次出生随机挑一把主武器、一把手枪，一定有主武器（#54、#90）+ 三种雷。
      // 子弹也和玩家开局一样：枪里一个弹匣 + spareMags 个备用弹匣，NPC 买不了（#7）
      const G = Game.Config.grenades;
      this.gunKeys = guns;
      this.gun = { rifle: Game.Settings.gunConfig('rifle', guns.rifle), pistol: Game.Settings.gunConfig('pistol', guns.pistol) };
      const W = { ...this.gun, spareMags: Game.Config.weapons.spareMags };
      this.weapon = 'rifle';
      this.ammo = { rifle: W.rifle.magSize, pistol: W.pistol.magSize };                         // 枪里的
      this.reserve = { rifle: W.spareMags * W.rifle.magSize, pistol: W.spareMags * W.pistol.magSize };   // 备弹
      this.reloadT = 0;                // 换弹剩余时间
      this.switchT = 0;                // 切枪剩余时间
      this.switchTo = null;
      this.nades = { frag: G.frag.count, flash: G.flash.count, smoke: G.smoke.count };
      this.throwing = null;            // 正在丢的雷：{ kind, target, t, released }
      this.nadeCooldown = rand(1, 3);
      this.lookAway = 0;               // 丢完闪光背过身的剩余时间
      this.retreatT = 0;               // 丢完烟后撤的剩余时间
      this.wallbang = null;            // 隔墙扫射（#102）：{ pos 朝哪打（推算的位置，胸口高度）, t 还扫几秒 }
      this.nadeChecked = false;        // 这次丢失视线后是否已经考虑过丢雷
      this.bleedTime = 0;              // 尸体还要流多久的血
      this.pooled = false;             // 血泊是不是已经开始渗了
      this.bloodPos = new THREE.Vector3();

      this.box = new THREE.Box3();
      this.updateBox();

      const ally = team === manager.player.team;   // 队友（#187）：身上有识别灯、头顶有箭头，敌人都没有（#190）
      this.model = Game.Character.create(guns, { iff: ally });
      for (const m of this.model.hitMeshes) m.userData.bot = this;
      manager.scene.add(this.model.root);
      this.marker = ally ? allyMarker() : null;
      this.markerT = 0;                // 多久后再查一次"你看不看得见这个队友"
      this.markerSeen = false;
      if (this.marker) manager.scene.add(this.marker);
      this.syncModel(0);
    }

    get meshes() { return this.model.hitMeshes; }

    // 和玩家同一套读法（#187）：别的 NPC 拿它当目标时，瞄准、推算位置、判断跑多快都不用分是玩家还是 NPC
    get position() { return this.pos; }
    get velocity() { return this.vel; }
    get height() { return HEIGHT + (Game.Config.bots.crouch.height - HEIGHT) * this.crouchT; }
    eyeHeight() { return EYE + (Game.Config.bots.crouch.eye - EYE) * this.crouchT; }
    horizontalSpeed() { return Math.hypot(this.vel.x, this.vel.z); }
    getBox() { return this.box; }

    // 现在的对手：盯着的那个还活着就是他，否则挑最近的活着的敌人（没有就 null）。对决、波次里永远是玩家
    // 小队对战里出生保护中的敌人（半透明，#191）不当目标：打不了，也不追
    currentFoe() {
      if (this.foe && this.foe.alive && !this.mgr.ghost(this.foe)) return this.foe;
      let best = null, bd = Infinity;
      for (const f of this.mgr.foesOf(this, true)) {
        const d = Math.hypot(f.position.x - this.pos.x, f.position.z - this.pos.z);
        if (d < bd) { bd = d; best = f; }
      }
      return (this.foe = best);
    }

    updateBox() {
      this.box.min.set(this.pos.x - RADIUS, this.pos.y, this.pos.z - RADIUS);
      this.box.max.set(this.pos.x + RADIUS, this.pos.y + this.height, this.pos.z + RADIUS);
    }

    // 被打中。返回 null 表示已经死了（打尸体不算）
    // hit: { part, point, dir, force, explosion } 决定死法和血往哪喷，见 ragdoll.js
    //   byBot：不是玩家打的（NPC 的子弹或雷）；attacker：谁打的（玩家或 NPC，#187），没写时 byBot 以外都算玩家
    // 出生保护期间（#97）也返回 null：不掉血，也没有命中提示
    takeDamage(amount, hit = {}) {
      if (!this.alive || this.protect > 0) return null;
      if (!hit.byBot) { this.fromPlayer.hits++; this.fromPlayer.dmg += Math.min(amount, this.health); }
      this.health -= amount;
      this.model.hitFlash();
      if (this.health > 0) this.hitReaction(amount, hit);
      if (this.health > 0) this.mgr.hurtSound(this, amount / Game.Config.bots.health);   // 中弹声：按掉血分档、按距离（#266）

      // 被敌人打了就警觉：转身找打自己的人（被自己人的雷炸到不算）
      const from = hit.attacker || (hit.byBot ? null : this.mgr.player);
      const hostile = !!from && from !== this && from.team !== this.team;
      if (hostile) this.alertTimer = 3;
      this.perceiveTimer = 0;
      if (!this.seesPlayer && hostile) {
        this.foe = this.intelOf = from;
        this.lastSeen.copy(from.position);
        this.lastSeenVel.set(0, 0, 0);
        this.sinceSeen = 0;
        this.startSearch(this.lastSeen);
      }

      if (this.health <= 0) {
        this.alive = false;
        this.state = 'dead';
        if (this.marker) this.marker.visible = false;   // 阵亡后不再走 syncModel，标记在这里关，不然会一直留在尸体上方（#210）
        this.model.setWeapon(this.weapon, true);   // 丢雷时死了，枪也要掉出来
        const head = hit.part === 'head';
        this.model.flash = 0;   // 闪红是"打中了但没死"的反馈，死的时候看血和动作
        // 爆头打飞头盔（#116）：在建布娃娃之前取，头盔才在头上的位置
        const helmet = head && hit.dir && this.model.detachHelmet ? this.model.detachHelmet() : null;
        if (helmet) this.mgr.effects.flyingProp(helmet.mesh, helmet.center, hit.dir, this.vel);
        this.model.die({ ...hit, vel: this.vel, colliders: this.mgr.colliders });
        this.mgr.deathSound(this);
        if (hit.point && hit.dir) this.mgr.effects.bloodBurst(hit.point, hit.dir, head);
        this.bleedTime = head ? 2.2 : 1.4;
        this.bleedRate = head ? 26 : 12;
        this.poolSize = head ? 0.95 : 0.8;
        this.mgr.onBotKilled(this, hit);
        return { killed: true };
      }
      return { killed: false };
    }

    // 中弹反应（#60，参数在 config.hitReaction，和玩家同一套）：硬直一小会儿，身体往后一缩。
    // 枪打中硬直 stunBullet 秒，之后 stunImmune 秒内再中弹不再硬直；手雷按伤害算、不受免疫限制
    hitReaction(amount, hit) {
      const c = Game.Config.hitReaction;
      const s = hit.explosion ? Math.min(c.stunMax, amount * c.stunPerDamage) : c.stunBullet;
      if (hit.explosion || this.stunCool <= 0) {
        this.stun = Math.max(this.stun, s);
        this.stunCool = this.stun + c.stunImmune;
        this.burstLeft = 0;   // 点射被打断
      }
      this.model.flinch(hit.dir || null, Math.min(1.5, amount / 34), hit.part);
    }

    // 返回 true 表示可以从场景里移除了
    update(dt) {
      if (!this.alive) {
        this.deathTimer += dt;
        this.updateShell(dt);   // 外壳正在散开时被打死：接着散完（#162）
        this.model.update(dt);
        this.updateBleeding(dt);
        return this.deathTimer > Game.Config.ragdoll.corpseTime;
      }

      const cfg = Game.Config.bots;
      if (this.protect > 0) this.protect = Math.max(0, this.protect - dt);
      // 小队对战的出生保护（#191）：保护中身体半透明，结束时恢复
      const ghost = this.mgr.ghost(this);
      if (ghost !== this.ghosted) { this.ghosted = ghost; this.model.setGhost(ghost ? Game.Config.spawnProtect.squad.ghostOpacity : 1); }
      // 目标（#187）：看不见任何敌人时，朝最后看见 / 听见的位置
      const foe = this.currentFoe();
      const fp = foe ? foe.position : this.lastSeen;
      const dx = fp.x - this.pos.x;
      const dz = fp.z - this.pos.z;
      const dist = Math.hypot(dx, dz);

      // ---- 感知：每隔一会儿看一次（察觉越高越勤，#154），不用每帧都做射线检测 ----
      // 没有目标就自己判断去哪打，不闲逛（#216）；正跟着玩家的队友除外
      this.engageT -= dt;
      if (this.state === 'patrol' && this.engageT <= 0 && this.mgr.hunts() && !this.mgr.leaderOf(this)) {
        this.engageT = 0.5;
        this.engage();
      }

      this.alertTimer -= dt;
      this.perceiveTimer -= dt;
      this.sinceSeen += dt;
      if (this.perceiveTimer <= 0) {
        this.perceiveTimer = this.ab.perceive;
        this.perceive();
      }

      this.updateWeapons(dt);
      this.nadeCooldown -= dt;
      this.stunCool -= dt;
      this.repathT -= dt;
      // 爬梯子（#144）：爬完再说，爬的时候不走路线、不开枪、不丢雷（还在看，看见了爬完就打）
      if (this.climb) {
        this.cover = null; this.crouchT = 0;
        this.updateClimb(dt);
        this.syncModel(dt);
        return false;
      }
      if (this.blind <= 0 && this.stun <= 0 && !this.throwing) this.considerGrenade(dist);

      // ---- 根据状态决定：往哪走、多快、面朝哪 ----
      let mx = 0, mz = 0, speed = 0, faceYaw = this.yaw;
      let roam = false, sure = false;   // roam：巡逻 / 搜索（可以张望）；sure：确定玩家在哪
      this.steered = false;             // 这一帧有没有按路线走（没有就扔掉旧路线，下次重算）

      if (this.blind > 0) {
        // 被闪了：什么都看不见，站在原地晃脑袋，等恢复后再重新发现玩家
        this.blind -= dt;
        faceYaw = this.yaw + Math.sin(this.blind * 4) * 0.6;
      } else if (this.stun > 0) {
        // 中弹硬直：站住（速度平滑刹停）、不开枪；正在丢的雷等硬直完再接着丢
        this.stun -= dt;
      } else if (this.throwing) {
        // 丢雷：站定、面朝落点
        const tg = this.throwing.target;
        faceYaw = yawTo(tg.x - this.pos.x, tg.z - this.pos.z);
        this.updateThrow(dt);
      } else if (this.lookAway > 0) {
        // 闪光弹快炸了：背对落点等它炸完
        this.lookAway -= dt;
        faceYaw = yawTo(this.pos.x - this.flashAt.x, this.pos.z - this.flashAt.z);
      } else if (this.retreatT > 0) {
        // 烟雾掩护下后撤：背离玩家跑，枪口还对着玩家的方向
        this.retreatT -= dt;
        faceYaw = yawTo(dx, dz);
        mx = -dx; mz = -dz;
        speed = cfg.runSpeed;
      } else if (this.wallbang) {
        // 隔墙扫射（#102）：站着朝推算的位置点射，扫完（或者他死了、自己没子弹了）就去搜
        const wb = this.wallbang;
        wb.t -= dt;
        faceYaw = yawTo(wb.pos.x - this.pos.x, wb.pos.z - this.pos.z);
        if (wb.t <= 0 || !foe || !foe.alive || this.outOfAmmo()) this.endWallbang();
        else this.updateFiring(dt, faceYaw);
      } else if (this.state === 'patrol') {
        // 队友（#187）：离玩家太远就跑回去，跑到近处再在玩家附近的巡逻点之间走动
        const lead = this.mgr.leaderOf(this), S = Game.Config.squad;
        const ld = lead ? Math.hypot(lead.position.x - this.pos.x, lead.position.z - this.pos.z) : 0;
        if (lead && (ld > S.followFar || (this.following && ld > S.followNear))) {
          this.following = true;
          this.waypoint = null;
          [mx, mz] = this.steer(lead.position.x, lead.position.z, lead.position.y);
          speed = cfg.runSpeed;
        } else if (this.role === 'defend' && this.post) {
          // 守楼（#329）：走到守位站住，朝楼外张望（有线索就多看线索那边）；守一阵换一个位置（guard）
          const q = this.post, d = Math.hypot(q.x - this.pos.x, q.z - this.pos.z);
          if (d > 0.6 || Math.abs(q.y - this.pos.y) > 0.5) {
            [mx, mz] = this.steer(q.x, q.z, q.y);
            speed = d > Game.Config.bots.assault.postRun ? cfg.runSpeed : cfg.walkSpeed;
          } else this.pauseYaw = q.yaw;
        } else {
          this.following = false;
          if (!this.waypoint || Math.hypot(this.waypoint.x - this.pos.x, this.waypoint.z - this.pos.z) < 1) {
            this.waypoint = this.mgr.nextNavPoint(this.pos, lead ? lead.position : this.hasIntel ? this.lastSeen : null);
          }
          [mx, mz] = this.steer(this.waypoint.x, this.waypoint.z, this.waypoint.y || 0);
          speed = cfg.walkSpeed;
        }
        roam = true;
      } else if (this.state === 'combat' && this.outOfAmmo()) {
        // 两把枪都打空了，又买不了：背离目标跑开，不再交战（还能丢雷的话 considerGrenade 照样会丢）
        mx = -dx; mz = -dz;
        speed = cfg.runSpeed;
      } else if (this.state === 'combat' && this.coverStep(dt, foe, dist)) {
        // 用掩体（#223）：躲着时朝最后看见目标的方向，探出来看得见就打
        const c = this.cover;
        faceYaw = this.seesPlayer ? yawTo(dx, dz) : yawTo(this.lastSeen.x - this.pos.x, this.lastSeen.z - this.pos.z);
        [mx, mz, speed] = c.move;
        if (c.phase !== 'hide' && this.seesPlayer) this.updateFiring(dt, faceYaw);
      } else if (this.state === 'combat') {
        faceYaw = yawTo(dx, dz);
        const [near, far] = cfg.preferredRange;
        let fwd = dist > far ? 1 : dist < near ? -1 : 0;  // 太远靠近，太近后退
        if (fwd > 0 && this.role === 'defend' && foe && !this.mgr.inHold(foe.position) && this.mgr.inHold(this.pos)) fwd = 0;   // 守楼的不追出去（#329）

        // 隔一会儿换一次横移方向，0 表示站定射击
        this.strafeTimer -= dt;
        if (this.strafeTimer <= 0) {
          this.strafeDir = Math.random() < this.ab.strafeChance ? (Math.random() < 0.5 ? -1 : 1) : 0;   // 身法好的多横移、换得勤（#154）
          this.strafeTimer = rand(this.ab.strafeTime[0], this.ab.strafeTime[1]);
        }
        const nx = dx / (dist || 1), nz = dz / (dist || 1);
        mx = nx * fwd - nz * this.strafeDir;
        mz = nz * fwd + nx * this.strafeDir;
        speed = cfg.walkSpeed;

        this.updateFiring(dt, faceYaw);
      } else if (this.state === 'search') {
        // 确定玩家在哪（刚丢失视线、刚听到枪声）：跑过去；拿不准：放慢脚步，边走边张望
        sure = this.sinceSeen < cfg.sureTime;
        mx = this.searchPos.x - this.pos.x;
        mz = this.searchPos.z - this.pos.z;
        if (this.searchPause > 0) {
          this.searchPause -= dt;
          mx = mz = 0;
        } else if (!this.reachedSpot(Math.hypot(mx, mz))) {
          [mx, mz] = this.steer(this.searchPos.x, this.searchPos.z, this.searchPos.y);   // 绕着掩体走过去（#92），目标在箱顶上就爬梯子上去（#141、#144）
        } else if (this.flanking && this.onLanePoint()) {
          // 走廊里的一个路点到了（#333）：去下一个，走完了去入口
          this.lane.shift();
          const n = this.lane[0] || this.entry;
          this.searchPos.set(n.x, n.y || 0, n.z);
          mx = mz = 0;
        } else if (this.flanking) {
          // 绕到位了（#216）：从这个方向过去
          this.flanking = false;
          this.searchPos.copy(this.searchOrigin);
          mx = mz = 0;
        } else {
          // 到了（或者走近了已经看清那里）还没看见：站住张望一下，再去附近下一个"从这看不到"的地方（人多半躲在掩体后面）
          this.searchVisited.push(this.searchPos.clone());
          const next = this.nextSearchSpot();
          if (next) this.searchPos.set(next.x, next.y || 0, next.z);
          this.pauseYaw = next ? yawTo(next.x - this.pos.x, next.z - this.pos.z) : this.yaw;
          this.searchPause = rand(cfg.searchPause[0], cfg.searchPause[1]);
          this.scanTimer = 0;
          mx = mz = 0;
        }
        const far = this.hunting && Math.hypot(this.searchPos.x - this.pos.x, this.searchPos.z - this.pos.z) > cfg.situation.runDist;
        speed = sure || far ? cfg.runSpeed : cfg.searchSpeed;
        roam = true;
        this.searchTimer -= dt;
        if (this.searchTimer <= 0) { this.state = 'patrol'; this.waypoint = null; }
      }

      if (!this.steered) this.path = null;
      if (this.state !== 'combat') this.cover = null;
      // 蹲下（#223）：躲在下蹲掩体后面、快到下蹲掩体时蹲着走。蹲着走得慢
      const C = cfg.crouch, want = this.wantsCrouch();
      this.crouchT = want ? Math.min(1, this.crouchT + dt / C.time) : Math.max(0, this.crouchT - dt / C.time);
      if (this.crouchT > 0.5) speed = Math.min(speed, C.speed);
      if (this.landSlow > 0) { this.landSlow -= dt; speed *= Game.Config.fall.slowMul; }   // 刚摔了一下（#329）
      const mlen = Math.hypot(mx, mz);
      if (mlen > 0.001) {
        mx /= mlen; mz /= mlen;
        if (this.state !== 'combat' && this.retreatT <= 0) faceYaw = yawTo(mx, mz);
      } else {
        speed = 0;
      }
      if (roam && !sure) {
        // 张望：走路时以前进方向为中心，站住时以 pauseYaw 为中心、扫得更开；有线索就多往线索那边看
        const focus = this.hasIntel ? yawTo(this.searchOrigin.x - this.pos.x, this.searchOrigin.z - this.pos.z) : null;
        const focusYaw = this.state === 'search' ? focus
          : this.hasIntel ? yawTo(this.lastSeen.x - this.pos.x, this.lastSeen.z - this.pos.z) : null;
        faceYaw = mlen > 0.001 ? this.lookAround(dt, faceYaw, focusYaw, 1) : this.lookAround(dt, this.pauseYaw, focusYaw, cfg.scanStandMul);
      }

      // ---- 转身：每秒最多转 turnSpeed 弧度（跟枪越好越快），不会瞬间甩过来 ----
      const turn = this.ab.turnSpeed * dt;
      const diff = wrapAngle(faceYaw - this.yaw);
      this.yaw += Math.max(-turn, Math.min(turn, diff));

      this.move(dt, mx, mz, speed);
      this.syncModel(dt);
      return false;
    }

    // 被闪光弹闪到
    flash(seconds) {
      this.blind = Math.max(this.blind, seconds);
      this.perceiveTimer = 0;
      this.burstLeft = 0;
    }

    // 倒地后：伤口流一阵血，身体落稳后地上慢慢渗出一滩
    updateBleeding(dt) {
      const pos = this.model.woundPos(this.bloodPos);
      if (this.bleedTime > 0) {
        this.bleedTime -= dt;
        this.mgr.effects.bleed(pos, dt, this.bleedRate);
      }
      if (!this.pooled && this.deathTimer > 0.35 && (this.model.woundSpeed() < 1 || this.deathTimer > 1.8)) {
        this.pooled = true;
        this.mgr.effects.bloodPool(pos, this.poolSize);
      }
    }

    // 看一眼：在看得见的敌人里挑一个当目标（#187）。正在打的那个距离打 targetStick 折，别的敌人近很多才换，不来回甩
    perceive() {
      const cfg = Game.Config.bots;
      const ab = this.ab;
      let seen = null, best = Infinity;
      if (this.blind <= 0) {
        if (this.spotBodies() && this.state === 'search') this.replan();
        for (const f of this.mgr.foesOf(this, true)) {
          const d = Math.hypot(f.position.x - this.pos.x, f.position.z - this.pos.z);
          if (!this.canSee(f, d)) continue;
          const score = f === this.foe ? d * Game.Config.squad.targetStick : d;
          if (score < best) { best = score; seen = f; }
        }
      }

      if (seen) {
        if (!this.seesPlayer || seen !== this.foe) {
          // 刚发现敌人（或换了个目标）：需要一点反应时间才开枪，这是 NPC 显得"像人"的关键
          // 从掩体后面探出来又看见同一个人：心里有数，反应快一半（#223）
          this.reaction = rand(ab.reactionTime[0], ab.reactionTime[1]) * (this.cover && seen === this.foe ? 0.5 : 1);
        }
        this.foe = this.intelOf = seen;
        this.wallbang = null;   // 又看见了：不用隔墙打了
        this.seesPlayer = true;
        this.hasIntel = true;
        this.nadeChecked = false;
        this.state = 'combat';
        this.lastSeen.copy(seen.position);
        this.lastSeenVel.set(seen.velocity.x, 0, seen.velocity.z);
        this.sinceSeen = 0;
      } else if (this.seesPlayer && this.cover && this.foe && this.foe.alive) {
        // 躲在掩体后面看不见目标是故意的（#223）：还算交战，什么时候出去由 coverStep 决定
        this.seesPlayer = false;
        this.burstLeft = 0;
      } else if (this.seesPlayer) {
        this.seesPlayer = false;
        this.burstLeft = 0;
        this.nadeDelay = rand(cfg.nadeDelay[0], cfg.nadeDelay[1]);
        // 他躲到打得穿的东西后面了：先隔着打一阵（#102），打完再去搜；否则直接去他多半躲到的地方，不是他消失的地方
        if (this.foe && this.foe.alive) { if (!this.tryWallbang()) this.startSearch(this.guessPlayer(ab.predictTime)); }
        else { this.state = 'patrol'; this.waypoint = null; }
      } else if (this.guessing && this.mgr.hunts()) {
        // 正往推算的出生点走，半路看到队友在交火：改去那边（#216）
        const m = this.watchMates();
        if (m) this.engage();
      }
    }

    // 看不看得见敌人 f（d 是水平距离）：够近、在视野角度内（刚挨打时背后也算）、中间没有墙和烟挡着
    canSee(f, d) {
      const ab = this.ab;
      if (d >= ab.viewDistance) return false;
      if (this.alertTimer <= 0) {
        // 视野角度：朝向和"指向目标的方向"的夹角
        const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
        const cosAngle = (fx * (f.position.x - this.pos.x) + fz * (f.position.z - this.pos.z)) / (d || 1);
        if (cosAngle <= Math.cos(THREE.MathUtils.degToRad(ab.viewAngle / 2))) return false;
      }
      const eye = new THREE.Vector3(this.pos.x, this.pos.y + this.eyeHeight(), this.pos.z);
      if (f.body) return this.mgr.hasLineOfSight(eye, new THREE.Vector3(f.position.x, f.position.y + 0.4, f.position.z));   // 躺着的尸体
      return this.mgr.hasLineOfSight(eye, this.mgr.eyeOf(f));
    }

    // 听见敌人开枪（pos 是开枪的位置，src 是谁开的）：看不见目标时，知道敌人大概在哪了，跑过去找、可以再丢一次雷
    // errorMul：方位误差乘几（脚步声比枪声不准，#216）
    // sure：不管多远都知道（擦身而过的弹道）
    hear(pos, src = null, errorMul = 1, sure = false) {
      const cfg = Game.Config.bots;
      if (this.seesPlayer || this.blind > 0) return;
      if (Math.hypot(pos.x - this.pos.x, pos.z - this.pos.z) > this.ab.hearRange && !sure) return;
      if (src) this.foe = this.intelOf = src;
      const a = Math.random() * Math.PI * 2, r = Math.random() * this.ab.hearError * errorMul;   // 听声辨位不会太准
      this.lastSeen.set(pos.x + Math.cos(a) * r, pos.y, pos.z + Math.sin(a) * r);
      this.lastSeenVel.set(0, 0, 0);
      this.sinceSeen = 0;
      if (this.state !== 'search') this.nadeDelay = rand(cfg.nadeDelay[0], cfg.nadeDelay[1]);
      this.startSearch(this.lastSeen);
      this.nadeChecked = false;
    }

    // 隔墙扫射（#102）：交战中刚看不见目标时调。推算他躲到哪（最后看见的位置往前推一点），从眼睛到那里中间只隔着打得穿的东西、
    // 穿过去还剩 minPower 以上，就按 wallbangChance 朝那里点射 time 秒。返回开没开始
    tryWallbang() {
      const W = Game.Config.bots.wallbang, foe = this.foe;
      if (!foe || !foe.alive || this.mgr.ghost(foe) || this.outOfAmmo()) return false;
      if (Math.random() >= this.ab.wallbangChance) return false;
      const at = this.guessPlayer(W.lead);
      at.y += foe.height * W.aimHeight;
      const eye = new THREE.Vector3(this.pos.x, this.pos.y + this.eyeHeight(), this.pos.z);
      const dir = at.clone().sub(eye);
      const dist = dir.length();
      if (dist > W.maxDist || dist < 0.5) return false;
      const power = this.gun[this.weapon].penetration ?? 1;
      const shot = Game.Ballistics.trace(eye, dir.normalize(), this.mgr.obstacles, power, dist);
      // 打不穿；或者中间什么都没隔（那是转出视野、钻进烟里，不是躲到东西后面）；或者穿过去没剩多少
      if (shot.stop || !shot.passes.length || shot.mul < W.minPower) return false;
      this.wallbang = { pos: at, t: rand(W.time[0], W.time[1]) };
      this.state = 'combat';
      this.burstLeft = 0;
      this.reaction = W.delay;
      return true;
    }

    endWallbang() {
      this.wallbang = null;
      this.burstLeft = 0;
      const foe = this.foe;
      if (foe && foe.alive) this.startSearch(this.guessPlayer(this.ab.predictTime));
      else { this.state = 'patrol'; this.waypoint = null; }
    }

    // 开始（或重新）搜索：先去 pos（推算 / 听到的玩家位置）
    startSearch(pos) {
      const M = Game.Config.bots.memory;
      this.wallbang = null;   // 有了新线索（听到枪声、扫完了）就不再隔墙打（#102）
      // 守楼的（#329）：线索在楼外就不出去找，换到朝那边的守位；线索在楼里照常去搜
      if (this.role === 'defend' && !this.mgr.inHold(pos)) { this.takePost(pos); return; }
      let via = this.state === 'search' && this.flanking && Math.hypot(pos.x - this.searchOrigin.x, pos.z - this.searchOrigin.z) < M.keepFlank
        ? this.searchPos.clone() : this.flankPoint(pos);   // 又听到差不多的位置：接着走原来的绕路点，不来回改主意
      // 攻楼的（#329）：要去的地方在楼里、自己还在楼外，先去这条命选定的入口（门、箱顶、楼顶豁口），从那里进
      if (!via && this.role === 'attack' && this.mgr.inHold(pos) && !this.mgr.inHold(this.pos)) {
        if (!this.entry) { this.entry = this.mgr.pickEntry(this); this.lane = this.entry ? this.mgr.pickLane(this, this.entry) : []; }
        via = this.lane[0] || this.entry;   // 先穿走廊（#333），再去入口
      }
      this.state = 'search';
      this.hasIntel = true;
      this.searchTimer = this.ab.searchTime;
      this.searchOrigin.set(pos.x, pos.y || 0, pos.z);   // 带高度：玩家在箱顶上时去箱顶找（#141）
      this.searchPos.copy(this.searchOrigin);
      this.searchVisited.length = 0;
      this.searchPause = 0;
      this.flanking = this.recallNade = this.hunting = this.guessing = false;   // 有了新线索，记忆就不用了（#216）
      if (via) {   // 那个方向死过人、或队友已经在打：先绕到别的角度（#216）
        this.flanking = this.hunting = true;
        this.searchPos.set(via.x, via.y || 0, via.z);
      }
      const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
      if (via) this.searchTimer += (d(this.pos, via) + d(via, pos)) * 1.5 / Game.Config.bots.searchSpeed;   // 绕路的时间另算，不然没到就放弃了
      if (via && via === this.lane[0]) {   // 走廊剩下的路点和出走廊到入口那段也算上（#333）
        let q = via;
        for (const n of [...this.lane.slice(1), this.entry]) { this.searchTimer += d(q, n) * 1.5 / Game.Config.bots.searchSpeed; q = n; }
      }
    }

    // 搜索途中看到新的尸体：还去原来的地方，换个方向
    replan() {
      const keep = { nade: this.recallNade, guess: this.guessing, checked: this.nadeChecked };
      this.flanking = false;
      this.startSearch(this.searchOrigin.clone());
      this.recallNade = keep.nade; this.guessing = keep.guess; this.nadeChecked = keep.checked;
      this.hunting = true;
      this.path = null;
    }

    // 看到队友（含玩家）的尸体就记下那里危险（#216）。队友之间不通话，没亲眼看到的不知道。返回有没有新的
    spotBodies() {
      const now = this.mgr.clock, keep = Game.Config.bots.memory.dangerTime;
      for (const [k, v] of this.dangers) if (now - v.t > keep) this.dangers.delete(k);
      let found = false;
      for (const m of [this.mgr.player, ...this.mgr.bots]) {
        if (m === this || m.alive || m.team !== this.team) continue;
        const old = this.dangers.get(m);
        if (old && Math.hypot(old.pos.x - m.position.x, old.pos.z - m.position.z) < 1) continue;
        const p = m.position, d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
        if (!this.canSee({ position: p, body: true }, d)) continue;
        this.dangers.set(m, { pos: p.clone(), t: now });
        found = true;
      }
      return found;
    }

    // 子弹从身边擦过（#216）：看得到弹道从哪来，比听枪声准得多，也不管听不听得见
    bulletNear(origin, dir, len, src) {
      if (this.seesPlayer || this.blind > 0) return;
      const ox = this.pos.x - origin.x, oy = this.pos.y + 1.2 - origin.y, oz = this.pos.z - origin.z;
      const k = THREE.MathUtils.clamp(ox * dir.x + oy * dir.y + oz * dir.z, 0, len);
      if (Math.hypot(ox - dir.x * k, oy - dir.y * k, oz - dir.z * k) > Game.Config.bots.situation.bulletNear) return;
      this.hear(src.position, src, Game.Config.bots.situation.bulletError, true);
    }

    // 阵亡时留给下一条命的记忆（#216）：只记自己真的知道的（看见、听见、被打时对方的位置），不知道或那人已经死了就没有
    memory() {
      if (!this.hasIntel || !this.intelOf || !this.intelOf.alive) return null;
      return { foe: this.intelOf, pos: this.lastSeen.clone(), diedAt: this.pos.clone(), dangers: [...this.dangers].filter(([k]) => k !== 'self') };
    }

    // 没有目标时自己判断该去哪打（#216），出生、搜完没找到、刚打死人都走这里，不闲逛。只用真人也能知道的，从新到旧：
    //   1. 刚才听到的枪声（包括自己阵亡期间的）  2. 看得见的队友正在开枪：顺着他枪口的方向推测（队友之间不通话）
    //   3. 上一条命的记忆 mem：绕开敌人盯着的方向过去  4. 按出生规则推算敌人会从哪出来，一个个查过去
    // 队友（NPC）跟着玩家走，只多往那边看。返回有没有找到要去的地方
    engage(mem = null) {
      const S = Game.Config.bots.situation;
      if (this.outOfAmmo()) return false;
      if (mem && Math.random() >= this.ab.recallChance) mem = null;
      if (mem) {   // 上次死的地方和上一条命看到的尸体：都是危险点
        for (const [k, v] of mem.dangers || []) this.dangers.set(k, v);
        this.dangers.set('self', { pos: mem.diedAt, t: this.mgr.clock });
      }
      const info = this.mgr.heardShot(this) || this.watchMates() || (mem && { pos: mem.pos, foe: mem.foe, age: Infinity });
      if (this.role === 'defend' && !(info && this.mgr.inHold(info.pos))) return this.guard(info);   // 守楼的不出去找人（#329）
      const pos = info ? info.pos : this.mgr.guessSpawn(this);
      if (!pos) return false;
      this.hasIntel = true;
      this.intelOf = info ? info.foe : null;   // 推测的不算"最后看到的"，不留给下一条命
      this.lastSeen.set(pos.x, pos.y || 0, pos.z);
      this.lastSeenVel.set(0, 0, 0);
      if (this.mgr.leaderOf(this)) return false;
      this.startSearch(this.lastSeen);
      this.sinceSeen = Math.max(info ? info.age : Infinity, Game.Config.bots.sureTime);   // 不是亲眼刚看到的：边走边张望
      this.nadeChecked = true;
      this.recallNade = !!info;                // 到了近处才考虑丢雷；纯推算的出生点不丢
      const len = this.flanking ? 0 : Math.hypot(this.pos.x - pos.x, this.pos.z - pos.z);   // 绕路的时间 startSearch 加过了
      this.hunting = true;
      this.guessing = !info;
      this.searchTimer += (info ? 0 : S.spawnSearch - this.ab.searchTime) + len * 1.5 / Game.Config.bots.searchSpeed;   // 走过去的时间另算，不然没到就放弃了
      return true;
    }

    // 守楼（#329）：没有要去楼里搜的线索时调。记下听到的枪声（多往那边看），没有守位、守够了时间就换一个
    guard(info = null) {
      if (info) {
        this.hasIntel = true;
        this.intelOf = info.foe;
        this.lastSeen.set(info.pos.x, info.pos.y || 0, info.pos.z);
        this.lastSeenVel.set(0, 0, 0);
      }
      if (!this.post || this.mgr.clock >= this.postUntil) this.takePost(info ? info.pos : null);
      return false;
    }

    // 换守位：toward 是线索的位置（没有就 null）。回到巡逻状态，update 的巡逻分支带着走过去
    takePost(toward = null) {
      const T = Game.Config.bots.assault.postTime;
      this.state = 'patrol';
      this.waypoint = null;
      this.flanking = this.hunting = this.guessing = false;
      if (toward) this.hasIntel = true;
      const q = this.mgr.pickPost(this, toward);
      if (q !== this.post) this.path = null;
      this.post = q;
      this.postUntil = this.mgr.clock + rand(T[0], T[1]);
    }

    // 看得见的队友刚开过枪（#216）：顺着他枪口的方向推测敌人在哪，碰到墙就停。不读队友的目标
    watchMates() {
      const S = Game.Config.bots.situation, now = this.mgr.clock;
      for (const m of this.mgr.bots) {
        if (m === this || !m.alive || m.team !== this.team || now - m.shotAt > S.mateShot) continue;
        if (!this.canSee(m, Math.hypot(m.pos.x - this.pos.x, m.pos.z - this.pos.z))) continue;
        const dir = new THREE.Vector3(-Math.sin(m.yaw), 0, -Math.cos(m.yaw));
        const ray = this.mgr.raycaster;
        ray.set(new THREE.Vector3(m.pos.x, m.pos.y + EYE, m.pos.z), dir);
        ray.far = S.mateAhead;
        const hit = ray.intersectObjects(this.mgr.obstacles, false)[0];
        const go = hit ? Math.max(0, hit.distance - RADIUS - 0.2) : S.mateAhead;
        return { pos: m.pos.clone().addScaledVector(dir, go), foe: null, age: now - m.shotAt };
      }
      return null;
    }

    // 听见脚步（#216）：比枪声近、比枪声不准，隔一会儿才重新判断一次
    hearStep(pos, src, radius) {
      if (this.mgr.clock < this.stepHeardAt + Game.Config.footstep.botInterval) return;
      const d = Math.hypot(pos.x - this.pos.x, pos.z - this.pos.z);
      if (d > radius * this.ab.stepHear) return;
      this.stepHeardAt = this.mgr.clock;
      this.hear(pos, src, Game.Config.footstep.errorMul);
    }

    // 进攻 o 之前先去的绕路点（#216）：离 o flankRange 米、o 那里看不见的地面巡逻点，挑绕得少的（带随机，不让人摸清路线）。
    // 方向要避开：死过人的方向（差 flankAngle 度以上），和看得见的、正在开枪的队友的方向（差 mateAngle 度以上，从另一侧夹击）。
    // 没有要避开的、自己本来就在别的方向、或者已经很近，就不绕，返回 null
    flankPoint(o) {
      const M = Game.Config.bots.memory, rad = THREE.MathUtils.degToRad, now = this.mgr.clock;
      if (Math.hypot(this.pos.x - o.x, this.pos.z - o.z) < M.flankRange[0]) return null;
      const avoid = [];
      const add = (p, deg) => avoid.push({ a: yawTo(p.x - o.x, p.z - o.z), min: rad(deg) });
      for (const { pos } of this.dangers.values()) if (Math.hypot(pos.x - o.x, pos.z - o.z) < M.dangerReach) add(pos, M.flankAngle);
      for (const m of this.mgr.bots) {
        if (m === this || !m.alive || m.team !== this.team || now - m.shotAt > Game.Config.bots.situation.mateShot) continue;
        if (this.canSee(m, Math.hypot(m.pos.x - this.pos.x, m.pos.z - this.pos.z))) add(m.pos, M.mateAngle);
      }
      if (!avoid.length) return null;
      const off = (p) => { const a = yawTo(p.x - o.x, p.z - o.z); return avoid.every((v) => Math.abs(wrapAngle(a - v.a)) >= v.min); };
      if (off(this.pos)) return null;
      const eye = new THREE.Vector3(o.x, (o.y || 0) + EYE, o.z);
      let best = null, bestScore = Infinity;
      for (const n of this.mgr.world.navPoints) {
        const r = Math.hypot(n.x - o.x, n.z - o.z);
        if (n.y || r < M.flankRange[0] || r > M.flankRange[1] || !off(n) || this.mgr.spawnSeen(eye, n)) continue;
        const score = Math.hypot(n.x - this.pos.x, n.z - this.pos.z) + r + Math.random() * 8;
        if (score < bestScore) { bestScore = score; best = n; }
      }
      return best;
    }

    // 往 (tx, tz) 去，这一帧该朝哪走（#92）：按 nav.js 的 A* 路线一个拐角一个拐角地走，
    // 不再朝目标直线撞——两个箱子夹出的凹角挡在中间时直线会卡死在角里。
    // 目标挪动超过 1 米、隔 nav.repath 秒、卡住时重新算路；算不出路（被围住、在地图外）就直线走。
    // ty 是目标脚下的高度：玩家、巡逻点在集装箱顶上时，按这个高度找到箱顶的格点，路线自然经过梯子（#144）；
    // 不给高度会被当成地面，NPC 只走到箱子脚下
    steer(tx, tz, ty = 0) {
      const nav = this.mgr.nav, C = Game.Config.bots.nav;
      const straight = [tx - this.pos.x, tz - this.pos.z];
      this.steered = true;
      if (!nav) return straight;
      if (!this.path || this.repathT <= 0 || Math.hypot(tx - this.pathGoal.x, tz - this.pathGoal.z) > 1 || Math.abs(ty - this.pathGoal.y) > 1) {
        this.pathGoal.set(tx, ty, tz);
        this.path = nav.findPath(this.pos, this.pathGoal, C.snap, this.dangers.size ? [...this.dangers.values()].map((v) => v.pos) : null) || [];
        this.pathIdx = 0;
        this.repathT = C.repath * rand(0.8, 1.2);   // 错开，几个 NPC 不在同一帧算
      }
      const P = this.path;
      // 拐角算走到了：水平 reach 以内，高度也差不多（台阶上的拐角，水平到了但还在低一级上不算，#141）
      while (this.pathIdx < P.length && Math.hypot(P[this.pathIdx].x - this.pos.x, P[this.pathIdx].z - this.pos.z) < C.reach &&
             Math.abs(P[this.pathIdx].y - this.pos.y) < 0.3) this.pathIdx++;
      if (this.pathIdx >= P.length) return straight;   // 走完了（最后一个点是离目标最近的可走点），剩下一点直线过去
      const q = P[this.pathIdx];
      // 下一个点要跳上去（#223）：走到跟前起跳，物理把人带上去
      if (q.jump && this.onGround && q.y > this.pos.y + 0.2 && Math.hypot(q.x - this.pos.x, q.z - this.pos.z) < Game.Config.bots.jump.near) this.jump();
      if (q.ladder) {
        // 下一个点要爬梯子才到（#144）：先走到梯子脚下（往上爬）/ 箱顶上梯子那头（往下爬），到了就切成爬梯子
        const l = q.ladder, up = q.climb > 0, off = up ? RADIUS + 0.3 : -0.45;
        const sx = l.x + l.nx * off, sz = l.z + l.nz * off;
        if (Math.hypot(sx - this.pos.x, sz - this.pos.z) < 0.35 && Math.abs(this.pos.y - (up ? l.y0 : l.top)) < 0.3) {
          this.climb = { l, up, phase: up ? 'align' : 'mount' };
          this.vel.set(0, 0, 0);
          return [0, 0];
        }
        return [sx - this.pos.x, sz - this.pos.z];
      }
      return [q.x - this.pos.x, q.z - this.pos.z];
    }

    // 爬梯子（#144）：不走物理，直接按阶段挪位置，面朝箱壁。
    //   往上：align 贴到梯子前（离箱壁 RADIUS + 3 厘米）→ climb 往上爬到箱顶高度 → mount 往箱顶里走 0.5 米，完了接着走路线
    //   往下：mount 从箱顶走到梯子上方 → climb 往下爬到地面
    updateClimb(dt) {
      const c = this.climb, l = c.l, L = Game.Config.ladder;
      const wall = RADIUS + 0.03;
      const toward = (x, z, speed) => {   // 水平往 (x, z) 挪，到了返回 true
        const dx = x - this.pos.x, dz = z - this.pos.z, d = Math.hypot(dx, dz), s = speed * dt;
        if (d <= s) { this.pos.x = x; this.pos.z = z; return true; }
        this.pos.x += dx / d * s; this.pos.z += dz / d * s;
        return false;
      };
      this.yaw = yawTo(-l.nx, -l.nz);
      this.vel.set(0, 0, 0);
      if (c.up) {
        if (c.phase === 'align' && toward(l.x + l.nx * wall, l.z + l.nz * wall, 1.5)) c.phase = 'climb';
        else if (c.phase === 'climb') {
          this.pos.y += L.botSpeed * dt;
          if (this.pos.y >= l.top) { this.pos.y = l.top; c.phase = 'mount'; }
        } else if (c.phase === 'mount' && toward(l.x - l.nx * 0.5, l.z - l.nz * 0.5, 1.5)) this.climb = null;
      } else {
        if (c.phase === 'mount' && toward(l.x + l.nx * wall, l.z + l.nz * wall, 1.5)) c.phase = 'climb';
        else if (c.phase === 'climb') {
          this.pos.y -= L.botSpeed * dt;
          if (this.pos.y <= l.y0) { this.pos.y = l.y0; this.climb = null; }
        }
      }
      this.fallTop = this.pos.y;   // 爬梯子不算摔（#329）
      if (!this.climb) { this.progressTimer = 0; this.progressFrom.copy(this.pos); this.repathT = 0; }
      this.updateBox();
    }

    // 起跳（#223）：和玩家一样的初速度，落地由 move() 的物理判断
    jump() {
      this.vel.y = Game.Config.bots.jump.speed;
      this.onGround = false;
      this.jumped = true;
    }

    // 想不想蹲（#223）：躲在下蹲掩体后面，或者快跑到下蹲掩体时蹲着走过去
    wantsCrouch() {
      const c = this.cover;
      if (!c || c.kind !== 'crouch' || this.climb) return false;
      if (c.phase === 'hide') return true;
      return c.phase === 'go' && Math.hypot(c.x - this.pos.x, c.z - this.pos.z) < Game.Config.bots.cover.crouchNear;
    }

    // 目标（最后看见的位置）的眼睛：掩体挡不挡得住按它算
    threatEye(out) { return out.set(this.lastSeen.x, this.lastSeen.y + 1.6, this.lastSeen.z); }

    // 在附近找一个掩体（#223）：nav.covers 里离自己 cover.radius 以内、离目标不太近的点，从近到远（往目标那边去的多算一点路），
    // 检查前 cover.candidates 个，第一个对目标藏得住、又打得出去的就用它（mgr.coverTest）。别的 NPC 占了的点不要
    findCover() {
      const nav = this.mgr.nav, C = Game.Config.bots.cover;
      if (!nav || !nav.covers) return null;
      const T = this.threatEye(this._threat || (this._threat = new THREE.Vector3()));
      const high = this.lastSeen.y > this.pos.y + 0.8;   // 目标在高处：下蹲掩体挡不住
      const fd = Math.hypot(T.x - this.pos.x, T.z - this.pos.z);
      const taken = this.mgr.bots.filter((b) => b !== this && b.alive && b.cover).map((b) => b.cover);
      const list = [];
      for (const p of nav.covers) {
        if (Math.abs(p.y - this.pos.y) > 0.3 || (high && p.kind === 'crouch')) continue;
        const d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
        if (d > C.radius) continue;
        const pf = Math.hypot(p.x - T.x, p.z - T.z);
        if (pf < C.minFoeDist || taken.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 1.2)) continue;
        list.push({ p, score: d + Math.max(0, fd - pf) });
      }
      list.sort((a, b) => a.score - b.score);
      // 挨着的几个掩体点结果差不多：挑候选时彼此隔开 0.45 米以上，检查的 C.candidates 个点才铺得开，不会全挤在同一段墙角（#283）
      const picked = [];
      for (const { p } of list) {
        if (picked.length >= C.candidates) break;
        if (picked.some((q) => Math.abs(q.x - p.x) < 0.45 && Math.abs(q.z - p.z) < 0.45)) continue;
        picked.push(p);
      }
      for (const p of picked) {
        const r = this.mgr.coverTest(p, T);
        if (!r) continue;
        return { x: p.x, y: p.y, z: p.z, kind: p.kind, peek: r.peek || null, side: r.side || 0,
          phase: 'go', t: 4, cycles: 0, max: randInt(C.cycles[0], C.cycles[1]), check: C.check, move: [0, 0, 0] };
      }
      return null;
    }

    // 交战中用掩体（#223）。返回 true 表示这一帧按掩体走（往哪走、多快放在 cover.move），false 就按原来的横移打法
    coverStep(dt, foe, dist) {
      const cfg = Game.Config.bots, C = cfg.cover;
      if (!this.cover) {
        this.coverThink -= dt;
        if (this.coverThink > 0 || !foe) return false;
        this.coverThink = rand(C.think[0], C.think[1]);
        const chance = this.ab.coverChance * (this.reloadT > 0 || this.health < 50 ? 2 : 1);
        if (Math.random() >= chance || !(this.cover = this.findCover())) return false;
      }
      const c = this.cover;
      const leave = () => { this.cover = null; this.coverThink = rand(C.think[0], C.think[1]); return false; };
      if (!foe || !foe.alive || dist < C.minFoeDist * 0.6) return leave();
      // 掩体还挡不挡得住：目标挪了位置（绕到侧面、上了高处）就不挡了
      c.check -= dt;
      if (c.check <= 0 && c.phase !== 'go') {
        c.check = C.check;
        if (!this.mgr.coverTest(c, this.threatEye(this._threat || (this._threat = new THREE.Vector3())), c.kind === 'crouch' ? null : c)) return leave();
      }
      const to = (x, z, speed) => {
        const ex = x - this.pos.x, ez = z - this.pos.z, d = Math.hypot(ex, ez);
        c.move = d < 0.12 ? [0, 0, 0] : d < 1 ? [ex, ez, Math.min(speed, cfg.walkSpeed)] : [...this.steer(x, z, c.y), speed];
        return d;
      };
      c.t -= dt;
      if (c.phase === 'go') {
        // 跑过去（看得见目标就边跑边打）；跑太久（被挡住、路太绕）就算了
        if (to(c.x, c.z, cfg.runSpeed) < 0.3) { c.phase = 'hide'; c.t = rand(C.hide[0], C.hide[1]); }
        else if (c.t <= 0) return leave();
      } else if (c.phase === 'hide') {
        // 躲：下蹲掩体蹲着（wantsCrouch），站立掩体贴着墙；换弹、切枪要躲到弄完。
        // 原地不动：蹲着挪步是蹲着走的动作，头比蹲着不动高，会从墙头露出来
        c.move = [0, 0, 0];
        if (c.t <= 0 && this.reloadT <= 0 && this.switchT <= 0) {
          if (c.cycles >= c.max) return leave();
          c.phase = 'peek'; c.t = rand(C.peek[0], C.peek[1]); c.cycles++;
        }
      } else {
        // 打：下蹲掩体站起来，站立掩体往旁边挪一步、身子歪出去。一直看不见目标就出去找
        if (c.peek) to(c.peek.x, c.peek.z, cfg.walkSpeed); else to(c.x, c.z, cfg.walkSpeed);
        if (!this.seesPlayer && this.sinceSeen > C.lostTime) {
          this.cover = null;
          this.startSearch(this.guessPlayer(this.ab.predictTime));
          return false;
        }
        if (c.t <= 0 || this.ammo[this.weapon] <= 0) { c.phase = 'hide'; c.t = rand(C.hide[0], C.hide[1]); }
      }
      return true;
    }

    // 现在要去的是不是走廊里的路点（lane 的第一个）
    onLanePoint() {
      const n = this.lane[0];
      return !!n && this.searchPos.x === n.x && this.searchPos.z === n.z;
    }

    // 搜索点算不算查看过了：走到 2 米内，或者 5 米内已经能看清那里（点贴着箱子时走不到正上方）
    reachedSpot(d) {
      if (this.flanking && this.onLanePoint()) return d < 1;   // 走廊里的路点要真的走进去：隔着墙 2 米内、从缺口看到一眼都不算（#333）
      if (d < 2 && Math.abs(this.pos.y - this.searchPos.y) < 1) return true;   // 搜索点在箱顶、自己在箱子脚下不算到了（#141）
      if (this.flanking && this.searchPos.y > 0.5) return false;               // 绕路点 / 入口在高处（箱顶、楼顶豁口）：要真的上去，不是在底下看到就算（#329）
      if (d > 5) return false;
      this._eye = this._eye || new THREE.Vector3();
      this._spot = this._spot || new THREE.Vector3();
      this._eye.set(this.pos.x, this.pos.y + this.eyeHeight(), this.pos.z);
      this._spot.set(this.searchPos.x, this.searchPos.y + 1.2, this.searchPos.z);
      return this.mgr.hasLineOfSight(this._eye, this._spot);
    }

    // 搜索的下一个点：离出发点 searchRadius 以内、从自己这里看不到（看得到的地方已经看过了，人不在那）、
    // 这次还没去过的巡逻点里，离出发点最近的（带一点随机）。没有就返回 null，原地张望到搜索结束
    nextSearchSpot() {
      const cfg = Game.Config.bots;
      const eye = new THREE.Vector3(this.pos.x, this.pos.y + this.eyeHeight(), this.pos.z);
      const p = new THREE.Vector3();
      let best = null, bestScore = Infinity;
      for (const n of this.mgr.world.navPoints) {
        const fromOrigin = Math.hypot(n.x - this.searchOrigin.x, n.z - this.searchOrigin.z);
        if (fromOrigin > cfg.searchRadius || Math.hypot(n.x - this.pos.x, n.z - this.pos.z) < 2) continue;
        if (this.searchVisited.some((v) => Math.hypot(v.x - n.x, v.z - n.z) < 1.5)) continue;
        p.set(n.x, (n.y || 0) + 1.2, n.z);
        if (this.mgr.hasLineOfSight(eye, p)) continue;
        const score = fromOrigin + Math.random() * 4;
        if (score < bestScore) { bestScore = score; best = n; }
      }
      return best;
    }

    // 张望：返回这一帧想看的方向。center 是中心方向，focus 是线索方向（null = 没线索），spread 放大张望的幅度
    // 每隔 scanInterval 秒换一个方向：有线索时 scanFocus 的概率看线索那边，scanAhead 的概率看正前方，否则左右交替扫一眼
    lookAround(dt, center, focus, spread) {
      const cfg = Game.Config.bots;
      this.scanTimer -= dt;
      if (this.scanTimer <= 0) {
        this.scanTimer = rand(cfg.scanInterval[0], cfg.scanInterval[1]);
        const max = THREE.MathUtils.degToRad(cfg.scanAngle) * spread;
        const r = Math.random();
        if (focus !== null && r < cfg.scanFocus) {
          this.scanOffset = THREE.MathUtils.clamp(wrapAngle(focus - center), -max, max);
        } else if (r > 1 - cfg.scanAhead) {
          this.scanOffset = 0;   // 也要看路
        } else {
          this.scanSide = -this.scanSide;
          this.scanOffset = this.scanSide * rand(0.5, 1) * max;
        }
      }
      return center + this.scanOffset;
    }

    // 推算玩家现在在哪：从最后看见的位置沿当时的移动方向往前推（最多推 predictTime 秒），
    // 碰到墙就停在墙前（人是躲到掩体后面，不会穿墙）
    // ahead：最多往前推几秒（默认按"丢雷出手时玩家到哪了"算）
    guessPlayer(ahead) {
      const cfg = Game.Config.bots;
      const guess = this.lastSeen.clone();
      const v = this.lastSeenVel;
      const speed = Math.hypot(v.x, v.z);
      if (speed < 0.5) return guess;
      const len = speed * Math.min(ahead ?? this.sinceSeen + cfg.throwTime, this.ab.predictTime);
      const from = new THREE.Vector3(guess.x, guess.y + 0.5, guess.z);
      const dir = new THREE.Vector3(v.x / speed, 0, v.z / speed);
      const ray = this.mgr.raycaster;
      ray.set(from, dir);
      ray.far = len + RADIUS + 0.2;
      const hit = ray.intersectObjects(this.mgr.obstacles, false)[0];
      const go = hit ? Math.max(0, hit.distance - RADIUS - 0.2) : len;
      return guess.addScaledVector(dir, go);
    }

    // AK 点射：连开几枪，停一下，再连开几枪；手枪一发一发打
    updateFiring(dt, aimYaw) {
      const cfg = Game.Config.bots;
      if (this.reaction > 0) { this.reaction -= dt; return; }
      this.fireTimer -= dt;
      if (this.fireTimer > 0 || this.busy()) return;
      if (this.ammo[this.weapon] <= 0) return;                     // 等 updateWeapons 换弹或切枪
      if (Math.abs(wrapAngle(aimYaw - this.yaw)) > 0.15) return;  // 还没转过来

      const gun = this.gun[this.weapon];
      this.shoot();
      this.ammo[this.weapon]--;
      if (this.weapon === 'pistol') {
        this.fireTimer = Math.max(gun.fireInterval, rand(cfg.pistolPause[0], cfg.pistolPause[1]));
        return;
      }
      const ab = this.ab;
      if (this.burstLeft <= 0) this.burstLeft = randInt(Math.round(ab.burstCount[0]), Math.round(ab.burstCount[1]));
      this.burstLeft--;
      this.fireTimer = this.burstLeft > 0 ? gun.fireInterval : rand(ab.burstPause[0], ab.burstPause[1]);
    }

    // 两把枪的子弹（枪里和备弹）都没了
    outOfAmmo() {
      return this.ammo.rifle + this.reserve.rifle + this.ammo.pistol + this.reserve.pistol <= 0;
    }

    // 正在换弹、切枪或丢雷，腾不出手开枪
    busy() { return this.reloadT > 0 || this.switchT > 0 || !!this.throwing; }

    // 换弹和切枪。时间和玩家一样：换弹用各枪的 reloadTime，切枪 = 收枪 + 掏枪
    updateWeapons(dt) {
      const W = this.gun;   // 这个 NPC 手上两把枪的数值
      if (this.reloadT > 0) {
        this.reloadT -= dt;
        if (this.reloadT <= 0) {   // 从备弹里补满弹匣，备弹不够就全装上
          const w = this.weapon, take = Math.min(W[w].magSize - this.ammo[w], this.reserve[w]);
          this.ammo[w] += take;
          this.reserve[w] -= take;
        }
        return;
      }
      if (this.switchT > 0) {
        this.switchT -= dt;
        if (this.switchT <= Game.Config.weapons.switchIn) this.model.setWeapon(this.switchTo, !this.throwing);   // 收完枪，开始掏另一把
        if (this.switchT <= 0) this.weapon = this.switchTo;
        return;
      }
      if (this.throwing) return;

      const cur = this.weapon, other = cur === 'rifle' ? 'pistol' : 'rifle';
      const empty = this.ammo[cur] <= 0;
      const canReload = (w) => this.reserve[w] > 0 && this.ammo[w] < W[w].magSize;
      const hasAny = (w) => this.ammo[w] + this.reserve[w] > 0;
      if (this.state === 'combat') {
        if (!empty) return;
        // AK 打空：近了掏手枪更快，远了换弹；手枪也打空了就看 AK 还有没有子弹。
        // 这把没备弹换不了就切另一把（另一把也空了但有备弹，切过去再换）；两把都一发没有就不动（update 里会跑开）
        const foe = this.currentFoe();
        const dist = foe ? this.pos.distanceTo(foe.position) : Infinity;
        const wantPistol = cur === 'rifle' && dist < Game.Config.bots.pistolRange;
        if (this.ammo[other] > 0 && (cur === 'pistol' || wantPistol || !canReload(cur))) this.switchWeapon(other);
        else if (canReload(cur)) this.reload();
        else if (hasAny(other)) this.switchWeapon(other);
      } else {
        // 没在交战：收起手枪（AK 还有子弹的话），把 AK 换满
        if (cur === 'pistol' && hasAny('rifle')) this.switchWeapon('rifle');
        else if (cur === 'rifle' && canReload('rifle')) this.reload();
      }
    }

    reload() {
      this.reloadT = this.gun[this.weapon].reloadTime;
      this.burstLeft = 0;
    }

    switchWeapon(key) {
      const W = Game.Config.weapons;
      this.switchTo = key;
      this.switchT = W.switchOut + W.switchIn;
      this.burstLeft = 0;
    }

    // ---- 投掷物 ----
    considerGrenade(dist) {
      const cfg = Game.Config.bots;
      if (this.nadeCooldown > 0 || this.reloadT > 0 || this.switchT > 0) return;
      const foe = this.currentFoe();
      const fp = foe ? foe.position : this.lastSeen;

      // 交战中血少：在自己和目标之间丢烟，然后后撤
      if (this.state === 'combat' && this.nades.smoke > 0 && this.health < cfg.smokeHealth && dist > 4) {
        const k = Math.min(6, dist * 0.5) / dist;
        const t = new THREE.Vector3(this.pos.x + (fp.x - this.pos.x) * k, this.pos.y, this.pos.z + (fp.z - this.pos.z) * k);
        this.startThrow('smoke', t);
        return;
      }

      // 按记忆摸过去（#216）：绕到位、够近了，可以朝那个位置考虑丢一次
      if (this.recallNade && this.state === 'search' && !this.flanking &&
          Math.hypot(this.lastSeen.x - this.pos.x, this.lastSeen.z - this.pos.z) < cfg.memory.nadeDist) {
        this.recallNade = false;
        this.nadeChecked = false;
      }

      // 玩家躲起来了（或开枪暴露了位置）：等一小会儿看玩家往哪躲，再判断一次丢不丢
      if (this.state !== 'search' || this.nadeChecked || this.sinceSeen < this.nadeDelay) return;
      this.nadeChecked = true;
      if (Math.random() > this.ab.grenadeChance) return;
      const guess = this.guessPlayer();
      const d = Math.hypot(guess.x - this.pos.x, guess.z - this.pos.z);
      const inRange = (r) => d >= r[0] && d <= r[1];
      const options = [];
      if (this.nades.frag > 0 && inRange(cfg.fragRange)) options.push('frag');
      if (this.nades.flash > 0 && inRange(cfg.flashRange)) options.push('flash');
      // 随机先试一种，预演下来丢不准就试另一种，都不行就不丢
      if (options.length === 2 && Math.random() < 0.5) options.reverse();
      for (const kind of options) {
        if (this.startThrow(kind, guess)) return;
      }
    }

    // 预演出一个能丢准的出手方式才真的开始丢，返回是否开始
    startThrow(kind, target) {
      const plan = this.planThrow(kind, target);
      if (!plan) return false;
      if (this.mgr.mode === 'squad') this.protect = 0;   // 小队对战里扔雷也结束出生保护（#191）
      this.nades[kind]--;
      this.throwing = { kind, target, plan, t: 0, released: false };
      this.burstLeft = 0;
      this.model.setWeapon(this.weapon, false);   // 腾出手来：枪先收起
      return true;
    }

    updateThrow(dt) {
      const cfg = Game.Config.bots;
      const th = this.throwing;
      th.t += dt;
      // 先转向落点，转过来了（或者等太久）才出手
      const facing = Math.abs(wrapAngle(yawTo(th.target.x - this.pos.x, th.target.z - this.pos.z) - this.yaw)) < 0.25;
      if (!th.released && (facing || th.t > 1.2) && th.t > cfg.throwTime * 0.5) {
        th.released = true;
        th.t = cfg.throwTime * 0.5;
        this.mgr.grenades.launch(th.kind, th.plan.pos, th.plan.vel, Game.Config.grenades[th.kind].fuse, this);
      }
      if (th.released && th.t >= cfg.throwTime) {
        this.throwing = null;
        this.nadeCooldown = cfg.grenadeCooldown;
        this.model.setWeapon(this.weapon, true);
        if (th.kind === 'flash') {
          this.flashAt = th.target;
          this.lookAway = Game.Config.grenades.flash.fuse;
        } else if (th.kind === 'smoke') {
          this.retreatT = cfg.retreatTime;
        }
      }
    }

    // 挑出手方式：出手速度固定（和玩家一样），平抛、高抛各试几种"瞄多远"，
    // 用 grenades.simulate 预演每一种最后在哪炸（反弹、滚动、引信都算进去），挑离 target 最近的。
    // 爆点和目标之间被墙挡着的不算数（手雷炸不到、闪光闪不到）；手雷还不能炸到自己。
    // 最好的一种也偏太远（fragMaxMiss / flashMaxMiss）就返回 null：不丢。烟雾只要大概落在那里就行
    // 返回 { pos 出手位置, vel 出手速度, miss 爆点离目标多远 }
    planThrow(kind, target) {
      const cfg = Game.Config.bots, G = Game.Config.grenades;
      const gr = this.mgr.grenades;
      const yaw = yawTo(target.x - this.pos.x, target.z - this.pos.z);   // 出手时已经转向目标
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const pos = new THREE.Vector3(this.pos.x + fx * 0.35 - fz * 0.15, this.pos.y + 1.55, this.pos.z + fz * 0.35 + fx * 0.15);
      const v = G.throwSpeed, g = 15;   // 重力和 grenades.js 的 stepGrenade 一致
      const dx = target.x - pos.x, dz = target.z - pos.z;
      const hd = Math.hypot(dx, dz) || 1;
      const h = target.y + 0.1 - pos.y;
      const chest = target.clone(); chest.y += 1;
      const boxes = gr.collisionBoxes(this);
      const maxMiss = kind === 'frag' ? cfg.fragMaxMiss : kind === 'flash' ? cfg.flashMaxMiss : Infinity;

      let best = null;
      for (const high of [false, true]) {
        for (const k of [0.55, 0.65, 0.75, 0.85, 0.95, 1.05]) {   // 落地后还会滚一段，多数时候要瞄近一点
          const d = Math.max(0.5, hd * k);
          const disc = v ** 4 - g * (g * d * d + 2 * h * v * v);
          const angle = disc < 0 ? Math.PI / 4 : Math.atan((v * v + (high ? 1 : -1) * Math.sqrt(disc)) / (g * d));
          const vel = new THREE.Vector3(dx / hd * Math.cos(angle) * v, Math.sin(angle) * v, dz / hd * Math.cos(angle) * v);
          const at = gr.simulate(pos, vel, G[kind].fuse, boxes);
          if (kind !== 'smoke' && !gr.clearLine(at, chest)) continue;
          if (kind === 'frag' && gr.exposure(at, this.pos, HEIGHT)) continue;   // 会炸到自己
          const miss = Math.hypot(at.x - target.x, at.z - target.z);
          if (!best || miss < best.miss) best = { pos, vel, miss };
          if (disc < 0) break;   // 够不着：45 度已经是最远，瞄多远都一样
        }
      }
      return best && best.miss <= maxMiss ? best : null;
    }

    shoot() {
      const cfg = Game.Config.bots;
      const foe = this.currentFoe();
      if (!foe) return;
      const muzzle = this.model.getMuzzle(new THREE.Vector3());

      // 瞄准目标胸口到脖子之间的某一点；枪法好的有一定概率直接瞄头（#154）
      const ab = this.ab;
      const wb = this.wallbang;
      let aim;
      if (wb) aim = wb.pos.clone();   // 隔墙扫射（#102）：看不见人，朝推算的位置打
      else {
        aim = foe.position.clone();
        if (Math.random() < ab.headChance) aim.y += foe.height - 0.12;   // 头是顶上 0.25 米，瞄正中
        else aim.y += rand(cfg.aimHeight[0], cfg.aimHeight[1]) * foe.height;   // 玩家蹲下时瞄准点也跟着降低
      }
      const dir = aim.sub(muzzle).normalize();

      // 散布：目标跑得越快、自己在移动，就越打不准；枪法、跟枪、身法越好越准（#154）；隔墙打更散
      const playerMove = wb ? 0 : Math.min(1, foe.horizontalSpeed() / Game.Config.player.walkSpeed);
      const selfMove = this.vel.length() > 0.5 ? ab.selfMoveSpread : 1;
      const spread = ab.spread * (1 + playerMove * ab.moveSpreadMul) * selfMove * (wb ? cfg.wallbang.spreadMul : 1);

      // 在垂直于 dir 的平面上随机偏一点
      const offset = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1));
      offset.addScaledVector(dir, -offset.dot(dir)).normalize();
      dir.addScaledVector(offset, Math.tan(spread * Math.sqrt(Math.random()))).normalize();

      this.mgr.fireRay(muzzle, dir, this);
    }

    move(dt, mx, mz, speed) {
      const cfg = Game.Config.bots;

      // 卡住检测：想走却半天没走出多远 → 往侧面绕一下
      if (this.detourTimer > 0) {
        this.detourTimer -= dt;
        mx = this.detour.x; mz = this.detour.z;
        if (this.detourTimer <= 0) {
          this.progressTimer = 0;            // 绕完重新开始计算进度
          this.progressFrom.copy(this.pos);
        }
        speed = Math.max(speed, cfg.walkSpeed);
      } else if (speed > 0) {
        this.progressTimer += dt;
        if (this.progressTimer > 0.6) {
          const moved = this.pos.distanceTo(this.progressFrom);
          if (moved < speed * 0.6 * 0.3) {
            // 连续卡住时坚持往同一侧绕，而且一次比一次绕得远，才能绕过长墙
            if (this.stuckCount === 0) this.detourSide = Math.random() < 0.5 ? 1 : -1;
            this.stuckCount++;
            this.detour = { x: -mz * this.detourSide, z: mx * this.detourSide };
            this.detourTimer = Math.min(3, 0.8 * this.stuckCount);
            this.path = null;                  // 绕完重新算路（#92）
            if (this.state === 'patrol') this.waypoint = null;
          } else {
            this.stuckCount = 0;
          }
          this.progressTimer = 0;
          this.progressFrom.copy(this.pos);
        }
      }

      let vx = mx * speed, vz = mz * speed;

      // 和其他 NPC 保持距离，避免挤成一团
      for (const other of this.mgr.bots) {
        if (other === this || !other.alive) continue;
        const ox = this.pos.x - other.pos.x, oz = this.pos.z - other.pos.z;
        const d = Math.hypot(ox, oz);
        if (d > 0.01 && d < 1.2) { vx += (ox / d) * 2; vz += (oz / d) * 2; }
      }

      // 速度平滑变化，不会瞬间启停
      const k = Math.min(1, dt * 8);
      this.vel.x += (vx - this.vel.x) * k;
      this.vel.z += (vz - this.vel.z) * k;
      this.vel.y -= cfg.gravity * dt;

      const lists = [this.mgr.colliders, [this.mgr.player.getBox()]];
      const P = Game.Physics;
      const H = this.height;
      if (P.moveAxis(this.pos, 'x', this.vel.x * dt, RADIUS, H, lists, cfg.stepHeight)) this.vel.x = 0;
      if (P.moveAxis(this.pos, 'z', this.vel.z * dt, RADIUS, H, lists, cfg.stepHeight)) this.vel.z = 0;
      const falling = this.vel.y <= 0;
      if (P.moveAxis(this.pos, 'y', this.vel.y * dt, RADIUS, H, lists)) { this.onGround = falling; this.vel.y = 0; }
      else this.onGround = false;
      this.airT = this.onGround ? 0 : this.airT + dt;
      // 摔伤（#329）：从高处下来轻微掉血、腿软一下，和玩家同一套数值（config.fall）；摔不死
      if (this.onGround) {
        const dmg = Game.Physics.fallDamage(this.fallTop - this.pos.y);
        if (dmg > 0 && this.protect <= 0) {
          this.health = Math.max(1, this.health - dmg);
          this.landSlow = Game.Config.fall.slowTime;
        }
        this.fallTop = this.pos.y;
      } else this.fallTop = Math.max(this.fallTop, this.pos.y);
      if (this.onGround) this.jumped = false;
      this.updateBox();
    }

    syncModel(dt) {
      this.model.root.position.copy(this.pos);
      this.updateShell(dt);
      // 朝向和速度一起交给模型：它自己决定腿朝哪、上半身扭多少、动画播到哪
      // 爬梯子（#144，简版动作）：腿按朝箱壁走的样子原地倒腾，枪口朝上
      const cl = this.climb && this.climb.phase === 'climb' ? this.climb.l : null;
      const c = this.cover;
      this.model.setStance(this.crouchT, !this.climb && (this.jumped || this.airT > 0.15),
        c && c.kind === 'stand' && c.phase === 'peek' ? c.side : 0);
      if (cl) this.model.setMotion(-cl.nx * 1.4, -cl.nz * 1.4, this.yaw, dt);
      else this.model.setMotion(this.vel.x, this.vel.z, this.yaw, dt);

      // 交战时枪口跟着目标抬高/压低，其他时候平举
      const foe = this.foe && this.foe.alive ? this.foe : null;
      if (this.marker) this.updateMarker(dt);
      if (cl) {
        this.aimPoint.set(this.pos.x - cl.nx, this.pos.y + 10, this.pos.z - cl.nz);
        this.model.aimAt(this.aimPoint);
      } else if (this.wallbang && !this.throwing) {
        this.model.aimAt(this.aimPoint.copy(this.wallbang.pos));   // 隔墙扫射：枪口对着推算的位置（#102）
      } else if (this.state === 'combat' && foe && !this.throwing && this.lookAway <= 0) {
        this.aimPoint.copy(foe.position);
        this.aimPoint.y += 0.76 * foe.height;
        this.model.aimAt(this.aimPoint);
      } else {
        this.model.aimAt(null);
      }
      this.model.update(dt);
      this.model.updateIff(dt, this.mgr.camera);
    }

    // 队友头顶的箭头（#190）：近处看得见人时变淡（身上有灯），远处或被墙挡住时全亮。身上没挂上灯（方块小人、灯没下载好）就一直全亮
    updateMarker(dt) {
      const M = Game.Config.squad.marker, cam = this.mgr.camera;
      this.marker.visible = this.alive;
      this.marker.position.set(this.pos.x, this.pos.y + M.height, this.pos.z);
      this.markerT -= dt;
      if (this.markerT <= 0) {
        this.markerT = 0.2;
        this.markerSeen = this.mgr.hasLineOfSight(cam.getWorldPosition(_mk1), _mk2.set(this.pos.x, this.pos.y + 1.2, this.pos.z));
      }
      const d = cam.getWorldPosition(_mk1).distanceTo(this.pos);
      const k = this.markerSeen && this.model.iffLit ? THREE.MathUtils.smoothstep(d, M.nearDist, M.farDist) : 1;
      const want = M.nearOpacity + (1 - M.nearOpacity) * k, mat = this.marker.material;
      mat.opacity = dt > 0 ? mat.opacity + (want - mat.opacity) * Math.min(1, dt * 6) : want;
    }

    // 出生保护的护盾外壳（#162）：保护期间罩着、跟着人走；保护结束（时间到或开枪）胀开散掉再拿掉
    updateShell(dt) {
      const S = Game.Config.spawnProtect.shell;
      // 小队对战不罩外壳：无敌范围是出生点上的光柱（Manager.updateFields，#203）
      if (this.protect > 0 && this.alive && this.mgr.mode !== 'squad') {
        if (!this.shell) {
          this.shell = new THREE.Mesh(shellGeometry(), shellMaterial().clone());
          this.shell.scale.set(S.size[0], S.size[1], S.size[0]);
          this.shell.renderOrder = 2;
          this.mgr.scene.add(this.shell);
        }
        this.shell.material.uniforms.time.value += dt;
      } else if (this.shell) {
        if (this.shellBreak < 0) this.shellBreak = 0;
        this.shellBreak += dt;
        const k = Math.min(1, this.shellBreak / S.breakTime);
        const grow = 1 + 0.35 * k;
        this.shell.scale.set(S.size[0] * grow, S.size[1] * (1 + 0.15 * k), S.size[0] * grow);
        this.shell.material.uniforms.opacity.value = S.opacity * (1 - k) * (1 + 0.8 * (1 - k));
        if (k >= 1) this.removeShell();
      }
      if (this.shell) this.shell.position.set(this.pos.x, this.pos.y + S.size[1] * 0.92, this.pos.z);
    }

    removeShell() {
      if (!this.shell) return;
      this.mgr.scene.remove(this.shell);
      this.shell.material.dispose();
      this.shell = null;
    }

    dispose() {
      this.removeShell();
      if (this.marker) { this.mgr.scene.remove(this.marker); this.marker.material.dispose(); }
      this.mgr.scene.remove(this.model.root);
      this.model.dispose();
    }
  }

  // ---------------- 对战管理 ----------------
  // mode = 'duel'：一个对手，互相击杀后在远处重生，先到 winScore 杀获胜
  // mode = 'squad'：小队对战（#187），玩家 + 队友 对 一队 NPC，哪队先到 winScore 杀获胜；死了各自倒计时重生
  // mode = 'waves'：一波波的敌人，清完一波来更多更强的
  // mode = 'levels'：关卡（#397），敌人一批一批出，累计击杀到定额过关；玩家阵亡重生、已杀的数清零。score.player 是这条命杀了几个，score.bot 是阵亡几次
  // score.player / score.bot 在小队对战里是"我方 / 敌方"两队的杀数
  class Manager {
    constructor({ scene, camera, world, player, audio, hud, effects }) {
      Object.assign(this, { scene, camera, world, player, audio, hud, effects });
      this.colliders = world.colliders;
      // 寻路格子（#92）：按地图的碰撞盒建一次，NPC 共用。半径比 NPC 实际的大一点，路线离墙留余量
      const N = Game.Config.bots.nav;
      this.nav = new Game.Nav.Grid(world.colliders, { cell: N.cell, radius: RADIUS + N.margin, height: HEIGHT, step: Game.Config.bots.stepHeight, support: RADIUS, ladders: world.ladders || [],
        jumpStep: Game.Config.bots.jump.maxStep, jumpCost: Game.Config.bots.jump.cost,
        dropSafe: Game.Config.fall.on ? Game.Config.fall.safeHeight : Infinity, dropCost: N.dropCost });
      this.obstacles = world.shootables;  // 挡视线、挡子弹的静态物体
      this.bots = [];
      this.raycaster = new THREE.Raycaster();
      this.onChange = null;               // NPC 增减时通知 main.js 更新可射击物体列表
      this.onWaveCleared = null;
      this.onDuelEnd = null;              // (result: 'win' | 'lose') => void
      this.active = false;
      this.mode = null;
      this.reset();
    }

    reset() {
      this.bots.forEach((b) => b.dispose());
      this.bots = [];
      this.wave = 0;
      this.phase = 'idle';
      this.timer = 0;
      this.score = { player: 0, bot: 0 };
      this.respawns = [];                 // 小队对战：等着重生的 NPC [{ team, t 还剩几秒, mem 上一条命的记忆 }]（#187、#216）
      this.clock = 0;                     // 这一局过了几秒（#216）
      this.shots = new Map();             // 每个人最近一次开枪：人 → { pos, t }（#216）
      this.playerMemory = null;           // 玩家上次被谁在哪打死的（#216，playerSpawn 用）
      this.memory = null;                 // 对决：NPC 上一条命的记忆（#216，见 Bot.memory）
      this.homeSide = 0;                  // 小队对战：玩家那队的 HOME 在哪头（+1 南 / -1 北），开局随机定、这一局不变（#255）；0 = 按玩家开局点（对决、波次）
      this.lastSpawn = {};                // 每队上次用的出生点，不连着两次同一个（#145）
      this.ghosts = 0;                    // 小队对战：出生保护中（半透明）的 NPC 有几个，变了就刷新玩家能打到的物体（#191）
      if (this.marks) { this.marks.dispose(); this.marks = null; }   // 小队对战：出生点的地面标记（#348）
      if (this.fields) for (const fd of this.fields.values()) fd.dispose();
      this.fields = new Map();            // 小队对战：出生点上的无敌光柱，人（玩家 / NPC）→ SpawnField（#203）
      this.effects.clear();
      if (this.onChange) this.onChange();
    }

    start(mode) {
      this.reset();
      this.active = true;
      this.mode = mode;
      this.level = Game.Config.bots.skill.level;   // 对手等级（#154）：开局时定下，这一局不变
      if (mode === 'squad') this.marks = new SpawnMarks(this.scene, this.world.spawns);
      if (mode === 'duel') {
        this.winScore = Game.Config.duel.winScore;   // 开局时定下，暂停时改选项只影响下一局
        this.phase = 'fighting';
        this.spawnBot(levelStats(this.level), this.player.position);
        this.updateHud();
      } else if (mode === 'squad') {
        this.startSquad();
      } else if (mode === 'levels') {
        this.startLevel();
      } else {
        this.nextWave();
      }
    }

    // ---- 关卡（#397） ----
    // 开局：按关卡表定下定额、每批几人、对手等级（这一局不变），出第一批
    startLevel() {
      const L = Game.Config.levels;
      this.lvIndex = Math.min(L.current, L.list.length - 1);
      this.lv = L.list[this.lvIndex];
      this.level = this.lv.skill;
      this.winScore = this.lv.quota;
      this.clearTime = 0;
      this.phase = 'fighting';
      this.spawnBatch();
      this.hud.levelBanner(this.lvIndex + 1);
      this.updateHud();
    }

    // 出一批敌人：每批 lv.batch 个，离定额不够一批就只出差的那几个；按对决的规则挑离玩家远、玩家看不见的点，一批里不挑同一个点
    spawnBatch() {
      const n = Math.max(1, Math.min(this.lv.batch, this.winScore - this.score.player));
      const used = [];
      for (let i = 0; i < n; i++) used.push(this.spawnBot(levelStats(this.level), this.player.position, used).home);
    }

    // ---- 小队对战（#187） ----
    // 开局：先随机定两队的 HOME 在南还是北（这一局不变），玩家站到自家那头的开局点；队友出生在玩家身边，敌人在对面那一头的出生点。每队人数按地图卡上限（squadSize，#191）
    startSquad() {
      const H = Game.Config.squad.homeSide;
      this.homeSide = H === 'south' ? 1 : H === 'north' ? -1 : Math.random() < 0.5 ? 1 : -1;
      // 攻守地图（#329）：你也在自家的出生点里随机挑一个（守方可能在二楼）；别的地图是固定的开局点
      const start = this.world.assault ? this.pickSquadSpawn(this.player.team, null) : this.homeStart(this.homeSide);
      this.lastPlayerSpawn = start;
      this.player.setSpawn(start);
      this.player.respawn();
      const n = this.squadSize();
      this.winScore = Game.Config.duel.winScore;   // 获胜杀数和对决共用（首页选）
      this.phase = 'fighting';
      const stats = levelStats(this.level);
      const p = this.player.position, me = this.player.team;
      const used = [];
      for (let i = 1; i < n; i++) {
        if (this.world.assault) {   // 攻守地图（#329）：队友各占一个自家的出生点（守方分在一楼、二楼），不挤在你身边
          const s = this.pickSquadSpawn(me, null, [start, ...used]);
          used.push(s);
          const b = new Bot(this, s.x, s.z, s.yaw, stats, this.pickGuns(), me);
          b.pos.y = b.fallTop = s.y || 0; b.updateBox(); b.syncModel(0);
          b.home = s;
          this.bots.push(b);
          continue;
        }
        const at = this.spotNear(p, i);
        const b = new Bot(this, at.x, at.z, this.player.yaw, stats, this.pickGuns(), me);
        b.home = { x: at.x, y: 0, z: at.z };   // 队友开局站在你身边，出生圈以它自己站的地方算
        this.bots.push(b);
      }
      used.length = 0;
      for (let i = 0; i < n; i++) {
        const s = this.pickSquadSpawn(1 - me, [p], used);
        used.push(s);
        const at = this.jitter(s);
        const b = new Bot(this, at.x, at.z, s.yaw, stats, this.pickGuns(), 1 - me);
        b.pos.y = b.fallTop = s.y || 0; b.updateBox(); b.syncModel(0);   // 二楼的出生点（#329）
        b.home = { x: at.x, y: s.y || 0, z: at.z };   // 开局位置错开过，无敌范围以它实际站的地方算；按出生点算的话错开超过 1 米的一出生就在范围外、保护当场没了（#202、#203）
        this.bots.push(b);
      }
      this.updateHud();
      const role = this.roleOf(me);
      if (role && this.hud.roleBanner) this.hud.roleBanner(role);   // 攻守地图：开局告诉你这一局是攻还是守（#329）
      if (this.onChange) this.onChange();
    }

    // 攻守地图的小队对战（#329）：地图写了 assault（哪一头是守方、守的范围），那一头的队是守方 'defend'，另一队是攻方 'attack'。
    // 哪队在哪头每局开局随机定（homeSide），所以你是攻是守也是随机的。别的地图、别的模式返回 null
    roleOf(team) {
      const A = this.world.assault;
      if (!A || this.mode !== 'squad') return null;
      return this.sideOf(team) === (A.defender === 'south' ? 1 : -1) ? 'defend' : 'attack';
    }

    // p 在不在守方要守的范围里（主楼和贴着它的集装箱）
    inHold(p) {
      const A = this.world.assault, h = A && A.hold;
      return !!h && Math.abs(p.x - h.x) <= h.w / 2 && Math.abs(p.z - h.z) <= h.d / 2;
    }

    // 守方挑守位：role 是 guard 的巡逻点里，没有活着的队友占着的。有线索（toward）就在离线索最近的 postNear 个里随机挑
    // （现在守的就在里面的话不换），没有就全部里随机挑。返回 { x, y, z, yaw 朝楼外的方向 }
    pickPost(bot, toward = null) {
      const A = this.world.assault, C = Game.Config.bots.assault;
      const taken = this.bots.filter((b) => b !== bot && b.alive && b.team === bot.team && b.post).map((b) => b.post.src);
      let l = this.world.navPoints.filter((n) => n.role === 'guard' && !taken.includes(n));
      if (!l.length) l = this.world.navPoints.filter((n) => n.role === 'guard');
      if (!l.length) return null;
      if (toward) {
        l.sort((a, b) => Math.hypot(a.x - toward.x, a.z - toward.z) - Math.hypot(b.x - toward.x, b.z - toward.z));
        l = l.slice(0, C.postNear);
        if (bot.post && l.includes(bot.post.src)) return bot.post;
      } else if (bot.post && l.length > 1) l = l.filter((n) => n !== bot.post.src);
      const n = l[randInt(0, l.length - 1)];
      return { src: n, x: n.x, y: n.y || 0, z: n.z, yaw: yawTo(n.x - A.hold.x, n.z - A.hold.z) };
    }

    // 攻方挑入口：role 是 entry 的巡逻点里按权重随机——近的优先，要上楼的（外楼梯、楼顶豁口）少一点，队友已经选了的再少一点（分头进）
    pickEntry(bot) {
      const C = Game.Config.bots.assault;
      const l = this.world.navPoints.filter((n) => n.role === 'entry');
      if (!l.length) return null;
      const mates = this.bots.filter((b) => b !== bot && b.alive && b.team === bot.team && b.entry).map((b) => b.entry);
      const w = l.map((n) => (n.y > 4 ? C.entryRoof : n.y > 0.5 ? C.entryClimb : 1) * (mates.includes(n) ? C.entryShared : 1)
        / (1 + Math.hypot(n.x - bot.pos.x, n.z - bot.pos.z) / C.entryDist));
      let r = Math.random() * w.reduce((a, b) => a + b, 0);
      for (let i = 0; i < l.length; i++) if ((r -= w[i]) <= 0) return l[i];
      return l[l.length - 1];
    }

    // 攻方去入口前要不要先穿走廊（#333）：地图里 role 是 approach 的巡逻点按 lane 分组，一组是一条走廊。
    // 只走"比自己离入口更近"的那几个点（已经走过半条的不回头），离入口远的先走；穿走廊的总路程不超过直接去的 laneDetour 倍才考虑，再按 laneUse 的机会决定走不走。
    // 返回要依次走的点（不走就是空的）
    pickLane(bot, entry) {
      const C = Game.Config.bots.assault, d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
      const lanes = {};
      for (const n of this.world.navPoints) if (n.role === 'approach' && n.lane) (lanes[n.lane] = lanes[n.lane] || []).push(n);
      const direct = d(bot.pos, entry);
      let best = [], bestLen = Infinity;
      for (const k in lanes) {
        const l = lanes[k].filter((n) => d(n, entry) < direct).sort((a, b) => d(b, entry) - d(a, entry));
        if (!l.length) continue;
        let len = d(bot.pos, l[0]) + d(l[l.length - 1], entry);
        for (let i = 1; i < l.length; i++) len += d(l[i - 1], l[i]);
        if (len < bestLen) { best = l; bestLen = len; }
      }
      return bestLen <= direct * C.laneDetour && Math.random() < C.laneUse ? best : [];
    }

    // 玩家身边找块空地站队友：第 i 个队友绕着玩家转一圈找，离玩家 1.6 米上下
    spotNear(p, i) {
      for (let k = 0; k < 12; k++) {
        const a = (i * 2.4 + k * 0.52) % (Math.PI * 2), r = 1.6 + (k >> 2) * 0.5;
        const q = { x: p.x + Math.sin(a) * r, z: p.z + Math.cos(a) * r };
        if (this.isFree(q)) return q;
      }
      return { x: p.x, z: p.z + 1.5 };
    }

    // 出生点附近错开一点，不卡进掩体。只有小队对战开局用：最多错到出生圈半径的 0.7 倍，错到圈外出生保护当场就没了（#201）
    jitter(s) {
      const j = Game.Config.spawnProtect.squad.radius * 0.5;
      for (let k = 0; k < 6; k++) {
        const q = { x: s.x + rand(-j, j), y: s.y || 0, z: s.z + rand(-j, j) };
        if (this.isFree(q)) return q;
      }
      return { x: s.x, y: s.y || 0, z: s.z };
    }

    // 某一头的开局点：南边是地图标的 start（spawns[0]），北边取和它南北对称的那个点（货场是 S4），不对称的地图取离对称位置最近的自家点
    homeStart(side) {
      const s0 = this.world.spawns[0];
      if (Math.sign(s0.z) === side) return s0;
      const want = { x: s0.x, z: -s0.z }, sideZ = Game.Config.squad.sideZ;
      const own = this.world.spawns.filter((s) => s.z * side > sideZ);
      if (!own.length) return s0;
      return own.reduce((a, b) => (Math.hypot(b.x - want.x, b.z - want.z) < Math.hypot(a.x - want.x, a.z - want.z) ? b : a));
    }

    // 每队几个人（#191）：config 的 squad.size，但不超过"自家那头的出生点数 − 1"，地图大小决定能容纳多少人
    squadSize() {
      const side = this.sideOf(this.player.team);
      const cap = (sd) => this.world.spawns.filter((s) => !s.backup && s.z * sd > Game.Config.squad.sideZ).length - 1;   // 备用点不算（#329）
      return Math.max(1, Math.min(Game.Config.squad.size, cap(side), cap(-side)));
    }

    // 刚出生时保护几秒（#97）：小队对战另有一套（#191）
    protectTime() {
      const P = Game.Config.spawnProtect;
      return this.mode === 'squad' ? P.squad.time : P.time;
    }

    // 小队对战的无敌光柱（#203）：保护中的人（玩家和 NPC）出生点上立一根，不跟人走；保护一结束（到时间、走出去、跳起来、开枪、扔雷）就胀开散掉
    updateFields(dt) {
      const T = Game.Config.spawnProtect.squad.time;
      const over = this.phase === 'over';   // 分出胜负：不再立新的，还立着的都散掉
      for (const a of [this.player, ...this.bots]) {
        if (over || !this.ghost(a)) continue;
        const at = a === this.player ? a.spawn : a.home, old = this.fields.get(a);
        if (!at || (old && old.at === at && !old.ending)) continue;
        if (old) old.dispose();   // 上一条命的光柱还没散完又出生了
        this.fields.set(a, new SpawnField(this.scene, at));
      }
      for (const [a, fd] of this.fields) {
        if (fd.update(dt, !over && this.ghost(a) ? a.protect / T : 0)) { fd.dispose(); this.fields.delete(a); }
      }
    }

    // 小队对战里出生保护中的人（玩家或 NPC，#191）：半透明，子弹从身上穿过去，NPC 不把他当目标。对决和波次照旧
    ghost(a) {
      return this.mode === 'squad' && !!a && a.alive && a.protect > 0;
    }

    // 某一队那一头（HOME），返回 z 的符号（+1 南 / -1 北）。小队对战每局开局随机定（homeSide），这一局内不变；没定过就按玩家开局点（spawns[0]）在哪头
    sideOf(team) {
      const s = this.homeSide || Math.sign(this.world.spawns[0].z) || 1;
      return team === this.player.team ? s : -s;
    }

    // 活着的敌人（a 的对方队的玩家和 NPC）。target：只要能当目标的（去掉小队对战里出生保护中的，#191）
    foesOf(a, target = false) {
      const out = [];
      const p = this.player;
      const ok = (f) => f.alive && f.team !== a.team && !(target && this.ghost(f));
      if (ok(p)) out.push(p);
      for (const b of this.bots) if (ok(b)) out.push(b);
      return out;
    }

    // 眼睛的位置：玩家是镜头，NPC 是脚底往上 EYE
    eyeOf(a) {
      if (a === this.player) return this.camera.position;
      return (a._eyeV || (a._eyeV = new THREE.Vector3())).set(a.pos.x, a.pos.y + a.eyeHeight(), a.pos.z);
    }

    // 队友跟着谁：小队对战里和玩家同队的 NPC 跟着活着的玩家，别的都不跟
    leaderOf(b) {
      if (this.world.assault) return null;   // 攻守地图（#329）：队友按攻 / 守的角色自己打，不跟着你
      return this.mode === 'squad' && b.team === this.player.team && this.player.alive ? this.player : null;
    }

    // 友军伤害关着时，a 打不到 b（同队、不是自己）。只在小队对战里管，对决和波次照旧
    friendly(a, b) {
      return this.mode === 'squad' && !Game.Config.squad.friendlyFire && !!a && !!b && a !== b && a.team === b.team;
    }

    // 某一队得一分，到了获胜杀数就结束
    teamScored(team) {
      if (this.phase === 'over') return;
      if (team === this.player.team) this.score.player++;
      else this.score.bot++;
      this.updateHud();
      const win = this.score.player >= this.winScore, lose = this.score.bot >= this.winScore;
      if (win || lose) {
        this.phase = 'over';
        if (this.onDuelEnd) this.onDuelEnd(win ? 'win' : 'lose');
      }
    }

    stop() {
      this.reset();
      this.active = false;
      this.mode = null;
    }

    // keep：只要哪些 NPC 的（小队对战里玩家的子弹打不到队友，#187）
    aliveMeshes(keep = null) {
      const out = [];
      for (const b of this.bots) if (b.alive && (!keep || keep(b))) out.push(...b.meshes);
      return out;
    }

    aliveBoxes() {
      return this.bots.filter((b) => b.alive).map((b) => b.box);
    }

    // 玩家开枪了：听得见的敌方 NPC 知道玩家大概在哪（见 Bot.hear）
    hearPlayer(pos) {
      if (!this.active) return;
      this.shots.set(this.player, { pos: pos.clone(), t: this.clock });   // NPC 阵亡期间的枪声也记着，重生时用（#216）
      if (this.phase !== 'fighting') return;
      for (const b of this.bots) if (b.alive && b.team !== this.player.team) b.hear(pos, this.player);
    }

    // ---- 战场判断（#216） ----
    // NPC 自己判断去哪打（对决、小队对战、波次）
    hunts() { return Game.Config.bots.situation.on && this.active; }

    // 一颗子弹飞过（#216）：擦到谁身边，谁就知道是从哪打来的
    bulletPassed(origin, dir, len, src) {
      if (!this.active || this.phase !== 'fighting') return;
      for (const b of this.bots) if (b.alive && b !== src && b.team !== src.team) b.bulletNear(origin, dir, len, src);
    }

    // bot 听得到的、最近的一声敌人枪响（还活着的敌人，位置带听声误差）
    heardShot(bot) {
      let best = null;
      for (const [src, s] of this.shots) {
        if (!src.alive || src.team === bot.team || this.clock - s.t > Game.Config.bots.situation.shotMemory) continue;
        if (Math.hypot(s.pos.x - bot.pos.x, s.pos.z - bot.pos.z) > bot.ab.hearRange) continue;
        if (!best || s.t > best.t) best = { ...s, src };
      }
      if (!best) return null;
      const a = Math.random() * Math.PI * 2, r = Math.random() * bot.ab.hearError;
      return { pos: new THREE.Vector3(best.pos.x + Math.cos(a) * r, best.pos.y, best.pos.z + Math.sin(a) * r), foe: best.src, age: this.clock - best.t };
    }

    // 按出生规则推算敌人会从哪个点出来（#216）：NPC 知道所有出生点和挑点规则，但不看敌人的实时位置。
    //   对决：刚开局是玩家的固定起点；之后是离自己够远、自己看不见的点。小队对战：敌方那头的点。最近查过的先不去
    guessSpawn(bot) {
      const all = this.world.spawns;
      if (this.mode === 'waves') return null;   // 波次玩家不重生，推不出来：没有线索就巡逻
      if (this.mode === 'duel' && this.clock < 1) return all[0];
      let l;
      if (this.mode === 'squad') {
        const side = this.sideOf(1 - bot.team);
        l = all.filter((s) => s.z * side > Game.Config.squad.sideZ);
      } else {
        const eye = this.eyeOf(bot);
        l = all.filter((s) => Math.hypot(s.x - bot.pos.x, s.z - bot.pos.z) >= Game.Config.spawnPick.minDist && !this.spawnSeen(eye, s));
      }
      bot.checked = bot.checked || [];
      const fresh = l.filter((s) => !bot.checked.includes(s));
      if (fresh.length) l = fresh; else bot.checked.length = 0;
      if (!l.length) return null;
      const s = l[randInt(0, l.length - 1)];
      bot.checked.push(s);
      return s;
    }

    // ---- 脚步声（#216） ----
    // 玩家和 NPC 按走过的距离一步步响：跑得越快传得越远，蹲着走、在空中、爬梯子没有。玩家听得到所有人的，NPC 只听敌人的
    updateSteps(dt) {
      const F = Game.Config.footstep, P = this.player;
      const walk = (a, grounded) => {
        const v = a.horizontalSpeed();
        if (!a.alive || !grounded || v < F.minSpeed) { a.stepDist = 0; return; }
        a.stepDist = (a.stepDist || 0) + v * dt;
        if (a.stepDist < F.stride[0] + F.stride[1] * v) return;
        a.stepDist = 0;
        const k = THREE.MathUtils.clamp((v - F.speed[0]) / (F.speed[1] - F.speed[0]), 0, 1);
        const radius = F.radius[0] + (F.radius[1] - F.radius[0]) * k;
        if (a === P) this.audio.step(F.ownVolume * (0.6 + 0.4 * k), 0, 0);
        else {
          const dx = a.position.x - P.position.x, dz = a.position.z - P.position.z, d = Math.hypot(dx, dz);
          if (d < radius) this.audio.step(F.volume * (0.6 + 0.4 * k) * (1 - d / radius), -Math.sin(yawTo(dx, dz) - P.yaw), d);
        }
        if (!this.active || this.phase !== 'fighting' || this.ghost(a)) return;
        for (const b of this.bots) if (b.alive && b.team !== a.team) b.hearStep(a.position, a, radius);
      };
      walk(P, P.onGround && P.crouchT < 0.5 && !P.slowWalk);   // 按住 Shift 慢走也没有（#277）
      for (const b of this.bots) walk(b, !b.climb && b.onGround && b.crouchT < 0.5);   // 蹲着走没有脚步声（#223）
    }

    // ---- 出生点、巡逻点 ----

    // 出生点（#97、#145）：avoid 是对方现在的位置。不固定挑最远的点，否则对方蹲着不动就知道人从哪儿出来。规则：
    //   安全的点 = avoid 看不见（spawnSeen）、离它至少 spawnPick.minDist 米，在里面按距离加权随机挑，不连着两次用同一个点（last）；
    //   一个安全的点都没有就退一步：看不见的点里挑最远的，还没有就挑最远的。没有 avoid 就随便挑一个。
    // used：这一批已经占了的点（波次一次出好几个），离它们 2 米内的先不挑；安全的点都被占了就从安全的点里重复挑（位置由调用方错开）
    // avoid 也可以是一组位置：要所有人都看不见、离每个人都够远才算安全，距离按最近的那个算。小队对战不用这个，见 pickSquadSpawn
    // mem：NPC 上一条命的记忆（#216）。安全的点里先去掉记忆里敌人附近的，都去掉了就当没有记忆
    pickSpawn(avoid, used = [], last = null, mem = null) {
      const cfg = Game.Config.spawnPick;
      const free = this.world.spawns.filter((s) => this.isFree(s));
      const unused = (s) => used.every((u) => Math.hypot(u.x - s.x, u.z - s.z) > 2);
      if (!free.length) return this.world.spawns[3];
      const av = !avoid ? [] : Array.isArray(avoid) ? avoid : [avoid];
      if (!av.length) {
        const l = free.filter(unused);   // 对方都不在场：记忆里的人也死了，用不上
        return (l.length ? l : free)[randInt(0, (l.length ? l : free).length - 1)];
      }
      const eyes = av.map((a) => new THREE.Vector3(a.x, (a.y || 0) + EYE, a.z));
      const c = free.map((s) => ({
        s, d: Math.min(...av.map((a) => Math.hypot(s.x - a.x, s.z - a.z))), seen: eyes.some((e) => this.spawnSeen(e, s)),
      }));
      const safe = c.filter((o) => !o.seen && o.d >= cfg.minDist);
      let pool = safe.filter((o) => unused(o.s));
      if (!pool.length) pool = safe;
      if (mem) { const l = pool.filter((o) => !this.remembered(mem, o.s)); if (l.length) pool = l; }
      if (pool.length > 1 && last) pool = pool.filter((o) => o.s !== last);
      if (!pool.length) {
        const hidden = c.filter((o) => !o.seen);
        return (hidden.length ? hidden : c).reduce((a, b) => (b.d > a.d ? b : a)).s;
      }
      const w = pool.map((o) => Math.pow(o.d, cfg.distPower));
      let r = Math.random() * w.reduce((a, b) => a + b, 0);
      for (let i = 0; i < pool.length; i++) if ((r -= w[i]) <= 0) return pool[i].s;
      return pool[pool.length - 1].s;
    }

    // 小队对战的出生点（#191，负责人定的规则）：team 这一队只在自家那一头（|z| > squad.sideZ）的点出生，绝不刷到敌方那头。
    //   1. 自家的点里去掉被敌人看得见、离最近的敌人不到 squad.spawnNear 米、有队友站着的点，剩下的完全随机挑（不按距离加权），不连着两次同一个点；
    //   2. 自家的点都不安全：同样的规则在中路的点（|z| ≤ sideZ）里挑；
    //   3. 中路也不安全：在自家 + 中路的点里，敌人看不见的挑离敌人最远的，都看得见就挑最远的。
    // avoid：敌人的位置（一组或一个，没有就 null）；used：这一批已经占了的点（开局一次出好几个）
    // mem：NPC 上一条命的记忆（#216）。有的话 1、2 先按"还要避开记忆里敌人附近"挑一遍：敌人摸进了老窝就从中路出生；挑不出再按原来的 1、2、3
    pickSquadSpawn(team, avoid, used = [], last = null, mem = null) {
      const side = this.sideOf(team), sideZ = Game.Config.squad.sideZ;
      const av = !avoid ? [] : Array.isArray(avoid) ? avoid : [avoid];
      const eyes = av.map((a) => new THREE.Vector3(a.x, (a.y || 0) + EYE, a.z));
      const mates = [this.player, ...this.bots].filter((m) => m.alive && m.team === team).map((m) => m.position);
      const taken = [...used, ...mates];
      const c = this.world.spawns.filter((s) => this.isFree(s) && s.z * side > -sideZ).map((s) => ({
        s, own: s.z * side > sideZ,
        d: av.length ? Math.min(...av.map((a) => Math.hypot(s.x - a.x, s.z - a.z))) : Infinity,
        seen: eyes.some((e) => this.spawnSeen(e, s)),
        taken: taken.some((u) => Math.hypot(u.x - s.x, u.z - s.z) < 2 && Math.abs((u.y || 0) - s.y) < 2),   // 楼上楼下同一个位置不算占了（#329）
      }));
      const near = Game.Config.squad.spawnNear;
      for (const m of mem ? [mem, null] : [null]) {
        for (const tier of [0, 1, 2]) {   // 自家的点 → 自家的备用点（#329）→ 中路的点
          let pool = c.filter((o) => (o.own ? (o.s.backup ? 1 : 0) : 2) === tier && !o.seen && o.d >= near && !o.taken && !(m && this.remembered(m, o.s)));
          if (pool.length > 1 && last) pool = pool.filter((o) => o.s !== last);
          if (pool.length) return pool[randInt(0, pool.length - 1)].s;
        }
      }
      const hidden = c.filter((o) => !o.seen);
      const l = hidden.length ? hidden : c;
      if (!l.length) return this.world.spawns[0];
      return l.reduce((a, b) => (b.d > a.d ? b : a)).s;
    }

    // 出生点 s 在不在记忆里敌人的地盘上（#216）：离他太近，或从他那里看得见
    remembered(mem, s) {
      const o = mem.pos;
      return Math.hypot(s.x - o.x, s.z - o.z) < Game.Config.bots.memory.spawnAvoid || this.spawnSeen(new THREE.Vector3(o.x, o.y + EYE, o.z), s);
    }

    // 从 eye 看不看得见站在出生点 s 上的人：打到头和胸两条射线，有一条没被挡住就算看得见（#145）。
    // 只算掩体不算烟雾（烟一会儿就散），也不管对方朝哪边看（转身只要一瞬间）
    spawnSeen(eye, s) {
      return Game.Config.spawnPick.checkHeights.some((h) => {
        const dir = new THREE.Vector3(s.x, (s.y || 0) + h, s.z).sub(eye), dist = dir.length();
        this.raycaster.set(eye, dir.normalize());
        this.raycaster.far = dist;
        return this.raycaster.intersectObjects(this.obstacles, false).length === 0;
      });
    }

    // team：哪一队（默认敌方）。小队对战里按队挑自己那一头的点（#191，pickSquadSpawn）
    // mem：上一条命的记忆（#216）。记着的那个敌人后来死了就作废
    spawnBot(stats, avoid, used, team = 1, mem = null) {
      if (mem && !mem.foe.alive) mem = null;
      const s = this.mode === 'squad' ? this.pickSquadSpawn(team, avoid, used, this.lastSpawn[team], mem) : this.pickSpawn(avoid, used, this.lastSpawn[team], mem);
      this.lastSpawn[team] = s;
      const bot = new Bot(this, s.x, s.z, s.yaw, stats, this.pickGuns(), team);
      bot.pos.y = bot.fallTop = s.y || 0; bot.updateBox(); bot.syncModel(0);   // 二楼的出生点（#329）
      bot.home = s;
      this.bots.push(bot);
      if (this.hunts() && bot.engage(mem)) bot.yaw = yawTo(bot.searchPos.x - bot.pos.x, bot.searchPos.z - bot.pos.z);   // 一出生就有目标，面朝要去的方向（#216）
      if (this.onChange) this.onChange();
      return bot;
    }

    // NPC 的枪：loadout 里每格随机挑一把（#54）。只从已经下载好的里挑（玩家没选的枪在后台下载，见 main.js），
    // 都还没好就用玩家上次买的那把（开局前一定下好了）
    pickGuns() {
      const L = Game.Config.loadout, out = {};
      for (const slot of ['rifle', 'pistol']) {
        const keys = Object.keys(L[slot]).filter((k) => L[slot][k].npc !== false && Game.GunModel.isGunLoaded(L[slot][k].model));   // npc: false 的枪 NPC 不拿（狙击枪，#110）
        const fallback = L[slot][Game.Settings.get(slot)].npc !== false ? Game.Settings.get(slot) : Object.keys(L[slot]).find((k) => L[slot][k].npc !== false);
        out[slot] = keys.length ? keys[randInt(0, keys.length - 1)] : fallback;
      }
      return out;
    }

    // 巡逻：随机挑一个不是脚下的巡逻点
    // toward：玩家最后出现的位置（没有就 null）。有的话从离它最近的几个点里挑，巡逻会慢慢往那边摸，不会漫无目的（#54）
    nextNavPoint(from, toward = null) {
      const pts = this.world.navPoints.filter((p) => Math.hypot(p.x - from.x, p.z - from.z) > 3);
      if (toward && pts.length) {
        pts.sort((a, b) => Math.hypot(a.x - toward.x, a.z - toward.z) - Math.hypot(b.x - toward.x, b.z - toward.z));
        return pts[randInt(0, Math.min(Game.Config.bots.patrolNear, pts.length) - 1)];
      }
      return pts[randInt(0, pts.length - 1)] || { x: 0, z: 0 };
    }

    isFree(p) {
      const b = new THREE.Box3(
        new THREE.Vector3(p.x - 0.6, (p.y || 0) + 0.05, p.z - 0.6),   // 从脚底往上一个身高（二楼的点按二楼算，#329）
        new THREE.Vector3(p.x + 0.6, (p.y || 0) + HEIGHT, p.z + 0.6)
      );
      return !this.colliders.some((c) => Game.Physics.overlaps(b, c));
    }

    // ---- 波次 ----
    nextWave() {
      const cfg = Game.Config.bots;
      this.wave++;
      this.total = Math.min(cfg.maxAlive, cfg.firstWave + cfg.perWave * (this.wave - 1));
      const stats = levelStats(this.level, Game.Config.bots.skill.waveStep * (this.wave - 1));   // 选的等级，越往后越强（#154）

      // 波次：每个 NPC 按 pickSpawn 的规则挑点，已经占了的点不再挑；占满一半的点（人数多）就再轮一遍，位置错开一点（#97、#145）
      const used = [];
      for (let i = 0; i < this.total; i++) {
        if (used.length >= this.world.spawns.length / 2) used.length = 0;   // 一轮最多占一半的点
        const s = this.pickSpawn(this.player.position, used);
        used.push(s);
        let x = s.x, z = s.z;
        for (let k = 0; k < 6; k++) {
          const p = { x: s.x + rand(-1, 1), z: s.z + rand(-1, 1) };
          if (this.isFree(p)) { x = p.x; z = p.z; break; }
        }
        this.bots.push(new Bot(this, x, z, s.yaw, stats, this.pickGuns()));
      }
      this.phase = 'fighting';
      this.hud.waveBanner(this.wave);   // 橙色条幅 + 鼓点（#162）
      this.updateHud();
      if (this.onChange) this.onChange();
    }

    // ---- 视线和射击 ----
    hasLineOfSight(from, to) {
      const dir = to.clone().sub(from);
      const dist = dir.length();
      this.raycaster.set(from, dir.normalize());
      this.raycaster.far = dist;
      if (this.raycaster.intersectObjects(this.obstacles, false).length !== 0) return false;
      return !(this.grenades && this.grenades.blocksSight(from, to));   // 烟雾也挡视线
    }

    // 掩体对从 T（敌人的眼睛）看过来挡不挡得住（#223）。p 是 nav.covers 里的点 { x, y, z, kind }
    //   下蹲掩体：蹲着的头顶（1.12 米，蹲下时头的判定盒顶在 1.05 ~ 1.09）和腰（0.6 米）都看不到，站起来的胸口（1.45 米）看得到（打得出去）
    //   站立掩体：站着的头（1.6 米）和腰（1.0 米）都看不到，往左或右挪 cover.lean 米的地方站得下、看得到胸口（探身打）。
    //     返回 { peek: {x, z}, side: 1 右 / -1 左 }（相对面朝敌人）；keep 是已经在用的掩体，只检查它原来那一侧
    // 挡不住返回 null
    coverTest(p, T, keep = null) {
      const v = this._cv || (this._cv = new THREE.Vector3());
      const sees = (x, h, z) => this.hasLineOfSight(T, v.set(x, p.y + h, z));
      if (p.kind === 'crouch') return !sees(p.x, 1.12, p.z) && !sees(p.x, 0.6, p.z) && sees(p.x, 1.45, p.z) ? {} : null;
      if (sees(p.x, 1.6, p.z) || sees(p.x, 1.0, p.z)) return null;
      let fx = p.x - T.x, fz = p.z - T.z;
      const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
      const lean = Game.Config.bots.cover.lean;
      for (const s of keep ? [keep.side] : [1, -1]) {
        // 面朝敌人（-fx, -fz）时的右手方向是 (fz, -fx)
        const x = p.x + fz * s * lean, z = p.z - fx * s * lean;
        if (this.nav.standAt(x, z, p.y, RADIUS) === null || !sees(x, 1.45, z)) continue;
        return { peek: { x, z }, side: s };
      }
      return null;
    }

    // NPC 开枪：先看射线有没有被墙挡住，再看先打到哪个敌人——玩家（一个碰撞盒）或对方的 NPC（判定盒，#187）。
    // 自己人打不到：子弹从队友身上穿过去
    fireRay(origin, dir, bot) {
      bot.protect = 0;   // 开枪就结束出生保护（#97）
      bot.shotAt = this.clock;
      this.shots.set(bot, { pos: bot.pos.clone(), t: this.clock });
      const maxDist = 120;
      const gunCfg = bot.gun[bot.weapon], power = gunCfg.penetration ?? 1;
      // 墙和道具：打得穿的穿过去，停在打不穿的东西上（#102，ballistics.js）；人在哪个距离上，伤害就按飞到那里剩下的穿透力打折
      const shot = Game.Ballistics.trace(origin, dir, this.obstacles, power, maxDist);
      const wall = shot.stop;
      const wallDist = shot.stopDist;
      const mulAt = (d) => Game.Ballistics.powerAt(shot, power, d) / power;
      this.raycaster.set(origin, dir);
      this.raycaster.far = maxDist;

      // 小队对战里出生保护中的人（#191）子弹穿过去：不挡子弹，也不能给队友当肉盾
      const hitPlayer = this.player.team !== bot.team && !this.ghost(this.player) ? this.raycaster.ray.intersectBox(this.player.getBox(), new THREE.Vector3()) : null;
      let near = wallDist, other = null;
      if (this.player.alive && hitPlayer && origin.distanceTo(hitPlayer) < wallDist) near = origin.distanceTo(hitPlayer);
      const foes = this.aliveMeshes((b) => b.team !== bot.team && !this.ghost(b));
      if (foes.length) {
        const h = Game.Ballistics.preferHead(this.raycaster.intersectObjects(foes, false));   // 穿过头部判定盒就算头（#326）
        if (h && h.distance < near && h.object.userData.part) other = h;
      }
      let end;
      if (other) {
        end = other.point;
        const t = other.object.userData.bot, part = other.object.userData.part, gun = bot.gun[bot.weapon];
        const r = t.takeDamage(gun.damage[part] * Game.Config.bots.damageMul * mulAt(other.distance), {
          part, point: other.point.clone(), dir: dir.clone(), force: gun.knockback ?? 1, byBot: true, attacker: bot,
        });
        if (r && !r.killed) this.effects.bloodHit(other.point, dir);   // 打死时的喷血由被打的 NPC 自己触发
      } else if (this.player.alive && hitPlayer && origin.distanceTo(hitPlayer) < wallDist) {
        end = hitPlayer;
        // 玩家只有一个碰撞盒，按打中的高度分部位：顶上 0.25 米是头，下面 45% 是腿
        const rel = hitPlayer.y - this.player.position.y;
        const part = rel > this.player.height - 0.25 ? 'head' : rel < this.player.height * 0.45 ? 'leg' : 'body';
        const dmg = bot.gun[bot.weapon].damage[part] * Game.Config.bots.damageMul * mulAt(origin.distanceTo(hitPlayer));   // 隔着东西打中打折（#102）
        if (this.player.protect <= 0) bot.hitsOnPlayer++;
        this.player.takeDamage(dmg, bot.pos, { part, bot });   // bot：死了以后镜头转向他、卡片上写他（#162）
      } else {
        end = wall ? wall.point : origin.clone().addScaledVector(dir, maxDist);
      }

      if (end !== hitPlayer) this.bulletSounds(origin, end, !other && !!wall && end === wall.point);
      this.effects.tracer(origin, end);
      this.effects.muzzleFlash(origin);
      this.bulletPassed(origin, dir, origin.distanceTo(end), bot);
      // 对方的 NPC 听得见枪声（#187，对决和波次里没有对方的 NPC）
      for (const b of this.bots) if (b.alive && b.team !== bot.team) b.hear(bot.pos, bot);

      // 枪声：离得越远越小声，并根据方向分左右声道
      const dx = origin.x - this.player.position.x, dz = origin.z - this.player.position.z;
      const rel = yawTo(dx, dz) - this.player.yaw;
      this.audio.botShot(-Math.sin(rel), Math.hypot(dx, dz), bot.gun[bot.weapon].sound);
    }

    // NPC 子弹的声音（#264）：打在你附近的墙上 / 地上听得到"噗"，从你耳边擦过"咻"一声（打中你的不响，有中弹声）
    bulletSounds(origin, end, wallHit) {
      const S = Game.Config.audio.samples, P = this.player;
      if (!P.alive) return;
      const eye = _eye.set(P.position.x, P.position.y + P.eye, P.position.z);
      const pan = (p) => -Math.sin(yawTo(p.x - P.position.x, p.z - P.position.z) - P.yaw);
      if (wallHit) {
        const d = eye.distanceTo(end);
        if (d < S.impactHear) this.audio.impact(false, d, pan(end));
      }
      // 弹道上离眼睛最近的点：在起点和终点之间（子弹飞过了你身边），离开枪的人 3 米以上（不是自己队友贴脸开枪）
      const seg = _seg.subVectors(end, origin), len = seg.length();
      if (len < 3) return;
      const t = _toEye.subVectors(eye, origin).dot(seg) / (len * len);
      if (t <= 3 / len || t >= 1) return;
      const dist = _toEye.copy(origin).addScaledVector(seg, t).distanceTo(eye);
      if (dist < S.whizRadius) this.audio.whiz(pan(_toEye), 1 - dist / S.whizRadius);
    }

    // 离玩家的距离和左右（NPC 中弹、阵亡的声音用）
    earOf(pos) {
      const P = this.player, dx = pos.x - P.position.x, dz = pos.z - P.position.z;
      return { distance: Math.hypot(dx, dz), pan: -Math.sin(yawTo(dx, dz) - P.yaw) };
    }
    // NPC 中弹没死（#266）：按掉血分档、连发合并，到点时按那时的距离和方向放
    hurtSound(bot, frac) { this.audio.hurt(bot, frac, () => this.earOf(bot.pos)); }
    // NPC 阵亡（#264、#266）：重击 + 惨叫 + 倒地，按离玩家的距离和方向；这段时间里没放的中弹声作废
    deathSound(bot) {
      this.audio.cancelHurt(bot);
      this.audio.death(this.earOf(bot.pos));
    }

    // ---- 击杀和回合 ----
    // hit.byBot：被 NPC 的雷炸死（包括自己的），不算玩家的击杀
    // 玩家的击杀通知 onPlayerKill(hit)：hit 是最后一击（part 部位、explosion 是不是手雷），main.js 拿去算赏金
    // 小队对战（#187）：打死对方的人（玩家或 NPC）给那一队加一分，被自己的雷炸死不算；死了的 NPC 排队重生
    onBotKilled(bot, hit = {}) {
      this.shots.delete(bot);
      if (!hit.byBot && this.onPlayerKill) this.onPlayerKill(hit);
      // 准星下方的击杀图标（#162）；被 NPC 的雷炸死（包括自己的）是灰色手雷，不算你的。
      // 小队对战里别的 NPC 打死的不出图标（不是你打的，计分牌上看得到）
      const other = this.mode === 'squad' && hit.byBot && hit.attacker && hit.attacker !== bot;
      if (!other) this.hud.killMark(hit.byBot ? 'self' : hit.explosion ? 'frag' : hit.part === 'head' ? 'head' : 'body');
      if (this.mode === 'squad') {
        this.respawns.push({ team: bot.team, t: Game.Config.squad.respawnDelay, mem: bot.memory() });
        const killer = hit.attacker || (hit.byBot ? null : this.player);
        if (killer && killer.team !== bot.team) this.teamScored(killer.team);
      }
      if (this.mode === 'duel') this.memory = bot.memory();
      if (this.mode === 'duel' && hit.byBot) {
        this.phase = 'respawning';
        this.timer = Game.Config.duel.respawnDelay;
      } else if (this.mode === 'duel') {
        this.score.player++;
        this.updateHud();
        if (this.score.player >= this.winScore) {
          this.phase = 'over';
          if (this.onDuelEnd) this.onDuelEnd('win');
        } else {
          this.phase = 'respawning';
          this.timer = Game.Config.duel.respawnDelay;
        }
      }
      // 关卡（#397）：你打死的才算数，够定额就过关；这一批死光了由 update 出下一批
      if (this.mode === 'levels' && !hit.byBot && this.phase !== 'over') {
        this.score.player++;
        this.updateHud();
        if (this.score.player >= this.winScore) {
          this.phase = 'over';
          this.clearTime = this.clock;
          if (this.onDuelEnd) this.onDuelEnd('win');
        }
      }
      if (this.onChange) this.onChange();
    }

    // 玩家被击杀（由 main.js 调用）。返回 true 表示对决还没结束、玩家会重生
    // 小队对战（#187）：被敌人打死敌方加一分，被自己的雷炸死不加分（友军伤害关着，队友打不到你）
    onPlayerKilled() {
      // 玩家死了会换地方重生，NPC 关于他的记忆作废（#216；NPC 每条命是新对象，看 alive 就行，玩家一直是同一个对象）
      this.memory = null;
      this.shots.delete(this.player);
      // 玩家重生也避开杀他的 NPC 那一带（#216，和 NPC 对称，playerSpawn 用）
      const by = this.player.lastHit && this.player.lastHit.bot;
      this.playerMemory = by && by.alive && by.team !== this.player.team ? { foe: by, pos: by.pos.clone() } : null;
      for (const r of this.respawns) if (r.mem && r.mem.foe === this.player) r.mem = null;
      if (this.phase === 'over') return false;
      if (this.mode === 'squad') {
        const k = this.player.lastHit && this.player.lastHit.bot;
        if (k && k.team !== this.player.team) this.teamScored(k.team);
        return this.phase !== 'over';
      }
      // 关卡（#397）：阵亡重生，这一关已杀的数清零
      if (this.mode === 'levels') {
        this.score.bot++;
        this.score.player = 0;
        this.updateHud();
        return true;
      }
      if (this.mode !== 'duel') return false;
      this.score.bot++;
      this.updateHud();
      if (this.score.bot >= this.winScore) {
        this.phase = 'over';
        if (this.onDuelEnd) this.onDuelEnd('lose');
        return false;
      }
      return true;
    }

    // 玩家重生点：和 NPC 用同一套规则，避开对手看得见的点和近处，随机挑（#145）；小队对战里只在自家那头挑（#191）
    playerSpawn() {
      const foes = this.foesOf(this.player).map((f) => f.position);
      const avoid = foes.length ? foes : null;
      const mem = this.playerMemory && this.playerMemory.foe.alive ? this.playerMemory : null;   // 他后来死了就不用避（#216）
      return (this.lastPlayerSpawn = this.mode === 'squad'
        ? this.pickSquadSpawn(this.player.team, avoid, [], this.lastPlayerSpawn, mem)
        : this.pickSpawn(avoid, [], this.lastPlayerSpawn, mem));
    }

    updateHud() {
      if (this.mode === 'duel' || this.mode === 'squad') {
        this.hud.setScore(this.score.player, this.score.bot, this.winScore, this.mode === 'squad');
      } else if (this.mode === 'levels') {
        this.hud.setLevel(this.lvIndex + 1, this.score.player, this.winScore);
      } else {
        this.hud.setWave(this.wave, this.bots.filter((b) => b.alive).length, this.total);
      }
    }

    update(dt) {
      this.effects.update(dt);
      this.clock += dt;
      this.updateSteps(dt);
      if (!this.active) return;
      if (this.phase === 'over') {
        // 分出胜负后活着的 NPC 停下来，但最后一个死的还要倒完
        for (const b of this.bots) if (!b.alive) b.update(dt);
        this.updateFields(dt);   // 还立着的无敌光柱散掉，不然会定格在场上（#203）
        return;
      }

      for (const b of this.bots) {
        if (b.update(dt)) { b.dispose(); b.remove = true; }
      }
      if (this.bots.some((b) => b.remove)) {
        this.bots = this.bots.filter((b) => !b.remove);
      }

      if (this.mode === 'squad') {
        // 出生保护（#191）：走出自己的出生圈就结束；有人结束保护时刷新玩家能打到的物体（保护中的人子弹穿过去）
        const R = Game.Config.spawnProtect.squad.radius;
        const out = (a, h) => !!h && (Math.hypot(a.position.x - h.x, a.position.z - h.z) > R || Math.abs(a.position.y - (h.y || 0)) > 1.5);
        if (this.player.protect > 0 && out(this.player, this.player.spawn)) this.player.protect = 0;
        // 跳起来也结束（#191）：跳起来眼睛变高，能从出生点掩体顶上看出去。NPC 自己跳（#223，jumped）也一样
        if (this.player.protect > 0 && !this.player.onGround && this.player.velocity.y > 1) this.player.protect = 0;
        let ghosts = 0;
        for (const b of this.bots) {
          if (b.protect > 0 && b.alive && (out(b, b.home) || b.jumped)) b.protect = 0;
          if (this.ghost(b)) ghosts++;
        }
        if (ghosts !== this.ghosts) { this.ghosts = ghosts; if (this.onChange) this.onChange(); }
        this.updateFields(dt);
        // 等着重生的 NPC：倒计时到了在自己那一头避开敌人出生（#187）
        for (const r of this.respawns) {
          r.t -= dt;
          if (r.t > 0) continue;
          const avoid = this.foesOf({ team: r.team }).map((f) => f.position);
          this.spawnBot(levelStats(this.level), avoid.length ? avoid : null, [], r.team, r.mem);
        }
        this.respawns = this.respawns.filter((r) => r.t > 0);
        // 计分牌两侧：队友 / 敌人一人一格，活着亮点，阵亡显示重生倒计时
        const side = (team) => [
          ...this.bots.filter((b) => b.alive && b.team === team).map(() => 0),
          ...this.respawns.filter((r) => r.team === team).map((r) => r.t),
        ];
        this.hud.setSquad(side(this.player.team), side(1 - this.player.team));
        return;
      }
      if (this.mode === 'duel') {
        // 计分牌右侧的对手状态（#162）：手上的枪 / 重生倒计时
        const foe = this.bots.find((b) => b.alive);
        this.hud.setEnemy(foe ? foe.weapon : null, this.phase === 'respawning' ? this.timer : 0);
        if (this.phase === 'respawning') {
          this.timer -= dt;
          if (this.timer <= 0) {
            this.phase = 'fighting';
            this.spawnBot(levelStats(this.level), this.player.position, [], 1, this.memory);
          }
        }
        return;
      }

      // 关卡（#397）：这一批死光了，歇一下出下一批
      if (this.mode === 'levels') {
        if (this.phase === 'fighting' && !this.bots.some((b) => b.alive)) {
          this.phase = 'pause';
          this.timer = Game.Config.levels.batchPause;
        } else if (this.phase === 'pause') {
          this.timer -= dt;
          if (this.timer <= 0) { this.phase = 'fighting'; this.spawnBatch(); }
        }
        return;
      }

      // 波次模式
      if (this.phase === 'fighting') {
        const alive = this.bots.filter((b) => b.alive).length;
        this.updateHud();
        if (alive === 0) {
          this.phase = 'pause';
          this.timer = Game.Config.bots.wavePause;
          this.hud.waveClear(this.wave);
          if (this.onWaveCleared) this.onWaveCleared();
        }
      } else if (this.phase === 'pause') {
        this.timer -= dt;
        if (this.timer <= 0) this.nextWave();
      }
    }
  }

  // 护盾外壳（#162）：一个球按 spawnProtect.shell.size 压成椭球罩住人。着色器只画边缘（菲涅尔），中间透明，
  // 加一点往上走的横纹；叠加混合、不写深度，不挡后面的东西。几何体和材质共用一份，每个 NPC 拿材质的克隆（同一个着色器程序）
  let _shellGeo = null, _shellMat = null;
  function shellGeometry() { return _shellGeo || (_shellGeo = new THREE.SphereGeometry(1, 28, 18)); }
  function shellMaterial() {
    if (_shellMat) return _shellMat;
    const S = Game.Config.spawnProtect.shell;
    _shellMat = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(S.color) }, opacity: { value: S.opacity }, time: { value: 0 } },
      vertexShader: `
        varying vec3 vN; varying vec3 vV; varying float vY;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal); vV = -mv.xyz; vY = position.y;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 color; uniform float opacity; uniform float time;
        varying vec3 vN; varying vec3 vV; varying float vY;
        void main() {
          float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
          float band = 0.5 + 0.5 * sin(vY * 38.0 - time * 7.0);
          float a = opacity * (0.06 + f * (0.85 + 0.25 * band));
          gl_FragColor = vec4(color * (0.6 + f), a);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    return _shellMat;
  }
  // 出生点的地面标记（#348）：小队对战里每个出生点（两队的、中路的）地上一直有一圈虚线和一个盾牌，谁都看得到。
  // 负责人定：出生点不围成屋子（一出屋就没了保护，门外蹲一个准），改成开阔的，再让敌人知道这里随时可能冒出无敌的人。
  // 是界面标识不是模型：一张画布贴图，所有出生点共用一个几何体和材质
  class SpawnMarks {
    constructor(scene, spawns) {
      const S = Game.Config.spawnProtect.squad, M = S.mark;
      this.scene = scene;
      this.geo = new THREE.PlaneGeometry(M.size, M.size);
      this.geo.rotateX(-Math.PI / 2);
      this.mat = new THREE.MeshBasicMaterial({ map: SpawnMarks.texture(M.color, S.radius / (M.size / 2)), transparent: true, opacity: M.opacity, depthWrite: false, toneMapped: false });
      this.group = new THREE.Group();
      for (const s of spawns) {
        const m = new THREE.Mesh(this.geo, this.mat);
        m.position.set(s.x, (s.y || 0) + 0.035, s.z);   // 比屋里的水泥地（1.5 厘米）高一点
        m.renderOrder = 1;
        this.group.add(m);
      }
      scene.add(this.group);
    }

    // r：虚线圈的半径占贴片半边长的几成
    static texture(color, r) {
      const c = document.createElement('canvas');
      c.width = c.height = 512;
      const g = c.getContext('2d');
      g.translate(256, 256);
      g.lineCap = 'round'; g.lineJoin = 'round';
      const shield = new Path2D('M0 -62 L50 -44 V2 C50 36 28 58 0 70 C-28 58 -50 36 -50 2 V-44 Z');
      // 圈里淡淡一层底色，远处、斜着看也认得出是一块标记；线画粗（贴片 2.5 米，1 像素约半厘米）
      g.globalAlpha = 0.16; g.fillStyle = color;
      g.beginPath(); g.arc(0, 0, 256 * r - 12, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
      for (const [style, extra] of [['rgba(0, 0, 0, 0.55)', 10], [color, 0]]) {
        g.strokeStyle = style;
        g.lineWidth = 20 + extra;
        g.setLineDash([46, 34]);
        g.beginPath(); g.arc(0, 0, 256 * r - 16, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
        g.lineWidth = 14 + extra;
        g.stroke(shield);
      }
      g.globalAlpha = 0.35; g.fillStyle = color; g.fill(shield);
      g.globalAlpha = 1;
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = 8;   // 贴在地上、斜着看
      return tex;
    }

    dispose() {
      this.scene.remove(this.group);
      this.geo.dispose();
      this.mat.map.dispose();
      this.mat.dispose();
    }
  }

  // 无敌光柱（#203）：小队对战里出生点上立着的半透明圆柱（半径 spawnProtect.squad.radius），人在里面无敌，走出去就结束。
  // 筒壁：底部亮、往上淡，光环一圈圈往上升，竖纹慢慢转，轮廓边缘亮；顶上一道亮边按剩余时间往下降，亮边以上只剩淡淡一层（一眼看出还剩多久）。
  // 地面：一个圆盘，边上一圈亮线、里面一道扫描光转着、一圈圈波纹往外扩。都是叠加混合、不写深度、两面都画（玩家自己站在里面看的是内壁）。
  // 几何体共用；材质每根光柱各拿一份克隆（同一个着色器程序）
  let _fieldGeo = null, _fieldMat = null;
  function fieldAssets() {
    if (_fieldGeo) return { geo: _fieldGeo, mat: _fieldMat };
    const F = Game.Config.spawnProtect.squad.field;
    const wall = new THREE.CylinderGeometry(1, 1, 1, 64, 1, true);
    wall.translate(0, 0.5, 0);
    const floor = new THREE.CircleGeometry(1, 64);
    floor.rotateX(-Math.PI / 2);
    _fieldGeo = { wall, floor };
    const uniforms = () => ({ color: { value: new THREE.Color(F.color) }, opacity: { value: F.opacity }, time: { value: 0 }, left: { value: 1 }, fade: { value: 1 } });
    const common = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide };
    _fieldMat = {
      wall: new THREE.ShaderMaterial({
        ...common, uniforms: uniforms(),
        vertexShader: `
          varying vec3 vN; varying vec3 vV; varying float vY; varying float vU;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vN = normalize(normalMatrix * normal); vV = -mv.xyz; vY = position.y; vU = uv.x;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform vec3 color; uniform float opacity; uniform float time; uniform float left; uniform float fade;
          varying vec3 vN; varying vec3 vV; varying float vY; varying float vU;
          void main() {
            float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.5);
            float base = mix(0.42, 0.05, smoothstep(0.0, 1.0, vY));
            float foot = smoothstep(0.07, 0.0, vY);
            float rings = smoothstep(0.8, 1.0, 0.5 + 0.5 * sin((vY * 4.0 - time * 1.3) * 6.2832)) * 0.3 * (1.0 - 0.6 * vY);
            float streak = smoothstep(0.88, 1.0, 0.5 + 0.5 * sin(vU * 6.2832 * 18.0 + time * 0.9)) * 0.16;
            float a = base + foot * 0.6 + rings + streak + edge * 0.3;
            a *= vY > left ? 0.14 : 1.0;
            float lid = smoothstep(0.03, 0.0, abs(vY - left));
            a += lid * 0.9;
            gl_FragColor = vec4(color * (0.75 + lid + foot * 0.5), a * opacity * fade);
          }`,
      }),
      floor: new THREE.ShaderMaterial({
        ...common, uniforms: uniforms(),
        vertexShader: `
          varying vec2 vP;
          void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform vec3 color; uniform float opacity; uniform float time; uniform float left; uniform float fade;
          varying vec2 vP;
          void main() {
            float r = length(vP);
            float rim = smoothstep(0.86, 0.97, r) * smoothstep(1.0, 0.985, r);
            float sweep = pow(fract(atan(vP.y, vP.x) / 6.2832 - time * 0.45), 5.0) * 0.35 * r;
            float w = fract(time * 0.6);
            float wave = smoothstep(0.05, 0.0, abs(r - w)) * (1.0 - w) * 0.35;
            float a = 0.1 + rim * 0.8 + sweep + wave;
            gl_FragColor = vec4(color, a * opacity * fade * (0.45 + 0.55 * left));
          }`,
      }),
    };
    return { geo: _fieldGeo, mat: _fieldMat };
  }
  class SpawnField {
    constructor(scene, at) {
      const { geo, mat } = fieldAssets();
      const C = Game.Config.spawnProtect.squad;
      this.scene = scene;
      this.at = at;            // 立在哪个出生点上
      this.ending = false;     // 保护结束了，正在胀开散掉
      this.endT = 0;
      this.wall = new THREE.Mesh(geo.wall, mat.wall.clone());
      this.floor = new THREE.Mesh(geo.floor, mat.floor.clone());
      this.root = new THREE.Group();
      this.root.add(this.wall, this.floor);
      this.root.position.set(at.x, (at.y || 0) + 0.04, at.z);
      this.wall.scale.set(C.radius, C.field.height, C.radius);
      this.floor.scale.set(C.radius, 1, C.radius);
      this.wall.renderOrder = this.floor.renderOrder = 2;
      scene.add(this.root);
    }

    // left：保护还剩几成（1 → 0），0 = 结束了。返回 true 表示散完了、可以拿掉
    update(dt, left) {
      const C = Game.Config.spawnProtect.squad;
      if (left <= 0) this.ending = true;
      let fade = 1;
      if (this.ending) {
        this.endT += dt;
        const k = Math.min(1, this.endT / C.field.breakTime);
        const grow = C.radius * (1 + 0.45 * k);
        this.wall.scale.set(grow, C.field.height * (1 - 0.25 * k), grow);
        this.floor.scale.set(grow, 1, grow);
        fade = (1 - k) * (1 + 1.2 * (1 - k));   // 先亮一下再散
        if (k >= 1) return true;
      }
      for (const m of [this.wall, this.floor]) {
        const u = m.material.uniforms;
        u.time.value += dt;
        u.fade.value = fade;
        if (!this.ending) u.left.value = Math.min(1, left);
      }
      return false;
    }

    dispose() {
      this.scene.remove(this.root);
      this.wall.material.dispose();
      this.floor.material.dispose();
    }
  }

  // 队友头顶的标记（#187、#190）：绿色双箭头（朝下），隔着墙也看得见（不做深度测试），大小按屏幕算、不随距离变。
  // 是 UI 不是模型，用画布画一张小贴图，所有队友共用；每个队友一份材质（各自的不透明度，dispose 时释放）
  const _mk1 = new THREE.Vector3(), _mk2 = new THREE.Vector3();
  let _markerTex = null;
  function allyMarker() {
    const M = Game.Config.squad.marker;
    if (!_markerTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      g.lineJoin = 'miter'; g.lineCap = 'butt';
      for (const [w, col] of [[17, 'rgba(0, 0, 0, 0.9)'], [9, M.color]]) {   // 深色的边要粗、要实：晴天衬着天空靠它（#214）   // 先画深色的边，再画箭头
        g.lineWidth = w; g.strokeStyle = col;
        for (const y of [10, 30]) { g.beginPath(); g.moveTo(9, y); g.lineTo(32, y + 20); g.lineTo(55, y); g.stroke(); }
      }
      _markerTex = new THREE.CanvasTexture(c);
      _markerTex.encoding = THREE.sRGBEncoding;
    }
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: _markerTex, depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true }));
    s.scale.set(M.size, M.size, 1);
    s.renderOrder = 10;
    return s;
  }

  // 开局先把外壳的着色器编译好，第一次有 NPC 出生时不卡一下（main.js 调）
  function precompileShield(renderer, scene, camera) {
    const m = new THREE.Mesh(shellGeometry(), shellMaterial());
    m.position.copy(camera.position);
    m.position.z -= 3;
    const { geo, mat } = fieldAssets();   // 小队对战的无敌光柱（#203）
    m.add(new THREE.Mesh(geo.wall, mat.wall), new THREE.Mesh(geo.floor, mat.floor));
    scene.add(m);
    renderer.compile(scene, camera);
    scene.remove(m);
  }

  return { Manager, abilities, levelStats, precompileShield, SpawnField };
})();
