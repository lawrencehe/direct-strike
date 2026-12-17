#!/usr/bin/env bash
# 砖墙的贴片图（#301）：codex 原图（raw/ref-gen/codex/，云盘）→ ref/tex/ 下的两张图集
#   assets-src/maps/yard/props/brick-wall/decals.sh
# 原图要先拉下来：tools/drive.sh pull maps/yard/props/brick-wall 和 maps/yard/props/central-platform（污渍用平台那几张原图）
# - 品红底（#FF00FF）的弹坑、抹灰：m = min(R,B) - G 越大越透明；边缘的品红溢色从 R、B 里减掉（同 central-platform/decals.sh）
# - 黑底的盐渍（泛白）：亮度当透明度，颜色统一成灰白
# - 白底的污渍：不抠，游戏里和底下的砖相乘（白 = 不变）
# 出：decal-atlas.webp + .json（带透明度：弹坑、剩下的抹灰、盐渍）、stain-atlas.webp + .json（污渍：流痕、熏黑、霉斑、脏水印、返潮）
set -euo pipefail
cd "$(dirname "$0")"
RAW=raw/ref-gen/codex
PRAW=../central-platform/raw/ref-gen/codex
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

# 弹坑六个（原图 1254²，框是照着原图量的）。原图是新茬的亮橙色，贴在深色的旧砖上像贴了几朵花：亮度压到一半多一点、降饱和
key "$RAW/brick-impacts.png" "$T/impacts.png"
I="-modulate 56,68"
cut "$T/impacts.png" impact-1 "300x320+50+200" $I
cut "$T/impacts.png" impact-2 "420x410+400+140" $I
cut "$T/impacts.png" impact-3 "350x360+880+170" $I
cut "$T/impacts.png" impact-4 "380x220+30+800" $I
cut "$T/impacts.png" impact-5 "360x330+450+735" $I
cut "$T/impacts.png" impact-6 "330x310+880+745" $I
# 剩下的抹灰四块（原图偏白，太阳底下一片死白：压暗）
key "$RAW/brick-plaster.png" "$T/plaster.png"
P="-modulate 70,85"
cut "$T/plaster.png" plaster-1 "800x540+15+95" $P
cut "$T/plaster.png" plaster-2 "300x680+865+20" $P
cut "$T/plaster.png" plaster-3 "590x500+70+715" $P
cut "$T/plaster.png" plaster-4 "320x300+815+795" $P
# 盐渍四块（黑底，2 × 2）：亮度 → 透明度（再打六折，只是薄薄一层），颜色统一成灰白；缩到 500 宽（本来就是糊的一片，不用大）
magick "$RAW/brick-salt.png" -alpha off -colorspace Gray -level 6%,88% -evaluate multiply 0.62 "$T/sa.png"
magick -size 1254x1254 xc:'#b4aea3' "$T/sa.png" -alpha off -compose CopyOpacity -composite "$T/salt.png"
k=1; for box in "627x627+0+0" "627x627+627+0" "627x627+0+627" "627x627+627+627"; do
  magick "$T/salt.png" -crop "$box" +repage -resize 500x500 "$T/salt-$k.png"; k=$((k + 1))
done

# 贴片图集 2048 × 2048：一排一排摆，位置写进 decal-atlas.json（像素，左上角起）
place() {  # place 行的上沿 名字… → 往 $T/args 里加合成参数，往 $T/json 里加一行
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
place 0 impact-1 impact-2 impact-3 impact-4 impact-5 impact-6
place 420 plaster-1 plaster-2 plaster-3 plaster-4
place 1110 salt-1 salt-2 salt-3 salt-4
magick -size 2048x2048 xc:none $(cat "$T/args") -quality 92 "$OUT/decal-atlas.webp"
{ echo '{'; cat "$T/json"; echo '  "size": [2048, 2048]'; echo '}'; } > "$OUT/decal-atlas.json"

# 散砖的图：从砖墙的平铺贴图（red_brick_03，assets-src/maps/yard/fetch_textures.py brick 下载的）里裁一块砖面
magick ../../raw/red_brick_03_diff_2k.jpg -crop 376x120+402+476 +repage -quality 90 "$OUT/loose-brick.webp"

# 污渍图集 2048 × 1200（白底、没有透明度，游戏里相乘）：用中央平台那两张原图（#301 的 stain-streaks、stain-blotches），不另外生成
#   0 ~ 683：五条竖向流痕；690 ~ 1202：霉斑、熏黑、脏水印、返潮
st() { magick "$PRAW/$1.png" -alpha off -level 0%,95% "$T/$1.png"; }
st stain-streaks; st stain-blotches
magick -size 2048x1202 xc:white \
  \( "$T/stain-streaks.png" -resize '2048x683!' \) -geometry +0+0 -composite \
  \( "$T/stain-blotches.png" -crop 2x2@ +repage -resize '512x512!' +append \) -geometry +0+690 -composite \
  -quality 90 "$OUT/stain-atlas.webp"
cat > "$OUT/stain-atlas.json" <<'EOF'
{
  "size": [2048, 1202],
  "streak-rust1": [0, 0, 240, 683], "streak-water": [240, 0, 485, 683], "streak-rust2": [725, 0, 315, 683],
  "streak-algae": [1040, 0, 485, 683], "streak-dirt": [1525, 0, 523, 683],
  "blotch-mould": [0, 690, 512, 512], "blotch-soot": [512, 690, 512, 512], "blotch-grime": [1024, 690, 512, 512], "blotch-damp": [1536, 690, 512, 512]
}
EOF
ls -la "$OUT"
