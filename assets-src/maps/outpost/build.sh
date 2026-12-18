#!/usr/bin/env bash
# 哨所地图自己的模型：Blender 建模 → 压缩进 assets/maps/outpost/props/（#340）
# 用法：assets-src/maps/outpost/build.sh        GEO=1 只建几何、不烘 AO（调形体时快）
#   building 是主楼、外楼梯和两条走廊：照着 maps/outpost.json 里 X70 以后的方块生成，改了布局重跑一遍
set -euo pipefail
cd "$(dirname "$0")/../../.."
DST=assets/maps/outpost/props
mkdir -p "$DST"
rm -f assets-src/maps/outpost/building/outpost-building.glb
blender -b --factory-startup --python assets-src/maps/outpost/building/build.py 2>&1 | grep -E "PART|SHEET|WROTE|Error|Traceback|line [0-9]|File \"" || true
[ -f assets-src/maps/outpost/building/outpost-building.glb ] || { echo "✗ building 没有导出（旧的模型没动）"; exit 1; }
rm -f "$DST/outpost-building.glb"
# 贴片的图先跑 building/decals.sh；两张图集 2048 原样进游戏
node tools/glb.mjs optimize assets-src/maps/outpost/building/outpost-building.glb "$DST/outpost-building.glb" --texture-size 2048 --float-position   # 楼有四十多米长，坐标量化后贴片会和墙抢深度（#355）
ls -la "$DST"
