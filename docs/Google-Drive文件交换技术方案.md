# 用 Google Drive 给开发机（和 AI 助手）交换文件

> 这是给其他项目参考的通用方案（不含本项目的账号、域名、文件夹 ID）。本项目自己的配置和命令以 `tools.md` 的"云盘"为准（#135）。

一句话：在自己的 Google Drive 里建一个项目文件夹，开发机用 rclone 以**你本人的 OAuth 授权**读写这个文件夹。
你在电脑 / 手机上往里拖文件，开发机这边一条命令取走；开发机产出的东西也传回来，你在 Drive 网页里直接看、评论、转给别人。

我们用了几个月，大文件（模型原始文件、录屏、素材库，近 1 GB）都走它，不进 git。实测上传约 24 MB/s，下载约 41 MB/s。

---

## 为什么不用服务账号

服务账号看起来省事（一个 JSON 密钥，不用人点授权），但在**个人 Google 账号**（Gmail + Google One 扩容）上有几个硬伤：

1. **服务账号没有自己的存储空间。** 你把文件夹共享给服务账号后，它**往里传的新文件归它自己所有**，占的是它的配额——而它的配额是 0，
   上传直接报 `storageQuotaExceeded` / "Service Accounts do not have storage quota"。你买的 Drive 空间它用不上。
2. 绕开这个问题的两条路——共享云端硬盘（Shared Drive）、全网域委派（domain-wide delegation）——**都要 Google Workspace**，个人账号没有。
3. 就算能传，文件所有者也是服务账号，你自己删改、转移所有权都别扭。

用 OAuth（rclone 以你的身份登录）：文件归你，空间用你买的，Drive 网页里看到的和开发机看到的完全一样。代价只是**首次授权要人点一次**，之后令牌自动续期。

---

## 一次性配置（约 20 分钟）

### 1. 建 Google Cloud 项目和 OAuth 客户端

1. 打开 https://console.cloud.google.com ，新建项目。**选"无组织"**：挂在组织下的项目会受组织策略限制（我们踩过坑）。
2. "API 和服务" → 启用 **Google Drive API**。
3. "Google Auth Platform"（旧版叫"OAuth 同意屏幕"）：
   - 目标对象选**外部**；
   - **先完善"品牌"信息，再发布**：填应用名、用户支持邮箱、首页网址、隐私权政策网址、开发者联系邮箱（网址填你自己的网站就行，徽标不用传，传了反而要审核）。品牌信息不全时"发布应用"会被拦下、发布不了；
   - 品牌填好后再点 **"发布应用"，改成正式版（In production）。** 不发布、停在"测试"状态的话，**授权 7 天就失效**，每周都得重新授权。
4. "客户端" → 新建，类型选**桌面应用**。**"将此客户端用于 AI 赋能的智能体"不要勾选**。下载客户端密钥 JSON，只放开发机（`chmod 600`），**不进 git**。

> 不要用 rclone 自带的公共 client_id：全世界共用配额，经常限流，rclone 自己也提示要停用。

### 2. 在 Drive 里建项目文件夹，记下 ID

网页里新建一个文件夹（比如"我的项目"），打开它，地址栏 `https://drive.google.com/drive/folders/<这一串就是文件夹 ID>`。

### 3. 开发机上装 rclone、授权

```bash
sudo -v ; curl https://rclone.org/install.sh | sudo bash     # 或者包管理器装
```

**开发机有浏览器**：直接 `rclone config` 按提示走即可（第 4 步的参数照填）。

**开发机没有浏览器（云服务器、SSH 进去的）**，两个办法任选：

- 办法 A（简单）：在自己有浏览器的电脑上也装个 rclone，运行
  `rclone authorize drive <client_id> <client_secret>`，浏览器里授权，终端会打印一段令牌 JSON，复制到开发机用。
- 办法 B（只有开发机装 rclone）：开发机上后台跑
  `rclone authorize drive <client_id> <client_secret> --auth-no-open-browser`，它在开发机 `127.0.0.1:53682` 起一个本地监听，并打印一个
  `http://127.0.0.1:53682/auth?state=…` 的地址。在开发机上 `curl -s -o /dev/null -w '%{redirect_url}' '<这个地址>'` 拿到真正的 Google 授权网址，
  在自己电脑的浏览器里打开、授权。授权完浏览器会跳到 `http://127.0.0.1:53682/?state=…&code=…`，**打不开是正常的**——把地址栏整个复制，
  回开发机 `curl '<这个地址>'`，rclone 就收到了，终端打印令牌 JSON。

授权页如果提示"Google 尚未验证此应用"，点"高级 → 继续"即可（自己的应用、自己用，不用走 Google 审核）。

### 4. 建 rclone 远端，锁在一个文件夹里

```bash
rclone config create mydrive drive \
  client_id=<client_id> client_secret=<client_secret> \
  scope=drive \
  root_folder_id=<项目文件夹 ID> \
  token='<令牌 JSON>' --non-interactive

rclone lsd mydrive:      # 能列出项目文件夹里的东西就成了
```

- `scope=drive` 是整个 Drive 的权限——Google 不支持"只授权一个文件夹"（`drive.file` 只能看到 rclone 自己建的文件，你在网页里放进去的它看不到）。
- 真正把范围限定在一个文件夹的是 **`root_folder_id`**：对 rclone 来说 `mydrive:` 的根就是这个文件夹，碰不到外面。
- 随时可以在 Google 账号"安全性 → 第三方应用"里撤销授权。

---

## 文件夹怎么分（我们的约定，按需改）

| 目录 | 放什么 | 谁写 |
|---|---|---|
| `inbox/` | 我给开发机的：下载的模型、录屏、素材包 | 我（网页 / 桌面版拖进去） |
| `outbox/` | 开发机给我一个人看的：截图、预览图、报告 | 开发机 |
| `share/<名字>/` | 给朋友看的：预览图、转台视频、模型文件。**我说要分享才放** | 开发机 |
| `assets-raw/` | 资产的原始大文件（不进 git），路径和仓库里的源目录一一对应 | 开发机 |
| `refer/` | 参考图、草图 | 我放，开发机同步副本 |

几条规矩：密钥、令牌、服务器密码、用户数据**不放云盘**；仓库是公开的话，文件夹链接和 ID 不写进仓库。

## 包一个小脚本

别让人（或 AI）每次手敲 rclone，包成几个子命令，比如：

```bash
#!/usr/bin/env bash
set -euo pipefail
R=mydrive
case "${1:-}" in
  inbox)  if [ -z "${2:-}" ]; then rclone lsl "$R:inbox"; else rclone copy "$R:inbox" "$2" -v; fi ;;
  outbox) shift; for f in "$@"; do rclone copy "$f" "$R:outbox" -v; done ;;
  share)  name=$2; shift 2; for f in "$@"; do rclone copy "$f" "$R:share/$name" -v; done ;;
  pull)   rclone copy "$R:assets-raw" assets-src --exclude '.DS_Store' --transfers 8 -v ;;
  push)   rclone copy assets-src "$R:assets-raw" --filter '+ **/raw/**' --filter '- **' --transfers 8 -v
          rclone md5sum "$R:assets-raw" | LC_ALL=C sort -k2 > assets-src/raw.md5 ;;   # 清单进 git
  *) echo "用法：drive.sh inbox [目录] | outbox 文件… | share 名字 文件… | pull | push" ;;
esac
```

原始大文件的做法：文件本身放云盘，仓库里只提交一份 **md5 清单**。换机器 / 新 worktree 时 `pull` 取回，对一下清单就知道缺什么、哪个被改过。

然后在给 AI 助手的项目说明里（CLAUDE.md 之类）写一句"大文件走 `tools/drive.sh`，规则见某某文档"，它就会自己用。

## 小技巧

- **Drive 网页看不了 .glb**（只能下载）。给朋友看模型时先渲染几张角度图和一段转台 mp4 一起放进去，图和视频 Drive 能直接预览、能在上面评论。
- Drive 上的评论 rclone 读不到，需要的话自己汇总贴给 AI。
- 用 **Google Drive 桌面版**把文件夹同步到本地，往 `inbox/` 放东西就跟拖进本地文件夹一样。

## 踩过的坑

- **Drive 允许同名文件夹**，按名字找可能找错。配置里一律用文件夹 ID。
- rclone 路径里写 `mydrive:foo/.` 会真的建出一个叫"."的文件夹（网页上显示成全角"．"），路径别拼 `/.`。
- 同时用 `--include` 和 `--exclude` 时 rclone 不保证先后，要精确控制就用有序的 `--filter '+ …' --filter '- …'`（第一条命中的算数）。
- macOS 拷过来的 `._*`、`.DS_Store` 记得排除。
- 品牌信息没填全就点"发布应用"→ 发布不了。先回"品牌"页把应用名、支持邮箱、首页和隐私权政策网址、开发者联系邮箱补齐，再发布。
- 同意屏幕忘了"发布应用"→ 一周后令牌失效，表现是 rclone 突然报 `invalid_grant`。发布之后重新授权一次即可。
