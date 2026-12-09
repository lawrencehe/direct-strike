#!/usr/bin/env bash
# 打包 Blender 地图工具（#115）：插件代码 + 还原过的道具模型 + 游戏的地图文件 → 一个 zip，在 Blender 里"从磁盘安装"。
# 用法：tools/mapkit/build.sh [输出目录]        默认 tools/out/mapkit/
# 版本号跟着游戏走。给负责人用 tools/drive.sh mapkit（打包并传到云盘 mapkit/，#151），deploy.sh 每次发布后会调它
# ds_mapkit.json 里的 hash 是除版本号以外全部内容的哈希：插件代码、模型、地图都没变，hash 就不变，云盘上不用换
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=$(python3 -c 'import os,sys;print(os.path.abspath(sys.argv[1]))' "${1:-tools/out/mapkit}")   # macOS 的 realpath 没有 -m
VER=$(head -1 README.md | grep -oE 'v[0-9]+\.[0-9]+' | tr -d v)
# 插件版本 = 游戏版本 + 打包时间（0.61.202612010917）：Blender 的扩展仓库按版本号判断有没有更新，同一个游戏版本里重打的包也要更大（#151）
STAMP=$(date +%Y%m%d-%H%M)
# Blender 按语义化版本解析，段里不能有前导 0（v1.00 的 "00" 会让插件装不上）：小版本按整数写，1.00 → 1.0、1.05 → 1.5，同一主版本里顺序不变
PKG="${VER%%.*}.$((10#${VER#*.})).$(echo "$STAMP" | tr -d -)"
STAGE=tools/out/mapkit-stage
rm -rf "$STAGE"
mkdir -p "$STAGE/maps" "$OUT"
cp tools/mapkit/ds_mapkit/*.py "$STAGE/"
sed "s/^version = .*/version = \"$PKG\"/" tools/mapkit/ds_mapkit/blender_manifest.toml > "$STAGE/blender_manifest.toml"
for m in maps/*.json; do
  cp "$m" "$STAGE/maps/"
  node tools/mapkit/decode-props.mjs "$m" "$STAGE/assets" > /dev/null
done
rm -f "$OUT/ds_mapkit.zip"
(cd "$STAGE" && zip -qr -X "$OUT/ds_mapkit.zip" .)
HASH=$(python3 - "$STAGE" <<'PY'
import hashlib, os, re, sys
root, h = sys.argv[1], hashlib.sha256()
for d, _, fs in sorted(os.walk(root)):
    for f in sorted(fs):
        p = os.path.join(d, f); data = open(p, 'rb').read()
        if f == 'blender_manifest.toml': data = re.sub(rb'(?m)^version = .*$', b'', data)
        h.update(os.path.relpath(p, root).encode() + b'\0' + hashlib.sha256(data).digest())
print(h.hexdigest()[:16])
PY
)
printf '{"version": "%s", "package": "%s", "stamp": "%s", "bytes": %s, "hash": "%s"}\n' "$VER" "$PKG" "$STAMP" "$(wc -c < "$OUT/ds_mapkit.zip" | tr -d " ")" "$HASH" > "$OUT/ds_mapkit.json"
echo "Blender 地图工具 v${VER}（插件版本 ${PKG}）：${OUT}/ds_mapkit.zip（$(du -h "$OUT/ds_mapkit.zip" | cut -f1)）"
