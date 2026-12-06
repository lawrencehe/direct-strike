#!/usr/bin/env bash
# 开发机常驻一条到 Mac mini 的 SSH 主连接（#192）：tools/remote.sh 的每条 ssh / rsync 都走这条现成连接，不用每次跨境握手（4 ~ 10 秒）。
# 保活（负责人要求：只要断开就立即重连，用的时候一定有现成连接）：用 systemd 用户服务跑（开发机开了 linger，不登录、重启后也在），
# 服务一退出 2 秒后就重启，重试不设上限。两种检查，管的事不一样：
#   心跳（ServerAlive）：到 Mac 通不通。10 秒一次，连续 3 次没回（约 30 秒）ssh 自己退出，防止网络断了连接还假活着。
#   看护（下面的 run，#199）：有没有主连接可以复用。不走网络，每 10 秒问一次本地的套接字，连不上就退出重来。
#     只靠心跳不够：服务重连和 remote.sh 的 ssh 撞在一起时，两条都想当主连接，握手慢的那条发现套接字已经被对方建了，
#     就退成一条不带复用的普通连接（日志里 "ControlSocket … already exists, disabling multiplexing"）：通着、心跳正常，但谁也复用不了它；
#     对方那条空闲 5 分钟退出后就没有主连接了，而服务还显示 active。
#   tools/mac.sh link install     装好并启动（换开发机、改了本脚本后重跑一次）
#   tools/mac.sh link status      看连接是否活着
#   tools/mac.sh link restart | uninstall
#   tools/mac.sh link run         服务跑的就是它：起 ssh 并看护，前台运行（平时不用手动跑）
# 连接的套接字和 remote.sh 用同一个路径（${XDG_RUNTIME_DIR}/ds-ssh-%C），所以 remote.sh 不用改调用方式；
# 服务没在跑时 remote.sh 照旧自己建连接（空闲 5 分钟断开）。
# 本文件是 tools/macmini/link.sh，一般经 tools/mac.sh link … 调用；文档 docs/macmini.md 的"常驻连接"。
# 测试：node tools/tests/mac-link.mjs（用临时的套接字路径，不碰正在跑的服务）；MAC_LINK_SOCK、MAC_LINK_CHECK 是给它用的。
set -euo pipefail
HOST=${MAC_HOST:-macmini}
UNIT=ds-ssh-$HOST.service
DIR=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
SOCK=${MAC_LINK_SOCK:-${XDG_RUNTIME_DIR:-/tmp}/ds-ssh-%C}
CHECK=${MAC_LINK_CHECK:-10}   # 看护多少秒问一次套接字
# 服务跑的是装到这里的一份副本，不直接跑仓库里的：worktree 上线后会删，主目录也可能切到别的分支
BIN=${XDG_DATA_HOME:-$HOME/.local/share}/direct-strike/mac-link.sh

# 套接字上有没有主连接在听（只问本地，不走网络）
alive() { ssh -o ControlPath="$SOCK" -O check "$HOST" 2>/dev/null; }

case "${1:-status}" in
  run)
    sock=$(ssh -G -o ControlPath="$SOCK" "$HOST" 2>/dev/null | sed -n 's/^controlpath //p')
    # ControlMaster=auto：remote.sh 临时建的主连接还活着时，这条 ssh 挂在它上面当一个会话，让它不会空闲断开；
    # 它断了这条跟着退出，重启时自己当主连接。上一个主连接死了留下的套接字文件不用管，ssh 启动时会自己删
    ssh -N -o BatchMode=yes -o ControlMaster=auto -o ControlPath="$SOCK" -o ControlPersist=no \
      -o ServerAliveInterval=10 -o ServerAliveCountMax=3 -o ConnectTimeout=30 "$HOST" &
    pid=$!
    trap 'kill $pid 2>/dev/null || true' EXIT
    trap 'exit 0' TERM INT
    # ssh 自己退了（连不上、心跳超时）：带着它的退出码退出
    gone() { kill -0 $pid 2>/dev/null && return 0; wait $pid || exit $?; exit 1; }
    ok=; bad=0
    for _ in $(seq 45); do   # 握手最多等 ConnectTimeout 的 30 秒，再留点余量
      gone
      if alive; then ok=1; break; fi
      # 套接字文件在、却连不上，连着 3 秒都这样：是别人的死套接字，这条 ssh 握手完也当不上主连接，不用等满 45 秒
      if [ -e "$sock" ]; then bad=$((bad + 1)); else bad=0; fi
      [ $bad -lt 3 ] || break
      sleep 1 & wait $!
    done
    [ -n "$ok" ] || { echo "ssh 起来了但没有能复用的主连接，退出重来" >&2; exit 1; }
    echo "主连接可用"
    while :; do
      sleep "$CHECK" & wait $!   # 放后台再 wait：收到 TERM 能马上退出，不用等 sleep 睡完
      gone
      alive || { echo "ssh 还在跑，但套接字连不上了（没有主连接可复用），退出重来" >&2; exit 1; }
    done ;;
  install)
    mkdir -p "$DIR"
    [ "$0" -ef "$BIN" ] || install -D -m 755 "$0" "$BIN"
    cat >"$DIR/$UNIT" <<EOF
[Unit]
Description=direct-strike：到 $HOST 的常驻 SSH 主连接（#192）
After=network-online.target
# 重试不设上限：Mac 或网络断很久也一直重连，恢复后马上有连接
StartLimitIntervalSec=0

[Service]
Environment=MAC_HOST=$HOST
ExecStart=$BIN run
Restart=always
RestartSec=2

[Install]
WantedBy=default.target
EOF
    systemctl --user daemon-reload
    systemctl --user enable -q "$UNIT"
    systemctl --user restart "$UNIT"
    echo "已装好 $UNIT，等连接建立…"
    for _ in $(seq 45); do alive && { echo "连接已建立"; exit 0; }; sleep 1; done
    echo "45 秒内没连上，看日志：journalctl --user -u $UNIT -n 20" >&2; exit 1 ;;
  status)
    systemctl --user --no-pager status "$UNIT" | head -5 || true
    ssh -o ControlPath="$SOCK" -O check "$HOST" ;;
  restart) systemctl --user restart "$UNIT" ;;
  uninstall)
    systemctl --user disable -q --now "$UNIT" || true
    rm -f "$DIR/$UNIT" "$BIN"; systemctl --user daemon-reload ;;
  *) sed -n '2,11p' "$0"; exit 1 ;;
esac
