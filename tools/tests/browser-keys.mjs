// 对局里的浏览器快捷键和慢走（#277）：
//   1. 锁着鼠标时 Ctrl+R（蹲着换弹）、Ctrl+D、Ctrl+W、F5、Alt 都被 preventDefault；普通按键（W、Shift）不拦；首页不拦
//   2. 对局中（离开首页以后）beforeunload 被拦下（浏览器弹"确定离开吗"），首页不拦
//   3. 按住 Shift 慢走没有脚步声，NPC 也听不到；正常走路有
// Ctrl+W / T / N 这类浏览器保留键 preventDefault 在真浏览器里拦不住，靠全屏的 Keyboard Lock，无头浏览器测不了，要真机试
// 用法（在仓库根目录）：node tools/tests/browser-keys.mjs
import { openGame } from '../lib/game-page.mjs';
import { checker, installTick, done } from '../lib/test-kit.mjs';

const g = await openGame({ width: 960, height: 540 });
const p = g.page;
const kit = checker(), { check } = kit;
await installTick(p);

// 1、2：在同一段同步代码里临时设 locked，真实的帧循环插不进来
const keys = await p.evaluate(() => {
  const key = (code, mods = {}) => {
    const e = new KeyboardEvent('keydown', { code, cancelable: true, bubbles: true, ...mods });
    document.dispatchEvent(e);
    game.input.releaseAll();
    return e.defaultPrevented;
  };
  const unload = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  const out = {};
  game.ui.show('home');
  out.homeCtrlR = key('KeyR', { ctrlKey: true });
  out.homeUnload = unload();
  game.ui.show(null);
  game.startMode('duel');
  game.input.locked = true;
  out.ctrlR = key('KeyR', { ctrlKey: true });
  out.ctrlD = key('KeyD', { ctrlKey: true });
  out.ctrlW = key('KeyW', { ctrlKey: true });
  out.f5 = key('F5');
  out.alt = key('AltLeft', { altKey: true });
  out.w = key('KeyW');
  out.shift = key('ShiftLeft', { shiftKey: true });
  game.input.locked = false;
  out.gameUnload = unload();
  game.ui.show('pause');
  out.pauseUnload = unload();
  game.ui.show(null);
  return out;
});
check(keys.ctrlR && keys.ctrlD && keys.ctrlW && keys.f5 && keys.alt, '对局里 Ctrl+R / Ctrl+D / Ctrl+W / F5 / Alt 被拦下', keys);
check(!keys.w && !keys.shift, '普通按键不拦', keys);
check(!keys.homeCtrlR && !keys.homeUnload, '首页不拦快捷键、关页面不确认', keys);
check(keys.gameUnload && keys.pauseUnload, '对局中、暂停时关页面先确认', keys);

// 3：慢走没有脚步声
const steps = await p.evaluate(() => {
  const bot = game.bots.bots[0];
  bot.update = () => false;
  let n = 0, heard = 0;
  const step0 = game.audio.step.bind(game.audio);
  game.audio.step = (...a) => { n++; return step0(...a); };
  const hear0 = bot.hearStep.bind(bot);
  bot.hearStep = (...a) => { heard++; return hear0(...a); };
  const run = (keys) => {
    const pl = game.player;
    pl.position.set(0, 0, 21); pl.velocity.set(0, 0, 0); pl.yaw = 0;
    bot.pos.set(0, 0, 10); bot.updateBox();
    for (const k of [...game.input.down]) game.input.down.delete(k);
    tick(0.3);
    n = 0; heard = 0;
    for (const k of keys) hold(k);
    tick(2);
    for (const k of keys) release(k);
    return { steps: n, heard };
  };
  return { walk: run(['KeyW']), slow: run(['KeyW', 'ShiftLeft']) };
});
check(steps.walk.steps > 0 && steps.walk.heard > 0, '正常走路有脚步声，NPC 听得到', steps.walk);
check(steps.slow.steps === 0 && steps.slow.heard === 0, '按住 Shift 慢走没有脚步声，NPC 听不到', steps.slow);

await done(g, kit);
