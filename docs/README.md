# 文档索引

新加入的开发者按这个顺序读：先 `README.md` 了解游戏和目录，再看本页列出的文档。
AI 助手（Claude Code）的约定在根目录的 `CLAUDE.md`，它也指向这里。

## 先读

| 文档 | 内容 |
|---|---|
| [status.md](status.md) | **项目现在的状态**：版本、现在能玩什么，已知问题和待办的 GitHub Issue 链接 |
| [../README.md](../README.md) | 游戏玩法、操作、目录结构、每个文件的职责、"想改点什么去哪改" |
| [GitHub Issues](https://github.com/lawrencehe/direct-strike/issues?q=) / PR | 每件事的完整过程：需求、讨论、决定、改动、验证。文档里的 `#N` 指向这里 |
| [conventions.md](conventions.md) | **规约**：代码、测试、文档、收尾的规矩（哪样东西写在哪、做完怎么整理文档、`/wrap` 和 `/deploy`） |
| [glossary.md](glossary.md) | **术语表**：负责人和 Claude 沟通用的词各指什么 |
| [facts.md](facts.md) | **事实**：查证过、量出来的数据和客观限制，写清怎么知道的 |
| [ideas.md](ideas.md) | **想法**（索引）：还没决定做的构想，一条一行 + issue 编号，讨论在 issue 里 |
| [todo.md](todo.md) | **待办**（索引）：没及时解决但不能忘的事——要紧的、等负责人的、需求、bug、偶尔失败的测试、等真机确认的 |
| [pitfalls.md](pitfalls.md) | **事故**：出过的问题的摘要；长复盘在 [pitfalls/](pitfalls/)（现在有 [贴片闪烁](pitfalls/decal-flicker.md)） |
| [workflow.md](workflow.md) | 开发流程：分支、提交信息、版本号、验证、发布 |
| [architecture.md](architecture.md) | 代码怎么组织：加载顺序、游戏循环、两套场景、各系统之间的关系、已知的坑 |
| [decisions.md](decisions.md) | 项目方向和做过的决定，以及为什么 |

## 按需查

| 文档 | 什么时候看 |
|---|---|
| [tools.md](tools.md) | 装工具链；处理模型、图片、骨骼动画；这台开发机的限制；执行机怎么选（`tools/run.sh`、`tools/regress.sh`、`tools/runners.conf`）、算力资源一览、astra 日常执行机（`tools/astra.sh`）、Colab GPU（全套测试、比帧率、图生模型）；云盘中转和分享（`tools/drive.sh`） |
| [macmini.md](macmini.md) | Mac mini 执行机（**暂时下线**，真 GPU，`tools/mac.sh`，`/macmini`）：常驻 SSH 连接、一条 SSH 做完的同步、阿里云 OSS 文件中转和密钥（本机主文件 + 备份）、Tailscale、体检（`tools/mac.sh doctor`）和出问题对照表 |
| [Google-Drive文件交换技术方案.md](Google-Drive文件交换技术方案.md) | 云盘中转方案的通用版：为什么用 OAuth 不用服务账号、从零配置、目录约定、坑；可以直接给别的项目参考 |
| [testing.md](testing.md) | 写无头浏览器测试脚本：逐帧推进游戏、模拟按键、断言和截图 |
| [performance.md](performance.md) | 渲染开销：一帧画多少三角面、阴影占多少、每类资产的面数标准、减面的做法和坑、还没做的优化；统计脚本 `tools/tri-report.mjs` |
| [devmode.md](devmode.md) | 开发者模式：负责人在真机上录帧数据和画面、上传；开发怎么分析（`tools/devlog/analyze.mjs`）；数据格式；开发接口 `server/api.py` |
| [ui.md](ui.md) | 界面流程（首页 → 简报 → 战斗 → 暂停 / 结算）、全屏规则、玩家设置、视觉规范、地图预览图 |
| [maps.md](maps.md) | 地图 JSON 格式（布局层、玩法实体、编号、网格坐标）、改地图、加新地图 |
| [blender-maps.md](blender-maps.md) | Blender 地图工具：负责人在 Blender 里改地图 → 游戏里试玩 → 上传；插件怎么工作、加新类型、坑 |
| [blender-lessons.md](blender-lessons.md) | 给负责人的 Blender 上手课，一课一件真实的地图任务 |
| [deploy.md](deploy.md) | 线上架构、发布、回滚、首次接入 |
| [game-references.md](game-references.md) | 可参考的游戏：开源游戏（联网对战 Quake III、手感和武器数值 AssaultCube / Xonotic、1v1 地图 Xonotic / Red Eclipse）；网页平台上试玩过的商业游戏（BodyCamera Shooter、Fragen、Bullet Force），对照产品形态（#320） |
| [art-sources.md](art-sources.md) | **现有美术资源一览和目录规则**；**一个东西用 JS、脚本建模还是 Tripo 的判断标准**；找枪械参考图、CC0 模型、PBR 材质的网站；用 Tripo / TripoSG（Colab）生成底模的流程；授权规则；挑好后交什么 |
| [../assets-src/README.md](../assets-src/README.md) | **资产总表**：每个成品的母版目录、加工脚本、原始文件（云盘）、丢了怎么办；资产目录的统一结构 |
| [../assets/LICENSES.md](../assets/LICENSES.md) | 第三方资源的来源和协议、怎么换 NPC 模型 |
| `../js/config.js` | 所有可调参数，每项都有中文注释 |
| `../.claude/settings.json`、`../.claude/hooks/guard.mjs` | 由 Claude Code 强制的硬规矩：deny / ask 规则和跑 Bash 命令前的检查；清单见 `conventions.md` 的"硬规矩的强制"（#371） |
| `../.claude/skills/*/SKILL.md` | 斜杠命令（`/issue`、`/deploy`、`/rollback`、`/verify`、`/map`…）的详细步骤；速查表和参数见 `tools.md` 的"斜杠命令速查" |

## 维护规则

- 项目知识（约定、决策、踩过的坑）写进这个目录或 `CLAUDE.md`，随 git 走，不留在个人笔记或 AI 的私有记忆里。
- **文档只写现在的样子，按主题组织**；过程和历史在 GitHub 的 issue / PR 里，写到哪件事标 `（#N）`。不一个 issue 建一份文档，不把 issue 抄进仓库。
- 每件事做完，按 `conventions.md` 的"整理文档"过一遍：结果融进对应的主题文档（改原文，不在末尾追加），新词、事实、想法、待办、事故、规矩各归各页，更新 `status.md`。
- `ideas.md`、`todo.md` 只是索引，讨论在 GitHub issue 里；`node tools/docs-index.mjs` 检查两边对不对得上。事实（`facts.md`）和想法（`ideas.md`）分开。
- 新增文档要在本页登记；改了代码结构要同步 `README.md` 的目录表和 `architecture.md`。
- 文档用中文。
