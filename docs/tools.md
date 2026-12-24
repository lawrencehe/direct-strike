# 本地工具链

开发工具都在 `tools/`，不会发布到线上。Claude Code 里用下面的斜杠命令调用（就是 `.claude/skills/<名字>/SKILL.md`），也可以直接在终端运行脚本。

在 Codex CLI 或 IDE 扩展里输入 `$` 选择技能，或用 `/skills` 查看列表。例如 `$verify` 做验证，`$issue 109` 处理指定的 Issue。项目通过相对符号链接共享配置，`AGENTS.md` 指向 `CLAUDE.md`，`.agents/skills` 和 `.agents/hooks` 指向 `.claude/` 下的同名目录。钩子目录链接本身不会启用钩子（#375）。

## 斜杠命令速查

命令后面的参数可以不写，也可以用中文说要做什么。不打斜杠、直接说"部署""验证一下"，Claude 也会按意思选对应的命令。

| 命令 | 做什么 | 例子 |
|---|---|---|
| `/issue <编号>` | 做指定的 issue，跟到 PR 待验收 | `/issue 51` |
| `/deploy [编号] [推送]` | 提交 → PR 合并进 main → 部署 → tag 和 Release（`tools/ship.sh`）；加"推送"只推不部署 | `/deploy`、`/deploy 51`、`/deploy 推送` |
| `/wrap [编号]` | 收工：按规约整理文档 → 提交 → 推送，**不部署**。只改文档 / 工具 / 脚本就合并进 main；动了游戏本身只推分支、建 PR。合并后把主目录切到最新的 main（`tools/main-sync.sh`）。`/deploy` 包含它的整理和提交（`conventions.md` 的"收尾规约"） | `/wrap`、`/wrap 360` |
| `/rollback [vX.Y]` | 把线上退回某个版本；不带版本号就列出版本让你选。线上排查也用它（`deploy.sh`） | `/rollback v0.50` |
| `/verify [模式] [线上] [尺寸] [本机]` | 启动游戏查报错、截图（默认在 astra 上跑，`tools/run.sh`） | `/verify`、`/verify duel,waves`、`/verify 线上`、`/verify 本机` |
| `/map [上传编号 \| 文件 \| 改动]` | 检查或修改地图，出俯视图 | `/map`、`/map 3f2a`、`/map C4 往北挪两格` |
| `/glb <文件> [做什么]` | 查看、压缩模型，挂道具 | `/glb assets/models/gun/m4.glb 压缩` |
| `/img <图片> [做什么]` | 压缩、转 WebP、缩放、裁切 | `/img logo.png 转 webp` |
| `/rig <模型> [做什么]` | Blender 处理骨骼和动画 | `/rig soldier 加 Jump 动画` |
| `/analyze [编号 \| 列表] [时刻] [哪里不对]` | 分析开发者模式录下的真机数据和画面，说清楚卡在哪、哪里闪 | `/analyze`、`/analyze c894f9 12.5 换弹手闪一下` |
| `/tripo <参考图 \| 描述>` | AI 生成 3D 底模（先报价，同意了才花积分） | `/tripo refer/guns/ak.png` |
| `/macmini [体检 \| 密钥 \| 出了什么问题]` | Mac mini 的一切（**暂时下线**，#271）：体检（连接、资源、OSS）、OSS 密钥恢复和换新、连不上或变慢时排查（`macmini.md`） | `/macmini`、`/macmini 体检`、`/macmini mac.sh 很慢` |

命名的坑（#127）：项目命令不要跟 Claude Code 自带的命令重名，重名时启动会报警告。所以提交部署一条龙叫 `/deploy` 不叫 `/ship`
（自带的 `/ship` 只建 PR、盯 CI，不合并也不部署）。加新命令时在 `.claude/skills/<名字>/SKILL.md` 里写 `name`、`description`（Claude 靠它判断什么时候自动用）
和 `argument-hint`，正文里用 `$ARGUMENTS` 接参数，再补进上面这张表。

## 执行机怎么选（#271、#284）

开发机没有 GPU，浏览器验证和测试都放到执行机上跑。**默认用哪台只写在 `tools/runners.conf` 一处**，下面这几条命令照着它走，平时不用想在哪跑：

| 要做什么 | 命令 | 现在在哪跑 | 用时 |
|---|---|---|---|
| verify、截图（`/verify`） | `tools/run.sh node tools/verify.mjs [参数]` | astra | 约 1 分钟 |
| 单个测试 | `tools/run.sh node tools/tests/xxx.mjs` | astra | 大多 40 ~ 100 秒 |
| 全套回归测试（`ship.sh` 推送前自动跑） | `tools/regress.sh [--only a,b]` | GitHub 的 Mac，跑不成退 Colab、再退 astra | GitHub 约 6 分钟、Colab 约 15 分钟、astra 约 40 分钟 |
| 和 `main` 比帧率（影响性能的改动发版前） | `tools/fps.sh [基准]` | GitHub 的 Mac，跑不成退 Colab | GitHub 约 4 分钟、Colab 约 6 分钟 |
| 复测失败项 / 补齐未完成项 | `tools/regress.sh --retry-failed` / `tools/regress.sh --resume` | 沿用原执行机和代码快照 | 取决于剩余项 |
| 临时换一台 | `tools/run.sh --on gh …`、`tools/regress.sh --on astra`、`tools/fps.sh --on colab` | astra / gh / mac / local / colab | |

- **为什么这样分**（#271、#284 实测）：astra 一直在线、不花钱，verify 约 1 分钟，但没有 GPU、全套要 39 分钟，所以放要马上看结果的日常活；
  GitHub 的 Mac（下面"GitHub 执行机"）有 GPU、免费、几台同时跑，全套拆开 5 分半，但每次要推临时分支、排队、装环境，单跑一个 verify 要 2 分钟，比 astra 慢，所以放全套测试和比帧率；
  Colab 的 T4 全套 12 分钟加开机装环境 3 分钟，要开得到显卡、登录有效，一次约 0.3 ~ 0.4 单元，现在当 GitHub 跑不成时的后备。三台都留着，按情况换：改 `runners.conf`，或者命令上加 `--on`。
- **Mac mini 恢复后**：`tools/runners.conf` 里 `RUN_ON=mac`，`TESTS_ON`、`FPS_ON` 前面按需加上 `mac`，别的脚本、skill 都不用改。
- 帧率只有真 GPU 上的才有意义：GitHub 的 Mac（误差约 ±3%，下面"GitHub 执行机"的"比帧率"）和 Colab 的 T4（误差约 10%，"Colab GPU"的"比帧率"）。手感和玩家显示器上的帧率照旧靠开发者模式录（`devmode.md`）。
- **发布不在执行机上**：执行机只跑测试，合并、部署、打 tag 都在开发机上（`ship.sh`，发布排队锁也只管这台机器，#263）。部署要服务器密钥，GitHub 的日志是公开的，密钥不往那边放。

## 算力资源一览（#125、#130）

| 资源 | 在哪 | 主要干什么 | 怎么用 | 花费 |
|---|---|---|---|---|
| 开发机 | GCP 新加坡，4 核 16G，无 GPU | 写代码、跑 Blender 脚本、部署、GitHub | 直接用 | 固定 |
| astra | 负责人的新加坡机器，4 核 ARM 24G，无 GPU | **日常的执行机**：verify、截图、单个测试（帧率不可信）；全套测试在 GitHub 和 Colab 都跑不成时的后备；开发机内存不够时跑 Blender（5.3，Docker 容器里，只能 Cycles CPU） | `tools/run.sh …`（默认就是它）、`tools/astra.sh …`（下面"astra"） | 负责人已有 |
| GitHub 执行机 | GitHub 托管的 macOS（虚拟 M1、3 核 7 GB，Metal 虚拟 GPU），美国机房 | **全套回归测试**（`tools/regress.sh` 优先用它，拆几份同时跑）、**比帧率**（`tools/fps.sh`）；也能跑 verify、单个测试、截图 | `tools/gh/runner.mjs`（下面"GitHub 执行机"） | 公开仓库不计分钟费 |
| Colab GPU | Google 机房，NVIDIA T4 / L4 | GitHub 跑不成时的**全套回归测试**、**比帧率**（`tools/colab/fps.sh`）；图生模型（TripoSG）、贴图、Cycles 渲染 | 下面"Colab GPU" | AI Pro 每月 200 单元，T4 每小时 1.24；全套测试一次约 0.3 ~ 0.4、比帧率一次约 0.15、生成一个模型约 0.03 |
| Mac mini | 租的 Apple M4，上海，`ssh macmini` | **暂时下线**（#271）。在的时候是日常执行机：verify、测试、截图，帧率对比、Blender Metal 渲染 | `tools/mac.sh …`，`/macmini`（`macmini.md`） | 月租 |
| 阿里云 OSS | 上海的桶 `direct-strike`，开了传输加速 | 开发机 ↔ Mac 的文件中转（`tools/remote.sh` 自动用）；Mac 下线期间不用 | `macmini.md` 的"OSS 中转" | 按量，每月几块钱 |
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

除了给 Tripo 当参考图，codex 生成的图也直接当贴图用：破损的形状（弹孔、碎玻璃）代码画不像，生成图再抠出来贴（卡车，#268，做法见 `art-sources.md` 的"旧和破是两层"）。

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
tools/regress.sh                                       # 全套回归测试 + 性能预算，GitHub 的 Mac 约 6 分钟（跑不成退 Colab、astra）；ship.sh 推送前自动跑（#180、#271、#284）
tools/run.sh node tools/sharp-compare.mjs --variants 文件.json   # 同一机位的 4K 近景截图：贴图做法改前改后、或几种配置各截一张（#301，用法见脚本开头；机位有中央平台、集装箱箱号、卡车车门、砖墙几组，--views 挑；astra 上一张约 1.5 分钟）
tools/run.sh node tools/shots.mjs [--map 文件] [--name 前缀] [--size 1280x720] "名字:x,y,z>tx,ty,tz" …   # 按机位截图（机位 > 看向哪），看模型和贴图在游戏里的样子，不跑检查；图在 tools/out/shots/（#340）
tools/run.sh node tools/tri-report.mjs                 # 三角面统计：每类道具多少面、几个机位一帧画多少、阴影占多少（#238，docs/performance.md）
tools/fps.sh                                           # 和 main 比渲染开销：GitHub 的 Mac 约 4 分钟，跑不成退 Colab（#284）
node tools/gpu-probe.mjs                               # 这台机器的浏览器 WebGL 走的是真 GPU 还是软件渲染（名字 + 测速，#284）
tools/ship.sh -v v0.13 -m 提交信息文件 -c 6 --tag      # 提交、建 PR 并入 main、部署、打 tag、建 Release（见 docs/workflow.md）；别的会话在发布时排队等（#263）
tools/deploy-lock.sh 命令 参数…                      # 拿着全机共用的发布锁运行一条命令（回滚部署旧 tag 时用，#263）
node tools/map-check.mjs [--map 文件]                 # 检查地图，生成俯视图（格式见 docs/maps.md）
tools/run.sh node tools/assault-sim.mjs [--games 12] [--level 2] [--score 10]   # 攻守地图（哨所）的平衡数据：同等级 NPC 3v3 自动对打，统计攻守胜负、入口、阵亡地点（#329，docs/maps.md 的"哨所"）；16 局约 4 分钟
tools/run.sh node tools/sightlines.mjs [--map 文件] [--y 3] [--name 名字]   # 攻守地图里守方的视野：从二楼每个位置往外看，院子里站着的人有多大面积被看见，分区打印 + 红绿图 tools/out/sight/（#333，docs/maps.md 的"哨所"）；一次约 3 分钟
node tools/glb.mjs info 文件.glb                       # 查看模型
node tools/glb.mjs optimize 输入.glb 输出.glb --drop TPose   # 几十米大、表面有贴片的模型加 --float-position（坐标不量化，不然贴片和墙抢深度，#355）
node tools/glb.mjs attach 模型.glb 枪.glb 输出.glb --bone RightHand
node tools/glb-view.mjs compare 原始.glb 新.glb        # 压缩前后对比
tools/rig.sh add-anim 模型.glb 动画.fbx --name Jump -o 输出.glb
node tools/mixamo.mjs search 关键词 / get 编号 -o 动作.fbx   # Mixamo 下动作，令牌找负责人要（见"给角色加 Mixamo 动画"）
tools/img.sh png 输入.png 输出.png
blender -b --python assets-src/sound/build.py         # 重新剪音效（切点在脚本的 CLIPS 里，#264），输出到 assets/sound/
python3 -I assets-src/sound/fetch.py                  # 原始录音丢了：从 Sonniss 镜像只取用到的 wav（#264）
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

## astra（日常的执行机）

负责人的一台新加坡机器（Oracle 云，4 核 ARM Neoverse-N1、24 GB，Oracle Linux 9），通过 tailscale 用 `ssh astra` 登录（#158）。
和开发机同城：延迟约 6 ms，同步约 40 MB/s。Mac mini 下线后是**日常的执行机**（`tools/run.sh` 默认就是它，#271），全套回归测试在 GitHub 和 Colab 都跑不成时退到这里。
它没有 GPU，截图和报错可信，帧率不可信。全套在这里约 39 分钟（一个测试 40 ~ 100 秒），`mapkit` 跑不了（Blender 在容器里，见下面），`tools/regress.sh` 在这里自动跳过它。

```bash
tools/astra.sh node tools/verify.mjs          # verify，截图拷回 tools/out/astra/verify/
tools/astra.sh node tools/tests/sniper.mjs    # 测试脚本
tools/astra.sh sync                           # 只同步
tools/astra.sh setup                          # 重装工具链；平时不用，新 worktree 第一次用时自动装
```

- 每个 worktree 在那边一个目录（`~/ds-runs/<worktree 名>`），不同分支的文件不会互相覆盖；Playwright 的浏览器在 `~/.cache/ms-playwright`，几个目录共用。
  **不要用 `~/direct-strike`**：负责人那边在 astra 上把仓库克隆到了 `~/direct-strike` 自己开发，执行机的目录放在里面会被那边的 git 操作删掉，测试跑到一半文件没了（#271）。
  本机删掉的 worktree，那边的目录用 `tools/astra.sh prune` 清掉（Mac 同样，`tools/mac.sh prune`）。
- **开发机内存不够时把 Blender 挪出去**（#219）：开发机只有 16 GB，几个会话同时开 Blender 处理几百万面的 Tripo 底模（一个约 5.7 GB）会被系统 OOM 杀掉，
  而且没有任何报错、只是没有输出（`journalctl -k | grep -i oom` 能看到）。挪到哪：
  - **要烘焙、渲染（Cycles）的去 Mac mini**：Blender 5.2、有 Cycles 和 Metal，16 GB。轮胎的高模烘法线在那边 40 秒（开发机 2 分半）。
    `raw/` 不进 git、`mac.sh` 不同步，原始文件用 `tools/macmini/oss.mjs` 签链接经 OSS 传过去（150 MB 约 2 秒），输出拷到 `tools/out/` 下自动取回。
  - **astra 也能跑**（#253）：负责人装了 Blender 5.3（aarch64，跑在常驻的 Docker 容器里），24 GB 内存、离开发机延迟约 6 ms，`rsync` 传原始文件 150 MB 不到 2 秒。
    有 Cycles（只能 CPU）、OIDN 降噪、glTF 导入导出、完整的颜色管理（有 Non-Color）；**没有 EEVEE / Workbench**（要 GPU），预览图用 Cycles 低采样 + 降噪。
    用法和坑看那边的 `~/blender/AGENTS.md`，先跑 `bjob doctor`：`blender` 是包装脚本（`/usr/local/bin/blender`），**只看得见 `/home/opc/blender` 下的文件**，
    所以 `tools/astra.sh` 同步过去的仓库目录（`~/direct-strike/…`）里的文件它读不到，要先拷进 `~/blender/assets/<项目>/`，输出写 `~/blender/out/<项目>/` 再取回；
    超过约 2 分钟的活用 `bjob submit` 排队（SSH 断了也接着跑），同一时间只跑一个。不要碰容器和包装脚本。
- **同时跑几个有上限**：`tools/remote.sh`（`astra.sh`、`mac.sh` 都调它）在开发机上给每台机器设槽位（`flock` 锁）：**astra 2 个、Mac mini 3 个**（`REMOTE_SLOTS=n` 临时改，#253），满了后来的排队，提示"槽位都在用"。
  实测 verify：astra 单跑 66 秒，两个一起跑各 94 秒（verify 大部分时间只吃一个核）；Mac 单跑 17 秒，三个一起跑约 20 秒都跑完，但帧率会掉到 51 ~ 55。
  所以**在 Mac 上量帧率的独占整台机器**：Mac 上的全套回归测试（`run-tests.mjs`，含 `perf-budget` 的帧率检查）、单跑 `perf-budget` 自动独占，比帧率时加 `REMOTE_EXCLUSIVE=1`，等正在跑的都跑完、期间别的进不来。
  **astra 上不自动独占**：帧率本来就不准，全套又要 40 分钟，独占会把别的会话都堵住（#271）。
  同一个 worktree 同时跑两个也行：同步那一步（比清单、解包、装依赖）有一把按 worktree 的锁，同步完就放开，多一个 SSH 来回。
- 那台机器上还跑着负责人自己的服务：命令以 `nice 10` 运行，CPU 紧的时候让着它们；不放部署密钥和令牌。
- **实测**（`verify`，1280x720，#158）：整个 verify（含同步、拷回）约 1 分钟，启动 33 秒；同一时间开发机上跑要 4 分钟（开发机当时还有别的会话在跑测试）。

坑：

- **WebGL 走 Mesa llvmpipe，不走 SwiftShader。** Chromium 自带的 SwiftShader 在这台 ARM 机器上一画东西 GPU 进程就段错误（`SEGV_ACCERR`），
  页面上表现为所有着色器"VALIDATE_STATUS false"、画面空白、帧率反而 60。`game-page.mjs` 的 `GL_ARGS` 在 ARM Linux 上改用 `--use-angle=gl-egl`，
  走系统的 Mesa（`mesa-libEGL`、`mesa-dri-drivers`，机器上已装），渲染器显示 `ANGLE (Mesa, llvmpipe …)`。
- **Playwright 官方不支持 Oracle Linux**（`install-deps` 只会用 apt），装浏览器时提示"downloading fallback build for ubuntu24.04-arm64"，能用；不跑 `install-deps`，系统库已经齐了（`tools/setup-linux.sh`）。
- node 用机器上 nvm 装的 v26，`setup-linux.sh` 只检查大版本。

## Mac mini（暂时下线，真 GPU）

**暂时下线**（#271）：日常的活换到 astra、全套测试和比帧率换到 Colab（上面"执行机怎么选"）。工具、文档、OSS 中转都留着，恢复后改 `tools/runners.conf` 切回来。
Mac mini、到它的常驻 SSH 连接、OSS 中转和密钥、Tailscale、体检，都在 `macmini.md`（#233），Claude Code 里用 `/macmini`。最常用的几条：

```bash
tools/mac.sh node tools/verify.mjs        # 在 Mac 上跑 verify
tools/mac.sh doctor                       # 体检：连接、Mac 的 CPU / 内存 / 磁盘、OSS
tools/mac.sh oss-key status               # OSS 密钥在不在、能不能用
```

## GitHub 执行机（macOS，#284）

GitHub Actions 托管的 macOS 机器：苹果芯片的虚拟机（`Apple M1 (Virtual)`，3 核、7 GB），Chromium 的 WebGL 走 Metal 虚拟显卡
（渲染器显示 `ANGLE Metal Renderer: Apple Paravirtual device`），比软件渲染快 100 倍以上，画面和真 Mac 一样（负责人看过截图）。
**公开仓库不计分钟费**，同时最多 5 台（免费账户的上限，多了排队）。机器在美国，但开发机不直接连它：推代码、拿结果都走 GitHub，不怕跨境网络（Mac mini 就是网络不通才下线的）。

```bash
tools/run.sh --on gh node tools/verify.mjs --modes menu,duel   # 一台 Mac 跑一条命令，tools/out/ 拷回 tools/out/gh/（约 2 分钟）
tools/regress.sh --on gh                                       # 全套测试拆几份同时跑（默认就是它），日志在 tools/out/gh/tests/
tools/fps.sh                                                   # 和 main 比渲染开销（默认就是它），结果在 tools/out/gh/fps/fps.json
node tools/gh/runner.mjs tests --shards 3 --only cover,ladder   # 直接调：cmd / tests / fps 三种，参数见脚本开头
```

- **怎么触发**：`tools/gh/runner.mjs` 把当前 worktree（含没提交的改动，gitignore 的不带）做成一个快照提交，加一份任务说明 `.runner.json`，
  推到临时分支 `runner/<时间>-<种类>-<进程号>`，`.github/workflows/runner.yml` 被推送触发；一台跑完下载一台的附件（`tools/out/`），全部跑完删掉临时分支（任务记录留在 Actions 里）。
  不用 `workflow_dispatch`：它要求工作流先在 `main` 上，开发分支上改的工作流和测试就用不了。每台跑的是 `tools/gh/job.sh`。
- **只用免费的**（负责人定）：免费的条件是仓库公开、用标准规格的托管机器（`macos-latest` 这类，不是 `-large` / `-xlarge`）。免费时 Claude 自己决定用不用；
  **发现要付费就停下，负责人同意了才继续**。`runner.mjs` 跑前查仓库是不是公开的、工作流里的机器是不是标准规格、以前有没有发现过计费，
  跑完查 GitHub 记的这次计费时长（`actions/runs/<id>/timing` 的 `billable`，现在每次都是 0），不是 0 就写下 `~/.cache/direct-strike/gh-billable`，
  之后都不再用（退出码 3，测试自动退到 Colab / astra），直到负责人同意：删掉这个文件，或者设 `GH_RUNNER_PAID_OK=1`。
- **退出码**（#379）。`cmd` 沿用命令退出码。`tests` 全部通过返回 0，有失败返回 1。缺组或分组报告缺项会列出脚本名，同时有失败仍返回 1。只有缺项时返回 3，已有部分结果时保留断点，见[回归测试](testing.md#回归测试一键全跑180)。
- **实测**：排队一般 12 ~ 16 秒（5 台都占着时要等前面的跑完）；装环境约 30 秒（npm 和 Playwright 的浏览器有缓存）；verify 49 秒；
  全套测试拆 4 份 + mapkit 一份，**从推送到出结果 5 分 29 秒**，全部通过。
- **拆份**：按上次在这里跑的用时（`tools/out/gh/tests/summary.json`）把最长的先放进最空的那份，默认 4 份（`--shards`）。
  `mapkit` 要 Blender：和 Colab 一样，改了地图工具、地图、地图载入才跑（`BLENDER=1` 强制），单独一份 `brew install --cask blender`（约 2 分钟）。
- **只在 Linux 跑的测试**：`deploy-lock` 测的是开发机上的发布排队锁（`flock`，macOS 没有这个命令），发布只在开发机上，所以在 Mac 上记"跳过"（`run-tests.mjs` 的 `SUITE`）。
- **性能预算的帧率门槛单独定**：`perf-budget` 在 GitHub 的 Mac 上要求对决平均帧率 ≥ 10（实测 16.8；Mac mini 是 ≥ 50），机器之间能差 70%，只拦成倍的退步（`testing.md` 的"性能预算"）。
- **bash 是 3.2**：macOS 自带的 bash 太老，`$变量` 后面紧跟中文时会把中文的字节当成变量名的一部分（报 unbound variable），`job.sh` 里一律写 `${变量}`。
- **公开**：日志、附件、临时分支别人都看得到。只跑测试、截图、测速，不放密钥，不碰开发者模式录的数据；没 gitignore 的文件会被快照带上去（和 `ship.sh` 的 `git add -A` 一样）。
- Linux 的托管机器没有 GPU（SwiftShader），一个 verify 要 9 分钟，比 astra 还慢，不用。

### 比帧率（`tools/fps.sh` → `runner.mjs fps`）

默认 3 台 Mac，每台上**基准和当前两个浏览器同时开着**（`tools/gh/ab-bench.mjs`），对决地图里 4 个固定机位（和 `render-bench`、`perf-budget` 一样，NPC 藏起来），
一个机位这边画 30 帧、马上那边画 30 帧，来回 20 轮，每轮算一次"当前 ÷ 基准"，取中位数；3 台再取中位数。两边用的都是当前的 `tools/`，只有游戏代码和资源不同。一次约 4 分钟。

- **为什么这样量**：这些 Mac 是和别人共用物理机的虚拟机，忙闲一阵一阵的。先整段跑基准、再整段跑当前（Colab 的 `render-bench` 做法）时，
  同一份代码比自己能差 15% 以上、单台几轮之间差到 60%；隔一秒就换边，两边碰上的忙闲几乎一样，比值就稳了。不同机器之间绝对值能差 70%，只比同一台上的比值。
- **怎么看**：看最后的"结论"一行。同一份代码比自己：中位数 +0.8%，三台 -2.6% ~ +2.8%、有正有负；阴影贴图 2048 → 4096：中位数 +5.5%，三台都是正的。
  所以**合计差 3% 以内、或者几台方向不一致，算误差**；超过 3% 而且几台方向一致才算真变了。拿不准就 `--machines 5` 重跑。
- 绝对数是虚拟 M1 的（一个机位 9 ~ 14 毫秒），不代表玩家的电脑，只看前后差多少。

## Colab GPU（NVIDIA 的临时执行机）

负责人订了 Google AI Pro，订阅自带 Colab 的算力单元（每月一笔），还能优先分到更快的 GPU（#130）。
开发机用 Google 官方的 Colab CLI（`colab`，[googlecolab/google-colab-cli](https://github.com/googlecolab/google-colab-cli)，Apache 2.0）开会话：
在 Google 的机房里临时租一台带 GPU 的机器，跑完把结果拿回来，然后关掉。

**适合做什么**：全套回归测试和比帧率（下面两节，#271）；跑开源 AI 模型（生成 3D 底模、贴图，都要先查清授权）、用 NVIDIA 显卡跑 Blender Cycles。
**不适合**日常的 verify、单个测试：每次开机装环境要 1 ~ 3 分钟，等不起，这些放 astra。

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

### 全套回归测试（`tools/colab/tests.sh`，#271）

一般不直接调，用 `tools/regress.sh`（Colab 跑不成自动退 astra）。它把当前 worktree（含没提交的改动）打包传上去，`web_setup.py` 装 Node 22、Playwright 的 Chromium、
`rsvg-convert`（map-check 出俯视图要），需要时装 Blender 5.3.1（官方 Linux 版）；`tests_run.py` 跑 `run-tests.mjs`，日志取回 `tools/out/colab/tests/`，跑完关会话。

- **实测**：环境 51 ~ 194 秒（看 Colab 当时下载快不快），加 Blender 约 340 秒；测试 12 分 15 秒；机器是 T4 + **2 核 CPU**。测试是逐帧推进的，游戏逻辑吃 CPU，显卡只让画图那部分变快，所以快不到 Mac 的 3 分钟。
- **Blender 按需装**：只有 `mapkit` 测试要（装一次多 3 分钟）。改了 `tools/mapkit/`、`maps/`、`tools/map-check.mjs`、`js/world.js`、`js/devlog.js`（和 origin/main 比，含没提交的）才装，否则跳过 `mapkit`；`BLENDER=1` / `BLENDER=0` 强制。
- **退出码**：0 通过、1 有测试失败、3 没跑成（没登录、开不了机、环境没装上、没拿回结果）；`regress.sh` 只在 3 时换 astra。
- **WebGL 怎么用上 NVIDIA**：Chromium 默认的几种后端在 Colab 上都落到 SwiftShader；要 `--use-angle=gl-egl --use-gl=angle`，再让 glvnd 找到 NVIDIA 的 EGL
  （`__EGL_VENDOR_LIBRARY_FILENAMES` 指到一个写着 `/usr/lib64-nvidia/libEGL_nvidia.so.0` 的 json，Colab 只登记了 Mesa）。`game-page.mjs` 里 `DS_GPU=nvidia` 时用这组参数，渲染器显示 `ANGLE (NVIDIA Corporation, Tesla T4/PCIe/SSE2, OpenGL ES 3.2)`。
- `colab exec` 跑在 Jupyter 内核里：Playwright 的同步接口在里面用不了，脚本一律用 `subprocess` 调；默认 30 秒没输出就超时，长任务都加 `--timeout 0`。

### 比帧率（`tools/colab/fps.sh`，#271）

一般用 `tools/fps.sh`，GitHub 的 Mac 跑不成才到这里（`tools/fps.sh --on colab` 指定）。

`tools/colab/fps.sh [基准，默认 origin/main]`：当前 worktree 和基准在同一台 T4 上轮流跑 3 轮，主要看 `tools/render-bench.mjs`——
对决地图里 4 个固定机位、NPC 藏起来，每个机位画 60 帧（每帧 `readPixels` 等 GPU 画完）取中位数，轮流量 5 遍取最小，得到"画一帧几毫秒"；再各跑一次 verify 看整局帧率作参考。两边用的都是当前的 `tools/`（同一把尺子）。结果在 `tools/out/colab/fps/fps.json`。

- **怎么看**：同一份代码三轮的合计在 23.2 ~ 24.3 毫秒（偶尔一轮 29），两边差约 4%，所以**差 10% 以内算误差**，超过才算真变慢 / 变快。
- **不要用 verify 的帧率比**：NPC 走位、镜头朝向每次不同，加上 2 核 CPU，同一份代码单次能在 62 ~ 123 帧之间跳。
- 显卡同一个机位有时 5 ~ 6 毫秒、有时 9 ~ 10 毫秒（忽快忽慢），所以取多遍里最小的；关了垂直同步和 60 帧上限（`--disable-gpu-vsync --disable-frame-rate-limit`）。
- 一次约 6 分钟、约 0.15 单元。绝对数是 T4 的，不代表玩家的电脑。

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
| `outbox/` | Claude 给负责人的大文件（50 MB 以上）或要长期留的文件，只负责人看；要确认的小文件（预览图、截图、样音）直接发负责人的消息通道 | Claude，`drive.sh outbox` |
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

开发机是 GCP 实例（`e2-standard-4`）：4 核 16G，x86_64，无 GPU、无显示器。跑浏览器测试时 SwiftShader 会把 4 核占满，所以测试放执行机（上面"执行机怎么选"，#176、#158、#271）。

- **没有 GPU。** WebGL 靠 SwiftShader 软件渲染，帧率只有个位数，启动可达 40 秒，这些都不代表玩家体验。日常验证放 astra，全套测试和比帧率放 GitHub 的 Mac（跑不成退 Colab，Mac mini 暂时下线）；NVIDIA 的活用 Colab；手感和玩家显示器上的帧率靠开发者模式录数据（`devmode.md`）。
- **指针锁定没有真实测试。** 工具直接把 `game.input.locked` 设为真。
- **Ubuntu 26.10** 不在 Playwright 官方支持列表里，目前实测能用，升级 Playwright 后要留意。
- `npm audit` 有 4 个中等级别提示，来自 gltf-transform CLI 的依赖（minimatch）。工具只在本地运行，不会发布到线上。
