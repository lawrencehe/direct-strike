# 哨所主楼和走廊着色参考图的生成记录（#340）

2026-12-16，负责人说哨所布局差不多了，下一步给楼房和走廊着色，让 codex 出参考图看"画成什么样比较契合整体场景"。
四个方向 × 两个视角，八张并行生成，一次通过（约 2 分钟）。提示词原样保存；原图和输入的截图在 `raw/ref-gen/codex/`（云盘，`tools/drive.sh pull maps/outpost`）。
**负责人选了 A**（军绿墙裙的旧军用仓库）。八张缩到 1280 宽的 JPG 发给了负责人；`ref/` 里还没有处理后的图（贴图另出）。

工具：codex exec，内置生图（gpt-image-2）。输入图是我们自己的灰盒截图（`tools/tests/outpost.mjs` 拍的，第四版布局）：
俯视用 `input/outpost-preview.png`，楼正面用 `input/outpost-south.jpg`。

| 方向 | 提示词 | 原图（1672 × 941，A 的俯视是 1536 × 864） | 内容 |
|---|---|---|---|
| A | `codex-a-depot-green-overview.txt`、`codex-a-depot-green-south.txt` | `a-depot-green-overview.png`、`a-depot-green-south.png` | 军绿墙裙的旧军用仓库：灰白抹灰 + 下半截褪色军绿墙裙，剥落处露红砖，锈铁皮屋檐，走廊同款墙 + 锈波纹铁皮顶 |
| B | `codex-b-sand-stucco-overview.txt`、`codex-b-sand-stucco-south.txt` | `b-sand-stucco-overview.png`、`b-sand-stucco-south.png` | 沙黄抹灰的沙漠哨所：沙黄灰泥脱落露水泥砌块，一道褪色青蓝腰线，走廊是砌块墙 + 晒白的铁皮顶 |
| C | `codex-c-frame-brick-overview.txt`、`codex-c-frame-brick-south.txt` | `c-frame-brick-overview.png`、`c-frame-brick-south.png` | 水泥框架 + 红砖填充的旧厂房：灰水泥梁柱、红砖墙、门框黄黑警戒漆，走廊是蓝灰波纹铁皮 |
| D | `codex-d-port-white-blue-overview.txt`、`codex-d-port-white-blue-south.txt` | `d-port-white-blue-overview.png`、`d-port-white-blue-south.png` | 白墙蓝腰线的货场办公楼：脏白墙、深蓝墙裙、大号模板字 GATE 3、锈水流痕，走廊是镀锌波纹板 + 黄漆立柱 |

- 提示词要点：把灰盒截图当布局基准（机位、形体、门窗开口不变，别的道具不动），**只重画主楼和走廊的表面**；不加玻璃、雨棚、管线这类新几何，只管颜色、材质、做旧。这样四个方向能在同一个画面里直接比。
- 这是概念图，不是贴图：带了阳光和影子，不能直接贴。选定方向后贴图另出（平光、正视，照砖墙和中央平台的做法）。
- 毛病：俯视那张里楼被画矮了（看着像一层），屋檐、梁柱这些凸出来的细节是 AI 加的，楼的形状以地图为准，只看颜色和质感。

## 第二批：两侧的集装箱换成外楼梯（#340）

负责人看了 A 之后提的：楼东西两侧拿集装箱当楼梯上二楼不合理，箱顶上为了挡视线立的那堵墙也突兀；改成贴墙的外楼梯（西侧为例：从北往南上到二楼），楼梯的西侧和南侧用护栏或砖墙挡视线。
三张并行生成，一次通过。输入两张图：灰盒截图当布局（`input/outpost-breach.jpg` 从西南看、`input/outpost-north.jpg` 从东北看），第一批的 `a-depot-green-overview.png` 当风格基准。

| 提示词 | 原图 | 内容 |
|---|---|---|
| `codex-stairs-east-solid.txt` | `stairs-east-solid.png` | 东侧楼梯，从东北角看：北头起步、往南上到二楼门口，外侧 1.1 米实心护墙，南头一堵墙。最清楚的一张 |
| `codex-stairs-west-solid.txt` | `stairs-west-solid.png` | 西侧楼梯，从西南（攻方）看，实心护墙版；南头的墙被画矮了 |
| `codex-stairs-west-rail.txt` | `stairs-west-rail.png` | 同上，外侧换成钢管栏杆（对比用，挡不住视线） |

- 让它改几何时要把"拆掉什么、换成什么、从这个机位看到的是哪一面"都写出来，不然它不知道楼梯朝哪边。
