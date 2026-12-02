// #162 的针对性测试：关键事件的表现（js/hudfx.js）
//   1. 对决开局：计分牌（A 战术面板）的结构、进度格数 = 先到几杀；右侧显示对手手上的枪；
//      出生保护：玩家血条旁的盾牌亮着、NPC 罩着护盾外壳（不再闪烁）；保护结束时盾牌裂开、外壳胀开散掉后拿掉
//   2. 爆头击杀：准星下方弹出爆头骷髅、赏金从准星飞到钱数、我方数字放大、点亮一格；计分牌右侧变成重生倒计时；
//      手雷击杀是手雷图标；对手被自己的雷炸死是灰色手雷、不加分
//   3. 赛点：差一杀时计分牌加 match-point（金色、"赛点"小牌）
//   4. 被击杀：画面去色、四角压暗、声音变闷，镜头转向杀你的人、他头上出菱形框；
//      对手卡片：名字（形象名）、被击杀 + 爆头标签、枪、剩余血量、互相打中几次、重生圆环；重生后全部收掉
//   5. 决胜一击：慢动作、胜利徽章（钢印大字）、过一会儿进结算
//   6. 波次：开局橙色条幅"来袭"、计分牌每个敌人一格；全清后打勾"清空"
// 用法（在仓库根目录）：node tools/tests/event-fx.mjs
// 截图在 tools/out/tests/event-fx/：protect、kill、match-point、death、victory、wave
import { mkdirSync } from 'node:fs';
import { openGame } from '../lib/game-page.mjs';
const OUT = new URL('../out/tests/event-fx/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const g = await openGame({ width: 1280, height: 720 });
const p = g.page;
let fails = 0;
const check = (ok, name, v) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, v === undefined ? '' : JSON.stringify(v)); };
// 截图：开发机几秒才出一帧，CSS 动画等不到截图就放完了。截图前把指定元素上的动画停在 ms 毫秒处
const shot = async (name, hold = {}) => {
  await p.evaluate((hold) => {
    for (const a of document.getAnimations()) {
      const el = a.effect && a.effect.target;
      if (a instanceof CSSTransition) { a.finish(); continue; }   // 刚开始的过渡（去色恢复、血条）直接走完，不然截到的是起点
      const sel = el && Object.keys(hold).find((s) => el.closest(s));
      if (sel) { a.pause(); a.currentTime = hold[sel]; }
    }
  }, hold);
  await p.waitForTimeout(500);
  await p.screenshot({ path: OUT + name + '.jpg', type: 'jpeg', quality: 85 });
  await p.evaluate(() => { for (const a of document.getAnimations()) if (a.playState === 'paused') a.play(); });
};

await p.evaluate(async () => {
  await Promise.all(Game.Character.paths().map((path) => Game.Character.load(path)));
  game.ui.show(null);
  game.input.locked = false;
  const $ = (s) => document.querySelector(s);
  window.$q = $;
  window.tick = (sec, step = 1 / 60) => {
    for (let t = 0; t < sec - 1e-9; t += step) {
      const pl = game.player;
      if (pl.alive) { pl.update(step, game.input); game.camera.updateMatrixWorld(); }
      else pl.updateDead(step);
      game.bots.update(step); game.hud.update(step, pl);
      game.input.endFrame();
    }
  };
  // NPC 不动不开枪，但出生保护照常倒数、外壳照常跟着（syncModel）；死了用真的 update（布娃娃）
  window.freeze = () => {
    for (const b of game.bots.bots) {
      if (b.frozen) continue;
      const orig = b.update.bind(b);
      b.frozen = true;
      b.update = (dt) => (b.alive ? (b.protect = Math.max(0, b.protect - dt), b.syncModel(dt), false) : orig(dt));
    }
  };
  // 找一块空地，玩家站南边看北，NPC 站在前面 6 米
  window.openSpot = () => {
    const cs = game.world.colliders.filter((c) => c.max.y > 0.05);
    for (let x = -30; x <= 30; x += 2) for (let z = -30; z <= 30; z += 2) {
      if (!cs.some((c) => c.max.x > x - 3 && c.min.x < x + 3 && c.max.z > z - 9 && c.min.z < z + 5)) return { x, z };
    }
    throw new Error('找不到空地');
  };
  window.place = () => {
    const o = openSpot(), pl = game.player, b = game.bots.bots.find((x) => x.alive);
    pl.position.set(o.x, 0, o.z + 3); pl.yaw = 0; pl.pitch = 0;
    if (b) { b.pos.set(o.x, 0, o.z - 3); b.yaw = 0; b.updateBox(); }
    tick(0.02);
    return b;
  };
  window.kill = (b, hit) => b.takeDamage(999, { point: b.pos.clone().setY(1.6), dir: new THREE.Vector3(0, 0, -1), ...hit });
});

// ---- 1. 对决开局 ----
let r = await p.evaluate(() => {
  game.startMode('duel');
  freeze(); place();
  const b = game.bots.bots[0];
  tick(0.1);
  return {
    cls: $q('#wave-info').className, pipsL: document.querySelectorAll('#wave-info .l .pips i').length,
    pipsR: document.querySelectorAll('#wave-info .r .pips i').length, gun: !!$q('#wave-info .st .alive svg'),
    shield: $q('#shield').className, shell: !!b.shell && b.shell.parent === game.scene, visible: b.model.root.visible,
    winScore: game.bots.winScore,
  };
});
check(r.cls.includes('duel') && r.pipsL === r.winScore && r.pipsR === r.winScore, '计分牌：战术面板，进度格 = 先到几杀', r);
check(r.gun, '计分牌右侧：对手手上的枪');
check(r.shield === 'on', '出生保护：盾牌亮着', r.shield);
check(r.shell && r.visible, 'NPC：罩着护盾外壳、模型不闪', r);
await shot('protect');
r = await p.evaluate(() => {
  const b = game.bots.bots[0];
  tick(1.2);
  const mid = { shield: $q('#shield').className, breaking: b.shellBreak >= 0, hasShell: !!b.shell };
  tick(0.5);
  return { ...mid, after: !!b.shell, inScene: game.scene.children.some((o) => o.material && o.material.uniforms && o.material.uniforms.opacity && o.material.uniforms.time) };
});
check(r.shield === 'break', '保护结束：盾牌裂开', r.shield);
check(r.breaking && !r.after && !r.inScene, 'NPC 外壳胀开散掉后从场景拿掉', r);
// 外壳正在散开时被打死：照样散完拿掉，不留在尸体上
r = await p.evaluate(() => {
  game.startMode('duel');
  freeze(); place();
  const b = game.bots.bots[0];
  tick(0.1);
  b.protect = 0;
  tick(0.05);
  const breaking = !!b.shell && b.shellBreak >= 0;
  kill(b, { part: 'body' });
  tick(0.5);
  return { breaking, after: !!b.shell };
});
check(r.breaking && !r.after, '外壳散开时被打死：照样散完拿掉', r);
await p.evaluate(() => { game.startMode('duel'); freeze(); place(); game.bots.bots[0].protect = 0; game.player.protect = 0; tick(0.5); });

// ---- 2. 爆头击杀 ----
r = await p.evaluate(() => {
  const b = game.bots.bots[0];
  game.economy.money = 1000; game.economy.showMoney();
  kill(b, { part: 'head' });
  tick(0.05);
  return {
    mark: $q('#kill-mark').className, fly: $q('#money-fly').className, flyText: $q('#money-fly').textContent,
    score: $q('#wave-info .mid b.me').textContent, pop: $q('#wave-info .mid b.me').className,
    on: document.querySelectorAll('#wave-info .l .pips i.on').length, st: $q('#wave-info .st').textContent, banner: !!$q('#banner'),
  };
});
check(r.mark.includes('show') && r.mark.includes('head'), '爆头：准星下方爆头骷髅', r.mark);
check(r.fly.includes('show') && r.flyText === '+$500', '赏金 +$500 飞向钱数', r);
check(r.score === '1' && r.pop.includes('pop') && r.on === 1, '我方 1 分、数字放大、点亮一格', r);
check(r.st.includes('重生'), '计分牌右侧：对手重生倒计时', r.st);
check(!r.banner, '没有中间那行字（#banner 已删）');
await shot('kill', { '#kill-mark': 220, '#money-fly': 250, '#wave-info': 150 });

// 手雷击杀、对手被自己的雷炸死
r = await p.evaluate(() => {
  tick(3.2); freeze(); place();
  const b = game.bots.bots.find((x) => x.alive);
  b.protect = 0;
  kill(b, { part: 'body', explosion: true });
  const frag = $q('#kill-mark').className;
  tick(3.2); freeze(); place();
  const b2 = game.bots.bots.find((x) => x.alive);
  b2.protect = 0;
  const s0 = game.bots.score.player;
  kill(b2, { part: 'body', explosion: true, byBot: true });
  return { frag, self: $q('#kill-mark').className, scoreSame: game.bots.score.player === s0 };
});
check(r.frag.includes('frag'), '手雷击杀：手雷图标', r.frag);
check(r.self.includes('self') && r.scoreSame, '被自己的雷炸死：灰色手雷、不加分', r);

// ---- 3. 赛点 ----
r = await p.evaluate(() => {
  tick(3.2); freeze(); place();
  const b = game.bots.bots.find((x) => x.alive);
  b.protect = 0;
  game.bots.score.player = game.bots.winScore - 2;
  kill(b, { part: 'body' });
  tick(0.1);
  return { cls: $q('#wave-info').className, score: game.bots.score.player, win: game.bots.winScore };
});
check(r.cls.includes('match-point') && r.score === r.win - 1, '赛点：计分牌金色 + 赛点小牌', r);
await shot('match-point');

// ---- 4. 被击杀 ----
r = await p.evaluate(() => {
  tick(3.2); freeze();
  const b = place();
  b.protect = 0;
  b.takeDamage(30, { part: 'body' }); b.takeDamage(20, { part: 'leg' });   // 你打中他 2 次 50 血
  b.hitsOnPlayer = 3;
  game.player.protect = 0;
  game.player.yaw = Math.PI;   // 背对着他，看镜头会不会转过去
  tick(0.02);
  game.player.takeDamage(999, b.pos, { part: 'head', bot: b });
  const dead = document.body.classList.contains('dead-fx');
  tick(Game.Config.eventFx.death.cardDelay + 0.3);
  const yawTo = Math.atan2(-(b.pos.x - game.camera.position.x), -(b.pos.z - game.camera.position.z));
  let dy = yawTo - game.camera.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  const card = $q('#killer-card');
  return {
    dead, fx: $q('#death-fx').className, muffle: game.audio.post ? game.audio.post.frequency.value : null,
    turned: Math.abs(dy), card: card.className, name: card.querySelector('.nm') && card.querySelector('.nm').textContent,
    label: b.model.label, chips: [...card.querySelectorAll('.chip')].map((c) => c.textContent),
    gun: !!card.querySelector('.gun svg'), hp: card.querySelector('.hp b') && card.querySelector('.hp b').textContent,
    dmg: card.querySelector('.dmg') && card.querySelector('.dmg').textContent, ring: !!card.querySelector('.ring'),
  };
});
check(r.dead && r.fx === 'on', '被击杀：画面去色、四角压暗', r);
check(r.turned < 0.35, '镜头转向杀你的人', r.turned);
check(r.card.includes('show') && r.name === r.label, '对手卡片：名字是他的形象名', r);
check(r.chips.join() === '被击杀,爆头', '卡片标签：被击杀 + 爆头', r.chips);
check(r.gun && r.hp === '50' && r.dmg.includes('2 次') && r.dmg.includes('50') && r.dmg.includes('他打中你 3 次'), '卡片：枪、剩余 50 血、互相打中几次', r);
check(r.ring, '卡片：重生圆环');
// 开发机软件渲染几秒才出一帧：等真实循环画完一帧（截头像、算菱形框都在帧里）
await p.waitForFunction(() => !game.hud.portraitWanted, null, { timeout: 180000 });
await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
r = await p.evaluate(() => ({ mark: $q('#killer-mark').style.opacity, portrait: (() => { const c = $q('#killer-card canvas.face'); if (!c) return 'none'; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s; })() }));
check(r.mark === '1', '杀你的人头上的菱形框', r.mark);
check(typeof r.portrait === 'number' && r.portrait > 0, '卡片头像：从画面上截到他', r.portrait);
await shot('death');
r = await p.evaluate(() => {
  // 重生（main.js 的 respawnPlayer 不对外，按它的步骤来：startMode 之外只能看 clearDeath）
  game.hud.clearDeath(); game.audio.setMuffle(false);
  return { dead: document.body.classList.contains('dead-fx'), card: $q('#killer-card').className };
});
check(!r.dead && r.card === '', '重生后去色和卡片都收掉', r);

// ---- 5. 决胜一击 ----
r = await p.evaluate(() => {
  window._resultDelay = Game.Config.eventFx.resultDelay;
  Game.Config.eventFx.resultDelay = 15;   // 开发机截图慢，先别进结算
  game.startMode('duel');
  freeze(); place();
  const b = game.bots.bots[0];
  b.protect = 0; game.player.protect = 0;
  game.bots.score.player = game.bots.winScore - 1;
  kill(b, { part: 'head' });
  return { big: $q('#big-moment').className, text: $q('#big-moment .stamp .t').textContent, en: $q('#big-moment .stamp .en').textContent, phase: game.bots.phase };
});
check(r.big.includes('show') && r.big.includes('win') && r.text === '胜利' && r.en === 'VICTORY', '胜利徽章：钢印"胜利"', r);
await shot('victory', { '#big-moment': 1600 });
await p.waitForFunction(() => game.ui.screen === 'result', null, { timeout: 60000 }).catch(() => {});
r = await p.evaluate(() => { Game.Config.eventFx.resultDelay = window._resultDelay; return game.ui.screen; });
check(r === 'result', '徽章之后进结算界面', r);

// ---- 6. 波次 ----
r = await p.evaluate(() => {
  game.ui.show(null);
  game.startMode('waves');
  freeze(); place();
  const n = game.bots.bots.length;
  tick(0.05);
  const start = { banner: $q('#wave-banner').className, text: $q('#wave-banner .stamp .t').textContent, cls: $q('#wave-info').className, pips: document.querySelectorAll('#wave-info .en i').length, n };
  game.player.protect = 0;
  return start;
});
check(r.banner.includes('show') && r.text === '来袭', '波次开始：条幅"来袭"', r);
check(r.cls === 'waves' && r.pips === r.n, '波次计分牌：每个敌人一格', r);
await shot('wave', { '#wave-banner': 700 });
r = await p.evaluate(() => {
  const bs = game.bots.bots.filter((b) => b.alive);
  kill(bs[0], { part: 'body' }); bs[0].protect = 0; kill(bs[0], { part: 'body' });
  tick(0.05);
  const x1 = document.querySelectorAll('#wave-info .en i.x').length;
  for (const b of bs) { b.protect = 0; kill(b, { part: 'body' }); }
  tick(0.1);
  return { x1, clear: $q('#wave-banner').className, text: $q('#wave-banner .stamp .t').textContent };
});
check(r.x1 === 1, '打死一个灭一格', r.x1);
check(r.clear.includes('clear') && r.text === '清空', '全清：打勾"清空"', r);

check(g.problems.length === 0, '控制台没有报错', g.problems);
await g.close();
console.log(fails ? fails + ' 项失败' : '全部通过');
process.exit(fails ? 1 : 0);
