# ============================================================
# 哨所的主楼和东西两条走廊（#340）：灰盒布局定下来以后的正式表面，方案 A"军绿墙裙的旧军用仓库"。
#   blender -b --factory-startup --python assets-src/maps/outpost/building/build.py
# 然后由 assets-src/maps/outpost/build.sh 压缩到 assets/maps/yard/props/outpost-building.glb。
#
# **形体不在这里定，读地图**：maps/outpost.json 里编号 X70 以后的方块（主楼、外楼梯、走廊）就是碰撞，
# 这个脚本照着它们生成看得见的模型，所以改了布局重跑一遍就行，碰撞和模型不会对不上。
# 做法是"大平面"那套（#301，docs/performance.md）：
#   - 不烘贴图。墙是平铺的抹灰、楼板和楼梯是平铺的水泥、断口和露出来的地方是平铺的砖、走廊顶是平铺的波纹铁皮
#     （游戏里按材质名换，js/config.js 的 graphics.tiled）；
#   - 颜色和做旧全在顶点色里：上半截灰白抹灰、下半截褪色的军绿墙裙（1.2 米），墙根返潮、屋檐下的雨水印、炸点周围的熏黑、AO；
#   - 抹灰剥落露砖的地方是贴在墙面外几毫米的砖面片（patch）。
# **两个洞是炸弹炸开的**（负责人定）：西南角（二楼南墙的豁口 + 楼板的坑）、东北角（北墙的豁口 + 屋顶的洞）。
#   方块的洞口是直的，这里把洞口的边做成不规则的：墙的断口按砖一皮一皮错开（露出砖的断面），楼板、屋顶的断口是碎的、伸着钢筋；
#   断口周围的抹灰崩掉露砖、熏黑；洞底下的碎块堆（地图里的方块）换成碎砖碎水泥。断口离方块的边不超过 0.15 米，碰撞不变。
# 坐标：脚本里一律用地图坐标（x 东、y 上、z 南），建顶点时转成 Blender 的（x, -z, y）。模型原点就是地图原点。
# ============================================================
import bpy, bmesh, sys, os, math, random, json
from mathutils import Vector, Matrix, noise
from mathutils.geometry import tessellate_polygon
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
sys.path.insert(0, os.path.join(ROOT, 'assets-src/maps/yard/props'))
import lib

GEO = os.environ.get('GEO') == '1'
OUT = os.path.join(HERE, 'outpost-building.glb')
MAP = json.load(open(os.path.join(ROOT, 'maps/outpost.json')))
SEED = 340
GRID = 0.75                      # 面切成多大的网格记顶点色
DADO = 1.2                       # 墙裙高
HOUSE = (-7.7, 15.7, -27.7, -14.3)   # 主楼外墙里面的范围（x0, x1, z0, z1）：判断一个面朝屋里还是朝屋外
FIRST = 70                       # 编号 X70 以后的方块归这个模型
RUBBLE = {133: 'brick', 134: 'brick', 159: 'concrete', 160: 'concrete'}     # 洞底下的碎块堆：不照方块建，换成碎砖 / 碎水泥
ROOFS = {168, 174}               # 走廊的顶：波纹铁皮
FITTINGS = {198: 'door'}         # 正门拉开的铁门（#346；顶着它的铁柜 #363 去掉了）：不照方块建，见 build_fittings
# 炸点（地图坐标）和熏黑的半径（里圈全黑、外圈到头）
BLASTS = [((-7.0, 3.4, -15.2), 0.8, 4.2), ((-4.5, 5.4, -26.4), 0.8, 4.6)]
# 不规则的断口：方块编号 → [(哪条边, 从, 到, 样式)]。边的名字见 jag_box；样式 brick = 竖着的砖墙断口（一皮一皮错开），
# course = 砖墙横着的残边（高高低低），crack = 楼板、屋顶碎开的边
JAG = {
    135: [('a0', 3.8, 6.0, 'brick')],                                   # 西南角：南墙豁口的东边
    137: [('b1', -7.7, -5.0, 'course')],                                # 豁口的下沿（残墙的墙头）
    120: [('a0', -18.0, -17.2, 'crack'), ('b1', -6.4, -5.0, 'crack')],  # 二楼楼板的坑沿（三级折线）
    122: [('a0', -17.2, -15.8, 'crack'), ('b1', -5.0, -4.0, 'crack')],
    123: [('a0', -15.8, -14.3, 'crack')],
    115: [('b1', -7.7, -6.4, 'crack')],
    128: [('b1', -6.5, -2.5, 'course')],                                # 西北角（#348 从东北角挪过来）：北墙炸塌的墙头
    124: [('a1', 4.5, 6.0, 'brick')],                                   # 豁口两边
    127: [('a0', 4.5, 6.0, 'brick')],
    156: [('b0', -7.0, -1.0, 'crack')],                                 # 屋顶的洞三条边
    158: [('a1', -27.7, -23.5, 'crack')],
    157: [('a0', -27.7, -23.5, 'crack')],
}
PLASTER, CONCRETE, BRICK, ROOF, METAL, STEEL = 0, 1, 2, 3, 4, 5
PREFIX = 'outpost'               # 材质名的前缀：游戏里按材质名换平铺贴图、分贴片的层（js/config.js）
MAT_KEYS = ['plaster', 'concrete', 'brick', 'roof', 'metal', 'steel']   # steel：刷了漆的钢板（铁门、铁柜），不平铺贴图，只有顶点色
FLOOR2 = 3.0                     # 二楼的地面高
EAVES = (6.2, 3.8)               # 雨水印从哪往下淌：主楼的屋檐、别的墙头
RAMP = (0.3, 0.6, 0.4)           # 楼梯护墙的一串方块：厚、每段长、每段比上一段高多少
BAND = None                      # 外墙上一道和墙裙同色的腰线 (y0, y1)
ACCENTS = []                     # 单独上色的面：[((x0, x1, y0, y1, z0, z1), COL 里的名字)]，面心落在范围里的整个面刷这个颜色（门框的黄漆、踏步的防滑线）
EXTRA_CUTS = []                  # 分色线上多切的刀：[('x' | 'y' | 'z', 地图坐标)]
DENSITY = 1.0                    # 污渍、破损贴片的数量乘多少
STREAKS = ('streak-water',) * 5 + ('streak-dirt',) * 5 + ('streak-rust1', 'streak-rust2', 'streak-algae')     # 墙头往下淌的流痕：从这里面随机挑
SCORCH_UP = 7                    # 窗口、门口上方烧过的黑印有几块
CHIP_FADE = 0.45                 # 墙裙的漆一片一片褪成底下抹灰的颜色，褪多少
BLAST_SCORCH = 16                # 每个炸点周围试着放几块熏黑的贴片
AO_WELD = False                  # 烘出来的 AO 在同一个位置的顶点之间取最大的：两个方块平着拼在一起的缝上，各自的顶点 AO 不一样，墙面上会显出一条缝
CEILING_PLASTER = False          # 天花板（楼板、屋面朝下的面）刷白：抹灰材质，不是裸水泥
TEXDIR = os.path.join(HERE, 'ref', 'tex')          # decals.sh 从 codex 原图处理出来的两张图集
SELECT = lambda o: o.get('type') in ('box', 'proxy') and o['id'].startswith('X') and int(o['id'][1:]) >= FIRST     # 地图里哪些方块归这个模型
PREPARE = None                   # 方块读出来以后改一遍（合并、标记踏步）：PREPARE(boxes) → boxes
EXTRA = None                     # 另外的物体（模板字）：EXTRA(rng) → [物体]
# 顶点色（线性值，乘在平铺的贴图上）
COL = {
    'white': (0.86, 0.82, 0.74), 'white_in': (0.74, 0.72, 0.67),       # 抹灰：外墙暖一点的灰白，屋里更灰
    'green': (0.30, 0.37, 0.24), 'green_in': (0.33, 0.39, 0.30),       # 墙裙：褪色的军绿
    'grime': (0.52, 0.45, 0.34), 'damp': (0.30, 0.27, 0.22), 'rain': (0.50, 0.40, 0.30), 'soot': (0.06, 0.055, 0.05),
    'concrete': (0.80, 0.79, 0.76), 'worn': (0.55, 0.54, 0.52), 'dust': (0.74, 0.70, 0.64),
    'brick': (0.82, 0.76, 0.72), 'roof': (0.85, 0.83, 0.80), 'metal': (0.10, 0.09, 0.08), 'rebar': (0.20, 0.11, 0.07),
    'steel': (0.075, 0.10, 0.07), 'rust': (0.13, 0.06, 0.03),          # 铁门、铁柜：深军绿的旧漆，底下和掉漆的地方是锈
}
# **别的楼共用这个脚本**（仓储站的西楼，#389）：BUILDING=<配置文件> 时在这里执行它，改上面这些量（读哪张地图、哪些方块、配色、断口……）。
# 不给就是哨所，上面的值一个不变
if os.environ.get('BUILDING'):
    exec(compile(open(os.environ['BUILDING']).read(), os.environ['BUILDING'], 'exec'), globals())
MATS = [PREFIX + '_' + k for k in MAT_KEYS]


def P(x, y, z):
    """地图坐标 → Blender"""
    return Vector((x, -z, y))


def boxes():
    out = []
    for o in MAP['layout']['objects']:
        if not SELECT(o):
            continue
        (w, h, d), (x, y, z) = o['size'], o['pos']
        out.append({'n': int(o['id'][1:]), 'mat': o.get('material'), 'x0': x - w / 2, 'x1': x + w / 2, 'y0': y, 'y1': y + h, 'z0': z - d / 2, 'z1': z + d / 2})
    return out


BOXES = boxes()
if PREPARE:
    BOXES = PREPARE(BOXES)
SOLID = [b for b in BOXES if b['n'] not in RUBBLE and b['n'] not in FITTINGS]


def find_ramps():
    """楼梯的护墙：地图里是一串挨着的、一段比一段高的薄方块（碰撞只能是方块）。找出这样的串，模型里合成一道顺着楼梯的斜墙。
    东侧外楼梯的护墙顺着 z 走，室内楼梯的顺着 x 走（#353），两个方向都认。
    返回 [(方向 'z' | 'x', [方块…])]，方块按沿楼梯方向的坐标排"""
    runs = []
    for ax, th in (('z', 'x'), ('x', 'z')):               # ax：顺着哪个轴走；th：薄的那个轴
        cand = [b for b in SOLID if b['mat'] == 'concrete' and abs(b[th + '1'] - b[th + '0'] - RAMP[0]) < 1e-3 and abs(b[ax + '1'] - b[ax + '0'] - RAMP[1]) < 1e-3 and b['y0'] == 0]
        cand.sort(key=lambda b: (b[th + '0'], b[ax + '0']))
        cur = []
        for b in cand + [None]:
            if b and cur and abs(b[th + '0'] - cur[-1][th + '0']) < 1e-3 and abs(b[ax + '0'] - cur[-1][ax + '1']) < 1e-3 and abs(abs(b['y1'] - cur[-1]['y1']) - RAMP[2]) < 1e-3:
                cur.append(b)
            else:
                if len(cur) >= 3:
                    runs.append((ax, cur))
                cur = [b]
    return runs


RAMPS = find_ramps()
RAMP_IDS = {b['n'] for _, r in RAMPS for b in r}


def inside_any(x, y, z, skip=None, eps=1e-4):
    for b in SOLID:
        if b is skip:
            continue
        if b['x0'] + eps < x < b['x1'] - eps and b['y0'] + eps < y < b['y1'] - eps and b['z0'] + eps < z < b['z1'] - eps:
            return True
    return False


def face_samples(f, step=0.05):
    """面上密密的点（Blender 坐标，间隔不超过 step，都在面的里面、不贴边）。
    四边形按两个方向各自的长度分格（又长又窄的面不会多出一大堆点），别的形状先切成三角形"""
    cos = [v.co for v in f.verts]
    if len(cos) == 4:
        a, b, c, d = cos
        nu = max(1, math.ceil(max((b - a).length, (c - d).length) / step)); nv = max(1, math.ceil(max((d - a).length, (c - b).length) / step))
        for i in range(nu):
            u = (i + 0.5) / nu
            p, q = a.lerp(b, u), d.lerp(c, u)
            for j in range(nv):
                yield p.lerp(q, (j + 0.5) / nv)
        return
    for i, j, k in ([(0, 1, 2)] if len(cos) == 3 else tessellate_polygon([cos])):
        a, b, c = cos[i], cos[j], cos[k]
        n = min(60, max(1, math.ceil(max((a - b).length, (b - c).length, (c - a).length) / step)))
        for u in range(n):
            for v in range(n - u):
                yield a + (b - a) * ((u + 1 / 3) / n) + (c - a) * ((v + 1 / 3) / n)
                if u + v < n - 1:
                    yield a + (b - a) * ((u + 2 / 3) / n) + (c - a) * ((v + 2 / 3) / n)


def gen_jag(lo, hi, style, rng):
    """断口的形状：[(沿边的位置, 往外偏多少)]，按位置从小到大。正的往洞里伸，负的往墙里缩"""
    if isinstance(style, list):               # 现成的形状（配置里算好的：断口不是一条直边，照着一串方块的头走）
        return style
    pts = [(lo, 0.0)]
    t = lo
    if style == 'brick':                      # 竖着的断口：每一两皮砖（7.5 厘米）往里往外错半块砖
        while t < hi - 0.05:
            h = min(hi - t, 0.075 * rng.choice((1, 1, 2, 2, 3)))
            off = rng.choice((-0.17, -0.11, -0.11, -0.055, 0.0, 0.055, 0.11))
            pts += [(t, off), (t + h, off)]
            t += h
    elif style == 'course':                   # 横着的残边：一段一段高高低低
        while t < hi - 0.05:
            w = min(hi - t, 0.1125 * rng.choice((1, 2, 2, 3, 4)))
            off = 0.075 * rng.choice((-2, -1, -1, 0, 0, 0, 1))
            pts += [(t, off), (t + w, off)]
            t += w
    else:                                     # 碎开的楼板：乱的折线
        while t < hi - 0.3:
            t += rng.uniform(0.12, 0.34)
            pts.append((t, rng.uniform(-0.15, 0.10)))
    pts.append((hi, 0.0))
    return pts


BREAKS = []     # 断口的记录：{'box', 'style', 'pts': [地图坐标的点，沿断口], 'out': 往洞里的方向, 'thin': (轴, c0, c1)}，贴砖面片、伸钢筋用


def jag_box(bm, b, specs, rng):
    """有不规则断口的方块：把方块最薄的方向当厚度，另外两个方向的矩形轮廓上把指定的几段换成折线，再拉出厚度。
    轮廓的两个轴 (a, b)：墙取（水平的那个方向, y），楼板取 (x, z)。边的名字：a0 / a1 = a 最小 / 最大的那条边（沿 b 走），b0 / b1 同理。"""
    sx, sy, sz = b['x1'] - b['x0'], b['y1'] - b['y0'], b['z1'] - b['z0']
    if sy <= min(sx, sz):
        ax, bx_, cx = 'x', 'z', 'y'
    elif sz <= sx:
        ax, bx_, cx = 'x', 'y', 'z'
    else:
        ax, bx_, cx = 'z', 'y', 'x'
    a0, a1, b0, b1, c0, c1 = b[ax + '0'], b[ax + '1'], b[bx_ + '0'], b[bx_ + '1'], b[cx + '0'], b[cx + '1']
    slab = cx == 'y'
    spec = {e: (lo, hi, st) for e, lo, hi, st in specs}

    def edge(name):
        """一条边上的点 [(a, b, 是不是断口)]，按轮廓逆时针的方向"""
        run0, run1 = (a0, a1) if name[0] == 'b' else (b0, b1)
        fixed = {'a0': a0, 'a1': a1, 'b0': b0, 'b1': b1}[name]
        sign = 1 if name[1] == '1' else -1
        pts = [(run0, 0.0, False)]
        if name in spec:
            lo, hi, st = spec[name]
            lo, hi = max(lo, run0), min(hi, run1)
            j = gen_jag(lo, hi, st, rng)
            pts += [(t, off, True) for t, off in j]
            BREAKS.append({'box': b, 'style': st, 'slab': slab, 'axes': (ax, bx_, cx), 'edge': name, 'fixed': fixed, 'sign': sign, 'jag': j, 'c': (c0, c1)})
        pts.append((run1, 0.0, False))
        out = []
        for t, off, brk in pts:
            q = (t, fixed + sign * off) if name[0] == 'b' else (fixed + sign * off, t)
            if out and abs(out[-1][0] - q[0]) < 1e-6 and abs(out[-1][1] - q[1]) < 1e-6:
                out[-1] = (q[0], q[1], out[-1][2] or brk)
                continue
            out.append((q[0], q[1], brk))
        return out
    loop = edge('b0')[:-1] + edge('a1')[:-1] + list(reversed(edge('b1')))[:-1] + list(reversed(edge('a0')))[:-1]

    def M(a, b_, c):
        d = {ax: a, bx_: b_, cx: c}
        return P(d['x'], d['y'], d['z'])
    lo_ring = [bm.verts.new(M(a, b_, c0)) for a, b_, _ in loop]
    hi_ring = [bm.verts.new(M(a, b_, c1)) for a, b_, _ in loop]
    face_mat = CONCRETE if slab or b['mat'] != 'concrete' else PLASTER
    made = []
    for ring in (lo_ring, hi_ring):
        f = bm.faces.new(ring); f.material_index = PLASTER if (slab and CEILING_PLASTER and ring is lo_ring) else face_mat; made.append(f)
    n = len(loop)
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((lo_ring[i], lo_ring[j], hi_ring[j], hi_ring[i]))
        brk = loop[i][2] and loop[j][2]
        if slab:
            f.material_index = CONCRETE
        else:
            horizontal = abs(loop[i][1] - loop[j][1]) < 1e-6          # 轮廓上 b 不变 = 朝上 / 朝下的面
            f.material_index = BRICK if brk else (CONCRETE if horizontal else PLASTER)
        made.append(f)
    return made


def step_box(bm, b):
    """一级踏步（PREPARE 标的 b['step'] = (沿哪个轴上楼, '0' | '1' 哪一头是踏步的前沿)）：顶面在前沿 5 厘米处分成两块，前面那条刷防滑线"""
    ax, side = b['step']
    th = 'z' if ax == 'x' else 'x'
    r0, r1 = (b[ax + '0'], b[ax + '1']) if side == '0' else (b[ax + '1'], b[ax + '0'])
    rn = r0 + (0.05 if side == '0' else -0.05)
    prof = [(r0, b['y0']), (r1, b['y0']), (r1, b['y1']), (rn, b['y1']), (r0, b['y1'])]
    pt = (lambda r, y, t: P(r, y, t)) if ax == 'x' else (lambda r, y, t: P(t, y, r))
    lo = [bm.verts.new(pt(r, y, b[th + '0'])) for r, y in prof]; hi = [bm.verts.new(pt(r, y, b[th + '1'])) for r, y in prof]
    made = [bm.faces.new(lo), bm.faces.new(hi)]
    for i in range(5):
        j = (i + 1) % 5
        made.append(bm.faces.new((lo[i], lo[j], hi[j], hi[i])))
    for i, f in enumerate(made):
        f.material_index = PLASTER if i == 3 else CONCRETE       # made[3]：踏步背面（最后一级才露得出来，是楼梯底下那堵墙），抹灰
    return made


def plain_box(bm, b):
    if b.get('step'):
        return step_box(bm, b)
    v = [bm.verts.new(P(x, y, z)) for y in (b['y0'], b['y1']) for z in (b['z0'], b['z1']) for x in (b['x0'], b['x1'])]
    quads = {'-y': (0, 1, 3, 2), '+y': (4, 6, 7, 5), '-z': (0, 4, 5, 1), '+z': (2, 3, 7, 6), '-x': (0, 2, 6, 4), '+x': (1, 5, 7, 3)}
    made = []
    for k, idx in quads.items():
        f = bm.faces.new([v[i] for i in idx])
        if b['n'] in ROOFS:
            f.material_index = ROOF
        elif CEILING_PLASTER and k == '-y' and b['y0'] > 0.5:
            f.material_index = PLASTER
        elif b['mat'] != 'concrete':
            f.material_index = CONCRETE
        else:
            f.material_index = CONCRETE if k[1] == 'y' else PLASTER
        made.append(f)
    return made


def to_map(co):
    return Vector((co.x, co.z, -co.y))


def dedupe_coplanar(bm, groups):
    """两个方块的面叠在同一个平面上（墙角一堵墙的端面贴着另一堵的墙面、断口的砖面正好落在隔壁墙面上）：两层一模一样深，
    颜色又不一样，游戏里镜头一动就闪（#355）。叠住的那一块只留一层：整面完好的方块（不带断口）留着，别的方块叠在它上面的部分切下来删掉；
    两个都完好就删排在后面的那个的"""
    owner = bm.faces.layers.int['box']                    # build_shell 里记的：这个面是哪个方块的
    order = {b['n']: i for i, (b, fs) in enumerate(groups)}
    AX = {'x': Vector((1, 0, 0)), 'y': Vector((0, 0, 1)), 'z': Vector((0, -1, 0))}          # 地图的轴在 Blender 里的方向
    EPS = 2e-4
    n_del = 0
    for b, _ in groups:
        if b['n'] <= 0 or b['n'] in JAG:
            continue
        for ax in 'xyz':
            o1, o2 = [a for a in 'xyz' if a != ax]
            for side, sgn in (('0', -1), ('1', 1)):
                d = b[ax + side]; no = AX[ax] * sgn

                def hits(strict):
                    out = []
                    for f in bm.faces:
                        if f[owner] == b['n'] or f.normal.dot(no) < 0.999:
                            continue
                        if not (f[owner] in JAG or order.get(f[owner], 1e9) > order[b['n']]):
                            continue
                        ms = [to_map(v.co) for v in f.verts]
                        if any(abs(getattr(m, ax) - d) > EPS for m in ms):
                            continue
                        lo1, hi1 = min(getattr(m, o1) for m in ms), max(getattr(m, o1) for m in ms)
                        lo2, hi2 = min(getattr(m, o2) for m in ms), max(getattr(m, o2) for m in ms)
                        if strict:                        # 整个面都在方块这一面的范围里
                            ok = lo1 > b[o1 + '0'] - EPS and hi1 < b[o1 + '1'] + EPS and lo2 > b[o2 + '0'] - EPS and hi2 < b[o2 + '1'] + EPS
                        else:                             # 搭上了（不只是挨着边）
                            ok = lo1 < b[o1 + '1'] - 1e-3 and hi1 > b[o1 + '0'] + 1e-3 and lo2 < b[o2 + '1'] - 1e-3 and hi2 > b[o2 + '0'] + 1e-3
                        if ok:
                            out.append(f)
                    return out
                if not hits(False):
                    continue
                for o in (o1, o2):                        # 沿方块这一面的四条边把搭上来的面切开
                    for s in '01':
                        fs = hits(False)
                        geom = set(fs) | {e for f in fs for e in f.edges} | {v for f in fs for v in f.verts}
                        co = Vector((0, 0, 0)) + AX[o] * b[o + s]
                        bmesh.ops.bisect_plane(bm, geom=list(geom), dist=1e-5, plane_co=co, plane_no=AX[o])
                gone = hits(True)
                n_del += len(gone)
                if os.environ.get('DEBUG_COPLANAR'):
                    for f in gone:
                        print('COPL keep X%d %s%s=%.2f drop X%d area %.2f at %s' % (b['n'], ax, side, d, f[owner], f.calc_area(), [round(c, 2) for c in to_map(f.calc_center_median())]), flush=True)
                bmesh.ops.delete(bm, geom=gone, context='FACES')
    print('PART coplanar faces removed', n_del, flush=True)


def build_shell(rng):
    bm = bmesh.new()
    owner = bm.faces.layers.int.new('box')                # 面是哪个方块的（层要在建面之前加：加层会让手里的面全失效）
    groups = []
    for ax, run in RAMPS:                                 # 斜的护墙：侧面是一个梯形，顶面顺着楼梯斜上去（比方块的台阶状碰撞最多高 / 低 0.2 米）
        before = set(bm.faces)
        a, z = run[0], run[-1]
        th = 'x' if ax == 'z' else 'z'
        pt = (lambda t, y, u: P(t, y, u)) if ax == 'z' else (lambda t, y, u: P(u, y, t))      # t：薄的那个轴上的坐标，u：沿楼梯的坐标
        up = 1 if z['y1'] > a['y1'] else -1
        ya, yz = a['y1'] - RAMP[2] / 2 * up, z['y1'] + RAMP[2] / 2 * up
        prof = [(a[ax + '0'], 0.0), (z[ax + '1'], 0.0), (z[ax + '1'], yz), (a[ax + '0'], ya)]
        lo = [bm.verts.new(pt(a[th + '0'], y, u)) for u, y in prof]; hi = [bm.verts.new(pt(a[th + '1'], y, u)) for u, y in prof]
        for ring in (lo, hi):
            bm.faces.new(ring).material_index = PLASTER
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((lo[i], lo[j], hi[j], hi[i])).material_index = CONCRETE if i == 2 else PLASTER
        groups.append(({'n': -1}, [f for f in bm.faces if f not in before]))
        for f in groups[-1][1]:
            f[owner] = -1
    # 一楼的地面：地图里屋里的地就是场地的沥青，模型里铺一层水泥地（高出 1.5 厘米）
    f = bm.faces.new([bm.verts.new(P(x, 0.015, z)) for x, z in ((HOUSE[0], HOUSE[3]), (HOUSE[1], HOUSE[3]), (HOUSE[1], HOUSE[2]), (HOUSE[0], HOUSE[2]))])
    f.material_index = CONCRETE
    floor1 = f
    for b in SOLID:
        if b['mat'] == 'metalDark' or b['n'] in RAMP_IDS:
            continue
        before = set(bm.faces)
        if b['n'] in JAG:
            jag_box(bm, b, JAG[b['n']], rng)
        else:
            plain_box(bm, b)
        groups.append((b, [f for f in bm.faces if f not in before]))
        for f in groups[-1][1]:
            f[owner] = b['n']
    for b, fs in groups:                                  # 每个方块是一个封闭的壳，法线朝外
        bmesh.ops.recalc_face_normals(bm, faces=fs)
    bm.normal_update()
    if floor1.normal.z < 0:
        floor1.normal_flip()
    # 看不见的面：贴地的、整面埋在别的方块里的（面外 1 厘米的几个点都在别的方块里）
    dead = []
    for b, fs in groups:
        for f in fs:
            n = to_map(f.normal); c = to_map(f.calc_center_median())
            if n.y < -0.9 and c.y < 0.01:
                dead.append(f); continue
            # 面上密密地取点，有一个露在外面就留着。只看面心和四个角附近不行（#393）：踏步是从地面起的整块，踢面只有最上面 0.2 米露着，
            # 台阶高过 2 米以后那几个点全落在埋住的那一截，整个踢面被删掉，楼梯上半截是空的。
            # eps 取负的：点正好落在两个方块的接缝上也算埋住
            skip = b if b['n'] > 0 else None
            old = os.environ.get('DEBUG_HIDDEN') and all(inside_any(*(q + n * 0.01), skip=skip) for q in [c] + [c.lerp(to_map(v.co), 0.8) for v in f.verts])
            hidden = all(inside_any(*(to_map(q) + n * 0.01), skip=skip, eps=-1e-5) for q in face_samples(f))
            if hidden:
                dead.append(f)
            if os.environ.get('DEBUG_HIDDEN') and old != hidden:
                print('HIDDEN %s X%d area %.2f normal %s at %s' % ('old-only' if old else 'new-only', b['n'], f.calc_area(), [round(v) for v in n], [round(v, 2) for v in c]), flush=True)
    print('PART hidden faces removed', len(dead), flush=True)
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    dedupe_coplanar(bm, groups)
    # 切成网格：顶点色要有顶点才记得住；墙裙的高度上也切一刀
    xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]; zs = [v.co.z for v in bm.verts]
    cuts = []
    for lo, hi, no in ((min(xs), max(xs), (1, 0, 0)), (min(ys), max(ys), (0, 1, 0))):
        k = math.floor(lo / GRID) + 1
        while k * GRID < hi - 1e-4:
            cuts.append((Vector(no) * (k * GRID), no)); k += 1
    for z in [DADO, FLOOR2 + DADO] + [GRID * k for k in range(1, int(max(zs) / GRID) + 1)]:
        cuts.append((Vector((0, 0, z)), (0, 0, 1)))
    for ax, v in EXTRA_CUTS:
        no = {'x': (1, 0, 0), 'y': (0, 0, 1), 'z': (0, 1, 0)}[ax]
        cuts.append((Vector(no) * (v if ax != 'z' else -v), no))
    top = max(zs) - 0.01
    for co, no in cuts:
        fs = [f for f in bm.faces if not (f.normal.z > 0.9 and f.calc_center_median().z > top)]     # 屋顶的顶面没人看得到，不切
        geom = set(fs) | {e for f in fs for e in f.edges} | {v for f in fs for v in f.verts}
        bmesh.ops.bisect_plane(bm, geom=list(geom), dist=1e-5, plane_co=co, plane_no=no)
    me = bpy.data.meshes.new('building')
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('building', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ---------- 抹灰剥落、露出砖的面片 ----------
def face_frame(axes, side):
    """墙的一面：返回 (把 (a, b, 离墙多远) 变成 Blender 坐标的函数)。side = 0 是厚度方向小的那面，1 是大的那面"""
    ax, bx_, cx = axes

    def M(a, b_, c):
        d = {ax: a, bx_: b_, cx: c}
        return P(d['x'], d['y'], d['z'])
    return M


def build_patches(rng, shell_bvh):
    bm = bmesh.new()
    OFF = 0.006
    # 1. 断口周围：抹灰崩掉一圈，露出砖
    for br in BREAKS:
        if br['slab']:
            continue
        M = face_frame(br['axes'], 0)
        c0, c1 = br['c']
        nz = lambda t: 0.5 + 0.5 * noise.noise(Vector((t * 1.9, br['fixed'] * 3.1, 7.3)))
        for c, s in ((c0 - OFF, -1), (c1 + OFF, 1)):
            outer, inner = [], []
            for t, off in br['jag']:
                d = 0.26 + 0.42 * nz(t)
                back = (off - d) if isinstance(br['style'], list) else -d      # 现成形状的断口离直边很远：露砖的宽度从断口算起
                if br['edge'][0] == 'b':
                    outer.append(M(t, br['fixed'] + br['sign'] * off, c)); inner.append(M(t, br['fixed'] + br['sign'] * back, c))
                else:
                    outer.append(M(br['fixed'] + br['sign'] * off, t, c)); inner.append(M(br['fixed'] + br['sign'] * back, t, c))
            vo = [bm.verts.new(p) for p in outer]; vi = [bm.verts.new(p) for p in inner]
            for i in range(len(vo) - 1):
                if (outer[i] - outer[i + 1]).length < 1e-6 and (inner[i] - inner[i + 1]).length < 1e-6:
                    continue
                try:
                    f = bm.faces.new((vo[i], vo[i + 1], vi[i + 1], vi[i]))
                except ValueError:
                    continue
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # 面片的法线要朝墙外：按"面心往法线方向走 3 厘米不在墙里"判断
    bm.normal_update()
    for f in bm.faces:
        c = to_map(f.calc_center_median()); n = to_map(f.normal)
        if inside_any(*(c + n * 0.03)):
            f.normal_flip()
    me = bpy.data.meshes.new('patch')
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('patch', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ---------- 贴片：污渍（相乘）和破损（按透明度裁） ----------
STAINS = json.load(open(os.path.join(TEXDIR, 'stain-atlas.json')))
DECALS = json.load(open(os.path.join(TEXDIR, 'decal-atlas.json')))
PPM = 850.0                                        # 破损贴片原图每米多少像素（按图里砖的大小量的：一皮砖 7.5 厘米）


def wall_spot(rng, walls, w, h, ymin=None, ymax=None, top=False, near=None, inner=None, tries=80):
    """在墙面上找一块 w × h 的空地方。返回 M(横向 0..1, 竖向 0..1 从上往下, 离墙多远) → Blender 坐标；找不到返回 None。
    ymin / ymax：这块的下沿不低于、上沿不高于（地图的 y）；top：上沿贴着墙头；near：((x, y, z), 半径) 只在这附近找；
    inner：True 只要朝屋里的面，False 只要朝屋外的"""
    for _ in range(tries):
        b = rng.choice(walls)
        along_x = (b['x1'] - b['x0']) > (b['z1'] - b['z0'])
        lo, hi = (b['x0'], b['x1']) if along_x else (b['z0'], b['z1'])
        ya = max(b['y0'], ymin if ymin is not None else -1e9); yb = min(b['y1'], ymax if ymax is not None else 1e9)
        if hi - lo < w + 0.1 or yb - ya < h:
            continue
        u = rng.uniform(lo + 0.05, hi - w - 0.05)
        y1 = yb if top else rng.uniform(ya + h, yb)
        y0 = y1 - h
        side = rng.choice((0, 1))
        c = (b['z1'] if side else b['z0']) if along_x else (b['x1'] if side else b['x0'])
        s = 1 if side else -1
        at = (lambda uu, yy, off=0.0: Vector((uu, yy, c + s * off))) if along_x else (lambda uu, yy, off=0.0: Vector((c + s * off, yy, uu)))
        mid = at(u + w / 2, (y0 + y1) / 2)
        if near and (mid - Vector(near[0])).length > near[1]:
            continue
        if inner is not None and (in_house(at(u + w / 2, (y0 + y1) / 2, 0.25)) and in_house(mid)) != inner:
            continue
        ok = True
        for fu in (0.03, 0.5, 0.97):
            for fv in (0.03, 0.5, 0.97):
                uu, yy = u + w * fu, y1 - h * fv
                if inside_any(*at(uu, yy, 0.02)) or inside_any(*at(uu, yy, 0.3)) or not inside_any(*at(uu, yy, -0.02), eps=-1e-3):
                    ok = False
        if not ok:
            continue
        flip = rng.random() < 0.5
        return lambda fu, fv, off: P(*at(u + w * ((1 - fu) if flip else fu), y1 - h * fv, off))
    return None


class Sheet:
    """一张图集上的贴片：往墙上放一个个矩形面片"""

    def __init__(self, name, atlas, solo=False, avoid=()):
        # solo：这张图集上的贴片互相不搭接，也不压在 avoid（别的面片的包围盒）上（#355 时贴片还写深度，搭在一起会闪）。
        # 游戏里贴片现在按顺序画、不写深度（#358），搭接不会闪了；这里留着是因为剥落、掉漆、弹坑各占各的地方看着更干净
        self.name, self.atlas, self.solo, self.rects = name, atlas, solo, list(avoid)
        self.bm = bmesh.new(); self.uvl = self.bm.loops.layers.uv.new('UVMap'); self.n = 0

    def put(self, key, M, off):
        if not M:
            return False
        W, H = self.atlas['size']
        x, y, w, h = self.atlas[key]
        pts = [M(0, 1, off), M(1, 1, off), M(1, 0, off), M(0, 0, off)]
        if self.solo:
            lo = [min(q[i] for q in pts) - 0.02 for i in range(3)]; hi = [max(q[i] for q in pts) + 0.02 for i in range(3)]
            if any(all(lo[i] < b[i] and hi[i] > a[i] for i in range(3)) for a, b in self.rects):
                return False
            self.rects.append((lo, hi))
        uvs = [(x / W, 1 - (y + h) / H), ((x + w) / W, 1 - (y + h) / H), ((x + w) / W, 1 - y / H), (x / W, 1 - y / H)]
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        for l, uv in zip(f.loops, uvs):
            l[self.uvl].uv = uv
        self.n += 1
        return True

    def finish(self, tex, mask):
        bm = self.bm
        bm.normal_update()
        for f in bm.faces:                                # 面片朝墙外
            c = to_map(f.calc_center_median()); nn = to_map(f.normal)
            if inside_any(*(c + nn * 0.03)):
                f.normal_flip()
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        mat = bpy.data.materials.new(PREFIX + '_' + self.name)
        N = lib.Nodes(mat)
        out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
        N.link(bs.outputs[0], out.inputs['Surface'])
        t = N.image(tex, ext='EXTEND')
        N.link(t.outputs['Color'], bs.inputs['Base Color'])
        bs.inputs['Roughness'].default_value = 0.9
        if mask == 'blend':                               # 模板字：图只管哪里有漆（透明度），漆的颜色游戏里给（graphics.labelMaterials）
            N.link(t.outputs['Alpha'], bs.inputs['Alpha'])
            try:
                mat.blend_method = 'BLEND'
            except Exception:
                pass
        elif mask:                                        # 按透明度裁（边是硬的，照常投影子）：四舍五入后导出成 alphaMode MASK
            N.link(N.math('ROUND', t.outputs['Alpha']), bs.inputs['Alpha'])
            try:
                mat.blend_method = 'CLIP'; mat.alpha_threshold = 0.5
            except Exception:
                pass
        ob.data.materials.append(mat)
        print('SHEET', self.name, self.n, flush=True)
        return ob


def build_stains(rng):
    """污渍（白底的图，游戏里和墙的颜色相乘）：墙头往下的流痕、墙根的返潮、炸点和窗口上方的熏黑"""
    S = Sheet('stain', STAINS)
    walls = [b for b in SOLID if b['mat'] == 'concrete' and max(b['x1'] - b['x0'], b['z1'] - b['z0']) >= 1.0 and b['n'] not in RAMP_IDS
             and min(b['x1'] - b['x0'], b['z1'] - b['z0']) < 1.0]      # 柱子（两个方向都粗，#353）不放大片的污渍：一张图盖满整面，看着像换了材质
    tall = [b for b in walls if b['y1'] - b['y0'] >= 2.5]
    for k in range(int(60 * DENSITY)):                    # 墙头往下淌的雨水、脏水，偶尔一道锈水
        key = rng.choice(STREAKS)
        w = rng.uniform(0.9, 1.9) * (0.45 if 'rust' in key else 1.0)
        S.put(key, wall_spot(rng, tall, w, rng.uniform(1.8, 3.1), top=True, inner=False), 0.0015)
    for k in range(int(34 * DENSITY)):                    # 墙根：返潮长霉（图的下沿贴地）、脏水印
        fl = rng.choice((0.0, 0.0, 0.0, 3.0))
        w = rng.uniform(1.0, 2.0)
        S.put(rng.choice(('blotch-damp', 'blotch-damp', 'blotch-grime')), wall_spot(rng, walls, w, w * rng.uniform(0.5, 0.8), ymin=fl, ymax=fl + 0.02 + w * 0.8, inner=(True if fl else None)), 0.0015)
    for c, r0, r1 in BLASTS:                              # 炸点周围：大片的熏黑
        for k in range(BLAST_SCORCH):
            w = rng.uniform(1.6, 3.2)
            S.put(rng.choice(('scorch-haze', 'scorch-burst', 'scorch-burst', 'scorch-up', 'scorch-plume')), wall_spot(rng, walls, w, w * rng.uniform(0.8, 1.1), near=(c, r1 + 0.8)), 0.0015 + 0.0002 * (k % 4))
    for k in range(SCORCH_UP):                            # 一楼几个窗口、门口上方烧过的黑印（往上散开）
        w = rng.uniform(1.4, 2.4)
        S.put('scorch-up', wall_spot(rng, tall, w, w, ymin=1.6, ymax=4.6, inner=False), 0.0017)
    return S.finish(os.path.join(TEXDIR, 'stain-atlas.webp'), False)


def build_decals(rng, patch, extra=()):
    """破损（按透明度裁的图）：抹灰剥落露出砖、墙裙掉漆、抹灰上的弹坑。互相不搭接，也不压在断口周围露砖的面片（patch）、模板字（extra）上"""
    avoid = []
    for ob, pad in [(patch, 0.02)] + [(o, 0.08) for o in extra]:
        for poly in ob.data.polygons:
            vs = [ob.data.vertices[i].co for i in poly.vertices]
            avoid.append(([min(v[i] for v in vs) - pad for i in range(3)], [max(v[i] for v in vs) + pad for i in range(3)]))
    D = Sheet('decal', DECALS, solo=True, avoid=avoid)
    OFF = 0.004                                           # 离墙 4 毫米，都在一层（污渍 1.5 毫米在它下面）

    def put(key, spot):                                   # spot() 找一块墙面；和已有的贴片搭上了就换个地方，试几次
        for _ in range(12):
            if D.put(key, spot(), OFF):
                return True
        return False
    walls = [b for b in SOLID if b['mat'] == 'concrete' and max(b['x1'] - b['x0'], b['z1'] - b['z0']) >= 0.9 and b['n'] not in RAMP_IDS]

    def size(key, lo=1.0, hi=1.3):
        s = rng.uniform(lo, hi)
        return DECALS[key][2] / PPM * s, DECALS[key][3] / PPM * s

    for i in range(int(64 * DENSITY)):                                   # 抹灰剥落露砖：外墙多、屋里少；peel-4 是墙根的（下沿贴地）
        key = rng.choice(('peel-1', 'peel-1', 'peel-2', 'peel-3', 'peel-3', 'peel-4'))
        w, h = size(key, 1.0, 1.45)
        inner = rng.random() < 0.3
        if key == 'peel-4':
            fl = 3.0 if (inner and rng.random() < 0.4) else 0.0
            put(key, lambda: wall_spot(rng, walls, w, h, ymin=fl, ymax=fl + h + 0.03, inner=(True if fl else inner)))
        else:
            put(key, lambda: wall_spot(rng, walls, w, h, ymin=0.25, inner=inner))
    for i in range(int(56 * DENSITY)):                    # 墙裙掉漆：只在墙裙的高度里（chip-4 是墙根返潮起皮的，下沿贴地）
        key = rng.choice(('chip-1', 'chip-2', 'chip-2', 'chip-3', 'chip-3', 'chip-4', 'chip-4'))
        w, h = size(key, 1.1, 1.7)
        if h > DADO - 0.08:
            w, h = w * (DADO - 0.08) / h, DADO - 0.08
        fl = 3.0 if rng.random() < 0.22 else 0.0
        inn = True if fl else (None if rng.random() < 0.5 else False)
        if key == 'chip-4':
            put(key, lambda: wall_spot(rng, walls, w, h, ymin=fl, ymax=fl + h + 0.02, inner=inn))
        else:
            put(key, lambda: wall_spot(rng, walls, w, h, ymin=fl + 0.04, ymax=fl + DADO - 0.02, inner=inn))
    for i in range(int(52 * DENSITY)):                    # 弹坑：人站着的高度多，外墙多
        key = rng.choice(('impact-1', 'impact-1', 'impact-2', 'impact-3', 'impact-4', 'impact-4'))
        w, h = size(key, 0.9, 1.25)
        fl = 3.0 if rng.random() < 0.25 else 0.0
        inn = True if fl else (rng.random() < 0.3)
        put(key, lambda: wall_spot(rng, walls, w, h, ymin=fl + 0.3, ymax=fl + 2.6, inner=inn))
    return D.finish(os.path.join(TEXDIR, 'decal-atlas.webp'), True)


# ---------- 碎块、钢筋、栏杆 ----------
def chunk(bm, c, size, rng, mat, clamp=None):
    r = bmesh.ops.create_cube(bm, size=1.0)
    rot = Matrix.Rotation(rng.uniform(0, math.pi), 3, 'Z') @ Matrix.Rotation(rng.uniform(-0.5, 0.5), 3, 'X') @ Matrix.Rotation(rng.uniform(-0.5, 0.5), 3, 'Y')
    for v in r['verts']:
        q = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        q = Vector((q.x * rng.uniform(0.7, 1.1), q.y * rng.uniform(0.7, 1.1), q.z * rng.uniform(0.7, 1.1)))
        q = rot @ q + c
        if clamp:
            (x0, y0, z0), (x1, y1, z1) = clamp
            q = Vector((min(max(q.x, x0), x1), min(max(q.y, y0), y1), min(max(q.z, z0), z1)))
        v.co = q
    for f in {f for v in r['verts'] for f in v.link_faces}:
        f.material_index = mat


def build_debris(rng):
    bm = bmesh.new()
    for b in BOXES:
        if b['n'] not in RUBBLE:
            continue
        main = BRICK if RUBBLE[b['n']] == 'brick' else CONCRETE
        lo = P(b['x0'], b['y0'], b['z1']); hi = P(b['x1'], b['y1'], b['z0'])        # Blender 里的最小 / 最大角
        clamp = (lo, hi)
        w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z
        # 底下垫一块实心的（碎块之间不透），上面堆碎块
        core = bmesh.ops.create_cube(bm, size=1.0)
        for v in core['verts']:
            v.co = Vector((lo.x + w * (0.5 + v.co.x * 0.86), lo.y + d * (0.5 + v.co.y * 0.86), lo.z + h * (0.36 + v.co.z * 0.72)))
        for f in {f for v in core['verts'] for f in v.link_faces}:
            f.material_index = main
        n = max(8, int(w * d * h / 0.03))
        for k in range(n):
            s = rng.uniform(0.16, 0.42)
            c = Vector((rng.uniform(lo.x + 0.1, hi.x - 0.1), rng.uniform(lo.y + 0.1, hi.y - 0.1), lo.z + h * rng.uniform(0.15, 0.95)))
            flat = rng.random() < 0.35
            chunk(bm, c, (s, s * rng.uniform(0.5, 1.0), s * (0.3 if flat else rng.uniform(0.5, 0.9))), rng, main if rng.random() < 0.75 else (CONCRETE if main == BRICK else BRICK), clamp)
        # 周围地上散着的小碎块（不挡人，矮于 12 厘米）
        for k in range(14):
            a = rng.uniform(0, 2 * math.pi); rr = rng.uniform(0.3, 1.5)
            c = Vector(((lo.x + hi.x) / 2 + math.cos(a) * (w / 2 + rr), (lo.y + hi.y) / 2 + math.sin(a) * (d / 2 + rr), lo.z + 0.03))
            cm = to_map(c)
            if inside_any(cm.x, cm.y + 0.05, cm.z, eps=-0.15) or not (HOUSE[0] + 0.2 < cm.x < HOUSE[1] - 0.2 and HOUSE[2] + 0.2 < cm.z < HOUSE[3] - 0.2):
                continue
            if cm.y > 2.5 and not inside_any(cm.x, cm.y - 0.1, cm.z):      # 二楼：脚下要有楼板
                continue
            s = rng.uniform(0.06, 0.16)
            chunk(bm, c + Vector((0, 0, s * 0.2)), (s, s * 0.7, s * 0.45), rng, main if rng.random() < 0.7 else CONCRETE)
    # 钢筋：楼板、屋顶的断口上伸出来，往下耷拉
    for br in BREAKS:
        if not br['slab']:
            continue
        ax, bx_, cx = br['axes']
        c0, c1 = br['c']
        for (t, off), (t2, off2) in zip(br['jag'], br['jag'][1:]):
            if rng.random() > 0.55:
                continue
            tm = (t + t2) / 2; om = (off + off2) / 2
            y = c0 + (c1 - c0) * rng.uniform(0.3, 0.7)
            if br['edge'][0] == 'b':
                base = {ax: tm, bx_: br['fixed'] + br['sign'] * om}; out = {ax: 0, bx_: br['sign']}
            else:
                base = {ax: br['fixed'] + br['sign'] * om, bx_: tm}; out = {ax: br['sign'], bx_: 0}
            p0 = P(base['x'], y, base['z']); o = P(out['x'], 0, out['z'])
            side = Vector((-o.y, o.x, 0)) * rng.uniform(-0.5, 0.5)
            L1 = rng.uniform(0.10, 0.28); L2 = rng.uniform(0.08, 0.30)
            p1 = p0 + (o + side * 0.4).normalized() * L1 + Vector((0, 0, rng.uniform(-0.03, 0.02)))
            p2 = p1 + (o * 0.5 + side + Vector((0, 0, rng.uniform(-1.4, -0.3)))).normalized() * L2
            for a, b_ in ((p0 - o * 0.05, p1), (p1, p2)):
                tube(bm, a, b_, 0.011, METAL)
    # 室内楼梯口的栏杆（地图里是只挡人不挡子弹的薄方块）：立柱 + 两道横杆
    for b in SOLID:
        if b['mat'] != 'metalDark':
            continue
        along_x = (b['x1'] - b['x0']) > (b['z1'] - b['z0'])
        lo, hi = (b['x0'], b['x1']) if along_x else (b['z0'], b['z1'])
        mid = (b['z0'] + b['z1']) / 2 if along_x else (b['x0'] + b['x1']) / 2
        pt = lambda u, y: P(u, y, mid) if along_x else P(mid, y, u)
        n = max(1, round((hi - lo) / 1.1))
        for k in range(n + 1):
            u = lo + 0.03 + (hi - lo - 0.06) * k / n
            tube(bm, pt(u, b['y0']), pt(u, b['y1']), 0.02, METAL)
        for y in (b['y1'] - 0.02, (b['y0'] + b['y1']) / 2):
            tube(bm, pt(lo + 0.03, y), pt(hi - 0.03, y), 0.018, METAL)
    build_fittings(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new('debris')
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('debris', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def cuboid(bm, x0, x1, y0, y1, z0, z1, mat, ystep=None):
    """地图坐标的方块；ystep：竖着切成几段（顶点色的锈才有上下的变化）"""
    n = max(1, round((y1 - y0) / ystep)) if ystep else 1
    for k in range(n):
        ya, yb = y0 + (y1 - y0) * k / n, y0 + (y1 - y0) * (k + 1) / n
        v = [bm.verts.new(P(x, y, z)) for y in (ya, yb) for z in (z0, z1) for x in (x0, x1)]
        for idx in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            bm.faces.new([v[i] for i in idx]).material_index = mat


def build_fittings(bm):
    """正门的铁门（#346）。建在它的碰撞方块里面（把手、合页最多凸出 3 厘米）"""
    for b in BOXES:
        kind = FITTINGS.get(b['n'])
        x0, x1, y1, z0, z1 = b['x0'], b['x1'], b['y1'], b['z0'], b['z1']      # z0 靠北（门扇的自由端），z1 靠南（门轴，贴着南墙）
        if kind == 'door':
            assert x1 - x0 < z1 - z0, '门扇要顺着 z 方向'
            xm = (x0 + x1) / 2
            cuboid(bm, xm - 0.02, xm + 0.02, 0.04, y1, z0 + 0.02, z1 - 0.02, STEEL, ystep=0.3)          # 门板
            xa, xb = x0 + 0.01, x1 - 0.01
            for za, zb in ((z0 + 0.01, z0 + 0.09), (z1 - 0.09, z1 - 0.01)):                               # 两道竖框
                cuboid(bm, xa, xb, 0.04, y1, za, zb, STEEL, ystep=0.3)
            for ya, yb in ((0.04, 0.14), (1.02, 1.10), (y1 - 0.10, y1)):                                  # 上、中、下三道横档
                cuboid(bm, xa, xb, ya, yb, z0 + 0.09, z1 - 0.09, STEEL)
            for xs in (x0 - 0.025, x1 + 0.025):                                                           # 两面各一个拉手
                zf = z0 + 0.2
                tube(bm, P(xs, 0.92, zf), P(xs, 1.22, zf), 0.012, METAL)
                for y in (0.94, 1.20):
                    tube(bm, P(xm, y, zf), P(xs, y, zf), 0.009, METAL)
            for y in (0.28, 1.06, 1.84):                                                                  # 三个合页
                tube(bm, P(xm, y, z1 - 0.005), P(xm, y + 0.14, z1 - 0.005), 0.024, METAL, seg=6)

def tube(bm, a, b, r, mat, seg=5):
    axis = (b - a)
    if axis.length < 1e-4:
        return
    axis.normalize()
    u = axis.orthogonal().normalized(); w = axis.cross(u)
    r0, r1 = [], []
    for i in range(seg):
        t = 2 * math.pi * i / seg
        o = (u * math.cos(t) + w * math.sin(t)) * r
        r0.append(bm.verts.new(a + o)); r1.append(bm.verts.new(b + o))
    fs = [bm.faces.new((r0[i], r0[(i + 1) % seg], r1[(i + 1) % seg], r1[i])) for i in range(seg)]
    fs.append(bm.faces.new(r1)); fs.append(bm.faces.new(list(reversed(r0))))
    for f in fs:
        f.material_index = mat


# ---------- 顶点色 ----------
def sm(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def soot_at(p):
    s = 0.0
    for c, r0, r1 in BLASTS:
        d = (p - Vector(c)).length
        s = max(s, (1 - sm(r0, r1, d)) * (0.55 + 0.45 * (0.5 + 0.5 * noise.noise(p * 1.3 + Vector((3, 1, 9))))))
    return s


def in_house(p):
    return HOUSE[0] < p.x < HOUSE[1] and HOUSE[2] < p.z < HOUSE[3]


def bake_ao(ob, hide=()):
    me = ob.data
    sc = bpy.context.scene
    bpy.ops.mesh.primitive_plane_add(size=160)
    gp = bpy.context.active_object
    ao = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
    me.color_attributes.active_color = ao
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 48
    if sc.world is None:
        sc.world = bpy.data.worlds.new('w')
    for o in hide:
        o.hide_render = True
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    print('烘焙 AO → 顶点色', ob.name, len(me.vertices), '顶点', flush=True)
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS', use_clear=True)
    for o in hide:
        o.hide_render = False
    bpy.data.objects.remove(gp)
    vals = [ao.data[i].color[0] for i in range(len(me.vertices))]
    me.color_attributes.remove(me.color_attributes['ao'])
    if AO_WELD:
        best = {}
        keys = [tuple(round(c, 3) for c in v.co) for v in me.vertices]
        for k, a in zip(keys, vals):
            best[k] = max(best.get(k, 0.0), a)
        vals = [best[k] for k in keys]
    return vals


def paint(ob, ao=None, kind='shell'):
    """做旧记进顶点色 Col（每个面角一个值：墙裙和上半截的分界、抹灰和水泥的分界才是一条清楚的线）"""
    me = ob.data
    col = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    me.calc_loop_triangles()
    for poly in me.polygons:
        n = to_map(poly.normal); fc = to_map(poly.center)
        mat = poly.material_index
        inner = in_house(fc + n * 0.25) and in_house(fc)
        ext_house = in_house(fc - n * 0.25) and not inner            # 主楼的外墙面
        fy = fc.y - (FLOOR2 if (inner and fc.y > FLOOR2) else 0.0)   # 离这一层地面多高
        accent = next((k for (x0, x1, y0, y1, z0, z1), k in ACCENTS if x0 < fc.x < x1 and y0 < fc.y < y1 and z0 < fc.z < z1), None)
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            p = to_map(me.vertices[vi].co)
            a = 1.0 if ao is None else 0.55 + 0.45 * min(1.0, ao[vi] * 1.3)
            big = 1 + 0.20 * noise.noise(p * 0.33) + 0.10 * noise.noise(p * 0.9 + Vector((1, 6, 3))); small = 1 + 0.08 * noise.noise(p * 2.6 + Vector((5, 2, 8)))
            grime = sm(0.05, 0.55, noise.noise(p * 0.6 + Vector((9, 1, 5))))                     # 一片一片发黄发脏
            py = p.y - (FLOOR2 if (inner and fc.y > FLOOR2) else 0.0)
            if kind == 'patch':
                c = Vector(COL['brick']) * big * (0.9 + 0.1 * small)
            elif accent and mat in (PLASTER, CONCRETE):                                            # 黄漆：旧了、蹭掉了一些，墙根一样返潮
                c = Vector(COL[accent]) * big * small
                c = c.lerp(Vector(COL['concrete']) * 0.8, 0.5 * sm(0.35, 0.7, 0.5 + 0.5 * noise.noise(p * 3.1 + Vector((2, 7, 5)))))
                c = c.lerp(Vector(COL['damp']), 0.5 * max(0.0, 1 - sm(0.03, 0.4, py)) if mat == PLASTER else 0.0)
            elif mat == PLASTER:
                if (fy < DADO or (BAND and not inner and BAND[0] < fc.y < BAND[1])) and abs(n.y) < 0.5:
                    c = Vector(COL['green_in' if inner else 'green']) * big * small
                    chip = sm(0.25, 0.6, 0.5 + 0.5 * noise.noise(p * 1.7 + Vector((11, 4, 2))))      # 漆掉了的地方发白
                    c = c.lerp(Vector(COL['white_in' if inner else 'white']) * 0.8, CHIP_FADE * chip)
                else:
                    c = Vector(COL['white_in' if inner else 'white']) * big * small
                c = c.lerp(Vector(COL['grime']) * big, (0.30 if inner else 0.42) * grime)
                low = (1 - sm(0.03, 0.55, py)) * (0.7 + 0.3 * noise.noise(p * 1.7 + Vector((7, 3, 1))))
                c = c.lerp(Vector(COL['damp']), 0.7 * max(0.0, low))
                if not inner and abs(n.y) < 0.5:                                                   # 屋檐 / 墙头下面的雨水印：一道一道往下淌
                    top = EAVES[0] if ext_house else EAVES[1]
                    streak = 0.5 + 0.5 * noise.noise(Vector((p.x * 2.3, 0.0, p.z * 2.3)))
                    c = c.lerp(Vector(COL['rain']), 0.55 * sm(top - 1.3 - 0.9 * streak, top, p.y) * (0.35 + 0.65 * streak))
            elif mat == CONCRETE:
                c = Vector(COL['concrete']) * big * small
                if n.y > 0.8:
                    c = c.lerp(Vector(COL['dust']), 0.35 * (0.5 + 0.5 * noise.noise(p * 0.9)))
                    c = c.lerp(Vector(COL['worn']), 0.35 * (0.5 + 0.5 * noise.noise(p * 0.6 + Vector((2, 9, 4)))))
                elif n.y < -0.8:
                    c = c * 0.9                                                                    # 天花板暗一点
            elif mat == BRICK:
                c = Vector(COL['brick']) * big
            elif mat == ROOF:
                c = Vector(COL['roof']) * big * small
            elif mat == STEEL:                                                                     # 旧漆：贴地的一截锈得重，别处一块一块掉漆
                c = Vector(COL['steel']) * big * small
                rust = max(1 - sm(0.05, 0.6, py), 0.8 * sm(0.55, 0.8, 0.5 + 0.5 * noise.noise(p * 2.7 + Vector((4, 8, 1)))))
                c = c.lerp(Vector(COL['rust']) * small, 0.75 * rust)
            else:
                c = Vector(COL['rebar' if kind == 'debris' and p.y > 2.5 and abs(n.y) < 2 else 'metal'])
            if mat != METAL:
                c = c.lerp(Vector(COL['soot']), 0.88 * soot_at(p))
            c = c * a
            col.data[li].color = (min(c.x, 1), min(c.y, 1), min(c.z, 1), 1.0)
    me.color_attributes.active_color = me.color_attributes['Col']
    me.color_attributes.render_color_index = me.color_attributes.active_color_index


def material(name, rough=0.92, metal=0.0):
    mat = bpy.data.materials.new(name)
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    ca = N.n('ShaderNodeVertexColor'); ca.layer_name = 'Col'
    N.link(ca.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value = rough
    bs.inputs['Metallic'].default_value = metal
    return mat


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def main():
    lib.reset()
    rng = random.Random(SEED)
    shell = build_shell(rng)
    patch = build_patches(rng, None)
    debris = build_debris(rng)
    for o in (shell, patch, debris):
        print('PART', o.name, tris(o), 'tris', flush=True)
    # 粗糙度故意各不一样：glb 压缩（tools/glb.mjs optimize）会把参数完全相同的材质合并成一个，材质名就丢了，游戏里按名字换平铺贴图
    ROUGH = {'plaster': 0.93, 'concrete': 0.90, 'brick': 0.87, 'roof': 0.6, 'metal': 0.55, 'steel': 0.68}
    mats = [material(PREFIX + '_' + k, rough=ROUGH[k], metal=1.0 if k == 'metal' else 0.0) for k in MAT_KEYS]
    for o in (shell, debris):
        for m in mats:
            o.data.materials.append(m)
    patch.data.materials.append(material(PREFIX + '_brick_patch', rough=0.84))
    extra = EXTRA(rng) if EXTRA else []
    stain, decal = build_stains(rng), build_decals(rng, patch, extra)
    for o in (stain, decal):
        print('PART', o.name, tris(o), 'tris', flush=True)
    ao = None if GEO else bake_ao(shell, hide=(patch, stain, decal, debris))
    paint(shell, ao)
    paint(patch, None, 'patch')
    paint(debris, None, 'debris')
    for o in extra:
        print('PART', o.name, tris(o), 'tris', flush=True)
    lib.export_glb([shell, patch, debris, stain, decal] + extra, OUT, vcol=True)
    print('PART total', sum(tris(o) for o in [shell, patch, debris, stain, decal] + extra), 'tris')
    print('WROTE', OUT)


main()
