#!/usr/bin/env bash
# 在 Colab 的 NVIDIA 显卡上跑全套回归测试（#271）：当前 worktree（含没提交的改动）传上去，跑 tools/run-tests.mjs，取回日志和汇总。
# 一般经 tools/regress.sh 调用（Colab 跑不成会退到 astra）。
# 用法：tools/colab/tests.sh [run-tests.mjs 的参数，比如 --only a,b / --skip x]
#   环境变量：GPU=T4；BLENDER=1 / 0 强制装 / 不装 Blender（默认看改动，见下面）
# 退出码：0 全部通过；1 有测试失败；3 没跑成（没登录、开不了机、环境没装上、没拿回结果），regress.sh 据此换 astra。
# 用时：开机装环境约 3 分钟（装 Blender 约 6 分钟），测试约 12 分钟；T4 每小时 1.24 单元，一次约 0.3 ~ 0.4 单元。跑完自动关会话。
# 结果在 tools/out/colab/tests/（logs/、summary.json）。
set -uo pipefail
cd "$(dirname "$0")/../.."
GPU=${GPU:-T4}
export PYTHONUNBUFFERED=1   # colab 命令行是 Python，输出接到管道时会攒着不出；ship.sh 要边跑边打印（#281）
C="colab --auth=adc"; S=tests-$(date +%H%M%S)-$$
OUT=tools/out/colab/tests
TMP=$(mktemp -d)
trap '$C stop -s "$S" >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
fail() { echo "[colab] $*" >&2; exit 3; }
command -v colab >/dev/null || fail "没装 colab 命令行（tools/setup.sh，docs/tools.md 的\"Colab GPU\"）"
$C sessions >/dev/null 2>&1 || fail "colab 用不了（没登录或登录过期：docs/tools.md 的\"Colab GPU\"）"

# Blender 只有 mapkit 测试要用（装一次多 3 分钟）：改了地图工具、地图文件、地图载入的代码才装，否则跳过 mapkit
args=("$@")
need=${BLENDER:-}
case " $* " in
  *" --only "*) [[ " $* " == *mapkit* ]] && need=${need:-1} || need=${need:-0} ;;
  *" --skip "*mapkit*) need=${need:-0} ;;
esac
if [ -z "$need" ]; then
  git fetch -q origin main 2>/dev/null || true
  changed=$( { git diff --name-only origin/main...HEAD; git diff --name-only HEAD; git ls-files -o --exclude-standard; } 2>/dev/null )
  if grep -qE '^(tools/mapkit/|tools/tests/mapkit\.mjs|tools/map-check\.mjs|maps/|js/world\.js|js/devlog\.js)' <<<"$changed"; then need=1; else need=0; fi
fi
if [ "$need" = 0 ] && [[ " $* " != *" --only "* ]] && [[ " $* " != *mapkit* ]]; then
  args+=(--skip mapkit); echo "[colab] 没改地图工具，跳过 mapkit（要跑加 BLENDER=1）" >&2
fi

git ls-files -z -co --exclude-standard | while IFS= read -r -d '' f; do [ -f "$f" ] && printf '%s\0' "$f"; done \
  | tar -czf "$TMP/head.tgz" --null -T -
T0=$(date +%s)
echo "[colab] 开机、装环境（约 1.5 ~ 3 分钟，装 Blender 约 6 分钟）…" >&2
$C new -s "$S" --gpu "$GPU" >&2 || fail "开不了 $GPU 会话（显卡暂时没有？换 GPU=L4 试，或者用 astra）"
$C upload -s "$S" "$TMP/head.tgz" /content/head.tgz >&2 || fail "代码传不上去"
$C exec -s "$S" --timeout 0 --env "NO_BLENDER=$([ "$need" = 1 ] && echo 0 || echo 1)" -f tools/colab/web_setup.py || fail "环境没装好"
T1=$(date +%s)
$C exec -s "$S" --timeout 0 --env "ARGS=${args[*]}" -f tools/colab/tests_run.py
rm -rf "$OUT"; mkdir -p "$OUT"
$C download -s "$S" /content/tests-out.tgz "$TMP/out.tgz" >&2 && tar -xzf "$TMP/out.tgz" -C "$OUT" || fail "没拿回测试结果"
echo "[colab] 开机和装环境 $((T1 - T0)) 秒，测试 $(( $(date +%s) - T1 )) 秒；日志在 $OUT/" >&2
[ -f "$OUT/summary.json" ] || fail "没有 summary.json，测试没跑完"
grep -q '"ok": false' "$OUT/summary.json" && exit 1
exit 0
