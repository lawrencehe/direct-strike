#!/usr/bin/env bash
# 图生模型：在 Colab 上用 TripoSG（MIT）把参考图各生成一个 3D 底模，只有形状、没有贴图（#132）
# 用法：tools/colab/triposg.sh <输出目录> <图1> [图2 ...]
#   环境变量：SEEDS=42,7（每张图用几个随机种子，默认 42）  GPU=T4（默认，16 GB 够用，显存峰值约 8 GB）
# 一次跑完：开机 → 上传 → 装环境（约 2 分钟）→ 抠图 + 生成（每个模型约 90 秒）→ 下载 → 关机，前后打印算力单元余额。
# 中途出错也会关机（trap）。输出：<名字>-s<种子>.glb、<名字>-rgba.png、<名字>-input.png、stats.json
set -euo pipefail
cd "$(dirname "$0")/../.."
[ $# -ge 2 ] || { sed -n 2,6p "$0"; exit 1; }
OUT=$1; shift
SEEDS=${SEEDS:-42}
C="colab --auth=adc"
S="triposg-$$"
mkdir -p "$OUT"
echo "== 开始前"; $C usage
T0=$(date +%s)
$C new -s "$S" --gpu "${GPU:-T4}"
trap 'echo "== 关机"; $C stop -s "$S" || true; echo "开机到关机 $(( $(date +%s) - T0 )) 秒"; $C usage; $C sessions' EXIT
$C ssh -s "$S" -- "mkdir -p /content/in /content/out" >/dev/null
names=()
for f in "$@"; do
  b=$(basename "$f"); n="${b%.*}"; names+=("$n")
  $C upload -s "$S" "$f" "/content/in/$b" >/dev/null
done
$C exec -s "$S" --timeout 0 -f tools/colab/triposg_setup.py
$C exec -s "$S" --timeout 0 --env "NAMES=$(IFS=,; echo "${names[*]}")" --env "SEEDS=$SEEDS" -f tools/colab/triposg_gen.py
$C download -s "$S" /content/out/stats.json "$OUT/stats.json" >/dev/null
for n in "${names[@]}"; do
  for x in rgba.png input.png; do $C download -s "$S" "/content/out/$n-$x" "$OUT/$n-$x" >/dev/null; done
  for s in ${SEEDS//,/ }; do $C download -s "$S" "/content/out/$n-s$s.glb" "$OUT/$n-s$s.glb" >/dev/null; done
done
ls -la "$OUT"
