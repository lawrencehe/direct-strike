#!/usr/bin/env node
// 给阿里云 OSS 的对象签预签名链接（V4 签名），执行机传文件用（#176）。
//   node tools/macmini/oss.mjs <GET|PUT|DELETE> <对象名> [有效秒数=600] [accel]
// 带 accel 签传输加速地址（开发机用，走阿里云跨境线路）；不带签上海的普通地址（Mac 在国内，直连最快）。
// 密钥只在开发机，不进仓库（docs/macmini.md 的"OSS 密钥"，#233）。按顺序找第一个有 [profile direct-strike] 的文件：
//   1. $OSS_CONFIG（tools/macmini/oss-key.sh 验证新密钥时用）
//   2. ~/.config/direct-strike/oss.ini        主文件
//   3. ~/.local/share/direct-strike/oss.ini   本机备份：主文件丢了或被改坏时照样能用，oss-key.sh restore 再把主文件补回来
//   4. ~/.ossutilconfig                       旧位置，兼容
// 不只放 ~/.ossutilconfig：那个文件别的程序也会写（开发机上别的项目的每日备份曾经每天拿别的机器的旧文件盖掉它，密钥隔天就没了，#233）。
// 手动查桶：ossutil -c ~/.config/direct-strike/oss.ini --profile direct-strike ls oss://direct-strike/tmp/
// 执行机拿到的只有链接：一条链接只能对一个对象做一种操作，几分钟就过期。
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const BUCKET = process.env.OSS_BUCKET || 'direct-strike';
const REGION = process.env.OSS_REGION || 'cn-shanghai';
const PROFILE = process.env.OSS_PROFILE || 'direct-strike';

const [method, key, ttl = '600', accel] = process.argv.slice(2);
if (!/^(GET|PUT|DELETE)$/.test(method || '') || !key) {
  console.error('用法：node tools/macmini/oss.mjs <GET|PUT|DELETE> <对象名> [有效秒数] [accel]');
  process.exit(2);
}

function section(path) {
  let txt;
  try { txt = readFileSync(path, 'utf8'); } catch { return; }
  return txt.split(/^\[/m).find((s) => s.startsWith(`profile ${PROFILE}]`) || s.startsWith(`${PROFILE}]`));
}

function creds() {
  const files = process.env.OSS_CONFIG ? [process.env.OSS_CONFIG]
    : ['/.config/direct-strike/oss.ini', '/.local/share/direct-strike/oss.ini', '/.ossutilconfig'].map((f) => homedir() + f);
  let sec;
  for (const f of files) if ((sec = section(f)) && /accessKeySecret/i.test(sec)) break;
  const get = (k) => sec?.match(new RegExp(`^${k}\\s*=\\s*(.+)$`, 'mi'))?.[1].trim();
  const id = get('accessKeyId'), secret = get('accessKeySecret');
  if (!id || !secret) { console.error(`没有 OSS 密钥：${files.join('、')} 里都没有 [profile ${PROFILE}] 的 accessKeyId / accessKeySecret。修：tools/mac.sh oss-key status（docs/macmini.md）`); process.exit(3); }
  return { id, secret };
}

const { id, secret } = creds();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const now = new Date();
const date = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');   // 20261202T035500Z
const day = date.slice(0, 8);
const scope = `${day}/${REGION}/oss/aliyun_v4_request`;
const q = {
  'x-oss-credential': `${id}/${scope}`,
  'x-oss-date': date,
  'x-oss-expires': String(Number(ttl)),
  'x-oss-signature-version': 'OSS4-HMAC-SHA256',
};
const query = Object.keys(q).sort().map((k) => `${enc(k)}=${enc(q[k])}`).join('&');
const path = '/' + key.split('/').map(enc).join('/');
// 规范请求：方法、/桶/对象、查询串、规范头（预签名不签头，空）、附加头（空）、UNSIGNED-PAYLOAD
const canonical = [method, `/${BUCKET}${path}`, query, '', '', 'UNSIGNED-PAYLOAD'].join('\n');
const toSign = ['OSS4-HMAC-SHA256', date, scope, createHash('sha256').update(canonical).digest('hex')].join('\n');
const h = (k, s) => createHmac('sha256', k).update(s).digest();
const kSign = h(h(h(h('aliyun_v4' + secret, day), REGION), 'oss'), 'aliyun_v4_request');
const sig = createHmac('sha256', kSign).update(toSign).digest('hex');
const host = accel === 'accel' ? `${BUCKET}.oss-accelerate.aliyuncs.com` : `${BUCKET}.oss-${REGION}.aliyuncs.com`;
console.log(`https://${host}${path}?${query}&x-oss-signature=${sig}`);
