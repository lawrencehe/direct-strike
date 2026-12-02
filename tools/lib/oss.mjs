#!/usr/bin/env node
// 给阿里云 OSS 的对象签预签名链接（V4 签名），执行机传文件用（#176）。
//   node tools/lib/oss.mjs <GET|PUT|DELETE> <对象名> [有效秒数=600] [accel]
// 带 accel 签传输加速地址（开发机用，走阿里云跨境线路）；不带签上海的普通地址（Mac 在国内，直连最快）。
// 密钥只在开发机：读 ~/.ossutilconfig 的 [profile direct-strike]（和 ossutil 共用，手动查桶时 ossutil --profile direct-strike）。
// 执行机拿到的只有链接：一条链接只能对一个对象做一种操作，几分钟就过期。
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const BUCKET = process.env.OSS_BUCKET || 'direct-strike';
const REGION = process.env.OSS_REGION || 'cn-shanghai';
const PROFILE = process.env.OSS_PROFILE || 'direct-strike';

const [method, key, ttl = '600', accel] = process.argv.slice(2);
if (!/^(GET|PUT|DELETE)$/.test(method || '') || !key) {
  console.error('用法：node tools/lib/oss.mjs <GET|PUT|DELETE> <对象名> [有效秒数] [accel]');
  process.exit(2);
}

function creds() {
  let txt;
  try { txt = readFileSync(homedir() + '/.ossutilconfig', 'utf8'); } catch { txt = ''; }
  const sec = txt.split(/^\[/m).find((s) => s.startsWith(`profile ${PROFILE}]`) || s.startsWith(`${PROFILE}]`));
  const get = (k) => sec?.match(new RegExp(`^${k}\\s*=\\s*(.+)$`, 'mi'))?.[1].trim();
  const id = get('accessKeyId'), secret = get('accessKeySecret');
  if (!id || !secret) { console.error(`~/.ossutilconfig 里没有 [profile ${PROFILE}] 的 accessKeyId / accessKeySecret`); process.exit(3); }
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
