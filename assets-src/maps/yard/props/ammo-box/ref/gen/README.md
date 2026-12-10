# 弹药箱贴图的生成记录（#283）

2026-12-10，负责人让弹药箱的贴图也用 codex 出图（原来是 numpy 画的图集：漆、字、掉漆都太规整）。五张并行生成，一次通过。
提示词原样保存；原图在 `raw/ref-gen/codex/`（云盘，`tools/drive.sh pull maps/yard/props/ammo-box`），处理后（缩到 1024 以内、转 WebP）在 `../tex/`，`build.py` 拼成图集。

| 提示词 | 工具 | 原图 | 内容 | 用到哪 |
|---|---|---|---|---|
| `codex-box-long-a.txt` | codex（内置生图，gpt-image-2），无输入图 | `box-long-a.png`（1536 × 1024） | 长箱侧面，"CARTRIDGES 7.62MM / M80 BALL LINKED" | 长箱第一种 |
| `codex-box-long-b.txt` | 同上 | `box-long-b.png`（1536 × 1024） | 长箱侧面，"AMMUNITION / 5.56MM 1680 RDS"，"LOT 23-41" | 长箱第二种 |
| `codex-box-short.txt` | 同上 | `box-short.png`（1024 × 1024） | 短箱侧面，"GRENADE HAND / FRAG M67" | 短箱 |
| `codex-box-end.txt` | 同上 | `box-end.png`（1024 × 1024） | 端面，提手木条，"A-23" | 所有箱子的端面 |
| `codex-box-lid.txt` | 同上 | `box-lid.png`（1536 × 1024） | 盖顶，顺长的木板、两个锈搭扣 | 所有箱子的盖顶 |

- 提示词要点：一张图只有一个面、撑满整张图、正视无透视、平光；写清这个面的真实尺寸（长宽比和模型一致）和上沿 5 厘米是盖板边。
