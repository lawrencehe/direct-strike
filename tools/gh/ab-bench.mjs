#!/usr/bin/env node
// 基准和当前交替量渲染开销（#284）：两个浏览器同时开着两份代码（当前 = 这个仓库，基准 = --base 目录），
// 对决地图里 4 个固定机位（和 render-bench.mjs、perf-budget 一样，NPC 藏起来），一个机位这边画 30 帧、马上那边画 30 帧，来回很多轮。
// 每轮算一次"当前 ÷ 基准"，取各轮的中位数。为什么这样量：GitHub 的 Mac 是和别人共用物理机的虚拟机，忙闲一阵一阵的，
// 先整段跑完基准再整段跑当前（render-bench 的做法），两段碰上的忙闲不一样，同一份代码能差 15%；隔一秒就换边，两边碰上的忙闲几乎一样，比值就稳了。
// 两边用的都是这边的工具（同一把尺子），只有游戏代码和资源不同。游戏自己的循环停掉（不让闲着的那边一直画，抢显卡）。
// 用法：node tools/gh/ab-bench.mjs --base ../base [--rounds 20] [--frames 30] [--json 输出]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { startServer, GL_ARGS, ROOT } from '../lib/game-page.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const BASE = path.resolve(arg('base', '../base')), ROUNDS = +arg('rounds', 20), FRAMES = +arg('frames', 30), JSON_OUT = arg('json');

async function open(root) {
  const { server, port } = await startServer(root);
  const browser = await chromium.launch({ args: GL_ARGS });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(180000);
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => window.Game && Game.Main && Game.Main.ready);
  await page.evaluate(() => Game.Main.load('duel'));
  await page.waitForFunction(() => window.game && window.game.startMode);
  await page.waitForLoadState('networkidle').catch(() => {});
  const gpu = await page.evaluate(() => {
    game.startMode('duel');
    game.ui.show(null);
    game.input.locked = false;
    for (const b of game.bots.bots) b.model.root.visible = false;
    window.requestAnimationFrame = () => 0;   // 游戏循环画完这一帧就停
    const W = game.world, pl = game.player, R = game.renderer, gl = R.getContext();
    const px = new Uint8Array(4);
    const spots = [
      ['出生点朝中央', W.spawns[0].x, W.spawns[0].z, 0],
      ['中央平台旁', 3, 6, 0.8],
      ['北边朝南', 0, -20, Math.PI],
      ['东道朝西', 15, 0, Math.PI / 2],
    ];
    const draw = () => {
      R.clear(); R.render(game.scene, game.camera);
      R.clearDepth(); R.render(game.weaponScene, game.weaponCamera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);   // 等 GPU 画完
    };
    // 量一个机位：先画 3 帧（换机位后的缓存），再量 n 帧取中位数
    window.__bench = (k, n) => {
      const [, x, z, yaw] = spots[k];
      pl.position.set(x, 0, z); pl.yaw = yaw; pl.pitch = -0.05; pl.update(0, game.input);
      game.camera.updateMatrixWorld();
      for (let i = 0; i < 3; i++) draw();
      const t = [];
      for (let i = 0; i < n; i++) { const t0 = performance.now(); draw(); t.push(performance.now() - t0); }
      t.sort((a, b) => a - b);
      return t[Math.floor(t.length / 2)];
    };
    window.__spots = spots.map((s) => s[0]);
    const d = gl.getExtension('WEBGL_debug_renderer_info');
    return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : '?';
  });
  // 预热：每个机位画 20 帧（编译着色器、上传贴图）
  for (let k = 0; k < 4; k++) await page.evaluate((k) => window.__bench(k, 20), k);
  return { page, gpu, problems, close: async () => { await browser.close(); server.close(); } };
}

if (!fs.existsSync(path.join(BASE, 'index.html'))) { console.error('基准目录不对：' + BASE); process.exit(2); }
const sides = { base: await open(BASE), head: await open(ROOT) };
const names = await sides.head.page.evaluate(() => window.__spots);
const ms = { base: names.map(() => []), head: names.map(() => []) };
for (let r = 0; r < ROUNDS; r++) {
  for (let k = 0; k < names.length; k++) {
    const order = (r + k) % 2 ? ['head', 'base'] : ['base', 'head'];   // 先后也轮换
    for (const s of order) ms[s][k].push(+(await sides[s].page.evaluate(([k, n]) => window.__bench(k, n), [k, FRAMES])).toFixed(3));
  }
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const pct = (x) => +((x - 1) * 100).toFixed(1);
const spots = names.map((name, k) => {
  const ratios = ms.head[k].map((h, r) => h / ms.base[k][r]);
  return { name, base: +med(ms.base[k]).toFixed(2), head: +med(ms.head[k]).toFixed(2), diffPct: pct(med(ratios)) };
});
const totRatios = Array.from({ length: ROUNDS }, (_, r) => names.reduce((a, _, k) => a + ms.head[k][r], 0) / names.reduce((a, _, k) => a + ms.base[k][r], 0));
// 误差：各轮合计比值的四分位距（中间一半的轮落在这个范围），越小越稳
const total = { diffPct: pct(med(totRatios)), iqrPct: +((q(totRatios, 0.75) - q(totRatios, 0.25)) * 100).toFixed(1) };
for (const s of spots) console.log(`机位 ${s.name.padEnd(8)} 基准 ${s.base} ms → 当前 ${s.head} ms（${s.diffPct > 0 ? '+' : ''}${s.diffPct}%）`);
console.log(`合计 ${total.diffPct > 0 ? '+' : ''}${total.diffPct}%（各轮比值的四分位距 ${total.iqrPct}%），${ROUNDS} 轮 × ${FRAMES} 帧`);
console.log(`渲染器: ${sides.head.gpu}`);
const problems = [...sides.base.problems.map((p) => '基准：' + p), ...sides.head.problems.map((p) => '当前：' + p)];
if (problems.length) console.log('报错:', problems.slice(0, 3).join(' | '));
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ gpu: sides.head.gpu, rounds: ROUNDS, frames: FRAMES, spots, total, totRatios: totRatios.map((x) => +x.toFixed(4)), ms, problems }, null, 2));
await sides.base.close(); await sides.head.close();
process.exit(problems.length ? 1 : 0);
