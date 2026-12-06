#!/usr/bin/env node
// 从 Mixamo 搜索、下载动作（#223）。Mixamo 没有官方 API / CLI，这里调它网页背后的接口，用负责人给的登录令牌。
//   node tools/mixamo.mjs search 关键词 [--limit 24]        列出动作：编号 | 名字 | 说明
//   node tools/mixamo.mjs get 编号 -o 输出.fbx              按 With Skin、FBX、30 帧、不减帧下载；能原地播放的自动勾 In Place
// 令牌：负责人在 mixamo.com 登录后，浏览器控制台运行 localStorage.access_token 拿到，存进 ~/.config/mixamo/token（chmod 600，不进仓库）。
// 大约一天过期，过期了（接口返回 401）找负责人要新的。人物用账号的默认人物（X Bot），和我们的模型朝向相反，rig.sh add-anim 会自动转正。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const API = 'https://www.mixamo.com/api/v1';
const tokenFile = path.join(os.homedir(), '.config/mixamo/token');
if (!fs.existsSync(tokenFile)) { console.error(`没有令牌：请负责人提供，存到 ${tokenFile}`); process.exit(2); }
const token = fs.readFileSync(tokenFile, 'utf8').trim();
const headers = { Authorization: `Bearer ${token}`, 'X-Api-Key': 'mixamo2', Accept: 'application/json' };

async function api(p, opts = {}) {
  const r = await fetch(API + p, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  if (r.status === 401) { console.error('令牌过期或无效（401），请负责人重新提供'); process.exit(2); }
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

const [cmd, arg, ...rest] = process.argv.slice(2);
const opt = (n, d) => { const i = rest.findIndex((a) => a === `--${n}` || a === `-${n}`); return i >= 0 ? rest[i + 1] : d; };

if (cmd === 'search' && arg) {
  const j = await api(`/products?page=1&limit=${opt('limit', 24)}&order=&type=Motion%2CMotionPack&query=${encodeURIComponent(arg)}`);
  for (const x of j.results) console.log(`${x.id} | ${x.name} | ${x.description}${x.type === 'MotionPack' ? '（动作包）' : ''}`);
} else if (cmd === 'get' && arg && opt('o')) {
  const out = opt('o');
  const { primary_character_id: cid } = await api('/characters/primary');
  const p = await api(`/products/${arg}?similar=0&character_id=${cid}`);
  const g = { ...p.details.gms_hash, params: p.details.gms_hash.params.map((x) => x[1]).join(',') };
  if (p.details.supports_inplace) g.inplace = true;
  await api('/animations/export', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ character_id: cid, product_name: p.name, type: 'Motion',
      preferences: { format: 'fbx7_2019', skin: 'true', fps: '30', reducekf: '0' }, gms_hash: [g] }),
  });
  for (let i = 0; ; i++) {
    if (i > 60) throw new Error('Mixamo 导出超时');
    await new Promise((r) => setTimeout(r, 2000));
    const m = await api(`/characters/${cid}/monitor`);
    if (m.status === 'failed') throw new Error('Mixamo 导出失败：' + JSON.stringify(m).slice(0, 300));
    if (m.status !== 'completed') continue;
    const r = await fetch(m.job_result);
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
    console.log(`${out}：${p.name}（${p.description}），${p.details.duration}s，In Place ${g.inplace ? '是' : '否（这个动作没有这个选项）'}`);
    break;
  }
} else {
  console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 7).join('\n'));
  process.exit(1);
}
