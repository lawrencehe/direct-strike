#!/usr/bin/env bash
# 全套回归测试的统一入口（#271）：按 tools/runners.conf 的 TESTS_ON（现在 GitHub 的 Mac 优先，跑不成退 Colab、再退 astra，#284）找一台能用的执行机，
# 跑 tools/run-tests.mjs。ship.sh 推送前调它；手动跑也用它。
#   tools/regress.sh                          全套
#   tools/regress.sh --only cover,squad       只跑几个（参数原样给 run-tests.mjs）
#   tools/regress.sh --on astra [参数]        指定执行机：gh | colab | astra | mac | local
# 退出码：0 全部通过；1 有测试失败（失败就是失败，不换机器重跑）；3 哪台都没跑成。
# 用时（全套）：GitHub 的 Mac 拆几份同时跑约 6 分钟（tools/gh/runner.mjs）；Colab 约 15 分钟（开机装环境 3 分钟 + 测试 12 分钟；要 Blender 时装环境约 6 分钟）；astra 约 39 分钟。
# 日志：GitHub 在 tools/out/gh/tests/，Colab 在 tools/out/colab/tests/，astra 在 tools/out/astra/tests/，mac 在 tools/out/mac/tests/，local 在 tools/out/tests/；最后一行写明。
set -uo pipefail
cd "$(dirname "$0")/.."
. tools/runners.conf
ORDER=$TESTS_ON
if [ "${1:-}" = --on ]; then ORDER=$2; shift 2; fi
for on in $ORDER; do
  echo "[regress] 在 $on 上跑全套回归测试…" >&2
  extra=()
  case "$on" in
    gh)    node tools/gh/runner.mjs tests "$@"; rc=$?; logs=tools/out/gh/tests ;;
    colab) tools/colab/tests.sh "$@"; rc=$?; logs=tools/out/colab/tests ;;
    astra)
      # astra 的 Blender 在 Docker 容器里，只看得见 ~/blender/ 下的文件，mapkit 测试读不到测试目录，跑不了（#271）
      case " $* " in *" --only "*|*mapkit*) ;; *) extra=(--skip mapkit); echo "[regress] astra 上跳过 mapkit（Blender 在容器里，见 docs/testing.md）" >&2 ;; esac
      tools/astra.sh node tools/run-tests.mjs "$@" "${extra[@]}"; rc=$?; logs=tools/out/astra/tests ;;
    mac)   tools/mac.sh node tools/run-tests.mjs "$@"; rc=$?; logs=tools/out/mac/tests ;;
    local) node tools/run-tests.mjs "$@"; rc=$?; logs=tools/out/tests ;;
    *) echo "[regress] 不认识的执行机：$on" >&2; continue ;;
  esac
  # run-tests.mjs：0 通过、1 有失败、2 参数错；别的（SSH 断了 255、Colab 开不了机 3、GitHub 没排上 3）算没跑成，换下一台
  case $rc in
    0|1) echo "[regress] 执行机 $on，日志在 $logs/"; exit $rc ;;
    2) exit 2 ;;
    *) echo "[regress] $on 上没跑成（退出码 $rc），换下一台" >&2 ;;
  esac
done
echo "[regress] 哪台执行机都没跑成（试过：$ORDER）" >&2
exit 3
