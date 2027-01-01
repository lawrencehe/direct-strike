// ============================================================
// 主程序：创建所有对象，管理模式切换，然后进入"游戏循环"
// 游戏循环每秒执行约 60 次：读取输入 → 更新逻辑 → 渲染画面
//
// 四种模式：
//   range  训练场：站在高台上打靶
//   duel   1v1 对决：和一个 NPC 互相击杀，先到 N 杀获胜
//   squad  小队对战（#187）：你 + NPC 队友 对 一队 NPC，哪队先到 N 杀获胜
//   waves  波次：一波波的敌人，看能撑到第几波
//   levels 关卡（#397）：敌人一批一批出，累计击杀到定额过关，阵亡重生、已杀的数清零
// ============================================================
// 界面流程（首页 → 简报 → 战斗 → 暂停 / 结算）在 ui.js，这里只负责开局、锁鼠标、全屏这些动作。
// ============================================================
// 打开网页只建首页（背景是静态图），不下载地图和模型（#85）。点"进入战斗"才下载这一局要的资源，
// 加载页显示进度和总大小；资源在本地缓存里且没有更新就不下载（js/assets.js）。都好了再创建渲染器和游戏对象（startGame）。
// 之后回首页背景换成实时 3D，再进战斗不用再等。
// 有问题时把原因显示在加载页上，并给一个"返回首页"，不要留一个什么都点不动的页面
Game.Main = (function () {
  const $ = (id) => document.getElementById(id);
  let shell = null;     // 首页就要用的对象 { input, audio, hud, ui }
  let game = null;      // startGame 的结果（也挂在 window.game 上）
  let loading = null;   // 正在下载、创建游戏的 Promise
  let mapId = null;     // 地图素材目录名（assets/maps/<mapId>/）
  let mapDirs = [];     // 这张地图要下载的素材目录：自己的加上另外借的（#340，world.js 的 assetDirs）

  function fail(err, text) {
    console.error(err);
    window.gameError = err.message;
    Game.UI.bootError(text || err.message);
    $('btn-boot-back').hidden = !shell;
  }

  // 打开网页：读清单和地图文件（几 KB），建首页
  async function boot() {
    await Game.Assets.init();
    const local = Game.DevLog.useLocalMap();   // 开发者模式里载入的本地地图（#115）
    const mapData = await Game.World.loadMapData(Game.Config.map);
    mapId = mapData.id || Game.Config.map;     // 地图素材目录按地图文件里的 id 找，本地地图也能用 yard 的模型
    mapDirs = Game.World.assetDirs(mapData, Game.Config.map);
    const input = new Game.Input($('game'));
    const audio = new Game.Audio();
    const hud = new Game.Hud();
    hud.input = input;            // 武器栏和底部提示要显示当前绑定的按键
    hud.audio = audio;            // 心跳、盾牌碎裂、胜负、波次的提示音（hudfx.js，#162）
    const ui = new Game.UI({ input, hud, audio, world: { mapName: (mapData.name || Game.Config.map) + (local ? '（本地文件）' : '') } });
    shell = { input, audio, hud, ui };
    ui.npcReady = true;
    ui.npcNote = '';
    ui.onDeploy = (m) => {
      enterFullscreen();   // 要在点击里同步发起，不能等下载完
      load(m).then((g) => g.deploy(m), () => {});
    };
    $('btn-boot-back').addEventListener('click', (e) => {
      e.preventDefault();
      exitFullscreen();
      ui.goHome();
    });
    Game.DevLog.attach({ input, hud, ui });   // 首页的设置里就能解锁开发者模式；进入战斗后再补上渲染器等
    ui.goHome();
    Main.ready = true;
  }

  // 下载这一局要的资源并创建游戏。mode 决定要不要 NPC 模型。返回 Promise<game>
  function load(mode) {
    if (game) return Promise.resolve(game);
    if (loading) return loading;
    const { ui } = shell;
    const C = Game.Config, A = Game.Assets;
    let failed = false;   // 出错后别的文件还会陆续报进度，不能把错误原因盖掉
    const bar = (frac, text) => {
      if (failed) return;
      $('boot-progress').style.width = `${Math.round(frac * 100)}%`;
      const el = $('loading');
      el.classList.remove('error');
      el.textContent = text;
    };
    const MB = (n) => (n / 1048576).toFixed(1);
    $('btn-boot-back').hidden = true;
    bar(0, '检查资源…');
    ui.show('boot');
    const npc = Game.UI.MODES[mode].npc;
    loading = (async () => {
      // 1. 下载：地图目录、开局天气、上次买的枪（出生的手枪、F 套餐的主武器，#90）、手臂、音效，对战模式再加一个随机的 NPC 形象。
      //    本地缓存里有的不算。别的枪和形象进了游戏再在后台下载（startGame 末尾）
      const npcModel = npc ? Game.Character.paths()[Math.floor(Math.random() * Game.Character.paths().length)] : null;
      const files = [
        `maps/${C.map}.json`, ...mapDirs.flatMap(A.under), ...Game.World.weatherDirs().flatMap(A.under),
        C.weapons.rifle.model, C.weapons.pistol.model, C.weapons.arms.model, ...A.under(C.audio.samples.dir), npcModel,
        mode === 'squad' ? C.squad.iff.model : null,   // 队友的识别灯（#190）
      ].filter(Boolean);
      const total = await A.prefetch(files, (got, all) => bar(0.85 * got / all, `下载资源 ${MB(got)} / ${MB(all)} MB`));
      // 2. 解码、创建场景（没有清单时下载也在这一步，进度按件数算）
      const head = total ? 0.85 : 0;
      const loads = [Game.World.loadMap(C.map), Game.GunModel.loadGun(C.weapons.rifle.model),
        Game.GunModel.loadGun(C.weapons.pistol.model), Game.GunModel.loadArms()];
      if (npc) loads.push(Game.Character.load(npcModel));
      if (mode === 'squad') loads.push(Game.Character.loadIff());
      let done = 0;
      const text = A.version ? '准备场景…' : '加载中…';
      bar(head, text);
      for (const p of loads) p.then(() => bar(head + (1 - head) * (++done / (loads.length + 1)), text), () => {});
      const [mapData] = await Promise.all(loads);
      game = startGame(mapData, shell);
      bar(1, text);
      document.body.classList.add('game-ready');   // 回首页时背景换成实时 3D
      return game;
    })();
    loading.catch((err) => {
      failed = true;
      loading = null;
      fail(err);
    });
    return loading;
  }

  const Main = { ready: false, load };
  boot().catch((err) => {
    // 浏览器不允许 file:// 页面读取地图文件
    fail(err, location.protocol === 'file:' ? '不能直接打开 index.html，请用 start.sh 启动' : err.message);
  });
  return Main;
})();

// 全屏要在点击里同步发起，被拒绝就照常窗口玩
function enterFullscreen() {
  const root = document.documentElement;
  if (Game.Config.view.fullscreen && !document.fullscreenElement && root.requestFullscreen) {
    root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }
}
function exitFullscreen() {
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

// shell：首页阶段已经建好的 { input, audio, hud, ui }
function startGame(mapData, { input, audio, hud, ui }) {
  const canvas = document.getElementById('game');

  // ---- 渲染器 ----
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;   // 电影式色调映射：高光不会死白，颜色更有层次
  // 曝光（画面整体亮度）跟着天气，见下面 world.onWeather
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.autoClear = false;  // 要分两次画（世界 + 枪模），手动清屏

  // ---- 世界场景 ----
  const scene = new THREE.Scene();
  const aspect = window.innerWidth / window.innerHeight;
  const camera = new THREE.PerspectiveCamera(Game.Config.view.fov, aspect, 0.05, 320);   // 视野可在设置里改
  scene.add(camera);

  // ---- 枪模场景 ----
  // 枪模单独画在最上层，这样贴着墙时枪不会"插进"墙里
  const weaponScene = new THREE.Scene();
  const weaponCamera = new THREE.PerspectiveCamera(Game.Config.view.weaponFov, aspect, 0.01, 10);
  weaponScene.add(weaponCamera);
  const weaponHemi = new THREE.HemisphereLight(0xdfefff, 0x5a5040, 0.8);
  weaponScene.add(weaponHemi);
  weaponScene.environment = Game.GunModel.environment();   // 让枪上的金属件有反光
  const weaponSun = new THREE.DirectionalLight(0xffe3c0, 0.9);
  weaponSun.position.set(-1, 2, 1);
  weaponScene.add(weaponSun);

  // ---- 游戏对象 ----
  const world = Game.World.build(scene, mapData);
  // 天气 / 时段（#77）：世界场景的天空、雾、灯光在 world.js 里换；曝光和枪模场景的灯在这里
  world.onWeather = (p) => {
    renderer.toneMappingExposure = p.exposure;
    weaponHemi.intensity = p.weaponHemi;
    weaponSun.color.setHex(p.weaponSun.color);
    weaponSun.intensity = p.weaponSun.intensity;
  };
  world.onWeather(Game.Config.weather.presets[world.weather]);
  const targets = Game.Targets.create(scene, world.targetLayout);
  ui.world = world;
  const effects = new Game.Effects(scene, world.colliders);
  effects.camera = camera;   // 血雾按距离放大（#116）
  const player = new Game.Player(camera, world.colliders, world.spawn);
  player.ladders = world.ladders || [];   // 爬梯子（#144）

  // 武器射线能打到的所有物体。内容随模式和 NPC 生死变化，所以用同一个数组原地更新
  const shootables = [];
  const grenades = new Game.Grenades({ scene, camera, world, targets, player, audio, hud, effects });
  const weapon = new Game.Weapon({ scene, camera, weaponCamera, player, audio, hud, effects, shootables, grenades });
  const bots = new Game.Bots.Manager({ scene, camera, world, player, audio, hud, effects });
  grenades.bots = bots;
  bots.grenades = grenades;
  weapon.onShot = () => {
    bots.hearPlayer(player.position);   // 枪声会暴露玩家的位置
    player.protect = 0;                 // 开枪就结束出生保护（#97）
  };
  weapon.onBullet = (origin, dir, len) => bots.bulletPassed(origin, dir, len, player);   // 弹道也会（#216）
  weapon.onThrow = () => {
    if (mode === 'squad') player.protect = 0;   // 小队对战里扔雷也结束出生保护（#191）
  };
  const economy = new Game.Economy({ scene, hud, audio, player, weapon, input, world, bots });
  // 赏金只看最后一击怎么打死的
  bots.onPlayerKill = (hit) => economy.award(hit.explosion ? 'frag' : hit.part === 'head' ? 'head' : 'body');

  let mode = null;
  let respawnTimer = 0;   // 对决、小队对战里玩家阵亡后的重生倒计时
  const BATTLE = ['duel', 'squad', 'waves', 'levels'];   // 有 NPC 的模式
  const RESPAWN = ['duel', 'squad', 'levels'];           // 阵亡后重生、按杀数分胜负的模式
  let slowmo = 0;         // 决胜一击的慢动作还剩几秒（真实时间，#162）

  function refreshShootables() {
    shootables.length = 0;
    shootables.push(...world.shootables);
    if (mode === 'range') targets.forEach((t) => shootables.push(...t.meshes));
    // 打不到队友（#187）；小队对战里出生保护中的敌人子弹穿过去（#191，保护结束时 bots 会再调一次）
    if (BATTLE.includes(mode)) shootables.push(...bots.aliveMeshes((b) => b.team !== player.team && !bots.ghost(b)));
  }
  bots.onChange = refreshShootables;

  // 波次模式：每清完一波回满血，子弹和投掷物至少补到开局数量、枪里换满（多买的不收走）
  bots.onWaveCleared = () => {
    player.health = Game.Config.player.maxHealth;
    hud.setHealth(player.health, Game.Config.player.maxHealth);
    weapon.refill(true);
  };

  // 当前对局的数据，暂停和结算界面用
  const matchInfo = () => ({
    score: bots.score, wave: hud.waveNum, alive: hud.waveAlive, total: hud.waveTotal,
    stats: hud.stats, accuracy: hud.accuracy(),
    // 关卡（#397）：第几关、定额、这条命杀了几个、阵亡几次、过关用时、有没有下一关
    level: mode === 'levels' ? { n: bots.lvIndex + 1, quota: bots.winScore, kills: bots.score.player, deaths: bots.score.bot, time: bots.clearTime,
      next: bots.lvIndex + 1 < Game.Config.levels.list.length } : null,
  });

  // 结算：先显示结算界面再解锁鼠标，这样 onLockChange 不会把它当成暂停
  function finish(kind) {
    ui.showResult(mode, kind, matchInfo());
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // 对决结束（#162）：决胜一击放慢动作，放完胜利 / 失败的徽章砸下来，再过一会儿进结算
  bots.onDuelEnd = (result) => {
    const F = Game.Config.eventFx;
    slowmo = F.slowmo.time;
    if (mode === 'levels') {
      // 过关（#397）：记进通关进度（存在浏览器里）
      const done = Game.Settings.get('levelsDone');
      if (!done.includes(bots.lvIndex)) Game.Settings.set('levelsDone', [...done, bots.lvIndex]);
      hud.bigMoment(result, 0, 0, F.slowmo.time, { text: '过关', en: 'LEVEL ' + String(bots.lvIndex + 1).padStart(2, '0') + ' CLEAR', sub: '<b>' + bots.winScore + '</b> / ' + bots.winScore });
    } else hud.bigMoment(result, bots.score.player, bots.score.bot, F.slowmo.time);
    const m = mode;
    setTimeout(() => {
      if (mode !== m || ui.screen === 'home') return;   // 这期间已经回首页或换了模式
      finish(result);
    }, (F.slowmo.time + F.resultDelay) * 1000);
  };

  // 死后对手卡片要的东西（#162）：谁杀的、怎么杀的、他手上的枪、还剩多少血、互相打中几次
  function deathInfo() {
    const h = player.lastHit || {};
    const bot = h.bot;
    if (!bot) return { self: true, name: '自己的手雷', cause: 'frag' };
    const gun = Game.Config.loadout[bot.weapon] && Game.Config.loadout[bot.weapon][bot.gunKeys[bot.weapon]];
    return {
      name: bot.model.label || '敌人', weapon: bot.weapon, gunName: gun ? gun.name : '',
      cause: h.explosion ? 'frag' : h.part === 'head' ? 'head' : 'body',
      hp: bot.health, maxHp: Game.Config.bots.health, dealt: bot.fromPlayer, taken: bot.hitsOnPlayer,
    };
  }

  // 摔伤（#329）：没有攻击者，不出受击方向，只刷新血条、枪一沉、哼一声
  player.onFall = (amount) => {
    hud.setHealth(player.health, Game.Config.player.maxHealth);
    weapon.onHurt(amount);
    audio.hurt('player', amount / Game.Config.player.maxHealth);
  };
  player.onDamage = (amount, fromPos) => {
    hud.setHealth(player.health, Game.Config.player.maxHealth);
    hud.showDamage(fromPos, amount);
    weapon.onHurt(amount);
    economy.onHurt();   // F 快捷菜单开着就关掉，数字键还给切枪（#90）
    if (player.health > 0) audio.hurt('player', amount / Game.Config.player.maxHealth);   // 按掉血分档、连发合并；致命的那一下只放击毙声（onDeath，#266）
  };

  // 阵亡：先让镜头倒下，再决定是重生（对决）还是结算（波次）
  player.onDeath = () => {
    audio.cancelHurt('player');
    audio.death();
    weapon.onPlayerDeath();   // 手里攥着拔了环的手雷：掉在脚下
    economy.onPlayerDeath();
    audio.setMuffle(true);   // 画面去色、声音变闷，镜头倒下后转向杀你的人，再出对手卡片（#162）
    const info = deathInfo();
    if (RESPAWN.includes(mode) && bots.onPlayerKilled()) {
      respawnTimer = Game.Config[mode].respawnDelay;
      hud.showDeath(info, respawnTimer);
      return;
    }
    hud.showDeath(info, null);
    if (RESPAWN.includes(mode)) return;   // 已分出胜负，由 onDuelEnd 处理
    const F = Game.Config.eventFx;
    setTimeout(() => {
      if (player.alive || ui.screen === 'home') return;  // 这期间已经开了新一局或回了首页
      finish('dead');
    }, (F.death.cardDelay + F.resultDelay) * 1000);
  };

  function respawnPlayer() {
    player.setSpawn(bots.playerSpawn());
    player.reset(bots.protectTime());
    weapon.respawn();
    economy.onRespawn();
    hud.setHealth(player.health, Game.Config.player.maxHealth);
    hud.clearDeath();
    audio.setMuffle(false);
  }

  function startMode(m) {
    mode = m;
    respawnTimer = 0;
    slowmo = 0;
    audio.setMuffle(false);
    player.setSpawn(m === 'range' ? world.rangeSpawn : world.spawns[0]);
    player.reset();
    weapon.unlimitedThrowables = m === 'range';   // 训练场投掷物和备弹不限量，方便练习
    weapon.unlimitedAmmo = m === 'range';
    weapon.reset();
    economy.start(m);
    grenades.clear();
    hud.resetStats();
    hud.setMode(m);
    hud.setHealth(player.health, Game.Config.player.maxHealth);
    targets.forEach((t) => t.setActive(m === 'range'));
    if (BATTLE.includes(m)) bots.start(m);
    else bots.stop();
    if (BATTLE.includes(m)) player.protect = player.protectMax = bots.protectTime();   // 小队对战的保护时间不一样（#191），bots.start 之后才知道模式
    refreshShootables();
  }

  // ---- 界面动作 ----
  // 全屏和锁鼠标都要在点击里同步发起，这些回调里不能 await
  // 全屏和锁鼠标都要在点击里同步发起，这些回调里不能 await（enterFullscreen 在文件开头）
  // 首页点"进入战斗"：全屏 → 开局 → 简报，简报里再点一下才锁鼠标
  // 第一次是下载完资源后由 Game.Main 调 deploy（全屏已经在点击时发起了）
  function deploy(m) {
    startMode(m);
    player.update(0, input);   // 镜头从首页背景移到出生点
    ui.showBrief(m);
  }
  ui.onDeploy = (m) => {
    enterFullscreen();
    deploy(m);
  };
  ui.onStart = () => { audio.init(); input.lock(false); };
  ui.onResume = () => { audio.init(); input.lock(Game.Config.view.fullscreen); };
  ui.onRestart = () => {
    audio.init();
    startMode(mode);
    input.lock(Game.Config.view.fullscreen);
  };
  // 结算里点"下一关"（#397）：同一张地图直接开；换地图要刷新页面（场景一个页面只建一次，#324），回首页、选好下一关，玩家再点一次"进入战斗"
  ui.onNextLevel = () => {
    const L = Game.Config.levels, i = bots.lvIndex + 1;
    if (!L.list[i]) return;
    Game.Settings.set('level', i);
    if (L.list[i].map !== Game.Config.map) {
      ui.onQuit();   // 先回首页：离开对局，刷新时不弹"确定离开吗"（#277）
      Game.Settings.set('map', L.list[i].map);
      location.reload();
      return;
    }
    audio.init();
    startMode('levels');
    input.lock(Game.Config.view.fullscreen);
  };
  // 首页背景：停在 config.ui.menuCamera 的镜头上（没锁鼠标时游戏循环不更新玩家，镜头会一直停在这）
  function menuShot() {
    const c = Game.Config.ui.menuCamera;
    camera.position.set(...c.pos);
    camera.lookAt(...c.lookAt);
  }

  // 回首页：退出全屏，场景换回训练场（没有 NPC），镜头切到首页背景
  ui.onQuit = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    exitFullscreen();
    startMode('range');
    menuShot();
    ui.goHome();
  };

  input.onLockChange = (locked) => {
    if (locked) { ui.show(null); return; }
    if (ui.screen) return;   // 结算、回首页这些是先切界面再解锁的，不用管
    if (bots.phase === 'over') finish(mode === 'levels' || bots.score.player > bots.score.bot ? 'win' : 'lose');   // 关卡只有过关一种结束（#397）
    else if (!player.alive && respawnTimer <= 0) finish('dead');
    else ui.showPause(mode, matchInfo());   // 对决里等重生时按 Esc 只是暂停
  };

  // 设置里改了视野、音量：立刻生效
  Game.Settings.onChange((k) => {
    if (k === 'fov') { camera.fov = Game.Config.view.fov; camera.updateProjectionMatrix(); }
    if (k === 'volume') audio.setVolume(Game.Config.audio.volume);
    if (k === 'weather') world.setWeather(Game.Settings.get('weather'));
  });

  window.addEventListener('resize', () => {
    const a = window.innerWidth / window.innerHeight;
    camera.aspect = weaponCamera.aspect = a;
    camera.updateProjectionMatrix();
    weaponCamera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---- 被击杀后的杀手位置（#162） ----
  const _v = new THREE.Vector3();
  // 世界坐标 → 屏幕像素（CSS 像素），在镜头后面返回 null
  function toScreen(x, y, z) {
    _v.set(x, y, z).project(camera);
    if (_v.z > 1) return null;
    return { x: (_v.x + 1) / 2 * window.innerWidth, y: (1 - _v.y) / 2 * window.innerHeight };
  }
  // 镜头转过去以后，他头上的菱形框跟着他
  function killerMark() {
    const bot = !player.alive && player.lastHit && player.lastHit.bot;
    if (bot) camera.updateMatrixWorld();   // 这一帧镜头刚转过，还没渲染
    const D = Game.Config.eventFx.death;
    const s = bot && bot.alive && player.deathTimer > D.lookDelay + D.lookTime * 0.5 ? toScreen(bot.pos.x, bot.pos.y + 2.1, bot.pos.z) : null;
    if (s && s.x > 0 && s.x < window.innerWidth && s.y > 0 && s.y < window.innerHeight) hud.setKillerMark(s.x, s.y);
    else hud.setKillerMark(null);
  }
  // 卡片头像截哪一块：他从头到膝盖，按画布的真实像素算；看不见就 null（卡片上留空）
  function killerRect() {
    const bot = player.lastHit && player.lastHit.bot;
    if (!bot || !bot.alive) return null;
    const top = toScreen(bot.pos.x, bot.pos.y + 1.95, bot.pos.z), low = toScreen(bot.pos.x, bot.pos.y + 0.55, bot.pos.z);
    if (!top || !low) return null;
    const k = renderer.domElement.width / window.innerWidth;
    const h = (low.y - top.y) * k;
    if (h < 8) return null;
    const w = h * 104 / 124, x = top.x * k - w / 2, y = top.y * k;
    const W = renderer.domElement.width, Hh = renderer.domElement.height;
    if (x < 0 || y < 0 || x + w > W || y + h > Hh) return null;
    return { x, y, w, h };
  }

  // ---- 游戏循环 ----
  const clock = new THREE.Clock();
  let time = 0;

  const dev = Game.DevLog;
  function frame() {
    const frameStart = performance.now();
    // 限制单帧最长 0.05 秒，防止切出窗口再回来时一下子"穿墙"
    const rawDt = clock.getDelta();
    const realDt = Math.min(rawDt, 0.05);
    // 决胜一击的慢动作（#162）：游戏时间变慢，界面动画、HUD 照常
    let dt = realDt;
    if (slowmo > 0 && input.locked) { slowmo -= realDt; dt = realDt * Game.Config.eventFx.slowmo.scale; }

    if (input.locked) {
      time += dt;
      player.extraColliders = bots.aliveBoxes();
      if (player.alive) {
        economy.update(dt);       // 要在 player、weapon 之前：购买菜单开着时鼠标移动是光标、左键和数字键是买东西
        player.update(dt, input);
        camera.updateMatrixWorld();
        weapon.update(dt, input);
      } else {
        player.updateDead(dt);
        input.consumeMouse();
        if (respawnTimer > 0) {
          respawnTimer -= dt;
          if (respawnTimer <= 0) respawnPlayer();
        }
      }
      if (mode === 'range') {
        for (const t of targets) t.update(dt, time);
        if (input.wasAction('resetStats')) hud.resetStats();
      }
      bots.update(dt);
      grenades.update(dt);   // 人死了手雷还在飞
    }
    world.update(dt);
    hud.showStats(input.isAction('scoreboard'));
    hud.update(realDt, player);
    killerMark();
    if (dev.on) dev.sample(rawDt, dt);   // 开发者模式：录这一帧（要在 endFrame 之前，读"刚按下"的键）
    input.endFrame();

    renderer.clear();
    renderer.render(scene, camera);
    if (hud.portraitWanted) hud.portrait(renderer.domElement, killerRect());   // 对手卡片的头像：刚画完这一帧就截（#162）
    // 首页和简报不画手里的枪
    if (player.alive && ui.screen !== 'home' && ui.screen !== 'brief') {
      renderer.clearDepth();
      renderer.render(weaponScene, weaponCamera);
    }
    if (dev.on) dev.afterRender(frameStart);   // 补上这一帧花的时间、拷一帧画面

    requestAnimationFrame(frame);
  }

  // 开发者模式（设置里输入密码打开）
  dev.attach({ renderer, input, player, weapon, hud, ui });

  // 先摆好场景（训练场）和首页背景的镜头
  startMode('range');
  player.update(0, input);
  menuShot();
  effects.precompile(renderer, camera);
  Game.Bots.precompileShield(renderer, scene, camera);   // NPC 出生保护的护盾外壳（#162）、小队对战的无敌光柱（#203）
  grenades.precompile(renderer, camera);
  frame();

  // NPC 形象每次出生随机挑（#90）：所有形象在后台下载，一个都没好之前不让进对战模式（对战模式进来的已经有一个了，这里马上就回来）；
  // 没下载完的不会被挑到（character.js 的 create）
  ui.npcReady = false;
  ui.npcNote = 'NPC 模型加载中…';
  Game.Character.loadIff();   // 识别灯很小，从别的模式进来的也在后台备好（#190）
  Promise.all(Game.Character.paths().map((p) => Game.Character.load(p))).then((oks) => {
    ui.setNpcReady(oks.some(Boolean));
    Game.Character.precompileHelmets(renderer, scene, camera);
  });

  // 枪在局内买（#90），NPC 每次出生随机拿一把主武器、一把手枪（#54）。上次买的那两把开局前已经下好了，别的在后台下载，
  // 不拖慢首次加载；没下载完的枪买不了（购买菜单里是灰的），NPC 也只从已经加载好的里挑（bots.js 的 pickGuns）
  for (const slot of ['rifle', 'pistol']) {
    for (const g of Object.values(Game.Config.loadout[slot])) Game.GunModel.loadGun(g.model).catch(() => {});
  }

  // 方便在浏览器控制台（F12）里调试，例如输入 game.player.position 查看位置
  window.game = { scene, camera, weaponScene, weaponCamera, renderer, world, targets, input, audio, hud, ui, player, weapon, grenades, effects, bots, economy, startMode, deploy };
  return window.game;
}
