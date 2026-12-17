#!/usr/bin/env bash
# 在 astra 上跑浏览器验证和测试（#158）：和开发机同在新加坡，4 核 ARM、24 GB，没有 GPU（WebGL 走 Mesa llvmpipe）。
# 日常的执行机（#271）：verify、测试、截图、ship.sh 推送前的全套回归测试都在这里跑；截图和报错可信，帧率不可信（比帧率用 tools/colab/fps.sh）。
#   tools/astra.sh node tools/verify.mjs          跑 verify
#   tools/astra.sh node tools/tests/xxx.mjs       跑测试脚本
#   tools/astra.sh setup                          重装工具链（tools/setup-linux.sh）；平时不用，新 worktree 第一次用时自动装
#   tools/astra.sh sync                           只同步
#   tools/astra.sh prune                          删掉本机已经没有的 worktree 在那边的目录
# 每个 worktree 在那边一个目录（~/ds-runs/<worktree 名>），输出拷回 tools/out/astra/。
# 那台机器上还跑着负责人的服务：命令以 nice 10 运行，不放部署密钥和令牌。
exec "$(dirname "$0")/remote.sh" "${ASTRA_HOST:-astra}" "$@"
