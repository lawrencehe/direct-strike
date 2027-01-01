// 首页模式列表的回归测试（#201）：停在首页、还没下载资源创建游戏（这时 window.game 是 <canvas id="game">，不是游戏对象）
//   1. 逐个点模式：只有点的那条亮，标题跟着换，获胜杀数 / 对手等级按模式显示
//   2. 每个模式存进设置后刷新网页：首页正常打开，还是那条亮
// 用法（在仓库根目录）：node tools/tests/home-menu.mjs
import { openGame } from '../lib/game-page.mjs';
import { checker, done } from '../lib/test-kit.mjs';

const g = await openGame({ width: 1280, height: 720, cold: true });
const p = g.page;
const kit = checker(), { check } = kit;
const state = () => p.evaluate(() => ({
  error: window.gameError || null,
  created: !!(window.game && window.game.startMode),
  home: document.getElementById('scr-home').classList.contains('on'),
  on: [...document.querySelectorAll('#mode-list .mode.on')].map((b) => b.dataset.mode),
  title: document.getElementById('mode-title').textContent,
  duelOpt: document.getElementById('opt-duel').style.display !== 'none',
  botOpt: document.getElementById('opt-bot').style.display !== 'none',
  tags: document.getElementById('mode-tags').textContent,
}));
// 首页不显示的模式（hidden，波次 #239）不在列表里，也存不进设置，不查
const modes = await p.evaluate(() => Object.entries(Game.UI.MODES).filter(([, m]) => !m.hidden).map(([key, m]) => ({ key, title: m.title, npc: m.npc })));
const good = (s, m) => !s.error && !s.created && s.home && s.on.join() === m.key && s.title === m.title
  && s.duelOpt === ['duel', 'squad'].includes(m.key) && s.botOpt === (m.npc && m.key !== 'levels') && s.tags.length > 0;   // 关卡的对手等级由关卡表定，不单独选（#397）

for (const m of modes) {
  await p.click(`#mode-list [data-mode="${m.key}"]`);
  const s = await state();
  check(good(s, m), `点"${m.title}"：只有这条亮，右边选项跟着换`, s);
}
for (const m of modes) {
  await p.evaluate((k) => Game.Settings.set('mode', k), m.key);
  await p.reload({ waitUntil: 'commit' });
  await p.waitForFunction(() => (window.Game && Game.Main && Game.Main.ready) || window.gameError);
  const s = await state();
  check(good(s, m), `存着"${m.title}"刷新网页：首页正常，还是这条亮`, s);
}

await done(g, kit);
