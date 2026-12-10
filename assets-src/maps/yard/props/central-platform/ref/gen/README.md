# 中央平台贴图的生成记录（#283）

2026-12-10，负责人看了第一版（程序做旧的水泥）说"平台颜色要深一点、做旧，底座的纹理不要太单一"，照砖墙的做法让 codex 出整面贴图。
四张并行生成，一次通过。提示词原样保存；原图在 `raw/ref-gen/codex/`（云盘，`tools/drive.sh pull maps/yard/props/central-platform`），处理后（转 WebP，质量 90）在 `../tex/`。

| 提示词 | 工具 | 原图 | 内容 | 用到哪 |
|---|---|---|---|---|
| `codex-side-north.txt` | codex（内置生图，gpt-image-2），无输入图 | `side-north.png`（2149 × 732） | 5.7 × 1.4 米的旧水泥侧面：模板木纹、浇筑线、锈水、弹孔串、熏黑、露钢筋 | 北面 |
| `codex-side-south.txt` | 同上 | `side-south.png` | 同上，弹孔少一点、一角崩掉一大块 | 南面 |
| `codex-side-east.txt` | 同上 | `side-east.png`（2172 × 724） | 7.3 × 1.4 米的侧面，没有弹孔、锈水和水渍多 | 东西两面（中间被楼梯挡着，按 4.2 米一段镜像铺开），楼梯的竖面 |
| `codex-deck-top.txt` | 同上 | `deck-top.png`（1109 × 1418） | 台面俯视：中间踩暗的走道、边上积灰、油渍、裂缝、补过的地方 | 台面、楼梯踏步 |

顶棚不是生成的：是旧平台（Tripo，#72）的那张伪装网，`../../extract_canopy.py` 取出来存成 `../canopy-tripo.glb`。
