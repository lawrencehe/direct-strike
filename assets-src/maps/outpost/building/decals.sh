#!/usr/bin/env bash
# 哨所主楼的贴片图（#340）：codex 原图（raw/ref-gen/codex/，云盘）→ ref/tex/ 下的两张图集
#   assets-src/maps/outpost/building/decals.sh
# 原图要先拉下来：tools/drive.sh pull maps/outpost
# - 品红底（#FF00FF）的剥落露砖、墙裙掉漆、弹坑：抠法同 yard/props/brick-wall/decals.sh
# - 白底的熏黑：不抠，游戏里和底下的墙相乘（白 = 不变）；流痕、返潮用中央平台那张处理好的污渍图集里的
# 出：decal-atlas.webp + .json（带透明度）、stain-atlas.webp + .json（污渍）
set -euo pipefail
cd "$(dirname "$0")"
RAW=raw/ref-gen/codex
PLAT=../../yard/props/central-platform/ref/tex/stain-atlas.webp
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

# 抹灰剥落露砖四块（原图 1254²，框是照着原图量的）。砖和抹灰压暗一点：原图在太阳底下偏亮偏艳
key "$RAW/peel-brick.png" "$T/peel.png"
P="-modulate 80,82"
cut "$T/peel.png" peel-1 "855x610+20+60" $P
cut "$T/peel.png" peel-2 "340x650+885+25" $P
cut "$T/peel.png" peel-3 "475x500+15+700" $P
cut "$T/peel.png" peel-4 "750x360+500+840" $P
# 墙裙掉漆四块
key "$RAW/dado-chips.png" "$T/chips.png"
C="-modulate 82,85"
cut "$T/chips.png" chip-1 "590x530+20+65" $C
cut "$T/chips.png" chip-2 "615x230+640+235" $C
cut "$T/chips.png" chip-3 "560x510+25+695" $C
cut "$T/chips.png" chip-4 "625x490+625+715" $C
# 弹坑四组（缩到 75%：一个坑本来就只有十几厘米）
key "$RAW/impacts.png" "$T/impacts.png"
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
place 1200 chip-3 chip-4 impact-2
place 1720 impact-1 impact-3 impact-4
magick -size 2048x2048 xc:none $(cat "$T/args") -quality 92 "$OUT/decal-atlas.webp"
{ echo '{'; cat "$T/json"; echo '  "size": [2048, 2048]'; echo '}'; } > "$OUT/decal-atlas.json"

# 污渍图集 2048 × 1720（白底、没有透明度，游戏里相乘）：
#   0 ~ 683：中央平台的五条竖向流痕；690 ~ 1202：熏黑四块（这次生成的）；1208 ~ 1720：平台的脏水印、返潮
magick "$RAW/scorch.png" -alpha off -level 0%,96% "$T/scorch.png"
magick -size 2048x1720 xc:white \
  \( "$PLAT" -crop 2048x683+0+0 +repage \) -geometry +0+0 -composite \
  \( "$T/scorch.png" -crop 2x2@ +repage -resize '512x512!' +append \) -geometry +0+690 -composite \
  \( "$PLAT" -crop 1024x512+1024+690 +repage \) -geometry +0+1208 -composite \
  -quality 90 "$OUT/stain-atlas.webp"
cat > "$OUT/stain-atlas.json" <<'EOF'
{
  "size": [2048, 1720],
  "streak-rust1": [0, 0, 240, 683], "streak-water": [240, 0, 485, 683], "streak-rust2": [725, 0, 315, 683],
  "streak-algae": [1040, 0, 485, 683], "streak-dirt": [1525, 0, 523, 683],
  "scorch-up": [0, 690, 512, 512], "scorch-haze": [512, 690, 512, 512], "scorch-plume": [1024, 690, 512, 512], "scorch-burst": [1536, 690, 512, 512],
  "blotch-grime": [0, 1208, 512, 512], "blotch-damp": [512, 1208, 512, 512]
}
EOF
ls -la "$OUT"
