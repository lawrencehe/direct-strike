// ============================================================
// 音效：Web Audio API。
// 枪声、换弹、手雷 / 闪光爆炸、弹着点、子弹擦耳、弹壳、倒地、脚步用录音（assets/sound/，配置在 config.js 的 audio.samples，#45）：
// 来自 Sonniss #GameAudioGDC 合集，专业音效公司录好、设计好的成品（#264），build.py 只剪切、调音量。
// 点开始后后台下载；没下完或下载失败时用下面的合成声顶着（每个方法里 sample() 返回 false 就走合成；新加的几种没有合成声，没下完就不响）。
// 命中、击杀、购买这类提示音和烟雾嘶声一直是合成的：提示音要"干净"，合成的够用。
// 合成的枪声 = 一段白噪声（"嘭"的嘶声）+ 一个快速下降的低音（"咚"的冲击感）
// ============================================================
Game.Audio = class Audio {
  constructor() {
    this.ctx = null;
    this.buffers = {};   // 录音名 → 解码好的 AudioBuffer
    this.pendingHurt = new Map();   // 谁 → 这段时间累计的中弹（hurt，#266）
  }

  // 浏览器规定：必须在用户点击之后才能创建声音，所以在"点击开始"时调用
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = Game.Config.audio.volume;
    // 限幅器：枪声、爆炸做得很响（#260），几个叠在一起不削顶爆音
    const L = Game.Config.audio.limiter;
    this.limiter = this.ctx.createDynamicsCompressor();
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) this.limiter[k].value = L[k];
    // 压缩器起效要 attack 那么久，最开头一下还会冒过 1：后面再接一道软削波兜底（knee 以下原样通过，以上平滑地压到 ceiling 以内）
    this.clipper = this.ctx.createWaveShaper();
    const n = 4096, curve = new Float32Array(n), [knee, ceil] = L.softClip;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1, ax = Math.abs(x);
      curve[i] = Math.sign(x) * (ax <= knee ? ax : knee + (ceil - knee) * Math.tanh((ax - knee) / (ceil - knee)));
    }
    this.clipper.curve = curve;
    this.clipper.oversample = 'none';   // 过采样的滤波会让波形冒过曲线的上限，不用
    // 总低通：平时全开，死了以后压到 eventFx.death.muffle 让声音变闷（#162）
    this.post = this.ctx.createBiquadFilter();
    this.post.type = 'lowpass';
    this.post.frequency.value = 20000;
    this.master.connect(this.limiter).connect(this.post).connect(this.clipper).connect(this.ctx.destination);   // 软削波放最后，总低通的过冲也兜住

    // 预先生成 1 秒白噪声，之后反复使用
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.loadSamples();
  }

  // 后台下载、解码录音，不等它；失败的那个继续用合成声
  loadSamples() {
    const S = Game.Config.audio.samples;
    for (const name of S.files) {
      const path = S.dir + name + '.mp3';
      Game.Assets.ensure(path).then(() => fetch(Game.Assets.url(path)))   // 本地缓存有就不下载（#85）
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('HTTP ' + r.status))))
        .then((data) => new Promise((ok, fail) => this.ctx.decodeAudioData(data, ok, fail)))   // 回调写法：老 Safari 不支持返回 Promise
        .then((buf) => { this.buffers[name] = buf; })
        .catch((e) => console.warn('音效加载失败，用合成声代替：', name, e && e.message));
    }
  }

  // 播放一段录音。vol 音量，pan 左右（-1 ~ 1），cutoff 低通截止频率（0 = 不滤），rate 播放速度（也改音高），delay 几秒后再响。
  // 还没下载好就返回 false，调用方改用合成声
  sample(name, { vol = 1, pan = 0, cutoff = 0, rate = 1, delay = 0 } = {}) {
    const ctx = this.ctx, buf = ctx && this.buffers[name];
    if (!buf) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    let node = src;
    if (cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      node = node.connect(f);
    }
    const g = ctx.createGain();
    g.gain.value = vol;
    node = node.connect(g);
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node = node.connect(p);
    }
    node.connect(this.master);
    src.start(delay > 0 ? ctx.currentTime + delay : 0);
    return true;
  }

  // 同一种声音的几个版本（name-1、name-2…）里随机挑一个已经下载好的；没有带编号的就用 name 本身
  variant(name) {
    const l = Object.keys(this.buffers).filter((k) => k === name || (k.startsWith(name + '-') && /^\d+$/.test(k.slice(name.length + 1))));
    return l.length ? l[Math.floor(Math.random() * l.length)] : name;
  }

  // 距离 → 低通截止频率：越远越闷（远处的高频被空气吃掉）
  muffle(distance) {
    const [near, far, d] = Game.Config.audio.samples.muffle;
    return near * Math.pow(far / near, Math.min(1, distance / d));
  }

  jitter() { return 1 + (Math.random() * 2 - 1) * Game.Config.audio.samples.pitchJitter; }
  gain(k) { return Game.Config.audio.samples.gain[k]; }

  // 设置里改音量。还没点过开始（没有 ctx）时不用管，init 会读 Config
  setVolume(v) {
    if (this.master) this.master.gain.value = v;
  }

  // kind：'rifle' 或 'pistol'。录音按当前选的枪（config.js 的 loadout 里的 sound）随机挑一发；
  // 合成声：手枪更脆、更短，低音也轻
  shot(kind = 'rifle') {
    const ctx = this.ctx;
    if (!ctx) return;
    const gun = Game.Config.weapons[kind] || {};
    const snd = gun.sound;
    const vol = this.gain('shot') * (Game.Config.audio.samples.soundGain[snd] ?? 1);
    if (snd && this.sample(snd + '-' + (1 + Math.floor(Math.random() * 2)), { vol, rate: this.jitter() })) return;
    const t = ctx.currentTime;
    const pistol = kind === 'pistol';

    // 噪声部分：低通滤波器从高频快速扫到低频，听起来像"嘭——"
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(pistol ? 5200 : 3500, t);
    filter.frequency.exponentialRampToValueAtTime(pistol ? 500 : 300, t + (pistol ? 0.09 : 0.15));
    const g = ctx.createGain();
    g.gain.setValueAtTime(pistol ? 0.7 : 0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (pistol ? 0.11 : 0.18));
    src.connect(filter).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.2);

    // 低音部分：140Hz 迅速降到 45Hz，给人"有劲"的感觉
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(pistol ? 200 : 140, t);
    osc.frequency.exponentialRampToValueAtTime(pistol ? 70 : 45, t + 0.1);
    const og = ctx.createGain();
    og.gain.setValueAtTime(pistol ? 0.45 : 0.8, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  // NPC 的枪声：中距录音，越远越轻、越闷；pan = -1 左 ~ 1 右，snd 是 NPC 手上那把枪的 sound
  botShot(pan, distance, snd = 'ak') {
    const ctx = this.ctx;
    if (!ctx) return;
    const S = Game.Config.audio.samples;
    if (this.sample(snd + '-far', { vol: this.gain('botShot') / (1 + distance / S.botRolloff), pan, cutoff: this.muffle(distance), rate: this.jitter() })) return;
    const t = ctx.currentTime;
    const vol = 0.7 / (1 + distance / 8);
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    panner.connect(this.master);

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, t);
    filter.frequency.exponentialRampToValueAtTime(200, t + 0.15);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    src.connect(filter).connect(g).connect(panner);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.18);
  }

  // 脚步（#216）：军靴踩柏油路的录音，四步随机挑（#264）。pan 左右，distance 越远越闷。
  // 录音没下完时用合成声：鞋底落地的闷响 + 一点沙砾摩擦
  step(vol, pan, distance) {
    const ctx = this.ctx;
    if (!ctx || vol < 0.005) return;
    if (this.sample(this.variant('step'), { vol: vol * this.gain('step'), pan, cutoff: distance ? this.muffle(distance) : 0, rate: this.jitter() })) return;
    const t = ctx.currentTime, far = this.muffle(distance) / 16000;
    const out = ctx.createStereoPanner();
    out.pan.value = Math.max(-1, Math.min(1, pan));
    out.connect(this.master);
    for (const [type, freq, dur, v, delay] of [['lowpass', 320, 0.09, 1, 0], ['bandpass', 1900 * far, 0.06, 0.35, 0.015]]) {
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = this.noise;
      f.type = type;
      f.frequency.value = freq * (0.85 + Math.random() * 0.3);   // 每一步略有不同
      g.gain.setValueAtTime(vol * v, t + delay);
      g.gain.exponentialRampToValueAtTime(0.001, t + delay + dur);
      src.connect(f).connect(g).connect(out);
      src.start(t + delay, Math.random() * 0.5);
      src.stop(t + delay + dur + 0.01);
    }
  }

  // 击杀（#162）：短促的确认音 + 低频的"咚"，爆头再加一声清脆的"叮"
  kill(head) {
    this.tone(head ? 1500 : 1100, 0.07, 'sine', 0.35); this.tone(head ? 2400 : 1650, 0.18, 'sine', 0.3, 0.06);
    this.thump(0.02, 0.55);
    if (head) { this.tone(3800, 0.25, 'sine', 0.16, 0.09); this.tone(5700, 0.12, 'sine', 0.06, 0.09); }
  }
  // 死了以后声音变闷，on = false 恢复（#162）
  setMuffle(on) {
    if (!this.post) return;
    const t = this.ctx.currentTime, f = this.post.frequency;
    f.cancelScheduledValues(t);
    f.setValueAtTime(f.value, t);
    f.exponentialRampToValueAtTime(on ? Game.Config.eventFx.death.muffle : 20000, t + (on ? 0.4 : 0.25));
  }
  // 低频的"咚"：正弦从 110Hz 掉到 40Hz
  thump(delay, vol) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.24);
  }
  // 赛点的心跳：三下"咚-咚"
  heartbeat() { for (let i = 0; i < 3; i++) { this.thump(i * 0.8, 0.5); this.thump(i * 0.8 + 0.2, 0.35); } }
  // 出生保护结束：玻璃裂开的"咔"
  shieldBreak() { this.click(0, 0.4); this.click(0.03, 0.25); this.tone(2600, 0.12, 'triangle', 0.08); this.tone(1300, 0.2, 'triangle', 0.06, 0.02); }
  // 胜利：上扬的大三和弦；失败：往下走的低音
  victory() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.9 - i * 0.1, 'triangle', 0.16, i * 0.09)); this.thump(0, 0.6); }
  defeat()  { [392, 330, 262].forEach((f, i) => this.tone(f, 0.7, 'sawtooth', 0.07, i * 0.22)); this.thump(0, 0.5); this.thump(0.44, 0.5); }
  // 波次开始：三声鼓点；清空：两声上扬的亮音
  waveStart() { this.thump(0, 0.7); this.thump(0.18, 0.7); this.thump(0.36, 0.9); this.noiseBurst(900, 120, 0.25, 0.25); }
  waveClear() { this.tone(880, 0.12, 'triangle', 0.2); this.tone(1320, 0.3, 'triangle', 0.2, 0.1); }
  // ---- 中弹（#266，玩家和 NPC 共用） ----
  // 一次掉血占满血的比例 → 第几档（1 轻伤 ~ 4 重伤），见 config.js 的 hurtTiers
  tier(frac) { return 1 + Game.Config.audio.samples.hurtTiers.filter((t) => frac >= t).length; }
  // 记一次中弹没死：key 是谁（'player' 或那个 NPC），frac 这一下掉了满血的几成，where() 返回 { distance, pan }（玩家自己不传）。
  // 第一发之后 hurtWindow 秒内的伤害加在一起，到点按总数放一次：连发扫到 3 发每发 10%，算一次 30%
  hurt(key = 'player', frac = 0.25, where = null) {
    if (!this.ctx) return;
    let p = this.pendingHurt.get(key);
    if (!p) {
      p = { frac: 0 };
      this.pendingHurt.set(key, p);
      p.timer = setTimeout(() => this.flushHurt(key), Game.Config.audio.samples.hurtWindow * 1000);
    }
    p.frac += frac;
    p.where = where;
  }
  // 这段时间里死了：不放中弹声，只放击毙声
  cancelHurt(key) {
    const p = this.pendingHurt.get(key);
    if (p) { clearTimeout(p.timer); this.pendingHurt.delete(key); }
  }
  flushHurt(key) {
    const p = this.pendingHurt.get(key);
    if (!p) return;
    this.pendingHurt.delete(key);
    const w = p.where ? p.where() : null;
    this.playHurt(this.tier(p.frac), w);
  }
  // 放第 n 档：击中声 hit-n + 人声 pain-n。w = { distance, pan } 是 NPC，按距离变轻变闷；玩家自己录音没下完时用合成的"咚"
  playHurt(n, w = null) {
    const S = Game.Config.audio.samples, d = w ? w.distance : 0;
    if (d > S.hurtHear) return;
    const k = w ? this.gain('npcHurt') / (1 + d / 8) : 1, o = { pan: w ? w.pan : 0, cutoff: d ? this.muffle(d) : 0 };
    const ok = this.sample('hit-' + n, { ...o, vol: this.gain('hit') * k, rate: this.jitter() });
    if (!ok) { if (!w) this.tone(180, 0.12, 'sawtooth', 0.25); return; }
    this.sample('pain-' + n, { ...o, vol: this.gain('pain') * k, delay: 0.04, rate: this.jitter() });
  }
  // 被击毙：重击 + 惨叫，过 fallDelay 秒倒地。w 同上（NPC）；玩家自己录音没下完时用合成的两声低音
  death(w = null) {
    const S = Game.Config.audio.samples, d = w ? w.distance : 0, pan = w ? w.pan : 0;
    if (d > S.hurtHear) { this.bodyFall(d, pan); return; }
    const k = w ? this.gain('npcHurt') / (1 + d / 8) : 1, cutoff = d ? this.muffle(d) : 0;
    const hit = this.sample('death-hit', { vol: this.gain('deathHit') * k, pan, cutoff });
    const cry = this.sample(this.variant('death-cry'), { vol: this.gain('deathCry') * k, pan, cutoff, delay: 0.05, rate: this.jitter() });
    if (hit || cry || w) this.bodyFall(d, pan);
    else { this.tone(300, 0.6, 'sawtooth', 0.3); this.tone(150, 0.9, 'sine', 0.3, 0.1); }
  }

  // ---- 子弹和身体（#264，录音，没下完就不响） ----
  // 子弹打中墙、地面、道具：metal 金属表面换成"当"的一声。越远越轻越闷
  impact(metal, distance, pan = 0) {
    const name = metal ? 'impact-metal' : this.variant('impact');
    this.sample(name, { vol: this.gain('impact') / (1 + distance / 6), pan, cutoff: this.muffle(distance), rate: this.jitter() });
  }
  // 子弹从耳边擦过："咻"。near 0 ~ 1：越贴着头越响
  whiz(pan, near = 1) {
    this.sample(this.variant('whiz'), { vol: this.gain('whiz') * (0.4 + 0.6 * near), pan, rate: 0.9 + Math.random() * 0.25 });
  }
  // 弹壳落地：开枪后过一会儿（狙击是拉栓退壳时）
  casing(delay) {
    const [a, b] = Game.Config.audio.samples.casingDelay;
    this.sample(this.variant('casing'), { vol: this.gain('casing'), pan: (Math.random() - 0.5) * 0.6, delay: delay ?? a + Math.random() * (b - a), rate: this.jitter() });
  }
  // 有人阵亡倒地（布娃娃落地的时候）
  bodyFall(distance, pan = 0) {
    this.sample(this.variant('fall'), { vol: this.gain('fall') / (1 + distance / 8), pan, cutoff: this.muffle(distance), delay: Game.Config.audio.samples.fallDelay, rate: this.jitter() });
  }
  hit()      { this.tone(900, 0.05, 'square', 0.12); }
  headshot() { this.tone(1400, 0.08, 'sine', 0.35); this.tone(2100, 0.14, 'sine', 0.3, 0.05); }
  empty()    { this.click(0, 0.25); }
  // 换弹的几个动作（weapon.js 在动作做到那一步时调用）
  reloadSample(name) { return this.sample(name, { vol: this.gain('reload'), rate: this.jitter() }); }
  magOut()      { if (!this.reloadSample('mag-out')) { this.click(0, 0.28); this.tone(320, 0.06, 'triangle', 0.08); } }
  magIn()       { if (!this.reloadSample('mag-in')) { this.click(0, 0.45); this.click(0.025, 0.25); this.tone(140, 0.08, 'sine', 0.22); } }
  rackBack()    { if (!this.reloadSample('rack-back')) { this.click(0, 0.35); this.tone(600, 0.05, 'square', 0.05); } }
  rackForward() { if (!this.reloadSample('rack-forward')) { this.click(0, 0.5); this.click(0.02, 0.3); this.tone(180, 0.07, 'sine', 0.2); } }
  swap()     { this.click(0, 0.18); this.click(0.1, 0.12); }
  pullPin()  { this.click(0, 0.22); this.tone(2600, 0.05, 'sine', 0.08, 0.03); }
  spoon()    { this.tone(3200, 0.09, 'sine', 0.07); this.click(0, 0.15); }   // 握片弹开的"叮"
  // 买成功："咔"一下加两声上扬的亮音，比赏金的 cash() 响、明显
  purchase() { this.click(0, 0.45); this.tone(1320, 0.07, 'triangle', 0.32); this.tone(1980, 0.2, 'triangle', 0.3, 0.07); this.click(0.07, 0.25); }
  // 买不了（钱不够 / 带满 / 不在购买区）：低沉的两下"嗡"
  denied()   { this.tone(190, 0.09, 'square', 0.1); this.tone(150, 0.13, 'square', 0.09, 0.1); }
  cash()     { this.tone(1700, 0.05, 'sine', 0.15); this.tone(2550, 0.1, 'sine', 0.13, 0.05); }   // 买到东西 / 拿到赏金
  bounce(v)  { this.click(0, Math.min(0.35, 0.05 + v * 0.03)); }

  // 手雷：两种爆炸随机挑，按距离变轻变闷；远了再叠一层远处的爆炸录音当回声（#264）。
  // 远爆录音不能替换近爆：它的能量几乎全在 200Hz 以下，笔记本 / 手机扬声器放不出来，换过去就一下听不见了（#272）
  explosion(distance) {
    const o = { cutoff: this.muffle(distance), rate: this.jitter() }, k = 1 / (1 + distance / 10);
    if (this.sample(this.variant('frag'), { ...o, vol: this.gain('explosion') * k })) {
      if (distance > Game.Config.audio.samples.fragFar) this.sample('frag-far', { ...o, vol: this.gain('explosionFar') * k });
      return;
    }
    const vol = 1.4 / (1 + distance / 10);
    this.noiseBurst(1200, 80, 0.9, vol);
    this.tone(90, 0.7, 'sine', vol * 0.8);
  }
  flashBang(distance) {
    if (this.sample('flash', { vol: this.gain('flash') / (1 + distance / 12), cutoff: this.muffle(distance), rate: this.jitter() })) return;
    const vol = 1.1 / (1 + distance / 12);
    this.noiseBurst(7000, 1500, 0.25, vol);
    this.tone(120, 0.25, 'sine', vol * 0.6);
  }
  // 被闪到时的耳鸣
  ring(seconds, vol) { this.tone(3400, Math.max(0.3, seconds), 'sine', 0.09 * vol); }
  smokeHiss(distance) { this.noiseBurst(3200, 1400, 2.4, 0.22 / (1 + distance / 12)); }

  // 一段噪声：低通从 f0 扫到 f1，并逐渐衰减
  noiseBurst(f0, f1, dur, vol) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(f0, t);
    filter.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  tone(freq, dur, type, vol, delay = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur);
  }

  // 金属"咔哒"声：极短的高频噪声
  click(delay, vol) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 2500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.05);
  }
};
