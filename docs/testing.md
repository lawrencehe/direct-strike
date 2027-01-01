# 测试

## 冒烟验证

每次改完都跑：

```bash
node tools/verify.mjs            # Claude Code 里是 /verify
```

它会起一个本机静态服务，用无头 Chromium 打开游戏，检查 WebGL、模型加载、控制台报错，并给各模式截图（`tools/out/verify/`）。
输出"问题: 0"才算通过。`--url https://game.lightup.host` 可以验证线上版本，`--weather rainDusk` 先换天气再截图（文件名带天气，#77），其他参数见脚本开头。

## 写针对性的测试脚本

改了玩法逻辑（武器、投掷物、NPC、死亡效果）时，冒烟验证不够，需要写脚本把场景摆出来、模拟操作、检查状态并截图。
`tools/lib/game-page.mjs` 的 `openGame` 负责启动页面，剩下的靠 `window.game`。
打开网页只建首页，`openGame` 会调 `Game.Main.load('duel')` 下载资源、创建游戏再回首页（和以前打开网页的状态一样）；
要测首页本身或进入战斗的加载流程用 `openGame({ cold: true })`，停在首页、没有 `window.game`（#85）。
它的本地服务每次现算资源清单，测试走和线上一样的缓存路径；用 `server/api.py --static` 起服务的测试没有清单，清单 404 要排除（见 `tests/devlog.mjs`）。

要点：

- **不要依赖实时帧。** 开发机没有 GPU，帧率只有个位数且不稳定。自己写一个 `tick(秒数)`，按固定步长依次调用各对象的 `update`。
- **模拟按键**：`game.input.pressed.add(code)` 是"这帧刚按下"，`game.input.down` 是"按住"，每步结束调 `game.input.endFrame()`。
  鼠标左键的 code 是 `Mouse0`，数字键是 `Digit1` 等。
- **不要设 `input.locked = true`**，否则真实的 `requestAnimationFrame` 循环也会推进游戏，和 `tick` 叠加。
- **NPC 碍事时**把它挪远并替换 `update`。
- 截图前 `waitForTimeout` 一小会儿，让真实循环画一帧。

新写的测试用 `tools/lib/test-kit.mjs`（#180）：`checker()` 计 PASS / FAIL，`installTick(page)` 在页面里装好 `tick`（顺序和 `main.js` 的游戏循环一样，含训练场靶子、Tab 战绩）、
`press` / `hold` / `release`、`aim(x, y, z)`（镜头对准一点），`done(g, kit)` 查报错、关浏览器、按结果退出。例子见 `tools/tests/weapon-basics.mjs`。

模板（老测试各自写了一份 tick，和下面一样；一次性的脚本放在仓库外的临时目录或 `tools/out/`；要留着反复跑的放 `tools/tests/`，见下文）：

```js
import { openGame } from '/home/donkey/direct-strike/tools/lib/game-page.mjs';
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
await p.evaluate(() => {
  game.ui.show(null);   // 隐藏所有界面，显示 HUD（只隐藏 #overlay 的话 HUD 也是藏着的）
  game.input.locked = false;
  game.startMode('waves');
  for (const b of game.bots.bots) { b.pos.set(30, 0, 30); b.update = () => false; }   // NPC 先挪开
  window.press = (c) => game.input.pressed.add(c);
  window.tick = (sec, step = 1 / 60) => {
    for (let t = 0; t < sec; t += step) {
      if (game.player.alive) game.economy.update(step);   // 顺序和 main.js 一样：economy 在 player、weapon 之前
      game.player.update(step, game.input); game.camera.updateMatrixWorld();
      if (game.player.alive) game.weapon.update(step, game.input);
      game.bots.update(step); game.grenades.update(step); game.hud.update(step, game.player);
      game.input.endFrame();
    }
  };
});

const r = await p.evaluate(() => { press('Digit3'); tick(0.5); return game.weapon.current; });
console.log(r === 'frag' ? 'PASS' : 'FAIL', '切到手雷', r);
await p.waitForTimeout(600);
await p.screenshot({ path: 'tools/out/frag.jpg', type: 'jpeg', quality: 85 });
await g.close();
```

`openGame` 还返回 `problems`（控制台报错列表），结束前检查它为空。

`tools/tests/asset-cache.mjs` 测按需下载和缓存：首页不下资源、HUD 不闪、进度和总大小、刷新后零请求、改一个文件只重下一个（#85）。

- 用 tick 推进时如果开着开发者模式，录下的时间是真实时钟，几秒的模拟会挤在一瞬间；要像真机一样的时间，
  每步设 `Game.DevLog._debug.simNow`（毫秒），用完设回 -1，见 `tools/tests/devlog.mjs`。
- 换弹、投掷这类按进度做的动作，可以按进度推进到某一点再截图，例如推到换弹进度 0.56 看新弹匣插入。
- 经济：`game.economy.money` 是钱，`game.player.position.copy(game.player.spawn)` 站进购买区，按 `KeyB` / `KeyF` 开经典 / 快捷菜单；
  菜单里点卡片：按卡片的 `getBoundingClientRect` 把差值加到 `game.input.mouseX/Y`，推一帧，再 `press('Mouse0')`（见 `buy-menu.mjs` 的 `pointAt`）。
  测试里直接 `bot.takeDamage(999, { part: 'head' })` 模拟击杀，`hit` 决定赏金类型（`explosion: true` 是手雷，`byBot: true` 不给钱）。

## 回归测试（一键全跑，#180）

```bash
tools/regress.sh                                 # 在执行机上把 tools/tests/ 跑一遍：GitHub 的 Mac 拆几份同时跑约 6 分钟，跑不成退 Colab（约 15 分钟）、再退 astra（约 40 分钟）
tools/regress.sh --only ladder,npc-nav           # 只跑几个；--skip 排除（参数原样给 run-tests.mjs）
tools/regress.sh --on astra                      # 指定执行机：gh | colab | astra | mac | local
tools/regress.sh --retry-failed                  # 仅复测最近一轮失败的脚本
tools/regress.sh --resume                        # 补跑最近一轮失败和未完成的脚本
node tools/run-tests.mjs --list                  # 看会跑哪些
```

`tools/run-tests.mjs` 逐个运行脚本。单个脚本每运行 30 秒，自动输出一次进度，包括序号和总数（不计跳过项）、脚本名、已用时间和超时上限、日志字节数、距上次输出的秒数。没有新日志时也会报告，静默本身不判失败。进度随标准输出传送，GitHub 分组的实时进度看对应的 Actions 作业日志。结束时打印通过或失败、项数、用时和失败的 FAIL 行。
完整输出在 `tools/out/tests/logs/<名字>.log`（执行机上跑的拷回 `tools/out/<gh|colab|astra|mac>/tests/logs/`，`regress.sh` 最后一行写明），汇总在 `summary.json`。有失败退出码 1。
在哪跑看 `tools/runners.conf` 的 `TESTS_ON`（现在 `gh colab astra`，#271、#284）：`regress.sh` 按顺序试，前一台没取得任何结果（开不了机、没登录、连不上、GitHub 没起任务、发现要付费）才换下一台；**测试失败就是失败**，不换机器重跑。
**复测和断点续跑（#379）**。每个工作树的最近一轮计划、逐项结果和尝试历史在 `tools/out/regress/checkpoint.json`。一般执行机每完成一个脚本写一次，GitHub 按收到的分组附件记录。失败的详细结果和已取回的日志另存到 `tools/out/regress/<本次编号>/`。新开一轮（包括 `--only`）会替换断点。一次补测后，执行机的 `summary.json` 只列这次运行的脚本。
- 有失败返回 1，同时报告缺项。只有部分结果时保留断点、返回 3。只有未取得任何结果且没有测试失败时才自动换机。参数错误返回 2。
- 补测自动沿用原执行机。代码快照含未提交改动和没有被忽略的新文件，变更后需重新跑。只复测失败项后仍有缺项时返回 3，可继续用 `--resume` 补齐。补测不能替代发布时的完整回归。
- 进程退出时没拿到本轮汇总，即使所有脚本都报过通过，也要检查回传；不能拿旧报告当通过。没有未完成项时不可续跑。

GitHub 的 Mac 怎么拆份、怎么触发、只用免费的，见 `tools.md` 的"GitHub 执行机"；Colab 怎么跑、Blender 什么时候装，见"Colab GPU"。
`tools/tests/` 里新加的 `.mjs` 自动进全跑，不用登记；只出图不判断的（`sandbag-ghost*`）、要特定环境只能手动跑的（`mac-link`：要从开发机真连 Mac，#199）、特别慢的、只能在某个平台跑的写在脚本开头的 `SUITE` 里。

**上线前自动跑**：`ship.sh`（`/deploy`）排上发布队、合并 `main` 之后、推送之前调 `tools/regress.sh` 跑全套，不过就停下、不推送；只改了文档跳过。
指定本次验证和回归共用的执行机可传 `tools/ship.sh --on <执行机>`，两项都须受该执行机支持。省略时各自按共享默认配置选择。
每个测试跑完就打一行（`✓ / ✗ 名字 几秒`），完整输出存 `tools/out/ship-regress.log`（#281）；Colab 那边的输出要 `PYTHONUNBUFFERED=1`，不然 `colab` 命令行接到管道时攒着不出。
哪台都没跑成时它会停下并提示：看 GitHub Actions 的任务页、查 Colab 登录（`colab --auth=adc whoami`）和 `ssh astra`，或者 `tools/regress.sh --on local` 在本机跑完，结果写进提交说明，再加 `--skip-tests` 重跑 `ship.sh`。

**发现新问题就补测试**（负责人定的规则，#180）：修 bug、或者在别的需求里撞见问题时，先判断这个问题能不能用脚本自动复现——
能复现的（逻辑、数值、状态、碰撞、界面流程）就补一条检查，放进相关主题的测试（没有合适的就新建一个），先看它在修之前失败、修好后通过；
复现不了的（真机手感、帧率、显卡相关的画面）在 PR 里写清楚为什么不补、开 `待确认` 让负责人真机看。
测试过时了（游戏按需求改了、测试没跟上）就在同一个 PR 里把期望值改对，数值尽量读 `config.js` / 地图文件，不写死。
**测试偶尔失败也要查**：多半是测试依赖了随机（NPC 随机横移、随机形象、随机等级数值）或真实时间。修法是把状态摆成固定的、按配置算上限，不要靠重跑。

## 贴片闪烁专项测试（#355、#358）

贴图后闪烁（几层面离得太近、深度缓冲分不清谁在前，镜头一动就一片一片地闪）出过两次（#313、#355），负责人定为研发时的**特别关注项**：
凡是往表面上贴东西（贴片、污渍、文字面片、叠在一起的面）、新做带贴片的模型、改模型的压缩方式、改贴片的画法，提交前都要过下面三条，全套回归测试里也有它们。

| 测试 | 查什么 | 怎么跑 |
|---|---|---|
| `tools/tests/decal-geometry.mjs` | 不开游戏，扫 `assets/maps/*/props/` 里所有模型：名字像贴片的材质都登记在 `graphics.decals.materials` 里；贴片离底下的模型面 0.8 毫米以上（坐标被量化就会失败）；哨所主楼、仓储站西楼的墙、楼板没有两层面叠在同一个平面上 | `node tools/tests/decal-geometry.mjs`，几秒，开发机上直接跑 |
| `tools/tests/decal-layers.mjs` | 开游戏查规矩：登记的贴片都不写深度、进半透明那一批、同一个深度偏移、`renderOrder` 是自己那一层的、不投影子；层的顺序 污渍 < 漆 < 破损 < 弹孔 < 0；同一个物体里的贴片三角面按离墙远近排好；朝污渍、破损贴片开枪照样留弹孔；中央平台的标记贴片不被污渍盖住 | `tools/run.sh node tools/tests/decal-layers.mjs`，astra 上约 3 分钟 |
| `tools/tests/decal-flicker.mjs` | 画出来查：固定机位把近裁剪面挪千分之几再画——画面上东西的位置不变，只有深度缓冲换了一种取整，成片变了的像素就是在抢深度。仓储站的单梯平台（#384）和货场的中央平台、砖墙、卡车、集装箱四面各一近一远（远的开镜），哨所主楼是攻方从南边的 13 个机位，仓储站西楼是中路、南北两头、后巷、屋里的 12 个机位（#389）。贴片上的像素是硬指标（每个机位不超过 25 个；底下的模型面自己在闪、透过贴片看到的不算）；道具本体的，哨所主楼和仓储站西楼是硬指标，货场的只打印（#357） | `tools/run.sh --on gh node tools/tests/decal-flicker.mjs [--map yard\|outpost\|depot]`，优先用免费的 GitHub Mac |

做新东西时：
- 新模型带贴片：贴片单独一个材质，登记进 `graphics.decals.materials`，先过 `decal-geometry`；再把它的类型加进 `decal-flicker.mjs` 的道具清单（货场的自动四面各一近一远；要指定机位的照哨所的写法），看标红的截图（红 = 贴片上的，橙 = 道具本体的）确认没有成片的红。
- 怎么画才不闪，规矩在 `architecture.md` 的"贴片和顶点色的几个坑"：三层、层和层之间靠画的先后、贴片只对模型面比深度、大模型坐标不量化、模型面同一平面只留一层。
- 真机的深度精度和测试机不一样，过了测试也要开一条 `待确认` 让负责人真机看一眼。

## 性能预算（#180）

`tools/tests/perf-budget.mjs` 在全跑里，超了就失败、上线被拦下。上限写在脚本开头的 `BUDGET`（带定上限时的实测）：

| 项 | 上限 | 定的时候 | 怎么量 |
|---|---|---|---|
| 打开网页下载 | 1800 KB | 1538 KB | 到首页能点为止请求的文件，按原文件大小加（线上 gzip 后更小） |
| 进入对决再下载 | 150000 KB（负责人定，#301；原来 50 MB，#222） | 26780 KB | 点"进入战斗"后请求的文件，含开打后后台预载的其余 NPC 形象（不影响开打等待） |
| 一帧三角面 | 150 万（按基准机器定的临时数，#301；原来 45 万） | 30.8 万（#283 之后，明细 `performance.md`） | 对决里 4 个机位各画一帧（世界 + 手里的枪），取最大。**不算 NPC**（#224）：对决里 NPC 出生点随机，进不进镜头一个人加阴影差 6 万多面，同一份代码量出 60.7 ~ 67.4 万、时过时不过 |
| 一帧绘制次数 | 1000（#301；原来 500） | 425 | 同上 |
| Mac 上帧率 | Mac mini ≥ 50；GitHub 执行机 ≥ 10（#284） | Mac mini 60（无头浏览器封顶）；GitHub 执行机 16.8 | 对决里真实循环跑 5 秒；只在 Mac 上查。GitHub 的虚拟 M1 和别人共用硬件、机器之间能差 70%，门槛只拦成倍的退步；Colab 的数字跳得厉害、开发机和 astra 是软件渲染，都只打印 |

**上限按基准机器定**（基础款 Apple M3、16 GB，`decisions.md`，#301）：真机录像（上传编号 `20261211-072955-5abc0a`）在接近 4K 的画面下，一帧 30 万面、425 次绘制稳定 60 帧，每帧 CPU 只用 1.3 毫秒。
下载和绘制次数的上限有依据；三角面的 150 万是临时数——帧率被刷新率封顶，显卡余量没量出来，接近上限前先量（对决 / 小队对战的真机录像，或者做压力测试）。上限是上限不是目标。

三角面和绘制次数不算 NPC（#224），不随 NPC 的随机形象、枪和出生点浮动。加东西超了：先省（压缩贴图、减面、合并绘制），省不下来和负责人商量调上限，改了写进提交说明。
帧率这一项只能拦下明显的退化；影响性能的改动照样要按 `workflow.md` 的第 2 步用 `tools/fps.sh` 和 `main` 比。

## 留在仓库里的测试

需要反复跑的测试放 `tools/tests/`，按主题起名，登记到下表（放进去就自动进全跑），PR 的验证里写上跑过哪个。
**单个测试在默认执行机上跑**：`tools/run.sh node tools/tests/xxx.mjs`（现在是 astra，`tools/runners.conf`，#271），开发机的 CPU 留给写代码。
**并行交给 `run.sh`（`astra.sh` / `mac.sh`）**：它们按槽位限流（Mac 同时 3 个、astra 2 个，#253，满了排队，`tools.md` 的"astra"），几个会话各跑各的就行；**开发机上别自己并行**：没有 GPU，软件渲染一张截图在负载高时要上百秒，几个 Chromium 一起跑会互相拖到超时（#90 踩过）。Mac 上量帧率的（全套回归、`perf-budget`）自动独占 Mac，astra 上不独占（#271）；带截图多的测试 `timeout` 给到 600 秒以上。截图写到 `tools/out/tests/`（不入仓库）。
失败时退出码非 0。

**各执行机上的情况**（#180、#271、#284）：全套在 GitHub 的 Mac 上拆 5 份同时跑，从推送到出结果 5 分半、全部通过，是现在上线前的标准；Colab（T4）上约 12 分钟（加开机装环境 3 ~ 6 分钟）；Mac mini（暂时下线）上约 3 分钟。几处是按平台分开处理的：
- `deploy-lock`：只在 Linux 跑。测的是开发机上的发布排队锁（`flock`，macOS 没有），发布只在开发机上，Mac 上记"跳过"。
- `input-focus`：macOS 上的无头 Chromium 不批指针锁定（新旧无头模式都一样），在 Mac 上用模拟的锁定（请求就锁上、照样发 `pointerlockchange`），测的是游戏自己的流程；真的锁定在开发机 / astra 上跑。
- `devlog`："录画面卡住时自动关闭"只在软件渲染（开发机、astra）下会卡住、触发保护；真 GPU（Mac、Colab）上改成查"录得动、保护没误触发"。
  测试先起 `server/api.py` 再开页面，要等它连得上再往下走（最多 20 秒）：原来固定等 0.8 秒，GitHub 的 Mac 上 Python 冷启动偶尔更慢，页面连不上（#284）。
  "sample 不分配内存"最多量 3 次取最小：astra 上偶尔一次冒出约 4 万字节（V8 中途重新编译这类一次性分配），真要每帧分配会次次超（#271）。
- `real-sfx`：macOS 解码 mp3 的峰值略高（`mag-in`、`rack-forward` 1.07 / 1.11），峰值上限放到 1.15。
- `mapkit`：要 Blender。astra 的 Blender 在容器里，只看得见 `~/blender/` 下的文件，读不到测试目录，`regress.sh` 在 astra 上自动跳过它；
  GitHub 的 Mac 和 Colab 上只在改了地图工具 / 地图相关文件时装 Blender 跑它（`tools.md`）；开发机和 Mac mini 上照常跑。
- `hit-reaction`（#257、#384）：NPC 重置位置后，模型在下一次同步前仍在旧位置。测试把上一帧固定在重置点以北 25 厘米，在同一帧调用 `applyFlinch` 前后测头部沿弹道的位移，排除传送和走路动画。
astra 上整套约 39 分钟（大多数一个 40 ~ 100 秒），只在 GitHub 和 Colab 都跑不成时用。

| 脚本 | 测什么 |
|---|---|
| `tools/tests/buy-ux.mjs` | #33：买的那一下不切枪、关了菜单再按槽位键切过去；购买区的购物车图标（亮 / 灰 / 收起）；买成功 / 买不了 / 区外按 B 的音效和动画回应 |
| `tools/tests/fixed-buy.mjs` | #345（哨所）：每队两个固定购买区，圈心站得住、看不到中央平台和对面出生点；本队的能买（不在出生点也行）、对方的不能买也不显示，出生点照旧；楼内那个二楼不算；对决没有固定购买区；弹药不足的提示（走出购买区没带备弹、枪里剩不到三分之一、买了收起、投掷物 / 阵亡 / 训练场不提示） |
| `tools/tests/ingame-buy.mjs` | #90：出生只有手枪、主武器切不过去；F 菜单在左侧、没光标、开着照样转视角开枪；全套买上次那把主武器 + 子弹、买完关、扣钱对；中弹关 F；B 买另一把主武器替换、记成上次；死了掉主武器、重生补钱又买得起；训练场免费；NPC 一定有主武器、形象随机 |
| `tools/tests/key-conflict.mjs` | #94：存档里 buy 是 F、新加的 quickBuy 默认也是 F → 读改键时 F 归快捷购买、B 菜单退回 B；默认键也被占了就不绑定；没冲突的改键原样保留；按 F 开快捷菜单、按 B 开经典菜单 |
| `tools/tests/buy-menu.mjs` | #81、#90：B 经典菜单（四个分类、卡片上的现有 / 上限和"手上"、先选分类再选商品、退格、鼠标点、买完不关）；B 开着光标不转视角、按住开火不打、滚轮不切枪、能走；F / B 之间直接切；"上次"套餐的记录和买回 |
| `tools/tests/mapkit.mjs` | #115：Blender 地图工具打包、装进临时 Blender；打开 yard 再导出逐字节相同；模拟挪、转、复制、加点位后导出的字段；改过的地图过 map-check；游戏里载入本地地图、平台碰撞跟着挪、上传原文、换回；旧格式不载入。`--ui` 在虚拟显示器里截 Blender 界面、每种东西的面板都画一遍，`--render` 渲染预览图。要几分钟 |
| `tools/tests/reload-nade-economy.mjs` | #1：自动换弹、换弹中切枪、手雷两道保险、经济（赏金、上限、购买、补给） |
| `tools/tests/economy-ammo.mjs` | #7：开局 / 重生的钱、限量子弹（打空不换弹、空响）、买子弹和上限、波次补给、NPC 打空跑开、训练场无限 |
| `tools/tests/devlog.mjs` | #2：开发者模式的解锁、录制开销和零内存分配、事件、录画面的自动关闭保护、上传（含"附带设备信息"勾与不勾，#17）、分析脚本 |
| `tools/tests/sandbag-ghost.mjs`、`sandbag-ghost-rec.mjs` | #133：站在沙袋墙前平移、转头，连续截图 / 用 MediaRecorder 按 60 帧录画布（要真 GPU：`tools/mac.sh node …`，Mac 暂时下线期间不跑），查移动时的画面问题。不判断通过与否，看输出的图和视频 |
| `tools/tests/npc-grenade.mjs` | #5：引信从出手算、手雷按露出部位算伤害、推算玩家位置、听枪声、NPC 预演丢雷的准度、雷不卡在 NPC 身上 |
| `tools/tests/npc-nav.mjs` | #92：NPC 寻路。卡车和集装箱拼的死角（关掉寻路的对照只记录不判定），开着寻路能绕出来；箱顶（#141、#144）：玩家在 C4 / C5 顶上，搜索和巡逻都爬梯子上去；#92 原来的复现（从 (0,0) 掩体里出发）；路线每段走得通；能算到平台顶上；随机 16 对点都走得到。测试里把 `reachedSpot` 换成"真走到 1 米内"，原逻辑 5 米内看得见就算查看过 |
| `tools/tests/decal-layers.mjs` | #313、#358：贴片分层的规矩和弹孔，见上面的"贴片闪烁专项测试"。截图在 `tools/out/tests/decal-layers/` |
| `tools/tests/decal-flicker.mjs` | #355、#358：两张地图带贴片的道具和哨所主楼画出来不闪，见上面的"贴片闪烁专项测试"。截图在 `tools/out/tests/decal-flicker/` |
| `tools/tests/decal-geometry.mjs` | #355：所有道具模型的贴片几何（离底面够远、写深度的贴片不搭接），见上面的"贴片闪烁专项测试" |
| `tools/tests/truck.mjs` | #155、#268：军用卡车用模型、大小位置对、挡人的方块 2.5 × 7.1；篷布、驾驶室、保险杠、车轮挡子弹，车底和车顶上方打得过去；货斗里有货。截图 `tools/out/tests/truck/`（车头 3/4、贴着车头、侧面、车尾远近） |
| `tools/tests/depot.mjs` | #384、#386 仓储站，走西楼内外梯、检查外梯挡板高度、破口两侧通行、中央缺口掉落与射界，验证平台东侧上台、西侧无梯和弹药箱掩护。 |
| `tools/tests/outpost.mjs` | #324、#329：哨所地图（`openGame({ mapFile })`）。借用货场素材、场地往东往北扩、`assault` 和守位 / 入口都在；玩家走室内楼梯上二楼、走东侧外楼梯上到平台进二楼，护墙跳不上去、从地面翻不进楼梯，二楼西墙没有门洞（#341）；爬北墙的高梯从豁口翻进二楼不掉血，从豁口、二楼、碎楼板上怎么跳都上不了屋顶；雷从 C11 箱顶能平着扔进洞、从地面只能高抛；摔伤（箱顶、二楼掉血腿软，平台不掉，摔不死，NPC 一样）；寻路（室内楼梯、东侧外楼梯、高梯、跳进豁口，有梯子不往下跳）；小队对战 3v3、守方出生在楼里（含二楼）、备用点和中路的顺序；NPC 守方占守位不出楼、听到楼外枪声只换位置，攻方 7 个入口都会挑、能进楼、能走豁口；首页选地图（点了刷新、换回来）。#333：二楼所有站得下的位置都看不到东路、看得到西路和中路靠西的一半（西南角炸开的坑）和楼的正侧面；站在坑沿的人从脚到头都露着（北沿对中央平台，东沿对西路、楼前），坑里踩空掉到一楼、掉血不死，一楼踩着碎块、从西门外和南墙外助跑起跳都上不了墙头和二楼，楼梯口看得到坑沿的人；走廊里面看不到、走得通、从 C4 箱顶跳不上顶；攻方去东 / 西门先穿同侧走廊（`pickLane`：去正门的不绕、中段出发的不回头），NPC 真的从走廊里走过去再进楼。顺手拍首页预览图 `outpost-preview.png` 和十一张截图；#353：大厅两根柱子 1.2 米见方、贴着站窗外看不到，室内楼梯的护墙（上半段封到楼板底、下半段是下蹲掩体的高度）让院子里看得到下楼的人的位置比没有护墙少四分之三以上，从大厅翻不过护墙 |
| `tools/tests/ladder.mjs` | #144：地图里 4 道梯子、C6 和 C7 + C8 对调；玩家每道梯子平视按 W 爬上去迈上箱顶，箱顶按 S 退下挂上梯子爬下来（不是摔），挂着不动、看上 / 看下 / S 的方向、蹲着慢，空格跳下、A / D 挪出去掉下；梯子上散布按跑动、能开枪、不能换弹扔雷；NPC 搜索和巡逻爬四道梯子上箱顶、从箱顶下来。截图 `ladder-player` / `ladder-npc` |
| `tools/tests/npc-cover.mjs` | #223：五个形象都有下蹲、蹲走、跳的动作，蹲下头的判定盒顶 < 1.2 米；寻路有跳的边，NPC 跳上轮胎 T1 走过去；掩体点；NPC 躲到 SB2 后面蹲下（玩家看不到它的头和眼睛）、站起来开枪、再蹲回去；站立掩体探身打；找一次掩体的耗时。截图 `tools/out/tests/npc-cover-*.jpg` |
| `tools/tests/npc-models.mjs` | #222：`loadout.npc` 每个形象都能下载、骨骼和判定盒齐全、有 Idle / Walk / Run、头骨离地 1.45–1.85 米、面朝 -Z、动画两帧之间没有突变（< 30°）、量出的走 / 跑速度正常。截图在 `tools/out/tests/npc-models/` |
| `tools/tests/npc-loadout-scan.mjs` | #54（玩家要"看不见"时停在地图外、不推 `player.update`，否则掉出地图被拉回出生点、被 NPC 看见）：NPC 随机挑 loadout 里的枪、手上是 glb 枪模、数值和枪声按那把枪；巡逻边走边张望；听到枪声直奔（#377，测试固定声源、清空投掷物，在到达查看范围前测速度）；搜索去推算位置和附近看不到的点（在选点时取视线，避免同帧移动越过墙角）。截图看 NPC 的手握没握在枪上 |
| `tools/tests/levels.mjs` | #397：关卡模式。首页默认选关卡、每关一个按钮、不单独选地图和对手；开局按关卡表出第一批；打死一批隔 `batchPause` 秒出下一批、出在远处、最后一批只出差的那几个；NPC 的雷炸死的不算；阵亡清零、不结算；够定额过关、进度存浏览器、结算有"下一关"，阵亡次数比击杀多也不判失败；下一关同地图直接开，别的地图刷新页面（不弹"确定离开"）后首页选着下一关 |
| `tools/tests/squad.mjs` | #187：小队对战开局（队友在身边、头顶标记，敌人在对面）；队友阵亡后头顶标记马上消失、重生的有（#210）；队友身上有识别灯、敌人没有，朝你的灯才有光晕，阵亡就灭，头顶箭头近处变淡、远了全亮（#190）；玩家打不到队友；队友和敌人面对面用枪互打（隔离投雷，重生队列清空当帧取样）、击杀给对方那队加分、不出你的击杀图标、倒计时重生；友军伤害关着（雷和子弹）；队友跟着你跑；你被打死敌方加分、先到杀数分胜负；对决和波次的 NPC 都是敌人。截图 `squad-start` / `squad-hud` |
| `tools/tests/squad-spawn.mjs` | #191、#203：小队对战的出生规则。人数上限 = 自家出生点数 − 1；自家每个出生圈里看不到中央平台和对面出生区；只在自家那头随机挑、避开敌人看得见 / 近处 / 队友站着的点，自家都不安全退到中路、绝不去敌方那头；保护 3 秒，出圈、开枪、扔雷、跳起来结束（对决照旧 1.2 秒、出圈不结束）；NPC 出生都站在自己的圈里（#201）；保护中半透明、子弹穿过（玩家和队友都挡不了子弹）；NPC 不打保护中的你。#203：购买区和对决一样大、出了无敌光柱还能买，地上有购物车标识；保护中的每个人出生点上一根光柱（不跟人走、结束散掉、重生再立），小队对战不罩护盾外壳、对决没有光柱；开局 30 次没有 NPC 一出生就丢保护（#202）；分出胜负后光柱照样散掉、不定格。截图 `squad-spawn-ghost`、`squad-spawn-field`（旁观）、`squad-spawn-field-fp`（站在光柱里） |
| `tools/tests/npc-engage.mjs` | #216：玩家蹲在敌方出生点，NPC 重生避开那一带、直接去找他；记忆不透视、玩家死过就作废；绕路点避开上次死的方向、走得到；没有线索时按出生规则一个个点查、不闲逛；阵亡期间的枪声、跑 / 走 / 蹲的脚步声；看队友开枪的方向、不读他的目标；弹道擦身知道从哪打来；看见队友尸体才知道危险，换方向进攻、路线绕开；玩家重生避开杀他的 NPC；我方队友跟着玩家、波次没有线索时巡逻 |
| `tools/tests/npc-skill.mjs` | #154：五个等级逐级变强（散布、反应、视野、转身、瞄头）；平庸 ≈ 原来的 NPC；首页选的等级用在对决和波次（波次每波 + `waveStep`）；地图外空地用相同随机序列实测各等级站着 / 跑动的命中率、爆头率、开第一枪的时间；首页对手按钮和雷达图。截图 `npc-skill-home` |
| `tools/tests/hit-fx.mjs` | #116：准星没有 X；打中身体闪红强度按 `hitFx.flash`、入口 + 出口两团血雾；两种形象各爆头一次，头盔 / 面罩从头上飞出、往上再顺着子弹方向、落地停住、尸体消失时移除；远处血雾放大。截图 `tools/out/tests/hit-fx/` |
| `tools/tests/hit-reaction.mjs` | #60：玩家中弹镜头上抬歪向一侧再回正、硬直走不动打不出、硬直后免疫、手雷硬直按伤害；四角溅血、血条那一截留着再缩；NPC 硬直不开枪、往后缩 |
| `tools/tests/input-focus.mjs` | #6：先锁鼠标再全屏、锁定被拒自动重试、全屏接管键盘后短按 Esc 只暂停、失焦和 ⌘ 后按键放开并自动暂停（开发机上约两分钟） |
| `tools/tests/real-sfx.mjs` | #45：录音全部下载解码、起音在开头、结尾没有"咔"（#264）；开枪按选的枪放录音、NPC 和爆炸越远越闷越轻、远处手雷叠远爆录音；手雷跨过 `fragFar` 响度不突降、45 米外不比同距离 NPC 枪声轻，全频和模拟小扬声器（200Hz 高通）各量一次（#272）；空枪换弹四段按顺序响；没下完时退回合成声；枪声响度下限、总输出不削顶（#260）；弹着点、弹壳、子弹擦耳、倒地、脚步接线（#264）；中弹按掉血分四档、连发合并成一次、被击毙放重击 + 惨叫 + 倒地且不叠中弹声、NPC 中弹按距离（#266）；自己开枪的录音收得干脆、不拖尾（#274） |
| `tools/tests/map-materials.mjs` | #50：地图的 PBR 贴图和环境光 HDRI 加载成功并用上、按真实尺寸铺；从几个固定机位截图看地面和水泥墩的质感（`tools/out/tests/map-materials/`） |
| `tools/tests/weather.mjs` | #77：默认晴天；点首页按钮切到阴雨傍晚后天空贴图、环境光、曝光、雾、湿地面、多撒的水洼都换上，设置存下来；切回晴天全部还原。两种天气下截图看 12 / 25 米外的 NPC 能不能看清（`tools/out/tests/weather/`） |
| `tools/tests/sniper.mjs` | #110：买狙击枪、枪模四个部件；不开镜没准星；右键开镜的视野、灵敏度、移动速度、镜框、散布；开枪退镜、拉栓、拉完回镜；身体一枪死；换弹 / 切枪 / 死了退镜；子弹价格；NPC 不拿。截图 `sniper-hip` / `-scope` / `-bolt` / `-reload` |
| `tools/tests/event-fx.mjs` | #162：对决计分牌（进度格数、对手的枪 / 重生倒计时、得分放大、赛点）；玩家盾牌亮着 → 裂开，NPC 护盾外壳罩着 → 散掉拿掉（散的时候被打死也散完）；爆头 / 手雷 / 被自己的雷炸死的击杀图标、赏金飞向钱数；被击杀的去色、镜头转向杀手、菱形框、对手卡片（名字、标签、枪、血量、互相打中、头像、圆环）；决胜一击的胜利徽章和进结算；波次条幅、每个敌人一格、清空。截图 `tools/out/tests/event-fx/` |
| `tools/tests/arm-wrist.mjs` | #3：每把枪、换弹中、三种投掷物的手腕相对绑定姿势弯折不超过 `wristMaxBend`、没有扭转；#11：步枪左手肘不在画面中间、小臂从画面下方伸出 |
| `tools/tests/player-move.mjs` | #180：走、跑（CapsLock）、慢走（Shift，和 CapsLock 一起按慢走优先，#277）、蹲（Ctrl）的速度和眼睛高度，跳的高度和落地，撞集装箱停在箱壁外 |
| `tools/tests/browser-keys.mjs` | #277：对局里 Ctrl+R / D / W、F5、Alt 被拦下，普通按键和首页不拦；对局中、暂停时关页面先确认，首页不确认；Shift 慢走没有脚步声、NPC 听不到。Keyboard Lock 拦不拦得住 Ctrl+W 无头浏览器测不了，要真机试 |
| `tools/tests/penetration.mjs` | #102：子弹穿透的算账（木板按 enter + 厚度 × perMeter 扣、实心正面打不穿、擦角能过、网、地面、油桶按枪分档），地图上的东西分类对（油桶 barrel，弹药箱堆、集装箱、砖墙、沙袋 solid），玩家 / NPC 隔着木板打中按比例打折、隔着实心打不中，NPC 隔墙扫射（木板后面扫、打得到、扫完去搜；实心墙后面不扫） |
| `tools/tests/head-priority.mjs` | #326：乌克兰士兵、特种兵背对玩家举枪，从背后平射一片射线：头部判定盒确实有一截被别的盒子挡在前面，穿过头部判定盒的全部算头，没穿过的按原来的部位算；朝被挡住的一点真的开一枪，伤害是爆头的 100；`preferHead`（NPC 打 NPC 也用）交点里有头就取头 |
| `tools/tests/weapon-basics.mjs` | #180：头、身体、腿的命中部位和伤害（步枪、手枪），步枪连发射速和扣子弹、每发的散布和上跳、停火恢复，手枪半自动，AK 和 M4 只换外观。射速现在被帧率拖慢（#184），修好前按"不少于 8 发"查 |
| `tools/tests/grenade-fx.mjs` | #180：闪光闪 NPC（被闪不开枪、箱子挡着不闪）、闪玩家（正对比背对久），烟雾挡视线、散了恢复，手雷伤害随距离衰减、脚下必死 |
| `tools/tests/ui-flow.mjs` | #180：首页选杀数 → 简报 → 战斗 → Tab 战绩 → 暂停 → 打满杀数结算"胜利" → 回首页；波次清一波回血、下一波多一个、阵亡结算（首页不显示，直接开）；首页没有波次、存不进波次；训练场没有靶子和 NPC（#239）；视野设置 |
| `tools/tests/home-menu.mjs` | #201：停在首页、还没创建游戏时，逐个点模式只有那条亮、右边选项跟着换；每个模式存着刷新网页，首页正常打开、还是那条亮 |
| `tools/tests/map-layout.mjs` | #180：`maps/` 每张地图跑一遍 `tools/map-check.mjs`（点位不卡、走得到） |
| `tools/tests/perf-budget.mjs` | #180：性能预算（见上面"性能预算"） |
| `tools/tests/tires.mjs` | #219、#224：轮胎障碍物用模型、不超过 0.72 米、两侧留路、重开一局摆法一样 |
| `tools/tests/deploy-lock.mjs` | #263：发布排队锁。临时锁文件上同时起 3 个任务严格一个接一个、后来的打印"⏳ 发布排队"；拿着锁的进程里再调用不死锁；排队超时报错、不执行命令。纯 bash，约 10 秒 |
| `tools/tests/claude-guard.mjs` | #371：硬规矩的强制检查（`.claude/hooks/guard.mjs`）。每条规则该拦的拦、该问的问、长得像的正常命令放行；按 hook 的方式真跑一遍；`.claude/settings.json` 没写坏、接上了 hook。纯 node，1 秒 |
| `tools/tests/cover.mjs` | #224：下蹲掩体蹲着被挡住、站起来露出来（`maps.md` 的"掩体和障碍物"） |

```bash
node tools/tests/reload-nade-economy.mjs
```

## 什么测不了

- 帧率：开发机和 astra 上的数字不可信；要比较改动前后的性能，用 `tools/fps.sh` 和 `main` 比（GitHub 的 Mac 上两边交替量固定机位画一帧的毫秒数，差 3% 以内算误差；跑不成退 Colab，10% 以内算误差。`tools.md` 的"比帧率"，#271、#284）。
- 玩家电脑上的帧率、卡顿、真实手感：要在有显卡的电脑上用浏览器试玩。负责人试玩时打开开发者模式录下来上传，开发用
  `tools/devlog/analyze.mjs` 看（`devmode.md`）。
- 录 WebGL 画面：无头 Chromium + 软件渲染下会卡住出帧、录出来是空的。
- 指针锁定：无头环境里 `requestPointerLock` 能成功，但模拟不了"玩家按 Esc 让浏览器退出锁定 / 全屏"和系统快捷键抢焦点，这些要真机确认。
- Safari：目前不支持，也没测。
