#!/usr/bin/env bash
# 安装 Linux 执行机（astra，Oracle Linux 9，ARM）上跑测试要的东西（#158）。可重复执行。
# 一般不直接跑，由 tools/remote.sh 在新 worktree 第一次用时调用。
# - node 用机器上已有的（nvm 装的 v26），这里只检查大版本
# - Playwright 官方不支持 Oracle Linux（install-deps 只会用 apt），但 arm64 的 Chromium 在这台机器上能直接跑，系统库已经齐了；
#   所以只下载浏览器本身（存在 ~/.cache/ms-playwright，几个 worktree 共用），不跑 install-deps
set -euo pipefail
cd "$(dirname "$0")"
major=$(node -v | sed 's/^v\([0-9]*\).*/\1/')
[ "$major" -ge 26 ] || { echo "node 版本太旧：$(node -v)，要 v26" >&2; exit 1; }
npm ci --no-audit --no-fund
npx playwright install chromium
echo "完成：node $(node -v)，$(uname -m)"
