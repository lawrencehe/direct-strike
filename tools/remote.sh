#!/usr/bin/env bash
# 在执行机上跑工具：把仓库同步过去 → 在那边执行命令 → 把 tools/out/ 拷回本机的 tools/out/<机器>/。
# 一般不直接用，用 tools/astra.sh（日常验证和测试，#158）或 tools/mac.sh（真 GPU，#125）。
#   tools/remote.sh <ssh 主机名> setup | sync | <命令…>
# 只同步 git 管的文件（含未提交的改动），gitignore 掉的不上传：refer/、本地母版、密钥都不会出现在执行机上。
# 同一台机器同一时间只跑一个：本机用 flock 排队，几个会话、几个 worktree 同时调用时后来的等前一个跑完（#158）。
set -euo pipefail
cd "$(dirname "$0")/.."
HOST=${1:?用法：tools/remote.sh <主机> setup | sync | <命令…>}; shift
[ $# -ge 1 ] || { sed -n '2,6p' "$0"; exit 1; }

case "$HOST" in
  macmini)
    # Mac 在国内，网速慢（#125），所有 worktree 共用一个目录，只传改动的文件
    DIR=direct-strike; OUTDIR=mac; SETUP=tools/setup-mac.sh; NICE=
    # macOS 自带的是 openrsync（协议 29），开发机的 rsync 3.x 默认协议和它握手会卡死，要指定 --protocol=29
    RSYNC=(rsync -a --protocol=29) ;;
  *)
    # Linux 执行机（astra）：同城网速快，每个 worktree 一个目录，不同分支的文件不会互相覆盖
    DIR=direct-strike/$(basename "$PWD"); OUTDIR=$HOST; SETUP=tools/setup-linux.sh
    # 降低优先级：那台机器上还跑着负责人的服务，测试把 CPU 占满时让着它们
    NICE="nice -n 10"
    RSYNC=(rsync -a) ;;
esac

LOCK=${XDG_RUNTIME_DIR:-/tmp}/direct-strike-remote-$HOST.lock
exec 9>"$LOCK"
flock -n 9 || { echo "[$HOST] 另一个会话在用，排队等它跑完…" >&2; flock 9; }

# 资源清单 assets/manifest.json 被 gitignore，不用传：game-page.mjs 起服务时现算
ssh "$HOST" "mkdir -p ~/$DIR"
# -z / --from0：中文文件名 git 默认会加引号转义，rsync 认不出来（#158）
git ls-files -z -co --exclude-standard | "${RSYNC[@]}" --from0 --files-from=- . "$HOST:$DIR/"
[ "$1" = sync ] && exit 0
if [ "$1" = setup ]; then
  set -- bash "$SETUP"
elif ! ssh "$HOST" "test -d ~/$DIR/tools/node_modules"; then
  # 新的 worktree 第一次用：先装工具链（Linux 执行机上几十秒）
  ssh "$HOST" "cd ~/$DIR && bash $SETUP"
fi

rc=0
ssh "$HOST" "cd ~/$DIR && $NICE $(printf '%q ' "$@")" || rc=$?
mkdir -p "tools/out/$OUTDIR"
"${RSYNC[@]}" "$HOST:$DIR/tools/out/" "tools/out/$OUTDIR/" 2>/dev/null || true
exit $rc
