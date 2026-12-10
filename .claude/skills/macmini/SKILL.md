---
name: macmini
description: Mac mini 执行机（暂时下线）的一切：体检（SSH 连接复用、Mac 的 CPU / 内存 / 磁盘、OSS 密钥和传输速度）、OSS 密钥丢了或失效时恢复和换新、常驻连接、mac.sh 连不上或变慢时排查。负责人问"Mac mini 能不能用 / 资源还够吗 / 测一下延迟 / OSS 不可用 / 没有 OSS 密钥 / mac.sh 很慢 / ssh macmini 超时"，或者 mac.sh 报错时用。
argument-hint: "[体检 | 密钥 | 连接 | 出了什么问题]"
---

# Mac mini

**暂时下线**（#271）：日常的执行机现在是 astra、全套测试和比帧率在 GitHub 托管的 macOS（跑不成退 Colab，`docs/tools.md` 的"执行机怎么选"）。负责人说 Mac 恢复了：先体检，
都正常再把 `tools/runners.conf` 的 `RUN_ON` 改回 `mac`、`TESTS_ON` 前面加上 `mac`，提交（`docs/macmini.md` 开头那段跟着改）。
在线时日常的 verify、测试、Blender 渲染都在 Mac mini 上跑（`tools/mac.sh …`）。和它有关的东西都收在一处：
入口 `tools/mac.sh`，脚本在 `tools/macmini/`，文档 `docs/macmini.md`（机器、常驻连接、一条 SSH 做完、OSS 中转、OSS 密钥、Tailscale、体检阈值、出问题对照表都在那里）。
动手前先读 `docs/macmini.md` 里和这次有关的那一节。

## 参数

`$ARGUMENTS`：
- 空、`体检`、"能不能用 / 测一下" → 跑体检（下面）
- `密钥`、"OSS 不可用 / 没有 OSS 密钥" → `tools/mac.sh oss-key status`，按结果走下面"OSS 密钥"
- `连接`、"每次都要等 / ssh 超时" → `tools/mac.sh link status`，再体检
- 其他描述（某条命令报错、变慢）→ 先 `tools/mac.sh doctor`，再对照 `docs/macmini.md` 的"出问题怎么办"

## 体检

```bash
tools/mac.sh doctor            # 全部，约 15 秒（真传 8 MB 文件）
tools/mac.sh doctor --quick    # 只看连接、资源、密钥，约 5 秒；比帧率前看负载用这个
```

四块：SSH 连接（常驻服务、主连接复用、24 小时重连次数、往返延迟、Tailscale 路线）、Mac 资源（负载、CPU 空闲、内存、交换区、磁盘、工具链）、OSS（本机密钥、四段传输耗时和 MD5）、端到端（`mac.sh true`）。
退出码 0 可用、1 降级、2 不可用。给负责人汇报时用大白话：哪几项不正常、影响什么（慢多少、能不能比帧率）、怎么修，正常的项不用逐条念。
阈值和基准在 `docs/macmini.md` 的"体检"；实测基准明显变了就更新那张表（标 issue 号）。

## OSS 密钥

只在开发机本机，不进仓库、不放 Mac。主文件 `~/.config/direct-strike/oss.ini`，本机备份 `~/.local/share/direct-strike/oss.ini`（主文件没了 `oss.mjs` 自动用备份）。

- `tools/mac.sh oss-key status`：在不在、两份是不是同一把、真传一个小文件验证；主文件能用而没备份时自动存一份。
- 主文件丢了或被改坏（status 说"用的是备份"或"两份对不上"）→ `tools/mac.sh oss-key restore`，然后查是谁动的（`stat` 看 Birth 和 Modify 时间，对 `systemctl --user list-timers`、crontab），见 `docs/macmini.md` 的"OSS 密钥"。
- `SignatureDoesNotMatch` / `InvalidAccessKeyId` → 阿里云那边换了，备份救不回来：请负责人在 RAM 控制台给 `ds-transfer` 新建 AccessKey，**让负责人自己在会话里输 `! tools/mac.sh oss-key set`** 交互输入，不要让他把密钥贴进对话。
- 任何时候都不在输出、issue、PR、提交里写出密钥；`oss-key` 只显示 AccessKeyId 的头尾和指纹。

## 连不上时

`ssh macmini` 超时、体检"SSH 往返"✗：退到 astra（`tools/run.sh --on astra …`）继续干活，告诉负责人 Mac 连不上；`tailscale status` 看 Mac 在不在线。不重启、不改 Mac 上出租方账号的任何东西。

## 规矩

- Mac 是合租的机器（出租方有管理员账号）：只放公开仓库的代码，不放部署密钥、GitHub 令牌、OSS 密钥；不用 sudo，不动 Homebrew 和 `/usr/local`。
- 帧率只在 Mac 上同一台机器前后比，比之前体检看负载。
- 改了 `tools/macmini/link.sh` 要 `tools/mac.sh link install` 重装（服务跑的是装好的副本），再手动跑 `node tools/tests/mac-link.mjs`。
- 新的坑、阈值、实测数字写回 `docs/macmini.md`，不写进这个 skill。
