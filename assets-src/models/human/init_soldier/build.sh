#!/usr/bin/env bash
# init_soldier：NPC 动画的来源（#223）。别的形象的 build.sh 都从这里的输出移植动画（同为 Mixamo 骨骼）。
#   raw/init_soldier.glb：three.js 示例的 Soldier.glb（Idle / Walk / Run，外加 TPose），不改它
#   raw/mixamo/*.fbx：Mixamo 下的动作（tools/mixamo.mjs，人物 X Bot，With Skin、30 帧）：
#     crouch-idle.fbx  Crouching Idle（Low Crouching Idle，深蹲）            c9cc08cf-b96c-11e4-a802-0aaa78deedf9
#                      躲下蹲掩体用：头骨 0.80 米，判定盒头顶约 1.12，躲得进 1.2 米的墙。负责人先选的单膝跪地端枪
#                      （Idle Crouching，c9ce8aaf-…）头顶约 1.3 米、露头，改用深蹲（#223）。原动作垂着手，游戏里手臂由代码掰成端枪
#     crouch-walk.fbx  Walk Crouching Forward（Rifle Crouched Walk Forward，In Place）  c9ce9c39-b96c-11e4-a802-0aaa78deedf9
#     jump.fbx         Rifle Jump（Standing Jumping Game Blend，0.6 秒）       c9c93484-b96c-11e4-a802-0aaa78deedf9
#   X Bot 和 init_soldier 朝向相反（rig.py 自动转正），肩膀 15°、手掌 25° 的静止姿态差异是体型不同，加 --force；看过预览图，动作正常
# 输出 tools/out/init_soldier/full.glb（未压缩，别的形象从它移植）和 assets/models/human/init_soldier.glb
# 原始文件在 raw/（不进 git），先 tools/drive.sh pull models/human/init_soldier
# 用法：在仓库根目录运行 assets-src/models/human/init_soldier/build.sh
set -euo pipefail
cd "$(dirname "$0")/../../../.."
S=assets-src/models/human/init_soldier; M=$S/raw/mixamo; O=tools/out/init_soldier; mkdir -p $O
tools/rig.sh add-anim $S/raw/init_soldier.glb $M/crouch-idle.fbx --name CrouchIdle --force -o $O/1.glb
tools/rig.sh add-anim $O/1.glb $M/crouch-walk.fbx --name CrouchWalk --force -o $O/2.glb
tools/rig.sh add-anim $O/2.glb $M/jump.fbx --name Jump --force -o $O/full.glb
rm -f assets/models/human/init_soldier.glb
node tools/glb.mjs optimize $O/full.glb assets/models/human/init_soldier.glb --drop TPose
