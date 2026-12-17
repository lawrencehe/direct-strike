# Mac mini：日常执行机、连接、OSS 中转、体检

> **暂时下线**（#271）：现在日常的执行机是 astra，全套测试和比帧率在 GitHub 托管的 macOS（跑不成退 Colab，#284，`tools.md` 的"执行机怎么选"）。本页和 `tools/macmini/` 原样保留，
> 恢复后把 `tools/runners.conf` 的 `RUN_ON` 改回 `mac`、`TESTS_ON` 前面加上 `mac`，先 `tools/mac.sh doctor` 体检。下面写的"日常执行机"是在线时的安排。

Mac mini 相关的东西都在这一页（#233）。入口只有一个 `tools/mac.sh`，脚本都在 `tools/macmini/`，Claude Code 里用 `/macmini`。
后备执行机 astra 见 `tools.md` 的"astra"；算力分工见 `decisions.md`。

## 一览

| 东西 | 在哪 | 干什么 |
|---|---|---|
| 入口 | `tools/mac.sh` | 在 Mac 上跑命令（`node tools/verify.mjs`、测试、`blender …`），以及下面几个子命令 |
| 同步和执行 | `tools/remote.sh` | 同步仓库、一条 SSH 跑完、取回 `tools/out/`（和 astra 共用，下面"一条 SSH 做完"） |
| 体检 | `tools/macmini/doctor.mjs`（`tools/mac.sh doctor`） | SSH 连接复用、Mac 的 CPU / 内存 / 磁盘、OSS 密钥和传输速度、空跑耗时（下面"体检"） |
| 常驻连接 | `tools/macmini/link.sh`（`tools/mac.sh link …`） | 开发机到 Mac 的 SSH 主连接，systemd 用户服务 `ds-ssh-macmini`（下面"常驻连接"） |
| OSS 签名 | `tools/macmini/oss.mjs` | 给 OSS 对象签几分钟有效的链接（下面"OSS 中转"） |
| OSS 密钥 | `tools/macmini/oss-key.sh`（`tools/mac.sh oss-key …`） | 查看、验证、从本机备份恢复、换新（下面"OSS 密钥"） |
| Mac 上的工具链 | `tools/macmini/setup.sh`（`tools/mac.sh setup`） | node、Playwright Chromium、Blender，走国内镜像 |
| 测试 | `tools/tests/mac-link.mjs` | 常驻连接的看护，要真连 Mac，手动跑 |
| 仓库外、开发机上 | `~/.ssh/config` 的 `Host macmini`、`~/.config/direct-strike/oss.ini`、`~/.local/share/direct-strike/` | SSH 地址和账号、OSS 密钥和备份、装好的常驻连接脚本 |

## 体检（#233）

要判断 Mac 现在能不能用、慢在哪，跑：

```bash
tools/mac.sh doctor            # 全部检查，约 15 秒，会真传一次 8 MB 文件
tools/mac.sh doctor --quick    # 不传文件、不空跑，只看连接、资源和密钥，约 5 秒
tools/mac.sh doctor --json     # 结果另存 tools/out/macmini/doctor.json
```

每项打 ✓ 正常 / ⚠ 能用但变差了 / ✗ 不能用，⚠ 和 ✗ 下面跟一行"→ 怎么办"；最后给结论，退出码 0 可用、1 降级、2 不可用。阈值在 `doctor.mjs` 开头的 `LIMIT`。

| 块 | 查什么 | 正常（#233 实测） | ⚠ / ✗ |
|---|---|---|---|
| SSH 连接 | 常驻连接服务 active、主连接能复用 | 是 | 不是就 ⚠ |
| | 24 小时内服务重启次数（顺带数"退成不复用"） | 0 次 | 超过 6 / 30 次 |
| | 经常驻连接跑 `ssh true` 的往返（3 次中位数） | 0.4 ~ 0.9 秒 | 超过 1.5 / 5 秒，连不上 ✗ |
| | Tailscale 路线（`tailscale ping`） | 直连约 76 ms | 走官方中转会提示 |
| Mac 资源 | 1 分钟负载、CPU 空闲 | 约 1.2，空闲 90% | 负载超过 4 / 8 |
| | 可用内存（`memory_pressure`）、交换区 | 84%，交换 0 | 内存低于 30% / 10%，交换超过 2 / 6 GB |
| | 家目录所在盘的剩余空间、我们占多少 | 87 GB，我们 3.8 GB | 低于 30 / 10 GB |
| | node、Blender、Chromium 装了没 | node 26.13、Blender 5.2.3 | 没装 ⚠ |
| OSS | 本机密钥（`oss-key status`） | 能用 | 用的是备份、两份对不上 ⚠；不能用 ✗ |
| | 8 MB 随机文件四段：开发机 → OSS → Mac → OSS → 开发机，两端 MD5 | 每段 0.3 ~ 1.4 秒 | 超过 5 / 30 秒，失败或 MD5 不对 ✗ |
| 端到端 | `tools/mac.sh true` | 1 ~ 3 秒 | 超过 5 / 20 秒；退回慢速直传 ⚠ |

什么时候跑：`mac.sh` 报错或明显变慢时；发版前比帧率之前（看负载）；隔了很久第一次用；改了 `link.sh`、换了密钥之后。

## 出问题怎么办

| 现象 | 多半是 | 怎么办 |
|---|---|---|
| `mac.sh` 提示"没有 OSS 密钥，文件改用 rsync 直传" | 主文件和备份都没有密钥 | `tools/mac.sh oss-key status`；有备份就 `restore`，都没有找负责人要，`! tools/mac.sh oss-key set` |
| 体检"本机密钥"是 `SignatureDoesNotMatch` / `InvalidAccessKeyId` | 阿里云那边密钥被重置或删了 | 负责人在 RAM 控制台给 `ds-transfer` 新建 AccessKey，`! tools/mac.sh oss-key set` |
| 每次 `mac.sh` 都要多等好几秒 | 常驻连接没在跑，或者服务在跑但没有主连接 | 体检看"主连接可复用"；`tools/mac.sh link restart`，没装就 `link install` |
| `ssh macmini` 超时、体检"SSH 往返"✗ | Mac 关机、Tailscale 掉线、网络断 | `tailscale status` 看 Mac 在不在线；先退到 astra（`tools/astra.sh …`），告诉负责人 |
| 提示"3 个槽位都在用，排队…" / "要独占整台机器" | 别的会话正在用 Mac：同时最多 3 个，量帧率的独占 | 正常，等着（`tools.md` 的"astra"那节讲槽位） |
| 测试在 Mac 上跑出别的分支的东西、或文件对不上 | 执行机上的目录被动过 | `SYNC_FULL=1 tools/mac.sh sync` |
| 帧率突然比平时低 | Mac 上有别的负载（出租方、别的会话） | 体检看负载和交换区，降下来再测；帧率只在同一台机器上前后比 |
| 磁盘紧 | 旧 worktree 的目录还在 Mac 上 | `tools/mac.sh prune` |

## 机器和日常用法（#125、#176）

负责人租的 Mac mini，通过 tailscale 用 `ssh macmini` 登录（开发机的 `~/.ssh/config` 里配好了 IP 和账号 `super-agent`）（#125）。
**日常的验证和测试默认在这里跑**（#176）：真 GPU，verify 连同步和取回结果约 14 秒，`tools/mac.sh true` 空跑 1 ~ 3 秒（#192、#233）；也用来发版前比帧率、看真 GPU 下的画面（比如 #133 的沙袋墙残影）、Blender Metal 渲染。
用 `tools/mac.sh` 把仓库同步过去在那边跑，输出拷回 `tools/out/mac/`；文件经阿里云 OSS 中转（下面"OSS 中转"），命令走 SSH：

```bash
tools/mac.sh setup                        # 首次：同步并安装（tools/macmini/setup.sh），可重复执行
tools/mac.sh node tools/verify.mjs        # verify，WebGL 走 Metal
tools/mac.sh node tools/tests/sniper.mjs  # 测试脚本
tools/mac.sh blender -b --version
tools/mac.sh sync                         # 只同步
tools/mac.sh prune                        # 删掉本机已经没有的 worktree 在 Mac 上的目录
SYNC_FULL=1 tools/mac.sh sync             # 不信本机的同步记录，逐个比对一遍（见下面"一条 SSH 做完"）
tools/mac.sh doctor                       # 体检（下面"体检"）
tools/mac.sh link install | status        # 开发机常驻到 Mac 的 SSH 连接（换开发机、改了 tools/macmini/link.sh 后装一次，#192、#199）
tools/mac.sh oss-key status               # OSS 密钥（下面"OSS 密钥"）
```

- 每个 worktree 在 Mac 上一个目录（`~/direct-strike/<worktree 名>`），和 astra 一样；新 worktree 第一次用时从已有的目录复制一份当基准（连 node_modules），只传不一样的文件，约 2 秒（下面"一条 SSH 做完"）。
  `package-lock.json` 变了才重装 node_modules（约 6 秒，node、Blender、浏览器装过的跳过）。
- 机器：Apple M4（10 核 CPU / 10 核 GPU，Metal 4），16 GB 内存，macOS 26。无头 Chromium 的 WebGL 渲染器是 `ANGLE Metal Renderer: Apple M4`。
- **实测对比**（`verify`，1280x720）：开发机 SwiftShader 启动 13 秒、0.3 ~ 0.7 帧、整个 verify 2 分半；Mac 启动 1.2 秒、54 ~ 60 帧、半分钟。
  `asset-cache` 测试 27 秒。Mac 上的帧率是这台 M4 的数字，用来比较改动前后，不代表玩家的电脑。
- Blender 能用 Metal GPU（`Apple M4 (GPU - 10 cores)`），Cycles 渲染预览图可以选 METAL。
- `tools/lib/game-page.mjs` 的 `GL_ARGS` 按平台选 WebGL 参数：macOS 用 `--use-angle=metal`，开发机用 SwiftShader，ARM Linux（astra）用 Mesa llvmpipe。自己起 Chromium 的测试也用它。
- 装了什么：node、Playwright Chromium（`tools/node_modules` 和 `~/Library/Caches/ms-playwright`）、Blender（`~/Applications/Blender-5.2.3.app`，`~/.local/bin/blender`）。
  全部在 `super-agent` 自己的目录，不用 sudo，不用机器上的 Homebrew 和 `/usr/local/bin/node`：那是出租方账号装的。
- Cycles METAL 渲染一个地图场景约 96 秒。出租方账号基本闲着，留给我们约 12 GB 内存。
  帧率只在同一台机器上比改动前后，测之前看一眼负载（`uptime`），高了就等一会。
- **看内存用 `memory_pressure` 和 `vm_stat`，不要把 `ps` 的 RSS 加起来**：共享的系统框架内存会被重复计算，Mac mini 上把出租方账号算成 7.3 GB，实际所有用户在用的只有约 3 GB。
  出租方账号的那些都是系统常驻进程（Spotlight、Tailscale、输入法等），我们的账号在 admin 组但 sudo 要密码，也不去关它们：能省的不到 1 GB。
- **只同步 git 管的文件**（`git ls-files -co --exclude-standard`，含没提交的改动）。`refer/`、本地母版这些 gitignore 掉的不上传，
  要用 Blender 处理这些母版的活还是在开发机上做。Mac 上不放部署密钥和 GitHub 令牌：是合租的机器，有别人的账号。

坑：

- **SSH 跨境慢**：开发机 → Mac 走 Tailscale，以前走旧金山中转一来一回约 450 ms（现在走哪条看体检的"Tailscale 路线"），带宽只有几十 KB/s（下面"Tailscale 中转"），新建一次 SSH 连接要 4 ~ 10 秒。
  所以文件走 OSS（下面），命令走一条常驻的 SSH 连接，一次 `mac.sh` 尽量只用一条 SSH（下面"一条 SSH 做完"）。
  mosh 帮不上：它是给人开交互终端用的，不能跑脚本、走管道，而且也要先 SSH 握手。直连没打通（Mac 那边的 NAT 难打洞），也不打算在 GCP 防火墙上开口子去试（#192）。
  在 Mac 上直连 GitHub 约 20 KB/s，所以不在 Mac 上 `git clone`。下载 node / Blender / Chromium 走国内镜像（npmmirror、阿里云），
  校验值仍然从官方取，见 `tools/macmini/setup.sh` 开头。
- **Mac 和 astra 上没有 ImageMagick**：`verify.mjs` 的缩略图用 sharp（tools 的依赖）做，三台机器都能用（#158）。别的工具脚本如果调 `magick`，在执行机上会失败，改用 sharp。
- **`blender` 是启动脚本，不是软链接。** Blender 按自己的路径找 App 包里的 Python，软链接启动会报 `No module named 'encodings'`。
- **rsync 要加 `--protocol=29`。** macOS 自带的是 openrsync，和开发机的 rsync 3.x 用默认协议握手会卡死不动。
- 两个 rsync 同时往 Mac 传，有一个会被断掉；`remote.sh` 里 rsync 单独一把 `flock` 锁，任务可以并行，rsync 还是一次一个（#158、#253）。
- **同步按内容比较**（md5 清单；老办法 `rsync -c`）：各 worktree 签出文件的修改时间不一样，按大小和时间比会把没改的文件也当成改过的整个重传（#176）。
- **中文文件名**：`git ls-files` 默认把中文路径加引号转义，rsync 认不出来报 `link_stat … failed`；`remote.sh` 用 `-z` / `--from0` 传文件列表（#158）。

### 常驻连接（#192、#199）

开发机上的 systemd 用户服务 `ds-ssh-macmini`（`tools/mac.sh link install` 装，脚本是 `tools/macmini/link.sh`）一直挂着一条到 Mac 的 SSH 主连接，`remote.sh` 的 ssh / rsync 都走它（同一个 `ControlPath`），用的时候不用再握手。
服务跑的是 `link.sh run`（装的时候复制到 `~/.local/share/direct-strike/mac-link.sh` 的一份，所以**改了脚本要重跑 `install`**）：起 ssh，再看护它。一退出 2 秒后重启，不限次数（`StartLimitIntervalSec=0`）；开发机开了 linger，不登录、重启后也会起来。

两种检查，管的事不一样：

| | 查什么 | 怎么查 | 不通时 |
|---|---|---|---|
| 心跳（ssh 的 `ServerAlive`） | 到 Mac 通不通 | 走网络，10 秒一次 | 3 次没回（约 30 秒）ssh 退出，服务重启 |
| 看护（`run` 里的循环，#199） | 有没有主连接可以复用 | 不走网络，每 10 秒 `ssh -O check` 问本地套接字 | 服务退出重启 |

只靠心跳不够（#199）：服务重连时正好有 `remote.sh` 在跑，两条 ssh 都想当主连接，握手慢的那条发现套接字已经被对方建了，
就退成不带复用的普通连接（日志里 `ControlSocket … already exists, disabling multiplexing`）。它通着、心跳正常、服务显示 active，但谁也复用不了；
对方那条空闲 5 分钟退出后就没有主连接了，出过一次 14 小时没人发现。现在这种情况下看护会让服务退出重来。

实测：强杀主连接后约 7 秒恢复（2 秒等待加一次握手）；删掉套接字后十几秒内恢复（最多等一个看护间隔，再加重启和握手）。
服务没在跑时 `remote.sh` 自己临时建连接（空闲 5 分钟断开），只是第一条命令要多等一次握手。
查看：`tools/mac.sh link status`，或者体检（上面）；日志：`journalctl --user -u ds-ssh-macmini`。测试：`node tools/tests/mac-link.mjs`（要真连 Mac，不进全跑，改这个脚本时手动跑；用临时的套接字，不碰正在跑的服务）。

**这台开发机上别的项目也能用这条连接**：`~/.ssh/config` 的 `Host macmini` 段指到同一个套接字，任何目录下的 `ssh macmini`、`rsync`、`scp` 都自动复用，不用改各自的脚本。
这段配置在仓库外面，换开发机时要自己加：

```
Host macmini
    ControlMaster auto
    ControlPath /run/user/%i/ds-ssh-%C
    ControlPersist 300
    ServerAliveInterval 10
    ServerAliveCountMax 3
```

不用再做连接池：一条 SSH 连接上本来就能同时开多个会话（sshd 默认 10 个），瓶颈是跨境带宽，多开几条连接不会更快。
别的项目往 Mac 传文件时注意，两个 rsync 同时传有一个会被断掉（上面的坑），`remote.sh` 的 flock 只管本项目。

### 一条 SSH 做完（#192）

跨境一来一回约 0.5 秒，以前一次 `mac.sh` 有十几个来回（`rsync -c` 比对 6 ~ 7 秒、建目录、检查 node_modules、执行、取回前再比对 3 秒），有了常驻连接空跑还要 10 ~ 14 秒。
现在 `remote.sh` 在开发机把能算的先算好，一条 SSH 把"要更新的文件 + 检查 + 命令 + 回传产物"一起送过去，空跑 1 ~ 3 秒：

1. 开发机给 git 管的文件算 md5 清单，和上次同步过去的清单（`~/.local/state/direct-strike/sync/<机器>-<worktree>`）比出改了哪些，连同新清单打成 tar；
   新 worktree 没有上次的清单：从记过的 worktree 里挑文件相同最多的当**基准**，执行机先用 APFS 克隆（`cp -c`，瞬间完成、不占额外空间）复制它的目录，再按基准的清单比，只传不一样的；
   解包后把基准清单里有、新清单里没有的文件删掉（别的分支的文件、本机删掉的文件），不然别的分支的测试会留在目录里被全跑跑到（#222）；
2. 执行机先核对自己的 `.ds-manifest` 和开发机记的上次清单一致，不一致（那边被动过、prune 过、本机记录没了）就不执行，开发机退回 `rsync -c` 逐个比对，再重来一次；
3. tar 小的直接从 SSH 的 stdin 送，超过 256 KB 走 OSS（下面）；
4. 解包 → `package-lock.json` 和装依赖时记下的（`node_modules/.ds-lock`）不一样才重装 → 跑命令 → 把这次在 `tools/out/` 里**新写的**文件打包，用预签名链接传 OSS，开发机再取回（astra 不走 OSS，跑完用 rsync 取回）。

坑：
- 执行机上的命令的 stdin 是 `/dev/null`（SSH 的 stdin 用来送 tar），不能交互。
- 执行机上的命令要是改了 git 管的文件，开发机不知道，下次不会重传它：用 `SYNC_FULL=1 tools/mac.sh sync` 逐个比对一遍。
- 只取回这次新写的文件；以前没取回来的不会补（以前是整个 `tools/out/` 比对）。
- `tools/mac.sh prune` 删执行机上的目录时，也删本机对应的清单记录，删掉的目录不会再被挑成基准。

实测（#192，开发机常驻连接、走旧金山中转）：

| | 改前 | 改后 |
|---|---|---|
| 空跑 `tools/mac.sh true` | 10 ~ 14 秒 | 约 1 秒 |
| 改一个文件再跑 | 十几秒 | 1 ~ 2 秒 |
| 新 worktree 第一次跑 | 约 44 秒 | 约 2 秒（从基准复制）；没有基准时整份经 OSS 上传 43 MB + 装依赖约 6 秒 |
| verify（连同步、取回截图） | 约 25 秒 | 约 13 秒 |

## OSS 中转（开发机 ↔ Mac mini 的文件，#176）

开发机（新加坡）到 Mac（上海）的跨境线路很窄，走 Tailscale 只有几十 KB/s，换哪种中转都一样（下面"Tailscale 中转"）。
所以文件改走阿里云 OSS：上海的桶 `direct-strike`（私有），开了**传输加速**，开发机经加速地址走阿里云自己的跨境线路，Mac 从上海的普通地址直接收发。
`tools/remote.sh` 在 Mac 上自动用，不用手动操作：

1. 开发机比出要传的文件（上面"一条 SSH 做完"）；
2. 不到 256 KB（`OSS_MIN`）直接塞进 SSH；超过就打成 tar，经加速地址传到 `tmp/`，签一条几分钟有效的下载链接，让 Mac `curl` 下来解开，用完删掉；
3. 取回 `tools/out/` 反过来：开发机签一条上传链接一起交给 Mac，Mac 跑完打包 `curl -T` 传上来，开发机经加速地址取回（没有新文件就不传）。

**实测**（#176，20 MB 随机文件，两端 MD5 一致）：开发机 → OSS 不加速 205 秒、加速 0.6 秒；OSS → Mac 0.45 秒；Mac → OSS 1.8 秒；OSS → 开发机 0.8 秒。
首次同步一个 worktree（263 个文件、42 MB）15 秒；没改动时同步不到 1 秒（#192）。以前走 Tailscale 约 33 KB/s，首次同步要十几分钟。

- **密钥只在开发机，Mac 上没有。** `tools/macmini/oss.mjs` 用 RAM 子账号的 AccessKey 签 V4 预签名链接，一条链接只能对一个对象做一种操作（GET / PUT / DELETE），10 分钟过期；
  Mac 是合租的机器，出租方有管理员账号，所以那边只拿链接、用系统自带的 `curl`，不装阿里云工具。
- 密钥放在哪、丢了怎么办：下面"OSS 密钥"。没有密钥时 `remote.sh` 提示一声，退回 rsync 直传（能用，就是慢）。
- RAM 子账号的权限只给这个桶 `tmp/*` 的读写删（`oss:PutObject`、`GetObject`、`DeleteObject`、`AbortMultipartUpload`、`ListParts`）和桶的 `ListObjects`、`GetBucketInfo`。
  **不要加限制来源 IP 的条件**：Mac 用预签名链接访问时也按这个子账号的权限检查，限了开发机的 IP，Mac 就会被拒。
- 桶的生命周期规则：`tmp/` 前缀 1 天后删除，清掉中途失败漏删的包。
- 费用：按量，日常一次几 MB，传输加速、外网流出、存储加起来每月几块钱。
- **加速地址只给开发机用**：开发机直连上海的普通地址和走 Tailscale 一样慢（20 MB 要 205 秒）；Mac 在国内，用普通地址最快，也不收加速费。
  一条签名链接只对签它时指定的地址有效，所以 `oss.mjs` 带 `accel` 参数签加速地址、不带签上海地址。

### OSS 密钥（#233）

密钥是 RAM 子账号（`ds-transfer`）的 AccessKey，**只放开发机本机，不进仓库、不放 Mac**，存两份：

| | 路径 | 作用 |
|---|---|---|
| 主文件 | `~/.config/direct-strike/oss.ini` | `oss.mjs` 先读它 |
| 本机备份 | `~/.local/share/direct-strike/oss.ini` | 主文件丢了、被改坏时 `oss.mjs` 自动用它，`restore` 一条命令补回主文件 |
| 旧位置 | `~/.ossutilconfig` 的 `[profile direct-strike]` | 只在上面两份都没有时用，兼容 |

格式都是 `[profile direct-strike]` 段里写 `accessKeyId`、`accessKeySecret`、`region=cn-shanghai`，权限 600。手动看桶：`ossutil -c ~/.config/direct-strike/oss.ini --profile direct-strike ls oss://direct-strike/tmp/`。

```bash
tools/mac.sh oss-key status     # 两份在不在、是不是同一把、权限，再真传一个小文件验证；主文件能用而没有备份时自动存一份
tools/mac.sh oss-key restore    # 主文件丢了或对不上：先验证备份能用，再用它覆盖主文件
! tools/mac.sh oss-key set      # 换新密钥（阿里云那边重置、轮换了）：负责人在 Claude Code 里输这一行，交互输入，验证通过才写进两份
tools/mac.sh oss-key backup     # 手动改过主文件、验证能用后，更新备份
```

验证失败时会说是哪种：`InvalidAccessKeyId`（AccessKey 被删了或停用了）、`SignatureDoesNotMatch`（Secret 不对，被重置了）、`AccessDenied`（子账号的授权被改了，对照上面的权限清单）、网络不通。
前两种本机的备份救不回来，要负责人在阿里云 RAM 控制台给 `ds-transfer` 新建一对 AccessKey，再 `oss-key set`；新密钥不要贴在会话里，用 `set` 交互输入。

**为什么不再只放 `~/.ossutilconfig`**（#233）：开发机上有一个别的项目的每日备份任务（`kb-backup-titan`，凌晨 1 点），以前会用 rsync 从另一台机器拉一份旧的 `~/.ossutilconfig` 盖掉本机的，
密钥每次补上第二天就没了，表现为 `mac.sh` 总是提示"没有 OSS 密钥"、大文件退回慢速直传。负责人定了那个备份不再拉任何 OSS 配置（已改）；
这边也换成项目自己的文件，再加一份备份，以后别的程序动 `~/.ossutilconfig` 也影响不到。查这类"文件莫名其妙变回旧版"的问题：`stat` 看创建时间（Birth）和修改时间，创建时间是新的、修改时间是旧的，就是被别处拷过来覆盖了，再对一下 `systemctl --user list-timers` 和 crontab 的时间。

## Tailscale 中转（开发机 ↔ Mac mini，#159）

开发机（新加坡）和 Mac（上海）打不通直连：Mac 那边的 NAT 每连一个新地址换一个端口（`tailscale netcheck` 里 `MappingVariesByDestIP: true`），
只能走 Tailscale 官方的 DERP 中转。Mac 测出来离它最近的官方中转是**旧金山**，所以流量绕美国一圈，延迟 400 ~ 800 ms，实测约 9 KB/s。

在开发机上开了 Tailscale 的 **Peer Relay**（自建中转，开发机有公网 IP）：`sudo tailscale set --relay-server-port=40000`（UDP 40000）。要生效还要两步，都在负责人那边：
1. GCP 防火墙放行入站 UDP 40000 到开发机；
2. tailnet 策略（Tailscale 管理后台 → Access controls）加一条授权，`dst` 是开发机：
   `{"src": ["autogroup:member"], "dst": ["<开发机的 tailscale IP>"], "app": {"tailscale.com/cap/relay": []}}`（放在 `"grants"` 里）。

验证：`tailscale status` 里 Mac 那一行从 `relay "sfo"` 变成 `peer-relay …`，`tailscale ping` 显示走 peer relay。
体检的"Tailscale 路线"显示现在实际走哪条（直连、自建中转还是官方中转），路线会随两边网络变，以体检为准。
#233 时已经打通直连：`tailscale status --json` 里 Mac 的 `CurAddr` 是它的公网地址加端口 41641，`tailscale ping` 77 ~ 182 ms（以前绕旧金山 400 ~ 800 ms）。
直连不是一个开关：Tailscale 每次都会自动先试打洞直连，打不通才退到中转（官方 DERP，或开发机上的自建中转 peer relay）。以前 Mac 那边的 NAT 难打洞（`MappingVariesByDestIP: true`，现在仍是），开发机这边是好打洞的（`false`，GCP 公网地址），这次打通了，但我们没改任何设置，说不准哪天又退回中转。
直连只在 tailnet 里，开发机没有对公网开端口。**直连改善的只是延迟，带宽没变**：经 SSH 直接传 1 MB 用了 50 秒（约 21 KB/s），瓶颈是上海的出境带宽，所以命令仍走 SSH、文件仍走 OSS。
它解决的是绕路；上海出境本身的带宽限制解决不了（开了以后直连约 33 KB/s），所以文件改走上面的 OSS，Tailscale 只走 SSH 的命令和输出。关掉：`sudo tailscale set --relay-server-port=""`。
