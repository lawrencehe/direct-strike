#!/usr/bin/env bash
# 开发机常驻一条到 Mac mini 的 SSH 主连接（#192）：tools/remote.sh 的每条 ssh / rsync 都走这条现成连接，不用每次跨境握手（4 ~ 10 秒）。
# 保活（负责人要求：只要断开就立即重连，用的时候一定有现成连接）：用 systemd 用户服务跑（开发机开了 linger，不登录、重启后也在），
# ssh 一退出 2 秒后就重连，重试不设上限；心跳 10 秒一次，连续 3 次没回（约 30 秒）就判定断线、退出重连，防止网络断了连接还假活着。
#   tools/mac-link.sh install     装好并启动（换开发机、改了本脚本后重跑一次）
#   tools/mac-link.sh status      看连接是否活着
#   tools/mac-link.sh restart | uninstall
# 连接的套接字和 remote.sh 用同一个路径（${XDG_RUNTIME_DIR}/ds-ssh-%C），所以 remote.sh 不用改调用方式；
# 服务没在跑时 remote.sh 照旧自己建连接（空闲 5 分钟断开）。
set -euo pipefail
HOST=${MAC_HOST:-macmini}
UNIT=ds-ssh-$HOST.service
DIR=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
SOCK="${XDG_RUNTIME_DIR:-/tmp}/ds-ssh-%C"

case "${1:-status}" in
  install)
    mkdir -p "$DIR"
    # unit 文件里 % 是 systemd 的占位符，ssh 的 %C 要写成 %%C；%t 是 systemd 的 $XDG_RUNTIME_DIR
    cat >"$DIR/$UNIT" <<EOF
[Unit]
Description=direct-strike：到 $HOST 的常驻 SSH 主连接（#192）
After=network-online.target
# 重试不设上限：Mac 或网络断很久也一直重连，恢复后马上有连接
StartLimitIntervalSec=0

[Service]
# ControlMaster=auto：remote.sh 临时建的主连接还活着时，本服务挂在它上面当一个会话，让它不会空闲断开；
# 它断了本服务跟着退出，2 秒后重启时自己当主连接
ExecStart=/usr/bin/ssh -N -o BatchMode=yes -o ControlMaster=auto -o ControlPath=%t/ds-ssh-%%C -o ControlPersist=no -o ServerAliveInterval=10 -o ServerAliveCountMax=3 -o ConnectTimeout=30 $HOST
Restart=always
RestartSec=2

[Install]
WantedBy=default.target
EOF
    systemctl --user daemon-reload
    systemctl --user enable -q "$UNIT"
    systemctl --user restart "$UNIT"
    echo "已装好 $UNIT，等连接建立…"
    for _ in $(seq 30); do ssh -o ControlPath="$SOCK" -O check "$HOST" 2>/dev/null && { echo "连接已建立"; exit 0; }; sleep 1; done
    echo "30 秒内没连上，看日志：journalctl --user -u $UNIT -n 20" >&2; exit 1 ;;
  status)
    systemctl --user --no-pager status "$UNIT" | head -5 || true
    ssh -o ControlPath="$SOCK" -O check "$HOST" ;;
  restart) systemctl --user restart "$UNIT" ;;
  uninstall)
    systemctl --user disable -q --now "$UNIT" || true
    rm -f "$DIR/$UNIT"; systemctl --user daemon-reload ;;
  *) sed -n '2,8p' "$0"; exit 1 ;;
esac
