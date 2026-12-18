---
name: wrap
description: 收工：按规约整理文档，提交代码 / 脚本并推送，不部署。负责人说"wrap / 收工 / 整理一下 / 先落到仓库 / 提交推送但不部署 / 把讨论的记下来"时用。要上线用 /deploy（它包含这里的整理和提交）。
argument-hint: "[issue 编号…]"
---

# 整理文档 → 提交 → 推送（不部署）

把这次会话做的事和聊的内容落到仓库。用在：改动不涉及线上（文档、工具、脚本、技能）、不改游戏本身、或者负责人当时不想部署。
规矩在 `docs/conventions.md` 的"文档规约"和"收尾规约"；`/deploy` = 这里的第 1、2 步 + 全套测试 + 合并 + 部署。

## 参数

`$ARGUMENTS` 可以为空；数字是这次要关闭的 issue 编号（只在改动合并进 `main` 时才关）。

## 1. 整理文档

照 `docs/conventions.md` 的"整理文档"十条过一遍（对着这次会话做的事**和聊的内容**，聊了没做的也算）：

- 结果融进主题文档；新词 → `glossary.md`；量出来的数据 → `facts.md`
- 没决定做的构想 → `想法` issue + `ideas.md` 一行；这次不修的问题、要真机确认的 → issue + `todo.md` 一行
- 出了事（返工、同类问题再次出现、被工具坑了）→ `pitfalls.md`，复盘长的另写 `docs/pitfalls/<名字>.md`
- 负责人新定的规矩 → `conventions.md`，要点同步 `CLAUDE.md`；方向性的决定 → `decisions.md`
- `status.md` 的"最近更新"日期；新文档在 `docs/README.md` 登记

```bash
node tools/docs-index.mjs     # ideas.md、todo.md 和 GitHub 对得上；对不上照它列的补、删
```

没有的项跳过。整理完用两三句告诉负责人：哪些文档动了、新开了哪些 issue。

## 2. 看改了什么，决定怎么推

```bash
git status --short
git diff --name-only HEAD origin/main -- index.html js css assets maps vendor server | head    # 加上没提交的：有输出 = 动了游戏本身
```

把提交信息写到草稿目录的一个文件里（中文，首行 `vX.Y：一句话摘要`，版本号用 `README.md` 第一行现在的，**不升版本**；正文分条，末尾带系统要求的 Co-Authored-By 行）。

### 只改了文档、工具、脚本、技能 → 合并进 main，不部署

```bash
tools/ship.sh -m <提交信息文件> --no-deploy [-c N]
```

`ship.sh` 提交、推送分支、建 PR、合并进 `main`，不部署、不打 tag；只改文档时自动跳过 verify 和回归测试，改了 `tools/` 会跑（等它，超时给足，别重跑）。
发布排队照常（别的会话在发布就等着）。

### 动了游戏本身的代码或资源 → 只推分支、建 PR，不合并

合并了 `main` 就比线上多出没发布的改动，别的会话下一次部署会把它顺带发出去。所以只落到分支：

```bash
git add <改动的文件> && git commit -F <提交信息文件> && git push -u origin <分支>
gh pr list --head <分支> --state open --json number -q '.[0].number'      # 已经有 PR 就不再建
gh pr create --base main --title "<提交首行>" --body-file <PR 正文文件>     # 正文：要点 + Closes #N + 系统要求的落款
```

在 `main` 上直接改的先开分支（`git checkout -b vX.Y-主题`）再提交。告诉负责人："改动在分支上，PR #N，要上线说 deploy"。

## 3. 收工的标志

改动**合并进了 `main`**（上面第一种）才做：

```bash
tools/main-sync.sh            # 主目录切到 main、拉到最新。不硬切：有未提交的改动、当前分支还有没合并的提交（别的会话可能在用）、main 被占着，都不动、只提示
git -C /home/donkey/direct-strike worktree remove <这个 issue 的工作目录>    # 在 issue 的工作目录里做的：合并后删掉，分支保留；有没提交的东西会拒绝，别加 --force
```

没合并的（第二种）不切、不删，活还没完。

## 汇报

两三句：整理了哪些文档、提交和 PR 编号、合并了没有、主目录是不是在最新的 `main`（`tools/main-sync.sh --check`）。没合并的说明为什么、下一步是什么。

## 坑

- `ship.sh` 用 `git add -A`：先 `git status` 看清楚没有不该进仓库的东西（别的会话的改动、临时文件）。
- 不升版本：`/wrap` 不发版。提交首行的版本号要和 `README.md` 第一行一致，不然 `ship.sh` 报错。
- `ideas.md` / `todo.md` 是索引：讨论写在 issue 里，这两页只留一行摘要。
