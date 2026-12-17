#!/usr/bin/env node
// 渲染耗时（#271）：对决地图里几个固定机位，NPC 藏起来，每个机位连续画 N 帧（世界 + 手里的枪，和 main.js 一样两遍），
// 每帧用 readPixels 等 GPU 画完再计时。四个机位轮流量 PASSES 遍（每遍每个机位 FRAMES 帧取中位数），每个机位取各遍里最小的：
// 实测 Colab T4 上同一个机位有时 5 ~ 6 ms、有时 9 ~ 10 ms（显卡忽快忽慢），干扰只会让它变慢，取最小的最稳。不跑游戏逻辑、不受 NPC 走位影响，前后比比 verify 的帧率稳得多。
// 只在真 GPU 上有意义：Colab（tools/colab/fps.sh 调用，DS_GPU=nvidia）；开发机、astra 是软件渲染，数字只能看个大概。
// 用法：node tools/render-bench.mjs [--frames 60] [--passes 5] [--json 输出文件]
import fs from 'node:fs';
import { chromium } from 'playwright';
import { startServer, GL_ARGS } from './lib/game-page.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const FRAMES = +arg('frames', 60), PASSES = +arg('passes', 5), JSON_OUT = arg('json');

const { server, port } = await startServer();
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

const out = await page.evaluate(([FRAMES, PASSES]) => {
  game.startMode('duel');
  game.ui.show(null);
  game.input.locked = false;
  for (const b of game.bots.bots) b.model.root.visible = false;
  const W = game.world, pl = game.player, R = game.renderer, gl = R.getContext();
  const px = new Uint8Array(4);
  const draw = () => {
    R.clear(); R.render(game.scene, game.camera);
    R.clearDepth(); R.render(game.weaponScene, game.weaponCamera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);   // 等 GPU 画完
  };
  // 机位和 tools/tests/perf-budget.mjs 一样
  const spots = [
    ['出生点朝中央', W.spawns[0].x, W.spawns[0].z, 0],
    ['中央平台旁', 3, 6, 0.8],
    ['北边朝南', 0, -20, Math.PI],
    ['东道朝西', 15, 0, Math.PI / 2],
  ];
  const res = spots.map(([name]) => ({ name, passes: [] }));
  for (let p = 0; p < PASSES; p++) {
    spots.forEach(([, x, z, yaw], k) => {
      pl.position.set(x, 0, z); pl.yaw = yaw; pl.pitch = -0.05; pl.update(0, game.input);
      game.camera.updateMatrixWorld();
      for (let i = 0; i < (p === 0 ? 20 : 3); i++) draw();   // 预热：第一遍编译着色器、上传贴图
      const t = [];
      for (let i = 0; i < FRAMES; i++) { const t0 = performance.now(); draw(); t.push(performance.now() - t0); }
      t.sort((a, b) => a - b);
      res[k].passes.push(+t[Math.floor(t.length / 2)].toFixed(2));
    });
  }
  for (const r of res) r.ms = Math.min(...r.passes);
  const d = gl.getExtension('WEBGL_debug_renderer_info');
  return { gpu: d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : '?', spots: res };
}, [FRAMES, PASSES]);

for (const s of out.spots) console.log(`机位 ${s.name.padEnd(8)} ${s.ms} ms（各遍 ${s.passes.join(' / ')}）`);
const total = +out.spots.reduce((a, s) => a + s.ms, 0).toFixed(2);
console.log(`合计 ${total} ms（四个机位之和）`);
console.log(`渲染器: ${out.gpu}`);
if (problems.length) console.log('报错:', problems.slice(0, 3).join(' | '));
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ ...out, total, problems }, null, 2));
await browser.close(); server.close();
process.exit(problems.length ? 1 : 0);
