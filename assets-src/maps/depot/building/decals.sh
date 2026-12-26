#!/usr/bin/env bash
# 仓储站西楼的贴片图（#389，方案 C：白墙深蓝墙裙）→ ref/tex/ 下的三张图集
#   assets-src/maps/depot/building/decals.sh
# 原图要先拉下来：tools/drive.sh pull maps/depot maps/outpost
# - 剥落露砖、弹坑、熏黑和流痕：和哨所主楼用同一批原图（../../outpost/building/），裁法照抄它的 decals.sh
# - 墙裙掉漆：换成深蓝漆的（raw/ref-gen/codex/dado-chips-navy.png，品红底）
# - 模板字：raw/ref-gen/codex/stencil.png（黑底白字）→ 只留透明度，漆的颜色游戏里给（graphics.labelMaterials 的 depot_stencil）
# 出：decal-atlas.webp + .json、stain-atlas.webp + .json（和哨所的一样，直接拷）、stencil-atlas.webp + .json
set -euo pipefail
cd "$(dirname "$0")"
RAW=raw/ref-gen/codex
OP=../../outpost/building
OUT=ref/tex
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$OUT"

key() {   # 品红抠图：key 原图 输出
  magick "$1" -alpha off -fx 'min(r,b)-g' -level 22%,55% -negate "$T/a.png"
  magick "$1" -alpha off -fx 'r-max(0,min(r,b)-g)' -channel R -separate "$T/r.png"
  magick "$1" -alpha off -fx 'b-max(0,min(r,b)-g)' -channel B -separate "$T/b.png"
  magick "$1" -alpha off -channel G -separate "$T/g.png"
  magick "$T/r.png" "$T/g.png" "$T/b.png" -combine "$T/a.png" -compose CopyOpacity -composite "$2"
}
cut() {   # 从抠好的图里按框裁一块、去掉透明边：cut 图 名字 宽x高+左+上 [别的 magick 参数…]
  local src=$1 n=$2 box=$3; shift 3
  magick "$src" -crop "$box" +repage -channel A -fx 'a<0.03?0:a' +channel -trim +repage -bordercolor none -border 3 "$@" "$T/$n.png"
}

key "$OP/$RAW/peel-brick.png" "$T/peel.png"
P="-modulate 80,82"
cut "$T/peel.png" peel-1 "855x610+20+60" $P
cut "$T/peel.png" peel-2 "340x650+885+25" $P
cut "$T/peel.png" peel-3 "475x500+15+700" $P
cut "$T/peel.png" peel-4 "750x360+500+840" $P
# 深蓝墙裙掉漆四块（原图 1254²）：一大片带几个漆岛、一道横着蹭的、一片小碎片、一块墙根返潮起皮的
key "$RAW/dado-chips-navy.png" "$T/chips.png"
C="-modulate 82,85"
cut "$T/chips.png" chip-1 "595x590+15+25" $C
cut "$T/chips.png" chip-2 "610x275+640+180" $C
cut "$T/chips.png" chip-3 "580x450+20+725" $C
cut "$T/chips.png" chip-4 "620x530+630+675" $C
key "$OP/$RAW/impacts.png" "$T/impacts.png"
I="-modulate 82,80 -resize 75%"
cut "$T/impacts.png" impact-1 "400x370+100+140" $I
cut "$T/impacts.png" impact-2 "520x420+675+135" $I
cut "$T/impacts.png" impact-3 "460x470+85+705" $I
cut "$T/impacts.png" impact-4 "430x410+730+745" $I

place() {  # place 行的上沿 名字…
  local y=$1 x=0; shift
  for n in "$@"; do
    local w h; w=$(magick identify -format %w "$T/$n.png"); h=$(magick identify -format %h "$T/$n.png")
    [ $((x + w)) -le 2048 ] || { echo "✗ $n 放不下（这一排超过 2048）"; exit 1; }
    echo "$T/$n.png -geometry +$x+$y -composite" >> "$T/args"
    echo "  \"$n\": [$x, $y, $w, $h]," >> "$T/json"
    x=$((x + w + 6))
  done
}
: > "$T/args"; : > "$T/json"
place 0 peel-1 peel-2 peel-3
place 660 peel-4 chip-1 chip-2
place 1260 chip-3 chip-4 impact-2
place 1800 impact-1 impact-3 impact-4
magick -size 2048x2200 xc:none $(cat "$T/args") -resize '2048x2048!' -quality 92 "$OUT/decal-atlas.webp"
{ echo '{'; cat "$T/json"; echo '  "size": [2048, 2200]'; echo '}'; } > "$OUT/decal-atlas.json"

# 污渍图集和哨所的一模一样
[ -f "$OP/ref/tex/stain-atlas.webp" ] || "$OP/decals.sh"
cp "$OP/ref/tex/stain-atlas.webp" "$OP/ref/tex/stain-atlas.json" "$OUT/"

# 模板字（原图 1536 × 1024，位置不动）：亮度当透明度，颜色全白；框是照着原图量的，再按字的实际边收紧
magick "$RAW/stencil.png" -alpha off -colorspace Gray -level 10%,82% "$T/sa.png"
magick -size 1536x1024 xc:white "$T/sa.png" -compose CopyOpacity -composite -quality 92 "$OUT/stencil-atlas.webp"
{
  echo '{'
  while read -r n box; do
    bx=${box#*+}; by=${bx#*+}; bx=${bx%+*}
    bb=$(magick "$T/sa.png" -crop "$box" +repage -threshold 12% -format '%@' info:)     # 宽x高+左+上，相对裁出来的框
    wh=${bb%%+*}; xy=${bb#*+}
    echo "  \"$n\": [$((bx + ${xy%+*} - 4)), $((by + ${xy#*+} - 4)), $((${wh%x*} + 8)), $((${wh#*x} + 8))],"
  done <<'EOF'
depot2 1400x300+70+40
n 270x290+200+395
s 260x300+1050+390
arrow 630x250+60+750
exit 640x250+845+750
EOF
  echo '  "size": [1536, 1024]'; echo '}'
} > "$OUT/stencil-atlas.json"
ls -la "$OUT"; cat "$OUT/stencil-atlas.json" "$OUT/decal-atlas.json"
