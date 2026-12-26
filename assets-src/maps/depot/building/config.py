# ============================================================
# 仓储站西楼（#389）：方案 C"白墙深蓝墙裙的货运站"。不单独跑：由哨所主楼的建模脚本执行，改它开头的那些量
#   assets-src/maps/depot/build.sh
#   （= BUILDING=这个文件 blender -b --factory-startup --python assets-src/maps/outpost/building/build.py）
# 做法和哨所主楼一样（平铺的抹灰 / 水泥 / 砖 + 顶点色做旧 + 贴片），形体读 maps/depot.json 里 model 是 depotBuilding 的方块，
# 改了布局重跑一遍。和哨所不一样的：
#   - 配色：脏白墙，墙裙和外墙楼层线上一道腰线是褪色的深蓝；正门门框、每级踏步的前沿是旧黄漆；屋檐下淌的是锈水
#   - 二楼东墙中央的破口：地图里是一皮一皮的方块（X90、X95、X199 ~ X205 和南边对称的一组），这里每边合成一块墙，
#     断口照着方块的头走、再按砖一皮一皮错开；破口下沿的残墙（X71）墙头高高低低；破口里面楼板的缺口边是碎的、伸着钢筋
#   - 南北两座外梯的护墙是一串 0.3 米长、一段高 0.2 米的方块，合成斜墙
#   - 模板字（depot_stencil，贴片的"漆"那一层）：东立面 DEPOT 2；楼南北对称，在里面分不清朝向，
#     北半边的墙和柱子喷 N、南半边喷 S，四个门里面的门楣上喷 EXIT
# ============================================================
HERE = os.path.dirname(os.path.abspath(os.environ['BUILDING']))
PREFIX = 'depot'
OUT = os.path.join(HERE, 'depot-building.glb')
MAP = json.load(open(os.path.join(ROOT, 'maps/depot.json')))
SEED = 389
HOUSE = (-27.7, -14.3, -11.7, 11.7)
EAVES = (6.2, 4.2)
RAMP = (0.2, 0.3, 0.2)
RUBBLE, ROOFS, FITTINGS = {}, set(), {}
BLASTS = [((-14.15, 5.0, 0.0), 0.9, 3.6)]
DENSITY = 0.55                   # 白墙上贴片太密显脏，比哨所少一半
STREAKS = ('streak-water',) * 4 + ('streak-dirt',) * 4 + ('streak-rust1',) * 3 + ('streak-rust2',) * 3      # 白墙上的流痕以锈水为主，不要青苔
SCORCH_UP = 0                    # 熏黑只留破口周围的：白墙上零散的黑印像泼了墨
CHIP_FADE = 0.2                  # 深蓝墙裙褪得少一点，掉漆靠贴片
BLAST_SCORCH = 6
AO_WELD = True                   # 破口两边合出来的墙和旁边的方块平着拼，不抹平 AO 会显出一个方框
CEILING_PLASTER = True           # 天花板刷白：裸水泥的天花板在游戏里很暗，屋里要亮、看人清楚
BAND = (2.8, 3.0)
TEXDIR = os.path.join(HERE, 'ref', 'tex')
SELECT = lambda o: o.get('model') == 'depotBuilding' and 'size' in o
COL.update({
    'white': (0.84, 0.84, 0.80), 'white_in': (0.76, 0.76, 0.73),       # 抹灰：比哨所冷一点的脏白
    'green': (0.030, 0.062, 0.190), 'green_in': (0.036, 0.072, 0.205), # 墙裙和腰线：褪色的深蓝（名字沿用哨所脚本里的 green）
    'rain': (0.46, 0.30, 0.19),                                         # 屋檐下淌的锈水
    'yellow': (0.70, 0.40, 0.035),                                      # 门框、踏步前沿的旧黄漆
})

BREACH_N = [90, 95, 199, 200, 201, 202, 203, 204, 205]                  # 破口北边的一串方块，从下往上；南边的编号 +55 / 以后 +9
BREACH_S = [145, 150, 208, 209, 210, 211, 212, 213, 214]


def breach(boxes, ids, end, rng):
    """破口一边的一串方块合成一块墙。方块只留到最短的那一段（实心的部分，找墙面放贴片时不会放到洞里），
    断口是往洞里伸出去的折线：照着每个方块的头，再按砖一皮（7.5 厘米）错开，离方块的头不超过 0.11 米"""
    part = [b for b in boxes if b['n'] in ids]
    part.sort(key=lambda b: b['y0'])
    sgn = 1 if end == 'z1' else -1                                      # 往洞里是 z 的哪个方向
    base = min(b[end] * sgn for b in part) * sgn                        # 最短的那一段的头
    pts = []
    for b in part:
        t = b['y0']
        while t < b['y1'] - 1e-6:
            h = min(b['y1'] - t, 0.075 * rng.choice((1, 1, 2)))
            if b['y1'] - (t + h) < 0.03:
                h = b['y1'] - t
            off = (b[end] - base) * sgn + rng.choice((-0.11, -0.055, -0.055, 0.0, 0.0, 0.04))
            pts += [(t, off), (t + h, off)]
            t += h
    m = dict(part[0])
    m.update({'y0': part[0]['y0'], 'y1': part[-1]['y1'], end: base})
    JAG[m['n']] = [('a1' if end == 'z1' else 'a0', m['y0'], m['y1'], pts)]
    return [b for b in boxes if b['n'] not in ids] + [m]


def PREPARE(boxes):
    rng = random.Random(SEED + 1)
    boxes = breach(boxes, BREACH_N, 'z1', rng)
    boxes = breach(boxes, BREACH_S, 'z0', rng)
    for b in boxes:
        if b['mat'] == 'concreteDark' and abs(b['x1'] - b['x0'] - 0.3) < 1e-3 and b['y0'] == 0:     # 踏步：内梯、两座外梯都是往东上
            b['step'] = ('x', '0')
            if abs(b['z0'] + 0.95) < 1e-3 and abs(b['z1'] - 0.95) < 1e-3:                           # 内梯的踏步比两边的护墙窄 5 厘米：模型里接到护墙
                b['z0'], b['z1'] = -1.0, 1.0
            ACCENTS.append(((b['x0'] - 0.001, b['x0'] + 0.051, b['y1'] - 0.01, b['y1'] + 0.01, b['z0'], b['z1']), 'yellow'))
    return boxes


JAG = {
    71: [('b1', -0.86, 0.86, 'course')],                                # 破口下沿的残墙墙头
    74: [('a1', -1.0, 1.0, 'crack')],                                   # 楼板缺口的三条边：内梯出口的东沿
    106: [('b1', -15.6, -14.3, 'crack')], 161: [('b0', -15.6, -14.3, 'crack')],      # X107、X162 是 0.18 米宽的窄条，边留直的
}
# 正门（东墙中间，宽 2.4、高 2.2）的黄漆门框：外墙面上一圈 0.18 米宽的边，加门洞的两个侧面和门楣底
ACCENTS += [
    ((-14.02, -13.98, 0.0, 2.36, -1.38, 1.38), 'yellow'),
    ((-14.30, -14.00, 0.0, 2.20, -1.21, -1.19), 'yellow'), ((-14.30, -14.00, 0.0, 2.20, 1.19, 1.21), 'yellow'),
    ((-14.30, -14.00, 2.19, 2.21, -1.20, 1.20), 'yellow'),
]
EXTRA_CUTS = [('z', -1.38), ('z', 1.38), ('y', 2.36), ('y', 2.8)]


def EXTRA(rng):
    """模板字：一张图集上的几块，贴在墙面外 3 毫米"""
    atlas = json.load(open(os.path.join(TEXDIR, 'stencil-atlas.json')))
    S = Sheet('stencil', atlas)

    def put(key, n, at, h):
        """n：墙面朝哪（地图坐标的单位向量）；at：字的中心（地图坐标，在墙面上）；h：字高（米）"""
        n = Vector(n); c = Vector(at)
        w = h * atlas[key][2] / atlas[key][3]
        right = Vector((0, 1, 0)).cross(n)                              # 面对着墙看，右手边
        tl = c - right * (w / 2) + Vector((0, h / 2, 0))
        S.put(key, lambda fu, fv, off: P(*(tl + right * (w * fu) - Vector((0, h * fv, 0)) + n * off)), 0.003)

    E, Wd, N, So = (1, 0, 0), (-1, 0, 0), (0, 0, -1), (0, 0, 1)
    put('depot2', E, (-14.0, 4.95, -8.3), 0.95)                         # 东立面二楼，破口北边
    for key, s in (('n', -1), ('s', 1)):
        put(key, N if s < 0 else So, (-19.6, 4.6, 12.0 * s), 1.3)       # 南北两头的端墙外面
        put(key, Wd, (-28.0, 4.6, 6.5 * s), 1.3)                        # 西墙外面（后巷）
        put(key, Wd, (-17.7, 1.95, 6.0 * s), 0.6); put(key, E, (-16.3, 1.95, 6.0 * s), 0.6)     # 一楼的承重柱，东西两面
        put(key, E, (-23.0, 1.95, 6.0 * s), 0.6); put(key, Wd, (-23.3, 1.95, 6.0 * s), 0.6)     # 后厅隔墙两面
        put(key, E, (-27.7, 5.0, 6.5 * s), 0.9)                         # 二楼西墙里面
        put(key, Wd, (-14.3, 5.0, 8.6 * s), 0.9)                        # 二楼东墙里面
        put('exit', So if s < 0 else N, (-17.0, 2.5, 11.7 * s), 0.26)   # 南北门里面的门楣
    put('exit', E, (-27.7, 2.5, 0.0), 0.26)                             # 西门里面
    put('exit', Wd, (-14.3, 2.5, 0.0), 0.26)                            # 正门里面
    return [S.finish(os.path.join(TEXDIR, 'stencil-atlas.webp'), 'blend')]
