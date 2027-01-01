// ============================================================
// 玩家设置：灵敏度、视野、音量、准星颜色、自动全屏、对决杀数、上次选的模式、上次买的主武器和手枪（#90）、天气 / 时段、对手等级（#154）、地图（#324）、关卡进度（#397）
// 存在浏览器 localStorage 里，下次打开还在。加载时把值写回 Game.Config，
// 游戏其他地方照常读 Game.Config，不用关心设置是从哪来的。
// 默认值和可调范围在 config.js 的 view / audio / duel / ui / loadout / bots.skill 里。
// ============================================================
Game.Settings = (() => {
  const KEY = 'direct-strike.settings.v1';
  const OLD_DUEL_KEY = 'direct-strike.duelWinScore';   // v0.16 及以前单独存的对决杀数
  const C = Game.Config;
  const L = C.loadout;
  // 枪的默认数值：上次买的哪把枪，就用"默认数值 + 那把枪自己写的覆盖项"拼出 weapons.rifle / weapons.pistol
  const baseGun = { rifle: { ...C.weapons.rifle }, pistol: { ...C.weapons.pistol } };

  // 每项设置：默认值 + 校验（存的值坏了就退回默认）
  const defaults = {
    sensitivity: 1,                          // 灵敏度倍率，乘 view.mouseSensitivity
    fov: C.view.fov,
    volume: C.audio.volume,
    crosshair: C.ui.crosshairColors[0],
    fullscreen: C.view.fullscreen,
    winScore: C.duel.winScore,
    mode: 'levels',                          // 新玩家默认进关卡（#397）
    rifle: Object.keys(L.rifle)[0],          // 上次买的主武器：F 套餐里没主武器时买它（#90）
    pistol: Object.keys(L.pistol)[0],        // 上次买的手枪：出生时拿它
    weather: C.weather.default,              // 天气 / 时段（#77），预设在 config.js 的 weather.presets
    botLevel: C.bots.skill.level,            // 对手等级（#154），等级在 config.js 的 bots.skill.levels
    map: C.map,                              // 地图（#324），可选的在 config.js 的 maps；换了要刷新页面（ui.js）
    level: 0,                                // 关卡模式选的是第几关（#397，从 0 数），关卡表在 config.js 的 levels.list
    levelsDone: [],                          // 打通过的关卡（序号）
  };
  const valid = {
    sensitivity: (v) => typeof v === 'number' && v >= C.ui.sensitivityRange[0] && v <= C.ui.sensitivityRange[1],
    fov: (v) => typeof v === 'number' && v >= C.ui.fovRange[0] && v <= C.ui.fovRange[1],
    volume: (v) => typeof v === 'number' && v >= 0 && v <= 1,
    crosshair: (v) => C.ui.crosshairColors.includes(v),
    fullscreen: (v) => typeof v === 'boolean',
    winScore: (v) => C.duel.winScoreOptions.includes(v),
    mode: (v) => ['levels', 'duel', 'squad', 'range'].includes(v),   // 波次首页不显示（#239），以前存的退回默认
    rifle: (v) => Object.prototype.hasOwnProperty.call(L.rifle, v),
    pistol: (v) => Object.prototype.hasOwnProperty.call(L.pistol, v),
    weather: (v) => Object.prototype.hasOwnProperty.call(C.weather.presets, v),
    botLevel: (v) => Object.prototype.hasOwnProperty.call(C.bots.skill.levels, v),
    map: (v) => Object.prototype.hasOwnProperty.call(C.maps, v),
    level: (v) => Number.isInteger(v) && v >= 0 && v < C.levels.list.length,
    levelsDone: (v) => Array.isArray(v) && v.every((i) => Number.isInteger(i) && i >= 0 && i < C.levels.list.length),
  };

  const baseSensitivity = C.view.mouseSensitivity;
  const values = { ...defaults };
  const listeners = [];

  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null') || {};
    const oldDuel = Number(localStorage.getItem(OLD_DUEL_KEY));
    if (saved.winScore === undefined && oldDuel) saved.winScore = oldDuel;
    for (const k of Object.keys(defaults)) if (valid[k](saved[k])) values[k] = saved[k];
  } catch (e) { /* 隐私模式下可能不可用，或者存的东西坏了：用默认 */ }

  // 把设置写回 Game.Config
  function apply() {
    C.view.mouseSensitivity = baseSensitivity * values.sensitivity;
    C.view.fov = values.fov;
    C.audio.volume = values.volume;
    C.view.fullscreen = values.fullscreen;
    C.duel.winScore = values.winScore;
    C.bots.skill.level = values.botLevel;
    C.map = values.map;
    C.levels.current = values.level;
    for (const slot of ['rifle', 'pistol']) C.weapons[slot] = { ...baseGun[slot], ...L[slot][values[slot]] };
  }
  apply();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(values)); } catch (e) { /* 忽略 */ }
  }

  return {
    get: (k) => values[k],
    // 某把枪的完整数值（默认数值 + 这把枪的覆盖项），NPC 随机拿到的枪用它（#54）
    gunConfig: (slot, key) => ({ ...baseGun[slot], ...L[slot][key] }),
    defaultOf: (k) => defaults[k],
    all: () => ({ ...values }),              // 全部玩家设置的副本（开发者模式上传时带上，#17）
    set(k, v) {
      if (!valid[k](v) || values[k] === v) return;
      values[k] = v;
      apply();
      save();
      for (const fn of listeners) fn(k, v);
    },
    // 恢复默认（不含上次选的模式、对决杀数、上次买的枪、天气、对手等级和地图，它们不在设置页里）
    reset() {
      for (const k of ['sensitivity', 'fov', 'volume', 'crosshair', 'fullscreen']) this.set(k, defaults[k]);
    },
    // 设置变了要立刻生效的（视野、音量、准星颜色），在这里注册
    onChange(fn) { listeners.push(fn); },
  };
})();
