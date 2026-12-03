#!/usr/bin/env bash
# 敌我识别灯（#190）：Blender 建模 → 压缩进 assets/models/gear/iff-light.glb
set -euo pipefail
cd "$(dirname "$0")/../../../.."
blender -b --factory-startup --python-exit-code 1 --python assets-src/models/gear/iff-light/build.py 2>&1 | grep -E "WROTE|Error|Traceback|File \"" || true
[ -f tools/out/gear/iff-light.glb ] || { echo "✗ 没有导出"; exit 1; }
mkdir -p assets/models/gear
rm -f assets/models/gear/iff-light.glb
node tools/glb.mjs optimize tools/out/gear/iff-light.glb assets/models/gear/iff-light.glb
node tools/glb.mjs info assets/models/gear/iff-light.glb
