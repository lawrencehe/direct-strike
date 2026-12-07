# 美术素材和参考资源

枪械、人物、地图都用 Blender 建模（见 `decisions.md`）。本页列出现在有哪些资源、放在哪，去哪里找参考图和现成素材、哪些能用、挑好后交什么。

## 现有资源（#105）

游戏加载的都在 `assets/`（整个目录发布到线上，共约 21 MB），每个文件的来源和授权在 `assets/LICENSES.md`，怎么加工出来的在它的"自制和加工流程"。
进入战斗才下载，只下这一局用到的。

| 类别 | 成品 | 来源 |
|---|---|---|
| 人物 | `models/human/ukrainian-soldier.glb`（默认 NPC）、`init_soldier.glb`（"特种兵"，也是动画来源） | H.John CC0 / three.js 示例（Mixamo）；下蹲、蹲走、跳三段动作是负责人账号从 Mixamo 下的（#223，`tools/mixamo.mjs`） |
| 人物 | `models/human/field-soldier.glb`（野战兵）、`tactical-soldier.glb`（重装兵）、`future-soldier.glb`（未来战士） | 负责人用 Tripo 生成，Tripo 自动绑骨（Mixamo 骨架），动画从 init_soldier 移植（#222，下面"给人物绑骨"） |
| 第一人称手臂 | `models/arm/arm.glb` | H.John CC0（问题见 #35） |
| 枪 | `models/gun/ak47.glb`、`m4.glb`、`sg.glb` | Sketchfab / H.John，CC0 |
| 枪 | `models/gun/pistol.glb`：默认手枪（#106），黑钢枪身 + 雕花木握把 | 负责人购买（Tripo 生成的模型），`assets-src/models/gun/pistol/build.py` 加工 |
| 枪 | `models/gun/sniper.glb`（#110） | 负责人用 Tripo 生成（#109 的概念图），`assets-src/models/gun/sniper/build.py` 加工 |
| 装备 | `models/gear/iff-light.glb`：队友身上的敌我识别灯（爆闪灯 + 荧光棒，#190） | 自制（Blender 脚本，不带贴图） |
| 地图 yard 道具 | `maps/yard/props/`：集装箱（5 种颜色贴图）、隔离墩、集装箱直梯（#144）是 Blender 脚本建的；中央平台、弹药箱、油桶、军用卡车（#155）是 Tripo 底模修整的；沙袋墙是 TripoSG（Colab）生成的四种袋子垒的（#132） | 自制 / Tripo（#72）/ TripoSG（MIT） |
| 地图 yard 材质 | `maps/yard/textures/`：沥青、水泥地、脏水泥、泥土，各有颜色 2k + 法线 1k + 粗糙度 1k；环境光 `env.hdr` | Poly Haven CC0 |
| 天气 | `weather/rain-dusk/sky.webp` | Poly Haven CC0 |
| 音效 | `sound/`：枪声（近 / 远）、换弹、手雷 / 闪光爆炸、弹着点、子弹擦耳、弹壳、倒地、脚步 | Sonniss #GameAudioGDC 合集（Pole Position、Gamemaster Audio 等，#264） |
| 界面 | `brand/`（logo、图标、分享图）、`ui/`（首页背景、地图预览图） | 负责人提供 / 游戏截图 |

**还是代码拼的**（JS 几何体 + Canvas 贴图，要按约定换成 glb）：手雷 / 闪光弹 / 烟雾弹（#107）、
灯柱、远景楼房、铁丝网、远山（#50）。各个 glb 加载失败时退回的几何体是保底，不算。

**备选、还没接进游戏的**：`russian_soldier`（H.John CC0，没有骨骼，#19）、锯短霰弹枪 `sawnoff` 和另一套手臂 `fps-arms`，原始文件都在云盘（`assets-src/README.md` 的资产总表）。

## 目录

`assets-src/` 和 `assets/` 一一对应：`assets/X/名字.glb` 的母版和加工脚本在 `assets-src/X/名字/`。**每个资产在哪、怎么来的、原始文件丢了怎么办，看 `assets-src/README.md` 的资产总表。**

```
assets-src/
├── README.md、raw.md5        资产总表；云盘上原始文件的清单
├── models/{gun,arm,human}/<名字>/   枪、手臂、人物，一个一个目录（ak47/、m4/、sg/、pistol/、sniper/、ukrainian-soldier/ …）
├── maps/<地图>/
│   ├── fetch_textures.py + raw/      下载转换地面材质和 HDRI
│   └── props/
│       ├── build.sh          这张地图所有道具的总入口：建模 / 修整 → 压缩进 assets/maps/<地图>/props/
│       ├── lib.py、container.py、jersey.py、ladder.py   纯脚本建模的道具
│       └── <名字>/           AI 底模的道具（sandbag/、central-platform/ …）
├── weather/fetch_weather.py
└── sound/build.py + fetch.py + raw/
```

每个资产目录里统一这几样（#136）：

| 放什么 | 位置 | 进 git？ |
|---|---|---|
| 加工脚本 | `build.py` / `build.sh` | ✅ |
| AI 生成的任务记录（任务号、模型版本） | `tripo.json` | ✅ |
| 参考图（负责人给的、生成时用的、生成方给的预览图） | `ref/` | ✅ |
| 整理过、脚本直接读的底模（几百 KB） | `base/` | ✅ |
| 原始文件：下载的模型 / FBX / 贴图、AI 原始输出（Tripo 的 `model.glb`、TripoSG 的百万面模型）、音效库 | `raw/` | ❌ 放云盘 |

- **`raw/` 不进 git，放负责人的 Google Drive**（云盘 `assets-raw/` 下同样的路径）。Tripo 的原始输出花了积分、几个下载的模型只有这一份，云盘就是它们的备份；
  git 里只记清单 `assets-src/raw.md5`。要用时 `tools/drive.sh pull <前缀>`，加了新的 `tools/drive.sh push <前缀>`（`docs/tools.md` 的"云盘"）。
  以前进过 git 的原始文件（Tripo 的 `model.glb`、Sketchfab 下载）在旧提交里也还有。
- 脚本能重新生成的中间母版（未压缩的 glb、烘焙图）放 `tools/out/` 或脚本旁边，列在 `.gitignore` 里，不备份。
- **还没接进游戏的模型放 `assets-src/`，不放 `assets/`**：`assets/` 整个目录都会发布到线上。

## 授权规则（先看）

- **参考图**（照片、线稿、别人的作品截图）只是用来看的，不进游戏，**不受授权限制**。放进云盘的 `refer/`（按 `guns/`、`props/`、`ui/`、`brand/`、`feedback/` 分类），不提交 git；
  开发机的 `refer/` 是它的副本（`tools/drive.sh refer pull`）。生成模型实际用到的那几张，复制一份到资产目录的 `ref/` 进 git。
- **进游戏的素材**（模型、贴图、HDRI、音效）**用 CC0、MIT 或 CC BY 4.0**，来源登记在 `assets/LICENSES.md`。
  例外（负责人同意的）：付费账号用 Tripo 生成的模型（#72）；音效用 Sonniss #GameAudioGDC 合集（免版税可商用，不能单独再分发音效本身，#264，见 `decisions.md`）。
  - CC BY 要署名：作者名、原作链接、授权名称、做过哪些修改，写进 `LICENSES.md` 的表格（首页的"素材来源与署名"链接指向它）。
  - 下载的 glb 里通常带着这些信息（Sketchfab 导出的文件里有 author、license、source 字段）。
- 不能用的：
  - CC BY-NC（禁止商用）、CC BY-ND（禁止修改）、CC BY-SA（改了要用同样授权发布）
  - Fab（Epic）、TurboSquid、CGTrader、Unity / Unreal 商店的商用授权
  - 来源不明、"网上下载的"、游戏里提取（ripped）的模型。Sketchfab 上有人把商业游戏的模型提取出来标成 CC BY，
    这种授权无效：看作者主页是不是一系列原创作品，描述里有没有 "ripped""from game" 之类的字样
- 下载前在素材页面上确认授权，截图或记下链接，方便登记。
- **朋友做的、委托制作的模型**（2026-11-08）不是"来源不明"：没有原作链接也可以用，`LICENSES.md` 里写作者和授权，
  来源写"委托制作 / 朋友制作"。最好在 glb 的 `asset.extras` 里标上 `author` 和 `license`。详见 `assets/LICENSES.md`。
- **没有原作链接的模型**（2026-11-11 负责人定，#42）：`LICENSES.md` 的来源一律写"同事提供、不登记原作链接"，
  只要授权符合要求（CC0 / MIT / CC BY 4.0，模型文件里标的授权也算）就可以集成进游戏。
  和上面"来源不明的不能用"不冲突：那条针对授权本身可疑（提取自商业游戏、标错授权）的模型，这条针对授权清楚、只是没留原作链接的模型。
  CC0 本来就不要求署名和原作链接（#14）。
- **Tripo 生成的模型**（#72）：负责人查过官方条款，**付费账号**生成的模型可以商用，可以进游戏。
  只当底模，修整后才进 `assets/`（见下面"四、用 Tripo 生成底模"）。参考图要么是负责人找的照片 / 草图，要么是授权允许的图；
  不拿别的游戏截图、别人的模型渲染图去"转"成模型，那等于照搬别人的作品。

## 一、找参考图（挑枪、定比例、看细节）

| 网站 | 用途 |
|---|---|
| [IMFDb](https://www.imfdb.org)（互联网电影枪械数据库） | 收录电影、游戏里出现过的枪，可以按游戏查（CS、使命召唤、逃离塔科夫等）。适合挑"在游戏里看着帅"的枪 |
| [Wikimedia Commons](https://commons.wikimedia.org) | 大量实物照片，很多是标准侧视图，型号和变体齐全 |
| [The-Blueprints](https://www.the-blueprints.com)（Weapons 分类） | 枪械的正交线稿（侧视、俯视），比例准确，**对建模最有用** |
| [Forgotten Weapons](https://www.forgottenweapons.com) | 拆解细节和特写，适合看结构、零件和磨损 |
| 厂商官网（Kalashnikov、Glock、SIG Sauer 等） | 官方产品图和尺寸参数 |
| [ArtStation](https://www.artstation.com)（搜 weapon / FPS weapon） | 专业游戏美术的作品，用来定质感、磨损程度、配色风格 |

## 二、找现成模型（CC0 或 CC BY）

写实的枪模型大多是 CC BY，CC0 的很少。找不到合适的，就由 Claude 照参考图建模。

| 网站 | 怎么用 | 说明 |
|---|---|---|
| [Sketchfab](https://sketchfab.com) | 搜索后在 License 筛选里勾 **CC0** 和 **CC Attribution**（就是 CC BY），再勾 Downloadable | 写实模型最多的地方。现在的 AK 就是从这里找的 |
| [BlenderKit](https://www.blenderkit.com) | 授权筛选选 **CC0** | Blender 素材库，质量较稳定 |
| [OpenGameArt](https://opengameart.org) | 授权筛选选 CC0 | 质量参差不齐 |
| [Quaternius](https://quaternius.com) | 全部 CC0 | 低多边形卡通风格，不够写实，只能参考造型 |
| [Kenney](https://kenney.nl) | 全部 CC0 | 卡通风格，适合当占位 |

拿到的模型通常还要改：减面、重新展 UV、换材质、对齐握把位置，由 Claude 在 Blender 里处理。

挑第一人称手臂、人物模型时，照现在 `arm.glb` 暴露的问题检查（#35，后续人物素材怎么做还在讨论）：
- 皮肤贴图在镜头前要够清晰：`arm.glb` 的小臂皮肤是拉伸投影的，看着糊；手套口发红是贴图边缘本身的一圈暗红（袖子贴图换成纯色红圈就没了，不是蒙皮挤压）。
- 骨骼要有锁骨和小臂扭转骨：只有 上臂 → 小臂 → 手 的，手腕一转蒙皮就拧（现在靠解算里"不扭转"绕开，#3）。
- 袖子最好过手肘，否则手肘一弯在画面里就是明显的折角，只能把手肘摆到画面外（#11）。
- 默认姿势和蒙皮绑定姿势一致：`arm.glb` 的左手腕差约 30°，像是从别的游戏导出的视角模型。

## 三、材质和环境光（地图和枪的贴图）

| 网站 | 内容 | 授权 |
|---|---|---|
| [Poly Haven](https://polyhaven.com) | PBR 材质、HDRI 环境光、少量模型 | 全部 CC0 |
| [ambientCG](https://ambientcg.com) | 大量 PBR 材质：混凝土、砖墙、金属、木头、油漆、生锈 | 全部 CC0 |

天空：选 Poly Haven 的 **Pure Sky** 版 HDRI（只有天空、没有地面），转成普通图片调好色当天空球贴图，同一张图也当环境光（#77，`assets-src/weather/fetch_weather.py`）。

PBR 材质一般包含 5 张贴图：颜色（Color / Albedo）、法线（Normal，选 **GL** 版本）、粗糙度（Roughness）、金属度（Metalness）、AO。
挑材质时记下名字或链接就行，下载和接入由 Claude 做。

## 四、用 Tripo 生成底模（#72）

[Tripo](https://www.tripo3d.ai) 能从一张图（或 2–4 张多视角图、一句话）生成带贴图的 3D 模型。找不到合适的 CC0 / CC BY 模型、又不想从零建模时用它出底模。
开发机上装了命令行 `tripo`，账号是负责人的国际站账号，安装和登录见 `tools.md` 的"Tripo"，Claude 的操作步骤见 `/tripo` skill。

**分工**
1. 参考图有两个来源：负责人找图放进云盘的 `refer/<分类>/`（或开发机的 `refer/`）；或者 **Claude 写提示词生成**——优先用本机的 codex，其次 Antigravity CLI（`agy`），
   以负责人给的图为风格基准出前 / 后 / 左 / 右 / 上几张，发给负责人看（小文件走消息通道，大文件传 `outbox/`），认可了再生成模型（命令和坑见 `tools.md` 的"生成参考图"，#173）。
   不管哪种，一个物体一张**干净的图**最好——物体完整、居中、背景简单、不被遮挡，接近正侧 45° 的角度；
   有正面、侧面、背面几张同一物体的图更好（多视角生成更准）。文件名写清是什么，比如 `container-40ft-rusty.jpg`。
   **光照要平、要匀**（#169）：阴天或棚拍那种柔光，没有强烈的阳光直射、高光和投影，各个面亮度差不多。AI 作图时提示词加上
   "flat even lighting, overcast, soft diffuse light, no harsh shadows, no specular highlights"。参考图里的光照会被当成颜色画进贴图，
   游戏里太阳再照一遍就发白（军用卡车的车头、篷布顶就是这样）。
2. 参考图认可后生成模型：要贴图的用 Tripo（下面），只要形状的也可以用 Colab GPU 跑 TripoSG（下面"五"，不花积分）。
   Tripo 先报价（`--dry-run`，不花积分），负责人同意再生成。看 `preview.png`，不行的话问过负责人再重来（重来也花积分）。
3. Claude 在 Blender 里修整：
   - 统一比例（按真实尺寸，单位米）、朝向（和同类模型一致）、原点（落地物体放在底面中心）；
   - 减面到用途需要的面数（标准见 `performance.md`：摆很多份的小道具 400 面左右，大件 2 万以内），修掉破面、悬空的碎片；
     Tripo 底模直接 Decimate 到几百面会沿贴图接缝裂开，用 `assets-src/maps/yard/props/rebake.py` 重建低模、从高模烘贴图（#238）；
   - 材质：生成的贴图常有烘进去的光影和糊的细节，能用就转 WebP 留着，不行就换成 Poly Haven / ambientCG 的 PBR 材质，和地图统一；
     生成时一律开 `delight=true`（去掉参考图光照，CLI 不写时服务器按关处理），生成后还要比一比顶面和侧面的亮度、看粗糙度，
     顶面明显更亮或漆面太光滑就照 `military-truck/build.py` 的 `fix_textures` 修（#169，步骤见 `/tripo` skill）；
   - 渲染预览图给负责人确认，再 `/glb` 压缩进 `assets/`，登记 `assets/LICENSES.md`。
4. 碰撞盒仍然按地图 json 的尺寸，不用生成的网格做碰撞。

**文件放哪**：按上面"目录"的规则建 `<名字>/` 目录，放加工脚本（如 `build.py`）；Tripo 的 `model.glb` 放 `raw/`（云盘），`task.json` 改名 `tripo.json` 放目录里，
`preview.png` 改名 `tripo-preview.png` 和用到的参考图一起放 `ref/`。生成要花钱，丢了不能免费重来，所以 `model.glb` 生成完马上 `tools/drive.sh push`；`tripo.json` 里有任务号，可以查到当时的模型和参数。

**积分**：国际站按积分计费，生成失败自动退。默认模型 P2 每次 100–130 积分，H3.1 每次 20–50 积分（看贴图档位）；
底模反正要在 Blender 里减面换材质，一般用 H3.1 就够，要干净拓扑的再用 P2。余额 `tripo balance`，充值 `tripo topup`（负责人来做）。

### 给人物绑骨（#222）

没有骨骼的人物（Tripo 生成的、下载的雕像）优先用 Tripo 自动绑骨，报积分、负责人同意就绑（决定见 `decisions.md`，命令见 `/tripo` skill 的"绑骨"）：
1. `tripo anim check`（免费）看能不能绑；面数上百万的先在 Blender 里减到约 2 万面再检查（例：`assets-src/models/human/future-soldier/prep.py`）。
2. `tripo anim rig --model v3.0 --rig-type biped --spec mixamo --out-format glb`，25 积分。出来的骨骼名是 `mixamorig:…`，和 `init_soldier` 一样（多了指尖末端骨，不影响）。
3. `assets-src/models/human/tripo_prep.py` 转成游戏要的样子，再 `tools/rig.sh add-anim` 从 `init_soldier`（`tools/out/init_soldier/full.glb`）移植 Idle / Walk / Run / CrouchIdle / CrouchWalk / Jump，`glb.mjs optimize` 压缩（每个人物一个 `build.sh`，例：`field-soldier/build.sh`）。

坑：
- Tripo 把模型**归一到约 1 米高、正面朝 glTF +Z**，游戏要真人尺寸（约 1.78 米）、正面朝 -Z：`tripo_prep.py` 转 180°、按网格最高点缩放。
- Tripo 绑出来的**静止姿态是 A 字**（手臂斜向下 50°–65°），`init_soldier` 的动画是 T 字静止姿态做的。直接移植手臂会多转一截、插进身体，`rig.sh add-anim` 也会报"静止姿态不一致"。
  `tripo_prep.py` 先把每根骨头摆成 `init_soldier` 静止时的方向（用"指向同名子骨头"的方向，和 `rig.py` 的检查一样），网格跟着变形后设成新的静止姿态。
- 摆完后 `add-anim` 还可能报 **Hips 差 10°–25°**：Hips 比的是"盆骨指向左大腿根"的方向，取决于胯宽，不是骨头歪了（盆骨不能转，转了整个人歪）。其他骨头都过了检查、截图看动作正常，就加 `--force`（`FORCE=--force build.sh`）。
- 绑骨检查会误判：`tactical-soldier` 两次检查都是"不能绑"，直接绑却成功、效果正常。检查说不能绑时可以试绑一次（失败不扣积分），但要告诉负责人。
- Blender 里 glTF 导入的物体是四元数旋转，改 `rotation_euler` 不生效；转网格用 `mesh.transform(矩阵)` 直接改顶点。
- `rig.py add-anim` 移植的关键帧现在一律线性插值。以前是 Blender 默认的贝塞尔，导出成 glTF 三次样条，切线算歪时 three.js 在两帧之间会甩出去：新人物跑步时大腿一帧甩 139°，线上的乌克兰士兵走路时右大腿甩 178°，跑起来腿抽一下，量出的步幅也偏大。
  `tools/tests/npc-models.mjs` 逐个形象检查骨骼、判定盒、动画、身高、朝向、帧间突变和步速，加新人物后跑它。

## 五、用 TripoSG 在 Colab 生成底模（#132）

不花 Tripo 积分的办法：开源模型 [TripoSG](https://github.com/VAST-AI-Research/TripoSG)（Tripo 公司开源，**MIT**，权重不用申请）跑在负责人 AI Pro 订阅的 Colab GPU 上。
它**只出形状、不出贴图**，贴图在 Blender 里用 Poly Haven 的 PBR 材质烘（反正 AI 的贴图带烘进去的光影，也要换）。形状质量在开源模型里是第一梯队，比付费 Tripo 差一点；
软的、圆的东西（沙袋、布料、石头）效果好，细绳、薄片会丢或变形。方正的硬物体（箱子、墩子、货架）不用 AI，直接按图写 Blender 脚本建更准。

**流程**
1. 参考图由负责人放进云盘的 `refer/<分类>/`，或 Claude 用 codex / agy 生成（见"四"）。要求：一张图一个物体、完整入画、居中留白；纯色浅灰 / 白背景，不要地面和别的东西；
   柔和均匀的光，不要强阴影和高光（会被当成形状）；斜 45°、稍微俯视；1024 以上，没有文字水印。
   要几种变体就在同一个对话里让它"same object, exact same … , but …"照着改，比一次画几个更一致。提示词用英文效果好。
2. Claude 跑 `tools/colab/triposg.sh <输出目录> 图1 图2 …`（`docs/tools.md` 的"图生模型（TripoSG）"），渲染几个角度的灰模给负责人看。
3. Blender 里摆正、缩放、减面、烘贴图，跟 Tripo 底模一样（上面"四"的第 3、4 步）。

**授权**：TripoSG 代码和权重 MIT；读图用的 DINOv2（Meta，Apache 2.0）包含在它的权重里；抠图用 BiRefNet（MIT）。
TripoSG 自带的抠图模型 RMBG-1.4 **不能商用**，所以不用它。生成的模型登记在 `LICENSES.md`，写上模型、随机种子和参考图。
没选的：TRELLIS.2（微软，MIT）要用 Meta 的 DINOv3，Hugging Face 上要人工审批，许可证还禁止军事和枪支相关用途；
混元 3D 2.1（腾讯）的许可证不许在欧盟、英国、韩国使用和展示生成的东西，公开的网页游戏不合适。

**文件放哪**：参考图放 `<名字>/ref/`，整理过的底模（摆正、缩到几万面）放 `base/`，都进 git；原始输出约 100 万面、每个 20 MB，直接输出到 `raw/`，再 `tools/drive.sh push` 到云盘。丢了也可以按同样的图和种子重新生成。

## 六、音效：从 Sonniss 找素材到进游戏（#264、#266）

音效不自己合成，用专业音效公司的成品，自己只做剪辑和音量（为什么见 `decisions.md` 的"音效用专业音效公司的成品"）。
现在所有录音都来自 **Sonniss #GameAudioGDC 合集**（授权见上面"授权规则"的例外和 `assets/LICENSES.md`），脚本在 `assets-src/sound/`：`fetch.py` 下载、`build.py` 加工。

**1. 找素材**
- 合集每年几十 GB，每个音效库只放几个代表文件。官网下载对脚本有 Cloudflare 验证；官网列出的镜像 `https://ftpmirror.your.org/pub/misc/sonniss2016/`（2015 ~ 2019 年）的 `individual/` 目录是解开的文件，可以直接按"厂商 - 音效库"浏览文件名。2020 年以后的只能从官网网页手动下载。
- 好用的厂商：**Pole Position Production**（真枪，同一次射击近处和 50 米外各一支麦克风，文件名写着麦克风位置）、**Gamemaster Audio**（设计好的游戏音效：枪、爆炸、弹着点、擦耳、打击）、
  Articulated Sounds / SoundBits（人声：痛苦、惨叫）、Red Libraries（倒地）、Tovusound（脚步）、Sound Spark（血肉）。
- 挑的时候看噪底：录音的安静部分低于约 -60 dB 才干净；-40 dB 左右的（比如有些喘气声）有明显底噪，不要。
- 把选中的文件加进 `fetch.py` 的 `FILES`（年份、zip 名、zip 里的路径、放到哪），跑 `python3 -I assets-src/sound/fetch.py`：它用 HTTP Range 只读 zip 的目录和要的那几个文件，不下整包。原始 wav 放 `raw/sonniss/`，不进 git，做完 `tools/drive.sh push sound` 传云盘。

**2. 剪（`build.py` 的 `CLIPS`，每段一行）**
- `at`：从这个时间往后找起音；起音 = 第一个超过 `trigger` ×（之后 `dur` 秒内峰值）的采样。`pre` 是起音前留多少（默认 4 毫秒）。人声、擦耳这种慢慢起来的声音 `trigger` 调低、或者故意调高切掉开头的气声（中弹的反应要即时，#266）。
- 一个文件里录了好几发 / 好几步：用 `at` 选其中一发。**连发录音里只有最后一发的尾巴是完整的**（前面的尾巴被下一发盖住），所以一发用最后那发；
  第二个版本用 `head` / `tail_at`：取另一发开头 0.17 秒，15 毫秒交叉淡化接到最后一发的尾巴上。
- 切点先用波形 / 频谱图看（起音在哪、有没有混进下一发），不确定就出样音给负责人听。
- 每种声音最好有 2 ~ 4 个版本（`名字-1`、`名字-2`…），游戏里 `audio.variant()` 随机挑，再加 ±4% 的音高抖动，重复播放不机械。
  有轻重之分的（中弹，#266）按档位编号：`hit-1` ~ `hit-4`、`pain-1` ~ `pain-4` 从轻到重，挑素材时同一档里人声的痛苦程度要明显分得开。

**3. 处理（只改音量，不加东西）**
1. `hp`：高通去掉 30 ~ 300 Hz 以下听不见的次声（气浪冲麦、手持噪声），它占音量空间、听不出来。枪和爆炸 30 ~ 40 Hz，人声 80，弹壳这种小东西 300。
2. `loud`（枪声用，约 -16）：近处麦克风的枪声开头几毫秒有一下特别尖的"啪"，按它归一化整段就很轻。用前瞻 1.5 毫秒、恢复 8 毫秒的限幅只压掉这几毫秒，
   把起音后 300 毫秒的响度抬到目标值。几把枪这样拉齐，谁更响在 `config.js` 的 `soundGain` 调。只压尖峰，不改音色。
3. `fade` 结尾淡出、开头 2 毫秒淡入；峰值归一化到 -1 dBFS（立体声的尖峰转 mp3 后会冒出 2 dB 多的，用 `peak=-3`）。
4. `rate` 变速（也变调）：只在需要改"个头"时用，比如闪光弹 1.2 倍更短更尖、弹壳 1.15 ~ 1.3 倍更像小口径铜壳。
5. 立体声的保留立体声，单声道的保持单声道；单声道 96 kbps、立体声 128 kbps mp3。
- **不要做**：叠白噪声、合成的冲击 / 回声、饱和失真（v0.97 这么做，负责人听着全是杂音，#264）。回声、尾巴用录音现场自带的。
- **坑**：Blender aud 的 mp3 编码器最后一帧会写出满幅的垃圾采样，播放到结尾"咔"一声。`build.py` 在末尾补 50 毫秒静音避开，`real-sfx.mjs` 检查每段结尾 20 毫秒是静音。

**4. 进游戏**
- `blender -b --python assets-src/sound/build.py -- 名字…` 出 mp3 到 `assets/sound/`，名字加进 `config.js` 的 `audio.samples.files`，音量在 `gain` 里调（不改文件），`audio.js` 里写什么时候放。
- 游戏里实时做的：按距离变轻变闷（`muffle`）、按方向分左右声道、音高抖动；总输出有限幅器和软削波，几个响声叠在一起不爆音（`architecture.md` 的"音效"）。
- **先出样音给负责人听**：用游戏里的情景排一段（比如"远处枪声 → 中弹 → 闷哼"），和现在的放在一起对比，发到负责人的私人消息通道，确认了再上线。
- 加 `tools/tests/real-sfx.mjs` 的检查：解码、起音在开头、结尾静音、什么时候放哪段。

## 挑好以后交什么

每把枪尽量放进云盘的 `refer/guns/`（文件名带上型号，比如 `ak74-side.jpg`）：

1. **标准侧视照片或线稿**：最关键，用来定比例
2. 俯视图或正面图：有就放
3. 几张细节特写：机匣、枪口、握把、弹匣、准星
4. 一张质感参考：想要的新旧程度和颜色，比如"黑色烤漆带磨损""木托""沙色"
5. 找到的模型或材质：把链接给 Claude，或者把下载的文件放进云盘的 `inbox/`，Claude 会挪到 `assets-src/<分类>/<名字>/raw/` 当母版

然后告诉 Claude 型号和想要的感觉。先只定一把主武器，把"建模 → 预览图确认 → 导出 → 接进游戏"整条流程跑通，再做其他的。
