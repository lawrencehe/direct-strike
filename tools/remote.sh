#!/usr/bin/env bash
# 在执行机上跑工具：把仓库同步过去 → 在那边执行命令 → 把 tools/out/ 拷回本机的 tools/out/<机器>/。
# 一般不直接用，用 tools/mac.sh（Mac mini，真 GPU，日常首选，#125、#176）或 tools/astra.sh（后备，#158）。
#   tools/remote.sh <ssh 主机名> setup | sync | prune | <命令…>
# 只同步 git 管的文件（含未提交的改动），gitignore 掉的不上传：refer/、本地母版、密钥都不会出现在执行机上。
# 同一台机器同一时间只跑一个：本机用 flock 排队，几个会话、几个 worktree 同时调用时后来的等前一个跑完（#158）。
# 每个 worktree 在执行机上一个目录（~/direct-strike/<worktree 名>），不同分支的文件不会互相覆盖；prune 删掉本机已经没有的 worktree 的目录。
set -euo pipefail
cd "$(dirname "$0")/.."
HOST=${1:?用法：tools/remote.sh <主机> setup | sync | prune | <命令…>}; shift
[ $# -ge 1 ] || { sed -n '2,7p' "$0"; exit 1; }

BASE=direct-strike
DIR=$BASE/$(basename "$PWD")
case "$HOST" in
  macmini)
    # Mac 在上海，SSH 走 Tailscale 跨境只有几十 KB/s：大块文件改走阿里云 OSS 中转（#176，见 OSS 那段）
    OUTDIR=mac; SETUP=tools/setup-mac.sh; NICE=; VIA_OSS=1
    # macOS 自带的是 openrsync（协议 29），开发机的 rsync 3.x 默认协议和它握手会卡死，要指定 --protocol=29
    PROTO=(--protocol=29) ;;
  *)
    # Linux 执行机（astra）：同城网速快，直接 rsync
    OUTDIR=$HOST; SETUP=tools/setup-linux.sh; VIA_OSS=
    # 降低优先级：那台机器上还跑着负责人的服务，测试把 CPU 占满时让着它们
    NICE="nice -n 10"
    PROTO=() ;;
esac

# SSH 连接复用：到 Mac 每次新连接握手要 4 ~ 5 秒，复用后一次 0.8 秒（#176）。连接空闲 5 分钟后自动断开
SSH=(ssh -o ControlMaster=auto -o "ControlPath=${XDG_RUNTIME_DIR:-/tmp}/ds-ssh-%C" -o ControlPersist=300)
# -8：中文文件名原样输出，不转成 \#ooo
RSYNC=(rsync -a -8 "${PROTO[@]}" -e "${SSH[*]}")

LOCK=${XDG_RUNTIME_DIR:-/tmp}/direct-strike-remote-$HOST.lock
exec 9>"$LOCK"
flock -n 9 || { echo "[$HOST] 另一个会话在用，排队等它跑完…" >&2; flock 9; }

if [ "$1" = prune ]; then
  keep=$(git worktree list --porcelain | sed -n 's|^worktree .*/||p')
  "${SSH[@]}" "$HOST" "cd ~/$BASE 2>/dev/null && ls -1" | while read -r d; do
    grep -qxF "$d" <<<"$keep" && continue
    echo "[$HOST] 删除 ~/$BASE/$d（本机已经没有这个 worktree）"
    "${SSH[@]}" -n "$HOST" "rm -rf ~/$BASE/$(printf '%q' "$d")"
  done
  exit 0
fi

# ---- OSS 中转（#176）----
# 开发机主导：用 tools/lib/oss.mjs 签几分钟有效的预签名链接，开发机经传输加速地址上传 / 下载，
# Mac 只拿到链接、用 curl 从上海的普通地址收发。Mac 上不放任何密钥。
# 对象都放 tmp/ 下，用完就删；漏删的由桶的生命周期规则 1 天后清掉。
# 一次要传的不到 OSS_MIN 字节就照旧 rsync 直传：省掉上传、签名、下载几个来回。
OSS_MIN=${OSS_MIN:-262144}
if [ -n "$VIA_OSS" ] && ! node tools/lib/oss.mjs GET probe 1 >/dev/null 2>&1; then
  echo "[$HOST] 没有 OSS 密钥（~/.ossutilconfig 的 [profile direct-strike]），文件改用 rsync 直传，会很慢" >&2
  VIA_OSS=
fi
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
KEY=tmp/$(hostname -s)-$$-$(date +%s)
oss() { node tools/lib/oss.mjs "$@"; }
CURL=(curl -fsS --retry 3 --retry-all-errors)

# 用 rsync --dry-run 列出要传的文件，写进 $TMP/list（每行"字节数 路径"），返回总字节数
plan() { "${RSYNC[@]}" --dry-run --out-format='%l %n' "$@" | grep -v '/$' >"$TMP/list" || true; awk '{s+=$1} END{print s+0}' "$TMP/list"; }
names() { cut -d' ' -f2- "$TMP/list" | tr '\n' '\0'; }   # 清单里的路径，\0 分隔

push() {
  # 按内容比较（-c）：各 worktree 签出的修改时间不一样，按大小和时间比会把没改的文件也重传
  local bytes; bytes=$(git ls-files -z -co --exclude-standard | plan -c --from0 --files-from=- . "$HOST:$DIR/")
  [ -s "$TMP/list" ] || return 0
  if [ -n "$VIA_OSS" ] && [ "$bytes" -ge "$OSS_MIN" ]; then
    echo "[$HOST] 经 OSS 上传 $(wc -l <"$TMP/list") 个文件，$((bytes / 1024)) KB" >&2
    names | tar -c --null -T - -f "$TMP/up.tar"
    "${CURL[@]}" -o /dev/null -T "$TMP/up.tar" "$(oss PUT "$KEY/up.tar" 600 accel)"
    "${SSH[@]}" "$HOST" "cd ~/$DIR && $(printf '%q ' "${CURL[@]}" "$(oss GET "$KEY/up.tar" 600)") | tar -xf -"
    "${CURL[@]}" -o /dev/null -X DELETE "$(oss DELETE "$KEY/up.tar" 600 accel)" || true
  else
    names | "${RSYNC[@]}" --from0 --files-from=- . "$HOST:$DIR/"
  fi
}

pull() {
  mkdir -p "tools/out/$OUTDIR"
  local bytes; bytes=$(plan "$HOST:$DIR/tools/out/" "tools/out/$OUTDIR/" 2>/dev/null)
  [ -s "$TMP/list" ] || return 0
  if [ -n "$VIA_OSS" ] && [ "$bytes" -ge "$OSS_MIN" ]; then
    echo "[$HOST] 经 OSS 取回 $(wc -l <"$TMP/list") 个文件，$((bytes / 1024)) KB" >&2
    # 清单从 stdin 给 Mac，Mac 打包后用预签名的上传链接传上来
    names | "${SSH[@]}" "$HOST" "cd ~/$DIR/tools/out && t=\$(mktemp) && tar -c --null -T - -f \$t && $(printf '%q ' "${CURL[@]}" -o /dev/null -T) \$t $(printf '%q' "$(oss PUT "$KEY/out.tar" 600)"); rc=\$?; rm -f \$t; exit \$rc"
    "${CURL[@]}" "$(oss GET "$KEY/out.tar" 600 accel)" | tar -xf - -C "tools/out/$OUTDIR"
    "${CURL[@]}" -o /dev/null -X DELETE "$(oss DELETE "$KEY/out.tar" 600 accel)" || true
  else
    names | "${RSYNC[@]}" --from0 --files-from=- "$HOST:$DIR/tools/out/" "tools/out/$OUTDIR/"
  fi
}

# 资源清单 assets/manifest.json 被 gitignore，不用传：game-page.mjs 起服务时现算
"${SSH[@]}" "$HOST" "mkdir -p ~/$DIR"
push
[ "$1" = sync ] && exit 0
if [ "$1" = setup ]; then
  set -- bash "$SETUP"
elif ! "${SSH[@]}" "$HOST" "test -d ~/$DIR/tools/node_modules"; then
  # 新的 worktree 第一次用：先装工具链（node、Blender、浏览器装过的会跳过，只装 node_modules）
  "${SSH[@]}" "$HOST" "cd ~/$DIR && bash $SETUP"
fi

rc=0
"${SSH[@]}" "$HOST" "cd ~/$DIR && $NICE $(printf '%q ' "$@")" || rc=$?
pull || echo "[$HOST] 取回 tools/out/ 失败" >&2
exit $rc
