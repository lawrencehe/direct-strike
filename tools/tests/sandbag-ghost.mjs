// 复现沙袋墙"移动时黑色残影"（#133）：站在沙袋墙前左右平移 / 转头，连续截图
// 用法：tools/mac.sh node tools/tests/sandbag-ghost.mjs（要真 GPU；Mac 暂时下线，#271）
import fs from 'node:fs';
import path from 'node:path';
import { openGame, OUT } from '../lib/game-page.mjs';

const dir = path.join(OUT, 'tests/sandbag-ghost');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
const info = await p.evaluate(() => {
  game.startMode('duel'); game.ui.show(null); game.input.locked = true;
  // NPC 挪远，别打扰
  for (const n of (game.npcs || [])) { if (n.position) n.position.set(0, -50, 0); if (n.mesh) n.mesh.visible = false; }
  return { gl: game.renderer.getContext().getParameter(0x1F01), dbg: (() => { const gl = game.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; })(), pr: game.renderer.getPixelRatio() };
});
console.log('renderer', JSON.stringify(info));

async function place(x, z, yaw, pitch = 0) {
  await p.evaluate(([x, z, yaw, pitch]) => {
    const pl = game.player; pl.position.set(x, 0, z); pl.velocity && pl.velocity.set(0, 0, 0); pl.yaw = yaw; pl.pitch = pitch; pl.protect = 999; pl.health = 100;
  }, [x, z, yaw, pitch]);
  await p.waitForTimeout(1200);
}
async function burst(name, n, action) {
  for (let i = 0; i < n; i++) {
    if (action) await action(i);
    const f = path.join(dir, `${name}-${String(i).padStart(2, '0')}.png`);
    await p.screenshot({ path: f });
  }
  console.log('截图', name, n);
}

// 场景 1：南排中间 SB1（0, 14），站在南边 3 米看北，左右平移
const views = [
  ['sb1', 0, 17, 0, -0.15],
  ['sb4', 0, 21.8, 0, -0.1],      // 南中出生点的两层高墙，从出生点看
  ['sb2', -13, -8, Math.PI / 2, -0.1], // 西道，从东边看
];
for (const [name, x, z, yaw, pitch] of views) {
  await place(x, z, yaw, pitch);
  await burst(name + '-still', 2);
  await p.keyboard.down('KeyD');
  await burst(name + '-strafeR', 8);
  await p.keyboard.up('KeyD');
  await p.keyboard.down('KeyA');
  await burst(name + '-strafeL', 8);
  await p.keyboard.up('KeyA');
  await place(x, z, yaw, pitch);
  await p.keyboard.down('KeyW');
  await burst(name + '-fwd', 6);
  await p.keyboard.up('KeyW');
  // 转头：每张截图前转 0.05 弧度
  await place(x, z, yaw, pitch);
  await burst(name + '-turn', 8, () => p.evaluate(() => { game.player.yaw += 0.05; }));
}
const fps = await p.evaluate(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => { if (++n < 60) requestAnimationFrame(f); else r(60000 / (performance.now() - t)); }; requestAnimationFrame(f); }));
console.log('fps', fps.toFixed(1));
console.log('problems', JSON.stringify(g.problems.slice(0, 5)));
await g.close();
