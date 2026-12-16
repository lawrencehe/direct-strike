#!/usr/bin/env node
// 按指定的机位截图（#340）：看模型、贴图在游戏里的样子，不跑任何检查。
//   tools/run.sh node tools/shots.mjs [--map maps/outpost.json] [--name 前缀] [--size 1280x720] "名字:x,y,z>tx,ty,tz" …
// 例：tools/run.sh node tools/shots.mjs --map maps/outpost.json --name outpost "south:4,5,6>4,3,-14"
// 截图在 tools/out/shots/<前缀>-<名字>.jpg。界面、枪模、NPC 都藏起来。
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { openGame, OUT } from './lib/game-page.mjs';
import { installTick } from './lib/test-kit.mjs';
const args = process.argv.slice(2), opt = {}, cams = [];
for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i]; else cams.push(args[i]); }
const ROOT = new URL('../', import.meta.url).pathname;
const [W, H] = (opt.size || '1280x720').split('x').map(Number);
const dir = path.join(OUT, 'shots');
mkdirSync(dir, { recursive: true });
const g = await openGame({ width: W, height: H, ...(opt.map ? { mapFile: path.resolve(ROOT, opt.map) } : {}) });
const p = g.page;
await installTick(p);
await p.evaluate(() => {
  game.ui.show(null); game.input.locked = false;
  Game.Config.bots.situation.on = false;
  game.startMode('range');
  for (const b of game.bots.bots) { b.pos.set(80, 0, 80); b.updateBox(); b.update = () => false; }
});
for (const c of cams) {
  const [name, rest] = c.split(':'), [a, b] = rest.split('>').map((s) => s.split(',').map(Number));
  await p.evaluate(([a, b]) => {
    const pl = game.player, c = a, l = b;
    document.getElementById('hud').style.display = 'none';
    pl.alive = true;
    pl.position.set(c[0], c[1] - 1.6, c[2]); pl.velocity.set(0, 0, 0);
    pl.yaw = Math.atan2(-(l[0] - c[0]), -(l[2] - c[2]));
    pl.pitch = Math.atan2(l[1] - c[1], Math.hypot(l[0] - c[0], l[2] - c[2]));
    pl.update(0, game.input); game.camera.updateMatrixWorld();
    pl.alive = false;   // 不画手里的枪
  }, [a, b]);
  await p.waitForTimeout(1200);
  const file = path.join(dir, (opt.name || 'shot') + '-' + name + '.jpg');
  await p.screenshot({ path: file, type: 'jpeg', quality: 88 });
  console.log('截图', path.relative(ROOT, file));
}
console.log('页面报错 ' + g.problems.length + ' 条' + (g.problems.length ? '：' + g.problems.slice(0, 5).join(' | ') : ''));
await g.close();
process.exit(g.problems.length ? 1 : 0);
