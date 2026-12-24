#!/usr/bin/env bash
# 全套回归入口。--on 指定执行机，--only / --skip 传给测试脚本。
# --retry-failed 只复测失败项，--resume 补齐失败和缺失项。详见 docs/testing.md。
set -euo pipefail
cd "$(dirname "$0")/.."
. tools/runners.conf
exec node tools/regress.mjs "$TESTS_ON" "$@"
