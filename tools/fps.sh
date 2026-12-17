#!/usr/bin/env bash
# 和基准（默认 origin/main）比渲染开销的统一入口（#284）：按 tools/runners.conf 的 FPS_ON（现在 GitHub 的 Mac 优先，跑不成退 Colab）挑一台。
#   tools/fps.sh                      当前 worktree（含没提交的改动）对比 origin/main
#   tools/fps.sh v1.05                对比某个 tag / 分支 / 提交（要已经推到 GitHub 上）
#   tools/fps.sh --on colab           指定执行机：gh | colab
# gh：几台 Mac 上两边同时开着交替量（tools/gh/runner.mjs fps，约 4 分钟，免费），看最后的"结论"一行；
# colab：T4 上轮流跑 render-bench（tools/colab/fps.sh，约 6 分钟，花算力单元），差 10% 以内算误差。
set -uo pipefail
cd "$(dirname "$0")/.."
. tools/runners.conf
ORDER=$FPS_ON
if [ "${1:-}" = --on ]; then ORDER=$2; shift 2; fi
for on in $ORDER; do
  echo "[fps] 在 ${on} 上比渲染开销…" >&2
  case "$on" in
    gh)    node tools/gh/runner.mjs fps "$@"; rc=$? ;;
    colab) tools/colab/fps.sh "$@"; rc=$? ;;
    *) echo "[fps] 不认识的执行机：${on}（gh | colab）" >&2; continue ;;
  esac
  case $rc in
    0|1) exit $rc ;;
    2) exit 2 ;;
    *) echo "[fps] ${on} 上没跑成（退出码 ${rc}），换下一台" >&2 ;;
  esac
done
echo "[fps] 哪台都没跑成（试过：${ORDER}）" >&2
exit 3
