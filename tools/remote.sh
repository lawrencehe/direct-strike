#!/usr/bin/env bash
# 在执行机上跑工具：把仓库同步过去 → 在那边执行命令 → 把 tools/out/ 拷回本机的 tools/out/<机器>/。
# 一般不直接用，用 tools/run.sh（默认执行机，tools/runners.conf）、tools/astra.sh（#158）或 tools/mac.sh（Mac mini，暂时下线，#125、#176，docs/macmini.md）。
#   tools/remote.sh <ssh 主机名> setup | sync | prune | <命令…>
# 只同步 git 管的文件（含未提交的改动），gitignore 掉的不上传：refer/、本地母版、密钥都不会出现在执行机上。
# 同步、检查、执行、回传尽量在一条 SSH 里做完（#192，见下面"一条 SSH 做完"）。
# 同一台机器同时跑几个有上限（槽位，Mac 3 个、astra 2 个，REMOTE_SLOTS 改），满了后来的排队；量帧率的独占整台机器（见下面"槽位"）。
# 每个 worktree 在执行机上一个目录（~/direct-strike/<worktree 名>），不同分支的文件不会互相覆盖；prune 删掉本机已经没有的 worktree 的目录。
set -euo pipefail
cd "$(dirname "$0")/.."
HOST=${1:?用法：tools/remote.sh <主机> setup | sync | prune | <命令…>}; shift
[ $# -ge 1 ] || { sed -n '2,7p' "$0"; exit 1; }

case "$HOST" in
  macmini)
    BASE=direct-strike
    # Mac 在上海，SSH 走 Tailscale 跨境只有几十 KB/s：大块文件改走阿里云 OSS 中转（#176，见 OSS 那段）
    OUTDIR=mac; SETUP=tools/macmini/setup.sh; NICE=; VIA_OSS=1
    SLOTS=${REMOTE_SLOTS:-3}   # M4 4 性能核 + 6 能效核、16 GB，平时基本空闲
    # macOS 自带的是 openrsync（协议 29），开发机的 rsync 3.x 默认协议和它握手会卡死，要指定 --protocol=29
    PROTO=(--protocol=29) ;;
  *)
    # Linux 执行机（astra）：同城网速快，直接 rsync
    # 目录用 ~/ds-runs，不用 ~/direct-strike：负责人那边在 astra 的 ~/direct-strike 放了一份自己开发用的克隆，
    # 执行机的目录放进去会被那边的 git 操作删掉，测试跑到一半文件没了（#271）
    BASE=ds-runs
    OUTDIR=$HOST; SETUP=tools/setup-linux.sh; VIA_OSS=
    # 降低优先级：那台机器上还跑着负责人的服务，测试把 CPU 占满时让着它们
    NICE="nice -n 10"
    SLOTS=${REMOTE_SLOTS:-2}   # 4 核 ARM，verify 大部分时间只吃一个核；可用内存约 16 GB
    PROTO=() ;;
esac
DIR=$BASE/$(basename "$PWD")

# SSH 连接复用：到 Mac 每次新连接握手要 4 ~ 10 秒，复用后一次 0.8 秒（#176）。
# 开发机上 tools/macmini/link.sh 常驻一条主连接（#192、#199），这里直接用它；它没在跑时自己建一条，空闲 5 分钟断开
SSH=(ssh -o ControlMaster=auto -o "ControlPath=${XDG_RUNTIME_DIR:-/tmp}/ds-ssh-%C" -o ControlPersist=300 -o ServerAliveInterval=10 -o ServerAliveCountMax=3)
# -8：中文文件名原样输出，不转成 \#ooo
RSYNC=(rsync -a -8 "${PROTO[@]}" -e "${SSH[*]}")

# ---- 槽位（#253）----
# 每台机器 SLOTS 个槽位，每个槽位一把 flock 锁（第 1 个沿用原来的锁文件名），拿到任意一个就开跑，都被占了就每 3 秒再试。
# 帧率要独占：Mac 上的全套回归测试（含 perf-budget 的帧率检查）、单跑 perf-budget、或者设了 REMOTE_EXCLUSIVE=1 的（比帧率），
# 按顺序把所有槽位都拿到才跑，跑的时候别的任务进不来，帧率不受干扰。
# 同一个 worktree 同时跑两个：同步那一步（比清单、解包、装依赖）另有一把按 worktree 的锁，同步完就放开，命令照样并行跑。
LOCK=${XDG_RUNTIME_DIR:-/tmp}/direct-strike-remote-$HOST.lock
slot_file() { if [ "$1" = 1 ]; then echo "$LOCK"; else echo "$LOCK.$1"; fi; }
take_slot() {   # 拿一个空槽位，fd 9 起；拿不到返回 1
  local i fd
  for ((i = 1; i <= SLOTS; i++)); do
    fd=$((8 + i)); eval "exec $fd>\"\$(slot_file $i)\""
    flock -n $fd && return 0
    eval "exec $fd>&-"
  done
  return 1
}
EXCL=${REMOTE_EXCLUSIVE:-}
# 只在 Mac 上自动独占：astra 是软件渲染，帧率本来就不准，全套在那边要 40 分钟，独占会把别的会话都堵住（#271）
[ "$HOST" = macmini ] && case " $* " in *run-tests.mjs*|*perf-budget*) EXCL=1 ;; esac
if [ "$1" = prune ]; then EXCL=1; fi
if [ -n "$EXCL" ] && [ "$SLOTS" -gt 1 ]; then
  for ((i = 1; i <= SLOTS; i++)); do
    fd=$((8 + i)); eval "exec $fd>\"\$(slot_file $i)\""
    flock -n $fd || { [ -n "${said:-}" ] || echo "[$HOST] 这个要独占整台机器（量帧率），等正在跑的都跑完…" >&2; said=1; flock $fd; }
  done
elif ! take_slot; then
  echo "[$HOST] $SLOTS 个槽位都在用，排队…" >&2
  until take_slot; do sleep 3; done
fi
# rsync 还是一次一个：两个 rsync 同时往 Mac 传，有一个会被断掉（#158）。Mac 平时走 OSS，只有退回逐个比对、没有 OSS 密钥时才用 rsync
RSYNC=(flock "$LOCK.rsync" "${RSYNC[@]}")
WLOCK=$LOCK-$(basename "$PWD")
exec 8>"$WLOCK"
flock -n 8 || { echo "[$HOST] 这个 worktree 正在同步，等一下…" >&2; flock 8; }

if [ "$1" = prune ]; then
  keep=$(git worktree list --porcelain | sed -n 's|^worktree .*/||p')
  "${SSH[@]}" "$HOST" "cd ~/$BASE 2>/dev/null && ls -1" | while read -r d; do
    grep -qxF "$d" <<<"$keep" && continue
    echo "[$HOST] 删除 ~/$BASE/$d（本机已经没有这个 worktree）"
    "${SSH[@]}" -n "$HOST" "rm -rf ~/$BASE/$(printf '%q' "$d")"
    rm -f "${XDG_STATE_HOME:-$HOME/.local/state}/direct-strike/sync/$HOST-$d"   # 本机记的同步清单（#192）
  done
  exit 0
fi

# ---- OSS 中转（#176）----
# 开发机主导：用 tools/macmini/oss.mjs 签几分钟有效的预签名链接，开发机经传输加速地址上传 / 下载，
# Mac 只拿到链接、用 curl 从上海的普通地址收发。Mac 上不放任何密钥。
# 对象都放 tmp/ 下，用完就删；漏删的由桶的生命周期规则 1 天后清掉。
# 一次要传的不到 OSS_MIN 字节就不走 OSS，直接塞进 SSH：省掉上传、签名、下载几个来回。
OSS_MIN=${OSS_MIN:-262144}
if [ -n "$VIA_OSS" ] && ! node tools/macmini/oss.mjs GET probe 1 >/dev/null 2>&1; then
  echo "[$HOST] 没有 OSS 密钥，文件改用 rsync 直传，会很慢。修：tools/mac.sh oss-key status（docs/macmini.md）" >&2
  VIA_OSS=
fi
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
KEY=tmp/$(hostname -s)-$$-$(date +%s)
oss() { node tools/macmini/oss.mjs "$@"; }
CURL=(curl -fsS --retry 3 --retry-all-errors)

# ---- 一条 SSH 做完（#192）----
# 跨境一来一回约 0.5 秒，以前一次 mac.sh 有十几个来回（rsync 比对、建目录、检查、执行、取回前比对），空跑也要 10 秒以上。
# 现在开发机先把能算的都算好，一条 SSH 把"要更新的文件 + 检查 + 命令 + 回传产物"一起送过去：
#   1. 开发机给 git 管的文件（含未提交的改动）算 md5 清单，和上次同步过去的清单（$CACHE）比出改了哪些，打成 tar；
#      清单本身也放进 tar，在执行机上存成 .ds-manifest。
#      新 worktree 没有上次的清单：挑一个内容最接近的 worktree 当基准（pick_base），执行机先用 APFS 克隆复制它的目录（连 node_modules），再按它的清单比；
#      解包后把旧清单里有、新清单里没有的文件删掉（基准带来的别的分支的文件、本机删掉的文件，#222）；
#   2. 执行机先核对自己的 .ds-manifest 和开发机记的上次清单一致（cksum）。不一致（那边被动过、prune 过、本机缓存没了）
#      就退出码 213、不执行，开发机退回老办法：rsync -c 逐个比对上传，再重来一次。
#   3. tar 小的从 SSH 的 stdin 直接送，大的先经加速地址传 OSS、让执行机 curl 下来。
#   4. 解包 → 没有 node_modules 就装 → 跑命令 → 把这次在 tools/out/ 里新写的文件打包，用预签名链接传 OSS，开发机再经加速地址取回；
#      astra 同城、不走 OSS，跑完照旧用 rsync 取回 tools/out/。
# 坑：执行机上的命令要是改了 git 管的文件，开发机不知道，下次不会重传它；这时用 SYNC_FULL=1 tools/mac.sh sync 逐个比对一遍。
# 命令的 stdin 是 /dev/null（SSH 的 stdin 用来送 tar），执行机上的命令不能交互。
STATE=${XDG_STATE_HOME:-$HOME/.local/state}/direct-strike/sync
mkdir -p "$STATE"
CACHE=$STATE/$HOST-$(basename "$PWD")   # 上次同步到执行机的清单（每台机器、每个 worktree 一份）
STALE=213                                 # 执行机的清单对不上（和下面执行机脚本约定的退出码）

# 按 git 管的文件算 md5 清单；删掉了但还在索引里的文件算不出来，跳过
manifest() { git ls-files -z -co --exclude-standard | xargs -0 md5sum 2>/dev/null | LC_ALL=C sort || true; }
q() { local s=$1; printf "'%s'" "${s//\'/\'\\\'\'}"; }   # 单引号转义，执行机的登录 shell 是 zsh 也能用

# 执行机上跑的脚本（bash）：97 进不了目录、98 解包失败、213 清单对不上，其余是命令自己的退出码
# 参数：目录 期望的清单cksum(skip 不核对) 取包命令 模式 安装脚本 nice 回传命令 主机名 基准目录 -- 命令…
# 目录还不存在、给了基准目录：先从基准整个复制一份（macOS 用 APFS 克隆 cp -c，瞬间完成、不占额外空间），连 node_modules 一起
REMOTE='d=$1 expect=$2 get=$3 mode=$4 setup=$5 nice=$6 put=$7 host=$8 base=$9; shift 9
if [ -n "$base" ] && [ ! -e ~/"$d" ] && [ -f ~/"$base"/.ds-manifest ]; then
  { cp -cR ~/"$base" ~/"$d" 2>/dev/null || cp -R ~/"$base" ~/"$d"; } && rm -rf ~/"$d"/tools/out
fi
cd ~/"$d" 2>/dev/null || { mkdir -p ~/"$d" && cd ~/"$d"; } || exit 97
[ "$expect" = skip ] || [ "$(cksum 2>/dev/null <.ds-manifest)" = "$expect" ] || exit 213
if [ -n "$get" ]; then
  o=$(mktemp); cp .ds-manifest "$o" 2>/dev/null || :
  eval "$get" || exit 98
  # 上次清单里有、这次清单里没有的文件删掉：从基准目录复制来的别的分支的文件、本机已经删掉的文件，
  # 不删的话会被当成测试跑（#222：别的分支的 tests/cover.mjs 留在新 worktree 里，回归测试假失败）。只删清单里列过的，不碰 tools/out/ 之类的产物
  if [ -s "$o" ] && ! cmp -s "$o" .ds-manifest; then
    LC_ALL=C comm -23 <(cut -c35- "$o" | LC_ALL=C sort) <(cut -c35- .ds-manifest | LC_ALL=C sort) | while IFS= read -r p; do rm -f -- "$p"; done
  fi
  rm -f "$o"
fi
# 依赖按 package-lock.json 判断：和装的时候记下的不一样（新目录、从基准复制来但依赖改过）才重装
if [ "$mode" = run ] && ! cmp -s tools/package-lock.json tools/node_modules/.ds-lock; then
  bash "$setup" </dev/null || exit; cp tools/package-lock.json tools/node_modules/.ds-lock
fi
m=$(mktemp); mkdir -p tools/out
$nice "$@" </dev/null; rc=$?
[ "$mode" = setup ] && [ $rc = 0 ] && cp tools/package-lock.json tools/node_modules/.ds-lock
if [ -n "$put" ]; then
  l=$(mktemp); f=$(mktemp)
  (cd tools/out && find . -type f -newer "$m" >"$l")
  if [ -s "$l" ]; then
    (cd tools/out && tr "\n" "\0" <"$l" | tar -c --null -T - -f "$f") && eval "$put" || echo "[$host] 回传 tools/out/ 失败" >&2
  fi
  rm -f "$l" "$f"
fi
rm -f "$m"; exit $rc'

# 老办法：rsync -c 逐个按内容比对上传（多好几个来回）。执行机的清单对不上、或本机没有缓存时用
plan() { "${RSYNC[@]}" --dry-run --out-format='%l %n' "$@" | grep -v '/$' >"$TMP/list" || true; awk '{s+=$1} END{print s+0}' "$TMP/list"; }
names() { cut -d' ' -f2- "$TMP/list" | tr '\n' '\0'; }
slow_push() {
  echo "[$HOST] 本机没有执行机上文件的记录，或者对不上：逐个比对同步…" >&2
  "${SSH[@]}" "$HOST" "mkdir -p ~/$DIR"
  local bytes; bytes=$(git ls-files -z -co --exclude-standard | plan -c --from0 --files-from=- . "$HOST:$DIR/")
  [ -s "$TMP/list" ] || return 0
  if [ -n "$VIA_OSS" ] && [ "$bytes" -ge "$OSS_MIN" ]; then
    echo "[$HOST] 经 OSS 上传 $(wc -l <"$TMP/list") 个文件，$((bytes / 1024)) KB" >&2
    names | tar -c --null -T - -f "$TMP/slow.tar"
    "${CURL[@]}" -o /dev/null -T "$TMP/slow.tar" "$(oss PUT "$KEY/slow.tar" 600 accel)"
    "${SSH[@]}" "$HOST" "cd ~/$DIR && $(printf '%q ' "${CURL[@]}" "$(oss GET "$KEY/slow.tar" 600)") | tar -xf -"
    "${CURL[@]}" -o /dev/null -X DELETE "$(oss DELETE "$KEY/slow.tar" 600 accel)" || true
  else
    names | "${RSYNC[@]}" --from0 --files-from=- . "$HOST:$DIR/"
  fi
}

# 挑基准：本机记过的别的 worktree 的清单里，和现在的文件相同的最多的那个；输出 worktree 名，没有就失败
# 执行机上那个目录要是已经没了（prune 过），复制不出来，核对清单时就对不上，自动退回逐个比对
pick_base() {
  local f best= n max=0
  for f in "$STATE/$HOST"-*; do
    [ -s "$f" ] && [ "$f" != "$CACHE" ] || continue
    n=$(LC_ALL=C comm -12 "$f" "$TMP/new" | wc -l)
    [ "$n" -gt "$max" ] && { max=$n; best=${f#"$STATE/$HOST-"}; }
  done
  [ -n "$best" ] && echo "$best"
}

# 打包 $TMP/up.tar：$1 是改了的文件列表；有改动、或者 $2=force 时把新清单也放进去，否则不打包
pack() {
  rm -f "$TMP/up.tar"
  if [ -s "$1" ]; then tr '\n' '\0' <"$1" | tar -c --null -T - -f "$TMP/up.tar"
  elif [ "${2:-}" != force ]; then return 0; fi
  cp "$TMP/new" "$TMP/.ds-manifest"
  if [ -f "$TMP/up.tar" ]; then tar -rf "$TMP/up.tar" -C "$TMP" .ds-manifest; else tar -cf "$TMP/up.tar" -C "$TMP" .ds-manifest; fi
}

# 一条 SSH 送过去执行。$1 = 期望的清单 cksum（skip 不核对），其余是命令
run_once() {
  local expect=$1; shift
  local get= stdin=/dev/null put=
  if [ -s "$TMP/up.tar" ]; then
    local size; size=$(stat -c %s "$TMP/up.tar")
    if [ -n "$VIA_OSS" ] && [ "$size" -ge "$OSS_MIN" ]; then
      echo "[$HOST] 经 OSS 上传 $((size / 1024)) KB" >&2
      "${CURL[@]}" -o /dev/null -T "$TMP/up.tar" "$(oss PUT "$KEY/up.tar" 600 accel)"
      get="$(printf '%q ' "${CURL[@]}" "$(oss GET "$KEY/up.tar" 600)") | tar -xf -"
      UP_OSS=1
    else
      get="tar -xf -"; stdin=$TMP/up.tar
      [ "$size" -gt 102400 ] && echo "[$HOST] 上传 $((size / 1024)) KB" >&2
    fi
  fi
  [ "$MODE" = run ] && [ -n "$VIA_OSS" ] && put="$(printf '%q ' "${CURL[@]}" -o /dev/null -T)\"\$f\" $(printf '%q' "$(oss PUT "$KEY/out.tar" 600)")"
  "${SSH[@]}" "$HOST" "bash -c $(q "$REMOTE") _ $(printf '%q ' "$DIR" "$expect" "$get" "$MODE" "$SETUP" "$NICE" "$put" "$HOST" "$BASEDIR" "$@")" <"$stdin"
}

# 取回 tools/out/：Mac 跑完已经把新文件传到 OSS（没有新文件就没传，取的时候 404）；astra 用 rsync 比对取回
pull() {
  mkdir -p "tools/out/$OUTDIR"
  if [ -n "$VIA_OSS" ]; then
    curl -fs --retry 3 -o "$TMP/out.tar" "$(oss GET "$KEY/out.tar" 600 accel)" || return 0
    tar -xf "$TMP/out.tar" -C "tools/out/$OUTDIR"
    "${CURL[@]}" -o /dev/null -X DELETE "$(oss DELETE "$KEY/out.tar" 600 accel)" || true
    return
  fi
  plan "$HOST:$DIR/tools/out/" "tools/out/$OUTDIR/" >/dev/null 2>&1
  [ -s "$TMP/list" ] || return 0
  names | "${RSYNC[@]}" --from0 --files-from=- "$HOST:$DIR/tools/out/" "tools/out/$OUTDIR/"
}

# 资源清单 assets/manifest.json 被 gitignore，不用传：game-page.mjs 起服务时现算
MODE=run
case "$1" in
  sync) MODE=sync; set -- true ;;
  setup) MODE=setup; set -- bash "$SETUP" ;;
esac
manifest >"$TMP/new"
UP_OSS=
# SYNC_FULL=1：不信缓存，逐个比对一遍（执行机上的命令改了 git 管的文件、怀疑两边不一致时用）
# 比的对象：这个 worktree 上次的清单；新 worktree 没有，就挑一个基准（见 pick_base），让执行机先复制一份再比
BASEDIR=
old=$CACHE
if [ -n "${SYNC_FULL:-}" ]; then old=
elif [ ! -s "$CACHE" ] && b=$(pick_base); then old=$STATE/$HOST-$b; BASEDIR=$BASE/$b
  echo "[$HOST] 新 worktree：在执行机上复制 $b 做基准，只传不一样的文件" >&2
fi
if [ -n "$old" ] && [ -s "$old" ]; then   # 本机一份清单都没有（第一次用这台机器、换了目录）时 $old 不存在，走下面逐个比对
  expect=$(cksum <"$old")
  LC_ALL=C comm -13 "$old" "$TMP/new" | cut -c35- >"$TMP/changed"
  pack "$TMP/changed"
else
  expect=skip; slow_push; pack /dev/null force
fi
# 一个槽位时同步和命令一条 SSH 做完；多个槽位时先在 worktree 锁里同步（命令是 true，顺带装依赖），放开锁再跑命令，
# 同一个 worktree 的两个任务不会同时解包、同时 npm install、同时改本机的清单缓存。多一个来回，Mac 上约 0.5 秒
SPLIT=
[ "$MODE" = run ] && [ "$SLOTS" -gt 1 ] && SPLIT=1
rc=0; if [ -n "$SPLIT" ]; then run_once "$expect" true || rc=$?; else run_once "$expect" "$@" || rc=$?; fi
if [ "$rc" = "$STALE" ]; then
  BASEDIR=; slow_push; pack /dev/null force
  rc=0; if [ -n "$SPLIT" ]; then run_once skip true || rc=$?; else run_once skip "$@" || rc=$?; fi
fi
# 进不了目录、解包失败、SSH 断了：执行机上的文件状态说不准，删掉缓存，下次逐个比对
case $rc in 97|98|255|"$STALE") rm -f "$CACHE" ;; *) cp "$TMP/new" "$CACHE" ;; esac
[ -n "$UP_OSS" ] && { "${CURL[@]}" -o /dev/null -X DELETE "$(oss DELETE "$KEY/up.tar" 600 accel)" || true; }
if [ -n "$SPLIT" ]; then
  exec 8>&-                       # 同步完了，放开 worktree 锁
  if [ "$rc" = 0 ]; then rm -f "$TMP/up.tar"; run_once skip "$@" || rc=$?; fi
fi
[ "$MODE" = run ] && { pull || echo "[$HOST] 取回 tools/out/ 失败" >&2; }
exit $rc
