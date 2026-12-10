#!/usr/bin/env node
// 探测这台机器上各浏览器的 WebGL 走的是真 GPU 还是软件渲染（#284）。
// 读渲染器名字（可能被浏览器遮成笼统的名字），再画一段很重的全屏着色器测速：
// 软件渲染（SwiftShader / llvmpipe）比真 GPU 慢几十倍，名字看不出来时看这个数。
// 用法：node tools/gpu-probe.mjs [--browsers chromium,webkit]   结果打印并写到 tools/out/gpu-probe.json
import fs from 'node:fs';
import path from 'node:path';
import { chromium, webkit, firefox } from 'playwright';
import { GL_ARGS, OUT } from './lib/game-page.mjs';

const i = process.argv.indexOf('--browsers');
const names = (i >= 0 ? process.argv[i + 1] : 'chromium,webkit').split(',');

// 页面里跑的：建 WebGL2 画布，读名字，画 N 帧 1024x1024 的重循环着色器，gl.finish 后计时
const probe = () => {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const gl = c.getContext('webgl2');
  if (!gl) return { error: 'no webgl2' };
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const info = {
    vendor: gl.getParameter(gl.VENDOR), renderer: gl.getParameter(gl.RENDERER),
    unmaskedVendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
    unmaskedRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
    maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE),
  };
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0,1);}'));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;out vec4 o;uniform float t;' +
    'void main(){vec2 u=gl_FragCoord.xy/1024.;float v=t;for(int i=0;i<64;i++){v=sin(v*1.7+u.x*3.1)+cos(v*1.3+u.y*2.7);}o=vec4(v,u,1);}'));
  gl.linkProgram(p); gl.useProgram(p);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ut = gl.getUniformLocation(p, 't');
  const draw = (n) => { for (let k = 0; k < n; k++) { gl.uniform1f(ut, k); gl.drawArrays(gl.TRIANGLES, 0, 3); } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); };
  draw(2);
  const t0 = performance.now(); let n = 0;
  while (performance.now() - t0 < 3000 && n < 2000) { draw(10); n += 10; }
  const ms = performance.now() - t0;
  info.framesPerSec = +(n / (ms / 1000)).toFixed(1);   // 1024x1024 重着色器每秒能画几帧
  return info;
};

const engines = { chromium, webkit, firefox };
const results = {};
for (const name of names) {
  try {
    const browser = await engines[name].launch(name === 'chromium' ? { args: GL_ARGS } : {});
    const page = await browser.newPage();
    await page.goto('about:blank');
    results[name] = { version: browser.version(), ...(await page.evaluate(probe)) };
    await browser.close();
  } catch (e) { results[name] = { error: String(e.message).slice(0, 300) }; }
  console.log(name, JSON.stringify(results[name]));
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'gpu-probe.json'), JSON.stringify({ platform: process.platform, arch: process.arch, results }, null, 2));
