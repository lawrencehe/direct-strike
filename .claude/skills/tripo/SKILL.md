---
name: tripo
description: 用 Tripo CLI 从参考图或文字生成 3D 底模，再交给 Blender 修整。负责人给了参考图要"生成模型 / 出底模"、提到 Tripo、或找不到合适的现成模型时用。花积分前必须报价并等负责人同意。
argument-hint: "<参考图 | 文字描述>"
---

# Tripo 生成底模

## 参数

`$ARGUMENTS` 是参考图路径（`refer/` 里的）或文字描述。先按下面的规则报价，等负责人同意再生成。

规约见 `docs/art-sources.md` 的"四、用 Tripo 生成底模"，安装登录见 `docs/tools.md` 的"Tripo"（#72）。
完整的 CLI 规则：`tripo docs --llm`；模型、参数、价格：`tripo docs --topic commands/generate`。

## 铁律

- **只出底模**：生成结果不直接进 `assets/`，必须走 Blender 修整 → 预览图 → 负责人确认 → `/glb` 压缩 → 登记 `LICENSES.md`。
- **花积分前先报价**：先 `--dry-run --json`（不花钱），把命令、模型、预计积分告诉负责人，同意了再跑。
  `tripo redo`、`tripo make @last --then ...`、`tripo model texture` 都是新的花费，同样先问。
- 退出码 4（积分不够）立刻停，告诉负责人 `tripo topup`，不换模型、不换参数重试。退出码 7（网络）先 `tripo balance` 和 `tripo task list` 查是不是已经提交了，不重复提交。
- 不拿别的游戏截图、别人的模型渲染图生成（等于照搬别人作品）。参考图来自 `refer/` 或负责人给的链接。
- **贴图要去光照**（#169）：带贴图生成一律加 `-p delight=true -p texture_version=v3.5`。参考图里的光照（顶面被太阳照亮、侧面在阴影里）会被当成颜色画进贴图，
  游戏里太阳再照一遍，朝上的面就发白。CLI 不写 delight 时服务器按 `false` 处理（第一版军用卡车就是这样，`tripo-v1.json` 里是 `"delight": false`），文档写的默认 true 不可信。
  报价时看 `--dry-run` 的 payload 里有没有 `delight: true`，生成完看 `task.json` 再确认一次。
- 登录是负责人的事：没登录（退出码 3）就请负责人输入 `! tripo login --region ov`，不要让人把 key 贴进聊天。

## 步骤

```bash
export TRIPO_CLIENT_APP=claude          # 每条命令都带上（CLI 要求如实标注调用方）
tripo whoami                            # 确认登录和余额

# 1. 报价（不花积分）。底模一般用 H3.1。质量优先、成本兼顾（#219）：去光、PBR、4K 贴图必开；
#    超清几何 -p geometry_quality=detailed（+20）只给要烘法线的细碎凹凸道具，face_limit 放到 50万–100万；规则见 docs/art-sources.md
NAME=container-40ft
OUT=assets-src/maps/yard/props/$NAME/raw     # 地图道具；枪、人物放 assets-src/models/<类>/$NAME/raw（规则见 assets-src/README.md）
tripo make refer/<分类>/<图>.jpg --model H3.1 -p pbr=true -p face_limit=20000 \
  -p delight=true -p texture_version=v3.5 -p texture_quality=detailed \
  -o "$OUT" --name "$NAME" --dry-run --json
#   多视角：tripo make 正面.jpg 侧面.jpg 背面.jpg ...（2–4 张，同一物体）
#   只有文字：tripo make "a rusty 40ft shipping container, battle damaged" ...
#   要干净拓扑（四边面）用 --model P2 -p quad=true（100–130 积分，输出 FBX）

# 2. 负责人同意后去掉 --dry-run 执行（阻塞，等它结束；不要自己加短于 15 分钟的超时）
tripo make ... --json --yes

# 3. 看 $OUT 里的 preview.png，再用项目工具看模型
node tools/glb.mjs info "$OUT"/model.glb
node tools/glb-view.mjs preview "$OUT"/model.glb --out tools/out/tripo-$NAME.jpg
```

输出目录 `raw/` 里有 `model.glb`、`preview.png`、`task.json`。整理成资产目录的标准样子（`assets-src/README.md`）：
`task.json` 挪到上一级改名 `tripo.json`，`preview.png` 改名 `tripo-preview.png` 和用到的参考图一起放 `ref/`（都进 git）；
`model.glb` 留在 `raw/`（不进 git），**马上** `tools/drive.sh push <前缀>` 传到云盘并提交 `assets-src/raw.md5`——花钱生成的，丢了不能免费重来。

## 修整（Blender，见 `/rig` 和 `assets-src/models/gun/ak47/build.py` 的写法）

先定哪些零件用 Tripo、哪些用代码建（`docs/art-sources.md` 的“代码建模和 AI 生成怎么分”，#268）：规则的形体、玩家贴近看的部位、要碰撞要复用的用代码，Tripo 只出不规则的零件或者当母版。

在资产目录（`<名字>/build.py`）写加工脚本，`blender -b --python` 跑，可重复生成：
1. 导入 `raw/model.glb`，按真实尺寸缩放（米），转到和同类模型一致的朝向，原点放底面中心（落地物体）。
2. 删掉悬空碎片、补洞，Decimate 减面（近处道具几千面，远景几百面）。
3. 材质：生成的贴图能用就留（转 WebP），烘进去的光影太重、太糊就换 Poly Haven / ambientCG 的 PBR 材质。
   **检查贴图有没有烘进光照**（#169）：比一比朝上的面和侧面的颜色亮度（打射线取 UV 采样，或者在均匀灯光下渲染顶视和侧视），同一种漆顶面亮很多就是烘进去了；
   再看 ORM 的粗糙度，漆面、帆布低于 0.5 会像塑料一样反光。修法用 `assets-src/maps/yard/props/tripo_fix.py` 的 `fix_textures`（压亮部、抬粗糙度、减金属度），
   预览图里用游戏同样的正午顶光看，别只看 Tripo 的 preview.png（它的灯光会把问题藏起来）。
4. 渲染预览图给负责人看；确认后导出 glb，`/glb` 压缩到 `assets/`，`/verify`。
5. `assets/LICENSES.md` 照"Tripo 生成的模型"一节登记（模型版本、任务号、改动）。

碰撞盒仍然用地图 json 的尺寸，不用生成的网格。

## 绑骨（没有骨骼的人物，#222）

负责人定：需要绑骨的优先用 Tripo，**先报积分（检查免费、绑骨 25 积分 / 个），同意就直接绑**。CLI 的 `anim rig` 没有 `--dry-run`，按官网价格报。
流程、坑和加工脚本见 `docs/art-sources.md` 的"给人物绑骨"。

```bash
D=assets-src/models/human/<名字>; mkdir -p $D/raw && cp 原始.glb $D/raw/inbox-original.glb
tripo anim check $D/raw/inbox-original.glb -o $D/raw/check --json --yes        # 免费；结果看 tripo task get <任务号> --json 的 output.riggable
tripo anim rig $D/raw/inbox-original.glb --model v3.0 --rig-type biped --spec mixamo --out-format glb -o $D/raw/rig --json --yes
# 输出的 model.glb → $D/raw/rigged.glb，task.json → $D/tripo.json，preview.png → $D/ref/tripo-preview.png；马上 tools/drive.sh push models/human/<名字>
# 加工照 field-soldier/build.sh 写一份（tripo_prep.py → rig.sh add-anim ×3 → glb.mjs optimize）
```
