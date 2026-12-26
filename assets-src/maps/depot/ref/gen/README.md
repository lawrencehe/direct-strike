# 仓储站西楼着色参考图的生成记录（#389）

负责人要给西楼设计贴图和着色方案。照哨所的做法（#340）先出几个方向的参考图，选定后贴图另出。
四个方向 × 两个视角，八张并行生成，一次通过（约 1.5 分钟）。提示词原样保存；原图和输入的截图在 `raw/ref-gen/codex/`（云盘，`tools/drive.sh pull maps/depot`）。
八张缩到 1280 宽的 JPG 发给了负责人。**负责人选了 C**（白墙深蓝墙裙），贴片图另出（`../../building/ref/gen/`）。

工具：codex exec，内置生图。输入图是我们自己的灰盒截图（`tools/tests/depot.mjs` 拍的）：
外观用 `input/depot-preview.png`（从东南俯视），室内用 `input/depot-stairs.jpg`（一楼从西门看内梯和二楼破口）。

| 方向 | 提示词 | 原图 | 内容 |
|---|---|---|---|
| A | `codex-a-army-green-overview.txt`、`codex-a-army-green-stairs.txt` | `a-army-green-overview.png`、`a-army-green-stairs.png` | 灰白抹灰 + 军绿墙裙，剥落处露红砖，正门黄漆门框，和哨所同款 |
| B | `codex-b-frame-brick-overview.txt`、`codex-b-frame-brick-stairs.txt` | `b-frame-brick-overview.png`、`b-frame-brick-stairs.png` | 水泥框架 + 红砖填充的旧仓库，门框和柱脚黄黑警戒漆，室内红砖墙下半截刷白 |
| C | `codex-c-white-blue-overview.txt`、`codex-c-white-blue-stairs.txt` | `c-white-blue-overview.png`、`c-white-blue-stairs.png` | 脏白墙 + 深蓝墙裙和腰线，大号模板字 DEPOT 2，柱子上有箭头和编号，锈水流痕 |
| D | `codex-d-ochre-oxide-overview.txt`、`codex-d-ochre-oxide-stairs.txt` | `d-ochre-oxide-overview.png`、`d-ochre-oxide-stairs.png` | 赭黄抹灰 + 铁红墙裙的老货运站，门窗白边，剥落处露水泥砌块 |

- 提示词要点和哨所那批一样：灰盒截图当布局基准，只重画楼的表面，不加新几何；室内那张额外要求把占位的碎石地换成水泥地、室内要亮。
- 这是概念图，不是贴图：带了阳光和影子，不能直接贴。
- 毛病：B 的外观把一楼的两个窗画小了、框架梁柱是 AI 加的凸起；各张的破口形状都不一样。楼的形状以地图为准，只看颜色和质感。
