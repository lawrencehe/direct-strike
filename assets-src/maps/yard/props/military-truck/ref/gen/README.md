# 军用卡车参考图的生成记录（#173）

2026-12-02，Claude 写提示词，生成"逼真的废弃卡车"五视图，给 Tripo 四视角生成（`../../tripo.json`）。
提示词原样保存（只把绝对路径改成了文件名）；生成的原图在 `raw/ref-gen/`（云盘，`tools/drive.sh pull maps/yard/props/military-truck`）。

| 步骤 | 工具 | 提示词 | 输入图 | 原图（raw/ref-gen/） | 用到哪 |
|---|---|---|---|---|---|
| 1 试生成 | agy（gemini-4-neon-high + image-generator 子代理） | `agy-brief.md` | `../sheet.jpeg`、`../back-src.jpeg` | `agy/left-a.jpg`、`agy/left-b.jpg` | 只出了两张左视图就 429（额度），当第 2 步的光照和设计参考 |
| 2 基准左视图 | codex（内置生图，gpt-image-2） | `codex-left.txt` | agy 两张 + `../sheet.jpeg` | `codex/left.png` | 其他视角的"母版"；→ `../left.jpg` |
| 3 前 / 右 / 俯 / 后 | codex，四张并行 | `codex-front.txt` 等 | `codex/left.png`（母版）+ 原图 | `codex/front.png`、`right.png`、`top.png`、`back.png` | → `../front.jpg` 等 |

- 后视图 codex 一次出了三张，选了 `codex/back.png`，另外两张是 `back-alt1.png`、`back-alt2.png`。
- 后处理：四周补 #C8C8C8 背景成 1536×1536 方图（Tripo 输入），存成 `../<视角>.jpg`。Tripo 用了前 / 左 / 后 / 右，俯视图只当参考。
- 负责人认可这批图（"很逼真，以后就用这种模式"）。命令和提示词写法见 `docs/tools.md` 的"生成参考图"。

## 破损贴图（#268）

2026-12-09，卡车改成脚本建模后，破损的形状（弹孔、碎玻璃、打烂的大灯）用 codex 生成图，不用代码画。五张并行生成，一次通过，负责人认可（"这些破损图就很逼真了"）。
原图在 `raw/ref-gen/codex/dmg-*.png`（云盘），`../../damage_tex.py` 处理成 `../dmg/holes.webp`、`../dmg/glass.webp`。

| 提示词 | 原图 | 内容 | 用到哪 |
|---|---|---|---|
| `codex-dmg-holes.txt` | `dmg-holes.png` | 一块军绿钢板上 3×3 九种弹孔 / 弹片伤 | 按漆色抠出来，印进车身贴图 + 贴片（`build.py` 的 `HOLES`） |
| `codex-dmg-ws-left.txt` | `dmg-ws-left.png` | 砸出大洞的夹层玻璃，洋红 = 没有玻璃 | 左半边挡风玻璃 |
| `codex-dmg-ws-right.txt` | `dmg-ws-right.png` | 一个弹孔带裂纹的脏玻璃 | 右半边挡风玻璃；没有弹孔的一块裁出来当右车窗和后视镜 |
| `codex-dmg-side.txt` | `dmg-side.png` | 钢化玻璃碎了只剩四边的碎碴 | 左车窗 |
| `codex-dmg-lamp.txt` | `dmg-lamp.png` | 打烂的圆大灯（灯圈、碎灯面、瘪了的反光碗） | 左大灯 |

- 工具都是 codex（内置生图，gpt-image-2），没有输入图。
- 提示词要点：一张图一种破损、正视无透视、平光（会直接当颜色贴图）；玻璃要"不透明、落满灰"，不然会把背景透出来；没有东西的地方写死纯洋红 #FF00FF。
