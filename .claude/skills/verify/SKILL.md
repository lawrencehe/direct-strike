---
name: verify
description: 启动游戏检查 WebGL、模型加载和控制台报错，并按模式和分辨率截图。改完代码或资源后要确认游戏正常、用户说"验证 / 跑一下 / 截图看看"时用。
argument-hint: "[模式…] [线上] [尺寸] [本机|mac]"
---

# 验证游戏

## 参数

`$ARGUMENTS` 可以为空（默认 menu,range,duel，1280x720）：
- 模式名（`/verify duel,waves`）→ `--modes`；`界面` → `--modes menu,settings,brief,pause,result`
- `线上` → `--url https://game.lightup.host`
- 尺寸（`1920x1080`）→ `--sizes`

**在哪跑**（#158，见 `docs/tools.md` 的"astra"）：
- 默认在 **astra** 上跑：`tools/astra.sh node tools/verify.mjs …`（下面的命令前面都加 `tools/astra.sh`），截图拷回 `tools/out/astra/verify/`。
  开发机的 CPU 留给写代码；astra 和开发机同城，同步几乎不花时间。几个会话同时用会自动排队。
- `本机` → 在开发机上直接 `node tools/verify.mjs …`，截图在 `tools/out/verify/`。astra 连不上（`ssh astra` 超时）时也退回本机，并告诉负责人。
- `mac` / `gpu` → 在 Mac mini 上跑（`tools/mac.sh node tools/verify.mjs …`），只在要真 GPU 时用：比帧率、看真 GPU 下的画面。

```bash
node tools/verify.mjs                                   # 默认 menu,range,duel，1280x720
node tools/verify.mjs --modes range,duel,waves --sizes 1280x720,1920x1080
node tools/verify.mjs --modes menu,settings,brief,pause,result   # 截各个界面（首页、设置、简报、暂停、结算）
node tools/verify.mjs --eval "game.player.position.toArray()"
node tools/verify.mjs --url https://game.lightup.host   # 检查线上
```

- 退出码 1 表示有报错或模型加载失败。完整问题列表在 `tools/out/verify/report.json`。
- 默认只看摘要；要确认画面时读 `*.small.jpg`（800px），看细节才读同名 `.png`。
- 全局对象是 `window.game`（scene、player、bots、world 等）。
- 可用 `tools/lib/game-page.mjs` 的 `openGame` 写一次性测试脚本，放到 scratchpad。

## 这些结论它给不了

开发机和 astra 都没有 GPU，用软件渲染（开发机 SwiftShader，astra 是 Mesa llvmpipe）。**帧率（个位数）和启动耗时（可达 40 秒）没有绝对意义**，只能比较同一配置下改动前后的变化。手感和真实帧率要用户在自己的电脑上测。
测试直接把 `game.input.locked` 设为真，不经过真实的指针锁定，所以这一环节要手动验证。
