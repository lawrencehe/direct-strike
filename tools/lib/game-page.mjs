// 公共部分：起一个只监听本机的静态服务，再用无头 Chromium 打开游戏。
// 开发机和 astra 没有 GPU，WebGL 靠软件渲染，帧率没有意义；Colab 上（tools/colab/fps.sh）走 NVIDIA 显卡，是真 GPU（#271）。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { buildManifest } from '../build-manifest.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT = path.join(ROOT, 'tools/out');
// Chromium 的 WebGL 参数：DS_GPU=nvidia（Colab 的 NVIDIA 显卡，#271）走 ANGLE 的 GL/EGL 后端用系统的 NVIDIA EGL，
// 再关掉垂直同步和 60 帧上限，帧率能跑多少是多少，前后比才灵敏（要 __EGL_VENDOR_LIBRARY_FILENAMES 指到 NVIDIA 的 EGL，tools/colab/web_setup.py 写好）；
// macOS 用 Metal（真 GPU）；开发机（x86 Linux）用 Chromium 自带的 SwiftShader 软件渲染；
// ARM Linux（astra）上 SwiftShader 一画东西 GPU 进程就段错误（SEGV_ACCERR），改走系统 Mesa 的 llvmpipe（ANGLE 的 GL/EGL 后端），
// 要机器装了 mesa-libEGL、mesa-dri-drivers（#158）
export const GL_ARGS = process.env.DS_GPU === 'nvidia'
  ? ['--use-angle=gl-egl', '--use-gl=angle', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit']
  : process.platform === 'darwin'
  ? ['--use-angle=metal', '--ignore-gpu-blocklist']
  : process.arch === 'arm64'
    ? ['--use-angle=gl-egl', '--use-gl=angle', '--ignore-gpu-blocklist']
    : ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.json': 'application/json', '.ico': 'image/x-icon' };

// root：从哪个目录出文件（默认这个仓库；tools/gh/ab-bench.mjs 同时开基准和当前两个）
export function startServer(root = ROOT) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // 资源清单每次现算（线上由 deploy.sh 生成），测试走的是和线上一样的"清单 + 本地缓存"路径（#85）
    if (rel === '/assets/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(buildManifest(root)));
      return;
    }
    const file = path.join(root, rel === '/' ? 'index.html' : rel);
    // 防止 ../ 跳出项目目录
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end(); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

// mapFile：用这个文件代替游戏配置的地图，用来检查还没启用的新地图
export async function openGame({ width = 1280, height = 720, url, mapFile, cold = false } = {}) {
  const { server, port } = url ? { server: null, port: 0 } : await startServer();
  const browser = await chromium.launch({ args: GL_ARGS });
  const page = await browser.newPage({ viewport: { width, height } });
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`http ${r.status()}: ${r.url()}`); });
  page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()}`));
  // 软件渲染下首帧要编译所有着色器，可能要几十秒，所以超时放宽；这个耗时不代表真实玩家的体验。
  page.setDefaultTimeout(180000);
  const t0 = Date.now();
  // 地图请求带着资源清单的 ?v=哈希（#85），用正则匹配（glob 的 **/maps/*.json 匹配不到带查询串的地址，会悄悄用回原来的地图，#115）
  if (mapFile) await page.route(/\/maps\/[^/?]+\.json(\?|$)/, (r) => r.fulfill({ body: fs.readFileSync(mapFile), contentType: 'application/json' }));
  await page.goto(url || `http://127.0.0.1:${port}/`, { waitUntil: 'commit', timeout: 180000 });
  // 打开网页只建首页，点"进入战斗"才下载资源、创建游戏（#85）。cold：停在首页，不创建游戏（测首页和加载流程用）；
  // 否则直接调 Game.Main.load（对决要的资源，含 NPC 模型）创建游戏，再回到首页，和以前打开网页的状态一样。
  // 注意：页面里有 <canvas id="game">，浏览器会自动把它挂成 window.game，所以要等真正的游戏对象（有 startMode）
  await page.waitForFunction(() => (window.Game && Game.Main && Game.Main.ready) || window.gameError, null, { timeout: 180000 });
  if (!cold) {
    await page.evaluate(() => Game.Main.load('duel').then((g) => g.ui.goHome(), () => {}));
    await page.waitForFunction(() => (window.game && window.game.startMode) || window.gameError, null, { timeout: 180000 });
  }
  const startError = await page.evaluate(() => window.gameError);
  if (startError) { await browser.close(); if (server) server.close(); throw new Error(startError); }
  const startupSeconds = +((Date.now() - t0) / 1000).toFixed(1);
  const modelOk = cold ? null : await page.evaluate(() => Game.Character.load());
  const close = async () => { await browser.close(); if (server) server.close(); };
  return { page, problems, modelOk, startupSeconds, close };
}
