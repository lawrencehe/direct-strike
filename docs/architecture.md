# 代码架构

每个文件做什么见 `README.md` 的目录表，本文讲它们怎么拼在一起，以及改代码前要知道的坑。

## 回归工具（#379）

`tools/regress.sh` 读取共享配置，`tools/regress.mjs` 调用执行机并按本轮编号记录断点。`tools/run-tests.mjs` 报告每个脚本的完成状态，GitHub 分组由 `tools/gh/test-results.mjs` 按原任务清单核对附件。发布只认可本次完整回归结果。命令见[测试文档](testing.md)。

## 加载方式

- 没有构建步骤，也没有模块系统。`index.html` 按顺序加载 `vendor/` 和 `js/` 下的脚本，每个文件往全局 `Game` 上挂一个东西
  （`Game.Config`、`Game.Player`、`Game.Weapon`……）。**后加载的可以用先加载的，反过来不行**，新文件要插到正确位置。
- 顺序：`config → assets → settings → physics → nav → audio → input → textures → effects → truck → world → targets → ragdoll → character → player → gunmodel → grenades → weapon → bots → hud → hudfx → economy → ui → devlog → main`。
  `hudfx` 往 `Game.Hud.prototype` 上加计分牌和关键事件的方法（#162），所以紧跟 `hud`。
  `settings` 紧跟 `config`：它把玩家存在浏览器里的设置写回 `Game.Config`，后面的文件读到的就是玩家的值。
- **打开网页只建首页，点"进入战斗"才下载资源、创建游戏**（#85）。`main.js` 的 `Game.Main` 分两段：
  - `boot()`：`Assets.init()` 读资源清单，`DevLog.useLocalMap()` 看这个标签页有没有载入过本地地图（开发者模式，#115），`World.loadMapData` 只读地图文件（几 KB，首页显示地图名），建 `input / audio / hud / ui`
    （`ui.world` 先是只有 `mapName` 的占位），`DevLog.attach` 先给这几个（首页设置里就能解锁开发者），显示首页。首页背景是静态截图，
    首页这一段不下载任何模型。
  - `load(mode)`（点"进入战斗"，全屏已在点击里同步发起）：`Assets.prefetch` 把这一局要的文件读进内存——地图目录、开局天气目录、
    上次买的主武器和手枪（`Settings` 的 `rifle` / `pistol`）、手臂、音效，对战模式再加一个随机的 NPC 形象——加载页显示"下载资源 x / y MB"；然后照常 `World.loadMap`、`GunModel.loadGun / loadArms`、
    `Character.load` 解码，`startGame(mapData, shell)` 创建渲染器和其余对象，`body.game-ready` 让首页背景换成实时 3D，最后 `game.deploy(mode)` 开局进简报。
    之后再进战斗直接 `deploy`，不再下载。任何一步失败，原因显示在加载页上，下面有"返回首页"，再点进入战斗会重试。
  - 测试脚本用 `Game.Main.load(mode)` 直接建游戏（`tools/lib/game-page.mjs`）。
- **资源缓存**（`assets.js`，#85）：部署时 `tools/build-manifest.mjs` 生成 `assets/manifest.json`（`maps/`、`assets/{maps,models,weather,sound}/` 下每个文件的大小、内容哈希，整体一个版本号）。
  清单每次打开都问服务器；文件存在浏览器 Cache Storage，键是 `路径?v=哈希`，哈希没变不发请求，变了只重下那一个；
  本地版本号（localStorage）和清单不一样时删掉清单里已经没有的旧文件。读进内存后是 blob URL，
  three.js 的 `DefaultLoadingManager.setURLModifier` 把原路径换成它，所以加载器照常用原路径，只是先 `await Assets.ensure(path)`；普通 `fetch` 用 `Assets.url(path)`。
  **新加一种资源**：放进清单的目录里，加载前 `ensure`（或整目录 `prefetch(under(dir))`），要算进进入战斗的进度条就加到 `Game.Main.load` 的文件列表里。
  没有清单（本地 `start.sh`、`server/api.py --static`，控制台会有一条清单 404）时什么都不缓存，加载器直接走网络，改了素材刷新就能看到。
- 浏览器控制台里的 `window.game` 能拿到所有对象（`game.player`、`game.weapon`、`game.bots`……，手里的枪那一遍是 `game.weaponScene` / `game.weaponCamera`），调试和测试脚本都靠它。

## 装备的物料（局内买枪、NPC 随机）

- 可选项在 `config.js` 的 `loadout`（`rifle` / `pistol` / `npc` 三组，key 是存档名）。首页不选装备（#90）：枪在局内的购买区买，
  买到的那把记进 `Game.Settings` 的 `rifle` / `pistol`（"上次买的"），`settings.js` 把它写回 `Game.Config`：`weapons.rifle` / `weapons.pistol` = 默认数值 + 这把枪的覆盖项。
  所以其他代码照常读 `Game.Config.weapons.rifle`，不用知道是哪把。出生拿的手枪、F 套餐里的"主武器"、进入战斗时先下载的枪都是"上次买的"。
- 玩家有没有主武器是 `weapon.hasRifle`（#90）：`reset` / `respawn` 置 false 并掏手枪，`canEquip('rifle')` 跟着它，武器栏那一格 `none`。
  `economy.giveGun(slot, key)` 先 `Settings.set`，再 `weapon.giveGun(slot)` → `buildGun(slot, true)` 按新的 `Game.Config.weapons[slot]` 重建枪模和手臂（新枪枪里一个满弹匣、没备弹），再切过去。
- 模型按需下载：进入战斗只下载"上次买的"两把；别的枪在游戏创建后由 `main.js` 后台下载，不算进进度条，没下好之前购买菜单里是灰的（`GunModel.isGunLoaded`）。
- NPC 形象（#90）：每个 NPC 出生时 `Character.create` 从已经下载好的形象里随机挑一个（`character.js` 的 `ready`，每个形象自己量步幅 `gait`，存在 `SoldierModel.gait`）。
  进入对战模式时先下载随机的一个，其余在游戏创建后后台下载；一个都没下好时首页"进入战斗"不可点，全都失败退回方块小人。
- NPC 的枪和玩家用同一套 `loadout`：每个 NPC 出生时 `bots.Manager.pickGuns` 每格随机挑一把（#54），一定有主武器（只有手枪太弱，#90），
  数值用 `Settings.gunConfig(slot, key)`（默认数值 + 那把枪的覆盖项），存在 `bot.gun`，不读 `Game.Config.weapons`（那是玩家的）。
  `pickGuns` 只从已经下载好的里挑，都没好就用玩家上次买的（开局前一定下好了）。
  NPC 手上的 glb 枪模克隆自 `GunModel.loadedGun(path)`，网格材质共用，标 `userData.shared` 不释放；
  有低面数网格的枪（glb 里的 `lod` 节点，加载时摘出来）`loadedGun` 给的是它，不是第一人称那份（#238，`performance.md`）；
  右手 / 左手 IK 的目标直接用第一人称的握持点 `Weapon.VIEW[key].right.pos` / `left.pos`（左手往下挪 `GUARD_SHIFT` 托在护木下），
  枪的位置按"握把落在方块枪握把的同一点"摆，所以加新枪只要 `Weapon.VIEW` 写好，NPC 不用另调。glb 没下载好时退回方块步枪 / 默认手枪。
- 每把枪在画面里的摆法、手的握持位置在 `weapon.js` 末尾的 `Weapon.VIEW`，按 `loadout` 的 key 写。
- `loadout` 里写 `npc: false` 的枪 NPC 不拿（狙击枪，#110：NPC 没有开镜逻辑）；子弹价格可以按枪写 `bulletPrice`（`Economy.bulletPrice(cfg)`）。
- **狙击枪（#110）**：枪的配置里有 `scope`（开镜）和 `boltRack`（拉栓）就按栓动狙击枪处理，都在 `weapon.js`：
  - 开镜：右键（`keys.aim`）切换 `scopeWant`；`updateScope` 每帧判断能不能开（没在换弹 / 切枪 / 拉栓，`cooldown <= 0`），`scopeT` 0 → 1 过渡，不能开就立刻归零。
    `applyScope` 按 `scopeT` 改**世界镜头**的视野（`camera.fov`，枪模镜头不动）、`player.lookScale`（灵敏度 ÷ 放大倍数）、`player.speedScale`、HUD 的 `#scope` 镜框和准星。
    `currentSpread` 只有 `scopeT` 到 1 才用 `scope.spread`。死了、重生、换枪（`onPlayerDeath` / `equipNow` / `giveGun`）调 `unscope()` 立刻恢复视野——
    人死了 `weapon.update` 不再跑，不在这里恢复视野会一直停在放大的样子。设置里改视野照样生效（`applyScope` 每帧按 `view.fov` 算）。
  - 拉栓：`fireInterval` 就是拉栓时间，`fire` 后 `cooldown > 0` 期间按 `boltRack` 的四个进度点拉开 / 推回枪栓（`cycleRack`）、响 `rackBack` / `rackForward`；
    这期间 `updateScope` 认为不能开镜，于是开枪自动退镜、拉完自动回镜。栓动枪开枪时枪栓不随后坐跳。

## 对象关系

`main.js` 创建所有对象并把依赖通过构造参数传进去，对象之间不互相 new：

```
world（场景、碰撞盒、出生点）  targets（靶子）  input  audio  hud  effects（特效）
ui（界面流程，动作通过 onDeploy / onStart / onResume / onRestart / onQuit 回调交给 main.js）
player（摄像机、移动、生命）
grenades（飞出去的投掷物）  ← 需要 world / player / bots / effects
weapon（手里的武器：枪和投掷动作）  ← 开枪打 shootables，丢雷交给 grenades
bots.Manager（NPC 和对决 / 小队对战 / 波次规则）  ← 每个 NPC = bots.js 的大脑 + character.js 的身体
```

- 状态变化用回调通知 `main.js`：`player.onDamage / onDeath`、`bots.onChange / onWaveCleared / onDuelEnd`、`input.onLockChange`。
- `shootables` 是开枪射线能打到的网格数组，`main.js` 按模式和 NPC 生死原地更新（`refreshShootables`）。
  **坑**：模型道具（集装箱、沙袋墙、油桶、弹药箱、轮胎、卡车、平台）进 `shootables` 的不是模型本身，是看不见的代理方块 / 圆柱（`world.js` 的 `proxyMat`），
  比模型规整，表面和模型差着几厘米到几十厘米。要在"打中的地方"画东西，先顺着 `userData.visual`（建地图时指向这个物体的模型）对模型补一次射线，见下面的"打中墙和道具"（#259）。
- **关卡**（`levels`，#397，参数在 `config.levels`）：`Manager.startLevel()` 按 `levels.list[levels.current]` 定下定额（`winScore`）、每批几人、对手等级（这一局不变），`spawnBatch()` 用对决的挑点规则（离玩家远、玩家看不见）出一批，离定额不够一批只出差的那几个。
  `score.player` 是这条命杀了几个（只算玩家打死的，NPC 自己的雷炸死的不算），`score.bot` 是阵亡几次。一批死光后 `phase` 变 `pause`，`batchPause` 秒后出下一批；玩家阵亡 `onPlayerKilled` 返回 true（重生）、`score.player` 清零；
  够定额时 `phase = 'over'`、记 `clearTime`，走对决的 `onDuelEnd('win')`（慢动作 → 徽章 → 结算），`main.js` 在这里把关卡记进 `levelsDone`。**坑**：关卡里 `score.bot`（阵亡次数）可以比 `score.player` 大，"分出胜负后解锁鼠标"不能再按两个数比大小判输赢（`onLockChange`）。
  经济、出生保护和对决一样。测试 `tools/tests/levels.mjs`。
- 五种模式（range / duel / squad / waves / levels）由 `main.js` 的 `startMode` 切换。游戏创建后回首页，背后是 `range`（没有 NPC），镜头停在 `config.ui.menuCamera`。
- 界面流程（首页 → 简报 → 战斗 → 暂停 / 结算）见 `ui.md`。

## 游戏循环

`main.js` 的 `frame()` 每帧：

1. `dt` 最长限制 0.05 秒（切出窗口回来不会穿墙）。决胜一击的慢动作（#162）期间玩法用的 `dt` 乘 `eventFx.slowmo.scale`，`hud` 照常用真实时间。
2. 指针锁定时才更新玩法：`economy → player → weapon → targets → bots → grenades`。玩家死了只更新倒地镜头和重生倒计时。
   `economy` 必须在 `player` 和 `weapon` 前面：购买菜单开着时它先拿走数字键（买东西，不切枪）；B 菜单还拿走鼠标移动（移光标，不转视角）、左键（点卡片，不开枪）和滚轮，见 #81、#90。
   它判断在不在购买区用的是上一帧的位置，差一帧没关系。
3. 不管锁没锁都更新 `world`（云、动画）和 `hud`，然后 `input.endFrame()` 清掉本帧的"刚按下"。
4. 渲染两次：先画世界场景，清深度，再画枪模场景（首页和简报不画枪模）。
   死后对手卡片要头像时（`hud.portraitWanted`），画完世界场景马上从画布上截杀你的人那一块（`main.js` 的 `killerRect`）：WebGL 画布在同一帧里画完就截才拿得到像素，不用开 `preserveDrawingBuffer`（#162）。
5. 开发者模式打开时：`endFrame` 之前 `DevLog.sample(rawDt, dt)` 录这一帧（要读"刚按下"），渲染之后 `DevLog.afterRender` 补上这一帧的 CPU 时间、拷一帧画面。
   关着时只多一个判断。见 `devmode.md`。

测试脚本会绕开 `requestAnimationFrame`，自己按固定步长调用这些 `update`，见 `testing.md`。

## 两套场景

- **世界场景**：地图、NPC、特效、投掷物，用 `camera`。
  地图的 PBR 贴图、环境光 HDRI 和道具模型（地图文件的 `models`）在 `World.loadMap` 里随地图文件一起下载完，`World.build` 再同步建场景（#50）。
  有模型的物体用模型显示，碰撞和子弹判定用看不见的同尺寸方块（`addProxy`），细节见 `maps.md` 的"道具模型"。
  HDRI 只挂在 build 时场景里已有的地图材质上（`envMap`），后加进来的 NPC、特效不受影响。
- **天气 / 时段**（#77）：天空、雾、半球光、平行光、曝光、环境光、地面湿度、水洼都按 `config.weather.presets` 的预设设，
  `world.setWeather(key)` 当场改这些对象（不重建场景），曝光和枪模场景的灯由 `main.js` 的 `world.onWeather` 回调改。
  - 晴天用程序画的天空球、云和太阳（`textures.js`），走色调映射；其他天气的天空球换成 `assets/weather/<目录>/sky.webp`，
    这张图已经调好色，材质 `toneMapped: false`，所见即所得，程序画的云和太阳整组藏起来。
  - 环境光：晴天用地图的 `environment` HDRI；阴雨傍晚用天空贴图本身（`env: 'sky'`）。原 HDRI 的地平线有一圈亮光，
    雨天光滑的水洼映出来是一块块白斑，换成调过色的天空后反射和看到的天一致，也省了 1.2 MB。
  - 湿地面：沥青、土、水泥、水泥地块、碎块的粗糙度和颜色按 `wet` 插值（`weather.wetGround`），原值在 build 时记下，切回晴天能还原。
    水洼的粗糙度、不透明度、反光按 `weather.puddle`；`extraPuddles` 是固定种子撒在场地里的水洼，按最多的预设一次建好，用几个显示几个。
  - 素材按需下载：开局只下当前天气的（`loadMap` 里和地图素材一起），切到别的天气时再下，按目录缓存；下载失败退回程序画的天空和地图的 HDRI。
    下载期间又换了别的天气，前一次下完也不会覆盖。
  - 雨天的水洼只有天空反射，映不出周围的集装箱和人（平面实时反射太费，留到第 2 步再看真机帧率）。
- **枪模场景**：手里的枪、手、手雷，用 `weaponCamera`（单独的 FOV 和近平面），画在最上层，贴墙时枪不会插进墙里。
  它有自己的半球光、太阳和环境贴图，和世界场景的光照无关。

## 各系统要点

- **碰撞**（`physics.js`）：只有轴对齐方块。玩家和 NPC 都是"分轴移动 + 自动上台阶"，台阶上限 `player.stepHeight`。
- **子弹穿透**（#102，`ballistics.js`，数值在 `config.penetration` 和各枪的 `penetration`）：挡人（`colliders`）、挡子弹（`shootables`）是两套，子弹只看后者。
  玩家（`weapon.fire`）和 NPC（`Manager.fireRay`）开枪都走 `Ballistics.trace`：射线和所有物体的交点从近到远过一遍，打到人（判定盒、靶子）就停；
  **打中人时头优先**（#326，`Ballistics.preferHead`，玩家和 NPC 的子弹都用）：判定盒是挂在骨头上的方块，NPC 举枪、跑动时上身前倾，躯干和手臂的盒子会挡在头的盒子前面一截（从背后看最明显，特种兵站着有三成）。
  所以不是"碰到的第一个盒子算数"：同一条射线只要还穿过同一个人的头部判定盒，就按爆头算，弹着点也取头上那一点。头部判定盒的大小没有因此变大，背面、蹲着时头露得少，本来就难打一些。
  打到东西按 `enter + 厚度 × perMeter` 扣穿透力，扣得起就穿过去，扣不起就停。打中人时伤害 × 剩下的穿透力 / 枪的穿透力（`mul`；NPC 那边人和墙分开算，用 `powerAt(距离)`）。
  **厚度**：从入口沿射线往前一个物体直径，再反着对这一个物体打一条射线，碰到的第一个面就是出口——代理方块（`proxyMat`）只有正面，正着打碰不到背面；双面的网反着打碰到同一个面，厚度 0。
  非凸的东西（轮胎圆环）这样量会把中间的空当也算进去，偏厚，反正都是打不穿的 solid。
  **分类**：`userData.pen`（`world.js` 的 `register(mesh, { pen })`，或按材质 `penOf`：木头 `wood`、油桶漆 `barrel`）；地面 `ground`；镂空材质（铁丝网、伪装网）自动 `net`；其余 `solid`，只有擦边几厘米能过。地图里的碰撞方块（`proxy`、模型的 `colliders`）可以直接写 `"pen"`：薄但不该被打穿的东西写 `plate`（进去的代价是无穷大；哨所正门 0.1 米厚的铁门，#346）。
  看不见的代理方块没有材质，加新道具要打得穿就得登记 `pen`（油桶的圆柱代理就是这样）。弹药箱堆用木头材质画兜底方块，但负责人定按实心算，写了 `pen: 'solid'`。
  打穿的东西入口、出口都调 `weapon.addDecal`（出口用反向射线那个交点，弹孔、尘土落在背面）；NPC 的子弹没有弹孔，和以前一样。
  NPC 的视线（`hasLineOfSight`）和手雷的遮挡**没改**：打得穿的油桶、铁丝网照样挡 NPC 视线、挡爆炸。
- **爬梯子**（#144，`player.js` 的 `climbLadder`，参数在 `config.ladder`）：梯子不是碰撞盒，是 `world.ladders` 里的判定范围（梯子中线左右 `halfWidth`、离箱壁 `reach` 内、脚底在底和"顶 - `topMargin`"之间），身体中心进了范围就挂上，没有重力。
  手感照 CS（Source 引擎的算法）：想走的方向按视线算（含上下），朝箱壁走的那部分换成往上，再加上视线本身的上下分量，所以平视按 W 往上、往下看超过 45° 按 W 往下、S 反过来；
  横向分量照走，挪出梯子宽度就掉下去。站在地上往下 / 往后就是正常走路。爬的时候身体往箱壁贴（离箱壁半径 + 2 厘米）。
  **到顶的坑**：判定到"顶 - topMargin"为止，到顶松手后人在箱沿外面、脚刚高过箱顶，要是只靠空中加速度（`airAccel`）往前，常常还没挪到箱顶上就掉回梯子上。
  所以往上爬到顶松手的那一帧往箱顶那边送一下（0.8 倍爬速）、往上托一点（2.2 m/s），接着按 W 就站上箱顶。空格向后跳下，之后 `regrab` 秒内不会又挂回去。
  `player.onLadder` 给 `weapon.js`：散布按跑动算（不算空中），不能换弹（挂上时正在换的停下）、不能拔环扔雷。
- **射击**（`weapon.js`）：射线检测，按命中网格的部位（头/身体/腿）算伤害；散布、后坐力、换弹都在这里。
  换弹（#1）：打空且后坐做完（`cooldown <= 0`）自动开始，不用再扣扳机；切枪 `cancelReload`（子弹数不变），切回空枪、掏好后自动再换。
  动作是 `Weapon.RELOAD` 里按换弹进度写的时间段（侧倾抬枪 → 左手抓弹匣 → 抽出 → 左手出画面拿新弹匣 → 插回拍实 → 回位，
  空枪最后多一段拉机柄 / 套筒上膛），`Weapon.reloadPose(p, empty)` 换算成枪身倾斜、弹匣、左手、机柄的量；
  音效按 `cues` 到点才响，被打断就不响（不要用 `audio` 提前排好）。
  空枪和非空枪**总时长一样**（都是 `reloadTime`），空枪把前面几段压缩，腾出拉机柄那段：NPC 用同一个 `reloadTime`，给空枪加时间就不对等了。
  上膛时右手没有真的去拉机柄，只有机柄和枪身在动（手臂 IK 只能握在固定点上，#21）。
  投掷物的动作也在这里：`throwState` 为 `null → 'hold'（拔了环、攥着握片，引信不走）→ 'swing'（出手动画）`，
  出手瞬间握片弹开（"叮"一声），`grenades.throw` 带**满的** `fuse` 飞出去，飞出去的雷隐藏拉环和握片（`gunmodel.js` 里握片叫 `spoon`）。
  手上不会炸；人被打死时手一松，雷掉在脚下，从这时开始算满的引信。攥着雷不能切武器，只能丢出去，没有"把环插回去"。
  没有"捏雷"（先松握片再丢让它空爆，#22）。闪光、烟雾同样两道保险。
- **出生点和出生保护**（#97、#145）：出生点看对方**现在的位置**挑（`bots.Manager.pickSpawn(avoid, used, last)`），不固定挑最远的（那样对方蹲着不动就知道人从哪出来，#145）：
  安全的点 = 对方看不见（`spawnSeen`：从对方眼睛往出生点的头、胸打射线，只算掩体不算烟，不管对方朝向）且离对方至少 `config.spawnPick.minDist` 米，
  在安全的点里按距离加权随机挑（`distPower`），不连着两次同一个点（每队记一个 `lastSpawn[team]`，玩家 `lastPlayerSpawn`）；没有安全的点就挑看不见的点里最远的，再没有就挑最远的。
  `avoid` 也可以是一组位置：所有人都看不见、离每个人都够远才算安全。小队对战不走这套，见下面的 `pickSquadSpawn`。
  被碰撞盒占住的点（`isFree`，人周围 0.6 米）永远不会被挑，**新加的出生点离掩体至少留 0.6 米**，否则它就白加了（map-check 只查能不能走到，查不出来）。
  对决开局玩家在 `spawns[0]`、NPC 按上面的规则挑；玩家重生 `playerSpawn()` 避开活着的 NPC（NPC 也死了就随便挑），NPC 重生避开玩家；
  波次每个 NPC 都按这个规则挑，已经占了的点先不挑，一轮占满一半的点就再轮一遍，位置随机错开 1 米内（`isFree` 检查不卡进掩体）。
  **小队对战另有一套**（#191，负责人定的规则见 `decisions.md`）：`pickSquadSpawn(team, avoid, used, last)` 只在自家那头（`sideOf(team)`，`|z| > squad.sideZ`）挑，
  哪队在哪头（HOME）由 `startSquad()` 开局时随机定 `homeSide`（+1 南 / -1 北，`squad.homeSide` 可固定成南 / 北），这一局内不变，`reset()` 清零；玩家开局点用 `homeStart(side)`：南边是 `spawns[0]`，北边是和它南北对称的点（货场 S4）。
  `homeSide` 为 0（对决、波次）时 `sideOf` 按 `spawns[0]` 在哪头算，所以 `main.js` 开局先把玩家放到 `spawns[0]`，小队对战再由 `startSquad()` 挪到自家那头（#255）。
  去掉被敌人看得见、离最近的敌人不到 `squad.spawnNear` 米、站着队友（或这一批已经占了）的点，剩下的**完全随机**（不按距离加权），不连着两次同一个点；
  自家都不安全再用同样的规则在中路（`|z| ≤ sideZ`）挑；还不行就在自家 + 中路里挑敌人看不见的里最远的。**敌方那头的点永远不挑**。
  开局队友站在玩家身边（`spotNear`），敌人用 `pickSquadSpawn` 在对面那头挑。每队人数 `squadSize()` = `min(squad.size, 自家出生点数 − 1)`，首页的"2v2"标签也按它（`Game.UI.squadSize`）。
  出生保护：`player.protect` / `bot.protect` 是剩余秒数，`bots.protectTime()` 按模式给（对决、波次 `spawnProtect.time`，小队对战 `spawnProtect.squad.time`），
  玩家 `reset(秒数)` 时设（`protectMax` 记总时长，盾牌的倒计时环用），NPC 构造时设，各自 `update` 里扣。
  小队对战里还有三条（#191）：走出无敌范围（出生点周围 `spawnProtect.squad.radius` 米；NPC 的中心是 `bot.home`——这条命实际出生时站的位置，开局错开过的按错开后的算，#202；玩家是 `player.spawn`）就清零，在 `Manager.update` 的小队分支里查；
  扔雷也清零（玩家 `weapon.onThrow`，NPC `startThrow`）；玩家跳起来（离地、往上的速度超过 1）、NPC 自己跳（`bot.jumped`，#223）也清零，同样在小队分支里查（跳起来眼睛能越过出生点的砖墙）；保护中的人是"幽灵"（`Manager.ghost(a)`）——
  身体半透明（`model.setGhost(opacity)`，只改这个 NPC 自己克隆的材质 `flashMats`，枪的材质是共用的不动），子弹穿过去（玩家的 `shootables` 里没有它，`fireRay` 跳过它，挡不了队友的子弹），
  NPC 不把它当目标（`foesOf(a, true)` 去掉幽灵，`currentFoe` 也不再盯着）。幽灵的个数变了 `Manager` 调 `onChange` 刷新 `shootables`。
  无敌范围画成出生点上的一根光柱（#203，`bots.js` 的 `SpawnField`，参数 `spawnProtect.squad.field`）：`Manager.updateFields` 给每个幽灵（玩家和 NPC）在它的中心立一根、不跟人走，
  筒壁和地面圆盘各一个着色器（叠加混合、两面都画，玩家站在里面看的是内壁），`left` 是剩余时间的比例（顶上的亮边按它往下降），保护一结束胀开散掉再从场景拿掉；
  `reset()` 时全清。分出胜负后（`phase === 'over'`）`Manager.update` 提前返回，但仍要调 `updateFields` 让还立着的散掉，否则会定格在场上、人走开很久还在。小队对战里 NPC 不罩护盾外壳（`updateShell` 跳过），对决、波次没有光柱。着色器和外壳一起在 `precompileShield` 里预编译。
  期间 `takeDamage` 直接返回（NPC 返回 `null`，和"打尸体"一样没有命中反应）；自己开枪清零（玩家在 `main.js` 的 `weapon.onShot`，NPC 在 `fireRay`），
  投掷物不算（落地时保护早就过了）。NPC 身上罩护盾外壳（#162，`bot.updateShell`，`syncModel` 里调）：一个椭球网格（`spawnProtect.shell.size`），
  着色器只画边缘（菲涅尔）加一点往上走的横纹，叠加混合、不写深度，不挡射线（不在 `hitMeshes` 里）；保护结束后 `breakTime` 秒胀开散掉再从场景拿掉，
  散的过程中被打死也照样散完（死了的分支也调 `updateShell`）。几何体和材质共用一份，每个 NPC 克隆材质（同一个着色器程序），开局 `Bots.precompileShield` 先编译，第一次出生不卡。
  玩家看到的是 HUD 的 `#spawn-protect`（屏幕边缘泛蓝）和血条旁的盾牌（`#shield`，hudfx.js），训练场不显示。游戏循环只在锁住鼠标时走，所以简报界面不扣保护时间。
- **经济**（`economy.js`，#1）：对决和波次花钱；训练场 `economy.free`，一切免费、不显示钱、不给赏金（#90）。`bots.onPlayerKill(hit)` 报告玩家的击杀，`main.js` 按最后一击换算成赏金类型交给 `economy.award`：
  `hit.explosion` → 手雷，`hit.part === 'head'` → 爆头，其余 → 普通（手枪、步枪不区分）；NPC 被自己的雷炸死（`hit.byBot`）不给钱。
  钱有上限 `economy.maxMoney`（存款上限，#7），满了再杀不涨。钱跟着整局走，死了不清零；开新一局回到 `startMoney`，
  重生时 `economy.onRespawn` 把不足 `startMoney` 的补上（#7）。出生只有手枪、死了掉主武器，所以 `startMoney` 必须 ≥ 最贵的主武器（`gunPrices`），
  负责人定的"出生后一定买得起主武器"（#90）；`Economy` 构造时检查，不够在控制台报错。
  子弹（#7）：每把枪 `gun.ammo`（枪里）+ `gun.reserve`（备弹），换弹从备弹里扣、备弹不够一个弹匣就全装上；没备弹 `startReload` 直接不换，
  打空不再自动换弹，扣扳机响 `audio.empty()`。训练场 `weapon.unlimitedAmmo` 备弹无限（HUD 显示 ∞）。
  买子弹进备弹（`weapon.addAmmo`），上限 `weapons.maxMags` 个弹匣按发数算（`ammoRoom`）。
  NPC 也有 `ammo` / `reserve`，开局和玩家一样，没有经济买不了；两把都空了 `outOfAmmo()`，交战时背离玩家跑开（#7）。
  购买区是这条命的出生点 `player.spawn` 周围 `economy.radius` 米（对决里每次重生的点不一样，环跟着走），地上的环一开始就放进场景、不用时透明度 0（避免中途编译材质）。
  半径所有模式都是 `economy.buyRadius`，和小队对战的无敌范围（`spawnProtect.squad.radius`，更小）是两回事：出了光柱还能买（#203）。环里地上绕着出生点喷几个购物车标识
  （`economy.buyMark`，`Economy.cartTexture` 用画布画的贴图，图形和 HUD 的购物车一样，透明度跟着环）。队友的圈不能买。
  **固定购买区**（#345）：地图的 `buy` 实体（`world.buys`）。只有小队对战用：`Economy.ownZones()` 挑出本队那一头的（`z * bots.sideOf(队) > squad.sideZ`，和出生点同一条规则），
  `inZone` = 在出生点的圈里**或**在本队任一个固定购买区里（都按高度差 1.5 米以内算，楼上楼下分开）；后面的菜单、购物车图标不分是哪一种。
  每个固定购买区一圈细环 + 一个购物车（各一个材质，站在里面的那个亮），开局就在场景里，不是本队的 `visible = false`。`Economy` 为此多拿了 `world` 和 `bots`。
  **弹药不足的提示**（#345）：`Economy.ammoHint()` 每帧看手上那把枪的 `reserve` 和 `ammo`，交给 `hud.setAmmoHint('none' | 'low' | null)`；放在经济里是因为"刚走出购买区"只有它知道。
  商品：枪（`loadout` 的 key，`Economy.GUN_SLOT` 查是哪一格）、子弹（`rifle` / `pistol`）、投掷物；没有主武器时主武器子弹买不了（`hasGunFor`）。
  购买菜单（#81、#90）：`economy.menu` 是 `'classic'`（B）/ `'quick'`（F）/ `null`，界面由 `hud.setBuyMenu(view)` 画，每张卡带 `data-buy`（商品或 `pack0`…）。
  两个菜单都先读后吃数字键（槽位键默认就是数字键）。**F 只吃数字键**，鼠标、开火、滚轮都留给武器和视角（纯键盘，#90）；玩家中弹 `economy.onHurt` 关掉 F。
  B 不解锁鼠标（解锁会触发暂停）：`economy.menuInput` 把鼠标移动量加到 `economy.cursor` 上，`hud.buyCursor(x, y)` 移光标、比卡片的位置（菜单重画后量一次）返回悬停的卡；
  同时吃掉槽位键、上一把、滚轮，开火键连"按住"也放掉。走出购买区、阵亡、再按同一个键都会关。
  Smart Buy 是 `economy.smartPlan(items)`：只算不买，返回要买的每一件和每一样的状态（F 上的"已有 / 要买 / 钱不够"和总价都用它），按了再 `buyPlan` 照着买。
  套餐里的 `primary`（主武器）：有就跳过，没有买"上次买的"那把；计划里买到主武器之后，后面的主武器子弹按新枪算，`buyPlan` 先给枪再加子弹（新枪会重置子弹）。
  关 B 菜单时 `saveCustom` 把这次买过的那几样记成"上次"套餐（买过主武器记成 `primary`，换手枪不记；`localStorage` 的 `ds.buy.custom.v1`）。
  投掷物数量：`weapon.refill(false)` 回到开局数量（重生、新一局，多买的随人一起没了），`refill(true)` 不收走多买的（波次之间）。
- **投掷物**（`grenades.js`）：方块反弹物理、爆炸伤害、`simulate` 用同样的物理预演落点（NPC 挑丢法用）、闪光按距离和朝向致盲、烟团挡 NPC 视线（`blocksSight`），飞行轨迹是 `Trail` 类。
  - 引信出手就开始算，飞在空中到时间也炸（`grenades.js` 每帧扣 `fuse`）。手雷 2 秒（#5）：平抛十几米约 1 秒落地，3 秒时雷还要在地上躺 2 秒，对方早跑开了；
    NPC 高抛 20 米飞将近 2 秒，2 秒正好落地前后炸（CS 约 1.6 秒）。NPC 的预演直接读 `grenades.frag.fuse`，改时长不用动 AI。
  - 掩体（`exposure`，#5）：从爆点朝头（身高 −0.12）、胸（身高 ×0.6）、腿（0.3 米）各打一条视线，伤害 × 露出比例，距离取最近的露出部位，玩家和 NPC 一样。
    全挡住不掉血，只露头掉 1/3。原来只看爆点到眼睛一条线，躲在墙角后就一点不掉血。闪光弹致盲仍只看眼睛一条线（#25）。
  - 雷不撞丢雷者自己（`collisionBoxes(owner)`），飞行和预演都一样：NPC 出手点离身体中心只有 0.38 米，不排除的话某些朝向雷会卡在自己手上。
- **NPC**：`bots.js` 是状态机 AI（巡逻 → 发现 → 交火），`character.js` 负责模型、动画、持枪姿势、判定盒和死亡；
  死亡时 `character.die(hit)` 创建 `ragdoll.js` 的布娃娃。
- **摔伤**（#329，`config.fall`，`Game.Physics.fallDamage`）：玩家和 NPC 各记一个 `fallTop`——离地以来脚底到过的最高处，落地时按 `fallTop − 落地高度` 算：`safeHeight`（2.5 米）以内不掉血，超过了掉 `baseDamage + 每米 perMeter`、封顶 `maxDamage`，
  并且 `landSlow` 秒内走得慢（`slowMul`）、玩家不能跳、镜头往下一沉；最少剩 1 点血，摔不死（所以不用管击杀归谁）。挂在梯子上、NPC 爬梯子时 `fallTop` 跟着脚底走，不算摔；出生保护中不掉。
  2.5 米是照着"中央平台 1.4 + 一跳 1.05 = 2.45 不掉、集装箱顶 2.6 掉"定的。**把人直接挪到别处的代码（测试里的 `place`、出生）要同时把 `fallTop` 设成新的高度**，不然落地时按旧的高度算一次摔伤；`spawnBot`、`player.respawn` 已经设了。
- **攻守地图**（#329，地图文件写了 `assault` 的，现在是哨所；参数在 `config.bots.assault`）：只在小队对战里起作用，`Manager.roleOf(team)` 按"这一队的 HOME 是不是 `assault.defender` 那一头"给 `'defend'` / `'attack'`，NPC 出生时记在 `bot.role`；哪队在哪头本来就是每局随机，所以玩家是攻是守也随机。
  - **守方**：没有"楼里有敌人"的线索时不出去找人——`engage()` 转到 `guard()`，挑一个守位（`pickPost`：`role: guard` 的巡逻点里队友没占的；有楼外的线索就在离线索最近的 `postNear` 个里挑），巡逻分支带着走过去站住，朝楼外张望（有线索多看线索那边），守 `postTime` 秒换一个。
    `startSearch(pos)` 里 `pos` 在 `assault.hold` 之外就改成 `takePost(pos)`（听到楼外枪声、被楼外的人打、丢了视线都走这里），在楼里照常去搜；交战中目标在楼外就不往前追（`fwd = 0`）。楼被占了、从中路重生的守方照样往守位走，路上碰见人就打，等于从外面往回打。
  - **攻方**：照常 `engage()`（听枪声、看队友、记忆、推算出生点——推算出来的就是楼里的出生点）；要去的地方在 `hold` 里、自己还在外面时，`startSearch` 先把这条命选定的入口当绕路点（`pickEntry`：`role: entry` 的点按权重随机，近的多、要爬的少、队友选了的少），到了再进去。
    入口在高处（外楼梯的平台、豁口的墙头）时 `reachedSpot` 要真的站上去才算到，不然在底下看见那个点就算到了、不会去爬。
    **穿走廊**（#333）：选入口时顺便 `pickLane(bot, entry)`——地图里 `role: approach` 的点按 `lane` 分组，一组是一条走廊；只取"比自己离入口更近"的点（在走廊中段出生的不回头），离入口远的先走；穿走廊的总路程不超过直接去的 `laneDetour` 倍、再按 `laneUse` 的机会才走，结果记在 `bot.lane`。
    `startSearch` 的绕路点先是 `lane[0]`，搜索分支里到一个去掉一个、换下一个，走完才去入口（一直是 `flanking`）。走廊路点要走进 1 米内才算到（`onLanePoint`）：平常"2 米内 / 5 米内看得见"的判断隔着墙、从缺口看一眼就算到了，等于没进走廊。
  - **队友不跟人**：`leaderOf()` 在攻守地图上返回 null，队友按自己的角色打；开局队友各占一个自家的出生点（`startSquad`），玩家也在自家的点里随机挑。
  - **出生点带高度和备用**（`world.js` 的 `points`）：`spawns[i]` 是 `{ id, x, y, z, yaw, backup }`，二楼的点 `y = 3`。`isFree`、`spawnSeen`、"有队友站着"都按这个高度算（楼上楼下同一个平面位置不算占了），NPC 出生后把 `pos.y` 设上去。
    `pickSquadSpawn` 分三档挑：自家的点 → 自家的备用点 → 中路的点；`squadSize` 的上限按两头里正式的点（不算备用）少的那头 − 1。
- **阵营和小队对战**（#187，参数在 `config.squad`）：玩家 `player.team = 0`，每个 NPC 有 `bot.team`。对决、波次里 NPC 都是 1 队；小队对战里还有和玩家同队的队友 NPC。
  - **NPC 打谁**：`Manager.foesOf(a)` 是 a 对方队里活着的玩家和 NPC。`perceive` 在看得见的敌人里挑最近的当 `bot.foe`，正在打的那个距离打 `targetStick` 折（别的近很多才换，不来回甩），换目标也要重新反应一下；
    开枪、追击、推算位置、丢雷、枪口抬高都对着 `foe`（`currentFoe()`：盯着的死了就换最近的）。NPC 有和玩家同名的 `position / velocity / height / horizontalSpeed() / getBox()`，眼睛位置用 `Manager.eyeOf`，
    所以 AI 不用分目标是玩家还是 NPC。`seesPlayer` 这个名字沿用下来，意思是"看得见目标"。对决和波次里敌人只有玩家，行为和以前一样。
  - **子弹**：`fireRay` 先用 `Ballistics.trace` 算墙（打得穿的穿过去，停在打不穿的上，#102），再看先打到谁——玩家（一个碰撞盒，按高度分部位）或对方 NPC 的判定盒（`aliveMeshes(keep)`，按判定盒的部位算伤害，`hit.attacker` 是开枪的 NPC），伤害按飞到那里剩下的穿透力打折。同队的穿过去。
  - **隔墙扫射**（#102，`tryWallbang`，参数 `bots.wallbang`，概率 `wallbangChance` 随战术）：交战中刚看不见目标（`perceive` 里"丢失视线、不是自己躲掩体"那一支），推算他在哪（`guessPlayer(lead)`，胸口偏下），
    用同一个 `trace` 从眼睛打过去：中间隔着东西、全打得穿、剩下 `minPower` 以上，就进 `bot.wallbang`，站着朝那一点点射 `time` 秒（`shoot` 瞄 `wallbang.pos`，散布乘 `spreadMul`），完了 `endWallbang` 去搜。
    瞄的是推算的位置，对方挪开就打空；又看见了、听到新动静（`startSearch`）就停。打不穿（集装箱、沙袋……）的照旧直接去搜。
    玩家的 `shootables` 里不放队友的判定盒（`refreshShootables`），所以玩家打不到队友。NPC 开枪时对方的 NPC 听得见（`hear(pos, src)`），玩家开枪只有敌方 NPC 听得见。
  - **手雷**：`grenades.explodeFrag` 跳过 `bots.friendly(丢雷的人, 被炸的人)` 为真的（小队对战、`friendlyFire` 关着、同队、不是自己），自己的雷照样炸自己；对决和波次照旧（波次里 NPC 的雷还会炸到别的 NPC）。闪光不分敌我。
  - **被打的反应**：`takeDamage` 看 `hit.attacker`（没写时 `byBot` 以外都算玩家），是敌人就警觉、转头去找他，自己人的雷不算。
  - **计分和重生**：`score.player / score.bot` 在小队对战里是我方 / 敌方的杀数。打死对方的人给那一队加一分（`teamScored`），被自己的雷炸死不加；玩家被敌人打死敌方加一分。
    先到 `duel.winScore` 的一队赢，走和对决一样的 `onDuelEnd`（慢动作、徽章、结算）。死了的 NPC 进 `respawns` 排队，`squad.respawnDelay` 秒后在自己那一头重生；玩家的重生在 `main.js`（和对决同一套）。
  - **队友**：巡逻时离玩家超过 `followFar` 就跑过去，到 `followNear` 以内停下，在玩家附近的巡逻点之间走动（`nextNavPoint` 的 toward 给玩家位置）；看到敌人照常交火。玩家死了就自己巡逻。
  - **没有目标时去哪**（#216，`Bot.engage`，参数在 `config.bots.situation` / `memory`）：NPC 不闲逛（`Manager.hunts()`），出生时、搜完没找到、刚打死人时（状态回到 `patrol` 的下一帧）都重新判断一次，从新到旧：
    1. `heardShot`：`shotMemory` 秒内听得到的敌人枪声。`Manager.shots` 记每个人最近一次开枪，NPC 阵亡期间的也算；
    2. `watchMates`：看得见的队友刚开过枪，顺着他枪口的方向推测。**队友之间不通话**（负责人定），不读队友的 `foe` / `lastSeen`；
    3. 上一条命的记忆：`Bot.memory()` 在阵亡时记 `{ foe, pos, diedAt }`，对决存 `Manager.memory`，小队对战跟着 `respawns` 那一项，重生时传给 `spawnBot`。按 `recallChance`（战术）决定记不记得；
       那个敌人后来死过就作废（`onPlayerKilled` 清掉，NPC 看 `alive`）；
    4. `guessSpawn`：按出生规则推算敌人从哪个点出来（`guessing`），一个个查，最近查过的先不去。
    判断完走的还是 `search` 状态，离得远（`runDist`）时跑过去。只用真人能知道的信息，不读敌人的实时位置。`intelOf` 是 `lastSeen` 属于谁，推算出来的是 `null`，不会留给下一条命。
    我方队友跟着玩家，不自己跑去找人；子弹打光的不去；波次玩家不重生，第 4 条不用，没有线索就巡逻。测巡逻、搜索本身的测试要先关 `situation.on`。
  - **进攻路线**（#216，参数在 `config.bots.memory`、`nav.dangerRadius / dangerCost`）：不从队友死的地方再强攻一次。每个 NPC 自己记危险点 `bot.dangers`：上次死的地方、**亲眼看到**的队友尸体（`spotBodies`，感知时查，`dangerTime` 秒后忘掉）。
    - 每次 `startSearch` 都用 `flankPoint` 看要不要先绕到别的角度：避开危险点的方向（`flankAngle`）和看得见的、正在开枪的队友的方向（`mateAngle`，从另一侧夹击），绕路点要在目标看不见的地方；
      途中看到新尸体就 `replan`，又听到差不多的位置（`keepFlank`）就接着走原来的绕路点，不来回改主意。
    - 寻路 `findPath(…, avoid)`：危险点周围走起来更贵，拉直时也不抄近路穿过去；没有别的路照样走。
    - 弹道：`weapon.onBullet` 和 NPC 的 `fireRay` 都调 `bulletPassed`，子弹从 `bulletNear` 米内擦过的敌方 NPC 知道是从哪打来的，比听枪声准，也不受听力范围限制。
  - **记忆也管挑出生点**（#216）：`pickSpawn` / `pickSquadSpawn` 的 `mem`，离记忆里的敌人不到 `memory.spawnAvoid` 米、或从那里看得见的点（`remembered`）先不挑，这条不看 `recallChance`；
    小队对战里自家的点都避不开就去中路，中路也不行才退回原来的规则，敌方那头照旧永远不去。货场每头三个点挨得近，蹲在任何一个上基本都会让 NPC 从中路出生。
    玩家重生是对称的：`playerMemory` 记阵亡时杀他的 NPC 在哪，`playerSpawn` 先避开那一带，那个 NPC 后来死了就不用避。
  - **脚步声**（#216，`Manager.updateSteps`，参数在 `config.footstep`）：按走过的距离一步步响（`stride`），速度决定传多远（`radius`）；蹲着走、空中、梯子上没有。声音是合成的（`audio.step`）。
    NPC 听敌人的脚步走 `hearStep` → `hear`：范围乘 `stepHear`（察觉），方位误差是枪声的 `errorMul` 倍，至少隔 `botInterval` 秒判断一次。三种对战模式都有，保护中的人（小队对战）不暴露。
  - **敌我识别**（#190，参数在 `config.squad.iff` / `marker`）：不靠服装（以后卖皮肤、服装能混穿，`decisions.md`），队友身上挂识别灯、头顶有箭头，敌人什么都没有。
    识别灯是一个小 glb（`assets/models/gear/iff-light.glb`，里面 `strobe` 爆闪灯、`stick` 荧光棒两个物体），`Character.create(guns, { iff: true })` 时由 `SoldierModel.addIff` 按 `iff.mounts` 挂到骨骼上
    （背 `Spine2`、头盔后 `Head`、两肩 `LeftShoulder / RightShoulder`），跟着骨骼动，换什么形象都在。**要在模型刚建好、还站直的时候挂**：`mounts` 的位置是"站直时离骨骼多远"，换算成骨骼自己的坐标（抵消 Mixamo 骨骼的 0.01 缩放）。
    灯很小，远处靠光晕：每盏灯一个 Sprite（正常混合——叠加发光在天空、浅色墙前面会发白，#214；做深度测试，被墙和身体挡住就看不见，不透视），`updateIff` 每帧挪到灯的位置、往镜头挪 `glow.lift`，背对镜头的缩没，远处不小于 `glow.minScreen`；
    发光材质和光晕不参与色调映射（`toneMapped: false`），晴天也是纯色。网格、材质所有队友共用（`userData.shared`，NPC 释放时不动）。方块小人没有灯。灯没下载好时队友没有灯、箭头一直全亮。
    头顶的绿色双箭头（`allyMarker`，Sprite，不做深度测试、隔墙可见、大小不随距离变）在 `Bot.updateMarker` 里按"你看不看得见他"（每 0.2 秒一次射线）和距离变淡：近处看得见时 `nearOpacity`，`farDist` 以外或被挡住时全亮。
    阵亡时灯（`model.die` → `setIff(false)`）和箭头（`takeDamage`）马上关掉：NPC 死后 `update` 提前返回、不再走 `syncModel`，跟着人走的东西要在死的那一刻自己收（#210）。
  - **击杀图标**：只有你打死的（和 NPC 被自己的雷炸死）才出；小队对战里别的 NPC 打死的不出，看计分牌。
  NPC 能力分层（#154，参数在 `config.bots.skill`）：每个 NPC 带六项能力 `bot.stats`（枪法 / 反应 / 察觉 / 跟枪 / 身法 / 战术，0 ~ 100），
  出生时 `abilities(stats)` 按 `skill.effects` 插值成实际数值 `bot.ab`（散布、瞄头概率、点射、反应时间、视野、感知间隔、听声范围、转身、横移、丢雷概率、推算时长、搜索时长…），
  AI 里这些数都读 `this.ab`，不再读 `config.bots`。等级 `skill.levels` 就是一组六项能力；`bots.Manager.start` 开局时记下 `config.bots.skill.level`（玩家首页选的），
  对决每次出生用 `levelStats(level)`，波次第 n 波每项加 `waveStep × (n − 1)`。新加一个受能力影响的数值：`effects` 加一行，AI 里读 `this.ab.xxx`。
  测试里要固定某个数值就改 `effects.xxx.range`（例如 `[60, 60]`），要在生成 NPC 之前改。测试：`tools/tests/npc-skill.mjs`（逐级变强、实测命中率和开第一枪的时间、首页雷达图）。
  NPC 装备和玩家一样：`model.guns` 里有主、副武器两把（`model.rifle` 永远指手上那把，瞄准、枪口、IK、布娃娃掉枪都用它），
  弹药、换弹时间、各部位伤害、枪声读这个 NPC 自己的 `bot.gun`（随机挑的枪，见上面"可选装备"），切枪时间读 `config.weapons`。玩家只有一个碰撞盒，NPC 打中玩家时按命中高度分头 / 身 / 腿。
  NPC 丢雷走 `grenades.launch(kind, pos, vel, fuse, owner)`；`owner` 是丢雷的 NPC（玩家丢的是 `null`），
  决定"炸到自己乘 selfMul"、要不要算玩家的命中、算不算玩家的击杀（`hit.byBot`），雷飞行时也不和丢雷者自己的碰撞盒相撞。
  NPC 丢雷像人一样判断（#5，参数在 `config.bots`）：
  - 丢失视线后先等 `nadeDelay`（随机）再决定丢不丢，像人一样先看玩家往哪躲。
  - `guessPlayer` 推算玩家位置：从最后看见的位置沿当时的水平速度往前推（`sinceSeen + throwTime`，最多 `predictTime` 秒），射线碰到墙就停在墙前（人是躲到掩体后面，不会穿墙）。
    原来直接丢向"最后看见的位置"，那一般在掩体边上，玩家早躲进去了。
  - `planThrow` 出手前预演：平抛、高抛各试 6 种"瞄多远"（目标距离的 0.55–1.05 倍），用 `Grenades.simulate` 跑完引信看在哪炸；
    爆点到目标被墙挡着的、会炸到自己的不算，挑离目标最近的。最好的也偏出 `fragMaxMiss`（闪光 `flashMaxMiss`）就**不丢**，雷留着。
    随机先试手雷或闪光，前一种丢不准再试另一种；烟雾也走预演，但不设偏差上限。一次 12 条轨迹，只在决定丢雷时算一次。
  - 听枪声：玩家开枪时 `weapon.onShot` → `bots.hearPlayer`，`hearRange` 内看不见玩家的 NPC 把"最后看见的位置"改成玩家的位置（误差 `hearError`；这两个和 `predictTime`、丢不丢的概率都随能力变，#154），
    进入搜索，可以再考虑丢一次雷（仍受 `grenadeCooldown` 限制）。
  - 没做：NPC 不会捏雷，换弹没有动作（#23）。

  NPC 找人（#54，参数在 `config.bots` 的 searchSpeed 到 patrolNear；搜多久、推算多远看战术能力，#154）：
  - **搜索**：丢失视线时 `startSearch(guessPlayer(predictTime))`，去推算的位置，不是玩家消失的位置；听到枪声、被打也走 `startSearch`。
    到了（`reachedSpot`：2 米内，或 5 米内已经看得清那里）没看见人，站住张望 `searchPause` 秒，再 `nextSearchSpot`：
    出发点 `searchRadius` 内、从自己眼睛看不到（`hasLineOfSight` 不通）、这次没去过的巡逻点里离出发点最近的。没有就原地张望到 `searchTime` 结束。
  - **确定 / 拿不准**：`sinceSeen < sureTime`（刚看见、刚听到、刚被打）算确定，用 `runSpeed` 直奔、视线对着前进方向；之后放慢到 `searchSpeed` 边走边张望。
  - **张望**（`lookAround`）：巡逻和拿不准的搜索时，每 `scanInterval` 秒换一个看的方向：有线索时 `scanFocus` 的概率看线索那边，
    `scanAhead` 的概率看正前方，否则左右交替偏 `scanAngle` 的一半到全部；站住时幅度乘 `scanStandMul`。
    看的方向就是 `bot.yaw`，感知也用它，所以张望能看到侧面；腿由 `character.js` 朝移动方向，上半身扭过去（最多 `character.maxTwist`）。
  - **巡逻**：知道玩家大概在哪（`hasIntel`）后，`nextNavPoint(from, lastSeen)` 从离那最近的 `patrolNear` 个点里挑，慢慢往那边摸。
  - 测试：`tools/tests/npc-loadout-scan.mjs`（随机挑枪、glb 枪模、张望、直奔、搜索点），截图 `npc-m4` / `npc-sg` 看手握得对不对。

  NPC 寻路（#92，`nav.js`，参数在 `config.bots.nav`）：
  - **为什么**：原来朝目标直线走，卡住了往侧面"绕一下"。两个箱子拼成的凹角（卡车 TR1 和集装箱 C5 的 L 形角）挡在中间时，
    直线方向两边都是墙，绕哪边都出不去，NPC 就卡死在角里。
  - **格子**：`bots.Manager` 构造时按 `world.colliders` 建一次 `Game.Nav.Grid`，所有 NPC 共用，yard 约 2.2 万个节点、开发机建一次几十毫秒。
    每 `nav.cell` 米一个格点，能不能站人和 `physics.js` / `tools/map-check.mjs` 同一套规则：比脚底高 `stepHeight` 以内的顶面能踩上去（台阶、平台楼梯；竖直的梯子另外连边，见下），
    再往上一个身高内不能有东西。半径用 NPC 的 0.3 加 `nav.margin`，路线离墙留余量；但**脚底下踩着哪个面按真实半径 0.3 算**（`support`），挡路的只算踩不上去的（高出 `stepHeight` 以上），都和 `physics.js` 一致。
    以前踩的面也按加了余量的半径算，窄台阶（以前集装箱的钢楼梯，每级只深 0.35，#141）上会以为站在高一级上，算出一步跨不上去的路，NPC 走下台阶撞箱子。一个格点可以有几层（地面、平台顶上），节点是 (列, 行, 高度)；
    只保留从地面走得到的节点（加上梯子顶上的箱顶），边是有方向的（能从平台、箱顶边上掉下去，只能走楼梯、爬梯子上来），斜着走要两个直角方向都通（不切墙角）。
    **梯子**（#144）：格子连不上竖直的梯子，每道梯子在"梯子脚下"（离箱壁 0.65 米的地面节点）和"箱顶上梯子那头"（往里 0.55 米）之间加一对边，代价按高度 × 2 + 1 算（平路绕得过去就不爬），记在 `ladderLink`。
    `findPath` 给经过梯子的那个点（梯子另一头）带上 `ladder`、`climb`（1 往上 / -1 往下）；拉直时不越过梯子、也不越过梯子前面那个点。
    **拉直要核对楼层**（#324）：`walkable(a, b, by)` 沿直线一步步按台阶规则走，给了 `by` 就要求走到头正好站在 b 那一层。哨所的小楼楼板底下能走人，
    不核对的话"从一楼直线走到二楼那个点的正下方"也算走得通，楼梯那几个拐角被抄掉，NPC 走到楼板底下就停住（货场的平台、箱顶底下站不了人，所以以前没暴露）。
    **往下跳有代价**（#329）：落差超过 `fall.safeHeight`（会摔伤）的边多算 `bots.nav.dropCost` 米，所以从箱顶、二楼下来有梯子、楼梯就走梯子、楼梯，没有别的路照样跳（以前掉下去的边最便宜，NPC 多半直接从箱沿跳）。
    **跳**（#223）：一步跨不上去、但比脚底高不超过 `bots.jump.maxStep`（0.75）的东西（轮胎、两层弹药箱）可以跳上去：建格子时直的四个方向走不上去就按 `jumpStep` 再试一次，
    跳上去的边多算 `jump.cost` 米（绕两步过得去的不跳），记在 `jumpLink`，`findPath` 给落脚的点带 `jump`；拉直时 `walkable` 按台阶规则查，自然不会越过它。跳下来和走下平台边一样，不用跳。
    隔离墩 0.85 米跳不上去，照样绕开。
    格子只在开局建一次，**中途加的碰撞盒（以后要是有会动的门、可破坏的掩体）不会进格子**，到时要重建或局部更新。
  - **A\***：`findPath(from, to, snap)` 八方向、直线距离作估计值，终点站不了人（贴着箱子）时改去 `snap` 米内最近的可走点；
    算出的格点路径先去掉同方向的中间点，再从当前位置往后找"直线走得通"（`walkable`，按台阶规则逐点查）的最远拐角，剩下几个拐角。整张图对角算一次几毫秒。
  - **走路线**：`Bot.steer(tx, tz, ty)` 返回这一帧的前进方向，`ty` 是目标脚下的高度：玩家、搜索点、巡逻点在箱顶上时按这个高度找到箱顶的格点，路线自然经过梯子（#141、#144；不带高度会被当成地面，NPC 只走到箱子脚下）。巡逻（去巡逻点）和搜索（去搜索点）用它；交战的横移、打空弹后跑开、丢烟后撤仍是直接方向。
    目标挪动超过 1 米、隔 `nav.repath` 秒（随机错开）、卡住检测触发时重算；这一帧没用路线（交战、站住张望）就扔掉，下次重算。走到离拐角 `nav.reach` 内、高度差 0.3 以内换下一个（台阶上水平到了但还在低一级不算），
    走完最后一个拐角直线过去。算不出路（被围住、在地图外）退回直线走。原来的卡住检测（往侧面绕）留着兜底，对付挡路的玩家和别的 NPC（它们不在格子里）。
  - 搜索点带高度（`startSearch` 记下玩家脚下的高度），搜索点在箱顶而自己在箱子脚下不算"走到了"（`reachedSpot`）。
  - 测试：`tools/tests/npc-nav.mjs`（卡车和集装箱的死角走得出来，#92 原来的复现，路线走得通，平台顶上，箱顶：搜索和巡逻都爬梯子上去（#141、#144），随机 16 对点都走得到）；爬梯子的细节在 `tools/tests/ladder.mjs`。
  - **NPC 下蹲、跳、用掩体**（#223，参数在 `config.bots.crouch / jump / cover`，战术能力管 `skill.effects.coverChance`）：
    - **动作**：Mixamo 的深蹲（CrouchIdle）、端枪蹲走（CrouchWalk）、Rifle Jump 三段，五个形象都有（`init_soldier/build.sh` 装进 init_soldier，别的形象的 `build.sh` 从它移植）。
      `bots.js` 每帧给模型 `setStance(蹲下程度, 离没离地, 探身)`：`character.js` 按蹲下程度把站着的三段（待机 / 走 / 跑）和蹲着的两段（待机 / 走）混合，蹲着走的相位和走路一样按位移算；
      离地时跳的动作盖在最上面（权重 `jumpW`），从起跳之后播起、腾空那段放慢、落地后播完淡出。走下台阶的一瞬间离地不算跳（`airT` 超过 0.15 秒或者自己跳的才播）。
      **枪跟着胸口走**（`followChest`）：枪挂在躯干组上，躯干组原来固定在站着的高度；蹲下、跳起时按 Spine2 偏离站着待机位置多少挪躯干组（站着走跑不挪，枪不跟着步子颠），手臂再用 IK 掰到枪上。
      **蹲姿选深蹲的原因**：负责人先选的单膝跪地端枪头顶约 1.3 米，比 1.2 米的下蹲掩体高，会露头；深蹲头的判定盒顶在 1.05 ~ 1.09（`npc-cover.mjs` 守着）。深蹲原动作垂手，手臂反正由代码掰成端枪。
      蹲着走的动作头比较高（判定盒顶约 1.45），**躲的时候不挪步**，不然头会从墙头露出来；蹲着原地转身也不混蹲着走（站着时转身会让腿倒腾一下，蹲着时只看真实移动速度）。
    - **身体**：`bot.crouchT`（0 站 ~ 1 蹲，`crouch.time` 过渡）决定 `height`（碰撞盒、别人瞄准的高度）和 `eyeHeight()`（自己看别人、`Manager.eyeOf` 别人看自己）。判定盒挂在骨骼上，跟着动作变矮，不用另算。
      蹲着走 `crouch.speed`，没有脚步声。
    - **跳**：`steer` 走路线时，下一个点带 `jump` 且离它 `jump.near` 米内、站在地上，就 `jump()`（和玩家一样的初速度），物理（`moveAxis` 自动上台阶）把人带上去。`move()` 记 `onGround`、`airT`、`jumped`。
    - **掩体点**：`Nav.findCovers` 建格子时每 0.5 米取一个能站的点，旁边（半径 + 0.25 米内）有顶面比脚底高 1.0 ~ 1.45 的东西算下蹲掩体点，1.8 以上算站立掩体点（`nav.covers`）。
      **坑**：地图边上的围墙是上下两段碰撞盒（0 ~ 1 米、1 ~ 3.6 米），下段单看像 1 米的矮墙；低的那块上面还叠着高的就不算下蹲掩体。
    - **找掩体**（`Bot.findCover`）：交战中每隔 `cover.think` 秒按 `coverChance` 考虑一次（换弹、血少时概率翻倍）。从 `cover.radius` 内、离目标不近于 `minFoeDist` 的点里按"走过去的距离 + 往目标那边凑近的距离"排序，
      检查前 `cover.candidates` 个（`Manager.coverTest`，视线射线，一个点约 0.1 毫秒）：**下蹲掩体**要从目标的眼睛（最后看见的位置 + 1.6 米）看不到蹲着的头顶（1.12）和腰（0.6）、看得到站起来的胸口（1.45）；
      **站立掩体**要看不到站着的头和腰，并且往左或右挪 `cover.lean` 米的地方站得下、看得到胸口（探身点）。目标在高处（比自己高 0.8 米以上）不找下蹲掩体。别的 NPC 占着的点不要。
    - **用掩体**（`Bot.coverStep`，`cover.phase`）：`go` 跑过去（看得见就边跑边打，离下蹲掩体 `crouchNear` 米就蹲着走）→ `hide` 躲（下蹲掩体蹲着，换弹、切枪躲到弄完）→
      `peek` 打（下蹲掩体站起来，站立掩体挪到探身点、上半身往外歪 `leanAngle` 度）→ 再躲，来回 `cover.cycles` 次后离开。
      躲着看不见目标是故意的：`perceive` 不因此转去搜索（还是 `combat`）；探出来又看见同一个人反应时间减半。隔 `cover.check` 秒重查掩体还挡不挡得住（目标绕到侧面、上了高处），
      挡不住、目标走近到 `minFoeDist` 的六成以内、探出来 `lostTime` 秒还看不见，就离开（最后一种转去搜索）。
    - 测试：`tools/tests/npc-cover.mjs`（五个形象的动作和蹲下高度，跳上轮胎走过去，掩体点，躲在 SB2 后面玩家看不到头、站起来开枪再蹲回去，C5 / 平台边探身打，找一次掩体的耗时）。
  - **NPC 爬梯子**（#144，`Bot.updateClimb`）：路线的下一个点带 `ladder` 时先走到梯子脚下（往上）/ 箱顶上梯子那头（往下），到了切成爬梯子：不走物理，按阶段直接挪位置
    （贴到梯子前 → 竖直爬，速度 `ladder.botSpeed` → 往箱顶里走 0.5 米；往下反过来），面朝箱壁。爬的时候不走路线、不开枪、不丢雷，照样在看，看见了爬完再打。
    动作是简版：腿按朝箱壁走的样子原地倒腾、枪口朝上（`syncModel`），没有专门的攀爬动画。
- **布娃娃**（`ragdoll.js`）：Verlet 质点 + 距离约束，和地图方块碰撞，每帧把质点位置换算回 Mixamo 骨骼的旋转。
  不同死法（爆头、炸飞、打腿、打身体的三种倒法）只是初始冲量不同，参数在 `config.ragdoll`。
- **血**（`effects.js`）：血雾是 Sprite；血滴共用一个 `THREE.Points` 环形缓冲；地上的血迹和血泊是逐渐变大的平面。
- **打中墙和道具**（#259，参数在 `config.impactFx`，测试 `tools/tests/bullet-impact.mjs`）：`weapon.addDecal` 打中代理方块时，在射线前后 1.5 米内对它的模型（`userData.visual`）补一次射线，
  弹孔、尘土落在模型真正的表面上，颜色和金属度也按模型的材质算；补测没碰到（从沙袋缝、车底空当穿进代理）就只冒尘土不留弹孔。镂空材质（铁丝网、伪装网，`alphaTest` / `transparent`）也只冒尘土。
  - 弹孔：`effects.holeTexture` 程序画的贴图（黑洞、碎裂的边、放射裂纹、外圈擦痕），随机转角和大小。静止物体上的全部放在一个 `InstancedMesh`（`effects.holes`，环形缓冲 `holeMax` 个，每个 2 个三角面，**一次绘制**）；
    只有会倒的训练场靶子上的弹孔还是单独的网格、挂在靶子上跟着走。换一局 `effects.clear` / `weapon.reset` 清空。
  - 尘土是一张 Sprite，颜色 = 表面颜色（材质颜色 × 贴图缩到 8×8 的平均色，按材质缓存在 `userData.impact`）往浅灰拉一半；碎屑和火星共用一个 `THREE.Points`（每粒自带颜色，一次绘制）。
    金属 = 材质 `metalness` × 金属度贴图 B 通道的平均值 > `impactFx.metalness`：glb 的 `metalness` 常是 1、靠贴图分区，只看材质值会把沙袋也当金属。现在地图上锈集装箱的金属度不够，打上去是尘土不是火星。
  - InstancedMesh（卡车货斗里的货）被打中时，法线要乘上这一份的摆放矩阵（`getMatrixAt(instanceId)`）；双面的面片从背面打中时法线翻到开枪的这边。
- **打中 NPC 的表现**（#116，参数在 `config.hitFx`）：准星上没有命中标记，打没打中看 NPC 本身——
  打中身体全身闪红（`hitFx.flash`，`character.js` 的 `applyFlash`），入口一团血雾、子弹出口方向再冒一小股（`effects.bloodHit`）；
  爆头头后面多叠三团停留更久、慢慢下沉的血雾（`bloodBurst`），头盔被打飞。血雾按到相机的距离放大，保证至少占 `mistMinAngle` 的视角（`effects.mistScale`，`main.js` 给 `effects.camera`），远处和开镜也看得清。
  血腥程度刻意收着：只有血雾、血滴和地上的血，不在人身上、墙上留伤口。
  - 头盔：`model.detachHelmet()` 在 `bots.takeDamage` 建布娃娃**之前**调用（之后骨骼就动了），按此刻的蒙皮姿势逐顶点 `boneTransform` 烘成一个普通网格、原网格藏起来，
    交给 `effects.flyingProp` 做简单刚体（重力、翻滚、落地弹几下、撞箱子侧面弹回），留 `ragdoll.corpseTime` 秒后和尸体一起沉下去移除。
    打飞哪块网格看 `hitFx.helmetMeshes`：乌克兰士兵是 `Hats`（头盔），特种兵的头盔和身体是一整块网格拆不出来，打飞的是面罩 `vanguard_visor`；野战兵、重装兵、未来战士（Tripo 生成，#222）是一整块网格，爆头不打飞东西，要的话得在 Blender 里把头盔拆成单独网格再加进 `helmetMeshes`。
    以后换人物模型，头盔要做成独立网格，名字加进这个列表。
    烘出来的是不带蒙皮的网格，着色器要另编译：形象下载好后 `Game.Character.precompileHelmets` 先编译，免得第一次爆头卡一下。
- **音效**（`audio.js`）：Web Audio。枪声、换弹、手雷 / 闪光爆炸、弹着点、子弹擦耳、弹壳、倒地、脚步放 `assets/sound/` 的录音（#45、#264），提示音是实时合成的。
  - 输出链：各个声音 → `master`（音量）→ `limiter`（DynamicsCompressor，`audio.limiter`）→ `post`（总低通，死了变闷）→ `clipper`（WaveShaper 软削波）→ 扬声器（#260）。
    枪声和爆炸做得很响，几个叠在一起会削顶；压缩器起效要几毫秒，最开头一下还会冒过 1，所以最后再接一道软削波兜底（不开过采样，过采样的滤波会冒过上限）。
  - `init()`（点开始时）后台 `fetch` + `decodeAudioData` 全部录音，不等；`sample(名字, {vol, pan, cutoff, rate, delay})` 还没解码好就返回 `false`，
    枪声、换弹、爆炸、脚步据此退回原来的合成声，所以网络慢或下载失败也照样有声音；#264 新加的几种（弹着点、擦耳、弹壳、倒地、中弹）没有合成声，没下完就不响。
    `variant(名字)` 在 `名字-1`、`名字-2`… 里随机挑一个已经解码好的（只认数字后缀，`impact` 不会挑到 `impact-metal`）。
  - 自己开枪：`config.loadout` 里每把枪的 `sound` 是录音前缀，`<sound>-1 / -2` 随机挑一发、音高抖 ±4%，音量 = `gain.shot` × `soundGain[sound]`（狙击更响，#260）；NPC 开枪放 `<sound>-far`（中距录音，自带回声尾巴），
    按距离衰减音量、加低通变闷（`audio.samples.muffle`），并分左右声道。爆炸同样按距离变闷，超过 `fragFar` 米再叠一层远处的爆炸录音当回声（#264）。**只能叠、不能换**：远爆录音的能量几乎全在 200Hz 以下，笔记本 / 手机扬声器放不出来，换过去在小扬声器上一下轻了约 15 dB，扔远一点就像没声（#272）；挑远处版本的录音时先看它 200Hz 以上还剩多少（`tools/tests/real-sfx.mjs` 按模拟小扬声器量跨过 `fragFar` 的响度）。
  - 子弹和身体（#264）：自己的子弹打中墙 / 地面 / 道具，`weapon.addDecal` 调 `impactSound`（金属表面换"当"的一声，按镜头左右分声道）；开枪后 `casingDelay` 秒弹壳落地（栓动枪在拉栓退壳时）。
    NPC 的子弹走 `bots.fireRay` → `bulletSounds`：打在离你 `impactHear` 米内的墙上有声；弹道上离你眼睛最近的点在起点和终点之间、离你不到 `whizRadius` 米就"咻"一声（打中你的不响，走中弹声）。
    有人阵亡（NPC 在 `Bot.takeDamage` 里、玩家在 `audio.death`）过 `fallDelay` 秒放倒地声。
  - 中弹（#266，玩家和 NPC 共用一套）：一次掉血占满血的比例按 `hurtTiers`（25% / 50% / 75%）分四档，第 n 档放击中声 `hit-n` + 人声 `pain-n`，越重越痛苦。
    **连发合并**：`audio.hurt(谁, 比例, 位置)` 不马上放，第一发之后 `hurtWindow` 秒（0.2）内的伤害加在一起，到点按总数定档放一次（3 发各 10% 算一次 30%），所以中弹声比画面晚这么久；用 `setTimeout` 到点，不靠游戏循环。
    这段时间里死了就 `cancelHurt`，只放击毙声 `audio.death`：重击 `death-hit` + 惨叫 `death-cry-*` + 过 `fallDelay` 秒倒地。
    玩家：`player.takeDamage` 先调 `onDamage` 再调 `onDeath`，`main.js` 的 `onDamage` 只在没死时记 `hurt`。NPC：`Bot.takeDamage` → `bots.hurtSound` / `deathSound`，到点时按那时离玩家的距离和方向（`earOf`）变轻变闷、分左右，超过 `hurtHear` 米听不到。
  - 怎么找素材、怎么剪、怎么处理：`art-sources.md` 的"六、音效"。
  - 录音由 `assets-src/sound/build.py`（`blender -b --python …`，用 Blender 自带的 aud 读写音频，不用装 ffmpeg）从 Sonniss 合集的原始录音切出来（#264，为什么见 `decisions.md`）：
    找起音、剪一发 / 一步 / 一个动作（连发录音里只有最后一发的尾巴没被下一发盖住，别的发取开头 0.17 秒接最后一发的尾巴）、高通去次声、
    枪声用快速恢复的限幅压掉开头几毫秒的尖峰、把起音后 300ms 的响度拉到约 -16 dBFS（几把枪一样响，谁更响在 `soundGain` 调）；自己开枪的再加衰减包络 `decay`：起音后保持 0.10 秒、之后按 0.07 秒的时间常数指数衰减（狙击 0.15 / 0.14），把场地回声收掉，否则 0.2 ~ 0.35 秒内响度几乎不降、步枪 0.1 秒一发时 4 ~ 5 发的尾巴叠在一起发糊（#274，负责人从三档样音里选的）；NPC 的 `-far` 不加，远处的回声就是"远"。然后淡出、峰值归一化到 -1 dBFS，立体声的保留立体声。
    **不加任何合成层和失真**（v0.97 的合成层是杂音的来源）。各段的相对音量在 `config.js` 的 `audio.samples.gain` / `soundGain` 调，不改文件。
    **坑**：aud 的 mp3 编码器最后一帧会写出满幅的垃圾采样，播放到结尾"咔"一声（v0.97 的立体声文件都有）；`build.py` 在末尾补 50ms 静音避开。
    原始录音（33 个 wav，约 70 MB）在 `assets-src/sound/raw/sonniss/`，不进 git、放云盘（`tools/drive.sh pull sound`）；云盘丢了用 `python3 -I assets-src/sound/fetch.py` 从镜像重新下（只取用到的文件，见脚本开头）。
    淘汰的素材存档在云盘根目录的 `archive/sound/`（不在 `assets-raw/` 下，`drive.sh` 不管、清单里没有）：`v0.97/` 是 v0.97 的成品 mp3、小素材和 build.py，`sonniss-candidates/` 是试过没选用的 Sonniss 候选；v0.97 的原始枪声库还在 `assets-raw/sound/raw/Prepared SFX Library/`。
  - 好不好听只能负责人听（样音发给负责人确认）；`tools/tests/real-sfx.mjs` 保证每段解码成功、起音在开头、结尾没有"咔"、接线对，
    枪声和爆炸起音后 300ms 的响度不低于下限，并在输出链最后接探头：几个响声叠在一起不削顶、枪声比击杀提示音响（#260）；自己开枪的录音在峰值 20 dB 以内的时间不超过 0.3 秒（狙击 30 dB、0.4 秒，#274）。

## 已知的坑

- **用了 PBR 贴图的方块不能共用几何体。** `world.js` 的 `tileUV` 按每个物体的尺寸改写 UV（真实尺寸铺贴图），材质的 `userData.tile` 记一张贴图覆盖几米；
  新造型要用 PBR 材质时也要调 `tileUV`，否则一个面只铺一张、纹理随物体大小拉伸（#50）。
- **平铺的底和污渍贴片是按材质名给 glb 的材质改着色**（`world.js` 的 `addTiled`、`stainMaterial`，#301）：`loadAssets` 下载完后按 `Config.graphics.tiled.materials`、`stainMaterials` 里的材质名找。
  `addTiled` 在 `onBeforeCompile` 里加世界坐标的三向采样，改的是模型里那一份材质，`placeModel` 克隆出来的物体共用它；之后要是 `material.clone()`（像油桶换漆色那样），克隆的材质要自己再调一次。
  `stainMaterial` 把材质整个换成相乘的 `MeshBasicMaterial`：相乘是在做完色调映射的画面上乘的，所以它自己不做色调映射、不吃雾；`placeModel` 看 `userData.stain` 不让它投影子。
  平铺的贴图可以挪（`tiled.offset`，米）：砖缝要落在砖墙墙头的台阶上；颜色可以按地面材质给，也可以按 glb 的材质名单独给（`tiled.tint`）。平铺是按世界坐标贴的，砖这种有方向的图案只适合 90° 倍数摆放的东西。
- **文字贴片**（`world.js` 的 `labelMaterial`、`setContainerLabel`，#301）：集装箱箱号、卡车门上的白字是 glb 里单独的面片（材质名在 `Config.graphics.labelMaterials`），用单独一张高清的字图。几个坑：
  **图只当透明度用，颜色由材质给**——压缩成 WebP 以后全透明的像素颜色是黑的，照着图的颜色画，字的边上会混进一圈黑，所以 `labelMaterial` 把着色里取贴图的那句换成只取透明度；
  面片是半透明的（不写深度），离表面 2.5 毫米，不投影子（`placeModel`、`placeNode` 里半透明的贴片都不投）；字在"漆"那一层、卡车门上的弹孔贴片在"破损"那一层，弹孔后画、压在字上面（下面的"贴片怎么画"，#358）；
  集装箱所有箱子共用一个模型，箱号靠挪 UV 区分：`setContainerLabel` 按箱号克隆一份贴片的几何、把大字那几个面的 UV 往下挪几行（行高和箱号表在贴片节点的 `userData.ds`），规格小字那一行不挪；
  `addContainer` 给模型换颜色贴图时要跳过贴片的材质（不然箱号贴片被换成箱子的颜色图）。
  建模那头（`lib.py` 的 `conform_decal`）：表面不是平的（瓦楞、压筋），贴片是把表面的面抄一份、裁到字的范围、往外推出来的，不是一块平板；字图和掉漆用 ImageMagick 在最终分辨率上生成（`worn_text`）。
  glb 压缩时名字不同但内容一样的材质会被合并（平台的台子和楼梯都成了 `platform_base`），点名要按压缩后的名字。
- **贴片和顶点色的几个坑**（#301，中央平台 `build.py`）：
  相乘的污渍图白底必须是纯白，否则贴片的矩形会显出来；
  **贴片怎么画：三层，层和层之间靠画的先后、不靠深度**（#358，`world.js` 的"贴片怎么画"，配置 `Config.graphics.decals`）：
  ① 模型面（墙、楼板、车身），照常写深度；② 静态贴片——污渍 → 漆（字、喷漆、盐渍）→ 破损（剥落露砖、掉漆、静态弹坑、警示牌）；③ 开枪打出来的弹孔。
  贴片是浮在模型面外一两毫米的面片（不能正好贴在面上：两个面一样深，显卡分不出谁在前，会碎成一片花）。它**只和模型面比一次深度**（带一个固定的深度偏移 `decals.offset`，静态贴片统一用 −3，弹孔用 −4，#377），
  自己**不写深度、不投影子**，进半透明那一批画；贴片之间谁盖住谁只看 `renderOrder`（`decals.order`，后画的盖住先画的），和离墙几毫米无关，所以贴片可以随便叠、离多近都不闪。
  顺序都是负数，排在烟、血雾、枪口火光这些半透明特效（0 起）前面，贴片不会透过烟显出来；同一个物体里互相叠着的贴片一次画完，三角面在加载时按建模时离墙的远近排好（`sortDecalTris`，远的后画），
  所以建模脚本里"污渍 1.5 毫米、标记 3 毫米、弹坑 4 毫米"这些距离现在只当先后顺序用。按透明度裁的贴片（MASK）进了半透明那一批以后边缘是软的，半透明的像素会透出底下的墙和污渍，这是对的。
  **为什么不靠深度分层**（#313、#355 都是这个原因）：深度缓冲的精度有限、越远越粗（近裁剪面 0.05 米、24 位深度：10 米处一格 0.12 毫米，20 米 0.5 毫米，38 米 1.7 毫米，60 米 4.3 毫米），
  两层贴片只隔一两毫米，远处相邻像素、相邻两帧算出来的"谁近"来回变，就是一片一片地闪；要靠距离全场不闪得错开 10 毫米左右，近看是浮在墙外的一片。试过的补丁——按层给不同的深度偏移（#313）、
  污渍和标记之间用模板缓冲（#355）、写深度的贴片不许搭接（#355）——都拿掉了。
  **新加一种贴片材质必须登记在 `decals.materials`**（材质名 → 哪一层）：不登记就按普通物体画（写深度），离远了和别的贴片抢深度。名字像贴片（decal / spray / stain / patch / label / number / salt）而没登记的，`decal-geometry`、`decal-layers` 两个测试会报。
  **嵌在模型里的实物不能当贴片**：卡车的车窗玻璃、大灯和车身上的弹孔贴片在同一个材质（`truck_glass`）里，玻璃嵌在窗框里，当贴片画（带着往镜头方向的深度偏移）会从窗框边上露出来；
  所以加载时按 UV 落在图集的哪一块把弹孔贴片的三角面拆成 `truck_decal`（`decals.split`、`splitDecal`），玻璃照常写深度。以后建模时贴片单独一个材质，别和实物混。
  **弹孔落在贴片底下的模型面上**：`weapon.js` 的 `addDecal` 找模型真正的表面时跳过贴片（`userData.decal`），不然打在污渍、露砖上会被当成"镂空的东西"不留弹孔。
  **剩下的一种深度关系——贴片对模型面——还要守三条**：贴片离底面 0.8 毫米以上；
  **大模型压缩时顶点坐标不能量化**（#355）：`glb.mjs optimize` 默认把坐标量化成 14 位、每个物体按自己的包围盒各取各的格子，哨所主楼四十多米长，一格两三毫米，离墙几毫米的贴片被挪到墙面上，
  怎么设深度偏移都闪。主楼用 `--float-position`（坐标保持浮点，体积多几十 KB）；几米大的道具一格不到半毫米，照旧量化；
  **模型面自己不能两层叠在同一个平面上**（#355）：方块搭的模型，墙角一堵墙的端面贴着另一堵的墙面、断口的砖面正好落在隔壁墙面上，两层一样深、顶点色不一样，镜头一动就闪。主楼 `build.py` 的 `dedupe_coplanar` 把叠住的部分切下来删掉；
  卡车驾驶室车窗后面垫的黑衬板离车壳不到 2 毫米，远看还在闪，要重建卡车才能改（#357）。
  查这些的测试是 `tools/tests/decal-geometry.mjs`、`decal-flicker.mjs`、`decal-layers.mjs`（`testing.md` 的"贴片闪烁专项测试"），找叠面的工具函数在 `tools/lib/coplanar.mjs`；
  贴片要按墙面露出来的范围裁（UV 跟着裁），不然悬在倒角外面；顶点色只有顶点上有值，大平面要先切成网格（`Part.grid`）才记得住深浅变化；
  Blender 脚本里新建的物体要先 `view_layer.update()`，`matrix_world` 才是对的（没更新时按世界坐标算的高度全错，而且不报错）；
  导出顶点色要给 glTF 导出器传 `export_vertex_color='ACTIVE'`（`lib.export_glb(vcol=True)`），栏杆、钢架烘焙时留下的顶点色不能带出去。
- **Poly Haven 的接口拒绝 Python 默认的 User-Agent（403）**，`fetch_textures.py` 用 curl 取（#50）。
- **道具的建模脚本跑不成时不能把成品删了**（#301 踩过）：`props/build.sh` 原来先删 `assets/` 里的 glb 再压缩，Blender 那一步失败（新 worktree 里没有 `raw/` 的底模、脚本报错）就只剩删除。
  现在砖墙、卡车先看中间产物在不在，不在就报错退出、旧模型不动；新 worktree 要重烘卡车先 `tools/drive.sh pull maps/yard/props/military-truck`。
  `container.py` 读地图要从 `layout.objects` 取（地图格式 v2，#115；脚本在那之后一直没重跑过，#301 才发现）。脚本在跑的时候不要改 `build.sh`（bash 是边读边执行的）。
- **同一个道具模型摆很多份用 `InstancedMesh`**（`world.js` 的 `instanced`，卡车货斗里的货，#155）：每个实例的矩阵要乘上网格在模型里的 `matrixWorld`（压缩过的 glb 靠节点变换还原顶点）；
  r149 的 `InstancedMesh` 按原网格的包围球做视锥剔除，摆远了会被错剔，要 `frustumCulled = false`；`userData.prop` 别写成 `ammoCrate` / `drum`，`map-props.mjs` 按它数地图里的道具（整堆的弹药箱是 `ammoPile`、出生点砖墙是 `brickWall`，#283）。

- **枪模场景的光很亮。** 无贴图的非金属件亮度大约被放大 10 倍，所以 `gunmodel.js` 里的颜色看起来都很暗：
  想要屏幕上的某个颜色，把线性值除以 10 再填。文件里有注释。
- **加灯会让所有材质重新编译，造成卡顿。** 所以爆炸用的 PointLight（`grenades.js`）和枪口火光（`weapon.js`）一开始就创建好，平时亮度为 0。
  新增灯光也照这样做，不要在游戏中途 `scene.add` 新的灯。
- **第一次出现的材质会卡一下**（第一次击杀、第一次丢雷）。`effects.precompile`、`grenades.precompile` 和 `Bots.precompileShield`（NPC 护盾外壳，#162）在开局前预编译，新增特效材质要加进去。
- **在帧外面把世界坐标投到屏幕上要先 `camera.updateMatrixWorld()`**：`Vector3.project` 用的 `matrixWorldInverse` 只在渲染时更新，镜头刚转过还没渲染就是上一帧的（杀手头上的菱形框踩过，#162）。
- **测试里截 CSS 动画要先停住**：开发机软件渲染几秒才出一帧，文档时间线按帧走，截图时动画要么已经放完、要么过渡刚开始（画面还是上一状态）。
  `tools/tests/event-fx.mjs` 的 `shot` 截图前把要看的动画 `pause` 到某个时刻、把进行中的过渡 `finish`（#162）。
- **枪模在第一帧之前就要摆好位置**，否则界面背后会看到一把巨大的枪：`weapon.js` 的 `buildModels` 里按 `basePos / baseRot` 初始化。
- **死亡的 NPC 还要继续更新**（布娃娃、血泊、尸体下沉），包括对决结束后的 `phase === 'over'`。
- **受击闪红**：NPC 死亡前要把 `model.flash` 清零，否则尸体会一直发红。强度是 `hitFx.flash`（#116 从 0.9 减弱）。
- **中弹反应**（#60，参数在 `config.hitReaction`，玩家和 NPC 同一套）：
  - 硬直：枪打中 `stunBullet` 秒，手雷按伤害（`stunPerDamage`，最多 `stunMax`）。硬直完 `stunImmune` 秒内再被枪打中不再硬直，**不加这个，AK 一梭子能把人一直定住**；手雷不受免疫限制。
  - 玩家（`player.js` 的 `hitReaction`）：硬直时移动输入当没按（按加速度刹住）、不能跳，`weapon.js` 看 `player.stunned` 不让开枪、不让拔环；**转视角不锁**（锁了像卡顿）。
    镜头 `punchPitch` 上抬、`punchRoll` 往远离攻击者的一侧歪，叠在 `camera.rotation` 上按 `punchRecover` 回正；手里的枪 `weapon.onHurt` 往下一沉。
    被手雷炸到要传 `takeDamage(dmg, pos, { explosion: true })`，否则按枪伤算硬直。
  - NPC（`bots.js` 的 `hitReaction`）：硬直时站住、不开枪、不丢雷（正在丢的雷等硬直完接着丢），点射被打断；死了不走这里，看布娃娃。
    `character.js` 的 `flinch` / `applyFlinch`：第一节脊柱和头绕"上 × 子弹方向"转一下（0.06 秒到最大，`botFlinchTime` 秒回来），手的 IK 还拉在枪上，所以只有上半身往后仰；方块小人整个往后仰。
  - 测试：`tools/tests/hit-reaction.mjs`。
- **新加按键动作会和玩家存的改键撞键。** `Input.loadBindings` 拿默认键补上存档里没有的动作，再用 `dedupeBindings` 去重（#94）。
  测试脚本用的都是默认改键，撞键测不出来，要像 `tools/tests/key-conflict.mjs` 那样把存档写进 `localStorage` 再读。
  改默认键也靠它迁移：#277 把蹲从 Shift 改成 Ctrl、Shift 给了新加的慢走，旧存档里蹲还是 Shift，和慢走的默认键撞上，慢走用着默认键留下 Shift，蹲退回默认的 Ctrl。
  `Input.ACTIONS` 的顺序也是开发者模式按键位掩码的位序，录像的 `meta.actions` 记着当时的顺序，中间插动作不影响旧录像。
- **全屏和指针锁定都要用户手势。** `input.lock(fullscreen)` 在按钮的 click 里同步发出两个请求，中间不能 `await`，否则第二个会被拒。
  **顺序必须是先锁鼠标、再请求全屏**：Chrome 里全屏请求会用掉这次手势，玩家按 Esc 退出锁定后再锁又必须有手势，反过来写锁鼠标就被拒。
  锁定失败 `input.js` 会自动重试一次（正在进全屏就等 `fullscreenchange`），还不行才提示。
  全屏挂在 `document.documentElement` 上（不是 canvas），否则 HUD 和菜单不在全屏里。
- **全屏时接管键盘（Keyboard Lock，只有 Chrome / Edge）。** `input.syncKeyboardLock` 在进全屏后调 `navigator.keyboard.lock()`：
  短按 Esc 交给页面（`input.js` 自己 `exitPointerLock` 进暂停，全屏保留），长按才退全屏；浏览器快捷键在全屏里不生效。
  Ctrl+W / T / N / Tab 是浏览器保留的组合键，`preventDefault` 拦不住，只有 Keyboard Lock 能拦；其余带 Ctrl / Alt 的、F5、F3 在对局里由 keydown `preventDefault`，
  再加对局中的 `beforeunload` 确认兜底（`docs/ui.md` 的"全屏对局里浏览器的快捷键全部失效"，#277）。Ctrl 是蹲键，这三层少一层都可能蹲着走一下页面就没了。
  没有这个接口的浏览器按 Esc 仍会同时退出全屏和锁定，点"继续"再进。系统级快捷键（Mac 的 ⌘+空格、⌘+Tab）哪个浏览器都拦不住。
  真机上 ⌘+空格 弹出聚焦搜索时页面不一定失焦，所以"失焦自动暂停"没触发（#26），要另找信号判断误触（#52）。
  没选"把 Esc 换成别的暂停键"：没有 Keyboard Lock 的浏览器里 Esc 一样会退出锁定，换键解决不了（#6）。
- **按下的键可能收不到 keyup。** 窗口失焦之后、Mac 上按住 ⌘ 期间松开的键都没有 `keyup`。`input.releaseAll()` 在失焦、解锁、⌘ 按下和松开时清空按键；
  带 ⌘ 的组合键不记成游戏按键（⌘+空格 不会跳）。
  失焦 `view.blurPauseDelay` 秒没回来自动暂停：不立刻暂停，是因为进出全屏的过渡里焦点可能闪一下，立刻暂停会把刚拿到的锁定弄掉；
  页面切到后台（`visibilitychange`）则立刻暂停（#6）。新加"按住"类的状态要跟着 `inputrelease` 事件清掉（`devlog.js` 的按键位掩码就是这样）。
  首页不全屏："进入战斗"时才请求全屏，回首页时退出。
- **自动弹出的界面要先显示再解锁鼠标。** 结算是 `ui.showResult` 之后才 `exitPointerLock`，`onLockChange(false)` 看到已经有界面就不管；
  顺序反了会先闪一下暂停菜单。
- **`window.game` 在开局前是那个 `<canvas id="game">`**（浏览器会把带 id 的元素挂到 `window` 上）。
  测试脚本判断游戏是否就绪要看 `window.game.startMode`，不能只看 `window.game`，`tools/lib/game-page.mjs` 就是这么等的。
  首页的代码也一样：`Game.UI.squadSize` 只看 `window.game` 就去读 `.bots`，选小队对战时报错、选中的那条不亮（#201，`tools/tests/home-menu.mjs` 查）。
- **换弹动作里枪身回正要和左手回护木同步。** `Weapon.RELOAD` 里 `tilt` 的下降段和 `grab` 的下降段要对齐；
  枪还侧倾着而左手已经回到护木，手臂 IK 会把第一人称的袖子拉得很长。改了时间段要按进度截图看（`tools/tests/reload-nade-economy.mjs`）。
- **换弹、投掷的音效不要提前排。** `audio` 是 Web Audio，排好的声音没法取消；中途切枪尾音照样响。按动作进度到点再调（`Weapon.RELOAD.*.cues`）。
- **测试脚本的 tick 要调 `economy.update`，而且在 `player.update` 和 `weapon.update` 之前**，和 `main.js` 的帧循环一致，否则购买菜单的按键会被武器当成切枪、鼠标会被拿去转视角。
- **狙击枪模型是 Tripo 出的一整个网格**，`assets-src/models/gun/sniper/build.py` 按坐标框（`MAG_BOX` / `BOLT_BOX` / `BIPOD_BOX`）把面拆成 mag / bolt、删掉两脚架；
  框是对着正交侧视渲染图读的数，模型重新生成要重新量。弹匣顶上沿枪身下沿切开，换弹时弹匣两侧会带出几片碎面（#110）。
- **默认手枪模型也是一整个网格**（负责人买的 Tripo 模型，490 万面），`assets-src/models/gun/pistol/build.py` 先减到约 6 万面，再按高度和前后位置（`SLIDE_Z0` / `SLIDE_Y1` / `FRONT_Y` / `MAG_Z`）把面拆成 slide / mag，
  同样是对着侧视渲染图读的数；原始模型没有弹匣体，脚本补了一个深色方块（#106）。存档里的 key 还是 `beretta`，不要改。
- **glb 枪模换了要重新对手的位置。** 手臂是 `arm.glb`（蒙皮模型），握把、护木的位置写在 `weapon.js` 末尾的 `Weapon.VIEW` 里（`right` / `left`）；
  换模型后用侧视截图（把枪转 90 度）检查手有没有握在握把和护木上。
- **手臂每帧要 `solve()`。** `gunmodel.js` 的 `buildArms` 按握持坐标系摆手腕骨骼；小臂从"手腕不弯"的方向往 `armDir` 转，手腕最多弯 `wristMaxBend`，
  其余由手肘弯；上臂沿 `armDir` 伸出画面。手指只在第一次 solve 时自动弯到贴住握把。
  `wristMaxBend` 取 20° 是正常端枪时手腕的弯折量，比它小手肘要弯得更多，小臂在画面里占的地方更大（#3）。
  `weapon.js` 在 `animate` 末尾对当前武器调一次；在别处移动了枪或手的目标点，要在渲染前再调一次，否则手臂慢一帧。
  蒙皮网格关了视锥剔除（静止姿势的包围球不准）。
- **手臂的"没弯"要以蒙皮绑定姿势为准，不是 glb 场景里的默认姿势。** `arm.glb` 的默认姿势里左手腕相对绑定姿势自带约 30° 扭转；
  蒙皮是按绑定姿势变形的，所以 `measureArms` 从 `skeleton.boneInverses` 取小臂→手、上臂→小臂的相对旋转。
  小臂、上臂只做最小摆动（`setFromUnitVectors`），不绕自身转，手腕就不会拧成麻花。改了解算跑 `tools/tests/arm-wrist.mjs`。
- **手的握持朝向决定了小臂往哪伸。** 手腕最多弯 `wristMaxBend`，所以小臂基本顺着手的朝向；朝向不自然，弯折就挪到手肘上，手肘折在画面中间（#11）。
  步枪左手托护木不能掌心正朝上横着托，要绕护木轴转一点（`weapon.js` 的 `SUPPORT_ROLL`），让手腕在护木左下方；`armDir` 再取和小臂差不多的方向，手肘就在画面外。
  `SUPPORT_ROLL` 取 30° 是扫过一组角度挑的：0° 以下小臂更平，45° 以上手跑到护木侧面、小臂几乎竖直，像抓着而不是托着；绕掌心法线再斜着转效果不明显，没加。
  调了握持朝向跑 `tools/tests/arm-wrist.mjs`，它会检查步枪左手肘在不在画面中间。
  不要逐把枪把 `armDir` 调到和手掌对齐来"修"手腕（#3 考虑过，没选）：每把枪、每个动作都要调，换弹时手一动又偏。
- **扔完手雷切回枪的那一帧枪模会跳**（约 56cm、36°，开发者模式的分析脚本发现，#10）：疑似 `weapon.js` 的 `finishThrow` 把收枪进度直接设满。
  还没修，等负责人真机录一段（扔雷 → 切回枪，前后按 F8）确认。
- **`DevLog.sample` 每帧不能新建对象**（包括闭包返回小数、`Set.has`、three.js 的 getter），否则开发者模式自己就会引起垃圾回收卡顿。
  改了它跑 `tools/tests/devlog.mjs`，里面用采样堆分析器检查零分配。
- **录画面要在渲染之后立刻拷画布。** WebGL 画布没开 `preserveDrawingBuffer`，交给屏幕后就清空了，晚一步拷到的是黑的。
- **同色集装箱共用贴图**，只显示第一个的编号，见 `maps.md`。
- **地图文件分布局层和玩法实体层**（format 2，#115）：`World.build` 读 `map.layout`，`points()` 把 `map.entities` 换成 `spawns / navPoints / rangeSpawn / targetLayout`，
  所以 `bots.js`、`targets.js`、测试拿到的列表和以前一样；`spawns[0]` / `spawns[3]` 由 `start` / `fallback` 标记决定，不靠文件里的顺序。`world.map` 留着原始数据（`map-check` 画编号用）。
- **测试里替换地图文件要用正则匹配地址**：资源清单给请求加了 `?v=哈希`（#85），glob `**/maps/*.json` 匹配不到，会悄悄用回原来的地图（#115，`tools/lib/game-page.mjs`）。
- **下载来的模型常是 HASHED / BLEND 材质。** M4、SG 的原始材质都是 HASHED（半透明抖动），在游戏里会透；加工脚本里统一改 `OPAQUE`。
  原始单位也不统一（SG 是厘米），加工脚本按"全长"缩放，见 `assets-src/models/gun/m4/build.py`、`sg/build.py`。
- **换 NPC 模型先看朝向和材质。** 下载来的模型可能面朝反方向（左手在 +X），`rig.sh add-anim` 会报"静止姿态相差 ~180°"，
  先转 180° 再移植动画；Sketchfab 类导出常把所有材质设成 `BLEND`、法线强度 0、透明度放在单独贴图里，要改成 `MASK`。
  例子见 `assets-src/models/human/ukrainian-soldier/build.sh`。
