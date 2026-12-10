#!/usr/bin/env bash
# 在默认的执行机上跑一条命令（#271）：默认是哪台看 tools/runners.conf 的 RUN_ON（现在是 astra）。
#   tools/run.sh node tools/verify.mjs [参数]          verify、截图（/verify 就是这个）
#   tools/run.sh node tools/tests/xxx.mjs              单个测试
#   tools/run.sh --on local node tools/verify.mjs      临时换一台：astra | gh | mac | local（gh = GitHub 的 Mac，tools/gh/runner.mjs，#284）
# 全套回归测试用 tools/regress.sh，比帧率用 tools/colab/fps.sh 或 node tools/gh/runner.mjs fps。输出拷回 tools/out/<机器>/（local 就在 tools/out/）。
set -euo pipefail
D=$(dirname "$0")
. "$D/runners.conf"
ON=$RUN_ON
if [ "${1:-}" = --on ]; then ON=$2; shift 2; fi
[ $# -ge 1 ] || { sed -n '2,7p' "$0"; exit 2; }
case "$ON" in
  astra) exec "$D/astra.sh" "$@" ;;
  mac)   exec "$D/mac.sh" "$@" ;;
  gh)    cd "$D/.." && exec node tools/gh/runner.mjs cmd "$@" ;;
  local) cd "$D/.." && exec "$@" ;;
  *) echo "不认识的执行机：$ON（astra | gh | mac | local；Colab 只跑全套测试和比帧率）" >&2; exit 2 ;;
esac
