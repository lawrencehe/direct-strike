// 复现沙袋墙"移动时黑色残影"（#133）：画布按 60 帧录像，边录边左右平移 / 转头
// 用法：tools/mac.sh node tools/tests/sandbag-ghost-rec.mjs（要真 GPU；Mac 暂时下线，#271），视频在 tools/out/tests/sandbag-ghost/*.webm
import fs from 'node:fs';
import path from 'node:path';
import { openGame, OUT } from '../lib/game-page.mjs';

const dir = path.join(OUT, 'tests/sandbag-ghost');
fs.mkdirSync(dir, { recursive: true });
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
await p.evaluate(() => {
  game.startMode('duel'); game.ui.show(null); game.input.locked = true;
  for (const n of (game.npcs || [])) { if (n.position) n.position.set(0, -50, 0); }
});
async function place(x, z, yaw, pitch = 0) {
  await p.evaluate(([x, z, yaw, pitch]) => {
    const pl = game.player; pl.position.set(x, 0, z); pl.velocity && pl.velocity.set(0, 0, 0); pl.yaw = yaw; pl.pitch = pitch; pl.protect = 999; pl.health = 100;
  }, [x, z, yaw, pitch]);
  await p.waitForTimeout(800);
}
const startRec = () => p.evaluate(() => {
  const c = game.renderer.domElement;
  const s = c.captureStream(60);
  const r = new MediaRecorder(s, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 40e6 });
  window.__chunks = []; r.ondataavailable = (e) => window.__chunks.push(e.data); r.start(); window.__rec = r;
});
const stopRec = async (name) => {
  const b64 = await p.evaluate(() => new Promise((res) => {
    window.__rec.onstop = async () => { const buf = await new Blob(window.__chunks).arrayBuffer(); let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); res(btoa(s)); };
    window.__rec.stop();
  }));
  fs.writeFileSync(path.join(dir, name + '.webm'), Buffer.from(b64, 'base64'));
  console.log('录像', name);
};
const views = [['sb9', -3.8, 15.5, Math.PI, -0.15], ['sb2', -13.5, -8, Math.PI / 2, -0.1]];   // 南排 SB9、西道 SB2（出生点的高墙换成了砖墙，#283）
for (const [name, x, z, yaw, pitch] of views) {
  await place(x, z, yaw, pitch);
  await startRec();
  await p.waitForTimeout(300);
  await p.keyboard.down('KeyD'); await p.waitForTimeout(700); await p.keyboard.up('KeyD');
  await p.keyboard.down('KeyA'); await p.waitForTimeout(1400); await p.keyboard.up('KeyA');
  await p.keyboard.down('KeyD'); await p.waitForTimeout(700); await p.keyboard.up('KeyD');
  // 转头：每帧转一点，像鼠标甩
  await p.evaluate(() => new Promise((r) => { let n = 0; const f = () => { game.player.yaw += (n < 30 ? 0.02 : -0.02); if (++n < 60) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); }));
  await p.waitForTimeout(300);
  await stopRec(name);
}
console.log('problems', JSON.stringify(g.problems.slice(0, 5)));
await g.close();
