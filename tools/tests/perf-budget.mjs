// 性能预算（#180）：超了就失败，上线前（ship.sh 跑回归测试）拦下来。在全跑里自动跑。
//   1. 首次下载：打开网页（首页）请求了哪些文件；点"进入战斗"（对决）又请求了哪些。按文件原大小加起来（线上 gzip 后更小，偏保守），
//      清单 manifest.json 是现算的，不算
//   2. 三角面、绘制次数：对决里几个固定机位各画一帧，取最大的（世界 + 手里的枪两遍加起来）
//   3. 帧率：只在 Mac 上查：Mac mini（真 GPU，暂时下线）、GitHub 执行机（虚拟 M1，门槛单独定，#284）；Colab 的 T4 是真 GPU 但 2 核 CPU、数字跳得厉害，只打印（比帧率用 tools/colab/fps.sh，#271）；
//      开发机、astra 是软件渲染，数字没意义，只打印
// 上限 = 现在的数 + 一些余量。真要加东西超了预算：先想办法省（压缩、减面、合并绘制），省不下来再和负责人商量调上限，
// 改了上限写进提交说明（docs/testing.md 的"性能预算"）。
// 用法（在仓库根目录）：node tools/tests/perf-budget.mjs        在执行机上：tools/run.sh node tools/tests/perf-budget.mjs
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { startServer, GL_ARGS, ROOT } from '../lib/game-page.mjs';

// 定上限时（v0.71）的实测：打开网页 1538 KB；进入对决 22219 KB（最大的是 SG 手枪、沙袋、M4、水泥贴图、环境光 HDR，各 1.5 ~ 2 MB）；
// 三角面 54 ~ 56 万、绘制 420 ~ 435 次（最多的是出生点朝中央那个机位）；Mac 上 60 帧（无头浏览器封顶 60）。
// #224 起量三角面时不算 NPC（见下面），当时实测出生点朝中央 56.8 万（沙袋墙减面后）
// #238 弹药箱、油桶、手枪 / SG / M4 减面，货斗的货不投阴影：64.5 万 → 38.0 万，上限跟着收紧到 45 万（明细 docs/performance.md）
// #301 以基础款 M3 / 16 GB 为基准机器：下载 150 MB、三角面 150 万、绘制 1000 次（docs/decisions.md 的"基准机器"）
const BUDGET = {
  homeKB: 1800,       // 打开网页（到首页能点）下载的总量
  battleKB: 150000,   // 点"进入战斗"（对决）再下载的总量，含开打后后台预载的其余 NPC 形象。负责人定 150 MB（#301，原来 50 MB，#222）：是上限不是目标，体积花在值得的地方
  tris: 1500000,      // 一帧最多多少个三角面。150 万是按基准机器（基础款 M3）定的临时数（#301，原来 45 万）：真机录像在 4K 下 30 万面稳 60 帧，显卡余量没量出来，量过再校准
  calls: 1000,        // 一帧最多多少次绘制（#301，原来 500）：基准机器上 425 次时每帧 CPU 只用 1.3 毫秒
  macFps: 50,         // Mac mini 上对决里的平均帧率不低于
  ghMacFps: 10,       // GitHub 执行机（虚拟 M1、和别人共用硬件）上不低于：实测 16.8，机器之间能差 70%，只拦成倍的退步（#284）
};

let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

const { server, port } = await startServer();
const browser = await chromium.launch({ args: GL_ARGS });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(180000);
// 记请求过的文件，按磁盘上的大小算（读响应正文是异步的，会算进下一段，数字不稳）
let files = new Set();
const problems = [];
page.on('request', (r) => { const u = new URL(r.url()); if (u.hostname === '127.0.0.1') files.add(decodeURIComponent(u.pathname)); });
page.on('response', (r) => { if (r.status() >= 400) problems.push(`http ${r.status()} ${r.url()}`); });
const kb = (set) => Math.round([...set].reduce((s, f) => {
  const p = path.join(ROOT, f === '/' ? 'index.html' : f);
  return s + (f !== '/assets/manifest.json' && fs.existsSync(p) && fs.statSync(p).isFile() ? fs.statSync(p).size : 0);
}, 0) / 1024);
page.on('pageerror', (e) => problems.push(e.message));
const settle = () => page.waitForLoadState('networkidle').catch(() => {});

// 1. 下载量
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.Game && Game.Main && Game.Main.ready);
await settle();
const homeKB = kb(files);
const homeFiles = files;
files = new Set();
await page.evaluate(() => Game.Main.load('duel'));
await page.waitForFunction(() => window.game && window.game.startMode);
await settle();
for (const f of homeFiles) files.delete(f);
const battleKB = kb(files);
const big = [...files].map((f) => [f, kb(new Set([f]))]).sort((a, b) => b[1] - a[1]).slice(0, 5);
console.log('进入对决下载最大的几个（KB）', JSON.stringify(big));
check(homeKB <= BUDGET.homeKB, `打开网页下载 ≤ ${BUDGET.homeKB} KB`, homeKB);
check(battleKB <= BUDGET.battleKB, `进入对决再下载 ≤ ${BUDGET.battleKB} KB`, battleKB);

// 2. 三角面、绘制次数：几个机位各画一帧（和 main.js 一样画两遍：世界、手里的枪）
// 量的时候把 NPC 藏起来（#224）：对决里 NPC 出生点随机，进不进镜头一个人加阴影差 6 万多面，同一份代码量出 60.7 万 ~ 67.4 万，
// 时过时不过；这一项只管地图和手里的枪，NPC 的开销不随地图改动变
const views = await page.evaluate(() => {
  game.startMode('duel');
  game.ui.show(null);
  game.input.locked = false;
  for (const b of game.bots.bots) b.model.root.visible = false;
  const W = game.world, pl = game.player, R = game.renderer, info = R.info;
  const spots = [
    ['出生点朝中央', W.spawns[0].x, W.spawns[0].z, 0],
    ['中央平台旁', 3, 6, 0.8],
    ['北边朝南', 0, -20, Math.PI],
    ['东道朝西', 15, 0, Math.PI / 2],
  ];
  const out = [];
  info.autoReset = false;
  for (const [name, x, z, yaw] of spots) {
    pl.position.set(x, 0, z); pl.yaw = yaw; pl.pitch = -0.05; pl.update(0, game.input);
    game.camera.updateMatrixWorld();
    info.reset();
    R.clear(); R.render(game.scene, game.camera);
    R.clearDepth(); R.render(game.weaponScene, game.weaponCamera);
    out.push({ name, tris: info.render.triangles, calls: info.render.calls });
  }
  info.autoReset = true;
  for (const b of game.bots.bots) b.model.root.visible = true;
  return out;
});
const maxTris = Math.max(...views.map((v) => v.tris)), maxCalls = Math.max(...views.map((v) => v.calls));
console.log('机位', JSON.stringify(views));
check(maxTris <= BUDGET.tris, `一帧三角面 ≤ ${BUDGET.tris}`, maxTris);
check(maxCalls <= BUDGET.calls, `一帧绘制次数 ≤ ${BUDGET.calls}`, maxCalls);

// 3. 帧率：真实循环跑 5 秒（锁定状态，游戏逻辑照常跑）
const fps = await page.evaluate(() => new Promise((resolve) => {
  game.startMode('duel'); game.ui.show(null); game.input.locked = true;
  let n = 0; const t0 = performance.now();
  const f = () => { n++; if (performance.now() - t0 < 5000) requestAnimationFrame(f); else resolve(+(n / ((performance.now() - t0) / 1000)).toFixed(1)); };
  requestAnimationFrame(f);
}));
const gpu = await page.evaluate(() => { const gl = game.renderer.getContext(), d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : '?'; });
const onGh = process.env.GITHUB_ACTIONS === 'true';
if (process.platform === 'darwin') check(fps >= (onGh ? BUDGET.ghMacFps : BUDGET.macFps), `${onGh ? 'GitHub 执行机' : 'Mac'} 上对决平均帧率 ≥ ${onGh ? BUDGET.ghMacFps : BUDGET.macFps}`, { fps, gpu });
else console.log(`帧率 ${fps}（${gpu}，${process.env.DS_GPU ? 'Colab，数字跳得厉害' : '软件渲染'}，不查）`);

check(problems.length === 0, '没有报错、没有请求失败', problems.slice(0, 3));
await browser.close(); server.close();
console.log(fails ? `失败 ${fails} 项` : '全部通过');
process.exit(fails ? 1 : 0);
