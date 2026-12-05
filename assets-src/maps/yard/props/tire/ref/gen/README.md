# 轮胎参考图的生成记录（#219）

| 步骤 | 工具和模型 | 提示词 | 输入图 | 原图（raw/ref-gen/codex/） | 用在 |
|---|---|---|---|---|---|
| 旧轿车胎（无轮毂） | codex exec，内置生图（gpt-image-2） | `tire-car-worn.txt` | 无 | `tire-car-worn.png` | `ref/tire-car-worn.jpg`，Tripo 单图生成 |
| 带锈钢圈的轻卡胎 | 同上 | `tire-steel-rim.txt` | 无 | `tire-steel-rim.png` | `ref/tire-steel-rim.jpg`，Tripo 单图生成 |
| 重型卡车越野胎 | 同上 | `tire-truck-heavy.txt` | 无 | `tire-truck-heavy.png` | `ref/tire-truck-heavy.jpg`，Tripo 单图生成 |

`ref/` 里是原图转的 JPG（质量 90），PNG 原图在 `raw/ref-gen/codex/`（云盘）。
生成：负责人在 Tripo Studio 网页上用这些图生成（图生 3D、超清几何、AI 补全 & 3D 增强、4K 纹理、去光、PBR），网页没有任务号，所以没有 `tripo.json`。

轮胎是回转体，3/4 俯视一张图就能看到胎面和侧面，不出多视角。
