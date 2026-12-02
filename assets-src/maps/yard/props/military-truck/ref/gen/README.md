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
