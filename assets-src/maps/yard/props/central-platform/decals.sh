#!/usr/bin/env bash
# 中央平台的贴片和伪装网贴图（#300、#301）：codex 原图（raw/ref-gen/codex/，云盘）→ ref/tex/ 下的图
#   assets-src/maps/yard/props/central-platform/decals.sh
# 原图要先拉下来：tools/drive.sh pull maps/yard/props/central-platform
# - 品红底（#FF00FF）的图：m = min(R,B) - G 越大越透明；边缘的品红溢色从 R、B 里减掉
# - 白底的红色手喷字：漆在白底上 C = (1-a)·白 + a·漆，由 G 通道算 a，再反推漆色（喷漆的毛边保留成半透明）
# - 白底的污渍（#301）：不抠，白底原样留着，游戏里和底下的水泥相乘（白 = 不变），所以污渍图集没有透明度
# 出：decal-atlas.webp + .json（带透明度的贴片：警戒胶带、模板字、警示牌、弹坑、警戒漆带、手喷字）、
#     stain-atlas.webp + .json（污渍贴片：流痕、墙面污渍、地面污渍）、net.webp、ebox.webp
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

# 弹坑（#301，品红底）：六个，各自裁掉透明边，缩到 300 × 245 以内；压暗一点（原图是新茬的浅色，贴在深色旧水泥上太跳）
key "$RAW/impacts.png" "$T/impacts.png"
cells "$T/impacts.png" impact- 1 2 3 4 5 6
D=$OUT/decal
for i in 1 2 3 4 5 6; do magick "$D/impact-$i.webp" -resize '300x245>' -modulate 74,85 -quality 92 "$D/impact-$i.webp"; done
for f in "$D"/spray-*.webp; do magick "$f" -resize '336x460>' -quality 92 "$f"; done
# 警戒漆带压暗一点：原来是画进水泥贴图里、跟着水泥的深浅走的，单独贴上去太新太亮
for f in "$D"/hazard-*.webp; do magick "$f" -modulate 84,92 -quality 92 "$f"; done

# 贴片图集 2048 × 2048（位置写进 decal-atlas.json，像素，左上角起）：
#   0 ~ 1024：三条胶带，模板字、警示牌，一块牌子背面（锈铁），右边空着的地方放六个弹坑
#   1030 ~ 1570：四条警戒漆带；1580 ~ 2040：六个红色手喷字
SPRAYS="keep-out danger arrow no-entry x-circle a02"
magick -size 2048x2048 xc:none \
  "$D/impact-1.webp" -geometry +1420+262 -composite "$D/impact-2.webp" -geometry +1730+262 -composite \
  "$D/impact-3.webp" -geometry +1420+512 -composite "$D/impact-4.webp" -geometry +1730+512 -composite \
  "$D/impact-5.webp" -geometry +1420+762 -composite "$D/impact-6.webp" -geometry +1730+762 -composite \
  \( "$D/hazard-1.webp" -resize '2048x125!' \) -geometry +0+1030 -composite \
  \( "$D/hazard-2.webp" -resize '2048x125!' \) -geometry +0+1166 -composite \
  \( "$D/hazard-3.webp" -resize '2048x125!' \) -geometry +0+1302 -composite \
  \( "$D/hazard-4.webp" -resize '2048x125!' \) -geometry +0+1438 -composite \
  $(i=0; for n in $SPRAYS; do echo "$D/spray-$n.webp -geometry +$((i * 341))+1580 -composite"; i=$((i + 1)); done) \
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
  echo '  "size": [2048, 2048],'
  echo '  "tape-1": [0, 0, 2048, 78], "tape-2": [0, 84, 2048, 78], "tape-3": [0, 168, 2048, 78],'
  for e in "stencil-a02 0 260" "stencil-bay07 400 260" "stencil-maxload 810 260" "plate-danger 0 580" "plate-noentry 400 580" "plate-authorized 800 580"; do
    set -- $e; s=$(magick identify -format '%w, %h' "$D/$1.webp")
    echo "  \"$1\": [$2, $3, $s],"
  done
  i=0; for e in "1 1420 262" "2 1730 262" "3 1420 512" "4 1730 512" "5 1420 762" "6 1730 762"; do
    set -- $e; echo "  \"impact-$1\": [$2, $3, $(magick identify -format '%w, %h' "$D/impact-$1.webp")],"
  done
  echo '  "hazard-1": [0, 1030, 2048, 125], "hazard-2": [0, 1166, 2048, 125], "hazard-3": [0, 1302, 2048, 125], "hazard-4": [0, 1438, 2048, 125],'
  i=0; for n in $SPRAYS; do echo "  \"spray-$n\": [$((i * 341)), 1580, $(magick identify -format '%w, %h' "$D/spray-$n.webp")],"; i=$((i + 1)); done
  echo '  "back": [1250, 590, 140, 140]'
  echo '}'
} > "$OUT/decal-atlas.json"

# 伪装网（俯视，破洞是品红）：抠成透明，1024
key "$RAW/net.png" "$T/net.png"
# 压暗、偏橄榄绿一点：原图偏暖，太阳一照发粉（#300 预览时看到的）
magick "$T/net.png" -channel R -evaluate multiply 0.82 -channel G -evaluate multiply 0.88 -channel B -evaluate multiply 0.78 +channel -resize 1024x1024 -quality 92 "$OUT/net.webp"
# 配电箱门板
magick "$RAW/ebox.png" -resize 512x768 -quality 90 "$OUT/ebox.webp"
# 散图不留（都在图集里）
rm -rf "$D"

# 污渍图集 2048 × 2048（#301，白底、没有透明度，游戏里相乘）：
#   0 ~ 683：五条竖向流痕（原图整张缩到 2048 宽，按列切）；690 ~ 1202：四块墙面污渍；1210 ~ 1722：四块地面污渍
# 白底压到纯白（-level 0%,95%）：差一点点不白，相乘以后就是一块看得出边的矩形
st() { magick "$RAW/$1.png" -alpha off -level 0%,95% "$T/$1.png"; }
st stain-streaks; st stain-blotches; st stain-floor
magick -size 2048x2048 xc:white \
  \( "$T/stain-streaks.png" -resize '2048x683!' \) -geometry +0+0 -composite \
  \( "$T/stain-blotches.png" -crop 2x2@ +repage -resize '512x512!' +append \) -geometry +0+690 -composite \
  \( "$T/stain-floor.png" -crop 2x2@ +repage -resize '512x512!' +append \) -geometry +0+1210 -composite \
  -quality 92 "$OUT/stain-atlas.webp"
cat > "$OUT/stain-atlas.json" <<'EOF'
{
  "size": [2048, 2048],
  "streak-rust1": [0, 0, 240, 683], "streak-water": [240, 0, 485, 683], "streak-rust2": [725, 0, 315, 683],
  "streak-algae": [1040, 0, 485, 683], "streak-dirt": [1525, 0, 523, 683],
  "blotch-mould": [0, 690, 512, 512], "blotch-soot": [512, 690, 512, 512], "blotch-grime": [1024, 690, 512, 512], "blotch-damp": [1536, 690, 512, 512],
  "floor-oil1": [0, 1210, 512, 512], "floor-oil2": [512, 1210, 512, 512], "floor-scuff": [1024, 1210, 512, 512], "floor-mud": [1536, 1210, 512, 512]
}
EOF
ls -la "$OUT"
