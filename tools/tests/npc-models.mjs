// #222 的针对性测试：loadout.npc 里的每个 NPC 形象都能用
//   1. 能下载、能解析（不退回方块小人）
//   2. 持枪姿势和判定盒要的骨骼都找得到，判定盒一个不少
//   3. 带 Idle / Walk / Run 三个动画，走路步幅量得出来
//   4. 真人尺寸：头骨离地 1.45–1.85 米（Tripo 出的模型归一到 1 米高，没缩放会在这里露馅）
//   5. 朝向和别的形象一致：面朝 -Z 时左大腿根在 -X 那边（Tripo 出的模型正面朝 +Z，没转 180° 会在这里露馅；手被持枪姿势拉到胸前，不能拿手判断）
//   6. 动画在两个关键帧之间没有突变：每条旋转轨道细采样，相邻两点转角 < 30°
//      （rig.py 移植的动画曾导出成三次样条，切线算歪时大腿在两帧之间甩 171°，跑起来腿抽一下）
//   7. 跑步动画量出来的速度和老形象一个量级（上面那种突变会把步幅量大一倍，跑起来腿倒腾慢、像在滑）
// 用法（在仓库根目录）：node tools/tests/npc-models.mjs
// 截图在 tools/out/tests/npc-models/<形象>.jpg
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
const OUT = new URL('../out/tests/npc-models/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const g = await openGame({ width: 960, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

const skins = await p.evaluate(async () => {
  const paths = Game.Character.paths();
  const oks = await Promise.all(paths.map((path) => Game.Character.load(path)));
  Game.Config.spawnProtect.time = 0;
  game.ui.show(null);
  game.input.locked = false;
  return Object.entries(Game.Config.loadout.npc).map(([key, n], i) => ({ key, name: n.name, ok: oks[i] }));
});

for (const s of skins) {
  console.log(`--- ${s.key}（${s.name}）`);
  check(s.ok, '下载并解析成功');
  if (!s.ok) continue;
  const r = await p.evaluate((name) => {
    // 开一局对决，直到 NPC 是这个形象
    let b = null;
    for (let i = 0; i < 80; i++) {
      game.startMode('duel');
      b = game.bots.bots[0];
      if (b.model.label === name) break;
    }
    if (b.model.label !== name) return { picked: false };
    const m = b.model;
    b.update = () => false;   // 不让 AI 动它
    m.root.position.set(0, 0, 0);
    m.root.rotation.set(0, 0, 0);
    const missing = Object.entries(m.bones).filter(([, v]) => !v).map(([k]) => k);
    const clips = m.mixer._actions.map((a) => a.getClip().name);
    const wp = (bone) => bone.getWorldPosition(new THREE.Vector3());
    m.setMotion(0, 0, 0, 0.016); m.update(0.016); m.root.updateMatrixWorld(true);
    const head = wp(m.bones.head);
    // 朝向在模型自己的坐标系里看（游戏会让腿转向移动方向，世界坐标里腿朝哪不定）
    const lLeg = m.armature.worldToLocal(wp(m.bones.lUpLeg)), rLeg = m.armature.worldToLocal(wp(m.bones.rUpLeg));
    // 每条旋转轨道细采样，找相邻两点的最大转角
    let jump = 0, jumpAt = '';
    for (const a of m.mixer._actions) {
      const clip = a.getClip();
      for (const tr of clip.tracks) {
        if (!tr.name.endsWith('.quaternion')) continue;
        const it = tr.createInterpolant();
        let prev = null;
        for (let i = 0; i <= 300; i++) {
          const v = Array.from(it.evaluate(clip.duration * i / 300));
          if (prev) {
            const dot = Math.abs(v[0] * prev[0] + v[1] * prev[1] + v[2] * prev[2] + v[3] * prev[3]) / Math.hypot(...v) / Math.hypot(...prev);
            const d = 2 * Math.acos(Math.min(1, dot)) * 180 / Math.PI;
            if (d > jump) { jump = d; jumpAt = clip.name + ' ' + tr.name; }
          }
          prev = v;
        }
      }
    }
    // 摆到镜头前截图
    const cam = game.camera;
    m.root.position.copy(cam.position).add(new THREE.Vector3(0, -cam.position.y, -3.2));
    m.root.rotation.y = Math.PI;   // 转过来面朝镜头
    m.root.updateMatrixWorld(true);
    return { picked: true, missing, hit: m.hitMeshes.length, clips, gait: b.model.gait,
      headY: +head.y.toFixed(3), lLegX: +lLeg.x.toFixed(3), rLegX: +rLeg.x.toFixed(3), jump: +jump.toFixed(1), jumpAt };
  }, s.name);
  check(r.picked, '能随机到这个形象');
  if (!r.picked) continue;
  check(r.missing.length === 0, '骨骼都找得到', r.missing);
  check(r.hit === 10, '判定盒 10 个', r.hit);
  check(['Idle', 'Walk', 'Run'].every((c) => r.clips.includes(c)), '有 Idle / Walk / Run 动画', r.clips);
  check(r.headY > 1.45 && r.headY < 1.85, '头骨离地 1.45–1.85 米（真人尺寸）', r.headY);
  check(r.lLegX < 0 && r.rLegX > 0, '面朝 -Z：左大腿根在 -X、右大腿根在 +X', [r.lLegX, r.rLegX]);
  check(r.jump < 30, '动画两帧之间没有突变（相邻采样转角 < 30°）', [r.jump, r.jumpAt]);
  check(r.gait.run.speed > 3 && r.gait.run.speed < 6.5 && r.gait.walk.speed > 1 && r.gait.walk.speed < 2.5, '量出的走 / 跑速度正常（走 1–2.5、跑 3–6.5 m/s）', [r.gait.walk.speed, r.gait.run.speed]);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}${s.key}.jpg`, type: 'jpeg', quality: 85 });
}

check(skins.length >= 5, 'loadout.npc 至少 5 个形象', skins.length);
await g.close();
console.log(fails ? `${fails} 项失败` : '全部通过');
process.exit(fails ? 1 : 0);
