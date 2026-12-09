#!/usr/bin/env bash
# 发布排队锁（#263）：负责人常开好几个会话并行开发，开发和测试可以并行，发布必须一个一个来。
# 并行发布会出事：两边同时合并 main、同时 rsync 线上目录、同时重载 Caddy，tag 和版本号也会打架。
#
# 一把全机共用的锁（flock），所有 worktree、所有会话共用一个文件；拿不到就排队等，打印前面是谁。
# 进程退出（包括崩溃、被杀）锁自动释放，不会卡死。
#
# 两种用法：
#   source tools/deploy-lock.sh; deploy_lock "说明"      在脚本里拿锁，一直拿到脚本退出（ship.sh、deploy.sh 这样用）
#   tools/deploy-lock.sh 命令 参数…                       拿着锁运行一条命令（回滚时部署旧 tag 的 deploy.sh 用）
# 已经拿着锁的进程（环境变量 DS_DEPLOY_LOCK_HELD=1）里再调用不重复拿，ship.sh 里调 deploy.sh 不会自己等自己。
#
# 环境变量：DEPLOY_LOCK 锁文件（默认 ~/.cache/direct-strike/deploy.lock），DEPLOY_LOCK_WAIT 最多排多少秒（默认 9000 = 150 分钟：
#   一次发布约 20 分钟，回归测试退到 astra 时约 50 分钟，前面排三四个也等得过来，#281）。测试：tools/tests/deploy-lock.mjs
DEPLOY_LOCK=${DEPLOY_LOCK:-$HOME/.cache/direct-strike/deploy.lock}
DEPLOY_LOCK_WAIT=${DEPLOY_LOCK_WAIT:-9000}

_lock_dur() { if [ "$1" -ge 120 ]; then echo "$(($1 / 60)) 分钟"; else echo "$1 秒"; fi; }
deploy_lock() {
  [ "${DS_DEPLOY_LOCK_HELD:-}" = 1 ] && return 0
  mkdir -p "$(dirname "$DEPLOY_LOCK")"
  exec 9>>"$DEPLOY_LOCK"
  if ! flock -n 9; then
    echo "⏳ 发布排队：$(cat "$DEPLOY_LOCK.who" 2>/dev/null || echo '别的会话') 正在发布，等它做完（最多等 $(_lock_dur "$DEPLOY_LOCK_WAIT")）"
    local t0=$SECONDS
    if ! flock -w "$DEPLOY_LOCK_WAIT" 9; then
      echo "✗ 排队超过 $(_lock_dur "$DEPLOY_LOCK_WAIT")还没轮到：前面的发布可能卡住了，看 $DEPLOY_LOCK.who 里的进程还在不在（ps -p 进程号）"
      return 1
    fi
    echo "✓ 轮到发布了（排了 $(((SECONDS - t0) / 60)) 分 $(((SECONDS - t0) % 60)) 秒）"
  fi
  printf '%s，进程 %s，%s 开始\n' "${1:-发布}" "$$" "$(date '+%m-%d %H:%M:%S')" > "$DEPLOY_LOCK.who"
  export DS_DEPLOY_LOCK_HELD=1
}

# 当命令用：拿着锁运行后面的命令
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  set -euo pipefail
  [ $# -gt 0 ] || { echo "用法：tools/deploy-lock.sh 命令 参数…"; exit 2; }
  deploy_lock "$*（$(pwd)）" || exit 1
  "$@"
fi
