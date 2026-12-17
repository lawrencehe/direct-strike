#!/usr/bin/env bash
# GitHub 执行机上跑的那一份（.github/workflows/runner.yml 调用，#284）：按 .runner.json 的 mode 和 jobs[第几份] 跑，
# 输出都在 tools/out/（整个传成附件），退出码写 tools/out/gh-rc，命令的输出另存 tools/out/gh-cmd.log。
# 开发机上不用直接跑它，用 tools/gh/runner.mjs。
# 注意：macOS 自带的 bash 是 3.2，变量后面紧跟中文要写成 ${变量}，不然中文的字节会被当成变量名的一部分
set -uo pipefail
i=$1
mkdir -p tools/out
trap '[ -f tools/out/gh-rc ] || echo 3 > tools/out/gh-rc' EXIT   # 中途出错也留个退出码（3 = 没跑成）
q() { node -e "const s=require('./.runner.json'), j=s.jobs[$i]; const v=($1); process.stdout.write(v == null ? '' : String(v))"; }
mode=$(q s.mode)
echo "[gh] 第 $i 份：${mode}，$(sysctl -n machdep.cpu.brand_string)，$(sysctl -n hw.ncpu) 核"
case $mode in
  cmd)
    bash -c "$(q s.cmd)" 2>&1 | tee tools/out/gh-cmd.log; rc=${PIPESTATUS[0]} ;;
  tests)
    node tools/run-tests.mjs --only "$(q "j.only.join(',')")" 2>&1 | tee tools/out/gh-cmd.log; rc=${PIPESTATUS[0]} ;;
  fps)
    # 基准（一般是 origin/main）检出到 ../base，两边同时开着交替量（tools/gh/ab-bench.mjs）；汇总在开发机上做（runner.mjs）
    base=$(q s.base); rounds=$(q s.rounds)
    { git fetch -q --depth 1 origin "$base" && git worktree add -q ../base FETCH_HEAD; } || { echo "取不到基准 ${base}"; echo 3 > tools/out/gh-rc; exit 0; }
    mkdir -p tools/out/fps
    node tools/gh/ab-bench.mjs --base ../base --rounds "$rounds" --json tools/out/fps/ab.json 2>&1 | tee tools/out/gh-cmd.log; rc=${PIPESTATUS[0]} ;;
  *) echo "不认识的 mode：$mode"; rc=2 ;;
esac
echo "$rc" > tools/out/gh-rc
echo "[gh] 第 $i 份跑完，退出码 $rc"
