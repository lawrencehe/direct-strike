#!/usr/bin/env bash
# yard 地图道具：Blender 建模烘焙 → 压缩进 assets/maps/yard/props/（#50）
# 用法：assets-src/maps/yard/props/build.sh [container jersey ladder sandbag ammo brick platform crate drum truck tire]（不写就全做）
#   container、jersey、ladder（集装箱外挂直梯，#144）是纯 Blender 建模，脚本在本目录
#   sandbag 是沙袋墙：TripoSG（Colab）出四种袋子，assets-src/maps/yard/props/sandbag/build.py 随手垒成墙、烘贴图（#132；#283 颜色压深）
#   ammo 是弹药箱堆（A1、A2 和中央平台台上的掩体，台上那两堆带沙袋底座）：assets-src/maps/yard/props/ammo-box/build.py（#283）
#   brick 是出生点的砖墙（BW1、BW2）：assets-src/maps/yard/props/brick-wall/build.py（#283；#301 起墙身是平铺的砖 + 顶点色 + 贴片，贴片的图先跑 brick-wall/decals.sh）
#   depot-platform 只导出仓储站的东梯版（#384），同步碰撞后用仓储站 build.py 更新单文件版
#   platform 是中央战术平台：脚本建模 + 布料模拟的伪装网，assets-src/maps/yard/props/central-platform/build.py（#283、#300；贴花的图先跑 central-platform/decals.sh）
#   crate 是旧的弹药箱（Tripo 底模，assets-src/maps/yard/props/ammo-crate/build.py）：只用在卡车货斗里（#283 地上的堆换成 ammo）
#   drum 是油桶：Tripo 底模，修整脚本在 assets-src/maps/yard/props/steel-drum/build.py（#98）
#   truck 是军用卡车：车身脚本建模 + Tripo 底模里取的篷布，assets-src/maps/yard/props/military-truck/build.py（#268；要 raw/model.glb，tools/drive.sh pull maps/yard/props/military-truck）
#   调试时 TEX=512 assets-src/maps/yard/props/build.sh container 跑得快
set -euo pipefail
cd "$(dirname "$0")/../../../.."
OUT=tools/out/props
DST=assets/maps/yard/props
mkdir -p "$DST"
for p in ${@:-container jersey ladder sandbag ammo brick platform crate drum truck tire}; do
  if [ "$p" = sandbag ]; then
    blender -b --factory-startup --python assets-src/maps/yard/props/sandbag/build.py 2>&1 | grep -E "BAG|剔除|PART|WROTE|Error|Traceback" || true
    [ -f "$OUT/sandbag-triposg.glb" ] || { echo "✗ sandbag 没有导出"; exit 1; }
    rm -f "$DST/sandbag.glb"
    node tools/glb.mjs optimize "$OUT/sandbag-triposg.glb" "$DST/sandbag.glb" --texture-size 1024
    continue
  fi
  if [ "$p" = ammo ]; then
    blender -b --factory-startup --python assets-src/maps/yard/props/ammo-box/build.py 2>&1 | grep -E "PILE|透了|WROTE|Error|Traceback" || true
    rm -f "$DST/ammo-box.glb"
    node tools/glb.mjs optimize assets-src/maps/yard/props/ammo-box/ammo-box.glb "$DST/ammo-box.glb" --texture-size 1024
    continue
  fi
  if [ "$p" = brick ]; then
    # 墙身不烘贴图（#301：平铺的砖 + 顶点色 + 贴片）；贴片的图先跑 brick-wall/decals.sh，图集 2048 原样进游戏
    rm -f assets-src/maps/yard/props/brick-wall/brick-wall.glb
    blender -b --factory-startup --python assets-src/maps/yard/props/brick-wall/build.py 2>&1 | grep -E "PART|WROTE|Error|Traceback" || true
    [ -f assets-src/maps/yard/props/brick-wall/brick-wall.glb ] || { echo "✗ brick 没有导出（旧的模型没动）"; exit 1; }
    rm -f "$DST/brick-wall.glb"
    node tools/glb.mjs optimize assets-src/maps/yard/props/brick-wall/brick-wall.glb "$DST/brick-wall.glb" --texture-size 2048
    continue
  fi
  if [ "$p" = drum ]; then
    blender -b --factory-startup --python assets-src/maps/yard/props/steel-drum/build.py 2>&1 | grep -E "PART|BAKED|WROTE|Error|Traceback" || true
    rm -f "$DST/steel-drum.glb"
    node tools/glb.mjs optimize assets-src/maps/yard/props/steel-drum/steel-drum.glb "$DST/steel-drum.glb" --texture-size 1024
    continue
  fi
  if [ "$p" = tire ]; then
    # 轮胎（#219）：Tripo 网页生成的几种单个轮胎，修整脚本 assets-src/maps/yard/props/tire/build.py（高模烘法线到低模）
    blender -b --factory-startup --python assets-src/maps/yard/props/tire/build.py 2>&1 | grep -E "PART|BAKED|WROTE|Error|Traceback" || true
    for f in assets-src/maps/yard/props/tire/tire-*.glb; do
      rm -f "$DST/$(basename "$f")"
      node tools/glb.mjs optimize "$f" "$DST/$(basename "$f")" --texture-size 1024
    done
    continue
  fi
  if [ "$p" = truck ]; then
    rm -f assets-src/maps/yard/props/military-truck/military-truck.glb
    blender -b --factory-startup --python assets-src/maps/yard/props/military-truck/build.py 2>&1 | grep -E "烘焙|PART|WROTE|Error|Traceback|File \"" || true
    [ -f assets-src/maps/yard/props/military-truck/military-truck.glb ] || { echo "✗ truck 没有导出（旧的模型没动；要 raw/model.glb）"; exit 1; }
    rm -f "$DST/military-truck.glb"
    node tools/glb.mjs optimize assets-src/maps/yard/props/military-truck/military-truck.glb "$DST/military-truck.glb" --texture-size 2048
    continue
  fi
  if [ "$p" = platform ] || [ "$p" = depot-platform ]; then
    # 水泥台、楼梯不烘贴图（#301：平铺的底 + 顶点色 + 贴片）；栏杆 2048、钢架 1024，贴片图集和污渍图集各 2048
    map=yard
    depot=0
    if [ "$p" = depot-platform ]; then map=depot; depot=1; fi
    DEPOT="$depot" TEX="${TEX:-2048}" blender -b --factory-startup --python-exit-code 1 --python assets-src/maps/yard/props/central-platform/build.py
    dst="assets/maps/$map/props/central-platform.glb"
    node tools/glb.mjs optimize "assets-src/maps/$map/props/central-platform/central-platform.glb" "$OUT/central-platform-$map.glb" --texture-size "${TEX:-2048}"
    cp "$OUT/central-platform-$map.glb" "$dst"
    if [ "$map" = depot ]; then node tools/mapkit/sync-platform.mjs depot; fi
    continue
  fi
  if [ "$p" = crate ]; then
    blender -b --factory-startup --python assets-src/maps/yard/props/ammo-crate/build.py 2>&1 | grep -E "PART|DROP|BAKED|WROTE|Error|Traceback" || true
    rm -f "$DST/ammo-crate.glb"
    node tools/glb.mjs optimize assets-src/maps/yard/props/ammo-crate/ammo-crate.glb "$DST/ammo-crate.glb" --texture-size 2048
    continue
  fi
  blender -b --factory-startup --python "assets-src/maps/yard/props/$p.py" 2>&1 | grep -E "烘焙|导出|三角形|Error|Traceback|File \"" || true
  [ -f "$OUT/$p.glb" ] || { echo "✗ $p 没有导出"; exit 1; }
  rm -f "$DST/$p.glb"
  node tools/glb.mjs optimize "$OUT/$p.glb" "$DST/$p.glb" --texture-size "${TEX:-2048}"
done
# 集装箱的其他颜色：颜色贴图单独放，游戏里按颜色换
for f in "$OUT"/container_*_diff.png; do
  [ -e "$f" ] || continue
  magick "$f" -quality 85 "$DST/$(basename "${f%.png}").webp"
done
ls -la "$DST"
