// 玩家移动的回归测试（#180）：走、跑、蹲、跳、撞墙，数值读 config.js 的 player
//   1. 走路 / 奔跑（CapsLock）/ 慢走（Shift，#277）/ 下蹲（Ctrl，#277）的速度和 walkSpeed / sprintSpeed / slowWalkSpeed / crouchSpeed 一致
//   2. 下蹲：眼睛高度从 eyeHeight 降到 crouchEyeHeight，松开站起来
//   3. 跳：最高约 jumpSpeed² / 2g，落回地面
//   4. 撞集装箱：停在箱壁外（身体半宽），不穿过去
// 用法（在仓库根目录）：node tools/tests/player-move.mjs
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick, done } from '../lib/test-kit.mjs';

const g = await openGame({ width: 960, height: 540 });
const p = g.page;
const kit = checker(), { check } = kit;
await installTick(p);
await p.evaluate(() => {
  game.ui.show(null);
  game.input.locked = false;
  game.startMode('duel');
  for (const b of game.bots.bots) { b.pos.set(30, 0, 30); b.updateBox(); b.update = () => false; }   // NPC 挪到地图外
  // 南北中路（x = 0）：SB1 拆成两边的 SB9、SB10 以后（#224），从南边往北到中央平台前二十来米没有遮挡（以前用 x = 5.7，现在被 SB10 挡住）
  window.placeAt = (x, z, yaw = 0) => {
    const pl = game.player;
    pl.position.set(x, 0, z); pl.velocity.set(0, 0, 0); pl.yaw = yaw; pl.pitch = 0;
    for (const k of [...game.input.down]) game.input.down.delete(k);
    tick(0.3);
  };
  window.speedWith = (keys) => {
    placeAt(0, 21);
    for (const k of keys) hold(k);
    hold('KeyW');
    tick(0.5);   // 起步、下蹲过渡
    const z0 = game.player.position.z;
    tick(0.5);
    const v = (z0 - game.player.position.z) / 0.5;
    const eye = game.camera.position.y - game.player.position.y;
    for (const k of [...keys, 'KeyW']) release(k);
    return { v: +v.toFixed(2), eye: +eye.toFixed(2) };
  };
});

const C = await p.evaluate(() => Game.Config.player);
// 1. 速度
const walk = await p.evaluate(() => speedWith([]));
check(Math.abs(walk.v - C.walkSpeed) < C.walkSpeed * 0.05, `走路 ${C.walkSpeed} m/s`, walk);
const sprint = await p.evaluate(() => speedWith(['CapsLock']));
check(Math.abs(sprint.v - C.sprintSpeed) < C.sprintSpeed * 0.05, `奔跑（CapsLock）${C.sprintSpeed} m/s`, sprint);
const slow = await p.evaluate(() => speedWith(['ShiftLeft']));
check(Math.abs(slow.v - C.slowWalkSpeed) < C.slowWalkSpeed * 0.05, `慢走（Shift）${C.slowWalkSpeed} m/s`, slow);
const slowSprint = await p.evaluate(() => speedWith(['ShiftLeft', 'CapsLock']));
check(Math.abs(slowSprint.v - C.slowWalkSpeed) < C.slowWalkSpeed * 0.05, 'Shift 和 CapsLock 一起按：慢走优先', slowSprint);
const crouch = await p.evaluate(() => speedWith(['ControlLeft']));
check(Math.abs(crouch.v - C.crouchSpeed) < C.crouchSpeed * 0.05, `下蹲走 ${C.crouchSpeed} m/s`, crouch);

// 2. 蹲下 / 站起的眼睛高度（站着不动量，不带走路的镜头晃动）
const eyes = await p.evaluate(() => {
  placeAt(0, 21);
  const stand = game.camera.position.y - game.player.position.y;
  hold('ControlLeft'); tick(0.5);
  const down = game.camera.position.y - game.player.position.y;
  release('ControlLeft'); tick(0.5);
  const up = game.camera.position.y - game.player.position.y;
  return [stand, down, up].map((v) => +v.toFixed(3));
});
check(Math.abs(eyes[0] - C.eyeHeight) < 0.02 && Math.abs(eyes[1] - C.crouchEyeHeight) < 0.02 && Math.abs(eyes[2] - C.eyeHeight) < 0.02,
  `眼睛高度：站 ${C.eyeHeight} → 蹲 ${C.crouchEyeHeight} → 站`, eyes);

// 3. 跳
const jump = await p.evaluate(() => {
  placeAt(0, 21);
  press('Space');
  let top = 0, landed = false, air = 0;
  for (let i = 0; i < 120; i++) {
    tick(1 / 60);
    top = Math.max(top, game.player.position.y);
    if (!game.player.onGround) air += 1 / 60;
    else if (air > 0) landed = true;
  }
  return { top: +top.toFixed(3), air: +air.toFixed(2), landed, y: +game.player.position.y.toFixed(3) };
});
const want = C.jumpSpeed ** 2 / (2 * C.gravity);
check(Math.abs(jump.top - want) < 0.06 && jump.landed && Math.abs(jump.y) < 0.01, `跳起最高约 ${want.toFixed(2)} 米，落回地面`, jump);

// 4. 撞集装箱：从 C1 南面 3 米外往北走 2 秒
const wall = await p.evaluate(() => {
  const c = game.world.map.layout.objects.find((o) => o.id === 'C1');
  const d = c.alongZ ? 6 : 2.44;
  const face = c.z + d / 2;
  placeAt(c.x + 1.5, face + 3);   // 偏东 1.5 米，离 C1 南面西头的梯子远一点
  hold('KeyW'); tick(2); release('KeyW');
  return { gap: +(game.player.position.z - face).toFixed(3), r: Game.Config.player.radius, c: [c.x, c.z, c.alongZ] };
});
check(wall.gap > wall.r - 0.02 && wall.gap < wall.r + 0.1, '撞上集装箱：停在箱壁外，不穿过去', wall);

await done(g, kit);
