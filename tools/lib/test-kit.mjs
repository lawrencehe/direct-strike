// 测试脚本的公共部分（#180）：PASS / FAIL 计数，和按固定步长推进游戏的 tick（顺序和 js/main.js 的游戏循环一样）。
// 老测试各自写了一份，新测试用这里的：
//   import { openGame } from '../lib/game-page.mjs';
//   import { checker, installTick, done } from '../lib/test-kit.mjs';
//   const g = await openGame(); const p = g.page; const kit = checker(), { check } = kit;
//   await installTick(p);                    // 页面里有 tick(秒)、press(键)、hold(键)、release(键)、aim(x, y, z)
//   ...
//   await done(g, kit);                      // 查控制台报错、关浏览器、按结果退出
// 页面里不要设 input.locked = true：那样真实的 requestAnimationFrame 循环也会推进游戏，和 tick 叠加（docs/testing.md）。

export function checker() {
  let fails = 0;
  const check = (ok, name, v) => {
    if (!ok) fails++;
    console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v));
  };
  return { check, fails: () => fails };
}

export async function installTick(p) {
  await p.evaluate(() => {
    // press：按一下（这一帧"刚按下"且按着，推完一帧松开）；hold / release：一直按着 / 松开
    window._tap = [];
    window.press = (c) => { game.input.pressed.add(c); game.input.down.add(c); _tap.push(c); };
    window.hold = (c) => game.input.down.add(c);
    window.release = (c) => game.input.down.delete(c);
    window.simTime = 0;
    window.tick = (sec, step = 1 / 60) => {
      const { player, weapon, economy, bots, grenades, hud, input, camera, world, targets } = game;
      for (let t = 0; t < sec - 1e-9; t += step) {
        simTime += step;
        player.extraColliders = bots.aliveBoxes();
        if (player.alive) {
          economy.update(step);   // 在 player、weapon 之前（main.js 同）
          player.update(step, input);
          camera.updateMatrixWorld();
          weapon.update(step, input);
        } else {
          player.updateDead(step);
          input.consumeMouse();
        }
        if (!bots.active) for (const tg of targets) tg.update(step, simTime);   // 训练场（对决、波次里 bots 是开着的）
        bots.update(step);
        grenades.update(step);
        world.update(step);
        hud.showStats(input.isAction('scoreboard'));
        hud.update(step, player);
        input.endFrame();
        for (const c of _tap.splice(0)) input.down.delete(c);
      }
    };
    // 枪口（镜头）对准世界里的一点：改玩家的 yaw / pitch，再推一个 0 秒的 update 让镜头跟上
    window.aim = (x, y, z) => {
      const pl = game.player, cam = game.camera;
      pl.update(0, game.input); cam.updateMatrixWorld();
      const dx = x - cam.position.x, dy = y - cam.position.y, dz = z - cam.position.z;
      pl.yaw = Math.atan2(-dx, -dz);
      pl.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      pl.update(0, game.input); cam.updateMatrixWorld();
    };
  });
}

export async function done(g, kit, { ignore = [] } = {}) {
  const problems = g.problems.filter((x) => !ignore.some((re) => re.test(x)));
  kit.check(problems.length === 0, '控制台没有报错', problems.slice(0, 3));
  await g.close();
  console.log(kit.fails() ? `失败 ${kit.fails()} 项` : '全部通过');
  process.exit(kit.fails() ? 1 : 0);
}
