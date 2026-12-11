#!/usr/bin/env bash
# 中央平台的贴花和伪装网贴图（#300）：codex 原图（raw/ref-gen/codex/，云盘）→ ref/tex/ 下带透明度的图
#   assets-src/maps/yard/props/central-platform/decals.sh
# 原图要先拉下来：tools/drive.sh pull maps/yard/props/central-platform
# - 品红底（#FF00FF）的图：m = min(R,B) - G 越大越透明；边缘的品红溢色从 R、B 里减掉
# - 白底的红色手喷字：漆在白底上 C = (1-a)·白 + a·漆，由 G 通道算 a，再反推漆色（喷漆的毛边保留成半透明）
# 出：decal/（画进水泥贴图的喷字、警戒漆带）、decal-atlas.webp + decal-atlas.json（贴片用：模板字、警示牌、警戒胶带）、net.webp、ebox.webp
set -euo pipefail
cd "$(dirname "$0")"
RAW=raw/ref-gen/codex
OUT=ref/tex
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$OUT/decal"

key() {   # 品红抠图：key 原图 输出
  magick "$1" -alpha off -fx 'min(r,b)-g' -level 22%,55% -negate "$T/a.png"
  magick "$1" -alpha off -fx 'r-max(0,min(r,b)-g)' -channel R -separate "$T/r.png"
  magick "$1" -alpha off -fx 'b-max(0,min(r,b)-g)' -channel B -separate "$T/b.png"
  magick "$1" -alpha off -channel G -separate "$T/g.png"
  magick "$T/r.png" "$T/g.png" "$T/b.png" -combine "$T/a.png" -compose CopyOpacity -composite "$2"
}
rows() {  # 横条的上下沿（alpha 按行平均 > 50%）：rows 图 → "起 止" 每行一条
  local h; h=$(magick identify -format %h "$1")
  magick "$1" -alpha extract -scale "1x$h!" -depth 8 txt:- | tail -n +2 | awk -F'[(,]' '{v=$4+0; if(v>128&&s<0){s=NR-1} if(v<=128&&s>=0){print s, NR-1; s=-1}} BEGIN{s=-1} END{if(s>=0)print s, NR}'
}
cells() { # 3 × 2 网格的六格，各自裁掉透明边：cells 图 名字前缀 名字…
  local src=$1 pre=$2; shift 2
  local W H k=0; W=$(magick identify -format %w "$src"); H=$(magick identify -format %h "$src")
  for n in "$@"; do
    local cw=$((W / 3)) ch=$((H / 2)) cx=$(( (k % 3) * (W / 3) )) cy=$(( (k / 3) * (H / 2) ))
    magick "$src" -crop "${cw}x${ch}+${cx}+${cy}" +repage -channel A -fx 'a<0.03?0:a' +channel -trim +repage -bordercolor none -border 4 -quality 92 "$OUT/decal/$pre$n.webp"
    k=$((k + 1))
  done
}

# 警戒漆带：四条，各裁一条
key "$RAW/hazard-band.png" "$T/hazard.png"
i=1; while read -r a b; do
  magick "$T/hazard.png" -crop "$(magick identify -format %w "$T/hazard.png")x$((b - a - 4))+0+$((a + 2))" +repage -quality 92 "$OUT/decal/hazard-$i.webp"; i=$((i + 1))
done < <(rows "$T/hazard.png")

# 红色手喷字（白底）
magick "$RAW/spray-red.png" -alpha off -channel G -separate -negate -level 0%,80% "$T/sa.png"
magick "$RAW/spray-red.png" -alpha off "$T/sa.png" -fx 'v.r<0.02 ? 0 : (u - (1 - v.r)) / v.r' -clamp "$T/sc.png"
magick "$T/sa.png" -level 6%,100% "$T/sa2.png"
magick "$T/sc.png" "$T/sa2.png" -alpha off -compose CopyOpacity -composite "$T/spray.png"
cells "$T/spray.png" spray- keep-out danger arrow no-entry x-circle a02

# 模板字和警示牌、警戒胶带
key "$RAW/signs.png" "$T/signs.png"
cells "$T/signs.png" "" stencil-a02 stencil-maxload plate-danger plate-noentry stencil-bay07 plate-authorized
key "$RAW/tape.png" "$T/tape.png"
i=1; while read -r a b; do
  magick "$T/tape.png" -crop "$(magick identify -format %w "$T/tape.png")x$((b - a + 2))+0+$((a - 1))" +repage -quality 92 "$OUT/decal/tape-$i.webp"; i=$((i + 1))
done < <(rows "$T/tape.png")

# 贴片图集 2048 × 1024：上面三条胶带，下面模板字、警示牌，右下一块牌子背面（锈铁）。位置写进 decal-atlas.json（像素，左上角起）
D=$OUT/decal
magick -size 2048x1024 xc:none \
  \( "$D/tape-1.webp" -resize '2048x78!' \) -geometry +0+0 -composite \
  \( "$D/tape-2.webp" -resize '2048x78!' \) -geometry +0+84 -composite \
  \( "$D/tape-3.webp" -resize '2048x78!' \) -geometry +0+168 -composite \
  "$D/stencil-a02.webp" -geometry +0+260 -composite \
  "$D/stencil-bay07.webp" -geometry +400+260 -composite \
  "$D/stencil-maxload.webp" -geometry +810+260 -composite \
  "$D/plate-danger.webp" -geometry +0+580 -composite \
  "$D/plate-noentry.webp" -geometry +400+580 -composite \
  "$D/plate-authorized.webp" -geometry +800+580 -composite \
  \( -size 160x160 xc:'#45372b' -attenuate 0.5 +noise Gaussian -modulate 100,35 -blur 0x1 \) -geometry +1240+580 -composite \
  -quality 92 "$OUT/decal-atlas.webp"
{
  echo '{'
  echo '  "size": [2048, 1024],'
  echo '  "tape-1": [0, 0, 2048, 78], "tape-2": [0, 84, 2048, 78], "tape-3": [0, 168, 2048, 78],'
  for e in "stencil-a02 0 260" "stencil-bay07 400 260" "stencil-maxload 810 260" "plate-danger 0 580" "plate-noentry 400 580" "plate-authorized 800 580"; do
    set -- $e; s=$(magick identify -format '%w, %h' "$D/$1.webp")
    echo "  \"$1\": [$2, $3, $s],"
  done
  echo '  "back": [1250, 590, 140, 140]'
  echo '}'
} > "$OUT/decal-atlas.json"

# 伪装网（俯视，破洞是品红）：抠成透明，1024
key "$RAW/net.png" "$T/net.png"
# 压暗、偏橄榄绿一点：原图偏暖，太阳一照发粉（#300 预览时看到的）
magick "$T/net.png" -channel R -evaluate multiply 0.82 -channel G -evaluate multiply 0.88 -channel B -evaluate multiply 0.78 +channel -resize 1024x1024 -quality 92 "$OUT/net.webp"
# 配电箱门板
magick "$RAW/ebox.png" -resize 512x768 -quality 90 "$OUT/ebox.webp"
# 只给贴片用的散图不留（都在图集里）
rm -f "$D"/tape-*.webp "$D"/stencil-*.webp "$D"/plate-*.webp
ls -la "$OUT" "$OUT/decal"
