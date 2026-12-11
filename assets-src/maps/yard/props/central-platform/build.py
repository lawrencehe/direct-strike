# ============================================================
# 中央战术平台：脚本建模（#283，照卡车 #268 的做法：规则的形体全用代码，外露的棱倒角）
#   blender -b --factory-startup --python assets-src/maps/yard/props/central-platform/build.py
#   GEO=1      只出几何（白模，各部件一种纯色），不烘贴图
#   PREVIEW=目录  渲染预览图；COVER=目录  预览时摆上台上的沙袋墙、弹药箱（decode-props 还原的 glb 所在目录）
#   COLL=1     预览时叠上碰撞方块（半透明红）
#
# 坐标（Blender）：x 朝东、y 朝北、z 朝上；原点在台子底面中心。导出 glTF 后游戏里 x 不变、z = -y（南为 +z）。
# 平台本体：水泥台、东西两道楼梯、栏杆、网棚（方钢架子 + 伪装网）、东面墙上的配电箱、贴片（模板字、警示牌、警戒胶带）。
# 水泥四面和台面的颜色是 codex 生成的整面贴图（ref/gen/、ref/tex/），见下面"贴图和做旧"。
# #300 加的细节：台沿一圈黄黑警戒漆带、红色手喷字（画进水泥贴图），模板字和警示牌是贴片（decal 物体，图集 ref/tex/decal-atlas.webp）；
#   黄栏杆三处坏了（扶手断口、腰杆耷拉、立柱撞歪），断口拉警戒胶带，坏的地方锈得最重；碰撞不变（断口照样挡人）。
#   伪装网用 Blender 布料模拟盖在横梁上（build_net），贴图是 codex 生成的俯视伪装网，破洞是透明度（alphaMode MASK）。
#   贴花和网的图由 decals.sh 从 codex 原图处理出来。
# 台上的掩体（沙袋墙、弹药箱）是地图里的 sandbags / ammoCrates，不在这个模型里（maps/yard.json 的 M1 旁边）。
# 碰撞：这里的尺寸同时写出 colliders.json（坐标相对模型，游戏坐标），由 tools/mapkit 同步进 yard.json 的 M1，
# 模型和碰撞出自同一组数，不再手量。
# ============================================================
import bpy, bmesh, sys, os, math, json, random
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
import lib

GEO = os.environ.get('GEO') == '1'
PREVIEW = os.environ.get('PREVIEW')
COVER = os.environ.get('COVER')
COLL = os.environ.get('COLL') == '1'
OUT = os.path.join(HERE, 'central-platform.glb')
COLL_OUT = os.path.join(HERE, 'colliders.json')

# ---- 尺寸（米） ----
W = 5.70                 # 台子东西宽
D = 7.30                 # 台子南北长
H = 1.40                 # 台面高
LIP = 0.05               # 台面板往外挑出
STEPS = 5                # 每道楼梯 5 级踏步，加上台面一共 6 个踢面
RISE = H / (STEPS + 1)   # 每级 0.233（游戏里能直接走上去的上限 0.25）
TREAD = 0.30             # 踏步深
STAIR_W = 2.60           # 楼梯净宽（两边挡墙之间）
CHEEK = 0.20             # 楼梯两边的水泥挡墙厚
RAIL_H = 1.00            # 栏杆高（从台面算）
RAIL_IN = 0.08           # 栏杆中线离台边
POST_IN = 0.22           # 网棚立柱中心离台边
CANOPY = 3.30            # 网棚横梁顶离台面（地面起 4.7）
NET_OVER = 0.55          # 伪装网每边比横梁多出来多少，从横梁外侧耷拉下来（#300）
NET_STEP = 0.10          # 布料模拟的网格边长
NET_TILE = 3.0           # 伪装网贴图一张铺多少米
BEAM = 0.10              # 网棚方钢（立柱、横梁）边长
BAND = 0.26              # 台沿警戒漆带的高（含台面板，#300）

X0, Y0 = W / 2, D / 2
OPEN = STAIR_W / 2 + CHEEK          # 楼梯口半宽（含挡墙），栏杆在这里断开
RUN = STEPS * TREAD                 # 楼梯往外伸出多远

COLORS = {'concrete': (0.62, 0.61, 0.58, 1), 'step': (0.50, 0.50, 0.48, 1), 'rail': (0.85, 0.66, 0.10, 1),
          'steel': (0.22, 0.23, 0.24, 1), 'net': (0.30, 0.36, 0.20, 1), 'ebox': (0.35, 0.40, 0.33, 1), 'decal': (0.9, 0.8, 0.2, 1)}

# ---- 贴花（#300）：codex 生成的图，decals.sh 处理成带透明度的 ref/tex/decal/*.webp 和贴片图集 ----
TEXDIR = os.path.join(HERE, 'ref', 'tex')
ATLAS = json.load(open(os.path.join(TEXDIR, 'decal-atlas.json')))
# 每一面的横坐标 u：从外面正对这一面看，从左往右量的米数（北面从东往西、南面从西往东、东面从南往北、西面从北往南）
# 画进水泥贴图的红色手喷字：(面, 图, 中心 u, 中心高, 宽)。东西两面中间被楼梯挡着，只有两头 2.15 米露在外面
SPRAY = [
    ('N', 'keep-out', 0.62, 0.66, 0.52),
    ('N', 'x-circle', 5.18, 0.62, 0.50),
    ('S', 'danger', 0.62, 0.74, 0.60),
    ('S', 'arrow', 2.85, 0.36, 0.45),
    ('S', 'a02', 5.15, 0.66, 0.62),
    ('E', 'no-entry', 6.25, 0.70, 0.55),
    ('W', 'arrow', 1.00, 0.62, 0.55),       # 指着楼梯
]
# 贴片（近看要清楚的）：模板字贴在墙面外 3 毫米 (面, 图集里的名字, 中心 u, 中心高, 宽)
STENCIL = [
    ('N', 'stencil-a02', 2.85, 0.66, 0.85),
    ('S', 'stencil-bay07', 2.85, 0.78, 0.80),
    ('W', 'stencil-maxload', 6.20, 0.95, 0.75),
]
EBOX = (-2.6, 0.30, 0.56, 0.84, 0.22)  # 配电箱：东面墙上，中心 y、离地、宽、高、厚


def face_point(face, u, z, off=0.0):
    """某一面上横坐标 u、高 z 的点（往外偏 off），和这一面从外面看的"右"方向"""
    if face == 'N':
        return Vector((X0 - u, Y0 + off, z)), Vector((-1, 0, 0))
    if face == 'S':
        return Vector((u - X0, -Y0 - off, z)), Vector((1, 0, 0))
    if face == 'E':
        return Vector((X0 + off, u - Y0, z)), Vector((0, 1, 0))
    return Vector((-X0 - off, Y0 - u, z)), Vector((0, -1, 0))


def img_size(path):
    im = bpy.data.images.load(path, check_existing=True)
    return im.size[0], im.size[1]


class Part(lib.Mesh):
    """lib.Mesh 加上倒角方块、圆管、沿某个轴拉伸的轮廓（写法同 military-truck/build.py 的 Part）"""

    def _bevel(self, faces, bevel, seg=1):
        if bevel > 0:
            edges = list({e for f in faces for e in f.edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, offset_type='OFFSET', segments=seg, profile=0.5, affect='EDGES')

    def bbox(self, x0, y0, z0, x1, y1, z1, bevel=0.0, seg=1):
        bm = self.bm
        x0, x1 = sorted((x0, x1)); y0, y1 = sorted((y0, y1)); z0, z1 = sorted((z0, z1))
        v = [bm.verts.new((x, y, z)) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
        faces = [bm.faces.new([v[i] for i in q]) for q in
                 ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5))]
        self._bevel(faces, min(bevel, 0.45 * min(x1 - x0, y1 - y0, z1 - z0)), seg)

    def tube(self, a, b, r, seg=10):
        a, b = Vector(a), Vector(b)
        axis = (b - a).normalized()
        u = axis.orthogonal().normalized(); w = axis.cross(u)
        bm = self.bm
        r0 = [bm.verts.new(a + (u * math.cos(2 * math.pi * i / seg) + w * math.sin(2 * math.pi * i / seg)) * r) for i in range(seg)]
        r1 = [bm.verts.new(b + (u * math.cos(2 * math.pi * i / seg) + w * math.sin(2 * math.pi * i / seg)) * r) for i in range(seg)]
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
        bm.faces.new(list(reversed(r0))); bm.faces.new(r1)

    def extrude_y(self, prof, y0, y1, bevel=0.0):
        """(x, z) 平面上的一圈轮廓沿 y 从 y0 拉到 y1（楼梯挡墙）"""
        bm = self.bm
        a = [bm.verts.new((x, y0, z)) for x, z in prof]
        b = [bm.verts.new((x, y1, z)) for x, z in prof]
        n = len(prof)
        faces = [bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])) for i in range(n)]
        faces += [bm.faces.new(list(reversed(a))), bm.faces.new(b)]
        self._bevel(faces, bevel)

    def finish(self, name):
        ob = self.to_object(name, 50)
        mod = ob.modifiers.new('wn', 'WEIGHTED_NORMAL'); mod.keep_sharp = True; mod.weight = 100
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
        bpy.ops.object.modifier_apply(modifier='wn')
        return ob


# 碰撞清单（游戏坐标，相对模型）：size [宽 x, 高, 深 z]，pos [中心 x, 底 y, 中心 z]
COLLIDERS = []


def collide(x0, y0, z0, x1, y1, z1, note=None, **kw):
    """Blender 坐标的一个方块 → 游戏坐标的碰撞方块"""
    x0, x1 = sorted((x0, x1)); y0, y1 = sorted((y0, y1)); z0, z1 = sorted((z0, z1))
    c = {'size': [round(x1 - x0, 3), round(z1 - z0, 3), round(y1 - y0, 3)],
         'pos': [round((x0 + x1) / 2, 3), round(z0, 3), round(-(y0 + y1) / 2, 3)]}
    c.update(kw)
    if note:
        c['note'] = note
    COLLIDERS.append(c)


# ============================================================
# 几何
# ============================================================
def build_base():
    """水泥台：台身、台面板、墙根的一圈踢脚、南北两面的通风百叶"""
    m = Part()
    m.bbox(-X0, -Y0, 0.0, X0, Y0, H - 0.08, bevel=0.03, seg=2)                          # 台身
    m.bbox(-X0 - LIP, -Y0 - LIP, H - 0.08, X0 + LIP, Y0 + LIP, H, bevel=0.015, seg=2)    # 台面板，四边挑出一点
    m.bbox(-X0 - 0.04, -Y0 - 0.04, 0.0, X0 + 0.04, Y0 + 0.04, 0.12, bevel=0.015)        # 墙根踢脚
    # 通风百叶：南北两面各两扇（框 + 6 片斜叶），凹进墙里的黑底由贴图画
    for s in (-1, 1):
        y = s * Y0
        for cx in (-1.35, 1.35):
            w2, z0, z1 = 0.42, 0.40, 0.95
            fy0, fy1 = (y, y + s * 0.035)
            m.bbox(cx - w2, fy0, z0, cx + w2, fy1, z0 + 0.05, bevel=0.008)
            m.bbox(cx - w2, fy0, z1 - 0.05, cx + w2, fy1, z1, bevel=0.008)
            m.bbox(cx - w2, fy0, z0, cx - w2 + 0.05, fy1, z1, bevel=0.008)
            m.bbox(cx + w2 - 0.05, fy0, z0, cx + w2, fy1, z1, bevel=0.008)
            for k in range(6):
                zc = z0 + 0.09 + k * (z1 - z0 - 0.13) / 5
                a, b = Vector((cx - w2 + 0.05, y + s * 0.025, zc + 0.025)), Vector((cx + w2 - 0.05, y + s * 0.005, zc - 0.02))
                m.bbox(a.x, y - s * 0.01, zc - 0.025, b.x, y + s * 0.028, zc + 0.02, bevel=0.004)
    collide(-X0, -Y0, 0, X0, Y0, H, '台子', material='concrete')
    return m.finish('base')


def build_stairs():
    """东西两道楼梯：5 级踏步 + 两边的斜挡墙（东西对称）"""
    m = Part()
    for s in (-1, 1):
        for i in range(STEPS):
            top = (i + 1) * RISE
            xo = X0 + (STEPS - i) * TREAD          # 这一级的外沿
            xi = xo - TREAD
            m.bbox(s * xi, -STAIR_W / 2, 0.0, s * xo, STAIR_W / 2, top, bevel=0.02, seg=2)
            collide(s * xi, -STAIR_W / 2, 0, s * xo, STAIR_W / 2, top, '东边楼梯' if s > 0 and i == 0 else ('西边楼梯' if i == 0 else None),
                    material='concreteDark')
        # 挡墙：外端比最低一级高一点，往里升到比台面高 0.1，和台面板齐
        for yc in (-(STAIR_W / 2 + CHEEK / 2), STAIR_W / 2 + CHEEK / 2):
            prof = [(s * X0, 0.0), (s * (X0 + RUN + 0.12), 0.0), (s * (X0 + RUN + 0.12), RISE + 0.12), (s * X0, H + 0.0)]
            if s < 0:
                prof = list(reversed(prof))
            m.extrude_y(prof, yc - CHEEK / 2, yc + CHEEK / 2, bevel=0.02)
        for y0, y1 in ((-OPEN, -STAIR_W / 2), (STAIR_W / 2, OPEN)):
            collide(s * X0, y0, 0, s * (X0 + RUN + 0.12), y1, RISE + 0.12, material='concreteDark')
    return m.finish('stairs')


# 栏杆坏了的地方（#300，负责人要"扶手出现断口"）：key 是 build_rails 里 runs 的序号
#   gap (t, w)：扶手在这段的 t 处（0~1）断开 w 米，两个断头往下、往外弯
#   droop (t, t2)：腰杆在 t 处断了，挂在 t2 那根立柱上的一截耷拉下来
#   lean (k, d)：第 k 根立柱被撞歪，顶上往外倒 d 米，扶手和腰杆跟着弯
# 碰撞不跟着变：断口还是挡人（拉着警戒胶带），玩家也不会从这里掉下去
RAIL_DMG = {0: {'gap': (0.38, 0.24)}, 1: {'droop': (0.62, 0.75)}, 3: {'lean': (1, 0.17)}}
RUST_PTS = []     # 断头、撞歪的立柱脚：做旧时这附近锈得最重（proc_material）
TAPE = []         # 警戒胶带拴在哪：[(起点, 终点, 往外的方向)]，build_decals 用


def pipe(m, pts, r, seg=10):
    for p, q in zip(pts, pts[1:]):
        m.tube(p, q, r, seg)


def rail_run(m, a, b, out=(0, 0), dmg=None, top=RAIL_H, z=H, posts=True):
    """一段栏杆：a、b 是台面上的两点（x, y），立柱间距不超过 1.5 米，扶手、腰杆、踢脚板。out 是朝台外的方向，dmg 见 RAIL_DMG"""
    dmg = dmg or {}
    a, b = Vector((a[0], a[1], z)), Vector((b[0], b[1], z))
    out = Vector((out[0], out[1], 0)); up = Vector((0, 0, 1))
    L = (b - a).length
    n = max(1, math.ceil(L / 1.5))
    d = (b - a).normalized()
    P = lambda t, h: a.lerp(b, t) + up * h
    mid = top * 0.5
    tops = [P(k / n, top) for k in range(n + 1)]
    mids = [P(k / n, mid) for k in range(n + 1)]
    if 'lean' in dmg:
        k, dd = dmg['lean']
        tops[k] = tops[k] + out * dd - up * 0.05
        mids[k] = mids[k] + out * dd * 0.5 - up * 0.02
        RUST_PTS.append(P(k / n, 0.05))
    if posts:
        for k in range(n + 1):
            p = P(k / n, 0)
            m.tube(p, tops[k], 0.03, 10)
            m.bbox(p.x - 0.07, p.y - 0.07, z, p.x + 0.07, p.y + 0.07, z + 0.012)     # 底座
    # 扶手
    if 'gap' in dmg:
        t, w = dmg['gap']
        g0, g1 = P(t, top) - d * (w / 2), P(t, top) + d * (w / 2)
        left = [p for k, p in enumerate(tops) if k / n < t] + [g0 - d * 0.18, g0 - up * 0.10 + out * 0.05]
        right = [g1 + d * 0.02 - up * 0.17 - out * 0.03, g1 + d * 0.20] + [p for k, p in enumerate(tops) if k / n > t]
        pipe(m, left, 0.025); pipe(m, right, 0.025)
        RUST_PTS.extend([left[-1], right[0]])
        ka = max(k for k in range(n + 1) if k / n < t); kb = min(k for k in range(n + 1) if k / n > t)
        TAPE.append((tops[ka] - up * 0.06, tops[kb] - up * 0.08, out))
    else:
        pipe(m, tops, 0.025)
    # 腰杆
    if 'droop' in dmg:
        t, t2 = dmg['droop']
        k2 = round(t2 * n)
        left = [p for k, p in enumerate(mids) if k / n < t] + [P(t - 0.02, mid) - up * 0.03]
        pipe(m, left, 0.018, 8)
        hang = mids[k2]
        end = P(t + 0.03, mid) - up * 0.42 + out * 0.06
        pipe(m, [hang, hang.lerp(end, 0.5) - up * 0.03, end], 0.018, 8)
        pipe(m, mids[k2:], 0.018, 8)
        RUST_PTS.extend([left[-1], end])
    else:
        pipe(m, mids, 0.018, 8)
    nrm = Vector((-d.y, d.x, 0)) * 0.004
    p0, p1 = a - nrm, b + nrm
    m.bbox(min(p0.x, p1.x), min(p0.y, p1.y), z + 0.012, max(p0.x, p1.x), max(p0.y, p1.y), z + 0.11)


def build_rails():
    """台边一圈栏杆（东西两个楼梯口断开）+ 楼梯两边的斜扶手"""
    m = Part()
    xr, yr = X0 - RAIL_IN, Y0 - RAIL_IN
    runs = [((-xr, yr), (xr, yr), (0, 1)), ((-xr, -yr), (xr, -yr), (0, -1)),
            ((xr, yr), (xr, OPEN), (1, 0)), ((xr, -OPEN), (xr, -yr), (1, 0)),
            ((-xr, yr), (-xr, OPEN), (-1, 0)), ((-xr, -OPEN), (-xr, -yr), (-1, 0))]
    for i, (a, b, out) in enumerate(runs):
        rail_run(m, a, b, out, RAIL_DMG.get(i))
    t = 0.10
    collide(-X0, Y0 - t, H, X0, Y0, H + RAIL_H, '栏杆：只挡人不挡子弹', shoot=False)
    collide(-X0, -Y0, H, X0, -Y0 + t, H + RAIL_H, shoot=False)
    for s in (-1, 1):
        collide(s * X0, OPEN, H, s * (X0 - t), Y0 - t, H + RAIL_H, shoot=False)
        collide(s * X0, -Y0 + t, H, s * (X0 - t), -OPEN, H + RAIL_H, shoot=False)
    # 楼梯扶手：立在挡墙上，顺着踏步的斜线，比踏步前沿高 0.9
    for s in (-1, 1):
        for yc in (-(STAIR_W / 2 + CHEEK / 2), STAIR_W / 2 + CHEEK / 2):
            xs = [X0 - RAIL_IN, X0 + RUN * 0.5, X0 + RUN - 0.05]
            def zt(x):   # 挡墙顶的高度
                f = (x - X0) / (RUN + 0.12)
                return H + f * (RISE + 0.12 - H)
            pts = [Vector((s * x, yc, zt(x))) for x in xs]
            for p in pts:
                m.tube(p, p + Vector((0, 0, 0.92)), 0.028, 10)
            m.tube(pts[0] + Vector((0, 0, 0.92)), pts[-1] + Vector((0, 0, 0.92)), 0.025, 10)
            m.tube(pts[0] + Vector((0, 0, 0.46)), pts[-1] + Vector((0, 0, 0.46)), 0.018, 8)
            # 碰撞：一级一个方块（斜扶手没法用一个正方块表示）
            for i in range(STEPS):
                xo = X0 + (STEPS - i) * TREAD; xi = xo - TREAD
                collide(s * xi, yc - CHEEK / 2, 0, s * xo, yc + CHEEK / 2, (i + 1) * RISE + 0.12 + 0.92, shoot=False)
    return m.finish('rails')


def build_frame():
    """网棚的架子（#300 重做，原来是细圆管、网挂在横梁下面，负责人看着不协调）：
    方钢立柱（底板四颗螺母）、方钢横梁压在立柱顶上、中间一道东西向的横梁托网，四角各两根斜撑"""
    m = Part()
    px, py = X0 - POST_IN, Y0 - POST_IN
    top = H + CANOPY
    hb = BEAM / 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * px, sy * py
            m.bbox(x - hb, y - hb, H, x + hb, y + hb, top - BEAM, bevel=0.008)
            m.bbox(x - 0.15, y - 0.15, H, x + 0.15, y + 0.15, H + 0.016, bevel=0.004)          # 底板
            for bx in (-1, 1):
                for by in (-1, 1):
                    cx, cy = x + bx * 0.11, y + by * 0.11
                    m.bbox(cx - 0.018, cy - 0.018, H + 0.016, cx + 0.018, cy + 0.018, H + 0.04, bevel=0.004)   # 螺母
            # 斜撑：立柱上离横梁 0.65 米处 → 横梁下面离立柱 0.65 米处，往台子里面
            for ix, iy in ((-sx, 0), (0, -sy)):
                inward = Vector((ix, iy, 0))
                p0 = Vector((x, y, top - BEAM - 0.65)) + inward * hb
                p1 = Vector((x, y, top - BEAM)) + inward * 0.65
                m.tube(p0, p1, 0.028, 8)
            collide(x - hb, y - hb, H, x + hb, y + hb, top, None if (sx, sy) != (-1, -1) else '网棚立柱（挡人挡子弹，#74）',
                    material='metalDark')
    # 横梁：四周一圈 + 中间一道（东西向）
    for y in (-py, 0.0, py):
        m.bbox(-px - hb, y - hb, top - BEAM, px + hb, y + hb, top, bevel=0.008)
    for sx in (-1, 1):
        m.bbox(sx * px - hb, -py - hb, top - BEAM, sx * px + hb, py + hb, top, bevel=0.008)
    return m.finish('frame')


def build_net(frame):
    """伪装网（#300）：一块方格网用布料模拟盖到横梁上，沿横梁每 0.5 米绑一个点，横梁之间往下垂，四边从横梁外侧耷拉下来。
    外沿两圈随机缺几格（边上破破烂烂），破洞和网眼是贴图的透明度（codex 生成的俯视伪装网，ref/tex/net.webp）"""
    px, py = X0 - POST_IN, Y0 - POST_IN
    top = H + CANOPY
    sx, sy = px + NET_OVER, py + NET_OVER
    nx, ny = round(2 * sx / NET_STEP), round(2 * sy / NET_STEP)
    rng = random.Random(300)
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    V = [[bm.verts.new((-sx + 2 * sx * i / nx, -sy + 2 * sy * j / ny, top + 0.03)) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((V[j][i], V[j][i + 1], V[j + 1][i + 1], V[j + 1][i]))
            for lp in f.loops:
                co = lp.vert.co
                lp[uvl].uv = ((co.x + sx) / NET_TILE, (co.y + sy) / NET_TILE)
    # 外沿不齐：最外一圈的点随机往里收一点（破烂的边交给贴图的透明度）
    for j in range(ny + 1):
        for i in range(nx + 1):
            if i in (0, nx) or j in (0, ny):
                c = V[j][i].co
                c.x -= math.copysign(rng.uniform(0, 0.12), c.x) if i in (0, nx) else 0
                c.y -= math.copysign(rng.uniform(0, 0.12), c.y) if j in (0, ny) else 0
    me = bpy.data.meshes.new('canopy'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('canopy', me); bpy.context.scene.collection.objects.link(ob)
    # 绑点：横梁正上方、每 5 格一个
    pins = []
    for v in me.vertices:
        x, y = v.co.x, v.co.y
        i, j = round((x + sx) / (2 * sx) * nx), round((y + sy) / (2 * sy) * ny)
        on_x = abs(abs(x) - px) < NET_STEP * 0.55 and abs(y) <= py + 0.05 and j % 5 == 0
        on_y = (abs(abs(y) - py) < NET_STEP * 0.55 or abs(y) < NET_STEP * 0.55) and abs(x) <= px + 0.05 and i % 5 == 0
        if on_x or on_y:
            pins.append(v.index)
    vg = ob.vertex_groups.new(name='pin'); vg.add(pins, 1.0, 'REPLACE')
    colm = frame.modifiers.new('col', 'COLLISION')
    frame.collision.thickness_outer = 0.02
    cl = ob.modifiers.new('cloth', 'CLOTH'); s = cl.settings
    s.quality = 8; s.mass = 0.25
    s.tension_stiffness = s.compression_stiffness = 30; s.shear_stiffness = 15; s.bending_stiffness = 0.05
    s.shrink_min = -float(os.environ.get('NET_SLACK', 0.08))      # 网比跨度长一点（松着绑），横梁之间才垂得下来
    s.vertex_group_mass = 'pin'
    cl.collision_settings.distance_min = 0.015
    sc = bpy.context.scene
    frames = int(os.environ.get('NET_FRAMES', 120))
    sc.frame_start, sc.frame_end = 1, frames
    cl.point_cache.frame_start, cl.point_cache.frame_end = 1, frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier=cl.name)
    frame.modifiers.remove(colm)
    ob.vertex_groups.clear()
    dec = ob.modifiers.new('dec', 'DECIMATE'); dec.ratio = float(os.environ.get('NET_RATIO', 0.5))
    bpy.ops.object.modifier_apply(modifier=dec.name)
    for p in me.polygons:
        p.use_smooth = True
    zs = [v.co.z for v in me.vertices if abs(v.co.x) < px and abs(v.co.y) < py]
    print('PART canopy 最低处离台面', round(min(zs) - H, 2), '米', flush=True)
    mat = bpy.data.materials.new('platform_net')
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    t = N.image(os.path.join(TEXDIR, 'net.webp'))
    N.link(t.outputs['Color'], bs.inputs['Base Color'])
    N.link(N.math('ROUND', t.outputs['Alpha']), bs.inputs['Alpha'])       # 四舍五入：导出成 alphaMode MASK
    bs.inputs['Roughness'].default_value = 0.95
    mat.use_backface_culling = False
    try:
        mat.blend_method = 'CLIP'; mat.alpha_threshold = 0.5
    except Exception:
        pass
    me.materials.append(mat)
    return ob


def atlas_uv(name, fu, fv):
    """贴片图集里某一块（decal-atlas.json，像素、左上角起）的 UV：fu 左 → 右、fv 下 → 上，都是 0~1"""
    x, y, w, h = ATLAS[name]
    W_, H_ = ATLAS['size']
    return ((x + fu * w) / W_, 1 - (y + (1 - fv) * h) / H_)


def build_decals():
    """贴片（#300）：模板字贴在水泥面外 3 毫米；警示牌是挂在栏杆、立柱上的薄板（两面，背面是锈铁）；
    警戒胶带是栏杆断口两根立柱之间垂下来的一条，另一根断了耷拉着。全部用一张图集（ref/tex/decal-atlas.webp），透明的地方裁掉"""
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    up = Vector((0, 0, 1))

    def quad(pts, uvs):
        f = bm.faces.new([bm.verts.new(p) for p in pts])
        for lp, uv in zip(f.loops, uvs):
            lp[uvl].uv = uv

    def plate(name, c, right, w, back=False, off=0.003, tilt=0.0):
        x, y, iw, ih = ATLAS[name]
        h = w * ih / iw
        r = right.copy()
        u_ = up.copy()
        if tilt:
            from mathutils import Matrix
            nrm = right.cross(up)
            R = Matrix.Rotation(tilt, 3, nrm)
            r = R @ r; u_ = R @ u_
        nrm = r.cross(u_).normalized()
        cs = [c - r * w / 2 - u_ * h / 2, c + r * w / 2 - u_ * h / 2, c + r * w / 2 + u_ * h / 2, c - r * w / 2 + u_ * h / 2]
        quad([p + nrm * off for p in cs], [atlas_uv(name, 0, 0), atlas_uv(name, 1, 0), atlas_uv(name, 1, 1), atlas_uv(name, 0, 1)])
        if back:
            quad([p - nrm * off for p in reversed(cs)], [atlas_uv('back', 0, 0), atlas_uv('back', 1, 0), atlas_uv('back', 1, 1), atlas_uv('back', 0, 1)])

    def ribbon(pts, name, width, twist=0.0, u0=0.0):
        """胶带：沿中心线 pts 的一条带子，宽度方向朝上、沿长度慢慢拧 twist 弧度；u0 是从图里哪儿开始（0~1）"""
        from mathutils import Quaternion
        x, y, iw, ih = ATLAS[name]
        strip = width * iw / ih          # 图里一整条对应多少米
        s, prev, rows = 0.0, None, []
        for i, p in enumerate(pts):
            if prev is not None:
                s += (p - prev).length
            prev = p
            tg = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            wd = Quaternion(tg, twist * i / (len(pts) - 1)) @ up
            wd = (wd - tg * wd.dot(tg)).normalized()
            fu = min(1.0, u0 + s / strip)
            rows.append((p - wd * width / 2, p + wd * width / 2, fu))
        for (a0, a1, fa), (b0, b1, fb) in zip(rows, rows[1:]):
            quad([a0, b0, b1, a1], [atlas_uv(name, fa, 0), atlas_uv(name, fb, 0), atlas_uv(name, fb, 1), atlas_uv(name, fa, 1)])

    for face, name, u, z, w in STENCIL:
        c, right = face_point(face, u, z)
        plate(name, c, right, w)
    px, py = X0 - POST_IN, Y0 - POST_IN
    # 东南角网棚立柱朝东那面：电的警示牌（配电箱的线从这边上去）
    plate('plate-danger', Vector((px + BEAM / 2, -py, H + 1.45)), Vector((0, 1, 0)), 0.28)
    # 东边楼梯口北侧的栏杆上：闲人免进
    plate('plate-authorized', Vector((X0 - RAIL_IN + 0.03, OPEN + 0.42, H + 0.74)), Vector((0, 1, 0)), 0.30, back=True, off=0.002, tilt=0.04)
    # 断口：两根立柱之间拉一条胶带（垂下来、拧一点），断口下面的腰杆上挂一块 NO ENTRY；另一条断了，从右边立柱耷拉下来
    for a, b, out in TAPE:
        o = Vector((out.x, out.y, 0))
        pts = [a.lerp(b, f) + o * 0.035 - up * 0.12 * 4 * f * (1 - f) for f in [i / 14 for i in range(15)]]
        ribbon(pts, 'tape-1', 0.055, twist=0.5)
        mid = a.lerp(b, 0.42)
        plate('plate-noentry', Vector((mid.x, mid.y, H + RAIL_H * 0.5 + 0.02)) + o * 0.03 - up * 0.14, Vector((-o.y, o.x, 0)),
              0.28, back=True, off=0.002, tilt=-0.08)
        hang0 = b - up * (RAIL_H * 0.5 - 0.02) + o * 0.03
        dirn = (a - b).normalized()
        pts = [hang0 + dirn * 0.25 * f + o * 0.04 * f - up * 0.48 * f * f for f in [i / 8 for i in range(9)]]
        ribbon(pts, 'tape-2', 0.055, twist=1.4, u0=1 - 0.62 / (0.055 * ATLAS['tape-2'][2] / ATLAS['tape-2'][3]))
    me = bpy.data.meshes.new('decal'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('decal', me); bpy.context.scene.collection.objects.link(ob)
    mat = bpy.data.materials.new('platform_decal')
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    t = N.image(os.path.join(TEXDIR, 'decal-atlas.webp'), ext='EXTEND')
    N.link(t.outputs['Color'], bs.inputs['Base Color'])
    N.link(N.math('ROUND', t.outputs['Alpha']), bs.inputs['Alpha'])
    bs.inputs['Roughness'].default_value = 0.8
    mat.use_backface_culling = False
    try:
        mat.blend_method = 'CLIP'; mat.alpha_threshold = 0.5
    except Exception:
        pass
    me.materials.append(mat)
    return ob


def build_ebox():
    """配电箱（#300）：东面墙上，楼梯南边。方盒子 + 防雨檐 + 一根线管顺着墙爬上去钻进台沿下面。
    规则的形体脚本建（不用 Tripo），门板是 codex 生成的图（ref/tex/ebox.webp），侧面、线管取门板图里旧漆的一块"""
    yc, z0, w, h, dep = EBOX
    x0, x1, y0, y1, z1 = X0, X0 + dep, yc - w / 2, yc + w / 2, z0 + h
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    SIDE = ((0.06, 0.30), (0.20, 0.30), (0.20, 0.62), (0.06, 0.62))

    def quad(pts, uvs=SIDE):
        f = bm.faces.new([bm.verts.new(p) for p in pts])
        for lp, uv in zip(f.loops, uvs):
            lp[uvl].uv = uv

    def box(a0, b0, c0, a1, b1, c1, front=False):
        quad([(a1, b0, c0), (a1, b1, c0), (a1, b1, c1), (a1, b0, c1)], ((0, 0), (1, 0), (1, 1), (0, 1)) if front else SIDE)   # 朝东（门）
        quad([(a0, b0, c1), (a1, b0, c1), (a1, b1, c1), (a0, b1, c1)])   # 顶
        quad([(a0, b1, c0), (a1, b1, c0), (a1, b0, c0), (a0, b0, c0)])   # 底
        quad([(a0, b0, c0), (a1, b0, c0), (a1, b0, c1), (a0, b0, c1)])   # 南
        quad([(a0, b1, c1), (a1, b1, c1), (a1, b1, c0), (a0, b1, c0)])   # 北

    box(x0, y0, z0, x1, y1, z1, front=True)
    box(x0, y0 - 0.03, z1, x1 + 0.04, y1 + 0.03, z1 + 0.02)              # 防雨檐
    # 线管：箱顶 → 往上 → 拐进墙里（台沿下面，不压警戒漆带）
    cx, cy, r, seg = x0 + 0.07, y1 - 0.12, 0.022, 8
    path = [Vector((cx, cy, z1 + 0.02)), Vector((cx, cy, H - BAND - 0.10)), Vector((x0, cy, H - BAND - 0.10))]
    for a, b in zip(path, path[1:]):
        ax = (b - a).normalized(); u = ax.orthogonal().normalized(); v = ax.cross(u)
        ring = lambda p: [p + (u * math.cos(2 * math.pi * i / seg) + v * math.sin(2 * math.pi * i / seg)) * r for i in range(seg)]
        ra, rb = ring(a), ring(b)
        for i in range(seg):
            j = (i + 1) % seg
            quad([ra[i], ra[j], rb[j], rb[i]], ((0.12, 0.08),) * 4)
    collide(x0, y0, z0, x1 + 0.04, y1, z1 + 0.02, '配电箱', material='metalDark')
    me = bpy.data.meshes.new('ebox'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('ebox', me); bpy.context.scene.collection.objects.link(ob)
    mat = bpy.data.materials.new('platform_ebox')
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    t = N.image(os.path.join(TEXDIR, 'ebox.webp'), ext='EXTEND')
    N.link(t.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value = 0.75
    me.materials.append(mat)
    return ob


def flat(name, rgba, alpha=1.0):
    mt = bpy.data.materials.new(name); mt.use_nodes = True
    b = mt.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = rgba
    b.inputs['Roughness'].default_value = 0.85
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
    return mt


def place_cover(cover_dir):
    """预览用：按 yard.json 里台上的 ammoCrates 摆出弹药箱堆（ammo-box/ammo-box.glb，游戏里由 world.js 摆）"""
    from mathutils import Matrix
    mp = json.load(open(os.path.join(HERE, '..', '..', '..', '..', '..', 'maps', 'yard.json')))
    m1 = next(o for o in mp['layout']['objects'] if o.get('id') == 'M1')
    items = [o for o in mp['layout']['objects'] if o['type'] == 'ammoCrates' and abs(o.get('y', 0) - H) < 0.01
             and abs(o['x'] - m1['x']) < X0 and abs(o['z'] - m1['z']) < Y0]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, '..', 'ammo-box', 'ammo-box.glb'))
    piles = {o.name: o for o in bpy.data.objects if o not in before and o.type == 'MESH'}
    for o in piles.values():
        o.hide_render = True
    for o in items:
        src = piles[o['pile']]
        ob = src.copy(); bpy.context.scene.collection.objects.link(ob)
        ob.parent = None; ob.hide_render = False
        ob.matrix_world = Matrix.Translation((o['x'] - m1['x'], -(o['z'] - m1['z']), o.get('y', 0))) @ Matrix.Rotation(o.get('rot', 0), 4, 'Z')


def render_previews(outdir, objs):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = int(os.environ.get('SPP', 32))
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1200, 800
    sc.view_settings.exposure = float(os.environ.get('EXPO', -2.4))
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    sky = w.node_tree.nodes.new('ShaderNodeTexSky')
    try:
        sky.sun_elevation = math.radians(40); sky.sun_rotation = math.radians(210)
    except Exception:
        pass
    w.node_tree.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.3
    bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, 0))
    g = bpy.context.active_object
    g.data.materials.append(flat('ground', (0.12, 0.12, 0.11, 1)))
    if COLL:
        cm = flat('coll', (1, 0.1, 0.1, 1), 0.35)
        for c in COLLIDERS:
            (sx, sy, sz), (x, y, z) = c['size'], c['pos']
            bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -z, y + sy / 2))
            b = bpy.context.active_object
            b.scale = (sx, sz, sy)
            b.data.materials.append(cm if c.get('shoot', True) else flat('coll2', (0.1, 0.4, 1, 1), 0.3))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    views = {
        'ne34': ((11.0, 10.0, 4.5), (0, 0, 1.8), 30),           # 东北方远看
        'sw34': ((-10.5, -11.0, 6.5), (0, 0, 1.6), 30),          # 西南方高处
        'east': ((13.0, -1.5, 1.6), (0, 0, 2.2), 32),           # 东边地面，人眼高度，正对楼梯
        'deck': ((0.6, -0.3, H + 1.6), (0.0, 3.6, H + 0.6), 22),  # 站在台上往北看掩体
        'top': ((0.01, 0, 30), (0, 0, 0), 30),
        'south': ((1.8, -12.0, 1.7), (0, 0, 1.3), 32),          # 南面正对，人眼高度
        'gap': ((0.6, 6.6, 2.4), (-0.7, Y0, H + 0.7), 30),        # 北边栏杆断口近看
        'ebox': ((5.6, -4.6, 1.5), (X0, -2.4, 0.9), 30),          # 东面配电箱
        'under': ((1.8, -1.2, H + 1.5), (-0.5, 1.0, H + 3.1), 24),  # 站在台上往上看网
    }
    for name, (pos, tgt, lens) in views.items():
        if os.environ.get('VIEWS') and name not in os.environ['VIEWS'].split(','):
            continue
        cam.location = pos
        cam.data.lens = lens
        if name == 'top':
            cam.data.type = 'ORTHO'; cam.data.ortho_scale = 14
            hide = [o for o in bpy.data.objects if o.name.startswith('canopy')]
            for o in hide:
                o.hide_render = True
        else:
            cam.data.type = 'PERSP'
        cam.rotation_euler = (0, 0, 0) if name == 'top' else (Vector(tgt) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(outdir, name + '.png')
        bpy.ops.render.render(write_still=True)
        if name == 'top':
            for o in hide:
                o.hide_render = False


# ---------- 贴图和做旧（#283，卡车那套：程序材质烘成每个部件自己的一套 颜色 / 粗糙度 / 法线） ----------
# 有重点，不糊成一团：
#   水泥台、台阶：Poly Haven dirty_concrete 打底；棱角磕掉露出浅色的骨料；墙根返潮溅泥；竖面上有从栏杆脚流下来的锈水印；
#     台面中间被踩得发暗发亮、靠边积灰，有几块油渍；南北两面挨过枪（弹坑画进颜色贴图）。
#   栏杆：黄漆，棱上掉漆露出黑底漆和锈，立柱脚锈得最重，越往上越干净。
#   网棚钢架：深橄榄色漆，接头和棱上有锈。
#   伪装网自带贴图（extract_canopy.py 从旧平台烘的），不在这里烘。
TEX = int(os.environ.get('TEX', 2048))


def paint_decals(N, col, x, y, z, sn):
    """水泥台四面画上警戒漆带和红色手喷字（#300，codex 生成的图，ref/tex/decal/）：
    按世界坐标和面朝向直接印进颜色，烘进底座的贴图（远看够了；要近看清楚的模板字是贴片，见 build_decals）"""
    A, M, S = (lambda a, b: N.math('ADD', a, b)), (lambda a, b: N.math('MULTIPLY', a, b)), (lambda a, b: N.math('SUBTRACT', a, b))
    nx_, ny_ = sn.outputs['X'], sn.outputs['Y']
    U = {'N': S(X0, x), 'S': A(x, X0), 'E': A(y, Y0), 'W': S(Y0, y)}
    F = {'N': N.math('GREATER_THAN', ny_, 0.5), 'S': N.math('LESS_THAN', ny_, -0.5),
         'E': N.math('GREATER_THAN', nx_, 0.5), 'W': N.math('LESS_THAN', nx_, -0.5)}

    def stamp(col, face, path, u0, z0, w, h, strength=1.0):
        uv = N.n('ShaderNodeCombineXYZ')
        N.link(N.math('DIVIDE', S(U[face], u0), w), uv.inputs[0])
        N.link(N.math('DIVIDE', S(z, z0), h), uv.inputs[1])
        t = N.image(path, ext='CLIP')
        N.link(uv.outputs[0], t.inputs['Vector'])
        a = M(M(t.outputs['Alpha'], F[face]), strength)
        paint = N.mix(0.35, t.outputs['Color'], col, 'MULTIPLY')       # 漆跟着底下水泥的深浅走一点，不像贴上去的
        return N.mix(a, col, paint)

    # 台沿一圈黄黑警戒漆带（含台面板），每面两条拼起来；四条图轮着用，每面不一样
    hz = lambda i: os.path.join(TEXDIR, 'decal', f'hazard-{i}.webp')
    iw, ih = img_size(hz(1))
    L = BAND * iw / ih
    for face, (s1, s2) in (('N', (1, 2)), ('S', (3, 4)), ('E', (2, 4)), ('W', (4, 1))):
        col = stamp(col, face, hz(s1), -LIP, H - BAND, L, BAND, 0.95)
        col = stamp(col, face, hz(s2), -LIP + L - 0.03, H - BAND, L, BAND, 0.95)
    for face, name, u, zc, w in SPRAY:
        path = os.path.join(TEXDIR, 'decal', f'spray-{name}.webp')
        iw, ih = img_size(path)
        h = w * ih / iw
        col = stamp(col, face, path, u - w / 2, zc - h / 2, w, h, 0.92)
    return col


def proc_material(kind):
    mat = bpy.data.materials.new(kind + '_proc')
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    A, M, S = (lambda a, b: N.math('ADD', a, b)), (lambda a, b: N.math('MULTIPLY', a, b)), (lambda a, b: N.math('SUBTRACT', a, b))
    sat = lambda a: N.math('ADD', a, 0.0, clamp=True)
    W1, B0 = (1, 1, 1, 1), (0, 0, 0, 1)
    tc = N.n('ShaderNodeTexCoord'); obj = tc.outputs['Object']
    geo = N.n('ShaderNodeNewGeometry')
    # 高度、位置的遮罩用世界坐标（物体原点不在台子底面中心，物体坐标的 z 不是离地高度）
    sep = N.n('ShaderNodeSeparateXYZ'); N.link(geo.outputs['Position'], sep.inputs[0])
    x, y, z = sep.outputs['X'], sep.outputs['Y'], sep.outputs['Z']
    sn = N.n('ShaderNodeSeparateXYZ'); N.link(geo.outputs['Normal'], sn.inputs[0])
    nz = sn.outputs['Z']
    bev = N.n('ShaderNodeBevel', samples=8); bev.inputs['Radius'].default_value = 0.02 if kind in ('base', 'stairs') else 0.005   # 栏杆管子细，半径大了整根都算棱
    dot = N.n('ShaderNodeVectorMath', operation='DOT_PRODUCT')
    N.link(bev.outputs[0], dot.inputs[0]); N.link(geo.outputs['Normal'], dot.inputs[1])
    edge = N.bw(N.ramp(S(1.0, dot.outputs['Value']), 0.01, 0.12))
    if kind not in ('base', 'stairs'):
        # 栏杆、钢架是细管子，又做过加权法线（自定义法线），Bevel 节点量出来的"棱"会铺满整根管子；
        # 管子本来也没有锐利的棱，掉漆改成只靠噪声挑零星几块（下面 chip 里的 med）
        edge = M(N.noise(obj, 14.0, 4, 0.6), 0.35)
    fine = N.noise(obj, 26.0, 8, 0.7); med = N.noise(obj, 6.0, 5, 0.6); big = N.noise(obj, 0.9, 4, 0.5)
    white = bpy.data.images.get('white') or bpy.data.images.new('white', 4, 4)
    white.generated_color = (1, 1, 1, 1)
    ao_node = lib.image_node(N, white)
    ao = N.bw(ao_node.outputs['Color'])
    cav = N.bw(N.ramp(ao, 0.45, 0.9, W1, B0))
    if kind not in ('base', 'stairs'):
        cav = 0.0      # 细管子和网烘出来的 AO 几乎全黑（自己挡自己），不用
    top = N.bw(N.ramp(nz, 0.6, 0.95))
    side = N.bw(N.ramp(N.math('ABSOLUTE', nz), 0.2, 0.5, W1, B0))
    bump_h = None
    if kind in ('base', 'stairs'):
        conc = lib.polyhaven('dirty_concrete')
        co = N.scaled_obj(1 / 2.0)
        d = N.image(conc['diff'], co, box=True); r = N.image(conc['rough'], co, 'Non-Color', box=True)
        nimg = N.image(conc['nor'], co, 'Non-Color', box=True)
        col = N.mix(0.25, d.outputs['Color'], (0.55, 0.54, 0.51, 1))
        col = N.mix(M(big, 0.3), col, (0.40, 0.38, 0.35, 1))                                 # 大块的深浅
        low = N.bw(N.ramp(z, 0.0, 0.55, W1, B0))
        col = N.mix(sat(M(low, A(0.35, med))), col, (0.20, 0.17, 0.13, 1), 'MULTIPLY')        # 墙根返潮
        col = N.mix(M(sat(M(low, A(0.2, med))), 0.5), col, (0.33, 0.28, 0.21, 1))             # 溅泥
        streak = M(N.bw(N.ramp(N.noise(N.scaled_obj((9.0, 9.0, 0.35)), 1.0, 5, 0.6), 0.52, 0.75)), side)
        streak = M(streak, N.bw(N.ramp(z, 0.2, 1.35)))
        col = N.mix(M(streak, 0.55), col, (0.30, 0.17, 0.08, 1))                              # 栏杆脚流下来的锈水
        deck = M(top, N.math('GREATER_THAN', z, H - 0.05))
        rim = N.bw(N.ramp(N.math('MAXIMUM', N.math('ABSOLUTE', N.math('DIVIDE', x, X0)), N.math('ABSOLUTE', N.math('DIVIDE', y, Y0))), 0.7, 0.95))
        col = N.mix(M(M(deck, rim), A(0.3, med)), col, (0.50, 0.46, 0.40, 1))                # 靠边积灰
        worn = M(deck, S(1.0, rim))
        col = N.mix(M(worn, 0.35), col, (0.25, 0.24, 0.23, 1))                                # 中间踩得发暗
        oil = M(deck, N.bw(N.ramp(N.noise(obj, 1.6, 3, 0.5), 0.66, 0.70)))
        col = N.mix(M(oil, 0.75), col, (0.08, 0.075, 0.07, 1))                                # 油渍
        chip = sat(M(N.bw(N.ramp(A(M(edge, 0.7), M(S(med, 0.5), 0.8)), 0.45, 0.58)), N.bw(N.ramp(edge, 0.05, 0.3))))
        col = N.mix(chip, col, (0.66, 0.64, 0.60, 1))                                         # 棱角磕掉露出骨料
        # 四面和台面：codex 生成的整面照片级贴图（#283 负责人要更深、更旧、每面不一样）。按面朝向和世界坐标对上去：
        #   北 / 南面各一张（挨过枪），东西面共用一张（宽 4.2 米一段、镜像铺开，中间被楼梯挡着），朝上的面用台面那张
        sx_ = N.math('ABSOLUTE', sn.outputs['X']); sy_ = N.math('ABSOLUTE', sn.outputs['Y'])
        def img(name, u, v, ext='EXTEND'):
            uv = N.n('ShaderNodeCombineXYZ'); N.link(u, uv.inputs[0]); N.link(v, uv.inputs[1])
            t = N.image(os.path.join(HERE, 'ref', 'tex', name + '.webp'), ext=ext)
            N.link(uv.outputs[0], t.inputs['Vector'])
            return t.outputs['Color']
        vz = N.math('DIVIDE', z, H)
        north = img('side-north', N.math('DIVIDE', S(X0, x), W), vz, 'MIRROR')
        south = img('side-south', N.math('DIVIDE', A(x, X0), W), vz, 'MIRROR')
        east = img('side-east', A(N.math('DIVIDE', y, 4.2), 0.5), vz, 'MIRROR')
        west = img('side-east', A(N.math('DIVIDE', M(y, -1.0), 4.2), 0.5), vz, 'MIRROR')
        topi = img('deck-top', N.math('DIVIDE', A(x, X0), W), N.math('DIVIDE', A(y, Y0), D), 'MIRROR')
        ysg = N.math('GREATER_THAN', sn.outputs['Y'], 0.0); xsg = N.math('GREATER_THAN', sn.outputs['X'], 0.0)
        ns = N.mix(ysg, south, north); ew = N.mix(xsg, west, east)
        side_img = N.mix(N.math('GREATER_THAN', sx_, sy_), ns, ew)
        vert = N.math('LESS_THAN', N.math('ABSOLUTE', nz), 0.5)
        col = N.mix(vert, col, side_img)
        col = N.mix(N.math('GREATER_THAN', nz, 0.8), col, topi)
        if kind == 'base':
            col = paint_decals(N, col, x, y, z, sn)
        col = N.mix(M(cav, 0.5), col, B0, 'MULTIPLY')
        rr = N.math('MAXIMUM', N.bw(r.outputs['Color']), M(chip, 0.95))
        rr = N.mix(M(worn, 0.5), rr, (0.55, 0.55, 0.55, 1))
        rr = N.mix(oil, rr, (0.35, 0.35, 0.35, 1))
        N.link(rr, bs.inputs['Roughness'])
        nm = N.n('ShaderNodeNormalMap'); N.link(nimg.outputs['Color'], nm.inputs['Color'])
        b1 = N.n('ShaderNodeBump'); b1.inputs['Distance'].default_value = 0.006
        N.link(S(1.0, chip), b1.inputs['Height']); N.link(nm.outputs['Normal'], b1.inputs['Normal'])
        N.link(b1.outputs[0], bs.inputs['Normal'])
    elif kind in ('rails', 'frame'):
        rust = lib.polyhaven('rust_coarse_01')
        rcol = N.image(rust['diff'], N.scaled_obj(1 / 1.2), box=True).outputs['Color']
        paint = (0.44, 0.30, 0.04, 1) if kind == 'rails' else (0.08, 0.085, 0.065, 1)     # 旧黄漆，压暗（#283 负责人要整体深一点、旧一点）
        faded = (0.50, 0.40, 0.17, 1) if kind == 'rails' else (0.14, 0.14, 0.12, 1)
        col = N.mix(M(N.bw(N.ramp(big, 0.35, 0.75)), 0.6), paint, faded)                      # 晒褪色
        pref = N.image(lib.polyhaven('rusty_painted_metal')['diff'], N.scaled_obj(1 / 2.0), box=True)
        pdet = A(M(N.bw(pref.outputs['Color']), 0.7), 0.78)
        cmb = N.n('ShaderNodeCombineColor')
        for i in range(3):
            N.link(pdet, cmb.inputs[i])
        col = N.mix(1.0, col, cmb.outputs[0], 'MULTIPLY')
        foot = N.bw(N.ramp(z, H, H + 0.35, W1, B0)) if kind == 'rails' else N.bw(N.ramp(z, H + 2.4, H + 3.4))
        chip = M(N.bw(N.ramp(A(A(M(edge, 0.45), M(S(med, 0.5), 0.9)), M(foot, 0.25)), 0.52, 0.64)), N.bw(N.ramp(edge, 0.1, 0.45)))
        lo, hi = (0.64, 0.78) if kind == 'rails' else (0.72, 0.84)      # #300 负责人要栏杆加深色锈迹：锈斑铺得更开
        spot = N.bw(N.ramp(A(A(M(big, 0.45), M(foot, 0.5)), A(M(cav, 0.3), M(S(fine, 0.5), 0.5))), lo, hi))   # 锈：立柱脚最重，上面零星
        rdark = N.mix(1.0, rcol, (0.42, 0.30, 0.24, 1), 'MULTIPLY')                       # 深色的老锈（发黑的红褐）
        if kind == 'rails':
            # 断头、撞歪的立柱脚附近锈得最重、最黑（RUST_PTS，rail_run 记下的）
            near = None
            for p in RUST_PTS:
                dv = N.n('ShaderNodeVectorMath', operation='DISTANCE')
                N.link(geo.outputs['Position'], dv.inputs[0]); dv.inputs[1].default_value = tuple(p)
                r_ = N.bw(N.ramp(dv.outputs['Value'], 0.05, 0.40, W1, B0))
                near = r_ if near is None else N.math('MAXIMUM', near, r_)
            if near is not None:
                spot = N.math('MAXIMUM', spot, M(near, N.bw(N.ramp(A(M(fine, 0.6), M(med, 0.6)), 0.25, 0.55))))
                chip = N.math('MAXIMUM', chip, M(near, 0.85))
            # 竖着往下流的锈水印（立柱上最明显）
            streak = N.bw(N.ramp(N.noise(N.scaled_obj((16.0, 16.0, 0.8)), 1.0, 5, 0.6), 0.55, 0.70))
            spot = N.math('MAXIMUM', spot, M(M(streak, side), 0.75))
        chipcol = N.mix(N.bw(N.ramp(fine, 0.42, 0.6)), (0.03, 0.03, 0.028, 1), rdark)
        col = N.mix(chip, col, chipcol)
        col = N.mix(spot, col, N.mix(N.bw(N.ramp(med, 0.35, 0.65)), rdark, rcol))
        col = N.mix(M(top, 0.35), col, (0.36, 0.31, 0.24, 1))                                 # 朝上的面落灰
        col = N.mix(M(cav, 0.45), col, B0, 'MULTIPLY')
        rr = N.mix(chip, (0.55, 0.55, 0.55, 1), (0.8, 0.8, 0.8, 1))
        rr = N.mix(spot, rr, (0.93, 0.93, 0.93, 1))
        N.link(rr, bs.inputs['Roughness'])
        bump_h = A(S(1.0, chip), M(spot, N.bw(rcol)))
    if kind != 'base' and kind != 'stairs':
        b = N.n('ShaderNodeBump'); b.inputs['Distance'].default_value = 0.003
        N.link(bump_h, b.inputs['Height']); N.link(b.outputs[0], bs.inputs['Normal'])
    N.link(col, bs.inputs['Base Color'])
    return mat, ao_node


def impact_shots(rng):
    """南北两面（台子侧面）挨过枪：几串连发，[(起点, 方向, 崩口颜色)]"""
    shots = []
    for sgn in (-1, 1):
        for cx, cz, n in ((-1.6, 0.9, 6), (0.3, 1.1, 7), (1.9, 0.7, 5)):
            for _ in range(n):
                x = cx + rng.gauss(0, 0.35); zz = min(1.3, max(0.25, cz + rng.gauss(0, 0.22)))
                shots.append(((x, sgn * 10, zz), (0, -sgn, 0), (0.70, 0.68, 0.63)))
    return shots


def bake_part(ob, kind, size):
    """展 UV、烘 AO，再烘 颜色 / 粗糙度 / 法线，换上导出用的材质"""
    bpy.ops.object.select_all(action='DESELECT')
    lib.uv_unwrap(ob, margin=0.004)
    ob.select_set(False)
    mat, ao_node = proc_material(kind)
    ob.data.materials.clear(); ob.data.materials.append(mat)
    if kind in ('base', 'stairs'):
        ao_img = lib.new_image(ob.name + '_ao', size // 2, data=True)
        lib.bake(ob, mat, 'AO', ao_img, samples=24)
        ao_node.image = ao_img
    imgs = {k: lib.new_image('platform_' + ob.name + '_' + k, size, data=(k != 'diff')) for k in ('diff', 'rough', 'nor')}
    diff = lib.bake(ob, mat, 'DIFFUSE', imgs['diff'], 4)
    if kind == 'base':
        print('弹坑', lib.paint_impacts(ob, imgs['diff'], impact_shots(random.Random(283)), random.Random(284)), '个', flush=True)
    rough = lib.bake_value(ob, mat, mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].links[0].from_socket, imgs['rough']) \
        if mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].links else lib.bake(ob, mat, 'ROUGHNESS', imgs['rough'], 1)
    nor = lib.bake(ob, mat, 'NORMAL', imgs['nor'], 4)
    fin = lib.final_material('platform_' + ob.name, diff, rough, nor)
    ob.data.materials.clear(); ob.data.materials.append(fin)


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def main():
    lib.reset()
    base, stairs, rails, frame = build_base(), build_stairs(), build_rails(), build_frame()
    net = build_net(frame)
    ebox, decal = build_ebox(), build_decals()
    objs = [base, stairs, rails, frame, net, ebox, decal]
    mats = {'base': 'concrete', 'stairs': 'step', 'rails': 'rail', 'frame': 'steel', 'canopy': 'net', 'ebox': 'ebox', 'decal': 'decal'}
    own = ('canopy', 'ebox', 'decal')              # 自带贴图材质，不烘
    for o in objs:
        print('PART', o.name, tris(o), 'tris')
    if GEO:
        for o in objs:
            if o.name not in own:
                o.data.materials.append(flat(o.name, COLORS[mats[o.name]]))
    else:
        bpy.ops.mesh.primitive_plane_add(size=40)            # 烘 AO 时垫一块地面（墙根压暗），烘完删掉
        ground = bpy.context.active_object
        sizes = {'base': TEX, 'stairs': TEX // 2, 'rails': TEX // 2, 'frame': TEX // 4}
        only = os.environ.get('PARTS')            # 调材质时只烘某几个部件（逗号隔开），别的用纯色
        for o in objs:
            if o.name in own:
                continue
            if only and o.name not in only.split(','):
                o.data.materials.append(flat(o.name, COLORS[mats[o.name]]))
                continue
            bake_part(o, o.name, sizes[o.name])
        bpy.data.objects.remove(ground)
        lib.export_glb(objs, OUT)
    print('PART total', sum(tris(o) for o in objs), 'tris')
    with open(COLL_OUT, 'w') as f:
        f.write('[\n' + ',\n'.join('  ' + json.dumps(c, ensure_ascii=False) for c in COLLIDERS) + '\n]\n')
    print('WROTE', COLL_OUT, len(COLLIDERS), 'colliders')
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True)
        if COVER:
            place_cover(COVER)
        render_previews(PREVIEW, objs)


main()
