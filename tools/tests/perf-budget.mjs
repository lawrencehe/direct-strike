// 性能预算（#180）：超了就失败，上线前（ship.sh 跑回归测试）拦下来。在全跑里自动跑。
//   1. 首次下载：打开网页（首页）请求了哪些文件；点"进入战斗"（对决）又请求了哪些。按文件原大小加起来（线上 gzip 后更小，偏保守），
//      清单 manifest.json 是现算的，不算
//   2. 三角面、绘制次数：对决里几个固定机位各画一帧，取最大的（世界 + 手里的枪两遍加起来）
//   3. 帧率：只在 Mac mini 上查（真 GPU）；开发机、astra 是软件渲染，数字没意义，只打印
// 上限 = 现在的数 + 一些余量。真要加东西超了预算：先想办法省（压缩、减面、合并绘制），省不下来再和负责人商量调上限，
// 改了上限写进提交说明（docs/testing.md 的"性能预算"）。
// 用法（在仓库根目录）：node tools/tests/perf-budget.mjs        Mac 上：tools/mac.sh node tools/tests/perf-budget.mjs
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { startServer, GL_ARGS, ROOT } from '../lib/game-page.mjs';

// 定上限时（v0.71）的实测：打开网页 1538 KB；进入对决 22219 KB（最大的是 SG 手枪、沙袋、M4、水泥贴图、环境光 HDR，各 1.5 ~ 2 MB）；
// 三角面 54 ~ 56 万、绘制 420 ~ 435 次（NPC 形象和枪是随机的，每次略有不同；最多的是出生点朝中央那个机位）；Mac 上 60 帧（无头浏览器封顶 60）
const BUDGET = {
  homeKB: 1800,       // 打开网页（到首页能点）下载的总量
  battleKB: 50000,    // 点"进入战斗"（对决）再下载的总量，含开打后后台预载的其余 NPC 形象。负责人定 50 MB：现在的 FPS 动辄几百 MB，不必卡太紧（#222）
  tris: 700000,       // 一帧最多多少个三角面。量的是最坏情况（NPC 拿 M4、乌克兰士兵、站在镜头前，约 67.4 万）；负责人定 70 万（#225），M4 减面另开 issue
  calls: 500,         // 一帧最多多少次绘制
  macFps: 50,         // Mac mini 上对决里的平均帧率不低于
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
//    NPC 拿哪把主武器、是哪个形象、出生在哪都是随机的（M4 2.7 万面、AK 2500 面，加上阴影一帧差五万面），
//    以前随机到重的组合就偶发超预算（#225）。现在固定成最坏情况：NPC 能拿的每把主武器 × 每个形象都试，
//    每个机位都把 NPC 摆在镜头前 6 米，取最多的那一帧
const views = await page.evaluate(() => {
  const L = Game.Config.loadout;
  const rifles = Object.keys(L.rifle).filter((k) => L.rifle[k].npc !== false);
  const pistol = Object.keys(L.pistol)[0];
  const skins = Object.values(L.npc).map((n) => n.name);
  const realPick = game.bots.pickGuns;
  const W = game.world, pl = game.player, R = game.renderer, info = R.info;
  const spots = [
    ['出生点朝中央', W.spawns[0].x, W.spawns[0].z, 0],
    ['中央平台旁', 3, 6, 0.8],
    ['北边朝南', 0, -20, Math.PI],
    ['东道朝西', 15, 0, Math.PI / 2],
  ];
  const worst = {};
  info.autoReset = false;
  for (const rifle of rifles) for (const skin of skins) {
    game.bots.pickGuns = () => ({ rifle, pistol });
    let bot = null;
    for (let i = 0; i < 80; i++) {   // 形象只能随机挑：重开到是这个形象为止
      game.startMode('duel');
      bot = game.bots.bots[0];
      if (bot.model.label === skin) break;
    }
    game.ui.show(null);
    game.input.locked = false;
    for (const [name, x, z, yaw] of spots) {
      pl.position.set(x, 0, z); pl.yaw = yaw; pl.pitch = -0.05; pl.update(0, game.input);
      game.camera.updateMatrixWorld();
      bot.model.root.position.set(x - Math.sin(yaw) * 6, 0, z - Math.cos(yaw) * 6);   // yaw=0 朝 -z
      bot.model.root.updateMatrixWorld(true);
      info.reset();
      R.clear(); R.render(game.scene, game.camera);
      R.clearDepth(); R.render(game.weaponScene, game.weaponCamera);
      const v = { name, tris: info.render.triangles, calls: info.render.calls, npc: rifle + '/' + bot.model.label };
      if (!worst[name] || v.tris > worst[name].tris) worst[name] = v;
    }
  }
  info.autoReset = true;
  game.bots.pickGuns = realPick;
  return Object.values(worst);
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
if (process.platform === 'darwin') check(fps >= BUDGET.macFps, `Mac 上对决平均帧率 ≥ ${BUDGET.macFps}`, { fps, gpu });
else console.log(`帧率 ${fps}（${gpu}，软件渲染，不查）`);

check(problems.length === 0, '没有报错、没有请求失败', problems.slice(0, 3));
await browser.close(); server.close();
console.log(fails ? `失败 ${fails} 项` : '全部通过');
process.exit(fails ? 1 : 0);
