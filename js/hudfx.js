// ============================================================
// 关键事件的表现（#162）：击杀、被击杀、出生保护、比分、胜负、波次不再只靠一行字。
// 都是 HTML / CSS 动画 / 内嵌 SVG，叠在 3D 画面上，不加美术资源。挂在 Game.Hud 上（hud.js 之后加载）。
//   计分牌（A 战术面板）：两侧进度格、得分时数字放大发光、新格子白闪；赛点金色描边呼吸 + 心跳声；
//     右侧是对手状态：手上拿的枪 / 阵亡时的重生倒计时。波次模式是波数 + 每个敌人一格
//   击杀：准星下方弹出骷髅（普通 / 爆头带橙色裂痕 / 手雷），赏金 "+$" 从准星飞到钱数
//   被击杀：画面去色压暗、声音变闷（main.js / audio.js），镜头转向杀你的人、菱形框标出他，
//     下方对手卡片（战报样式）：他的样子（从画面上截的）、被击杀 / 爆头 / 手雷标签、名字、枪、剩余血量、互相打中几次，右边重生圆环
//   出生保护：血条右边盾牌 + 倒计时环，结束（时间到或自己开枪）时裂开飞散 + "咔"
//   胜负 / 赛点 / 波次：钢印样式的大字（金属渐变、横向切口、上方英文、下方带菱形的横线）
// 数值在 config.js 的 eventFx。
// ============================================================
(function () {
  const H = Game.Hud;
  const $ = (id) => document.getElementById(id);
  const svg = (body, box = '0 0 24 24') => '<svg viewBox="' + box + '" aria-hidden="true">' + body + '</svg>';

  // 图标（内嵌 SVG，颜色用 currentColor）
  const SKULL = '<path fill="currentColor" d="M12 2.5c-4.7 0-8 3.2-8 7.6 0 2.6 1.2 4.4 2.8 5.4V19a1 1 0 0 0 1 1h1.3v-2h1.4v2h3v-2h1.4v2h1.3a1 1 0 0 0 1-1v-3.5c1.6-1 2.8-2.8 2.8-5.4 0-4.4-3.3-7.6-8-7.6z"/>' +
    '<circle cx="8.8" cy="11" r="2" fill="#000"/><circle cx="15.2" cy="11" r="2" fill="#000"/><path d="M12 13.6l-1 2h2z" fill="#000"/>';
  const ICONS = {
    body: SKULL,
    head: SKULL + '<g stroke="#ff5f00" stroke-width="1.8" stroke-linecap="round" fill="none"><path d="M15.5 1.2l1.6 4.2M19.5 2.6l-2.4 3M21.8 6.6l-4.3.5"/></g><circle cx="16.4" cy="5.6" r="1.4" fill="#ff5f00"/>',
    frag: '<circle cx="12" cy="14" r="6" fill="currentColor"/><path d="M10 8V5h4v3M14 5l4-2" stroke="currentColor" stroke-width="1.8" fill="none"/>' +
      '<g stroke="#ff5f00" stroke-width="1.8" stroke-linecap="round"><path d="M2 4l3 2M1 10h3M4 18l2-2M22 9h-2M20 18l-2-2"/></g>',
    me: '<path d="M12 3l8 5v8l-8 5-8-5V8z M8 11l4 3 4-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    enemy: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M5 5l14 14M19 5L5 19"/></g>',
    crosshair: '<g fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="7"/><path d="M12 1v6M12 17v6M1 12h6M17 12h6"/></g><circle cx="12" cy="12" r="1.6" fill="currentColor"/>',
    shield: '<path d="M12 3l7.5 2.7v5.4c0 5.3-3.4 8.8-7.5 10.9-4.1-2.1-7.5-5.6-7.5-10.9V5.7z" fill="currentColor"/>',
    check: '<path d="M4 12.5l5 5L20 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square"/>',
    star: '<path fill="currentColor" d="M12 2l2.6 6.4L21 9l-5 4.4L17.6 21 12 17.3 6.4 21 8 13.4 3 9l6.4-.6z"/>',
  };
  // 枪的剪影：主武器 / 手枪（对手卡片和计分牌用）
  const GUN = {
    rifle: svg('<path fill="currentColor" d="M1 8h30l2-2h12l3 2h5v3h-7l-3 1-4 1h-6l-2 1-2 6h-5l2-6h-4l-2 4H8l1-4H5l-4 1z"/>', '0 0 54 20'),
    pistol: svg('<path fill="currentColor" d="M2 5h24v5H14l-1 2h-3l-1 6H4l1-7H2z"/>', '0 0 30 20'),
  };
  H.FX_ICONS = ICONS;

  // 钢印样式的大字：上方英文、中间中文、下面一条带菱形的横线；lose = 暗红
  const stamp = (text, en, cls = '') => '<span class="stamp ' + cls + '"><span class="en">' + en + '</span><span class="t">' + text + '</span><span class="rule"></span></span>';

  Object.assign(H.prototype, {
    // 新开一局（setMode 里调）：把上一局留下的东西都收掉
    fxReset() {
      this.fx = { score: null, mp: false, enemyKey: '', waveKey: '', shield: 0, card: null };
      this.clearDeath();
      $('big-moment').className = '';
      $('big-moment').innerHTML = '';
      $('wave-banner').className = '';
      $('kill-mark').className = '';
      $('shield').className = '';
      this.el.wave.innerHTML = '';
      this.el.wave.className = '';
    },

    // ---------- 计分牌：对决 / 小队对战 ----------
    // 结构只在第一次（或目标杀数、模式变了）时建，之后只改数字、格子和状态，得分时播一次放大动画
    // squad：小队对战（#187），两边写"我方 / 敌方"，左边也有一行状态（队友活着 / 重生倒计时，见 setSquad）
    setScore(mine, theirs, target, squad = false) {
      const el = this.el.wave;
      const prev = this.fx.score;
      if (!prev || prev.target !== target || prev.squad !== squad) {
        const pips = (side) => '<span class="pips">' + '<i></i>'.repeat(target) + '</span>';
        el.className = 'duel';
        el.style.setProperty('--pip', Math.max(5, Math.min(22, 130 / target - 4)) + 'px');
        el.innerHTML =
          '<div class="side l"><span class="who">' + (squad ? '我方' : '你') + svg(ICONS.me) + '</span>' + pips() + (squad ? '<span class="st"></span>' : '') + '</div>' +
          '<div class="mid"><b class="me">0</b><i>:</i><b class="en">0</b><small>先到 ' + target + '</small></div>' +
          '<div class="side r"><span class="who">' + svg(ICONS.enemy) + (squad ? '敌方' : '敌') + '</span>' + pips() + '<span class="st"></span></div>' +
          '<div class="mp">' + '<span>赛点</span></div>';
        this.fx.score = { mine: 0, theirs: 0, target, squad };
        this.fx.enemyKey = '';
        this.fx.squadKey = '';
      }
      const s = this.fx.score;
      const nums = el.querySelectorAll('.mid b');
      const fill = (side, n, gained) => {
        el.querySelectorAll('.side.' + side + ' .pips i').forEach((p, i) => {
          p.classList.toggle('on', i < n);
          if (gained && i === n - 1) H.replay(p, 'new');
        });
      };
      if (mine !== s.mine || !prev) { nums[0].textContent = mine; fill('l', mine, mine > s.mine); if (mine > s.mine) H.replay(nums[0], 'pop'); }
      if (theirs !== s.theirs || !prev) { nums[1].textContent = theirs; fill('r', theirs, theirs > s.theirs); if (theirs > s.theirs) H.replay(nums[1], 'pop'); }
      s.mine = mine; s.theirs = theirs;
      // 赛点：任何一方差一杀就赢（还没分出胜负）
      const mp = Math.max(mine, theirs) === target - 1 && target > 1;
      if (mp !== this.fx.mp) {
        this.fx.mp = mp;
        el.classList.toggle('match-point', mp);
        if (mp && this.audio) this.audio.heartbeat();
      }
    },

    // 计分牌右侧的对手状态：weapon = 'rifle' | 'pistol'（活着时手上的枪），respawn = 重生还剩几秒（阵亡中），null = 不显示
    setEnemy(weapon, respawn) {
      if (!this.fx.score) return;
      const key = respawn > 0 ? 'd' + Math.ceil(respawn * 10) : weapon || '';
      if (key === this.fx.enemyKey) return;
      this.fx.enemyKey = key;
      const st = this.el.wave.querySelector('.st');
      if (respawn > 0) st.innerHTML = '<span class="dead">' + svg(ICONS.enemy) + '重生 ' + respawn.toFixed(1) + '</span>';
      else st.innerHTML = weapon ? '<span class="alive"><i></i>' + GUN[weapon] + '</span>' : '';
    },

    // 小队对战的两队状态（#187）：allies / foes 每人一项，0 = 活着（一个亮点），> 0 = 阵亡、还有几秒重生。
    // 左边是队友（不含你自己），右边是敌人。没变就不动 DOM
    setSquad(allies, foes) {
      if (!this.fx.score) return;
      const key = allies.concat(['|'], foes).map((t) => (typeof t === 'number' ? Math.ceil(t * 10) : t)).join(',');
      if (key === this.fx.squadKey) return;
      this.fx.squadKey = key;
      const row = (list, icon) => list.map((t) => t > 0
        ? '<span class="dead">' + svg(icon) + t.toFixed(1) + '</span>'
        : '<span class="alive"><i></i></span>').join('');
      const st = this.el.wave.querySelectorAll('.st');
      if (st[0]) st[0].innerHTML = row(allies, ICONS.me);
      if (st[1]) st[1].innerHTML = row(foes, ICONS.enemy);
    },

    // ---------- 计分牌：波次 ----------
    // 每个敌人一格，打死一个灭一个；bots.js 每帧都调，没变就不动 DOM
    setWave(wave, alive, total) {
      this.waveNum = wave;
      this.waveAlive = alive;   // 暂停界面要显示
      this.waveTotal = total;
      const key = wave + '/' + alive + '/' + total;
      if (key === this.fx.waveKey) return;
      this.fx.waveKey = key;
      this.el.wave.className = 'waves';
      this.el.wave.innerHTML = '<span class="lbl">WAVE</span><b>' + wave + '</b><span class="en">' +
        Array.from({ length: total }, (_, i) => '<i class="' + (i < alive ? '' : 'x') + '"></i>').join('') + '</span>';
    },

    // ---------- 击杀 ----------
    // kind：'body' | 'head' | 'frag' | 'self'（对手被自己的雷炸死，不是你的击杀：灰色手雷）
    killMark(kind) {
      const el = $('kill-mark');
      el.innerHTML = '<svg class="burst" viewBox="0 0 150 150" aria-hidden="true"><g stroke-linecap="round"><path d="M75 8v20M75 122v20M8 75h20M122 75h20" stroke-width="3"/>' +
        '<path d="M28 28l12 12M122 28l-12 12M28 122l12-12M122 122l-12-12" stroke-width="2" opacity=".6"/></g></svg>' +
        svg(kind === 'self' ? ICONS.frag : ICONS[kind] || SKULL);
      el.style.setProperty('--t', Game.Config.eventFx.killMark + 's');
      el.className = '';
      void el.offsetWidth;
      el.className = 'show ' + kind;
    },

    // 拿到赏金：一个 "+$300" 从准星下方飞到钱数，到了钱数跳一下；到上限时钱数旁边写"钱已到上限"
    moneyGain(amount, label) {
      const gain = this.el.moneyGain;
      if (amount <= 0) {
        gain.textContent = '钱已到上限';
        gain.classList.remove('spend');
        H.replay(gain, 'show');
        return;
      }
      const fly = $('money-fly');
      const r = this.el.moneyVal.getBoundingClientRect();
      fly.textContent = '+$' + amount;
      fly.style.setProperty('--tx', (r.left + r.width / 2 - window.innerWidth / 2) + 'px');
      fly.style.setProperty('--ty', (r.top + r.height / 2 - window.innerHeight / 2) + 'px');
      fly.style.setProperty('--t', Game.Config.eventFx.moneyFly + 's');
      H.replay(fly, 'show');
      clearTimeout(this.fx.moneyT);
      this.fx.moneyT = setTimeout(() => H.replay(this.el.money, 'gained'), Game.Config.eventFx.moneyFly * 800);
    },

    // ---------- 被击杀 ----------
    // info：{ name, weapon: 'rifle'|'pistol'|null, gunName, cause: 'head'|'frag'|'body', self, hp, maxHp, dealt: { hits, dmg }, taken }
    // respawn：几秒后重生（对决），null = 不重生（波次 / 对决最后一条命）
    showDeath(info, respawn) {
      document.body.classList.add('dead-fx');
      $('death-fx').classList.add('on');
      this.fx.card = { info, respawn, total: respawn, delay: Game.Config.eventFx.death.cardDelay, shown: false };
    },

    clearDeath() {
      document.body.classList.remove('dead-fx');
      $('death-fx').classList.remove('on');
      $('killer-card').className = '';
      $('killer-mark').style.opacity = 0;
      if (this.fx) this.fx.card = null;
      this.portraitWanted = false;
    },

    // 杀你的人在屏幕上的位置（main.js 每帧算好传进来），null = 看不见
    setKillerMark(x, y) {
      const el = $('killer-mark');
      if (x === null) { el.style.opacity = 0; return; }
      el.style.opacity = 1;
      el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    },

    renderCard() {
      const { info, respawn } = this.fx.card;
      const chip = info.cause === 'head' ? '<span class="chip hs">' + svg(ICONS.crosshair) + '爆头</span>'
        : info.cause === 'frag' ? '<span class="chip hs">' + svg('<circle cx="12" cy="14" r="6" fill="currentColor"/><path d="M10 8V5h4v3" stroke="currentColor" stroke-width="2" fill="none"/>') + '手雷</span>' : '';
      const hp = info.self ? '' : '<span class="hp">剩余 <span class="b"><i style="width:' + Math.max(0, Math.min(100, info.hp / info.maxHp * 100)).toFixed(0) + '%"></i></span><b>' + Math.max(0, Math.ceil(info.hp)) + '</b></span>';
      const gun = info.weapon ? '<span class="gun" title="' + (info.gunName || '') + '">' + GUN[info.weapon] + '</span>' : '';
      const stats = info.self ? '' : '<div class="dmg">你打中他 ' + info.dealt.hits + ' 次 · ' + Math.round(info.dealt.dmg) + '　　他打中你 ' + info.taken + ' 次</div>';
      const el = $('killer-card');
      el.innerHTML =
        '<canvas class="face" width="104" height="124"></canvas>' +
        '<div class="info"><div class="chips"><span class="chip kd">' + svg(SKULL) + '被击杀</span>' + chip + '</div>' +
        '<div><span class="nm">' + info.name + '</span><span class="en">KILLED BY</span></div>' +
        '<div class="row">' + gun + hp + '</div>' + stats + '</div>' +
        (respawn ? '<div class="ring"><svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="25" class="bg"/><circle cx="30" cy="30" r="25" class="fg"/>' +
          '<text x="30" y="38" text-anchor="middle"></text></svg></div>' : '');
      el.className = 'show' + (info.self ? ' self' : '');
      this.portraitWanted = !info.self;   // main.js 在下一帧画完后从画面上截他的样子（portrait）
      if (info.self) el.querySelector('.face').outerHTML = '<div class="face icon">' + svg(ICONS.frag) + '</div>';
    },

    // main.js 渲染完后调用：从 3D 画面上截一块（杀你的人）画到卡片的头像上。rect 是画布像素
    portrait(canvas, rect) {
      this.portraitWanted = false;
      const face = $('killer-card').querySelector('canvas.face');
      if (!face) return;
      const g = face.getContext('2d');
      if (!rect) { face.classList.add('none'); return; }
      g.drawImage(canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, face.width, face.height);
    },

    // ---------- 胜负 ----------
    // result：'win' | 'lose'；delay 秒后（决胜一击的慢动作放完）徽章砸下来
    // label（关卡过关用，#397）：{ text, en, sub } 换掉"胜利 / VICTORY"和下面那行比分
    bigMoment(result, mine, theirs, delay = 0, label = null) {
      const el = $('big-moment');
      const win = result === 'win';
      el.style.setProperty('--d', delay + 's');
      el.innerHTML = '<div class="wing"><span class="bar"></span>' + svg(win ? ICONS.star : ICONS.enemy) + '<span class="bar r"></span></div>' +
        (label ? stamp(label.text, label.en) : stamp(win ? '胜利' : '失败', win ? 'VICTORY' : 'DEFEAT', win ? '' : 'lose')) +
        '<div class="sub">' + (label ? label.sub : '<b>' + mine + '</b> : <i>' + theirs + '</i>') + '</div>';
      el.className = 'show ' + (win ? 'win' : 'lose');
      if (this.audio) setTimeout(() => (win ? this.audio.victory() : this.audio.defeat()), delay * 1000);
    },

    // ---------- 关卡（#397） ----------
    // 计分牌：第几关 + 这条命杀了几个 / 定额，定额每人一格，杀一个亮一格（阵亡清零时全灭）。没变就不动 DOM
    setLevel(n, kills, quota) {
      this.levelInfo = { n, kills, quota };   // 暂停界面要显示
      const key = 'L' + n + '/' + kills + '/' + quota;
      if (key === this.fx.waveKey) return;
      this.fx.waveKey = key;
      const el = this.el.wave;
      el.className = 'waves level';
      el.style.setProperty('--pip', Math.max(6, Math.min(14, 150 / quota - 5)) + 'px');
      el.innerHTML = '<span class="lbl">LEVEL ' + n + '</span><b>' + kills + '</b><span class="of">/ ' + quota + '</span><span class="en">' +
        Array.from({ length: quota }, (_, i) => '<i class="' + (i < kills ? '' : 'x') + '"></i>').join('') + '</span>';
    },

    levelBanner(n) {
      const el = $('wave-banner');
      el.innerHTML = '<div class="strip"></div>' + stamp('第 ' + n + ' 关', 'LEVEL ' + String(n).padStart(2, '0'), 'gold');
      el.className = '';
      void el.offsetWidth;
      el.className = 'show';
      if (this.audio) this.audio.waveStart();
    },

    // ---------- 波次 ----------
    waveBanner(wave) {
      const el = $('wave-banner');
      el.innerHTML = '<div class="strip"></div>' + stamp('来袭', 'WAVE ' + String(wave).padStart(2, '0'), 'gold');
      el.className = '';
      void el.offsetWidth;
      el.className = 'show';
      if (this.audio) this.audio.waveStart();
    },

    // 攻守地图开局（#329）：这一局你是攻还是守
    roleBanner(role) {
      const el = $('wave-banner');
      el.innerHTML = '<div class="strip"></div>' + (role === 'defend' ? stamp('守楼', 'DEFEND') : stamp('攻楼', 'ATTACK', 'gold'));
      el.className = '';
      void el.offsetWidth;
      el.className = 'show';
    },

    waveClear(wave) {
      const el = $('wave-banner');
      el.innerHTML = '<div class="check">' + svg(ICONS.check) + '</div>' + stamp('清空', 'WAVE ' + String(wave).padStart(2, '0') + ' CLEAR', 'clear');
      el.className = '';
      void el.offsetWidth;
      el.className = 'show clear';
      if (this.audio) this.audio.waveClear();
    },

    // ---------- 每帧（hud.update 里调） ----------
    fxUpdate(dt, player) {
      // 出生保护（#97）：盾牌 + 倒计时环；保护结束（时间到或开枪）时裂开
      const sh = $('shield');
      const prot = this.mode !== 'range' && player.alive ? player.protect || 0 : 0;
      if (prot > 0) {
        if (!sh.classList.contains('on')) sh.className = 'on';
        sh.style.setProperty('--p', (prot / (player.protectMax || Game.Config.spawnProtect.time)).toFixed(3));
      } else if (this.fx.shield > 0 && player.alive) {
        sh.className = '';
        void sh.offsetWidth;
        sh.className = 'break';
        if (this.audio) this.audio.shieldBreak();
      } else if (!player.alive && sh.classList.contains('on')) {
        sh.className = '';
      }
      this.fx.shield = prot;

      // 对手卡片：死后 cardDelay 秒出来；重生圆环倒数
      const c = this.fx.card;
      if (c) {
        c.delay -= dt;
        if (!c.shown && c.delay <= 0) { c.shown = true; this.renderCard(); }
        if (c.respawn) {
          c.respawn = Math.max(0, c.respawn - dt);
          const ring = c.shown && $('killer-card').querySelector('.ring');
          if (ring) {
            ring.querySelector('.fg').style.strokeDasharray = (157 * c.respawn / c.total).toFixed(1) + ' 157';
            ring.querySelector('text').textContent = Math.ceil(c.respawn);
          }
        }
      }
    },
  });
})();
