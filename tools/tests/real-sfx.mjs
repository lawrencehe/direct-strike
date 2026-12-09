// v0.33 的针对性测试：真实录音音效（#45）
//   1. 点开始（audio.init）后 assets/sound/ 的录音全部下载、解码成功；每段起音在开头、峰值正常、不是静音
//   2. 自己开枪按当前选的枪放录音（AK / M4 / 手枪各两发随机挑），NPC 开枪放那把枪的中距录音，越远越闷越轻
//   3. 换弹（空枪）按动作顺序放 卸弹匣 → 插弹匣 → 拉机柄 → 放机柄；手雷 / 闪光放爆炸录音，越远越闷
//   4. 录音没下完时 sample() 返回 false，退回合成声，不报错
//   5. 枪声和爆炸响度不低于下限（#260：原来的真实录音偏闷；#264 换成 Sonniss 素材后在 build.py 里拉齐）；几个响的声音叠在一起，总输出经限幅器不削顶，枪声比击杀提示音响
//   6. 新加的音效（#264）：自己开枪打中地面有弹着点声、过一会儿弹壳落地；NPC 的子弹擦过耳边"咻"、打在身边的墙上有声；有人阵亡倒地；脚步、中弹用录音；远处的手雷换远爆录音
//   7. 每段录音的结尾是静音：v0.97 的 mp3 最后一个采样是满幅的垃圾（编码器的毛病），播放到结尾"咔"一声（#264）
// 用法（在仓库根目录）：node tools/tests/real-sfx.mjs
// 开发机没有声卡也听不到，好不好听要负责人真机试；这里只保证接线和素材本身没问题。
import { openGame } from '../lib/game-page.mjs';
const g = await openGame({ width: 960, height: 540 });
const p = g.page;
let fails = 0;
const Game_hitGain = () => 0.75;   // config.js 的 audio.samples.gain.hit（NPC 的要比它轻）
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };

await p.evaluate(() => {
  game.ui.show(null);
  game.input.locked = false;
  game.startMode('waves');
  for (const b of game.bots.bots) { b.pos.set(30, 0, 30); b.update = () => false; }
  window.press = (c) => game.input.pressed.add(c);
  window.tick = (sec, step = 1 / 60) => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      if (game.player.alive) game.economy.update(step);   // 顺序和 main.js 一样：economy 在 player、weapon 之前
      game.player.update(step, game.input); game.camera.updateMatrixWorld();
      if (game.player.alive) game.weapon.update(step, game.input);
      game.bots.update(step); game.grenades.update(step); game.hud.update(step, game.player);
      game.input.endFrame();
    }
  };
  game.audio.init();
  // 记下 sample() 放了什么、参数是什么、有没有真的放出来
  window.played = [];
  const a = game.audio, f = a.sample.bind(a);
  a.sample = (name, o = {}) => { const ok = f(name, o); played.push({ name, ok, ...o }); return ok; };
});

// 1. 下载、解码
const files = await p.evaluate(() => Game.Config.audio.samples.files);
await p.waitForFunction((n) => Object.keys(game.audio.buffers).length >= n, files.length, { timeout: 20000 }).catch(() => {});
const info = await p.evaluate(() => Object.fromEntries(Object.entries(game.audio.buffers).map(([k, b]) => {
  const d = b.getChannelData(0);
  let peak = 0, on = -1;
  for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; }
  for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > peak * 0.15) { on = i; break; }   // 和 build.py 换弹的 trigger 一样：卸弹匣开头是释放钮的轻"咔"，也算起音
  // 起音后 300ms 的响度（dBFS），看设计过的声音够不够响
  const n = Math.round(b.sampleRate * 0.3), s = Math.max(0, on);
  let sum = 0; for (let i = s; i < Math.min(d.length, s + n); i++) sum += d[i] * d[i];
  return [k, { dur: +b.duration.toFixed(2), ch: b.numberOfChannels, peak: +peak.toFixed(2), onMs: Math.round((on / b.sampleRate) * 1000), db300: +(10 * Math.log10(sum / n + 1e-12)).toFixed(1) }];
})));
check(files.every((f) => info[f]), '全部录音已解码', files.filter((f) => !info[f]));
for (const f of files) {
  const i = info[f];
  // 起音：mp3 编码器会在开头补一小段静音（约 25ms），所以给 60ms 的余量
  // 峰值：开发机解码后不超过 1；macOS 的 mp3 解码略有不同，mag-in、rack-forward 到 1.07 / 1.11，WebAudio 自己削波、听不出来，留 0.15 的余量（#180）
  if (i) check(i.peak > 0.5 && i.peak <= 1.15 && i.onMs < 60 && i.dur > 0.2 && i.dur < 4, `录音 ${f} 起音在开头、峰值正常`, i);
}
// 5a. 枪声 / 爆炸：起音后 300ms 的响度下限（#260 以前的真实录音约 -26 ~ -31 dBFS 太闷；#264 的素材在 build.py 里拉到约 -16）
for (const f of files.filter((f) => /^(ak|m4|pistol|sniper)-|^frag|^flash/.test(f))) {
  const i = info[f];
  const min = /-far$/.test(f) ? -24 : -21;
  if (i) check(i.db300 >= min, `${f} 响度 ≥ ${min} dBFS`, i);
}
// 5d. 自己开枪干脆、不拖（#274）：50ms 一格量响度，最后一格还在峰值 20 dB（狙击 30 dB）以内的时间不超过 0.3 秒（狙击 0.4 秒）。
//     原来步枪 / 手枪 0.4 ~ 0.55 秒、狙击（30 dB）0.5 秒，步枪 0.1 秒一发时尾巴叠在一起发糊；NPC 的 -far 录音不管（远处的回声是故意留的）
const ring = await p.evaluate(() => Object.fromEntries(Object.entries(game.audio.buffers).filter(([k]) => /^(ak|m4|pistol|sniper)-\d$/.test(k)).map(([k, b]) => {
  const d = b.getChannelData(0), w = Math.round(b.sampleRate * 0.05), env = [];
  for (let i = 0; i + w <= d.length; i += w) { let s = 0; for (let j = i; j < i + w; j++) s += d[j] * d[j]; env.push(10 * Math.log10(s / w + 1e-12)); }
  const pk = Math.max(...env), db = k.startsWith('sniper') ? 30 : 20;
  let last = 0; env.forEach((e, i) => { if (e >= pk - db) last = i; });
  return [k, +((last + 1) * 0.05).toFixed(2)];
})));
for (const [k, t] of Object.entries(ring)) check(t <= (k.startsWith('sniper') ? 0.4 : 0.3), `自己开枪 ${k} 收得干脆，不拖尾（#274）`, { 秒: t });

// 7. 结尾 20ms 是静音（v0.97 的立体声 mp3 结尾有满幅尖峰，#264）
const tails = await p.evaluate(() => Object.fromEntries(Object.entries(game.audio.buffers).map(([k, b]) => {
  let m = 0;
  for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = Math.max(0, d.length - Math.round(b.sampleRate * 0.02)); i < d.length; i++) m = Math.max(m, Math.abs(d[i])); }
  return [k, +m.toFixed(4)];
})));
const loudTail = Object.entries(tails).filter(([, m]) => m > 0.01);
check(loudTail.length === 0, '每段录音结尾 20ms 是静音（没有"咔"）', loudTail);

// 2. 开枪
const shots = await p.evaluate(() => {
  played.length = 0;
  const C = Game.Config.weapons, out = {};
  const rifle = C.rifle.sound;
  for (let i = 0; i < 12; i++) game.audio.shot('rifle');
  out.rifle = { sound: rifle, names: [...new Set(played.map((x) => x.name))].sort(), ok: played.every((x) => x.ok) };
  played.length = 0;
  for (let i = 0; i < 12; i++) game.audio.shot('pistol');
  out.pistol = [...new Set(played.map((x) => x.name))].sort();
  played.length = 0;
  game.audio.botShot(0.5, 3, 'm4'); game.audio.botShot(-0.5, 40, 'm4');
  out.bot = played.map((x) => ({ name: x.name, vol: +x.vol.toFixed(3), cutoff: Math.round(x.cutoff), pan: x.pan }));
  return out;
});
check(shots.rifle.ok && shots.rifle.names.join() === `${shots.rifle.sound}-1,${shots.rifle.sound}-2`, '自己开枪：步枪两发随机挑', shots.rifle);
check(shots.pistol.join() === 'pistol-1,pistol-2', '自己开枪：手枪两发随机挑', shots.pistol);
const [near, far] = shots.bot;
check(near && far && near.name === 'm4-far' && far.name === 'm4-far', 'NPC 开枪用那把枪的中距录音', shots.bot);
check(near && far && far.cutoff < near.cutoff && far.vol < near.vol && near.pan === 0.5, 'NPC 枪声越远越闷越轻、分左右', shots.bot);

// 3. 换弹：真的打空一匣，走一遍换弹动作
const reload = await p.evaluate(() => {
  press('Digit1'); tick(0.5);
  const w = game.weapon;
  w.guns[w.current].ammo = 0; w.guns[w.current].reserve = 30;   // 没备弹不换弹（#7）
  played.length = 0;
  press('KeyR'); tick(Game.Config.weapons.rifle.reloadTime + 0.5);
  return played.map((x) => x.name);
});
check(reload.join() === 'mag-out,mag-in,rack-back,rack-forward', '空枪换弹按动作顺序放四段录音', reload);

const boom = await p.evaluate(() => {
  played.length = 0;
  game.audio.explosion(2); game.audio.explosion(45); game.audio.flashBang(5);
  return played.map((x) => ({ name: x.name, cutoff: Math.round(x.cutoff), vol: +x.vol.toFixed(3) }));
});
check(/^frag(-2)?$/.test(boom[0] && boom[0].name) && /^frag(-2)?$/.test(boom[1] && boom[1].name) && boom[2] && boom[2].name === 'frag-far' && boom[3] && boom[3].name === 'flash',
  '手雷、闪光放爆炸录音，远处的手雷在爆炸声上叠远爆录音（#272：只叠不换）', boom);
check(boom[1] && boom[1].cutoff < boom[0].cutoff && boom[1].vol < boom[0].vol, '远处的爆炸更闷更轻', boom.slice(0, 2));

// 5c. 手雷响度跨过 fragFar 不突降（#272）：把 explosion() 实际放的录音按它的参数离线混出来，量最响 0.3 秒。
//     除了全频，再模拟笔记本 / 手机扬声器（200Hz 以下放不出来，两级高通）：v0.98 远处换成几乎全是低频的远爆录音，小扬声器上一下轻了约 15 dB
const loud = await p.evaluate(async () => {
  const a = game.audio, F = Game.Config.audio.samples.fragFar;
  async function render(fn, hp) {
    played.length = 0; fn();
    const list = played.filter((x) => x.ok).map((x) => ({ ...x, rate: 1 }));   // 去掉音高抖动，两次可比
    const len = Math.max(...list.map((x) => a.buffers[x.name].length));
    const oc = new OfflineAudioContext(1, len, a.buffers[list[0].name].sampleRate);
    for (const x of list) {
      const s = oc.createBufferSource(); s.buffer = a.buffers[x.name]; let n = s;
      if (x.cutoff) { const f = oc.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = x.cutoff; n = n.connect(f); }
      for (let i = 0; hp && i < 2; i++) { const h = oc.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = hp; n = n.connect(h); }
      const g = oc.createGain(); g.gain.value = x.vol; n.connect(g).connect(oc.destination); s.start();
    }
    const d = (await oc.startRendering()).getChannelData(0), w = Math.round(oc.sampleRate * 0.3);
    let best = 0, acc = 0;
    for (let i = 0; i < d.length; i++) { acc += d[i] * d[i]; if (i >= w) acc -= d[i - w] * d[i - w]; if (i >= w - 1) best = Math.max(best, acc / w); }
    return +(10 * Math.log10(best + 1e-12)).toFixed(1);
  }
  // 近爆两种随机挑：固定成 frag，两边比的是同一段
  const v = a.variant; a.variant = (n) => (n === 'frag' ? 'frag' : v.call(a, n));
  const out = {};
  for (const hp of [0, 200]) {
    const k = hp ? 'small' : 'full';
    out[k] = { before: await render(() => a.explosion(F - 0.5), hp), after: await render(() => a.explosion(F + 0.5), hp),
      far45: await render(() => a.explosion(45), hp), gun45: await render(() => a.botShot(0, 45, 'ak'), hp) };
  }
  a.variant = v;
  return out;
});
for (const k of ['full', 'small']) {
  const L = loud[k], name = k === 'full' ? '全频' : '模拟小扬声器';
  check(L.after >= L.before - 2, `${name}：手雷跨过 fragFar 响度不突降（#272）`, L);
  check(L.far45 >= L.gun45, `${name}：45 米外的手雷不比同距离 NPC 枪声轻（#272）`, L);
}

// 6. 新加的音效（#264）
const extra = await p.evaluate(() => {
  const out = {}, names = () => played.map((x) => x.name);
  // 自己开枪：朝脚下打，一定打中地面
  const w = game.weapon, gun = w.guns[w.current];
  game.player.pitch = -1.4; tick(0.05);
  gun.ammo = Math.max(gun.ammo, 1);
  played.length = 0;
  w.fire(gun);
  out.fire = played.map((x) => ({ name: x.name, delay: +(x.delay || 0).toFixed(2) }));
  game.player.pitch = 0; tick(0.05);
  // NPC 的子弹：从前方 20 米擦着你的头飞到后方 20 米；再一发打在你身边 3 米的墙上
  const P = game.player, eye = P.position.clone(); eye.y += P.eye;
  const fwd = new THREE.Vector3(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)), side = new THREE.Vector3(fwd.z, 0, -fwd.x);
  const origin = eye.clone().addScaledVector(fwd, 20).addScaledVector(side, 0.5), end = eye.clone().addScaledVector(fwd, -20).addScaledVector(side, 0.5);
  played.length = 0; game.bots.bulletSounds(origin, end, false); out.whiz = names();
  played.length = 0; game.bots.bulletSounds(origin, eye.clone().addScaledVector(side, 3), true); out.wall = names();
  const far = eye.clone().addScaledVector(side, 6);
  played.length = 0; game.bots.bulletSounds(origin, far.clone().addScaledVector(fwd, 10), false); out.missFar = names();
  played.length = 0; game.bots.deathSound({ pos: eye.clone().addScaledVector(fwd, 5) }); out.fall = played.map((x) => ({ name: x.name, delay: x.delay }));
  played.length = 0; game.audio.step(0.5, 0.3, 4); out.step = names();
  return out;
});
check(extra.fire.some((x) => /^impact-/.test(x.name)), '自己开枪打中地面有弹着点声', extra.fire);
check(extra.fire.some((x) => /^casing-/.test(x.name) && x.delay > 0.2), '开枪后过一会儿弹壳落地', extra.fire);
check(extra.whiz.length === 1 && /^whiz-\d$/.test(extra.whiz[0]), 'NPC 的子弹擦过耳边"咻"一声', extra.whiz);
check(extra.wall.some((n) => /^impact-\d$/.test(n)), 'NPC 的子弹打在身边的墙上有声', extra.wall);
check(extra.missFar.length === 0, '离得远的子弹不响', extra.missFar);
check(extra.fall.some((x) => /^fall-\d$/.test(x.name) && x.delay > 0), '有人阵亡：过一会儿倒地', extra.fall);
check(extra.step.length === 1 && /^step-\d$/.test(extra.step[0]), '脚步用录音', extra.step);
check(extra.fall.some((x) => x.name === 'death-hit') && extra.fall.some((x) => /^death-cry-\d$/.test(x.name)), 'NPC 阵亡有重击和惨叫（#266）', extra.fall);

// 6b. 中弹分档、连发合并（#266）：等 hurtWindow 到点才放
const hurt = await p.evaluate(async () => {
  const a = game.audio, out = {}, W = Game.Config.audio.samples.hurtWindow * 1000 + 120;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const run = async (fn) => { played.length = 0; fn(); const early = played.length; await wait(W); return { early, names: played.map((x) => x.name), vol: played.map((x) => +x.vol.toFixed(3)), cutoff: played.map((x) => Math.round(x.cutoff)) }; };
  out.t1 = await run(() => a.hurt('player', 0.1));
  out.burst = await run(() => { a.hurt('player', 0.1); a.hurt('player', 0.1); a.hurt('player', 0.1); });
  out.t3 = await run(() => a.hurt('player', 0.6));
  out.t4 = await run(() => a.hurt('player', 0.8));
  out.death = await run(() => a.death());
  // NPC：10 米外中弹、50 米外中弹
  const P = game.player, at = (d) => ({ pos: P.position.clone().add(new THREE.Vector3(d, 0, 0)) });
  out.npcNear = await run(() => game.bots.hurtSound(at(10), 0.3));
  out.npcFar = await run(() => game.bots.hurtSound(at(50), 0.3));
  // 真的被打：先中一发没死；再在合并时间里中一发致命的，只放击毙声
  const from = P.position.clone().add(new THREE.Vector3(0, 0, -10));
  P.protect = 0; P.health = 100;
  out.realHurt = await run(() => P.takeDamage(20, from, {}));
  out.realDeath = await run(() => { P.takeDamage(30, from, {}); P.takeDamage(500, from, {}); });
  a.setMuffle(false);   // 死了声音会变闷，后面还要量总输出
  return out;
});
check(hurt.t1.early === 0, '中弹声等合并时间到了才放', hurt.t1);
check(hurt.t1.names.join() === 'hit-1,pain-1', '掉血 10%：第 1 档（轻伤）', hurt.t1);
check(hurt.burst.names.join() === 'hit-2,pain-2', '连发 3 发各 10%：只放一次，按 30% 算第 2 档', hurt.burst);
check(hurt.t3.names.join() === 'hit-3,pain-3', '掉血 60%：第 3 档', hurt.t3);
check(hurt.t4.names.join() === 'hit-4,pain-4', '掉血 80%：第 4 档（重伤）', hurt.t4);
check(hurt.death.names.includes('death-hit') && hurt.death.names.some((n) => /^death-cry-\d$/.test(n)) && hurt.death.names.some((n) => /^fall-\d$/.test(n)), '被击毙：重击 + 惨叫 + 倒地', hurt.death);
check(hurt.npcNear.names.join() === 'hit-2,pain-2' && hurt.npcNear.cutoff[0] > 0 && hurt.npcNear.vol[0] < Game_hitGain(), 'NPC 10 米外中弹：听得到，按距离变轻变闷', hurt.npcNear);
check(hurt.npcFar.names.length === 0, 'NPC 50 米外中弹听不到', hurt.npcFar);
check(hurt.realHurt.names.join() === 'hit-1,pain-1', '真的中弹 20%：第 1 档', hurt.realHurt);
check(hurt.realDeath.names.includes('death-hit') && !hurt.realDeath.names.some((n) => /^(hit|pain)-/.test(n)), '合并时间里被打死：只放击毙声，不放中弹声', hurt.realDeath);

// 4. 没下完时退回合成声
const fallback = await p.evaluate(() => {
  const keep = game.audio.buffers;
  game.audio.buffers = {};
  played.length = 0;
  let err = null;
  try {
    game.audio.shot('rifle'); game.audio.botShot(0, 10, 'ak'); game.audio.magIn(); game.audio.explosion(5); game.audio.flashBang(5);
  } catch (e) { err = e.message; }
  game.audio.buffers = keep;
  return { err, played: played.map((x) => x.ok) };
});
check(!fallback.err && fallback.played.length === 5 && fallback.played.every((x) => x === false), '录音没下完时用合成声、不报错', fallback);

// 5b. 总输出：在最后一级（软削波）之后接探头，量峰值和每段的响度（音量开到最大，最容易削顶）
const mix = await p.evaluate(async () => {
  const a = game.audio, ctx = a.ctx;
  await ctx.resume();
  if (ctx.state !== 'running') return { state: ctx.state };
  a.setVolume(1);
  // 两个声道各接一个 AnalyserNode，每 10ms 读一次波形（窗口 2048 采样 ≈ 46ms，前后重叠，不会漏掉峰值）
  const split = ctx.createChannelSplitter(2), an = [0, 1].map(() => { const x = ctx.createAnalyser(); x.fftSize = 2048; return x; });
  a.clipper.connect(split); an.forEach((x, i) => split.connect(x, i));
  const buf = new Float32Array(2048);
  let peak = 0, phase = null; const sums = {};
  const timer = setInterval(() => {
    for (const x of an) {
      x.getFloatTimeDomainData(buf);
      for (const v of buf) {
        const m = Math.abs(v); if (m > peak) peak = m;
        if (phase) { const s = (sums[phase] ||= { sq: 0, n: 0 }); s.sq += v * v; s.n++; }
      }
    }
  }, 10);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // 一发 AK、一次击杀提示音，各量 300ms 的响度
  phase = 'shot'; Game.Config.weapons.rifle.sound = 'ak'; a.shot('rifle'); await wait(300);
  phase = null; await wait(900);
  phase = 'kill'; a.kill(true); await wait(300);
  phase = null; await wait(600);
  peak = 0;
  // 最坏情况：狙击、近处手雷、连发 AK、爆头提示音同时响
  game.audio.sample('sniper-1', { vol: a.gain('shot') * Game.Config.audio.samples.soundGain.sniper });
  a.explosion(1); a.kill(true);
  for (let i = 0; i < 6; i++) { a.shot('rifle'); await wait(100); }
  await wait(800);
  clearInterval(timer); a.clipper.disconnect(split);
  const db = (s) => +(10 * Math.log10(s.sq / s.n + 1e-12)).toFixed(1);
  return { state: ctx.state, peak: +peak.toFixed(3), shotDb: db(sums.shot), killDb: db(sums.kill) };
});
if (mix.state !== 'running') console.log('SKIP 总输出检查：AudioContext 没在运行', mix);
else {
  check(mix.peak <= 1.0, '多个响声叠在一起，总输出经限幅器不削顶', mix);
  check(mix.shotDb > mix.killDb, '枪声比击杀提示音响', mix);
}

check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
console.log(fails ? `${fails} 项失败` : '全部通过');
process.exit(fails ? 1 : 0);
