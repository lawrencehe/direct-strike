#!/usr/bin/env bash
# 在 Mac mini（Apple M4，真 GPU）上跑工具（#125）：只在要真 GPU 时用——比帧率、看真 GPU 下的画面、Blender Metal 渲染。
# 日常的验证和测试用 tools/astra.sh（#158）。Mac 在国内、网速慢，第一次同步要很久。
#   tools/mac.sh setup                        首次：同步并安装工具链（tools/setup-mac.sh）
#   tools/mac.sh node tools/verify.mjs        在 Mac 上跑 verify（WebGL 走 Metal）
#   tools/mac.sh node tools/tests/xxx.mjs     跑测试脚本
#   tools/mac.sh blender -b --version         Blender 也装在那边
#   tools/mac.sh sync                         只同步
# 输出拷回 tools/out/mac/。那台机器上有出租方的管理员账号，所以 Mac 上只放公开仓库的代码，不放部署密钥和 GitHub 令牌。
exec "$(dirname "$0")/remote.sh" "${MAC_HOST:-macmini}" "$@"
