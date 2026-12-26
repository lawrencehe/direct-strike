# assets-src：资产母版和加工脚本

游戏加载的成品在 `assets/`（整个目录发布到线上）；这里放生成成品要用的东西：加工脚本、参考图、底模、原始文件。不发布。
两边路径一一对应：`assets/X/名字.glb` 的母版在 `assets-src/X/名字/`。授权和署名在 `assets/LICENSES.md`，素材规则在 `docs/art-sources.md`。

## 每个资产一个目录（#136）

```
assets-src/<分类>/<名字>/
├── build.py / build.sh   加工脚本：从 base/ 或 raw/ 生成成品（可重复跑）
├── tripo.json            AI 生成的任务记录（Tripo 的任务号、模型版本、参数），有就放
├── ref/                  参考图（负责人给的图、AI 生成时用的图、生成方给的预览图）      → 进 git
│   └── gen/              AI 生成参考图的提示词和记录（README.md），原图在 raw/ref-gen/    → 进 git
├── base/                 整理过、脚本直接读的底模（摆正、缩放、减到几万面，几百 KB）  → 进 git
└── raw/                  原始文件：下载的模型 / 贴图 / FBX、AI 的原始输出、录音素材库  → 不进 git，在云盘
```

- **`raw/` 一律不进 git**（`.gitignore` 的 `assets-src/**/raw/`），放在云盘 `assets-raw/` 的同一路径下，清单是本目录的 `raw.md5`（进 git，`tools/drive.sh push` 自动重写）。
  新的 worktree 或别的机器要跑加工脚本时先 `tools/drive.sh pull <前缀>`，例如 `tools/drive.sh pull models/gun/m4`；`tools/drive.sh status` 看缺什么。
  加了或改了原始文件：`tools/drive.sh push <前缀>`，再提交 `raw.md5`。云盘的配置和规则见 `docs/tools.md` 的"云盘"。
- 脚本生成的中间母版（未压缩的 glb、烘焙图）放 `tools/out/` 或脚本旁边（`.gitignore` 里列了），随时能重新生成，不备份。
- 还没接进游戏的备选模型也按这个结构放这里，不放 `assets/`（`assets/` 整个发布）。
- 地图共用的东西放地图目录：`maps/<地图>/fetch_textures.py` 和它下载的 `raw/`（Poly Haven 原图）；道具的公共脚本放 `maps/<地图>/props/`（`build.sh`、`lib.py`、`rebake.py`、`tripo_fix.py`）。

## 资产总表

"原始文件"都在各自的 `raw/` 里（云盘），"能否重来"指云盘丢了怎么办。

| 成品（`assets/` 下） | 母版目录（`assets-src/` 下） | 加工 | 原始文件（raw/） | 能否重来 |
|---|---|---|---|---|
| `models/gun/ak47.glb` | `models/gun/ak47/` | `build.py` → `tools/glb.mjs optimize` | `ak47-sketchfab.glb`（Sketchfab） | 重新下载（链接在 LICENSES.md） |
| `models/gun/m4.glb` | `models/gun/m4/` | 同上，另用 `../gunlod.py` 减面、加 NPC 用的低面数网格 `lod`（#238） | `m4-download.glb`（57 MB，同事提供） | 只有云盘这一份 |
| `models/gun/sg.glb` | `models/gun/sg/` | 同 M4 | `sg-handgun-download.glb` + `sg-handgun/`（FBX、贴图，共 194 MB，同事提供） | 只有云盘这一份 |
| `models/gun/pistol.glb` | `models/gun/pistol/` | `build.py`（减面、拆件、`../gunlod.py` 加 `lod`；490 万面开发机内存不够，在 astra 上跑，`docs/performance.md`）→ `tools/glb.mjs optimize --texture-size 2048` | `classic-steel-pistol.glb`（34 MB，负责人购买，Tripo 生成的单网格；云盘 `refer/guns/` 也有一份） | 只有云盘这两份（#106） |
| `models/gun/sniper.glb` | `models/gun/sniper/` | `build.py` | `model.glb`（Tripo，任务号见 `tripo.json`）；参考图在 `ref/` | Tripo 重新生成要花积分，形状会变 |
| `models/arm/arm.glb` | `models/arm/arm/` | 直接 `tools/glb.mjs optimize --texture-size 1024` | `arm-sketchfab.glb`（H.John，CC0，没有登记链接） | 只有云盘这一份 |
| `models/human/init_soldier.glb` | `models/human/init_soldier/` | `build.sh`：加三段 Mixamo 动作（下蹲、蹲走、跳，#223）→ 删 TPose 后压缩；中间产物 `tools/out/init_soldier/full.glb` 是别的形象的动画来源 | `init_soldier.glb`（three.js 示例）、`mixamo/*.fbx`（Mixamo 下载，编号在 `build.sh`） | three.js 仓库里有；Mixamo 动作用 `tools/mixamo.mjs` 重新下载（令牌找负责人要） |
| `models/human/ukrainian-soldier.glb` | `models/human/ukrainian-soldier/` | `build.sh`（转向、移植动画、修材质、压缩） | `ukrainian-soldier-download.glb` + `source/`（FBX）+ `textures/`，共 120 MB，同事提供 | 只有云盘这一份 |
| `models/human/field-soldier.glb` | `models/human/field-soldier/` | `build.sh`：`../tripo_prep.py`（转向、缩放、A 字摆成 T 字）→ `rig.sh add-anim` ×6 → `glb.mjs optimize` | `inbox-original.glb`（负责人 Tripo Studio 生成，1 万面）、`rigged.glb`（Tripo 绑骨，任务号见 `tripo.json`） | 绑骨花 Tripo 积分；原模型只有云盘这一份（#222） |
| `models/human/tactical-soldier.glb` | `models/human/tactical-soldier/` | `build.sh`（`clean.py` 合并顶点后交 Tripo 绑骨）：`../tripo_prep.py`（转向、缩放、A 字摆成 T 字）→ `rig.sh add-anim` ×6 → `glb.mjs optimize` | `inbox-original.glb`（负责人 Tripo Studio 生成，1.9 万面）、`rigged.glb`（Tripo 绑骨，任务号见 `tripo.json`） | 绑骨花 Tripo 积分；原模型只有云盘这一份（#222） |
| `models/human/future-soldier.glb` | `models/human/future-soldier/` | `build.sh`（先 `prep.py` 减面再交 Tripo 绑骨）：`../tripo_prep.py`（转向、缩放、A 字摆成 T 字）→ `rig.sh add-anim` ×6 → `glb.mjs optimize` | `inbox-original.glb`（负责人 Tripo Studio 生成，480 万面减到 2 万面）、`rigged.glb`（Tripo 绑骨，任务号见 `tripo.json`） | 绑骨花 Tripo 积分；原模型只有云盘这一份（#222） |
| `models/gear/iff-light.glb` | `models/gear/iff-light/` | `build.py`（纯脚本建模，敌我识别灯 #190），入口 `build.sh` | 没有 | 脚本重新生成 |
| `maps/depot/props/central-platform.glb` | `maps/depot/props/central-platform/` | `maps/yard/props/build.sh depot-platform`（仅东梯，写入碰撞，#384），再跑仓储站 `build.py` 同步单文件版 | 同货场中央平台 | 从脚本重建 |
| `maps/depot/props/depot-building.glb` | `maps/depot/building/` | `maps/depot/build.sh`：和哨所主楼共用 `maps/outpost/building/build.py`，这栋楼的配色、断口、模板字在 `building/config.py`（#389）；贴片的图由 `building/decals.sh` 处理到 `ref/tex/` | codex 原图 `raw/ref-gen/codex/`（深蓝掉漆、模板字；`decals.sh` 还要哨所主楼的那批原图） | 不需要（`ref/tex/` 够用） |
| `maps/yard/props/container*.glb`、`jersey.glb`、`ladder.glb` | `maps/yard/props/` | `container.py`、`jersey.py`、`ladder.py`（纯脚本建模，直梯 #144），入口 `build.sh` | 用 `maps/yard/raw/` 的 Poly Haven 贴图 | 脚本自动重新下载 |
| `maps/yard/props/sandbag.glb` | `maps/yard/props/sandbag/` | `prep_triposg.py`（raw → base）→ `build.py`（垒墙、烘贴图），入口 `build.sh sandbag` | TripoSG 原始输出 `reference-*-s*.glb`（每个 20 MB）、抠图结果；底模 `base/`、参考图 `ref/` 在 git | 按同样的图和种子在 Colab 重新生成（#132） |
| `maps/yard/props/ammo-box.glb` | `maps/yard/props/ammo-box/` | `build.py`（脚本建箱子、码堆、查不透、拼图集，#283），入口 `build.sh ammo` | codex 原图 `raw/ref-gen/codex/`（处理过的 `ref/tex/` 在 git，提示词在 `ref/gen/`） | 不需要（`ref/tex/` 够用） |
| `maps/yard/props/brick-wall.glb` | `maps/yard/props/brick-wall/` | `build.py`（脚本建墙、顶点色做旧、摆贴片，不烘贴图，#283、#301），入口 `build.sh brick`；贴片的图由 `decals.sh` 从 codex 原图处理到 `ref/tex/`（污渍用中央平台那几张原图，散砖的图从 `maps/yard/raw/` 的砖贴图里裁） | codex 原图 `raw/ref-gen/codex/`（`decals.sh` 要用；处理过的 `ref/tex/` 在 git，提示词在 `ref/gen/`） | 不需要（`ref/tex/` 够用） |
| `maps/yard/props/central-platform.glb` | `maps/yard/props/central-platform/` | `build.py`（脚本建模、烘贴图，同时写出碰撞 `colliders.json`，`tools/mapkit/sync-platform.mjs` 同步进地图，#283），入口 `build.sh platform`；贴花、伪装网、配电箱门板的图由 `decals.sh` 从 codex 原图处理到 `ref/tex/`（#300） | 旧的 Tripo `model.glb`（不再用）；codex 原图 `raw/ref-gen/codex/`（`decals.sh` 要用；处理过的 `ref/tex/` 在 git） | 不需要 |
| `maps/yard/props/ammo-crate.glb` | `maps/yard/props/ammo-crate/` | `build.py`（`../rebake.py`：凸包低模 400 面，贴图从高模烘，#238），入口 `build.sh crate`；只用在卡车货斗里（地上和平台上的弹药箱堆换成了 `ammo-box`，#283） | `model.glb`（Tripo） | 花 Tripo 积分，形状会变 |
| `maps/yard/props/steel-drum.glb` | `maps/yard/props/steel-drum/` | `build.py`（`../rebake.py`：体素重建低模 400 面，贴图从高模烘，#238），入口 `build.sh drum` | `model.glb`（Tripo，文字生成） | 同上 |
| `maps/yard/props/tire-*.glb` | `maps/yard/props/tire/` | `build.py`（几种轮胎一个脚本，高模烘法线），入口 `build.sh tire` | `tire-*.glb`（Tripo Studio 网页生成，几百万面）、`*_normal_bake.png`；codex 参考图在 `ref/`（提示词和记录在 `ref/gen/`，原图在 `raw/ref-gen/`） | 同上（#219） |
| `maps/yard/props/military-truck.glb` | `maps/yard/props/military-truck/` | `build.py`：车身纯脚本建模、烘做旧贴图（#268），破损贴图由 `damage_tex.py` 从 codex 生成的图处理出来（`ref/dmg/`，改了原图才要重跑），篷布从 Tripo 底模里切出来重新烘贴图；入口 `build.sh truck` | `model.glb`（Tripo 四视角整车，任务号见 `tripo.json`，现在只用它的篷布；第一版 `model-v1-54bd7297.glb` / `tripo-v1.json`）；codex 生成的五视图参考图在 `ref/`（提示词和记录在 `ref/gen/`，原图和没选上的在 `raw/ref-gen/`），`sheet.jpeg`、`back-src.jpeg` 是负责人原来的图，`v1-*.png` 是第一版从原图裁的四视角；锈的贴图用 `maps/yard/raw/` 的 Poly Haven 原图 | 车身脚本重新生成；篷布要 `model.glb`，花 Tripo 积分重新生成形状会变（#155、#173） |
| `maps/yard/textures/`、`env.hdr` | `maps/yard/` | `fetch_textures.py` | Poly Haven 2k 原图 | 脚本自动重新下载 |
| `maps/outpost/props/outpost-building.glb` | `maps/outpost/building/` | `build.py`（照着 `maps/outpost.json` 里 X70 以后的方块生成主楼、外楼梯、走廊；顶点色做旧、摆贴片，不烘贴图，#340），入口 `maps/outpost/build.sh`；贴片的图由 `decals.sh` 从 codex 原图处理到 `ref/tex/` | codex 原图 `raw/ref-gen/codex/`（`decals.sh` 要用；处理过的 `ref/tex/` 在 git，提示词在 `ref/gen/`）；配色方向和外楼梯的参考图在 `maps/outpost/raw/ref-gen/codex/` | 不需要（`ref/tex/` 够用） |
| `maps/outpost/textures/` | `maps/yard/` | `fetch_textures.py plaster roofsheet`（和货场的贴图一个脚本，输出到 `assets/maps/outpost/`） | Poly Haven 2k 原图（在 `maps/yard/raw/`） | 脚本自动重新下载 |
| `weather/rain-dusk/sky.webp` | `weather/` | `fetch_weather.py` | Poly Haven HDRI（本地没留） | 脚本自动重新下载 |
| `sound/*.mp3` | `sound/` | `build.py`（`blender -b --python`） | `sonniss/`（Sonniss #GameAudioGDC 合集里用到的 33 个 wav，约 70 MB，#264） | `fetch.py` 从镜像重新下载 |
| `brand/`、`ui/` | —— | 负责人给的图 / 游戏截图 | logo 原图在云盘 `refer/brand/` | —— |

**备选、还没接进游戏的**：`models/human/russian_soldier/`（没有骨骼，#19）、`models/arm/sawnoff/`（锯短霰弹枪，带手臂和动画）、`models/arm/fps-arms/`（另一套第一人称手臂），都只有 `raw/`。
