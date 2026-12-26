# 第三方资源

仓储站（#377）复用下表货场素材和哨所的抹灰贴图，`ui/maps/depot.webp` 为游戏内截图。

| 文件 | 来源 | 协议 |
|---|---|---|
| `models/gun/sniper.glb` | 负责人用 Tripo 生成（H3.1，`v3.1-20260211`），任务号 `ac402a4d-efb4-4d08-b073-6da5e4ffb46c`，参考图为本项目生成的狙击枪概念图（#109） | Tripo 付费账号生成，可商用（#72）。**有改动**：拆成枪身、弹匣、拉机柄三个部件，删除两脚架和游离顶点，放大到全长 1.15 米并调整朝向，贴图转 WebP；脚本 `assets-src/models/gun/sniper/build.py`（#110） |
| `models/gun/ak47.glb` | "[Ak47](https://sketchfab.com/3d-models/ak47-831519a097d84e079fd8bc4b15e5b57d)"，来自 Sketchfab | [CC0]。**有改动**：拆成枪身、弹匣、拉机柄三个部件，删除备用弹匣、子弹、骨骼和动画，调整尺寸和朝向，贴图转 WebP |
| `models/arm/arm.glb` | 第一人称手臂（袖子 + 半指手套），作者 H.John，来自 Sketchfab（模型文件内标注作者和 CC0） | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：材质由 SpecularGlossiness 转为 metal/rough，贴图缩到 1024 并转 WebP |
| `models/gun/m4.glb` | M4 步枪，作者 H.John（模型文件内标注作者和 CC0）。同事提供、不登记原作链接（负责人确认，#42） | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：删除枪背带，拆成枪身、弹匣、枪机框三个部件，放大到真枪尺寸（全长 0.84 米）并调整朝向，材质改不透明，贴图缩到 2048 并转 WebP |
| `models/gun/pistol.glb` | 默认手枪（#106）：负责人购买的模型 "classic steel pistol 3d model"（Tripo 生成的单网格，原始文件在云盘 `refer/guns/` 和 `assets-raw/models/gun/pistol/raw/`），购买平台和授权条款待负责人补充 | 购买授权（待登记）。**有改动**：减面到约 6 万面，拆成枪身、套筒、弹匣三个部件，补了弹匣体，缩放到全长 0.217 米并调整朝向，贴图缩到 2048 并转 WebP；脚本 `assets-src/models/gun/pistol/build.py` |
| `models/gun/sg.glb` | SG 手枪，作者 H.John（模型文件内标注作者和 CC0）。同事从网上下载的 CC0 原作，按本项目调整后提供，不登记原作链接（负责人确认，#14） | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：拆成枪身、套筒、弹匣三个部件，补了弹匣体，缩放到全长 0.205 米并调整朝向，材质改不透明，贴图缩到 1024 并转 WebP |
| `models/human/field-soldier.glb` | 野战兵：负责人在 Tripo Studio 网页生成（模型号 `2421d23a-01b9-4336-9e1a-bdd0bd8d4a0b`），Claude 用 Tripo 自动绑骨（`v3.0-20260909`，Mixamo 骨架），绑骨任务号 `93e0135f-0d3e-480a-a7fb-aa5b49a61192`（#222） | Tripo 付费账号生成，可商用（#72）。**有改动**：转 180° 朝向、缩放到 1.78 米，静止姿态从 A 字摆成 T 字，从 init_soldier 移植 Idle/Walk/Run 和 Mixamo 的下蹲、蹲走、跳三段动画（#223），贴图缩到 1024 并转 WebP；脚本 `assets-src/models/human/field-soldier/build.sh` |
| `models/human/tactical-soldier.glb` | 重装兵：负责人在 Tripo Studio 网页生成（模型号 `a78bae38-f231-409c-903b-b69b66a22aee`），Claude 用 Tripo 自动绑骨（`v3.0-20260909`，Mixamo 骨架），绑骨任务号 `e3dc8880-f041-4ace-a762-15f7063433ac`（#222） | Tripo 付费账号生成，可商用（#72）。**有改动**：合并重复顶点，转 180° 朝向、缩放到 1.78 米，静止姿态从 A 字摆成 T 字，从 init_soldier 移植 Idle/Walk/Run 和 Mixamo 的下蹲、蹲走、跳三段动画（#223），贴图缩到 1024 并转 WebP；脚本 `assets-src/models/human/tactical-soldier/build.sh` |
| `models/human/future-soldier.glb` | 未来战士：负责人在 Tripo Studio 网页生成（模型号 `bbf94454-860d-4943-b57f-34c2ac5a2460`），Claude 用 Tripo 自动绑骨（`v3.0-20260909`，Mixamo 骨架），绑骨任务号 `91946392-e3b7-40bb-a121-d31c7232f433`（#222） | Tripo 付费账号生成，可商用（#72）。**有改动**：减面到 2 万面，转 180° 朝向、缩放到 1.78 米，静止姿态从 A 字摆成 T 字，从 init_soldier 移植 Idle/Walk/Run 和 Mixamo 的下蹲、蹲走、跳三段动画（#223），贴图缩到 1024 并转 WebP；脚本 `assets-src/models/human/future-soldier/build.sh` |
| `models/human/ukrainian-soldier.glb` | 乌克兰士兵，作者 H.John（模型文件内标注作者和 CC0）。同事从网上下载的 CC0 原作，按本项目调整后提供，不登记原作链接（负责人确认，#14） | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：转 180° 朝向，从 init_soldier 移植 Idle/Walk/Run 和 Mixamo 的下蹲、蹲走、跳三段动画（#223），透明贴图合进颜色贴图、BLEND 改 MASK，贴图缩到 1024 并转 WebP |
| `models/human/init_soldier.glb` | three.js 仓库 `examples/models/gltf/Soldier.glb`（r149），角色和动画来自 Mixamo。另加三段 Mixamo（https://www.mixamo.com）动作（#223）：Crouching Idle（Low Crouching Idle）、Walk Crouching Forward（Rifle Crouched Walk Forward）、Rifle Jump（Standing Jumping Game Blend），负责人账号下载，编号见 `assets-src/models/human/init_soldier/build.sh` | 原模型随 three.js 以 MIT 协议分发，见 `../vendor/three.LICENSE`。新加的三段动作按 Adobe Mixamo 的条款：可免费用在游戏等作品里（含商用），不能单独再分发动作文件，所以原始 FBX 只放云盘、不进仓库。**有改动**：重定向到本模型骨架，蹲着待机、蹲着走、跳 |
| `sound/ak-*.mp3`、`m4-*.mp3`、`pistol-*.mp3`、`sniper-*.mp3`、`mag-*.mp3`、`rack-*.mp3` | Sonniss #GameAudioGDC 2016 合集里 [Pole Position Production](https://www.polepositionproduction.com/) 的真枪录音（#264）：AKM 7.62x39mm（AK，近处 + 55 米）、Heckler & Koch HK416 5.56mm（M4 近处）、G36C 5.56mm（M4 的 50 米外、弹匣卸 / 插）、Sig P229 9mm（手枪，近处 + 50 米）、Barrett M98B .338 Lapua（狙击）、Saiga-12 拉机柄；文件名见 `assets-src/sound/fetch.py` | [Sonniss #GameAudioGDC 授权](https://sonniss.com/gdc-bundle-license)（免版税、可商用、不用署名；不能把音效本身单独再分发或出售、不能拿去训练 AI；负责人同意作为 CC0 之外的例外，#264）。有改动：切出单发（连发的取一发开头接最后一发的尾巴）、高通去次声、压尖峰拉齐响度、自己开枪的加快尾音衰减（#274）、淡出、归一化，转 mp3 |
| `sound/frag*.mp3` `flash.mp3`、`impact-*.mp3` `whiz-*.mp3` `hit-2.mp3` `hit-3.mp3` | Sonniss #GameAudioGDC 2017 / 2018 合集里 [Gamemaster Audio](https://www.gamemasteraudio.com/) 的 Explosion Sound Pack、Bullet Impact Sounds、Guns, Bullets and Explosions；`impact-2` 是 Olivier Girardot 的 Guns & Explosions（#264） | 同上。有改动：剪长度、高通、淡出、归一化，闪光弹的爆炸加快 1.2 倍（更短更尖），转 mp3 |
| `sound/casing-*.mp3`、`fall-*.mp3`、`step-*.mp3` | Sonniss #GameAudioGDC：Stuart Duffield 的 Bullet SFX（2016，弹壳）、Red Libraries 的 Bodyfall（2019，倒地）、Tovusound 的 Edward – Foleyart Extended Footsteps（2017，军靴踩柏油路，切出四步）（#264） | 同上。有改动：剪长度、高通、淡出、归一化，弹壳加快 1.15 ~ 1.3 倍（更像小口径铜壳），转 mp3 |
| `sound/hit-1.mp3` `hit-4.mp3`、`pain-*.mp3`、`death-*.mp3` | Sonniss #GameAudioGDC：SoundBits 的 Just Gore（2016，`hit-1`）和 Screams & Shouts 2 - Humans（2016，`pain-3`、`pain-4`）、Bottle Rocket Fx 的 Scream（2016，`pain-1`）、Articulated Sounds 的 Fight Vocalizations（2019，`pain-2`）、The Chris Alan 的 Hand-to-Hand Combat（2018，`hit-4`）、Sound Spark 的 Gore（2019，`death-hit`）、Airborne Sound 的 Human（2018，`death-cry-1` / `-2`）（#266） | 同上。有改动：剪长度（`pain-3` 切掉开头的气声，惨叫取文件里的前两段）、高通、淡出、归一化，转 mp3 |
| `maps/yard/textures/asphalt_*.webp` | [Tarred Gravel](https://polyhaven.com/a/tarred_gravel)，作者 Dimitrios Savva，来自 Poly Haven | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：2k jpg 转 WebP，法线和粗糙度缩到 1k（#105） |
| `maps/yard/textures/concrete_*.webp` | [Dirty Concrete](https://polyhaven.com/a/dirty_concrete)，作者 Rob Tuytel，来自 Poly Haven | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：2k jpg 转 WebP，法线和粗糙度缩到 1k（#105） |
| `maps/yard/textures/dirt_*.webp` | [Dirt](https://polyhaven.com/a/dirt)，作者 Charlotte Baglioni，来自 Poly Haven | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：2k jpg 转 WebP，法线和粗糙度缩到 1k（#105） |
| `maps/yard/props/container*.{glb,webp}` | 自己用 Blender 脚本建模（`assets-src/maps/yard/props/container.py`），材质烘焙时用了 Poly Haven 的 [Rust Coarse 01](https://polyhaven.com/a/rust_coarse_01) 和 [Rusty Painted Metal](https://polyhaven.com/a/rusty_painted_metal) | 模型是本项目自制；贴图素材 [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `models/gear/iff-light.glb` | 自己用 Blender 脚本建模（`assets-src/models/gear/iff-light/build.py`，#190），不带贴图 | 模型是本项目自制 |
| `maps/yard/props/ladder.glb` | 自己用 Blender 脚本建模（`assets-src/maps/yard/props/ladder.py`，#144），材质烘焙时用了 Poly Haven 的 [Rust Coarse 01](https://polyhaven.com/a/rust_coarse_01) | 模型是本项目自制；贴图素材 [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `maps/yard/textures/brick_*.webp` | [Red Brick 03](https://polyhaven.com/a/red_brick_03)，作者 Rob Tuytel，来自 Poly Haven | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：2k jpg 转 WebP，粗糙度缩到 256（平铺底用不上，#301） |
| `maps/outpost/textures/plaster_*.webp` | [Plastered Wall](https://polyhaven.com/a/plastered_wall)，来自 Poly Haven | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：2k jpg 转 WebP，粗糙度缩到 256（平铺底用不上）。哨所主楼和走廊的抹灰墙（#340） |
| `maps/outpost/textures/roofsheet_*.webp` | [Worn Corrugated Iron](https://polyhaven.com/a/worn_corrugated_iron)，来自 Poly Haven | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：同上。哨所两条走廊的波纹铁皮顶（#340） |
| `maps/depot/props/depot-building.glb` | 自己用 Blender 脚本建模（和哨所主楼同一个脚本，配置 `assets-src/maps/depot/building/config.py`，#389）：照着地图里的方块生成仓储站的西楼；剥落露砖、弹坑、熏黑、流痕的贴片图和哨所主楼是同一批，深蓝墙裙掉漆、模板字（DEPOT 2、N、S、EXIT）的图是 codex 按我们的提示词生成的（`assets-src/maps/depot/building/ref/gen/`，生成的图归使用者）；墙、楼板、砖没有自己的贴图，游戏里用 `maps/outpost/textures/` 和 `maps/yard/textures/` 的图平铺 | 模型是本项目自制；贴片是生成的图（抠图、拼成图集，`decals.sh`） |
| `maps/outpost/props/outpost-building.glb` | 自己用 Blender 脚本建模（`assets-src/maps/outpost/building/build.py`，#340）：照着地图里的方块生成主楼、外楼梯和两条走廊；剥落露砖、墙裙掉漆、弹坑、熏黑的贴片图是 codex（gpt-image-2）按我们的提示词生成的（`assets-src/maps/outpost/building/ref/gen/`，生成的图归使用者），流痕和返潮用的是中央平台那套 codex 污渍图；墙、楼板、砖、铁皮顶没有自己的贴图，游戏里用 `maps/outpost/textures/` 和 `maps/yard/textures/` 的图平铺 | 模型是本项目自制；贴片是生成的图（抠图、拼成图集，`decals.sh`） |
| `maps/yard/props/jersey.glb` | 自己用 Blender 脚本建模（`jersey.py`），材质烘焙时用了 Poly Haven 的 [Dirty Concrete](https://polyhaven.com/a/dirty_concrete) | 同上 |
| `maps/yard/props/sandbag.glb` | 袋子：开源模型 [TripoSG](https://github.com/VAST-AI-Research/TripoSG)（VAST，`fc5c409`，权重 [VAST-AI/TripoSG](https://huggingface.co/VAST-AI/TripoSG)）在 Colab 上生成，4 个：主沙袋（种子 42、7）、鼓胀、破口（种子 42）；参考图是负责人用 Gemini 画的（`assets-src/maps/yard/props/sandbag/ref/`）；抠图用 [BiRefNet](https://huggingface.co/ZhengPeng7/BiRefNet)（MIT）；麻布材质用了 Poly Haven 的 [Hessian 230](https://polyhaven.com/a/hessian_230)（CC0） | TripoSG 代码和权重 [MIT](https://github.com/VAST-AI-Research/TripoSG/blob/main/LICENSE)。**有改动**：摆正、缩放到真实尺寸、减面到每个 110～160 三角形（#224，原来 200～300），换成麻布材质从高模烘到低模，用脚本随手垒成沙袋墙（#132）：现在导出 3 / 4 米长 1.2 米高的下蹲掩体（#224），顶点色压深、显得脏（#283）；脚本 `assets-src/maps/yard/props/sandbag/{prep_triposg,build}.py`，整理过的底模在 `base/`，原始输出在 `raw/`（云盘） |
| `maps/yard/props/ammo-box.glb` | 自己用 Blender 脚本建模（`assets-src/maps/yard/props/ammo-box/build.py`，#283），箱子各面的贴图是 codex（gpt-image-2）按我们的提示词生成的图（`assets-src/maps/yard/props/ammo-box/ref/gen/`，生成的图归使用者） | 模型是本项目自制；贴图是生成的图，拼成图集、缩到 1024 |
| `maps/yard/props/brick-wall.glb` | 自己用 Blender 脚本建模（`assets-src/maps/yard/props/brick-wall/build.py`，#283、#301）；弹坑、剩下的抹灰、盐渍的贴片图是 codex（gpt-image-2）按我们的提示词生成的（`assets-src/maps/yard/props/brick-wall/ref/gen/`，生成的图归使用者），污渍贴片用的是中央平台那几张 codex 原图；散落的砖贴的是从 Poly Haven 的 [Red Brick 03](https://polyhaven.com/a/red_brick_03) 里裁的一块；墙身没有自己的贴图，游戏里用 `maps/yard/textures/brick_*.webp` 平铺（#301） | 模型是本项目自制；贴片是生成的图（抠图、拼成图集，`decals.sh`）；砖面素材 [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `maps/yard/props/central-platform.glb`、`maps/depot/props/central-platform.glb`（单梯版，#384） | 台子、楼梯、栏杆、网棚架子、配电箱自己用 Blender 脚本建模（`assets-src/maps/yard/props/central-platform/build.py`，#283、#300、#301），伪装网是脚本做的布料模拟；警戒漆带、喷字、模板字、警示牌、警戒胶带、弹坑、污渍（流痕、霉斑、熏黑、油渍）、配电箱门板、伪装网的图是 codex（gpt-image-2）按我们的提示词生成的（`ref/gen/`，生成的图归使用者，#300、#301），栏杆和钢架的材质烘焙时用了 Poly Haven 的 [Rust Coarse 01](https://polyhaven.com/a/rust_coarse_01) 和 [Rusty Painted Metal](https://polyhaven.com/a/rusty_painted_metal)；水泥台和楼梯没有自己的贴图，游戏里用上面的 `concrete_*.webp` 平铺（#301） | 本项目自制；贴图是生成的图（抠图、拼成两张 2048 的图集，`decals.sh`）；贴图素材 [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `maps/yard/props/ammo-crate.glb`（只用在卡车货斗里，#283） | Tripo 生成（H3.1，`v3.1-20260211`），任务号 `22fd052d-3c70-44fe-9f81-e4ce53d18bbf`，参考图：负责人提供（`assets-src/maps/yard/props/ammo-crate/ref/box.png`） | Tripo 付费账号生成，可商用（见 #72）。**有改动**：删掉悬浮碎粒、合成单网格，缩放到真实尺寸（长 0.6 米），原点放在底面中心，Decimate 减面到 3000，贴图转 WebP；脚本 `assets-src/maps/yard/props/ammo-crate/build.py`，原始输出在 `raw/`（云盘），参考图在 `ref/` |
| `maps/yard/props/steel-drum.glb` | Tripo 生成（H3.1，`v3.1-20260211`），任务号 `be421d3f-9f9e-49ac-9dfd-937adedc5d16`，文字描述（锈绿色 55 加仑油桶） | Tripo 付费账号生成，可商用（见 #72）。**有改动**：等比缩放到高 0.9 米，原点放在底面中心，Decimate 减面到 1200（原来 2000，#224 地图上油桶多了，为性能预算减面），贴图缩到 1024 转 WebP（#98）；脚本 `assets-src/maps/yard/props/steel-drum/build.py`，原始输出在 `raw/`（云盘） |
| `maps/yard/props/military-truck.glb` | 车身（驾驶室、底盘、货斗、轮子）自己用 Blender 脚本建模（`assets-src/maps/yard/props/military-truck/build.py`，#268），材质烘焙时用了 Poly Haven 的 [Rust Coarse 01](https://polyhaven.com/a/rust_coarse_01) 和 [Rusty Painted Metal](https://polyhaven.com/a/rusty_painted_metal)；破损贴图（弹孔、碎玻璃、打烂的大灯）是 codex（gpt-image-2）按我们的提示词生成的图，抠图后贴上去（提示词和记录在 `ref/gen/`，生成的图归使用者，#173、#268）；篷布取自 Tripo 生成的整车底模（H3.1，`v3.1-20260211`，四视角、精细贴图、`delight`，贴图 `v3.5-20260815`），任务号 `57fe26a4-5108-4e82-a5fb-c23da79fb712`，参考图是 codex 按负责人提供的多视角图和后视图重新生成的五视图（`assets-src/maps/yard/props/military-truck/ref/`，#155、#173） | 车身是本项目自制，贴图素材 [CC0](https://creativecommons.org/publicdomain/zero/1.0/)；篷布是 Tripo 付费账号生成，可商用（见 #72），参考图只用来生成，不进游戏。**篷布有改动**：只取货斗外面那层壳，下摆平切，顺车长拉长 14%，UV 重新排、颜色和法线重新烘成 1024 的贴图，粗糙度改成 0.93 |
| `maps/yard/props/tire-car-worn.glb`、`maps/yard/props/tire-steel-rim.glb`、`maps/yard/props/tire-truck-heavy.glb` | Tripo 生成（负责人在 Tripo Studio 网页生成：图生 3D、超清几何、AI 补全 & 3D 增强、4K 纹理、去光、PBR，网页没给任务号）；参考图是 codex 生成的（`assets-src/maps/yard/props/tire/ref/`，#219） | Tripo 付费账号生成，可商用（见 #72）；参考图只用来生成，不进游戏。**有改动**：车轴转成竖直、等比缩放到外径 0.64 / 0.75 / 1.1 米，原点放在底面中心，Decimate 减到 1800 面，高模的胎纹烘成法线贴图，橡胶部分颜色压暗、金属度清零，贴图缩到 1024 转 WebP；脚本 `assets-src/maps/yard/props/tire/build.py`，原始输出在 `raw/`（云盘） |
| `maps/yard/env.hdr` | [Abandoned Parking](https://polyhaven.com/a/abandoned_parking)（1k HDRI），作者 Sergej Majboroda，来自 Poly Haven | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。未改动 |
| `weather/rain-dusk/sky.webp` | [Kloppenheim 07 (Pure Sky)](https://polyhaven.com/a/kloppenheim_07_puresky)（4k HDRI），作者 Greg Zaal（天空修饰 Jarod Guest），来自 Poly Haven | [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。有改动：转成普通图片，降饱和、加对比、压暗偏蓝，转 WebP（#77） |
| `../vendor/RGBELoader.js` | three.js r147 `examples/js/loaders/RGBELoader.js` | MIT |
| `../vendor/GLTFLoader.js` | three.js r147 `examples/js/loaders/GLTFLoader.js` | MIT |
| `../vendor/SkeletonUtils.js` | three.js r147 `examples/js/utils/SkeletonUtils.js` | MIT |
| `../vendor/meshopt_decoder.js` | meshoptimizer 1.3.0 `meshopt_decoder.cjs` | MIT |

## 朋友做的、委托制作的、同事提供的模型

不是自己从网上下载、而是朋友或委托别人做的模型，或者同事下载 CC0 原作后按项目调整好再给的模型，没有原作链接也可以用，登记时写清：
- 作者（谁做的）和授权（CC0，或者"作者授权本项目使用"），"来源"一栏写"委托制作"或"朋友制作"，不用填链接；
- 最好让作者在 glb 里写上作者和授权（glTF 的 `asset.extras`，例如 `{"author": "...", "license": "CC0"}`），现在的几个模型都是这样标的。
- **没有原作链接的模型一律写"同事提供、不登记原作链接"**（2026-11-11 负责人定，#42）：授权符合要求（CC0 / MIT / CC BY 4.0）就可以进游戏，
  "来源"一栏照 `m4.glb` 那一行写作者、授权和这句话。

## Tripo 生成的模型

用 [Tripo](https://www.tripo3d.ai) 付费账号生成、再在 Blender 里修整过的模型（#72）。负责人查过 Tripo 官方条款：付费账号生成的模型可以用于商业游戏。
在上面的表格里加一行，"来源"写：
- "Tripo 生成（模型版本，如 H3.1），任务号 `<task_id>`，参考图：负责人提供 / 文字描述"；
- 改动：在 Blender 里做了什么（减面到多少、换了什么材质、缩放和朝向），加工脚本的路径；
- 用了 Poly Haven / ambientCG 材质的，材质另外写上名字（CC0）。

"协议"一栏写"Tripo 付费账号生成，可商用（见 #72）"。原始输出 `model.glb` 放在加工脚本旁边的 `raw/`（云盘，不进 git），任务记录 `tripo.json` 进 git，目录规则见 `assets-src/README.md`。

## 署名

CC BY 授权要求署名：作者、原作链接、授权名称、是否修改过。上面的表格就是署名清单，
游戏首页底部的"素材来源与署名"链接指向本文件（线上可访问）。新增 CC BY 素材时在表格里补一行，格式照抄。

## 自制和加工流程

`assets-src/` 和 `assets/` 的目录一一对应：`assets/X/名字.glb` 的母版和加工脚本在 `assets-src/X/名字/`，原始文件在它的 `raw/`（云盘，`tools/drive.sh pull` 取回；资产总表见 `assets-src/README.md`）。

| 成品（`assets/` 下） | 怎么来的 |
|---|---|
| `brand/` | 项目自己的 logo（负责人提供，原图不入仓库），不是第三方资源；`logo-dark.png` 由同一张原图去白底、黑色改骨白生成 |
| `ui/home-bg.webp`、`ui/maps/` | 游戏自己的截图 |
| `models/human/init_soldier.glb` | 原始文件 `assets-src/models/human/init_soldier/raw/init_soldier.glb` 删掉 TPose 动画、meshopt + WebP 压缩 |
| `models/human/field-soldier.glb` | `assets-src/models/human/field-soldier/build.sh` 从 Tripo 绑好骨的 `raw/rigged.glb` 生成（`../tripo_prep.py` 摆正 + 移植动画 + 压缩，#222） |
| `models/human/tactical-soldier.glb` | `assets-src/models/human/tactical-soldier/build.sh` 从 Tripo 绑好骨的 `raw/rigged.glb` 生成（`../tripo_prep.py` 摆正 + 移植动画 + 压缩，#222） |
| `models/human/future-soldier.glb` | `assets-src/models/human/future-soldier/build.sh` 从 Tripo 绑好骨的 `raw/rigged.glb` 生成（`../tripo_prep.py` 摆正 + 移植动画 + 压缩，#222） |
| `models/human/ukrainian-soldier.glb` | `assets-src/models/human/ukrainian-soldier/build.sh` 从原始下载 `raw/ukrainian-soldier-download.glb` 生成（原始 FBX 和贴图也在 `raw/`） |
| `models/arm/arm.glb` | 原始文件 `assets-src/models/arm/arm/raw/arm-sketchfab.glb` 用 `tools/glb.mjs optimize --texture-size 1024` 压缩 |
| `models/gun/ak47.glb` | `assets-src/models/gun/ak47/build.py` 从 `raw/ak47-sketchfab.glb` 加工，再 `tools/glb.mjs optimize` |
| `models/gun/m4.glb`、`sg.glb` | `assets-src/models/gun/m4/build.py`、`sg/build.py` 从 `raw/` 里的 `m4-download.glb`、`sg-handgun-download.glb` 加工，再分别压到 2048、1024 贴图 |
| `maps/yard/props/` | `assets-src/maps/yard/props/build.sh`（#50）：集装箱、隔离墩是纯脚本建模（`container.py`、`jersey.py`），Tripo 道具的修整脚本在 `<名字>/build.py` |
| `maps/yard/textures/`、`env.hdr` | `assets-src/maps/yard/fetch_textures.py` 从 Poly Haven 下载、转换（原始下载在 `raw/`，不入仓库，随时可重新下载） |
| `weather/` | `assets-src/weather/fetch_weather.py` 从 Poly Haven 下载、调色（#77） |
| `sound/*.mp3` | `assets-src/sound/build.py`（`blender -b --python`）从原始录音剪出来；原始录音（33 个 wav，约 70 MB）在 `assets-src/sound/raw/sonniss/`（云盘），丢了用 `python3 -I assets-src/sound/fetch.py` 从 Sonniss 官方列出的镜像重新下载（#264） |

轮胎、木托盘、灯柱、远景楼房和远山、默认手枪、投掷物还是代码拼的几何体 + Canvas 贴图（`js/textures.js`、`js/gunmodel.js`；`js/truck.js` 的平头货车只在卡车模型加载失败时用），
正在换成模型（#50、#106、#107）；提示音由 `js/audio.js` 实时合成。这些都没有外部文件。

## 换模型

`js/character.js` 只假设模型是 Mixamo 骨骼（骨头名以 `mixamorig:` 开头），且带 `Idle` / `Walk` / `Run` 三个动画；有 `CrouchIdle` / `CrouchWalk` / `Jump` 才会蹲和播跳的动作（#223）。
任何从 Mixamo 导出、再转成 glb 的角色都可以直接替换 `models/human/ukrainian-soldier.glb`，或者改 `config.js` 里的 `character.model` 路径。

推荐的免费来源：
- Mixamo（https://www.mixamo.com）：免费角色和动作，可下载 FBX，用 Blender 转 glb
- Quaternius（https://quaternius.com）：CC0 低多边形角色包，骨骼名不同，需要改 `character.js` 里的 `B` 表
- KayKit（https://kaylousberg.itch.io）：CC0 角色包，自带大量动画
