#!/usr/bin/env bash
# tactical-soldier NPC 模型的加工流程（#222）：
#   1. raw/rigged.glb 是 Tripo 自动绑骨（--spec mixamo）的结果，任务号见 tripo.json
#   2. ../tripo_prep.py：转 180°、缩放到 1.78 米，静止姿态从 A 字摆成 init_soldier 的 T 字（不然移植的动画手臂会插进身体）
#   3. rig.sh add-anim：从 init_soldier 的输出（tools/out/init_soldier/full.glb）移植 Idle / Walk / Run / CrouchIdle / CrouchWalk / Jump（同为 Mixamo 骨骼）
#   4. glb.mjs optimize：贴图缩到 1024 转 WebP，网格 meshopt 压缩
# 原始文件在 raw/（不进 git），先 tools/drive.sh pull models/human/tactical-soldier models/human/init_soldier
# 用法：在仓库根目录运行 assets-src/models/human/tactical-soldier/build.sh
set -euo pipefail
cd "$(dirname "$0")/../../../.."
[ -f tools/out/init_soldier/full.glb ] || assets-src/models/human/init_soldier/build.sh   # 动画来源（#223）
H=assets-src/models/human; S=$H/tactical-soldier; I=tools/out/init_soldier/full.glb; O=tools/out/tactical-soldier; mkdir -p $O
blender -b --python-exit-code 1 -P $H/tripo_prep.py -- $S/raw/rigged.glb $O/0.glb 1.78 $I | grep RESULT
tools/rig.sh add-anim $O/0.glb $I --name Idle --clip Idle -o $O/1.glb ${FORCE:-}
tools/rig.sh add-anim $O/1.glb $I --name Walk --clip Walk -o $O/2.glb ${FORCE:-}
tools/rig.sh add-anim $O/2.glb $I --name Run --clip Run -o $O/3.glb ${FORCE:-}
tools/rig.sh add-anim $O/3.glb $I --name CrouchIdle --clip CrouchIdle -o $O/3a.glb ${FORCE:-}
tools/rig.sh add-anim $O/3a.glb $I --name CrouchWalk --clip CrouchWalk -o $O/3b.glb ${FORCE:-}
tools/rig.sh add-anim $O/3b.glb $I --name Jump --clip Jump -o $O/3c.glb ${FORCE:-}
rm -f assets/models/human/tactical-soldier.glb
node tools/glb.mjs optimize $O/3c.glb assets/models/human/tactical-soldier.glb --texture-size 1024
