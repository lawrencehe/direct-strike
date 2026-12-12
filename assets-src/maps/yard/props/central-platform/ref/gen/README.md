# 中央平台贴图的生成记录（#283）

2026-12-10，负责人看了第一版（程序做旧的水泥）说"平台颜色要深一点、做旧，底座的纹理不要太单一"，照砖墙的做法让 codex 出整面贴图。
四张并行生成，一次通过。提示词原样保存；原图在 `raw/ref-gen/codex/`（云盘，`tools/drive.sh pull maps/yard/props/central-platform`），处理后（转 WebP，质量 90）在 `../tex/`。

| 提示词 | 工具 | 原图 | 内容 | 用到哪 |
|---|---|---|---|---|
| `codex-side-north.txt` | codex（内置生图，gpt-image-2），无输入图 | `side-north.png`（2149 × 732） | 5.7 × 1.4 米的旧水泥侧面：模板木纹、浇筑线、锈水、弹孔串、熏黑、露钢筋 | 北面 |
| `codex-side-south.txt` | 同上 | `side-south.png` | 同上，弹孔少一点、一角崩掉一大块 | 南面 |
| `codex-side-east.txt` | 同上 | `side-east.png`（2172 × 724） | 7.3 × 1.4 米的侧面，没有弹孔、锈水和水渍多 | 东西两面（中间被楼梯挡着，按 4.2 米一段镜像铺开），楼梯的竖面 |
| `codex-deck-top.txt` | 同上 | `deck-top.png`（1109 × 1418） | 台面俯视：中间踩暗的走道、边上积灰、油渍、裂缝、补过的地方 | 台面、楼梯踏步 |


## #300 细节：警戒线、喷字、警示牌、配电箱、伪装网（2026-12-11）

负责人要"学之前的那个战术平台的模型"加警戒线、红色手喷字、和废弃集装箱场匹配的贴图，黄栏杆做旧做损；顶棚和支柱不协调，换掉旧 Tripo 的网。
六张并行生成，都一次通过（codex 内置生图，gpt-image-2，无输入图）。原图在 `raw/ref-gen/codex/`（云盘），`../../decals.sh` 处理成 `../tex/` 下的图。
没东西的地方要求纯品红（#FF00FF）好抠；红色喷字要求白底，按"漆在白纸上"反推出漆色和透明度，保留喷漆的毛边。

| 提示词 | 原图 | 内容 | 用到哪 |
|---|---|---|---|
| `codex-hazard-band.txt` | `hazard-band.png`（2172 × 724） | 四条旧的黄黑斜纹警戒漆带，掉漆、锈水、熏黑各不一样 | 台沿一圈（每面两条拼起来）；#301 起在 `tex/decal-atlas.webp` 里，是贴片 |
| `codex-spray-red.txt` | `spray-red.png`（1254²） | 六个红色手喷记号：KEEP OUT、DANGER、箭头、NO ENTRY、圈 X、A-02 | 四面的手喷字；#301 起在 `tex/decal-atlas.webp` 里，是贴片 |
| `codex-signs.txt` | `signs.png`（1254²） | 模板字 A-02（带红条）、MAX LOAD 2T、BAY 07，三块旧铁警示牌 | `tex/decal-atlas.webp`：贴片（墙上的模板字、挂着的牌子） |
| `codex-tape.txt` | `tape.png`（2172 × 724） | 四条旧的 CAUTION 警戒胶带，一条撕断 | 图集上面三条：栏杆断口的胶带 |
| `codex-ebox.txt` | `ebox.png`（1024 × 1536） | 旧配电箱门板正视：灰绿漆、合页、把手、警示三角、一个弹孔 | `tex/ebox.webp`：配电箱门板，侧面和线管取里面的旧漆 |
| `codex-net.txt` | `net.png`（1254²） | 俯视的旧伪装网：布条、网绳结、小网眼、两个烧焦的大洞 | `tex/net.webp`：伪装网（压暗、偏橄榄一点），一张铺 3 米 |


## #301 大平面的做法：污渍和弹坑（2026-12-12）

负责人定：水泥台不再烘整面的大图，底用平铺的水泥，高清的污渍图随机贴在上面（边缘和中间有透明，不留矩形边），警戒漆带、手喷字、弹坑做成贴片。
四张并行生成，都一次通过（codex 内置生图，gpt-image-2，无输入图）。原图在 `raw/ref-gen/codex/`（云盘），`../../decals.sh` 处理。
污渍要求画在纯白底上（"像把污渍从墙上揭下来放在白纸上"）、不要水泥底：白底原样留着，游戏里和底相乘，不用抠图。弹坑是不透明的，品红底抠出来。

| 提示词 | 原图 | 内容 | 用到哪 |
|---|---|---|---|
| `codex-stain-streaks.txt` | `stain-streaks.png`（2172 × 724） | 五条竖向流痕：锈水两条、雨水流痕、青苔、脏水印 | `tex/stain-atlas.webp` 上面一排：墙面从警戒漆带下沿往下流 |
| `codex-stain-blotches.txt` | `stain-blotches.png`（1254²） | 四块墙面污渍：霉斑、熏黑、脏水印、从地面往上的返潮 | 图集中间一排：墙面 |
| `codex-stain-floor.txt` | `stain-floor.png`（1254²） | 四块俯视的地面污渍：油渍两块、踩出来的泥印、干了的泥水 | 图集下面一排：台面 |
| `codex-impacts.txt` | `impacts.png`（1254²） | 六个水泥上的弹坑和崩口（露骨料、擦痕、露钢筋） | `tex/decal-atlas.webp` 右上：南北两面的弹坑贴片（压暗） |

#283 的四张整面贴图（`side-*.png`、`deck-top.png`）不用了，`ref/tex/` 里处理过的已删，原图还在云盘。

