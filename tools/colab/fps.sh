#!/usr/bin/env bash
# 在 Colab 的 NVIDIA 显卡上比渲染开销（#271）：当前 worktree（含没提交的改动）和基准（默认 origin/main）在同一台机器上轮流跑
# tools/render-bench.mjs（固定机位画一帧几毫秒，主要看这个），再各跑一次 verify 看整局帧率作参考（tools/colab/fps_run.py）。
# 开发机和 astra 没有 GPU，帧率只能在这里量；绝对数是 Colab 那块卡的，不代表玩家的电脑，只看前后差多少。
# 用法：tools/colab/fps.sh [基准，默认 origin/main]
#   环境变量：ROUNDS=3（render-bench 轮数）MODES=duel,squad SECONDS_PER=5（参考用的 verify）GPU=T4
# 一次约 5 ~ 8 分钟（装环境 1 ~ 3 分钟），T4 每小时 1.24 单元，一次约 0.15 单元。跑完自动关会话；结果在 tools/out/colab/fps/。
# 两边用的都是当前 worktree 的 tools/（同一把尺子），基准只换游戏本身的代码和资源。
set -euo pipefail
cd "$(dirname "$0")/../.."
BASE_REF=${1:-origin/main}
GPU=${GPU:-T4}; MODES=${MODES:-duel,squad}; ROUNDS=${ROUNDS:-3}; SECONDS_PER=${SECONDS_PER:-5}
C="colab --auth=adc"; S=fps-$(date +%H%M%S)
OUT=tools/out/colab/fps; mkdir -p "$OUT"
TMP=$(mktemp -d)
trap '$C stop -s "$S" >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
git rev-parse -q --verify "$BASE_REF^{commit}" >/dev/null || { echo "没有这个基准：$BASE_REF" >&2; exit 2; }
# 当前 worktree：git 管的文件加没提交的改动（删掉了的跳过）；基准：git archive
git ls-files -z -co --exclude-standard | while IFS= read -r -d '' f; do [ -f "$f" ] && printf '%s\0' "$f"; done \
  | tar -czf "$TMP/head.tgz" --null -T -
git archive --format=tar.gz -o "$TMP/base.tgz" "$BASE_REF"
echo "[colab] 当前 $(git rev-parse --short HEAD)$(git diff --quiet HEAD || echo '+改动') 对比 $BASE_REF（$(git rev-parse --short "$BASE_REF")），$ROUNDS 轮"
$C new -s "$S" --gpu "$GPU"
$C upload -s "$S" "$TMP/head.tgz" /content/head.tgz
$C upload -s "$S" "$TMP/base.tgz" /content/base.tgz
$C exec -s "$S" --timeout 0 -f tools/colab/web_setup.py
$C exec -s "$S" --timeout 0 --env "MODES=$MODES" --env "ROUNDS=$ROUNDS" --env "SECONDS_PER=$SECONDS_PER" -f tools/colab/fps_run.py
$C download -s "$S" /content/fps.json "$OUT/fps.json"
echo "[colab] 结果存在 $OUT/fps.json"
