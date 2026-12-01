#!/usr/bin/env bash
# 在 astra 上跑浏览器验证和测试（#158）：和开发机同在新加坡，4 核 ARM、24 GB，没有 GPU（WebGL 也是 SwiftShader）。
# 日常的 verify、测试脚本、截图都放这里跑，开发机的 CPU 留给写代码；帧率和真 GPU 画面还是去 Mac（tools/mac.sh）。
#   tools/astra.sh node tools/verify.mjs          跑 verify
#   tools/astra.sh node tools/tests/xxx.mjs       跑测试脚本
#   tools/astra.sh setup                          重装工具链（tools/setup-linux.sh）；平时不用，新 worktree 第一次用时自动装
#   tools/astra.sh sync                           只同步
# 每个 worktree 在那边一个目录（~/direct-strike/<worktree 名>），输出拷回 tools/out/astra/。
# 那台机器上还跑着负责人的服务：命令以 nice 10 运行，不放部署密钥和令牌。
exec "$(dirname "$0")/remote.sh" "${ASTRA_HOST:-astra}" "$@"
