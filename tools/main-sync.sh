#!/usr/bin/env bash
# 收工的标志（docs/conventions.md 的"收尾规约"，#360）：改动合并进 main 以后，把主目录切到 main 并拉到最新。
# 新会话从主目录开始、读那里的 CLAUDE.md 和 docs/；主目录停在旧分支上，新会话读到的就是过期的资料。
# 不能硬切：别的会话可能正在主目录里做别的事。两样都满足才切，不然不动、只提示：
#   1. 工作区干净（没有未提交的改动，也没有没加进 git 的新文件）
#   2. 当前分支上没有 main 里没有的提交（都合并了 = 这个分支的活做完了；还有没合并的提交 = 有人在这个分支上干活，
#      工作区干净只是刚提交完，把它切到 main，它下一次提交就落在 main 上了）
# main 被别的工作目录占着也只提示。/wrap、/deploy 收尾时跑。
#   tools/main-sync.sh            切主目录到 main、拉到最新
#   tools/main-sync.sh --check    只看主目录现在是不是"整理完毕"（在 main、和远端一致、没有未提交的改动）
set -uo pipefail
M=${DS_MAIN_DIR:-/home/donkey/direct-strike}
[ -d "$M/.git" ] || { echo "✗ 主目录 $M 不是仓库的主工作目录"; exit 1; }
git -C "$M" fetch -q origin || { echo "✗ 拉不到远端"; exit 1; }
state() {
  local br dirty behind
  br=$(git -C "$M" branch --show-current)
  dirty=$(git -C "$M" status --porcelain | wc -l)
  behind=$(git -C "$M" rev-list --count HEAD..origin/main)
  if [ "$br" = main ] && [ "$dirty" = 0 ] && [ "$behind" = 0 ]; then echo "✓ 主目录在 main、和远端一致、没有未提交的改动（整理完毕）"; return 0; fi
  echo "· 主目录：分支 ${br:-（没在分支上）}，未提交的改动 $dirty 个，比 origin/main 落后 $behind 个提交"; return 1
}
if [ "${1:-}" = --check ]; then state; exit $?; fi
if [ -n "$(git -C "$M" status --porcelain)" ]; then
  echo "· 主目录有未提交的改动，没有切（可能是别的会话的；处理完再跑 tools/main-sync.sh）："; git -C "$M" status --short | head -10; exit 3
fi
BR=$(git -C "$M" branch --show-current)
AHEAD=$(git -C "$M" rev-list --count origin/main..HEAD)
if [ "$BR" != main ] && [ "$AHEAD" != 0 ]; then
  echo "· 主目录在分支 ${BR:-（没在分支上）}，上面有 $AHEAD 个提交还没合并进 main：可能有别的会话在用，没有切"; exit 3
fi
git -C "$M" checkout -q main 2>/dev/null || { echo "· main 被别的工作目录占着，主目录没切：$(git -C "$M" worktree list | grep '\[main\]')"; exit 3; }
git -C "$M" pull -q --ff-only origin main || { echo "✗ 主目录的 main 拉不到最新（和远端分叉了？）"; exit 1; }
state
