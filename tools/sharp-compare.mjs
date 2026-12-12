#!/usr/bin/env node
// 同一机位的近景对比图（#301）：贴图做法这类"近看清不清楚"的改动，几种做法各截一张，机位和光照完全一样。
// 默认按基准机器的 4K 屏（3840 × 2160）截；软件渲染一张要几十秒，在执行机上跑：
//   tools/run.sh node tools/sharp-compare.mjs --variants tmp-sharp/variants.json [--size 3840x2160] [--views wall,deck] [--out sharp]
// variants.json：[{ "name": "a-now", "files": { "props/central-platform.glb": "tmp-sharp/a.glb" }, "graphics": { "propAnisotropy": 1 } }, ...]（只要当前的样子就写 [{ "name": "now" }]）
//   files：地址以键结尾的请求换成这个本地文件（相对仓库根；执行机只同步没被 gitignore 的文件，临时文件别放 tools/out/）
//   graphics：进游戏前合并进 Game.Config.graphics（一层深的对象按键合并）
// 输出 tools/out/<out>/<机位>__<做法>.png（执行机上跑的拷回 tools/out/<机器>/<out>/）
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { startServer, GL_ARGS, ROOT, OUT } from './lib/game-page.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d; };
const [width, height] = arg('size', '3840x2160').split('x').map(Number);
const variants = JSON.parse(fs.readFileSync(path.resolve(ROOT, arg('variants')), 'utf8'));
const dir = path.join(OUT, arg('out', 'sharp'));
fs.mkdirSync(dir, { recursive: true });

// 机位：pos 是脚底位置，look 是看向的点（世界坐标，米）。中央平台在原点，台子 x ±2.85、z ±3.65、高 1.4
const VIEWS = {
  wall: { pos: [0.3, 0, 4.65], look: [0.3, 0.95, 3.65], note: '站在台子侧面 1 米外正对墙面' },
  graze: { pos: [-2.2, 0, 4.15], look: [1.5, 0.9, 3.65], note: '贴着墙顺着看（斜视角）' },
  near: { pos: [1.6, 0, 4.15], look: [1.3, 1.05, 3.65], note: '离墙半米看台沿' },
  deck: { pos: [0, 1.4, 1.5], look: [0.5, 1.4, -0.6], note: '站在台上低头看台面' },
  far: { pos: [6.5, 0, 9.5], look: [0, 1.2, 0], note: '十来米外看整个平台（看平铺的重复感、贴片的整体分布）' },
  north: { pos: [-0.5, 0, -8.2], look: [0, 0.9, -3.65], note: '正对北面墙，四五米外' },
};
const views = arg('views', Object.keys(VIEWS).join(',')).split(',');

let bad = 0;
const { server, port } = await startServer();
for (const v of variants) {
  const browser = await chromium.launch({ args: GL_ARGS });
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(600000);
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  for (const [suffix, file] of Object.entries(v.files || {})) {
    const body = fs.readFileSync(path.resolve(ROOT, file));
    await page.route((u) => u.pathname.endsWith(suffix), (r) => r.fulfill({ body, contentType: 'application/octet-stream' }));
  }
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.Game && Game.Main && Game.Main.ready);
  await page.evaluate((g) => {
    const G = Game.Config.graphics;
    for (const [k, val] of Object.entries(g || {})) G[k] = val && typeof val === 'object' && !Array.isArray(val) ? { ...G[k], ...val } : val;
    return Game.Main.load('range').then((game) => game.ui.goHome());
  }, v.graphics);
  await page.waitForFunction(() => window.game && window.game.startMode);
  await page.evaluate(() => {
    game.startMode('range');
    game.ui.show(null);
    game.input.locked = false;
    game.weaponScene.visible = false;                       // 只比场景，不要枪和 HUD
    document.getElementById('hud').style.display = 'none';
  });
  for (const name of views) {
    const view = VIEWS[name];
    await page.evaluate(({ pos, look }) => {
      const pl = game.player, cam = game.camera;
      pl.position.set(...pos);
      pl.update(0, game.input); cam.updateMatrixWorld();
      const dx = look[0] - cam.position.x, dy = look[1] - cam.position.y, dz = look[2] - cam.position.z;
      pl.yaw = Math.atan2(-dx, -dz);
      pl.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      pl.update(0, game.input); cam.updateMatrixWorld();
      // 等真实循环用新机位画完两帧
      return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(res))));
    }, view);
    const file = path.join(dir, `${name}__${v.name}.png`);
    await page.screenshot({ path: file });
    console.log('截图', path.relative(ROOT, file), view.note);
  }
  const tex = await page.evaluate(() => game.renderer.info.memory.textures);
  console.log(v.name, '显存里的贴图数', tex, problems.length ? '问题: ' + problems.slice(0, 3).join(' | ') : '问题: 0');
  bad += problems.length;
  await browser.close();
}
server.close();
process.exit(bad ? 1 : 0);
