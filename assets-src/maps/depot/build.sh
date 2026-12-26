#!/usr/bin/env bash
# 仓储站自己的模型：西楼（#389）。Blender 建模 → 压缩进 assets/maps/depot/props/
# 用法：assets-src/maps/depot/build.sh        GEO=1 只建几何、不烘 AO（调形体时快）
#   建模脚本和哨所主楼共用（assets-src/maps/outpost/building/build.py），这栋楼的配色、断口、模板字在 building/config.py；
#   形体读 maps/depot.json 的方块，改了布局重跑一遍。贴片的图先跑 building/decals.sh
#   中央平台（单梯版）不在这里：assets-src/maps/yard/props/build.sh depot-platform
set -euo pipefail
cd "$(dirname "$0")/../../.."
DST=assets/maps/depot/props
SRC=assets-src/maps/depot/building
mkdir -p "$DST"
rm -f "$SRC/depot-building.glb"
BUILDING="$SRC/config.py" blender -b --factory-startup --python assets-src/maps/outpost/building/build.py 2>&1 | grep -E "PART|SHEET|WROTE|Error|Traceback|line [0-9]|File \"" || true
[ -f "$SRC/depot-building.glb" ] || { echo "✗ building 没有导出（旧的模型没动）"; exit 1; }
rm -f "$DST/depot-building.glb"
node tools/glb.mjs optimize "$SRC/depot-building.glb" "$DST/depot-building.glb" --texture-size 2048 --float-position   # 楼长 24 米，坐标量化后贴片会和墙抢深度（#355）
ls -la "$DST"
