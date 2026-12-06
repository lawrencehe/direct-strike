#!/usr/bin/env bash
# 开发机上的阿里云 OSS 密钥（RAM 子账号，只能读写桶 direct-strike 的 tmp/）：查看、验证、恢复、换新（#233，docs/macmini.md 的"OSS 密钥"）。
# 密钥只放开发机本机、不进仓库，存两份：
#   主文件 ~/.config/direct-strike/oss.ini        tools/macmini/oss.mjs 先读它
#   备份   ~/.local/share/direct-strike/oss.ini   主文件丢了、被别的程序改坏时，oss.mjs 自动用它，restore 一条命令补回主文件
# 用法（一般经 tools/mac.sh oss-key …）：
#   status    两份在不在、是不是同一把、权限对不对，再真传一个小文件验证能用；退出码 0 能用 / 1 不能用
#   restore   主文件丢了或对不上：用备份覆盖主文件，再验证
#   set       换新密钥（阿里云那边重置了、轮换了）：交互输入，验证通过才写进两份。负责人自己在会话里输：! tools/mac.sh oss-key set
#   backup    主文件验证能用后，把它存成备份（手动改过主文件后用）
# 不在屏幕上打印密钥：只显示 AccessKeyId 的头尾和一个指纹。
set -euo pipefail
cd "$(dirname "$0")/../.."
MAIN=${XDG_CONFIG_HOME:-$HOME/.config}/direct-strike/oss.ini
BAK=${XDG_DATA_HOME:-$HOME/.local/share}/direct-strike/oss.ini
OLD=$HOME/.ossutilconfig

# 文件里 [profile direct-strike] 段的某个键
val() { [ -f "$1" ] && awk -v k="$2" '/^\[/{s=($0=="[profile direct-strike]"||$0=="[direct-strike]")} s{split($0,a,"=");gsub(/[ \t\r]/,"",a[1]);if(a[1]==k){sub(/^[^=]*=[ \t]*/,"");gsub(/[ \t\r]+$/,"");print;exit}}' "$1"; }
desc() {   # 一行说明，不露密钥
  local id; id=$(val "$1" accessKeyId || true)
  if [ -z "$id" ] || [ -z "$(val "$1" accessKeySecret || true)" ]; then echo "没有"; return; fi
  echo "${id:0:4}…${id: -4}  指纹 $(fp "$1")  权限 $(stat -c %a "$1")"
}
fp() { printf '%s:%s' "$(val "$1" accessKeyId)" "$(val "$1" accessKeySecret)" | sha256sum | cut -c1-12; }

# 真传一次：PUT 一个小对象 → GET 回来比对 → DELETE。$1 = 要验证的文件。失败时说清是哪种
verify() {
  local f=$1 k=tmp/oss-key-check-$(hostname -s)-$$ body out code url
  body="oss-key check $(date +%s)"
  oss() { OSS_CONFIG=$f node tools/macmini/oss.mjs "$@"; }
  url=$(oss PUT "$k" 120 accel) || { echo "签不了名（文件里没有完整的密钥）"; return 1; }
  out=$(mktemp); code=$(printf '%s' "$body" | curl -sS -m 30 -o "$out" -w '%{http_code}' -T - "$url" || echo 000)
  if [ "$code" != 200 ]; then
    local why; why=$(grep -o '<Code>[^<]*' "$out" | cut -c7- || true); rm -f "$out"
    case "$why" in
      InvalidAccessKeyId) echo "阿里云不认这个 AccessKeyId（被删除或停用了）：找负责人要新密钥，跑 ! tools/mac.sh oss-key set" ;;
      SignatureDoesNotMatch) echo "AccessKeySecret 不对（被重置了，或者抄错了）：找负责人要新密钥，跑 ! tools/mac.sh oss-key set" ;;
      AccessDenied) echo "密钥有效但没权限（RAM 子账号的授权被改了，见 docs/macmini.md 的权限清单）" ;;
      "") echo "上传失败：HTTP $code（网络不通？curl 连不上阿里云的加速地址）" ;;
      *) echo "上传失败：HTTP $code $why" ;;
    esac
    return 1
  fi
  local got; got=$(curl -fsS -m 30 "$(oss GET "$k" 120 accel)" || true)
  curl -fsS -m 30 -o /dev/null -X DELETE "$(oss DELETE "$k" 120 accel)" || true
  rm -f "$out"
  [ "$got" = "$body" ] || { echo "上传成功但取回的内容对不上"; return 1; }
  echo "能用（加速地址上传、取回、删除都成功）"
}

save() {   # 把 id、secret 写进一个文件（600，目录 700）
  local f=$1 id=$2 sec=$3
  mkdir -p "$(dirname "$f")"; chmod 700 "$(dirname "$f")"
  ( umask 077
    printf '%s\n' "# direct-strike 的阿里云 OSS 密钥（RAM 子账号，只能读写桶 direct-strike 的 tmp/）。不进仓库，见 docs/macmini.md 的\"OSS 密钥\"（#233）" \
      "[profile direct-strike]" "accessKeyId=$id" "accessKeySecret=$sec" "region=cn-shanghai" >"$f" )
  chmod 600 "$f"
}

case "${1:-status}" in
  status)
    echo "主文件  $MAIN：$(desc "$MAIN")"
    echo "备份    $BAK：$(desc "$BAK")"
    [ -n "$(val "$OLD" accessKeyId || true)" ] && echo "旧位置  $OLD：$(desc "$OLD")（只在上面两份都没有时用）"
    rc=0
    if [ "$(desc "$MAIN")" = 没有 ]; then
      if [ "$(desc "$BAK")" != 没有 ]; then echo "⚠ 主文件没有密钥，现在用的是备份：跑 tools/mac.sh oss-key restore 补回"; else echo "✗ 两份都没有：找负责人要密钥，跑 ! tools/mac.sh oss-key set"; exit 1; fi
      use=$BAK
    else
      use=$MAIN
      if [ "$(desc "$BAK")" = 没有 ]; then echo "⚠ 没有备份：主文件验证能用后会自动存一份"
      elif [ "$(fp "$MAIN")" != "$(fp "$BAK")" ]; then echo "⚠ 主文件和备份不是同一把密钥（主文件被改了？）：下面分别验证"
        printf '验证备份：'; verify "$BAK" || true
      fi
    fi
    printf '验证%s：' "$([ "$use" = "$MAIN" ] && echo 主文件 || echo 备份)"
    if msg=$(verify "$use"); then echo "$msg"
      # 主文件能用、备份没有：顺手存一份
      if [ "$use" = "$MAIN" ] && [ "$(desc "$BAK")" = 没有 ]; then save "$BAK" "$(val "$MAIN" accessKeyId)" "$(val "$MAIN" accessKeySecret)"; echo "已把主文件存成备份"; fi
      for f in "$MAIN" "$BAK"; do [ -f "$f" ] && [ "$(stat -c %a "$f")" != 600 ] && { chmod 600 "$f"; echo "已把 $f 的权限改回 600"; }; done
    else echo "✗ $msg"; rc=1; fi
    exit $rc ;;
  restore)
    [ "$(desc "$BAK")" != 没有 ] || { echo "没有备份可恢复：找负责人要密钥，跑 ! tools/mac.sh oss-key set" >&2; exit 1; }
    printf '验证备份：'; msg=$(verify "$BAK") || { echo "✗ $msg"; exit 1; }; echo "$msg"
    save "$MAIN" "$(val "$BAK" accessKeyId)" "$(val "$BAK" accessKeySecret)"
    echo "已用备份恢复主文件：$(desc "$MAIN")" ;;
  backup)
    printf '验证主文件：'; msg=$(verify "$MAIN") || { echo "✗ $msg，不存备份"; exit 1; }; echo "$msg"
    save "$BAK" "$(val "$MAIN" accessKeyId)" "$(val "$MAIN" accessKeySecret)"
    echo "已存备份：$(desc "$BAK")" ;;
  set)
    [ -t 0 ] || { echo "要在终端里交互输入：在 Claude Code 里输 ! tools/mac.sh oss-key set" >&2; exit 2; }
    read -rp "AccessKeyId: " id
    read -rsp "AccessKeySecret（不回显）: " sec; echo
    [ -n "$id" ] && [ -n "$sec" ] || { echo "没输完整，什么都没改" >&2; exit 1; }
    t=$(mktemp); save "$t" "$id" "$sec"
    printf '验证新密钥：'; msg=$(verify "$t") || { rm -f "$t"; echo "✗ $msg；什么都没改" ; exit 1; }; echo "$msg"
    save "$MAIN" "$id" "$sec"; save "$BAK" "$id" "$sec"; rm -f "$t"
    echo "已写进主文件和备份：$(desc "$MAIN")" ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
