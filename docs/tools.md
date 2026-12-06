# 本地工具链

开发工具都在 `tools/`，不会发布到线上。Claude Code 里用下面的斜杠命令调用（就是 `.claude/skills/<名字>/SKILL.md`），也可以直接在终端运行脚本。

## 斜杠命令速查

命令后面的参数可以不写，也可以用中文说要做什么。不打斜杠、直接说"部署""验证一下"，Claude 也会按意思选对应的命令。

| 命令 | 做什么 | 例子 |
|---|---|---|
| `/issue <编号>` | 做指定的 issue，跟到 PR 待验收 | `/issue 51` |
| `/deploy [编号] [推送]` | 提交 → PR 合并进 main → 部署 → tag 和 Release（`tools/ship.sh`）；加"推送"只推不部署 | `/deploy`、`/deploy 51`、`/deploy 推送` |
| `/rollback [vX.Y]` | 把线上退回某个版本；不带版本号就列出版本让你选。线上排查也用它（`deploy.sh`） | `/rollback v0.50` |
| `/verify [模式] [线上] [尺寸] [astra\|本机]` | 启动游戏查报错、截图（默认在 Mac mini 上跑） | `/verify`、`/verify duel,waves`、`/verify 线上`、`/verify astra` |
| `/map [上传编号 \| 文件 \| 改动]` | 检查或修改地图，出俯视图 | `/map`、`/map 3f2a`、`/map C4 往北挪两格` |
| `/glb <文件> [做什么]` | 查看、压缩模型，挂道具 | `/glb assets/models/gun/m4.glb 压缩` |
| `/img <图片> [做什么]` | 压缩、转 WebP、缩放、裁切 | `/img logo.png 转 webp` |
| `/rig <模型> [做什么]` | Blender 处理骨骼和动画 | `/rig soldier 加 Jump 动画` |
| `/analyze [编号 \| 列表] [时刻] [哪里不对]` | 分析开发者模式录下的真机数据和画面，说清楚卡在哪、哪里闪 | `/analyze`、`/analyze c894f9 12.5 换弹手闪一下` |
| `/tripo <参考图 \| 描述>` | AI 生成 3D 底模（先报价，同意了才花积分） | `/tripo refer/guns/ak.png` |

命名的坑（#127）：项目命令不要跟 Claude Code 自带的命令重名，重名时启动会报警告。所以提交部署一条龙叫 `/deploy` 不叫 `/ship`
（自带的 `/ship` 只建 PR、盯 CI，不合并也不部署）。加新命令时在 `.claude/skills/<名字>/SKILL.md` 里写 `name`、`description`（Claude 靠它判断什么时候自动用）
和 `argument-hint`，正文里用 `$ARGUMENTS` 接参数，再补进上面这张表。

## 算力资源一览（#125、#130）

| 资源 | 在哪 | 主要干什么 | 怎么用 | 花费 |
|---|---|---|---|---|
| 开发机 | GCP 新加坡，4 核 12G，无 GPU | 写代码、跑 Blender 脚本、部署、GitHub | 直接用 | 固定 |
| Mac mini | 租的 Apple M4，上海，`ssh macmini` | **日常的 verify、测试、截图**，帧率对比、真 GPU 下的画面、Blender Metal 渲染 | `tools/mac.sh …`（下面"Mac mini"） | 月租 |
| 阿里云 OSS | 上海的桶 `direct-strike`，开了传输加速 | 开发机 ↔ Mac 的文件中转（`tools/remote.sh` 自动用） | 下面"OSS 中转" | 按量，每月几块钱 |
| astra | 负责人的新加坡机器，4 核 ARM 24G，无 GPU | 后备执行机：Mac 连不上、或要 Linux 环境时跑 verify 和测试（帧率不可信）；开发机内存不够时跑不需要烘焙的 Blender（3.3，无 Cycles） | `tools/astra.sh …`（下面"astra"） | 负责人已有 |
| Colab GPU | Google 机房，NVIDIA T4 / L4 | 图生模型（TripoSG，替代一部分 Tripo）、贴图、Cycles 渲染 | `tools/colab/triposg.sh`、`colab --auth=adc …`（下面"Colab GPU"） | AI Pro 每月 200 单元，T4 每小时 1.24；生成一个模型约 0.03 单元 |
| Tripo | 云服务 | AI 生成底模，开源模型效果不够时用 | `/tripo`，先报价 | 积分，按次 |
| 云盘 | 负责人的 Google Drive 5 TB，一个项目文件夹 | 大文件中转、原始文件备份、分享给朋友看 | `tools/drive.sh …`（下面"云盘"） | 负责人的订阅 |
| 开发者模式 | 负责人自己的电脑 | 玩家真机的帧率、手感、画面 | 游戏里录、上传，`/analyze` | — |

## 安装

```bash
tools/setup.sh
```

可重复执行。Blender 和 oxipng 装在 `~/.local`，下载时校验 SHA256。

| 工具 | 版本 | 用途 |
|---|---|---|
| Playwright + Chromium | 1.64.1 | 无头运行游戏、截图、读状态 |
| gltf-transform | 4.5.1 | glb 优化和编辑，也可以直接用 `npx gltf-transform` |
| Blender | 5.2.3 LTS | 动画重定向、骨骼处理、减面、建硬表面道具 |
| pngquant / oxipng / cwebp / ImageMagick / rsvg-convert | 系统版本（oxipng 10.2.1） | 图片处理 |
| GitHub CLI（`gh`） | 系统版本 | 开 issue、建和合并 PR、建 Release（`ship.sh` 要用）。不在 `setup.sh` 里，开发机上登录的是机器账号 primorigin（见下面"GitHub 账号"） |

| Colab CLI（`colab`） | 0.8.0 | 从开发机开 Colab GPU 会话、跑脚本、拿回结果（#130），`setup.sh` 用 uv 安装；要登录，见下面"Colab GPU" |
| Tripo CLI（`tripo`） | 0.11.2 | AI 从图片 / 文字生成 3D 底模（#72），`setup.sh` 用 npm 全局安装；要登录，见下面"Tripo" |

## 生成参考图（codex，#173）

给 Tripo / TripoSG 用的参考图由 Claude 写提示词生成：**优先本机的 `codex`，其次 `agy`**（Antigravity CLI，负责人的 Pro 会员）。
`codex` 生成（它自带生图工具，图存在 `~/.codex/generated_images/`，提示词里写好保存路径它会自己拷过去）。
先出一张侧视图当基准，确认了再把它当参考图出其他视角，这样各视角是同一辆车：

```bash
# -i 可以带多张图（逗号分隔）；它会吞掉后面的参数，所以提示词从 stdin 传
codex exec --skip-git-repo-check -C <工作目录> --sandbox workspace-write \
  -i base-left.png,ref.jpeg - < prompt.txt
```

- 提示词写死：正交视角、整车入画居中；**平、匀的阴天柔光，没有方向光、高光和投影，顶面和侧面一样亮**；纯浅灰背景（#C8C8C8），不要地面和文字。
  参考图里的光照会被 Tripo 画进颜色贴图，进游戏发白（#169）。出完量一下顶面和侧面的亮度（`magick 图 -crop … -colorspace Gray -format %[fx:mean] info:`），顶面不该比侧面亮太多。
- 一次出一张一分钟左右，几张可以并行跑。
- 常见毛病：俯视图轮子数、编号位置容易画错；Tripo 多视角只用前、左、后、右四张，俯视图只当参考。
- **`agy` 只能少量出图**：它的生图子代理（image-generator）的图像模型额度很少，出 4 张左右就 429，要等约 5 小时才恢复。对话模型（neon、hydrogen 等）不受影响，额度跟用哪个对话模型无关。
  另外 `agy -p` 的主代理一结束，没跑完的子代理也会被停掉。按条款只用官方命令（headless 调用可以），不拿它的令牌在外面用。
- **每次生图都存档**（负责人要求，#173）：提示词原样存进资产目录的 `ref/gen/`（只把绝对路径改成文件名），
  同目录 `README.md` 记一张表：哪一步、哪个工具和模型、哪个提示词、输入了哪些图、出了哪些原图、选了哪张用在哪。
  所有原图（包括没选上的、试生成的）放 `raw/ref-gen/<工具>/`，`tools/drive.sh push` 进云盘；用上的处理后放 `ref/`。例子：`assets-src/maps/yard/props/military-truck/ref/gen/`。
  codex 的原图在 `~/.codex/generated_images/<会话>/`，一次会话出了几张就都在那里，按 md5 对出用的是哪张。
- **`codex` 的合规要点**（查过 OpenAI 的 Codex 文档、Terms of Use、Usage Policies，#173）：
  - `codex exec` 是官方给脚本和流水线用的非交互入口，默认沿用 CLI 已登录的账号。我们在开发机上用负责人的 ChatGPT 账号偶尔出几张图，是正常用法。
  - 文档"推荐"自动化用 API key，不是硬性要求；明确不建议的是在 CI/CD 服务器上用 ChatGPT 账号登录，尤其是公开仓库的 CI。不要把 codex 放进 GitHub Actions 之类。
  - 内置生图用 `gpt-image-2`，算 Codex 的用量（比普通对话快 3～5 倍）。要批量大量出图就设 `OPENAI_API_KEY` 按 API 计费，不在 ChatGPT 账号上硬跑。
  - 生成的图归使用者（条款 "you own the Output"），不用署名 OpenAI，可以用在游戏里。
  - 条款禁止：绕过速率限制、把账号给别人用、用输出训练和 OpenAI 竞争的模型、把 AI 生成说成人画的、侵犯别人的知识产权。
    所以提示词要求原创设计，不指定品牌、型号外观或别人的作品，也不拿别的游戏截图当输入（和 Tripo 的规矩一样）。

## Tripo

用来生成模型底模，流程和规约见 `art-sources.md` 的"用 Tripo 生成底模"，Claude 的操作步骤见 `/tripo` skill（#72）。

- 安装：`npm install -g tripo-cli`（官方仓库 [vast-enterprise/Tripo-API-CLI](https://github.com/vast-enterprise/Tripo-API-CLI)），装在 nvm 的 node 下。
  nvm 换了默认 node 版本后 `tripo` 会找不到（装在旧版本的 `bin/` 里），用 `ls ~/.nvm/versions/node/*/bin/tripo` 找到它，或在新版本下重装。
- 登录（负责人做，key 不经过聊天）：在 Claude Code 里输入 `! tripo login --region ov`，浏览器授权后 key 自动存到 `~/.tripo/config.json`。
  现在登录的是负责人的**国际站**账号（`ov`，控制台 developers.tripo3d.ai）。换开发机要重新登录。
- 检查：`tripo whoami`（账号和余额）、`tripo balance`、`tripo usage`（最近花了多少）、`tripo doctor`（排查登录和网络）。
- 充值：`tripo topup` 打开充值页（负责人做）。
- 文档：`tripo docs --llm`（给 AI 看的完整规则），`tripo docs --topic commands/generate`（模型版本、参数、价格）。
- 在哪个目录跑 `tripo`，就在那里写一个 `.tripo/context.json`（记上一个任务号，`@last` 用），已 gitignore。
- **网页（Studio）选项和 API 参数的对应**（负责人在网页生成轮胎时用的组合，#219）：
  | 网页选项 | API 参数（`-p`） | 说明 |
  |---|---|---|
  | 超清几何精度 | `geometry_quality=detailed` | Ultra，+20 积分，只有 H3.1（`--model H3.1`）支持，P2 会被去掉 |
  | 纹理生成 | `texture=true` | 默认就开 |
  | 纹理质量 4K | `texture_quality=detailed` | `extreme` 是 8K、更贵；进游戏都要缩到 1K–2K，4K 够用 |
  | 去光处理 | `delight=true texture_version=v3.5` | 必开（#169） |
  | PBR | `pbr=true` | CLI 不写就是 false |
  | AI 补全 & 3D 增强 | 大概是 `enable_image_autofix=true`，或先用生图的 `3d_enhance` 模板处理参考图 | 网页没写明对应哪个，没核实 |
  超清几何面数很高，修整时照样减面；4K 贴图修整时缩小、转 WebP。
- 这个 CLI 默认会把用量统计（命令名、任务号、花了多少积分）发给 Tripo，不发提示词、图片和模型；不想发就设 `TRIPO_ANALYTICS_ENABLED=0`。

## GitHub 账号

开发机上 Claude 用机器账号 **primorigin** 操作 GitHub，负责人 lawrencehe 在网页上操作，两边在 GitHub 上分得开（#46）。

- primorigin 是仓库协作者（Write）。负责人说"给 primorigin 处理"和"给 Claude 处理"是一回事。
- `gh`：`gh auth login` 登录 primorigin（`gh auth status` 看当前账号）。
- git 推送走 SSH，用 primorigin 名下的密钥 `~/.ssh/id_ed25519_primorigin`（没设密码）。只配在本仓库，所有 worktree 共用：
  ```bash
  git config core.sshCommand "ssh -i ~/.ssh/id_ed25519_primorigin -o IdentitiesOnly=yes"
  git config user.name primorigin
  git config user.email primorigin@outlook.com
  ```
  `~/.ssh/id_ed25519` 是负责人 lawrencehe 的密钥，本仓库不用它。检查：`ssh -i ~/.ssh/id_ed25519_primorigin -o IdentitiesOnly=yes -T git@github.com` 应该回 `Hi primorigin!`。
- 换开发机：新建密钥加到 primorigin 的 SSH keys，照上面配。

## 资源目录

- `assets-src/`：未压缩的母版和加工脚本，不发布。所有加工都从这里开始。目录和 `assets/` 一一对应（#105），每个资产一个目录，资产总表在 `assets-src/README.md`；
  各资产的原始文件 `raw/` 不进 git、放云盘（`tools/drive.sh pull` 取回，下面"云盘"），能重新生成的中间母版只在本地（#136）。
- `assets/`：压缩后的结果，**整个目录都会发布到线上**，由母版生成。还没接进游戏的模型不要放这里。
- 现在有哪些资源、各在哪、怎么来的：`art-sources.md` 的"现有资源"。
- `tools/out/`：所有工具的草稿区（截图、测试结果、中间模型），已 gitignore，随时能删：`tools/clean.sh` 列出大小，`--yes` 清空。要留的不要放这里（#136）。

Blender 读不了 meshopt 压缩过的文件，所以母版不能省。Blender 地图工具要显示游戏里的道具，用 `tools/mapkit/decode-props.mjs` 把压缩过的 glb 还原（#115，`blender-maps.md`）。

开发机没有显示器，要看 Blender 的真实界面（侧栏面板）用虚拟显示器：`xvfb-run -a -s "-screen 0 1600x1000x24" blender --enable-event-simulate --python …`，
截图用 ImageMagick 的 `import -window root`（Blender 自己的截图在软件渲染下是黑的），例子见 `tools/mapkit/shot_ui.py`。

## 常用命令

```bash
node tools/verify.mjs                                 # 验证游戏
node tools/tests/<需求>.mjs                           # 某个需求的针对性测试（见 docs/testing.md）
tools/mac.sh node tools/run-tests.mjs                  # 全套回归测试 + 性能预算，在 Mac 上约 3 分钟；ship.sh 推送前自动跑（#180）
tools/ship.sh -v v0.13 -m 提交信息文件 -c 6 --tag      # 提交、建 PR 并入 main、部署、打 tag、建 Release（见 docs/workflow.md）
node tools/map-check.mjs [--map 文件]                 # 检查地图，生成俯视图（格式见 docs/maps.md）
node tools/glb.mjs info 文件.glb                       # 查看模型
node tools/glb.mjs optimize 输入.glb 输出.glb --drop TPose
node tools/glb.mjs attach 模型.glb 枪.glb 输出.glb --bone RightHand
node tools/glb-view.mjs compare 原始.glb 新.glb        # 压缩前后对比
tools/rig.sh add-anim 模型.glb 动画.fbx --name Jump -o 输出.glb
node tools/mixamo.mjs search 关键词 / get 编号 -o 动作.fbx   # Mixamo 下动作，令牌找负责人要（见"给角色加 Mixamo 动画"）
tools/img.sh png 输入.png 输出.png
blender -b --python assets-src/sound/build.py         # 重新剪音效（切点在脚本的 CLIPS 里），输出到 assets/sound/
```

详细参数见各脚本开头，或 `.claude/skills/*/SKILL.md`。输出都写到 `tools/out/`（不进 git）。

## 分析开发者模式的数据

负责人在游戏里录的真机数据上传到 `~/direct-strike-data/devlogs/<编号>/`，用法和输出见 `devmode.md`：

```bash
node tools/devlog/analyze.mjs --list     # 列出上传
node tools/devlog/analyze.mjs [编号]     # 报告 + 曲线图 + 标记前后的视频帧，输出到 tools/out/devlog/<编号>/
```

画图和拆视频帧都用 Playwright 自带的 Chromium，不用另装 ffmpeg。

## 给角色加 Mixamo 动画

**要用 Mixamo（mixamo.com）时，向负责人要登录令牌，由 Claude 搜索、下载、接进游戏**，不让负责人手动下载（#223）。
Mixamo 没有官方 API、CLI 或 MCP，`tools/mixamo.mjs` 调它网页背后的接口：

```bash
node tools/mixamo.mjs search "crouch idle"            # 编号 | 名字 | 说明
node tools/mixamo.mjs get <编号> -o 动作.fbx           # 自动 With Skin、FBX、30 帧、不减帧，能原地播放的勾 In Place
```

- 令牌：负责人在 mixamo.com 登录后，浏览器开发者工具的控制台运行 `localStorage.access_token`，把结果给 Claude；
  存进开发机的 `~/.config/mixamo/token`（`chmod 600`，不进仓库、不放 Mac mini）。约一天过期，返回 401 就再要一次。
- 下载用的是账号的默认人物 X Bot，它和我们的模型朝向相反，`rig.sh add-anim` 会自动绕竖直轴转正；
  它的肩膀、手掌静止姿态和 init_soldier 差 15°～25°（体型不同），要加 `--force`，看预览图确认（手臂在游戏里由代码掰成握枪姿势）。
- 挑动作时先多下几个候选，移植到 init_soldier 上出预览图，让负责人选。下载的 FBX 放对应资产的 `raw/`（云盘），编号记进 `build.sh` 的注释。

手动下载时选 **FBX + With Skin**。Without Skin 的文件静止姿态不对，会被工具拒绝。把 FBX 放到本机，运行：

```bash
tools/drive.sh pull models/human/init_soldier
tools/rig.sh add-anim assets-src/models/human/init_soldier/raw/init_soldier.glb 动画.fbx --name Jump -o tools/out/a.glb
node tools/glb.mjs optimize tools/out/a.glb tools/out/b.glb --drop TPose
node tools/glb-view.mjs preview tools/out/b.glb --clip Jump --time 0.3 --angle 200
cp tools/out/a.glb assets-src/models/human/init_soldier/raw/init_soldier.glb && tools/drive.sh push models/human/init_soldier
cp tools/out/b.glb assets/models/human/init_soldier.glb
node tools/verify.mjs
```

现在游戏里的 NPC 是 `ukrainian-soldier.glb`，它的动画是从 `init_soldier.glb` 移植的。给它加动画后要重跑
`assets-src/models/human/ukrainian-soldier/build.sh`（脚本里加一行 `add-anim`）。
`add-anim` 的来源也可以是另一个同骨架的 glb，用 `--clip` 选其中一段动画。

## astra（后备执行机）

负责人的一台新加坡机器（Oracle 云，4 核 ARM Neoverse-N1、24 GB，Oracle Linux 9），通过 tailscale 用 `ssh astra` 登录（#158）。
和开发机同城：延迟约 6 ms，同步约 40 MB/s。日常的 verify 和测试默认去 Mac mini（真 GPU，更快，#176）；**Mac 连不上、或者要 Linux 环境时用 astra**，开发机的 CPU 照样留给写代码。
它也没有 GPU，截图和报错可信，帧率不可信。

```bash
tools/astra.sh node tools/verify.mjs          # verify，截图拷回 tools/out/astra/verify/
tools/astra.sh node tools/tests/sniper.mjs    # 测试脚本
tools/astra.sh sync                           # 只同步
tools/astra.sh setup                          # 重装工具链；平时不用，新 worktree 第一次用时自动装
```

- 每个 worktree 在那边一个目录（`~/direct-strike/<worktree 名>`），不同分支的文件不会互相覆盖；Playwright 的浏览器在 `~/.cache/ms-playwright`，几个目录共用。
  本机删掉的 worktree，那边的目录用 `tools/astra.sh prune` 清掉（Mac 同样，`tools/mac.sh prune`）。
- **开发机内存不够时把 Blender 挪出去**（#219）：开发机只有 12 GB，几个会话同时开 Blender 处理几百万面的 Tripo 底模（一个约 5.7 GB）会被系统 OOM 杀掉，
  而且没有任何报错、只是没有输出（`journalctl -k | grep -i oom` 能看到）。挪到哪：
  - **要烘焙、渲染（Cycles）的去 Mac mini**：Blender 5.2、有 Cycles 和 Metal，16 GB。轮胎的高模烘法线在那边 40 秒（开发机 2 分半）。
    `raw/` 不进 git、`mac.sh` 不同步，原始文件用 `tools/lib/oss.mjs` 签链接经 OSS 传过去（150 MB 约 2 秒），输出拷到 `tools/out/` 下自动取回。
  - **只导入、减面、导出的可以用 astra**：负责人装了 Blender 3.3.21（`/usr/bin/blender`，Oracle Linux 的 EPEL 仓库，aarch64），24 GB 内存、离开发机延迟约 6 ms，`rsync` 传原始文件 150 MB 不到 2 秒。
    但它是精简编译的：**没有 Cycles**（只有 EEVEE / Workbench，烘焙不了，无头也渲染不了预览图），**缺颜色管理配置**（色彩空间只有 Linear / sRGB，没有 Non-Color，脚本里要兼容，见 `tire/build.py`），
    而且是 3.3，比开发机和 Mac 的 5.2 老，新 API 可能没有。
- **几个会话同时用会排队**：`tools/remote.sh`（`astra.sh`、`mac.sh` 都调它）在开发机上对每台机器加 `flock` 锁，后来的等前一个跑完，提示"排队等它跑完"。
- 那台机器上还跑着负责人自己的服务：命令以 `nice 10` 运行，CPU 紧的时候让着它们；不放部署密钥和令牌。
- **实测**（`verify`，1280x720，#158）：整个 verify（含同步、拷回）约 1 分钟，启动 33 秒；同一时间开发机上跑要 4 分钟（开发机当时还有别的会话在跑测试）。

坑：

- **WebGL 走 Mesa llvmpipe，不走 SwiftShader。** Chromium 自带的 SwiftShader 在这台 ARM 机器上一画东西 GPU 进程就段错误（`SEGV_ACCERR`），
  页面上表现为所有着色器"VALIDATE_STATUS false"、画面空白、帧率反而 60。`game-page.mjs` 的 `GL_ARGS` 在 ARM Linux 上改用 `--use-angle=gl-egl`，
  走系统的 Mesa（`mesa-libEGL`、`mesa-dri-drivers`，机器上已装），渲染器显示 `ANGLE (Mesa, llvmpipe …)`。
- **Playwright 官方不支持 Oracle Linux**（`install-deps` 只会用 apt），装浏览器时提示"downloading fallback build for ubuntu24.04-arm64"，能用；不跑 `install-deps`，系统库已经齐了（`tools/setup-linux.sh`）。
- node 用机器上 nvm 装的 v26，`setup-linux.sh` 只检查大版本。

## Mac mini（日常的执行机，真 GPU）

负责人租的 Mac mini，通过 tailscale 用 `ssh macmini` 登录（开发机的 `~/.ssh/config` 里配好了 IP 和账号 `super-agent`）（#125）。
**日常的验证和测试默认在这里跑**（#176）：真 GPU，verify 连同步和取回结果约 14 秒，`tools/mac.sh true` 空跑约 1 秒（#192）；也用来发版前比帧率、看真 GPU 下的画面（比如 #133 的沙袋墙残影）、Blender Metal 渲染。
用 `tools/mac.sh` 把仓库同步过去在那边跑，输出拷回 `tools/out/mac/`；文件经阿里云 OSS 中转（下面"OSS 中转"），命令走 SSH：

```bash
tools/mac.sh setup                        # 首次：同步并安装（tools/setup-mac.sh），可重复执行
tools/mac.sh node tools/verify.mjs        # verify，WebGL 走 Metal
tools/mac.sh node tools/tests/sniper.mjs  # 测试脚本
tools/mac.sh blender -b --version
tools/mac.sh sync                         # 只同步
tools/mac.sh prune                        # 删掉本机已经没有的 worktree 在 Mac 上的目录
SYNC_FULL=1 tools/mac.sh sync             # 不信本机的同步记录，逐个比对一遍（见下面"一条 SSH 做完"）
tools/mac-link.sh install | status        # 开发机常驻到 Mac 的 SSH 连接（换开发机时装一次，#192）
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

- **SSH 跨境慢**：开发机 → Mac 走 Tailscale 的旧金山中转，一来一回约 450 ms，带宽只有几十 KB/s（下面"Tailscale 中转"），新建一次 SSH 连接要 4 ~ 10 秒。
  所以文件走 OSS（下面），命令走一条常驻的 SSH 连接，一次 `mac.sh` 尽量只用一条 SSH（下面"一条 SSH 做完"）。
  mosh 帮不上：它是给人开交互终端用的，不能跑脚本、走管道，而且也要先 SSH 握手。直连没打通（Mac 那边的 NAT 难打洞），也不打算在 GCP 防火墙上开口子去试（#192）。
  在 Mac 上直连 GitHub 约 20 KB/s，所以不在 Mac 上 `git clone`。下载 node / Blender / Chromium 走国内镜像（npmmirror、阿里云），
  校验值仍然从官方取，见 `setup-mac.sh` 开头。
- **Mac 和 astra 上没有 ImageMagick**：`verify.mjs` 的缩略图用 sharp（tools 的依赖）做，三台机器都能用（#158）。别的工具脚本如果调 `magick`，在执行机上会失败，改用 sharp。
- **`blender` 是启动脚本，不是软链接。** Blender 按自己的路径找 App 包里的 Python，软链接启动会报 `No module named 'encodings'`。
- **rsync 要加 `--protocol=29`。** macOS 自带的是 openrsync，和开发机的 rsync 3.x 用默认协议握手会卡死不动。
- 两个 rsync 同时往 Mac 传，有一个会被断掉；`remote.sh` 的 `flock` 锁让它们排队（#158）。
- **同步按内容比较**（md5 清单；老办法 `rsync -c`）：各 worktree 签出文件的修改时间不一样，按大小和时间比会把没改的文件也当成改过的整个重传（#176）。
- **中文文件名**：`git ls-files` 默认把中文路径加引号转义，rsync 认不出来报 `link_stat … failed`；`remote.sh` 用 `-z` / `--from0` 传文件列表（#158）。

### 常驻连接（#192）

开发机上的 systemd 用户服务 `ds-ssh-macmini`（`tools/mac-link.sh install` 装）一直挂着一条到 Mac 的 SSH 主连接，`remote.sh` 的 ssh / rsync 都走它（同一个 `ControlPath`），用的时候不用再握手。
保活：ssh 一退出 2 秒后重连，不限次数（`StartLimitIntervalSec=0`）；心跳 10 秒一次，3 次没回（约 30 秒）判定断线重连。开发机开了 linger，不登录、重启后也会起来。
实测强杀主连接后约 7 秒恢复（2 秒等待加一次握手）。服务没在跑时 `remote.sh` 自己临时建连接（空闲 5 分钟断开），只是第一条命令要多等一次握手。
查看：`tools/mac-link.sh status`；日志：`journalctl --user -u ds-ssh-macmini`。

### 一条 SSH 做完（#192）

跨境一来一回约 0.5 秒，以前一次 `mac.sh` 有十几个来回（`rsync -c` 比对 6 ~ 7 秒、建目录、检查 node_modules、执行、取回前再比对 3 秒），有了常驻连接空跑还要 10 ~ 14 秒。
现在 `remote.sh` 在开发机把能算的先算好，一条 SSH 把"要更新的文件 + 检查 + 命令 + 回传产物"一起送过去，空跑约 1 秒：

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

- **密钥只在开发机，Mac 上没有。** `tools/lib/oss.mjs` 用 RAM 子账号的 AccessKey 签 V4 预签名链接，一条链接只能对一个对象做一种操作（GET / PUT / DELETE），10 分钟过期；
  Mac 是合租的机器，出租方有管理员账号，所以那边只拿链接、用系统自带的 `curl`，不装阿里云工具。
- 密钥放在 `~/.ossutilconfig` 的 `[profile direct-strike]`（权限 600，不进仓库），和 ossutil 共用：手动看桶用 `ossutil ls oss://direct-strike/tmp/ --profile direct-strike`。
  没有这一段时 `remote.sh` 提示一声，退回 rsync 直传（能用，就是慢）。新开发者接手：找负责人要一对子账号的 AccessKey，按上面的格式写进去（`region=cn-shanghai`）。
- RAM 子账号的权限只给这个桶 `tmp/*` 的读写删（`oss:PutObject`、`GetObject`、`DeleteObject`、`AbortMultipartUpload`、`ListParts`）和桶的 `ListObjects`、`GetBucketInfo`。
  **不要加限制来源 IP 的条件**：Mac 用预签名链接访问时也按这个子账号的权限检查，限了开发机的 IP，Mac 就会被拒。
- 桶的生命周期规则：`tmp/` 前缀 1 天后删除，清掉中途失败漏删的包。
- 费用：按量，日常一次几 MB，传输加速、外网流出、存储加起来每月几块钱。
- **加速地址只给开发机用**：开发机直连上海的普通地址和走 Tailscale 一样慢（20 MB 要 205 秒）；Mac 在国内，用普通地址最快，也不收加速费。
  一条签名链接只对签它时指定的地址有效，所以 `oss.mjs` 带 `accel` 参数签加速地址、不带签上海地址。

## Tailscale 中转（开发机 ↔ Mac mini，#159）

开发机（新加坡）和 Mac（上海）打不通直连：Mac 那边的 NAT 每连一个新地址换一个端口（`tailscale netcheck` 里 `MappingVariesByDestIP: true`），
只能走 Tailscale 官方的 DERP 中转。Mac 测出来离它最近的官方中转是**旧金山**，所以流量绕美国一圈，延迟 400 ~ 800 ms，实测约 9 KB/s。

在开发机上开了 Tailscale 的 **Peer Relay**（自建中转，开发机有公网 IP）：`sudo tailscale set --relay-server-port=40000`（UDP 40000）。要生效还要两步，都在负责人那边：
1. GCP 防火墙放行入站 UDP 40000 到开发机；
2. tailnet 策略（Tailscale 管理后台 → Access controls）加一条授权，`dst` 是开发机：
   `{"src": ["autogroup:member"], "dst": ["<开发机的 tailscale IP>"], "app": {"tailscale.com/cap/relay": []}}`（放在 `"grants"` 里）。

验证：`tailscale status` 里 Mac 那一行从 `relay "sfo"` 变成 `peer-relay …`，`tailscale ping` 显示走 peer relay。
它解决的是绕路；上海出境本身的带宽限制解决不了（开了以后直连约 33 KB/s），所以文件改走上面的 OSS，Tailscale 只走 SSH 的命令和输出。关掉：`sudo tailscale set --relay-server-port=""`。

## Colab GPU（NVIDIA 的临时执行机）

负责人订了 Google AI Pro，订阅自带 Colab 的算力单元（每月一笔），还能优先分到更快的 GPU（#130）。
开发机用 Google 官方的 Colab CLI（`colab`，[googlecolab/google-colab-cli](https://github.com/googlecolab/google-colab-cli)，Apache 2.0）开会话：
在 Google 的机房里临时租一台带 GPU 的机器，跑完把结果拿回来，然后关掉。

**适合做什么**：跑开源 AI 模型（生成 3D 底模、贴图，都要先查清授权）、用 NVIDIA 显卡跑 Blender Cycles。
这些活 Mac mini 跑不动或者太慢。真 GPU 跑浏览器还是用 Mac mini：Colab 每次都要重新装环境。

```bash
colab --auth=adc sessions                          # 检查登录（只读，列出开着的会话）
colab --auth=adc usage                             # 算力单元余额和每小时消耗
colab --auth=adc new -s job --gpu T4               # 开会话；GPU 可选 T4 / L4 / G4 / A100 / H100，-s 一定要给名字
colab --auth=adc exec -s job -f script.py          # 在远端跑本地的 Python 脚本（不用先上传）
colab --auth=adc ssh -s job -- 'nvidia-smi'        # 跑一条 shell 命令
colab --auth=adc upload -s job 本地文件 /content/x  # 上传 / 下载文件
colab --auth=adc download -s job /content/out.glb tools/out/colab/out.glb
colab --auth=adc stop -s job                       # 用完一定要关
colab --auth=adc run --gpu T4 script.py            # 一条命令：开机、跑脚本、关机
```

- 安装：`tools/setup.sh` 里 `uv tool install google-colab-cli`，装在 `~/.local/bin/colab`。
- **实测**（#130）：AI Pro 每月 200 算力单元。开一台 T4 到能跑代码约 10 秒，机器是 Tesla T4 16 GB，自带 PyTorch 2.14 + CUDA，不用装；
  每小时扣的单元：T4（16 GB 显存）1.24，L4（24 GB）2.33；A100 试开时返回 `Service Unavailable`（当时没有空闲，Pro 不保证分到）。
  200 单元够 T4 跑约 160 小时、L4 约 85 小时。显存够用就选便宜的；跑 AI 模型一般选 L4（显存大、比 T4 新一代），A100 / H100 先不用。开机、跑冒烟测试、关机一共 23 秒。
  冒烟测试：`colab --auth=adc run --gpu T4 脚本.py`，脚本里打印 `nvidia-smi` 和 `torch.cuda.is_available()`。
- **登录（负责人做，令牌不经过聊天）**：用 ADC 方式，在开发机上登录负责人订阅 AI Pro 的那个 Google 账号：
  ```bash
  gcloud auth application-default login --no-launch-browser \
    --scopes=openid,https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/colaboratory
  ```
  它打印一个网址，在自己的浏览器里打开、授权、把验证码贴回去。凭据存在 `~/.config/gcloud/application_default_credentials.json`，不进仓库。
  命令行默认的 `oauth2` 方式要在本机开浏览器，还要系统钥匙串，开发机两样都没有，所以每条命令都加 `--auth=adc`。
  ADC 的令牌一小时过期，CLI 会自动续，不用重新登录；查当前账号用 `colab --auth=adc whoami`。
  这只改 ADC，不动 `gcloud` 自己的登录账号（还是这台机器的服务账号），项目里也没有别的脚本用 ADC。
- **用完就关**：GPU 开着就扣算力单元，空转也扣。开会话前先 `usage` 看余额，跑完 `stop`，最后 `sessions` 确认没有残留。
  长任务用 `colab run`（跑完自动关）。AI Pro 没有后台执行，会话闲着会被收回，结果要及时下载。
- **GPU 不保证有**：`new` 返回 400 一般是这个型号暂时没有或账号没权限，换 `T4` / `L4` 再试。写错型号会默默变成 A100。
- **Colab 禁止的用法**：托管网页或文件、当网页服务、连远程代理、挖矿、跑分布式计算节点。不拿它当游戏服务器、也不长期挂着。
- 远端的工作目录是 `/content`，会话关掉就全没了，要留的东西都下载回来：临时的放 `tools/out/colab/`，要留的原始输出放资产的 `raw/` 再 `tools/drive.sh push`。
- 公开仓库的代码可以传上去，部署密钥、GitHub 令牌、玩家数据不往 Colab 传。

### 图生模型（TripoSG）

参考图生成 3D 底模（只有形状），模型选型、授权和出图要求见 `art-sources.md` 的"五"（#132）。

```bash
tools/colab/triposg.sh assets-src/<分类>/<名字>/raw <名字>/ref/a.jpeg <名字>/ref/b.jpeg   # 每张图一个模型；输出直接进 raw/，跑完 drive.sh push
SEEDS=42,7 tools/colab/triposg.sh …                                        # 每张图出两个（随机种子不同，形状略有差别）
```

- 一条命令跑完：开 T4 → 上传图 → 装环境（`triposg_setup.py`）→ 抠背景 + 生成（`triposg_gen.py`）→ 下载 → 关机。中途出错也会关机，前后打印余额。
- 输出：`<名字>-s<种子>.glb`（约 100 万面、20 MB）、`-rgba.png`（抠好的图，先看抠得干不干净）、`-input.png`（喂给模型的图）、`stats.json`（每个模型的用时、面数、显存）。
- **耗时和成本**（实测，T4）：装环境约 2 分钟（其中 diso 现场编译 90 秒）；第一次下载权重约 2 分钟；每个模型约 90 秒、显存峰值 6～8 GB，T4 的 16 GB 够用。
  一张图连开机关机约 6～8 分钟，余额实际扣约 0.07～0.1 单元；之后每多一个模型多 1.5 分钟、约 0.03 单元。做沙袋（#132）连试跑、排错一共扣了 0.38 单元。
  `colab usage` 的余额要过一会儿才更新，实际扣的比"开机时长 × 每小时单价"略少。
- 坑：新版 diffusers 要先 `import` TripoSG 自己的组件才能 `from_pretrained`；`diso` 要 `--no-build-isolation` 才编得过；
  BiRefNet 带远端代码，固定了版本号。

## 云盘（Google Drive，负责人和开发机之间的中转，#135）

负责人买了 Google Drive 5 TB，专门做项目的数据共享（去掉本项目细节的通用版，给别的项目参考：`Google-Drive文件交换技术方案.md`）。开发机用 [rclone](https://rclone.org)（MIT）读写其中**一个项目文件夹**，
干三件事：负责人给大文件（放 `inbox/`）；Claude 把要给大家看的模型放进 `share/`，负责人和朋友一起看、提意见；资产的原始大文件放这里，不进 git（#136）。

| 云盘目录 | 放什么 | 谁写 |
|---|---|---|
| `assets-raw/` | 各资产的 `raw/`，路径和 `assets-src/` 一样（清单 `assets-src/raw.md5`，规则见 `assets-src/README.md`） | `tools/drive.sh push` |
| `refer/` | 参考图和草图，按 `guns/`、`props/<名字>/`、`ui/`、`brand/`、`feedback/` 分类；开发机的 `refer/` 是副本 | 负责人放；`drive.sh refer push` |
| `inbox/` | 负责人给 Claude 的文件（下载的模型、录屏、素材库） | 负责人 |
| `outbox/` | Claude 给负责人的文件（地图俯视图、截图），只负责人看 | Claude，`drive.sh outbox` |
| `share/<名字>/` | 给朋友看的：预览图、转台视频、glb | Claude，**只在负责人说要分享时** |
| `colab/` | Colab 任务的大输出（需要时） | Claude |
| `mapkit/` | Blender 地图工具的扩展仓库：`ds_mapkit-vX.Y-日期-时间.zip`（只留最新一个）、`index.json`、`安装说明.txt`；负责人的 Drive 桌面版同步到本地，Blender 从这里装和一键更新（#151，`blender-maps.md`） | Claude，`drive.sh mapkit`（`deploy.sh` 发布后自动调，内容没变不传） |

```bash
tools/drive.sh status [前缀]           # 本地 raw/ 和清单对比：缺的、改过的、新的
tools/drive.sh pull models/gun/m4      # 取回原始文件（新 worktree 跑加工脚本前）；不写前缀就全部（约 950 MB）
tools/drive.sh push models/gun/m4      # 新的或改过的原始文件传上去（不删云盘上的，本地是旧版本就拒绝），重写 raw.md5，记得提交
tools/drive.sh refer pull              # 参考图同步到开发机的 refer/（push 反过来）
tools/drive.sh inbox [目录]            # 列出 / 下载 inbox/
tools/drive.sh outbox 文件…            # 传到 outbox/ 给负责人看
tools/drive.sh preview 模型.glb        # 0/90/180/270 度四张图 + 转一圈的 turntable.mp4，放 tools/out/share/<名字>/
tools/drive.sh share 沙袋墙 tools/out/share/sandbag   # 传到 share/沙袋墙/
tools/drive.sh mapkit                  # Blender 地图工具打包传到 mapkit/，内容没变就跳过（--force 强制）
```

- **分享 glb 给朋友**：Drive 网页不能直接看 glb（只能下载），所以先 `preview` 出图和视频（Drive 能直接看、能在上面评论），连 glb 一起放进 `share/`。
  想自己转着看的，下载 glb 拖进 https://gltf-viewer.donmccurdy.com 或用 Windows 的 3D 查看器。
  转台用游戏同款 three.js 渲染（`tools/glb-view.mjs turntable`），72 帧在开发机上约 2 分钟；mp4 用 Blender 自带的 FFmpeg 合成（`tools/lib/frames2mp4.py`），开发机不用装 ffmpeg。
  评论 rclone 读不到，负责人把意见汇总贴进会话。
- **速度**（实测，300 MB）：上传约 24 MB/s，下载约 41 MB/s。全部原始文件（191 个，948 MB）首次上传约 3 分钟。
- **规则**：rclone 只配了这一个文件夹（`root_folder_id`），不碰负责人 Drive 里别的东西；`share/` 只在负责人说要分享时才放（放进去朋友就能看到）；
  部署密钥、GitHub 令牌、服务器密码、玩家数据不放云盘；仓库是公开的，文件夹链接和 ID 不写进仓库。
- **配置**（开发机已配好，换机器时照做）：
  1. 负责人的 Google Cloud 项目 `direct-strike`（**无组织**：组织下的项目有组织策略，踩过坑）里启用 Google Drive API；
     "Google Auth Platform"的目标对象选"外部"，"品牌"里填首页和隐私权政策网址（用 `https://game.lightup.host`，已获授权的网域 `lightup.host`，不传徽标），然后**发布应用**改成正式版——
     不发布的话授权 7 天就失效。客户端类型选"桌面应用"，**不勾**"供 AI 智能体使用"。客户端密钥 JSON 只放开发机（`chmod 600`），不进仓库。
  2. 不要用 rclone 自带的公共 client_id：rclone 提示它 2026 年内停用，而且全世界共用配额。
  3. 开发机没有浏览器：`rclone authorize drive <client_id> <client_secret> --auth-no-open-browser` 后台跑着，
     `curl -s -o /dev/null -w '%{redirect_url}' 'http://127.0.0.1:53682/auth?state=…'` 拿到 Google 的授权网址给负责人；
     负责人授权后浏览器跳到 `http://127.0.0.1:53682/?…&code=…` 打不开，把地址栏整个发回来，开发机上 `curl` 这个网址，rclone 就拿到令牌。
  4. `rclone config create ds drive client_id=… client_secret=… scope=drive root_folder_id=<项目文件夹 ID> token='<令牌 JSON>' --non-interactive`。
     scope 只能选整个 Drive（Google 不支持只授权一个文件夹），限定在一个文件夹靠 `root_folder_id`。负责人随时可以在 Google 账号"安全性 → 第三方应用"撤销。
- **坑**：Drive 允许同名文件夹，按名字找可能找错，配置里用 ID；rclone 路径里写 `ds:assets-raw/.` 会建出一个名叫"."的文件夹（显示成全角"．"），所以脚本里不拼 `/.`；
  同时用 `--include` 和 `--exclude` 时 rclone 不保证顺序，要用有序的 `--filter`。
- **push 拒绝用旧文件盖掉云盘上的新文件**（#173 踩过：worktree 里留着旧卡车底模，push 把云盘上的新底模盖了）：
  上传前比本地和云盘，不一样的文件如果本地的 md5 在 `raw.md5` 的 git 历史里（所有分支）被换掉过，就是旧版本，整个 push 取消并列出来，先 `pull`。
  本地真改过的新文件不在历史里，照常传；确实要用旧版本盖回去加 `--force`。push 完仍然看一眼 `git diff assets-src/raw.md5`。

## 这台机器的限制

开发机是 GCP 实例（`e2-custom-4-12288`）：4 核 12G，x86_64，无 GPU、无显示器。跑浏览器测试时 SwiftShader 会把 4 核占满，所以测试默认放 Mac mini（#176），Mac 不行再放 astra（#158）。

- **没有 GPU。** WebGL 靠 SwiftShader 软件渲染，帧率只有个位数，启动可达 40 秒，这些都不代表玩家体验。日常验证放上面的 Mac mini（真 GPU，浏览器、Blender），后备是 astra；NVIDIA 的活用 Colab（AI 模型）；手感和玩家显示器上的帧率靠开发者模式录数据（`devmode.md`）。
- **指针锁定没有真实测试。** 工具直接把 `game.input.locked` 设为真。
- **Ubuntu 26.10** 不在 Playwright 官方支持列表里，目前实测能用，升级 Playwright 后要留意。
- `npm audit` 有 4 个中等级别提示，来自 gltf-transform CLI 的依赖（minimatch）。工具只在本地运行，不会发布到线上。
