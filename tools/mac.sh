#!/usr/bin/env bash
# 在 Mac mini（Apple M4，真 GPU，上海）上跑工具（#125）：日常的 verify、测试、截图默认放这里（#176），也用来比帧率、Blender Metal 渲染。
# 文件经阿里云 OSS 中转（开了传输加速），命令走开发机常驻的 SSH 连接（tools/mac-link.sh，#192），见 tools/remote.sh 和 docs/tools.md。Mac 连不上时用 tools/astra.sh。
#   tools/mac.sh node tools/verify.mjs        在 Mac 上跑 verify（WebGL 走 Metal）
#   tools/mac.sh node tools/tests/xxx.mjs     跑测试脚本
#   tools/mac.sh blender -b --version         Blender 也装在那边
#   tools/mac.sh setup                        重装工具链（tools/setup-mac.sh）；平时不用，新 worktree 第一次用时自动装
#   tools/mac.sh sync                         只同步
#   tools/mac.sh prune                        删掉本机已经没有的 worktree 在 Mac 上的目录
# 每个 worktree 在那边一个目录（~/direct-strike/<worktree 名>），输出拷回 tools/out/mac/。
# 那台机器上有出租方的管理员账号，所以 Mac 上只放公开仓库的代码，不放部署密钥、GitHub 令牌和 OSS 密钥（只给它几分钟过期的链接）。
exec "$(dirname "$0")/remote.sh" "${MAC_HOST:-macmini}" "$@"
