#!/usr/bin/env bash
# Mac mini（Apple M4，真 GPU，上海）的总入口（#125、#176、#233）。**暂时下线**（#271）：日常的执行机现在是 astra，全套测试优先 Colab（tools/runners.conf）；
# 恢复后在 tools/runners.conf 里切回来。相关的工具都在 tools/macmini/，文档是 docs/macmini.md，Claude Code 里用 /macmini。
#   tools/mac.sh node tools/verify.mjs        在 Mac 上跑 verify（WebGL 走 Metal）
#   tools/mac.sh node tools/tests/xxx.mjs     跑测试脚本；任何命令都行（blender -b …）
#   tools/mac.sh doctor [--quick] [--json]    体检：SSH 连接复用、Mac 的 CPU / 内存 / 磁盘、OSS 密钥和传输速度、空跑耗时
#   tools/mac.sh link install|status|restart  开发机到 Mac 的常驻 SSH 连接（tools/macmini/link.sh）
#   tools/mac.sh oss-key status|restore|set   OSS 密钥：查看验证、从本机备份恢复、换新（tools/macmini/oss-key.sh）
#   tools/mac.sh setup                        重装 Mac 上的工具链（tools/macmini/setup.sh）；平时不用，新 worktree 第一次用时自动装
#   tools/mac.sh sync | prune                 只同步 / 删掉本机已经没有的 worktree 在 Mac 上的目录
# 同步和执行由 tools/remote.sh 做：文件经阿里云 OSS 中转，命令走常驻的 SSH 连接，输出拷回 tools/out/mac/。
# 那台机器上有出租方的管理员账号，所以 Mac 上只放公开仓库的代码，不放部署密钥、GitHub 令牌和 OSS 密钥（只给它几分钟过期的链接）。
D=$(dirname "$0")
case "${1:-}" in
  doctor)  shift; exec node "$D/macmini/doctor.mjs" "$@" ;;
  link)    shift; exec "$D/macmini/link.sh" "$@" ;;
  oss-key) shift; exec "$D/macmini/oss-key.sh" "$@" ;;
  ""|-h|--help) sed -n '2,12p' "$0"; exit 0 ;;
esac
exec "$D/remote.sh" "${MAC_HOST:-macmini}" "$@"
