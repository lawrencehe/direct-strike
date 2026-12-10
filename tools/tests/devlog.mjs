// v0.21 开发者模式：密码解锁 → 录帧数据 → 录画面 → 上传，检查录制开销和每帧内存分配。
// 起一个 server/api.py（出静态文件 + 开发接口，临时数据目录），用无头 Chromium 打开。
//   node tools/tests/devlog.mjs
// 截图在 tools/out/tests/，上传的数据在 tools/out/tests/devlogs/。失败时退出码非 0。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { openGame, ROOT, OUT } from '../lib/game-page.mjs';

const DIR = path.join(OUT, 'tests');
let id2 = null;   // 勾了"附带设备信息"的那次上传，最后交给分析脚本（两次上传可能在同一秒，编号排序分不出先后）
const DATA = path.join(DIR, 'devlogs');
fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(DATA, { recursive: true });

let fails = 0;
const check = (ok, name, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`); if (!ok) fails++; };

// ---- 接口服务 ----
const PORT = 18000 + Math.floor(Math.random() * 1000);
const api = spawn('python3', [path.join(ROOT, 'server/api.py'), '--static', ROOT, '--port', String(PORT), '--data', DATA], {
  env: { ...process.env, DEV_PASSWORD: 'test-pw', API_SECRET: 'test-secret' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let apiLog = '';
api.stderr.on('data', (d) => { apiLog += d; });
api.stdout.on('data', (d) => { apiLog += d; });
// 等接口服务起来：连得上才往下走，最多 20 秒。原来固定等 0.8 秒，GitHub 的 Mac 上 Python 冷启动偶尔更慢，连不上（#284）
for (let t0 = Date.now(); ; ) {
  try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch {}
  if (Date.now() - t0 > 20000) { console.log('FAIL 接口服务 20 秒内没起来\n' + apiLog.slice(-1500)); api.kill(); process.exit(1); }
  await new Promise((r) => setTimeout(r, 200));
}

const g = await openGame({ width: 1280, height: 720, url: `http://127.0.0.1:${PORT}/` });
const p = g.page;
try {
  // ---- 解锁 ----
  await p.click('.tabs [data-tab="settings"]');
  check(await p.isVisible('#dev-pw'), '没解锁时只显示密码框');
  check(!(await p.isVisible('#dev-on')), '没解锁时看不到开关');
  await p.fill('#dev-pw', 'wrong');
  await p.click('#dev-unlock');
  await p.waitForFunction(() => /密码不对/.test(document.getElementById('dev-result').textContent));
  check(!(await p.evaluate(() => Game.DevLog.on)), '密码错：不开');
  await p.fill('#dev-pw', 'test-pw');
  await p.click('#dev-unlock');
  await p.waitForFunction(() => Game.DevLog.on);
  check(await p.isVisible('#dev-on'), '密码对：显示开关并自动打开');
  const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('direct-strike.dev.v1')));
  check(!!stored.token && stored.enabled === true, '令牌存进 localStorage');
  await p.screenshot({ path: path.join(DIR, 'devlog-settings-empty.jpg'), type: 'jpeg', quality: 85 });

  // ---- 快捷键 ⇧⌘= / Ctrl+Shift+=：首页和暂停里都能直接打开开发者面板 ----
  await p.click('.tabs [data-tab="play"]');
  await p.keyboard.press('Control+Shift+Equal');
  check(await p.evaluate(() => document.getElementById('scr-home').dataset.tab === 'settings') && await p.isVisible('#set-dev'), '首页按 Ctrl+Shift+= 打开设置的开发者栏');
  await p.click('.tabs [data-tab="play"]');
  await p.keyboard.press('Meta+Shift+Equal');
  check(await p.evaluate(() => document.getElementById('scr-home').dataset.tab === 'settings'), '首页按 ⇧⌘= 也行');
  await p.evaluate(() => { game.startMode('range'); game.ui.showPause('range', { stats: { shots: 0 }, accuracy: '-' }); });
  await p.keyboard.press('Control+Shift+Equal');
  check(await p.evaluate(() => document.getElementById('scr-pause').classList.contains('with-settings')), '暂停里按快捷键打开开发者栏');
  await p.screenshot({ path: path.join(DIR, 'devlog-shortcut-pause.jpg'), type: 'jpeg', quality: 85 });
  await p.evaluate(() => { game.ui.closePauseSettings(); game.ui.goHome(); });

  // ---- 每帧开销和内存分配：直接调 sample，热身后用采样堆分析器看 sample 有没有分配内存 ----
  await p.evaluate(() => {
    game.ui.show(null);
    game.startMode('range');
    game.input.locked = true;          // 这里就是要让真实循环也录（开发者模式只录战斗中的帧）
    game.input.down.add('KeyW');
    for (let i = 0; i < 6000; i++) Game.DevLog.sample(1 / 144, 1 / 144);   // 热身，让 V8 优化
  });
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('HeapProfiler.enable');
  // 最多量 3 次、取最小的：astra（ARM、软件渲染、nice 10）上偶尔有一次冒出约 4 万字节（20000 帧平均每帧 2 字节），
  // 是 V8 在量的中途重新编译这类一次性的分配；真要每帧都分配，一帧至少 16 字节、2 万帧就是 32 万字节，次次都超（#271）
  let perf = 0, allocBytes = Infinity, allocAt = [];
  for (let attempt = 0; attempt < 3 && allocBytes >= 4096; attempt++) {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: 32 });
    perf = await p.evaluate(() => {
      const t = performance.now();
      for (let i = 0; i < 20000; i++) Game.DevLog.sample(1 / 144, 1 / 144);
      return (performance.now() - t) / 20000 * 1000;
    });
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    let bytes = 0; const at = [];
    const walk = (n, inSample) => {
      const here = inSample || (n.callFrame.functionName === 'sample' && n.callFrame.url.endsWith('devlog.js'));
      if (here) { bytes += n.selfSize; if (n.selfSize) at.push([n.selfSize, `${n.callFrame.functionName || '(匿名)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`]); }
      for (const c of n.children) walk(c, here);
    };
    walk(profile.head, false);
    if (bytes < allocBytes) { allocBytes = bytes; allocAt = at; }
    if (bytes >= 4096) console.log(`  第 ${attempt + 1} 次量到 ${bytes} 字节`);
  }
  check(perf < 20, '每帧录制耗时（本机 CPU 计时）', `${perf.toFixed(2)} µs/帧`);
  check(allocBytes < 4096, '20000 帧里 sample 分配的内存', `${allocBytes} 字节`);
  if (allocBytes >= 4096) console.log('  分配在：' + allocAt.sort((a, b) => b[0] - a[0]).slice(0, 5).map(([b, w]) => `${w} ${b} 字节`).join('；'));

  // ---- 事件：开枪、换弹、标记 ----
  await p.evaluate(() => {
    Game.DevLog.renderPanel();                      // 按钮状态在面板刷新时更新
    document.getElementById('dev-clear').click();   // 先清掉热身数据
    // 按固定步长推进时用模拟时钟，录下的时间和真机上 60Hz 一样
    let simT = performance.now() - 60000;   // 放在 60 秒前，后面真实循环录的帧时间才接得上（保持递增）
    window.simAdvance = (ms) => { simT += ms; Game.DevLog._debug.simNow = simT; };
    window.press = (c) => game.input.pressed.add(c);
    window.tick = (sec, step = 1 / 60) => {
      for (let t = 0; t < sec; t += step) {
        game.player.update(step, game.input); game.camera.updateMatrixWorld();
        game.economy.update(step); game.weapon.update(step, game.input);
        game.hud.update(step, game.player);
        simAdvance(step * 1000);
        Game.DevLog.sample(step, step);
        game.input.endFrame();
      }
    };
    game.input.down.delete('KeyW');
    press('Mouse0'); game.input.down.add('Mouse0'); tick(0.5); game.input.down.delete('Mouse0');
    press('KeyR'); tick(3);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'F8' }));
    press('Digit2'); tick(1);
    press('Digit3'); tick(0.6); press('Mouse0'); game.input.down.add('Mouse0'); tick(0.4); game.input.down.delete('Mouse0'); tick(1.5);
    Game.DevLog._debug.simNow = -1;
  });
  const ev = await p.evaluate(() => Game.DevLog._debug.buildFrames().events.map((e) => e.type));
  for (const t of ['fire', 'reloadStart', 'reloadEnd', 'marker', 'switch', 'throw']) check(ev.includes(t), `事件 ${t}`);

  // ---- 录画面 ----
  // 无头 Chromium + 软件渲染下录 WebGL 画面会卡住出帧（显卡进程被拖住），录出来是空的，
  // 所以这里只测：开关、切片和上传的流程，以及"变卡就自动关掉"的保护。真实效果要在有显卡的电脑上看。
  await p.evaluate(() => { document.getElementById('dev-video').click(); });
  check(await p.evaluate(() => Game.DevLog._debug.video.recording), '录画面开关打开后开始录');
  await p.waitForTimeout(12000);
  const vstate = await p.evaluate(() => ({ on: Game.DevLog._debug.video.on, msg: document.getElementById('dev-result').textContent }));
  // 只有软件渲染（开发机、astra）才会卡住、触发保护；真 GPU（Mac mini、Colab）录得动，保护不该误触发（#180）
  const soft = await p.evaluate(() => { const gl = game.renderer.getContext(), d = gl.getExtension('WEBGL_debug_renderer_info'); return /SwiftShader|llvmpipe|softpipe/i.test(d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : ''); });
  if (soft) check(!vstate.on && /自动关闭/.test(vstate.msg), '录画面卡住时自动关闭（软件渲染）', vstate.msg);
  else check(vstate.on && !/自动关闭/.test(vstate.msg), '录画面没卡，保护没误触发（真 GPU）', vstate.msg);
  await p.evaluate(() => { game.input.locked = false; game.input.onLockChange(false); });
  await p.waitForTimeout(1500);
  await p.evaluate(() => document.getElementById('btn-pause-dev').click());
  await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(DIR, 'devlog-pause-panel.jpg'), type: 'jpeg', quality: 85 });
  const segs = await p.evaluate(() => document.querySelector('#dev-stats').textContent);
  const nSeg = Number((segs.match(/画面\s*(\d+) 片/) || [])[1] || 0);
  check(nSeg > 0, '有视频切片', segs.match(/画面[^显]*/)?.[0]);

  // ---- 上传（默认不带设备信息，#17）----
  check(!(await p.isChecked('#dev-device')), '"附带设备信息"默认不勾');
  await p.click('#dev-upload');
  await p.waitForFunction(() => /已上传|失败/.test(document.getElementById('dev-result').textContent), null, { timeout: 60000 });
  const result = await p.evaluate(() => document.getElementById('dev-result').textContent);
  check(/已上传/.test(result), '上传', result);
  const id = (result.match(/\d{8}-\d{6}-[0-9a-f]{6}/) || [])[0];
  const dir = id && path.join(DATA, id);
  const files = dir && fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  check(files.includes('frames.json.gz') && files.includes('meta.json'), '服务器收到帧数据', files.join(' '));
  check(files.some((f) => f.endsWith('.webm')), '服务器收到视频切片');
  if (files.includes('meta.json')) {
    const sm = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    const txt = JSON.stringify(sm);
    check(!('ip' in sm) && !/127\.0\.0\.1|userAgent|gpu|Mozilla/.test(txt), '服务器 meta.json 不记 IP 和浏览器', txt.slice(0, 160));
  }
  const reqLog = apiLog.split('\n').filter((l) => /"(GET|POST|PUT) /.test(l));   // 请求日志（启动那行有监听地址，不算）
  check(reqLog.length > 0 && !reqLog.some((l) => /127\.0\.0\.1/.test(l)), '接口日志不记 IP', reqLog[0]);
  if (files.includes('frames.json.gz')) {
    const j = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, 'frames.json.gz'))));
    check(j.format === 'direct-strike-devlog' && j.t.length > 300 && j.data.vmY.length === j.t.length, '帧数据格式', `${j.t.length} 帧，${j.channels.length} 个通道`);
    check(j.video.length > 0, '附带视频索引', j.video.length);
    check(j.meta.device === null && !('gpu' in j.meta) && !('userAgent' in j.meta) && !('screen' in j.meta) && !('url' in j.meta), '没勾时帧数据不带设备和浏览器信息', Object.keys(j.meta).join(','));
    check(j.meta.map && j.meta.map.id && j.meta.settings && j.meta.settings.weather && j.meta.settings.winScore, '帧数据带地图和玩家设置', JSON.stringify([j.meta.map, j.meta.settings]));
  }
  await p.screenshot({ path: path.join(DIR, 'devlog-uploaded.jpg'), type: 'jpeg', quality: 85 });

  // ---- 勾上"附带设备信息"再传一次（#17）----
  await p.check('#dev-device');
  await p.click('#dev-upload');
  await p.waitForFunction((prev) => { const t = document.getElementById('dev-result').textContent; return /失败/.test(t) || (/已上传/.test(t) && !t.includes(prev)); }, id, { timeout: 60000 });
  const result2 = await p.evaluate(() => document.getElementById('dev-result').textContent);
  id2 = (result2.match(/\d{8}-\d{6}-[0-9a-f]{6}/) || [])[0];
  const dir2 = id2 && path.join(DATA, id2);
  check(!!id2 && fs.existsSync(path.join(dir2, 'frames.json.gz')), '勾上后上传', result2);
  if (id2 && fs.existsSync(path.join(dir2, 'frames.json.gz'))) {
    const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir2, 'frames.json.gz')))).meta.device || {};
    check(d.browser && d.browser.name && d.os && d.screen && d.screen.w > 0 && d.screen.pixelRatio && d.screen.gamut
      && d.gpu && d.gpu.renderer && d.gpu.maxTextureSize > 0 && d.cpuCores > 0, '勾上后帧数据带设备信息', JSON.stringify(d).slice(0, 300));
    const keys = JSON.stringify(d);
    check(!/Mozilla|userAgent|language|timezone|127\.0\.0\.1/.test(keys), '设备信息不含完整浏览器标识、语言、IP');
    const sm2 = JSON.parse(fs.readFileSync(path.join(dir2, 'meta.json'), 'utf8'));
    check(typeof sm2.client.device === 'string' && sm2.client.device.length > 0 && !/Mozilla/.test(sm2.client.device), '服务器 meta.json 留设备简称', sm2.client.device);
  }

  // ---- 战斗中的浮层 ----
  await p.evaluate(() => { game.ui.show(null); game.input.locked = true; });
  await p.waitForTimeout(2500);
  check(await p.isVisible('#dev-hud'), '战斗浮层');
  await p.screenshot({ path: path.join(DIR, 'devlog-hud.jpg'), type: 'jpeg', quality: 85 });
  await p.evaluate(() => { game.input.locked = false; });

  // 故意输错密码时浏览器会自动打一条 403，不算问题；api.py 的静态服务没有资源清单（和本地 start.sh 一样），404 是正常的不缓存回退（#85）
  const problems = g.problems.filter((x) => !/403/.test(x) && !/manifest\.json|status of 404/.test(x));
  check(problems.length === 0, '控制台没有报错', problems.join(' | '));
} catch (e) {
  console.error(e);
  fails++;
} finally {
  await g.close();
  api.kill();
}
// ---- 分析脚本能读这次上传 ----
{
  const { execFileSync } = await import('node:child_process');
  let out = '';
  try {
    out = execFileSync('node', [path.join(ROOT, 'tools/devlog/analyze.mjs'), ...(id2 ? [id2] : []), '--at', '20'], { env: { ...process.env, DEVLOG_DIR: DATA }, encoding: 'utf8', timeout: 300000 });
  } catch (e) { out = String(e.stdout || '') + String(e.stderr || e.message); }
  check(/## 帧时间/.test(out) && /#1 /.test(out), '分析脚本出报告', (out.match(/中位 [\d.]+ms[^\n]*/) || [''])[0]);
  check(/marker-1\.png/.test(out), '分析脚本出标记曲线图');
  check(/## 设备/.test(out) && /- 浏览器：/.test(out) && /- 设置：地图/.test(out), '分析报告有设备和设置', (out.match(/- 浏览器：[^\n]*/) || [''])[0]);
}

console.log(fails ? `失败 ${fails} 项` : '全部通过');
process.exit(fails ? 1 : 0);
