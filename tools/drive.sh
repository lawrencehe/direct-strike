#!/usr/bin/env bash
# 云盘中转：负责人的 Google Drive 项目文件夹 ↔ 开发机（#135、#136）。规则和配置见 docs/tools.md 的"云盘"。
#
#   tools/drive.sh status [前缀…]          本地 raw/ 和清单 assets-src/raw.md5 对比（缺的、和清单不一样的、清单里没有的）
#   tools/drive.sh pull [前缀…]            云盘 assets-raw/ → assets-src/<前缀>/raw/，只下缺的和变了的；不写前缀就全部（约 900 MB）
#   tools/drive.sh push [--force] [前缀…]  本地 raw/ → 云盘 assets-raw/（只增改，不删云盘上的），然后重写清单；
#                                          本地是被换掉过的旧版本就拒绝上传，不盖云盘上的新文件（--force 硬传）
#   tools/drive.sh refer pull|push         参考图 refer/ ↔ 云盘 refer/（同样只增改不删）
#   tools/drive.sh inbox [目录]            列出云盘 inbox/（负责人给的文件）；给了目录就下载到那里
#   tools/drive.sh preview <glb> [目录]    出 4 个角度的预览图 + 转一圈的 turntable.mp4（默认 tools/out/share/<名字>/）
#   tools/drive.sh outbox <文件…>          上传到云盘 outbox/（Claude 给负责人一个人看的：俯视图、截图），不分享
#   tools/drive.sh share <名字> <文件…>    上传到云盘 share/<名字>/，朋友能看到。只在负责人说要分享时用
#   tools/drive.sh mapkit [--force]        打包 Blender 地图工具，传到云盘 mapkit/ 当 Blender 扩展仓库（内容没变就不传，deploy.sh 发布后自动调，#151）
#
# 前缀是 assets-src/ 下的路径，例如 models/gun/m4、maps/yard/props/sandbag。
# 远端：rclone 的 ds:（根目录就是项目文件夹）。云盘上：
#   assets-raw/  和 assets-src/ 同路径，只放各资产的 raw/
#   refer/  inbox/  outbox/  share/  colab/  mapkit/
set -euo pipefail
cd "$(dirname "$0")/.."
R=${DRIVE_REMOTE:-ds}
LOCK=assets-src/raw.md5
JUNK=(--exclude '._*' --exclude '.DS_Store' --exclude '*client_secret*')
# 只要各资产的 raw/（filter 按顺序匹配，第一条命中的算）
RAWF=(--filter '- ._*' --filter '- .DS_Store' --filter '- *client_secret*' --filter '+ raw/**' --filter '+ **/raw/**' --filter '- **')

command -v rclone >/dev/null || { echo "✗ 没装 rclone，见 docs/tools.md 的"云盘"" >&2; exit 1; }
rclone listremotes | grep -qx "$R:" || { echo "✗ rclone 里没有远端 $R:，见 docs/tools.md 的"云盘"" >&2; exit 1; }

# 前缀 → 云盘和本地的路径（不写前缀就是整个 assets-src/ ↔ assets-raw/）
prefixes() { if [ $# -eq 0 ]; then echo ""; else for p in "$@"; do p=${p%/}; echo "/${p#assets-src/}"; done; fi; }

# 本地 raw/ 文件的 md5 清单（路径相对 assets-src/），和云盘清单同格式
local_md5() { rclone md5sum assets-src "${RAWF[@]}" | LC_ALL=C sort -k2; }

cmd=${1:-}; shift || true
case "$cmd" in
  status)
    [ -f "$LOCK" ] || { echo "✗ 没有清单 $LOCK" >&2; exit 1; }
    # 每行是 "md5（32 位）+ 两个空格 + 路径"，路径里可能有空格，所以按列位置切
    filt() { if [ $# -eq 0 ]; then cat; else grep -E "^.{34}($(IFS='|'; echo "${*%/}"))/" || true; fi; }
    tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
    filt "$@" < "$LOCK" | LC_ALL=C sort > "$tmp/want"; local_md5 | filt "$@" | LC_ALL=C sort > "$tmp/have"
    cut -c35- "$tmp/want" | LC_ALL=C sort > "$tmp/wp"; cut -c35- "$tmp/have" | LC_ALL=C sort > "$tmp/hp"
    miss=$(LC_ALL=C comm -23 "$tmp/wp" "$tmp/hp"); extra=$(LC_ALL=C comm -13 "$tmp/wp" "$tmp/hp")
    diffr=$(LC_ALL=C comm -13 "$tmp/want" "$tmp/have" | cut -c35- | LC_ALL=C sort | LC_ALL=C comm -12 - "$tmp/wp")
    echo "清单 $(wc -l < "$tmp/want") 个文件，本地 $(wc -l < "$tmp/have") 个"
    [ -z "$miss" ]  && echo "✓ 清单里的本地都有" || { echo "本地缺 $(echo "$miss" | wc -l) 个（tools/drive.sh pull <前缀>）："; echo "$miss" | sed 's/^/  /' | head -20; }
    [ -z "$diffr" ] || { echo "和清单不一样（本地改过？确认后 push）："; echo "$diffr" | sed 's/^/  /'; }
    [ -z "$extra" ] || { echo "清单里没有（新文件，push 上去）："; echo "$extra" | sed 's/^/  /'; }
    ;;
  pull)
    prefixes "$@" | while read -r p; do
      echo "↓ assets-raw$p"
      rclone copy "$R:assets-raw$p" "assets-src$p" "${JUNK[@]}" --transfers 8 --stats-one-line --stats 20s -v 2>&1 | grep -E 'Transferred:|ERROR' | tail -2 || true
    done
    ;;
  push)
    force=0; args=()
    for a in "$@"; do [ "$a" = --force ] && force=1 || args+=("$a"); done
    set -- "${args[@]+"${args[@]}"}"
    # 防旧文件盖新文件（#173 踩过：worktree 里留着旧底模，push 把云盘上的新底模盖了）：
    # 本地和云盘不一样的文件，如果本地的 md5 在 raw.md5 的历史里被换掉过（git 里有 "-md5  路径" 的行），说明本地是旧版本，拒绝。
    # 历史看所有分支（--all），先 fetch 一下拿到别的 worktree 推上去的提交；本地真改过的新文件不在历史里，照常上传。
    if [ $force = 0 ]; then
      timeout 20 git fetch -q origin 2>/dev/null || true
      tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
      old=$(git log --all -p --format= -- "$LOCK" | grep -E '^-[0-9a-f]{32}  ' | cut -c2- | LC_ALL=C sort -u || true)
      stale=""
      while read -r p; do
        local_md5 | { if [ -n "$p" ]; then grep -F "  ${p#/}/" || true; else cat; fi; } > "$tmp/l"
        rclone md5sum "$R:assets-raw$p" "${RAWF[@]}" 2>/dev/null | sed "s#^\(.\{32\}  \)#\1${p:+${p#/}/}#" > "$tmp/r" || true
        while IFS= read -r line; do
          f=${line:34}; m=${line:0:32}
          rm_=$( { grep -F "  $f" "$tmp/r" || true; } | awk -v f="$f" 'substr($0,35)==f{print substr($0,1,32)}' | head -1)
          # 云盘上还没有这个文件（新资产）时 grep 找不到：不能让 set -e / pipefail 把整个脚本悄悄退掉（#106 踩过）
          [ -n "$rm_" ] && [ "$rm_" != "$m" ] || continue
          grep -qxF "$m  $f" <<< "$old" && stale+="  $f（本地 ${m:0:8}… 是旧版本，云盘是 ${rm_:0:8}…）"$'\n'
        done < "$tmp/l"
      done < <(prefixes "$@")
      if [ -n "$stale" ]; then
        printf '✗ 本地有旧版本的原始文件，没有上传（会盖掉云盘上的新文件）：\n%s' "$stale" >&2
        echo "  先 tools/drive.sh pull <前缀> 换成新的；确实要用旧的盖回去，加 --force" >&2
        exit 1
      fi
    fi
    prefixes "$@" | while read -r p; do
      echo "↑ assets-src$p 的 raw/"
      rclone copy "assets-src$p" "$R:assets-raw$p" "${RAWF[@]}" --transfers 8 --drive-chunk-size 64M --stats-one-line --stats 20s -v 2>&1 | grep -E 'Transferred:|ERROR' | tail -2 || true
    done
    rclone md5sum "$R:assets-raw" | LC_ALL=C sort -k2 > "$LOCK"
    echo "✓ 清单 $LOCK：$(wc -l < "$LOCK") 个文件（提交它）"
    ;;
  refer)
    case "${1:-}" in
      pull) rclone copy "$R:refer" refer "${JUNK[@]}" -v 2>&1 | grep -E 'Copied|ERROR' || true ;;
      push) rclone copy refer "$R:refer" "${JUNK[@]}" -v 2>&1 | grep -E 'Copied|ERROR' || true ;;
      *) echo "用法：tools/drive.sh refer pull|push" >&2; exit 2 ;;
    esac
    echo "✓ refer/"
    ;;
  outbox)
    [ $# -gt 0 ] || { echo "用法：tools/drive.sh outbox <文件…>" >&2; exit 2; }
    for f in "$@"; do rclone copy "$f" "$R:outbox" -v 2>&1 | grep -E 'Copied|ERROR' || true; done
    echo "✓ → outbox/"
    ;;
  inbox)
    if [ $# -eq 0 ]; then rclone lsl "$R:inbox"; else rclone copy "$R:inbox" "$1" -v 2>&1 | grep -E 'Copied|ERROR' || true; echo "✓ inbox → $1"; fi
    ;;
  preview)
    glb=${1:?用法：tools/drive.sh preview <glb> [目录]}
    out=${2:-tools/out/share/$(basename "$glb" .glb)}
    rm -rf "$out/frames"; mkdir -p "$out/frames"
    node tools/glb-view.mjs turntable "$glb" "$out/frames" --frames ${FRAMES:-72} --size ${SIZE:-720}
    mv "$out"/frames/view-*.jpg "$out"/
    rm -f "$out/turntable.mp4"
    blender -b --factory-startup -P tools/lib/frames2mp4.py -- "$out/frames" "$out/turntable.mp4" 24 2>&1 | grep -E 'WROTE|Error' || true
    [ -s "$out/turntable.mp4" ] || { echo "✗ 转台视频没生成，逐帧图留在 $out/frames/" >&2; exit 1; }
    rm -rf "$out/frames"
    cp "$glb" "$out"/
    echo "✓ 预览：$out（view-*.jpg、turntable.mp4、$(basename "$glb")）"
    ;;
  share)
    name=${1:?用法：tools/drive.sh share <名字> <文件或目录…>}; shift
    [ $# -gt 0 ] || { echo "用法：tools/drive.sh share <名字> <文件或目录…>" >&2; exit 2; }
    for f in "$@"; do
      if [ -d "$f" ]; then rclone copy "$f" "$R:share/$name" "${JUNK[@]}"; else rclone copyto "$f" "$R:share/$name/$(basename "$f")"; fi
    done
    rclone lsl "$R:share/$name"
    echo "✓ 已放到云盘 share/$name/"
    ;;
  mapkit)
    out=tools/out/mapkit
    tools/mapkit/build.sh "$out"
    field() { python3 -c 'import json,sys;print(json.load(sys.stdin).get(sys.argv[1],""))' "$1"; }
    ver=$(field version < "$out/ds_mapkit.json"); new=$(field hash < "$out/ds_mapkit.json")
    old=$(rclone cat "$R:mapkit/ds_mapkit.json" 2>/dev/null | field hash 2>/dev/null || true)
    if [ "$new" = "$old" ] && [ "${1:-}" != "--force" ]; then
      echo "✓ 插件没变，云盘 mapkit/ 上的 v$(rclone cat "$R:mapkit/ds_mapkit.json" | field version) 不用换"; exit 0
    fi
    zip=ds_mapkit-v$ver-$(field stamp < "$out/ds_mapkit.json").zip   # 版本 + 打包的日期时间（开发机时区，北京时间），一眼分得清新旧
    # 云盘 mapkit/ 是一个 Blender 扩展仓库：负责人的 Google Drive 桌面版把它同步到本地，Blender 里加成 file:// 仓库，
    # 启动时读 index.json 发现新版本，点"更新"就装好（blender-maps.md）。index.json 用 Blender 自带的命令生成
    repo=tools/out/mapkit-repo; rm -rf "$repo"; mkdir -p "$repo"; cp "$out/ds_mapkit.zip" "$repo/$zip"
    blender -b --factory-startup --command extension server-generate --repo-dir="$repo" > /dev/null
    rclone copyto "$repo/$zip" "$R:mapkit/$zip"
    rclone copyto "$repo/index.json" "$R:mapkit/index.json"   # zip 先到，index.json 才指过去
    rclone copyto tools/mapkit/安装说明.txt "$R:mapkit/安装说明.txt"
    # 旧版本的 zip 删掉（进 Drive 回收站），只留这一个
    rclone delete "$R:mapkit" --max-depth 1 --filter "- $zip" --filter '+ ds_mapkit*.zip' --filter '- **'
    rclone copyto "$out/ds_mapkit.json" "$R:mapkit/ds_mapkit.json"   # 最后写：前面失败了下次还会重传
    rclone lsl "$R:mapkit"
    echo "✓ 云盘 mapkit/$zip"
    ;;
  *) sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
