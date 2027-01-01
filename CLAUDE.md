# Direct-Strike

纯浏览器的第一人称射击游戏：three.js r149，无构建步骤，无后端，脚本按 `index.html` 里的顺序直接加载。
玩法、目录和每个文件的职责见 `README.md`，所有可调参数在 `js/config.js`。

## 文档索引

开发文档在 `docs/`，总索引是 `docs/README.md`。动手前按任务查：

| 文档 | 内容 |
|---|---|
| `docs/status.md` | **项目现在的状态**：线上和 main 的版本、现在能玩什么，已知问题和待办的 Issue 链接。新会话先看这页 |
| GitHub Issues / PR | 需求、bug、待确认、想法，一件事一条（`gh issue list`），**完整的过程和历史都在这里**。规则见 `docs/workflow.md` 的"GitHub 上管什么" |
| `docs/conventions.md` | **规约**：代码、测试、文档、收尾的规矩，完整版在这里（本文件只留要点和红线） |
| `docs/glossary.md` | **术语表**：负责人和 Claude 沟通用的词各指什么。听到拿不准的词先查这页，新词补进去 |
| `docs/facts.md` / `docs/ideas.md` | 事实（查证过、量出来的数据）和想法（还没决定做的构想，索引，讨论在 issue）分开记 |
| `docs/todo.md` | 待办的索引：没及时解决但不能忘的事，一条一行 + issue 编号 |
| `docs/pitfalls.md` | 事故：出过的问题的摘要（现象、原因、怎么解决、以后怎么防），长复盘在 `docs/pitfalls/` |
| `docs/workflow.md` | 分支、提交信息、版本号、验证、发布的完整流程 |
| `docs/architecture.md` | 加载顺序、对象关系、游戏循环、两套场景、**已知的坑** |
| `docs/decisions.md` | 项目方向和做过的决定（为什么是现在这样） |
| `docs/testing.md` | `/verify` 和写逐帧推进的测试脚本 |
| `docs/performance.md` | 三角面和阴影的开销、每类资产的面数标准、减面的做法和坑、还没做的优化（`tools/tri-report.mjs`） |
| `docs/devmode.md` | 开发者模式：真机录帧数据和画面、上传、分析 |
| `docs/tools.md` | 工具链安装和用法、开发机限制 |
| `docs/macmini.md` | Mac mini 执行机（暂时下线）：常驻连接、OSS 中转和密钥、体检（`tools/mac.sh doctor`）、出问题怎么办 |
| `docs/ui.md` | 界面流程、全屏规则、玩家设置、视觉规范 |
| `docs/maps.md` | 地图格式（布局层、玩法实体、编号、网格坐标） |
| `docs/blender-maps.md` / `docs/blender-lessons.md` | Blender 地图工具（负责人在 Blender 改地图 → 游戏里试玩 → 上传）；给负责人的 Blender 课 |
| `docs/deploy.md` | 线上架构、发布、回滚 |
| `docs/game-references.md` | 可参考的游戏：开源游戏（联网、手感数值、1v1 地图）和试玩测评过的网页商业游戏（产品形态）；只参考设计，不抄代码和素材 |
| `docs/art-sources.md` | 美术参考图、CC0 模型和材质的来源，授权规则 |

## 运行

- 本地：`./start.sh`（python http.server，自动开浏览器）。不能用 `file://`，.glb 模型加载不了。
- 线上：https://game.lightup.host，发布用 `./deploy.sh`，细节见 `docs/deploy.md` 和 `/rollback` skill（回滚、排查）。

## 开发工具

- 工具链在 `tools/`，安装用 `tools/setup.sh`。
- 做负责人指定的 issue 用 `/issue`，验证用 `/verify`，模型用 `/glb`，图片用 `/img`，骨骼动画用 `/rig`，AI 生成底模用 `/tripo`，地图用 `/map`，收工（整理文档、提交推送、不部署）用 `/wrap`，提交推送部署一条龙用 `/deploy`（包含 `/wrap` 的整理和提交），回滚和线上排查用 `/rollback`，分析真机录像用 `/analyze`，Mac mini（暂时下线）体检、OSS 密钥、连不上或变慢用 `/macmini`。命令和参数速查见 `docs/tools.md`。
- 改完代码或资源要先跑 `/verify`，玩法逻辑的改动再写针对性测试（`docs/testing.md`）。全套回归测试是 `tools/regress.sh`（含性能预算），`ship.sh` 推送前自动跑，不过不上线。
  **贴片闪烁是特别关注项**（负责人定，#355、#358）：模型表面上的东西分三层——模型面、静态贴片、动态弹孔，贴片不写深度、层和层之间靠画的先后（`docs/architecture.md` 的"贴片怎么画"），新的贴片材质要登记进 `config.js` 的 `graphics.decals.materials`。往表面上贴东西、改模型的压缩方式或贴片的画法，提交前必须跑闪烁专项测试：`node tools/tests/decal-geometry.mjs`（几秒）、`tools/run.sh node tools/tests/decal-layers.mjs`、`tools/run.sh --on gh node tools/tests/decal-flicker.mjs`（画出来查，新模型把它加进道具清单）；规矩见 `docs/testing.md` 的"贴片闪烁专项测试"。
  **发现新问题就补测试**：修 bug 时判断能不能用脚本自动复现，能就补一条检查（先失败、修好后通过），不能就在 PR 里说明、开 `待确认`（`docs/testing.md` 的"回归测试"，#180）。
- 这台机器没有 GPU：截图和报错可信，帧率不可信。**浏览器验证和测试放到执行机上跑，默认用哪台只写在 `tools/runners.conf`**（#271，`docs/tools.md` 的"执行机怎么选"），开发机的 CPU 留给写代码：
  verify、截图、单个测试用 `tools/run.sh node tools/…`（现在是 astra，新加坡、没有 GPU，#158）；全套回归测试用 `tools/regress.sh`（GitHub 托管的 macOS 优先，跑不成退 Colab 的 T4、再退 astra，#284）；
  影响性能的改动（模型、贴图、特效、渲染、每帧逻辑）发版前用 `tools/fps.sh` 和 `main` 比一次（GitHub 的 Mac，跑不成退 Colab，`docs/workflow.md`）。Mac mini 暂时下线，恢复后只改 `runners.conf`。
  执行机只跑测试，发布（合并、部署、打 tag）一直在开发机上。
  **GitHub 执行机只用免费的**（负责人定，#284）：免费时 Claude 自己决定用不用；发现要付费（仓库不再公开、要用收费规格的机器、GitHub 记了计费时长）就停下，**负责人同意后才继续**（`docs/tools.md` 的"GitHub 执行机"）。
  真机上的帧率、动画和手感问题，让负责人用游戏里的开发者模式录下来上传，
  再用 `/analyze <编号>`（`tools/devlog/analyze.mjs`）看报告、曲线和视频帧（`docs/devmode.md`）。

## 约定

- **分支：可以开分支开发，开发完建 PR 并入 `main`，从 `main` 部署。** 分支也推到远端，本地和远端都不删除，保留历史。详见 `docs/workflow.md`。
  用户说"deploy"（或"commit push & deploy""部署""上线"，都是一个意思：部署就意味着前面的提交、推送、合并都要走到）时用 `/deploy`（`tools/ship.sh`）一次完成：提交 → 推送分支 → 建 PR（`Closes #N`）并在 GitHub 上合并 → 从 `main` 部署 → 线上检查 → tag 和 Release。
  **开发、测试可以多个会话并行，发布必须排队**（#263）：`ship.sh` / `deploy.sh` 用全机共用的发布锁一个一个来（`tools/deploy-lock.sh`），别的会话在发布就等着，不要绕开它手动合并 `main` 或部署（`docs/workflow.md` 的"开发、测试并行，发布排队"）。
- **GitHub 管进展**：需求、bug、待确认、想法都开 Issue，一个版本一个 Milestone，合并走 PR。仓库是公开的，不往 GitHub 贴录下的数据、密码、玩家信息。
  **Claude 在 GitHub 上用机器账号 `primorigin`**（负责人是 `lawrencehe`），负责人说"给 primorigin 处理"和"给 Claude 处理"一样，配置见 `docs/tools.md`。
  **开 issue 只是记录**；负责人在会话里说"ISSUE51 / #51 / 做 51"才做那一条，用 `/issue` skill 走完接手 → 开发 → PR 待验收 → 上线，Claude 不自己挑 issue（`docs/workflow.md`）。
  流程标签（`Claude处理中`、`等你回复`、`待验收`）只改负责人指定的那条 issue 的，`已上线` 由 ship.sh 打。
- **云盘**（负责人的 Google Drive 项目文件夹）：负责人说 `drive/…`（例如 `drive/inbox/`、`drive/refer/iff.jpeg`）就是指这个文件夹里的目录，不是仓库里的路径。负责人在 `inbox/` 给大文件；给朋友看的模型用 `tools/drive.sh preview` 出图和视频，**负责人说要分享才**放进 `share/`；给负责人的工具物料（Blender 地图插件）也走云盘，不放网站下载（`mapkit/`，`deploy.sh` 自动传，#151）。只碰这个文件夹，不放密钥、令牌、玩家数据，仓库里不写文件夹链接。
- 中文：注释、文档、提交信息默认用中文（负责人读中文最顺，英文也看得懂；专有名词、API 名、报错原文不硬翻）。提交信息格式 `vX.Y：一句话摘要`，正文列要点，每个上线的版本都打 tag（`ship.sh --tag`）。
- 发版时版本号改两处：`README.md` 标题和 `index.html` 的 `<small>vX.Y</small>`。
- `refer/` 是用户的创意草图和参考图（按 `guns/`、`props/`、`ui/` 等分类），已 gitignore，不要删、不要提交；源头在负责人云盘的 `refer/`，`tools/drive.sh refer pull` 同步。用户说"看图"就是指这里，动手前先看图。
- 项目方向：关卡制优先（单人打 NPC 的定额关卡 + 升级解锁，做"轻"，目标是发到网页游戏平台，#320），1v1 对决和小队对战保留；创意玩法由用户自己加，不要擅自扩展玩法。
- **枪械、人物、地图一律用 Blender 建模导出 glb，不用 JS 几何体或 Canvas 画贴图。** 建模脚本和母版放 `assets-src/<分类>/<名字>/`（资产总表 `assets-src/README.md`），原始大文件放它的 `raw/`：不进 git，放负责人的 Google Drive（`tools/drive.sh`，`docs/tools.md` 的"云盘"）。先渲染预览图给用户确认再接进游戏，预览图和其他要负责人确认的截图、样音等小文件一样，发到负责人的私人消息通道（配置只在开发机全局，不进仓库），大文件（50 MB 以上）和要长期留的才传云盘 `outbox/`（文件名带 issue 编号），会话里告诉负责人发了什么。特效和 UI 除外。详见 `docs/decisions.md`。
  Tripo（AI 生成 3D）只出底模，必须进 Blender 修整；花积分前先报价、负责人同意再跑（`/tripo`，#72）。
  **按零件分工**（#268）：规则的形体、玩家贴近看的部位、要碰撞要复用的用脚本建，外露的棱倒角、贴图分块、做旧有重点；Tripo 只出不规则的零件或当母版，不一次生成整个大件（`docs/art-sources.md` 的“代码建模和 AI 生成怎么分”）。
- 新资源加地图时按地图拆分、按需加载，首次下载体积保持小。资源用 CC0 / MIT / CC BY 4.0，登记在 `assets/LICENSES.md`；CC BY 要写清署名（作者、链接、授权、改动），不用 NC / ND / SA。
- 可调数值放进 `js/config.js`，带中文注释。

## 文档和项目状态（每件事都要做）

**保护类，强制执行**（#256）：为保证换人、换工具也能接手，所有 AI 助手处理本项目时一律禁用自带的自动记忆。项目资料不得存入助手的私有记忆或本机全局指令文件。**GitHub 记过程，仓库记现状。**
完整的规矩在 `docs/conventions.md` 的"文档规约"，要点：

- **哪样东西写在哪**：词的意思 → `glossary.md`；查证过的事实和数据 → `facts.md`；没决定做的构想 → `想法` issue + `ideas.md` 一行；
  不能忘的待办 → issue + `todo.md` 一行；出过的事 → `pitfalls.md`；定下的规矩 → `conventions.md`（要点同步本文件）；方向性决定 → `decisions.md`；
  现在的状态 → `status.md`；某个模块怎么工作、为什么、有什么坑 → 主题文档（改原文、标 `（#N）`，不在末尾追加"补充"）；需求、讨论、决定、改动、验证 → GitHub 的 issue / PR。
  事实和想法分开：拿不准是不是事实先去查，查不了就当想法。`ideas.md`、`todo.md` 只是索引，讨论在 issue 里（`node tools/docs-index.mjs` 检查对不对得上）。
- `README.md`、本文件、主题文档只写项目**现在**的样子，不写"从哪个版本起""哪天定的"。不一个 issue 建一份文档，不把 issue 抄进仓库；新文档在 `docs/README.md` 登记。
- **一件事从头到尾**：开工前读 `docs/status.md`、`gh issue list`（查以前为什么这样做：主题文档里的 `#N` → `gh issue view N --json …` → `git log -S 关键词`）；
  没有 issue 先开一条（写负责人原话，挂 Milestone），需求不清楚先问；过程中的方案和负责人改的要求记在 issue 评论里；
  **做完按 `conventions.md` 的"整理文档"十条过一遍**（`/wrap` 和 `/deploy` 的第一步）；文档改动和代码放在同一次提交里。
- **负责人说"记住……"**：项目资料按上面的分工记录，写完告诉负责人写在哪。仅限本机或负责人个人、不能公开的配置说明，按当前工具写入本机全局指令文件。Claude Code 用 `~/.claude/CLAUDE.md`，Codex 用 `~/.codex/AGENTS.md`，专项说明可由该文件引用同一配置目录下的文件。私人资料不进仓库或 GitHub。密码、密钥、令牌不得写入任何文档、指令文件或记忆。
- **收尾**：`/wrap` = 整理文档 → 提交 → 推送，不部署（只改文档 / 工具 / 脚本就合并进 `main`；动了游戏本身只推分支、建 PR，不合并）；`/deploy` = `/wrap` + 全套测试 + 合并 + 部署。
  改动合并进 `main` 后跑 `tools/main-sync.sh` 把主目录切到最新的 `main`（新会话从主目录开始，读那里的文档）：主目录在 `main`、和远端一致、没有未提交的改动 = 整理完毕。不能硬切：主目录有未提交的改动、或者当前分支上还有没合并进 `main` 的提交（别的会话可能在用），脚本不动、只提示。

这样其他开发者和他们的 AI 助手拉下仓库就能接手。改了代码结构要同步 `README.md` 和 `docs/architecture.md`。

## 红线

能用机器查的硬规矩由 Claude Code 强制（#371）：`.claude/settings.json` 的 deny / ask 规则，加上跑 Bash 命令前的检查 `.claude/hooks/guard.mjs`。被拦下来就按提示里的规矩办，不要换个写法绕过去；清单和怎么加见 `docs/conventions.md` 的"硬规矩的强制"。下面的话照样有效，没被机器查到的也要守。
**规矩过时了不默默照做**（#371，`docs/conventions.md` 的"规矩的种类，和规矩过时了怎么办"）：保护类的规矩可以问、不能自己做；受当时条件限制定的规矩，让 Claude 放弃了更好的做法时在汇报里说出来，理由不成立了、取消能换来明显好处的才当场问负责人能不能取消、说清理由（少问：只有要碰保护类的东西、或过时的规矩挡着明显更好的做法时才停下来问，其余自己判断、事后说清）；偏好类的规矩按理由执行、不按字面死守；新规矩写上种类和理由，受条件限制定的再写失效条件。

- 不要动 `/home/donkey/paseo-relay/` 的 relay 服务和它的 Caddy 容器（不重启、不重建）。
- 改 relay 的 Caddyfile 要先问用户，改完只 `caddy reload`。
- 不要把 `/home/donkey/direct-strike` 整个目录挂进容器或直接作为站点根目录。
