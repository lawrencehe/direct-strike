// ============================================================
// 玩家：视角控制 + 移动 + 重力跳跃 + 碰撞 + 生命值
// 碰撞的具体做法见 physics.js
// ============================================================
Game.Player = class Player {
  constructor(camera, colliders, spawn) {
    this.camera = camera;
    this.colliders = colliders;
    this.extraColliders = [];               // 会动的障碍（NPC），由 main.js 每帧更新
    this.spawn = spawn.clone();

    this.position = spawn.clone();          // 脚底位置
    this.velocity = new THREE.Vector3();
    this.yaw = 0;                           // 左右转（绕 Y 轴）
    this.pitch = 0;                         // 上下看（绕 X 轴）
    this.recoilPitch = 0;                   // 后坐力造成的额外上抬
    this.lookScale = 1;                     // 鼠标灵敏度倍数、移动速度倍数：开镜时由 weapon.js 设（#110）
    this.speedScale = 1;
    this.onGround = false;
    this.ladders = [];                      // 地图里的梯子（world.ladders，main.js 给，#144）
    this.onLadder = false;                  // 这一帧挂在梯子上（weapon.js 看：散布按跑动、不能换弹和扔雷）
    this.ladder = null;                     // 挂着的是哪道梯子
    this.climbDir = 0;                      // 这一帧往上（1）还是往下（-1）爬
    this.ladderCool = 0;                    // 跳下梯子后这几秒不会又挂回去
    this.bobPhase = 0;
    this.lastLook = { x: 0, y: 0 };         // 本帧鼠标移动量，给枪模晃动用

    // 下蹲：crouching 是"想不想蹲"，crouchT 是实际蹲下去的程度（0 站 → 1 蹲），平滑过渡
    this.crouching = false;
    this.crouchT = 0;
    this.height = Game.Config.player.height;   // 当前碰撞盒高度（蹲下会变矮）
    this.eye = Game.Config.player.eyeHeight;   // 当前眼睛高度

    this.health = Game.Config.player.maxHealth;
    this.alive = true;
    this.protect = 0;
    this.team = 0;                 // 阵营（#187）：玩家是 0 队，敌方 NPC 是 1 队，小队对战里的队友 NPC 和玩家同队
    this.deathTimer = 0;
    this.onDamage = null;                   // (伤害, 攻击者位置, hit) => void
    // 中弹反应（#60，参数在 config.hitReaction）
    this.stun = 0;                          // 硬直剩余时间：不能走、不能开枪（weapon.js 看 stunned）
    this.stunCool = 0;                      // 这段时间内再中弹不会再硬直
    this.fallTop = 0;                       // 这次离地以来到过的最高处（脚底高度），落地时算摔了多高（#329）
    this.landSlow = 0;                      // 摔了以后腿软的剩余时间：走得慢、不能跳（#329）
    this.onFall = null;                     // (掉了多少血) => void，main.js 接：刷新血条、出声
    this.punchPitch = 0;                    // 镜头被打偏的量，慢慢回正
    this.punchRoll = 0;
    this.onDeath = null;

    this._box = new THREE.Box3();
    camera.rotation.order = 'YXZ';          // 先左右再上下，FPS 视角的标准顺序
  }

  // 后坐力：由武器调用
  addRecoil(pitch, yaw) {
    this.recoilPitch += pitch;
    this.yaw += yaw;
  }

  get stunned() { return this.stun > 0; }

  // hit.explosion：被手雷炸到（硬直按伤害算、不受免疫限制）
  // 出生保护期间（protect > 0，#97）不掉血、不硬直
  takeDamage(amount, fromPos, hit = {}) {
    if (!this.alive || this.protect > 0) return;
    this.health = Math.max(0, this.health - amount);
    this.lastHit = { from: fromPos, ...hit };   // 最后一下是谁、怎么打的（hit.bot / part / explosion）：死后镜头转向他、对手卡片（#162）
    this.hitReaction(amount, fromPos, hit);
    if (this.onDamage) this.onDamage(amount, fromPos, hit);
    if (this.health <= 0) {
      this.alive = false;
      this.deathTimer = 0;
      if (this.onDeath) this.onDeath();
    }
  }

  // 中弹反应：镜头往上抬、往远离攻击者的一侧歪；硬直一小会儿
  hitReaction(amount, fromPos, hit) {
    const c = Game.Config.hitReaction;
    const k = Math.max(amount, hit.explosion ? 0 : 25) / 100;
    let side = Math.random() < 0.5 ? 1 : -1;
    if (fromPos) {
      const rel = Math.atan2(-(fromPos.x - this.position.x), -(fromPos.z - this.position.z)) - this.yaw;
      if (Math.abs(Math.sin(rel)) > 0.15) side = Math.sin(rel) > 0 ? 1 : -1;   // 攻击者在左边 → 往右歪（roll 为正是往左歪）
    }
    this.punchPitch += c.punchPitch * k;
    this.punchRoll += -side * c.punchRoll * k;
    const s = hit.explosion ? Math.min(c.stunMax, amount * c.stunPerDamage) : c.stunBullet;
    if (hit.explosion || this.stunCool <= 0) {
      this.stun = Math.max(this.stun, s);
      this.stunCool = this.stun + c.stunImmune;
    }
  }

  horizontalSpeed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  update(dt, input) {
    const cfg = Game.Config.player;
    if (this.protect > 0) this.protect = Math.max(0, this.protect - dt);

    // ---- 1. 鼠标转视角 ----
    const look = input.consumeMouse();
    this.lastLook = look;
    const sens = Game.Config.view.mouseSensitivity * this.lookScale;   // lookScale：开镜时 weapon.js 调低（#110）
    this.yaw -= look.x * sens;
    this.pitch -= look.y * sens;
    const limit = Math.PI / 2 - 0.01;  // 不能抬头/低头超过 90 度
    this.pitch = Math.max(-limit, Math.min(limit, this.pitch));

    // 后坐力逐渐回正
    this.recoilPitch -= this.recoilPitch * Math.min(1, Game.Config.weapons.recoilRecover * dt);
    // 中弹：镜头回正，硬直倒计时
    const back = Math.min(1, Game.Config.hitReaction.punchRecover * dt);
    this.punchPitch -= this.punchPitch * back;
    this.punchRoll -= this.punchRoll * back;
    this.stun = Math.max(0, this.stun - dt);
    this.stunCool = Math.max(0, this.stunCool - dt);

    // ---- 2. 下蹲 ----
    // 按住就蹲；松开想站起来时，先确认头顶没东西挡着（蹲在集装箱底下不能直接站起来）
    if (input.isAction('crouch')) {
      this.crouching = true;
    } else if (this.crouching) {
      const { radius, height } = cfg;
      if (Game.Physics.isFree(this.position, radius, height, [this.colliders, this.extraColliders])) this.crouching = false;
    }
    const crouchStep = dt / cfg.crouchTime;
    this.crouchT = this.crouching ? Math.min(1, this.crouchT + crouchStep) : Math.max(0, this.crouchT - crouchStep);
    this.height = cfg.height + (cfg.crouchHeight - cfg.height) * this.crouchT;
    this.eye = cfg.eyeHeight + (cfg.crouchEyeHeight - cfg.eyeHeight) * this.crouchT;

    // ---- 3. 计算想要移动的方向 ----
    // 硬直时不能走（松开了一样，按加速度刹住），也不能跳
    let f = 0, s = 0;
    const stunned = this.stun > 0;
    if (!stunned) {
      if (input.isAction('forward')) f += 1;
      if (input.isAction('back')) f -= 1;
      if (input.isAction('right')) s += 1;
      if (input.isAction('left')) s -= 1;
    }

    // 根据朝向把"前/右"换算成世界坐标
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = -sin * f + cos * s;
    let wz = -cos * f - sin * s;
    const len = Math.hypot(wx, wz);
    if (len > 0) { wx /= len; wz /= len; }  // 斜着走不能比直走快

    // 按住慢走（#277）：比奔跑优先，两个一起按就是慢走；慢走没有脚步声（bots.js 的 updateSteps 看 slowWalk）
    this.slowWalk = input.isAction('walk');
    let speed = this.slowWalk ? cfg.slowWalkSpeed : input.isAction('sprint') ? cfg.sprintSpeed : cfg.walkSpeed;
    speed *= this.speedScale;   // 开镜时 weapon.js 调低（#110）
    this.landSlow = Math.max(0, this.landSlow - dt);
    if (this.landSlow > 0) speed *= Game.Config.fall.slowMul;   // 刚摔了一下（#329）
    if (this.crouchT > 0) speed = speed + (cfg.crouchSpeed - speed) * this.crouchT;

    // 当前速度以"加速度"为上限，逐渐逼近目标速度 → 有起步和刹车的惯性
    const accel = this.onGround ? cfg.groundAccel : cfg.airAccel;
    const dvx = wx * speed - this.velocity.x;
    const dvz = wz * speed - this.velocity.z;
    const dv = Math.hypot(dvx, dvz);
    const maxStep = accel * dt;
    if (dv <= maxStep) {
      this.velocity.x += dvx;
      this.velocity.z += dvz;
    } else {
      this.velocity.x += (dvx / dv) * maxStep;
      this.velocity.z += (dvz / dv) * maxStep;
    }

    // ---- 4. 跳跃和重力 ----
    if (this.onGround && !stunned && this.landSlow <= 0 && input.isAction('jump')) {
      this.velocity.y = cfg.jumpSpeed;
      this.onGround = false;
    }
    this.velocity.y -= cfg.gravity * dt;

    // ---- 4b. 梯子（#144）：挂在梯子上时没有重力，速度整个按梯子算，覆盖上面算的 ----
    this.climbLadder(dt, f, s, stunned, input);

    // ---- 5. 分轴移动 + 碰撞 ----
    if (this.moveAxis('x', this.velocity.x * dt)) this.velocity.x = 0;
    if (this.moveAxis('z', this.velocity.z * dt)) this.velocity.z = 0;
    this.onGround = false;
    if (this.moveAxis('y', this.velocity.y * dt)) {
      if (this.velocity.y < 0) this.onGround = true;  // 往下撞到东西 = 站在地上
      this.velocity.y = 0;
    }
    if (this.onLadder) this.onGround = this.onGround && this.climbDir <= 0;   // 梯子上不算站在地上（脚踩到地面才算）

    // 摔伤（#329）：离地后记着到过的最高处，落地时按落差掉血、腿软一下（config.fall）；挂在梯子上不算，出生保护中不算，摔不死
    if (this.onGround) {
      const dmg = Game.Physics.fallDamage(this.fallTop - this.position.y);
      if (dmg > 0 && this.protect <= 0) {
        this.health = Math.max(1, this.health - dmg);
        this.landSlow = Game.Config.fall.slowTime;
        this.punchPitch -= Game.Config.fall.dip;   // 镜头往下一沉
        if (this.onFall) this.onFall(dmg);
      }
      this.fallTop = this.position.y;
    } else this.fallTop = this.onLadder ? this.position.y : Math.max(this.fallTop, this.position.y);

    if (this.position.y < -20) this.respawn();  // 万一掉出地图

    // ---- 6. 摄像机跟随 ----
    const hs = this.horizontalSpeed();
    if (this.onGround && hs > 0.5) this.bobPhase += hs * dt * 2.2;
    const bob = this.onGround ? Math.sin(this.bobPhase) * cfg.headBob * Math.min(1, hs / cfg.walkSpeed) : 0;

    this.camera.position.set(this.position.x, this.position.y + this.eye + bob, this.position.z);
    this.camera.rotation.set(this.pitch + this.recoilPitch + this.punchPitch, this.yaw, this.punchRoll);
  }

  // 身体中心在哪道梯子的判定范围里（#144）：横向在梯子中线左右 halfWidth 内、离箱壁 reach 内、
  // 脚底在梯子底和"顶 - topMargin"之间。到顶了就不算，再往前走一步就上箱顶
  findLadder() {
    const L = Game.Config.ladder, p = this.position;
    for (const l of this.ladders) {
      const dx = p.x - l.x, dz = p.z - l.z;
      const d = dx * l.nx + dz * l.nz, t = dx * l.tx + dz * l.tz;
      if (Math.abs(t) < L.halfWidth && d > -0.05 && d < L.reach && p.y >= l.y0 - 0.05 && p.y < l.top - L.topMargin) return l;
    }
    return null;
  }

  // 爬梯子（#144），手感照 CS：
  //   想走的方向按视线算（含上下），朝着梯子（往箱壁里）走的那部分换成往上爬，再加上视线本身的上下分量：
  //   平视或看上方按 W 往上；往下看超过 45° 按 W 往下；S 反过来。A / D 沿梯子横着挪，挪出梯子宽度就掉下去。
  //   站在地上、想往下（S、往下看按 W）时就是正常走路，从梯子前面走开。
  //   空格向后跳下。爬到顶松手时把"朝箱壁"的速度留给身体，接着按 W 就迈上箱顶。
  climbLadder(dt, f, s, stunned, input) {
    const L = Game.Config.ladder;
    const was = this.onLadder ? this.ladder : null;
    this.ladderCool = Math.max(0, this.ladderCool - dt);
    const l = this.ladderCool > 0 ? null : this.findLadder();
    this.onLadder = false;
    this.climbDir = 0;
    if (!l) {
      // 刚从顶上爬出来（往上爬、到顶松手）：往箱顶那边送一下、往上托一点，迈上去
      if (was && this.position.y >= was.top - L.topMargin - 0.02 && this.lastClimb > 0) {
        this.velocity.x = -was.nx * L.climbSpeed * 0.8;
        this.velocity.z = -was.nz * L.climbSpeed * 0.8;
        this.velocity.y = Math.max(this.velocity.y, 2.2);
      }
      this.ladder = null;
      return;
    }
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), cp = Math.cos(this.pitch);
    let vx = -sin * cp * f + cos * s, vy = Math.sin(this.pitch) * f, vz = -cos * cp * f - sin * s;
    const vl = Math.hypot(vx, vy, vz);
    if (vl > 1) { vx /= vl; vy /= vl; vz /= vl; }
    const normal = vx * l.nx + vz * l.nz;                 // 离开箱壁的分量（朝梯子走是负的）
    const up = Math.max(-1, Math.min(1, vy - normal));    // CS 的算法：朝梯子走的分量换成往上
    if (this.onGround && up <= 0.01) { this.ladder = null; return; }   // 站在梯子脚下往下 / 往后：正常走路
    if (!stunned && input.isAction('jump')) {             // 向后跳下梯子
      this.velocity.set(l.nx * L.jumpOff, L.jumpUp, l.nz * L.jumpOff);
      this.ladderCool = L.regrab;
      this.ladder = null;
      return;
    }
    this.onLadder = true;
    this.ladder = l;
    const speed = L.climbSpeed * (1 + (L.crouchMul - 1) * this.crouchT);
    const lat = vx * l.tx + vz * l.tz;                    // 沿梯子横向
    // 身体往箱壁贴（离箱壁 radius + 2 厘米），到顶松手时才迈得上箱顶
    const d = (this.position.x - l.x) * l.nx + (this.position.z - l.z) * l.nz;
    const pull = Math.min(1.5, Math.max(0, d - Game.Config.player.radius - 0.02) / Math.max(dt, 1e-3));
    this.velocity.x = l.tx * lat * speed - l.nx * pull;
    this.velocity.z = l.tz * lat * speed - l.nz * pull;
    this.velocity.y = up * speed;
    this.climbDir = Math.abs(up) > 0.01 ? Math.sign(up) : 0;
    this.lastClimb = this.climbDir;
  }

  // 阵亡后：镜头慢慢倒向地面
  updateDead(dt) {
    this.deathTimer += dt;
    const p = Math.min(1, this.deathTimer / 0.8);
    const eye = this.eye;
    this.camera.position.y = this.position.y + eye - (eye - 0.3) * p * p;
    // 倒下后镜头转向杀你的人（#162）：看他胸口，歪头也回正一点。被自己的雷炸死就不转
    const D = Game.Config.eventFx.death;
    const bot = this.lastHit && this.lastHit.bot;
    const k = bot ? Math.min(1, Math.max(0, (this.deathTimer - D.lookDelay) / D.lookTime)) : 0;
    this.camera.rotation.z = 0.5 * p * (1 - 0.6 * k);
    if (k > 0) {
      const c = this.camera.position, t = bot.pos;
      const dx = t.x - c.x, dy = t.y + 1.2 - c.y, dz = t.z - c.z;
      const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
      const e = 1 - Math.pow(1 - k, 3);   // 先快后慢
      const r = this.camera.rotation;
      let dyaw = yaw - r.y;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      // 每帧往目标靠一段，越往后跟得越紧；转到了也一直跟着他（他还在走）
      const s = Math.min(1, dt * (2 + 10 * e));
      r.y += dyaw * s;
      r.x += (pitch - r.x) * s;
    }
  }

  moveAxis(axis, delta) {
    const { radius, stepHeight } = Game.Config.player;
    // 只有站在地上时才自动上台阶，空中撞到箱子边缘不会"吸"上去
    const step = axis !== 'y' && this.onGround ? stepHeight : 0;
    return Game.Physics.moveAxis(this.position, axis, delta, radius, this.height,
      [this.colliders, this.extraColliders], step);
  }

  // 碰撞盒 / 被 NPC 射击时的判定盒。蹲下时会变矮，所以蹲在沙袋后面真的能躲子弹
  getBox() {
    const r = Game.Config.player.radius;
    const p = this.position;
    this._box.min.set(p.x - r, p.y, p.z - r);
    this._box.max.set(p.x + r, p.y + this.height, p.z + r);
    return this._box;
  }

  // 换出生点：spot = { x, y?, z, yaw }
  setSpawn(spot) {
    this.spawn.set(spot.x, spot.y || 0, spot.z);
    this.spawnYaw = spot.yaw || 0;
  }

  respawn() {
    this.position.copy(this.spawn);
    this.velocity.set(0, 0, 0);
    this.yaw = this.spawnYaw || 0;
    this.pitch = this.recoilPitch = 0;
    this.punchPitch = this.punchRoll = this.stun = this.stunCool = 0;
    this.fallTop = this.position.y;
    this.landSlow = 0;
    this.crouching = false;
    this.crouchT = 0;
    this.height = Game.Config.player.height;
    this.eye = Game.Config.player.eyeHeight;
    this.onLadder = false;
    this.ladder = null;
    this.ladderCool = 0;
  }

  // 满血复活（开新一局，或者对决里被击杀后重生）。protect：出生保护几秒（小队对战另有一套，#191）
  reset(protect = Game.Config.spawnProtect.time) {
    this.respawn();
    this.health = Game.Config.player.maxHealth;
    this.alive = true;
    this.protect = this.protectMax = protect;   // 出生保护的剩余秒数和总时长（#97），开枪清零（main.js 的 weapon.onShot）
    this.deathTimer = 0;
    this.lastHit = null;
    this.camera.rotation.z = 0;
  }
};
