# ============================================================
# 军用卡车：代码建形体 + Tripo 的篷布 + 有重点的做旧（#268；原来整车由 Tripo 生成，#155、#173）
#   blender -b --factory-startup --python assets-src/maps/yard/props/military-truck/build.py
#   GEO=1 只建几何不烘贴图（看形状，十几秒）；TEX=1024 烘小图（调材质）；PREVIEW=目录 另外渲染几张预览图
# 然后由 assets-src/maps/yard/props/build.sh truck 压缩到 assets/maps/yard/props/military-truck.glb。
#
# 分工（docs/art-sources.md 的"代码建模和 AI 生成怎么分"）：
#   规则的形体全部是代码：驾驶室、底盘、货斗、轮子。形体照最早那辆代码拼的平头货车（js/truck.js），
#   外露的棱都倒角（真实的钢板没有刀切的边，倒角接住一条高光），面数按"玩家贴多近"分配。
#   不规则的只有篷布：从 Tripo 底模 raw/model.glb（#173，任务号见 tripo.json）里按位置切出来，UV 重新排、贴图重新烘成自己的一张。
#   做旧有重点（和集装箱同一套办法）：旧漆打底（斑驳、晒褪色、一层薄灰），掉漆在棱上，成片的锈从棱和缝隙往外长、越靠下越多，
#   泥在轮拱和底部，竖面有雨水锈痕，朝上的面落浮土。轻重按部位给：底盘、保险杠、车尾、货斗下半截重，驾驶室上半截轻。
#   贴图按部位分块（驾驶室 / 货斗和底盘 / 轮子 / 篷布各一套），车头贴脸看也清楚。门上的白字是单独一张高清图的贴片（#301，build_number）。
#
# 坐标（Blender）：x 车宽、+y 车头（游戏里的北，-z）、z 高，原点在底面中心，单位米。
# 全长 7.0（保险杠 3.5 到车尾 -3.5）、车身宽 2.5（后视镜另算）、篷布顶 3.13。货斗地板高 1.25，和 world.js 的 truckCargo 一致。
# 游戏里模型只管显示，挡人、挡子弹的方块在 js/world.js 的 truck。
# ============================================================
import bpy, bmesh, sys, os, math, subprocess, random
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import lib

TEX = int(os.environ.get('TEX', 2048))        # 驾驶室、货斗底盘的贴图边长；轮子、篷布用一半
GEO = os.environ.get('GEO') == '1'
PREVIEW = os.environ.get('PREVIEW')
SRC = os.path.join(HERE, 'raw', 'model.glb')
OUT = os.path.join(HERE, 'military-truck.glb')

# ---------- 尺寸 ----------
F, R = 3.5, -3.5                 # 车头（保险杠前面）、车尾
CAB_Y0, CAB_Y1 = 1.30, 3.38      # 驾驶室后面、前面板
CAB_Z0, CAB_Z1 = 1.05, 2.85      # 驾驶室底、顶
CAB_W = 1.20                     # 驾驶室半宽
BED_Y0, BED_Y1 = -3.5, 1.05      # 货斗后、前
BED_W = 1.25                     # 货斗半宽（外）
FLOOR = 1.25                     # 货斗地板顶面
BOARD = 1.90                     # 栏板顶
AXLES = (2.45, -1.5, -2.7)       # 前轴、两根后轴的 y
WHEEL_R, WHEEL_Z = 0.505, 0.495  # 轮子半径、轮心高（胎压扁一点）
TARP_CUT = 1.80                  # Tripo 篷布从这个高度往上取（下摆压在栏板外面）

# ---------- 破损（#268）：这辆车左前方挨过一下 ----------
# 破损的形状不用代码画（画出来都是正圆、三角形，一眼假），用 codex 生成的破损图（ref/gen/、damage_tex.py）：
#   碎玻璃、打烂的左大灯是贴破损图集的平板（build_glass）；弹孔、弹片伤一个一个印进车身贴图（HOLES）；
#   撞弯的保险杠、耷拉的左后视镜是几何；凹坑（点 + 半径）进法线，烟熏（球心 + 半径）是一片黑。坐标都是车的 Blender 坐标
# 弹孔：(x, y, z, 哪一种, 印多大（米，一格的边长）, 转多少度)。种类是 ref/dmg/holes.png 的 3×3 格，从左到右、从上到下：
#   0 打穿的弹孔  1 擦过去的一道  2 挨着的两个孔  3 弹片撕开的口子  4 弹孔带往下流的锈（不要转）
#   5 三个没打穿的坑  6 铁皮往外翻的大洞  7 漆皮翘起来的凹陷  8 锈烂了的旧弹孔
HOLES = [(1.208, 2.05, 1.72, 0, 0.17, 40), (1.208, 2.22, 1.60, 2, 0.24, -15), (1.208, 2.48, 1.78, 4, 0.22, 0), (1.208, 2.75, 1.30, 5, 0.24, 110),
         (1.208, 1.95, 1.25, 8, 0.22, 200),
         (-1.208, 2.60, 1.65, 6, 0.30, 25), (-1.208, 2.25, 1.22, 3, 0.36, -20), (-1.208, 1.90, 1.70, 0, 0.17, 150),
         (-0.75, 3.39, 1.85, 0, 0.17, 80), (0.20, 3.385, 1.15, 5, 0.24, 0), (0.72, 3.39, 1.80, 1, 0.30, 15),
         (1.25, -0.60, 1.62, 4, 0.22, 0), (1.25, -0.95, 1.50, 0, 0.17, 250), (1.25, -1.50, 1.68, 3, 0.36, 10), (1.25, -2.60, 1.45, 8, 0.24, 60),
         (-1.25, -1.90, 1.60, 2, 0.26, 20), (-1.25, 0.50, 1.52, 6, 0.30, 190), (-1.25, -0.90, 1.45, 7, 0.34, 0),
         (0.30, -3.50, 1.55, 0, 0.17, 300), (-0.60, -3.50, 1.68, 1, 0.30, -30)]
DENTS = [(1.20, 2.90, 1.25, 0.22), (-1.20, 2.00, 1.50, 0.25), (-0.90, 3.39, 1.20, 0.28), (1.25, -2.00, 1.55, 0.30),
         (-1.25, -0.80, 1.60, 0.26), (0.90, -3.50, 1.50, 0.25), (0.90, 0.15, 0.75, 0.20)]
SCORCH = [((-1.25, 3.20, 1.30), 1.05), ((-1.05, 2.45, 0.70), 0.90)]


def srgb(h, a=1.0):
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c) + (a,)


# 每种表面：底色（线性）、(粗糙度, 会不会掉漆生锈 0~1, 沾不沾泥 0~1, 1)
MATS = {
    'paint':   (srgb('4f5a35'), (0.68, 1.0, 1.0, 1)),    # 军绿漆（旧漆发乌，不亮）
    'frame':   (srgb('1d1e1f'), (0.72, 0.85, 1.0, 1)),   # 底盘黑漆
    'rubber':  (srgb('141414'), (0.92, 0.0, 1.0, 1)),
    'wood':    (srgb('5f4e3a'), (0.90, 0.0, 0.6, 1)),    # 货斗地板
    'steel':   (srgb('6f7274'), (0.50, 0.7, 0.8, 1)),    # 没上漆的钢件：油箱、排气管口
    'black':   (srgb('08080a'), (0.60, 0.0, 0.3, 1)),    # 格栅后面
    'lens':    (srgb('d6d2bd'), (0.15, 0.0, 0.5, 1)),
    'amber':   (srgb('c4731c'), (0.25, 0.0, 0.5, 1)),
    'red':     (srgb('8c1912'), (0.25, 0.0, 0.5, 1)),
    'plate':   (srgb('cfcdc5'), (0.60, 0.6, 1.0, 1)),
}


class Part(lib.Mesh):
    """lib.Mesh 加上：斜放的方块、倒角、车削、棱柱；每个零件的底色和属性写进顶点色（只给烘焙用，导出前删掉）"""

    def __init__(self):
        super().__init__()
        bm = self.bm
        bm.loops.layers.float_color.new('base')
        bm.loops.layers.float_color.new('prop')
        bm.faces.layers.int.new('tag')
        self.mat = MATS['paint']

    def use(self, name):
        self.mat = MATS[name]
        return self

    def _paint(self):
        bm = self.bm
        lb, lp, lt = bm.loops.layers.float_color['base'], bm.loops.layers.float_color['prop'], bm.faces.layers.int['tag']
        base, prop = self.mat
        for f in bm.faces:
            if f[lt] == 0:
                f[lt] = 1
                for l in f.loops:
                    l[lb] = base
                    l[lp] = prop

    def _bevel(self, faces, bevel, seg):
        if bevel > 0:
            edges = list({e for f in faces for e in f.edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, offset_type='OFFSET', segments=seg, profile=0.5, affect='EDGES')

    def obox(self, c, ax, ay, az, bevel=0.0, seg=1):
        """任意朝向的方块：中心 c，三个半轴向量。bevel 倒角宽度（米）"""
        c, ax, ay, az = Vector(c), Vector(ax), Vector(ay), Vector(az)
        if ax.cross(ay).dot(az) < 0:
            az = -az
        bm = self.bm
        v = [bm.verts.new(c + sx * ax + sy * ay + sz * az) for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)]
        faces = [bm.faces.new([v[i] for i in q]) for q in
                 ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5))]
        self._bevel(faces, min(bevel, 0.9 * min(ax.length, ay.length, az.length)), seg)
        self._paint()

    def box(self, x0, y0, z0, x1, y1, z1, bevel=0.0, seg=1):
        self.obox(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
                  (abs(x1 - x0) / 2, 0, 0), (0, abs(y1 - y0) / 2, 0), (0, 0, abs(z1 - z0) / 2), bevel, seg)

    def cyl(self, p0, p1, r, seg=12, bevel=0.0, r1=None):
        a, b = Vector(p0), Vector(p1)
        axis = (b - a).normalized()
        u = axis.orthogonal().normalized()
        w = axis.cross(u)
        bm = self.bm
        r1 = r if r1 is None else r1
        ring0 = [bm.verts.new(a + (u * math.cos(2 * math.pi * i / seg) + w * math.sin(2 * math.pi * i / seg)) * r) for i in range(seg)]
        ring1 = [bm.verts.new(b + (u * math.cos(2 * math.pi * i / seg) + w * math.sin(2 * math.pi * i / seg)) * r1) for i in range(seg)]
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
        caps = [bm.faces.new(list(reversed(ring0))), bm.faces.new(ring1)]
        self._bevel(caps, bevel, 1)
        self._paint()

    def path(self, pts, r, seg=8):
        """沿折线的圆管（篷杆、后视镜支架）"""
        for a, b in zip(pts, pts[1:]):
            self.cyl(a, b, r, seg)

    def lathe(self, prof, center, seg=16):
        """绕过 center、沿 x 的轴车削。prof 是 [(x, 半径)...]，半径 0 的点收成一个顶点"""
        bm = self.bm
        c = Vector(center)
        rings = []
        for x, r in prof:
            if r < 1e-6:
                rings.append([bm.verts.new(c + Vector((x, 0, 0)))])
            else:
                rings.append([bm.verts.new(c + Vector((x, r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg)))) for i in range(seg)])
        for A, B in zip(rings, rings[1:]):
            for i in range(seg):
                j = (i + 1) % seg
                if len(A) == 1 and len(B) == 1:
                    continue
                if len(A) == 1:
                    bm.faces.new((A[0], B[j], B[i]))
                elif len(B) == 1:
                    bm.faces.new((A[i], A[j], B[0]))
                else:
                    bm.faces.new((A[i], A[j], B[j], B[i]))
        self._paint()

    def prism(self, prof, x0, x1, bevel=0.0, seg=1):
        """把 (y, z) 平面上的一圈轮廓沿 x 从 x0 拉到 x1（驾驶室、挡泥板）"""
        bm = self.bm
        a = [bm.verts.new((x0, y, z)) for y, z in prof]
        b = [bm.verts.new((x1, y, z)) for y, z in prof]
        n = len(prof)
        faces = [bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])) for i in range(n)]
        faces += [bm.faces.new(list(reversed(a))), bm.faces.new(b)]
        self._bevel(faces, bevel, seg)
        self._paint()

    def poly(self, pts, out):
        """单面的一片（碎玻璃、裂纹），正面朝 out"""
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        f.normal_update()
        if f.normal.dot(Vector(out)) < 0:
            f.normal_flip()
        self.sheets.add(f)
        self._paint()

    def finish(self, name, sharp_deg=50):
        ob = self.to_object(name, sharp_deg)
        # 按面积加权的法线：大平面保持平，高光只落在倒角上
        mod = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
        mod.keep_sharp = True
        mod.weight = 100
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.ops.object.modifier_apply(modifier='wn')
        return ob


# ============================================================
# 几何
# ============================================================
def build_cab():
    m = Part()
    W = CAB_W
    # 壳：侧面轮廓沿车宽拉出来，挡风玻璃往后斜，四周倒圆角
    prof = [(CAB_Y0, CAB_Z0), (CAB_Y1, CAB_Z0), (CAB_Y1 + 0.02, 1.95), (CAB_Y1 - 0.20, 2.72), (CAB_Y1 - 0.34, CAB_Z1),
            (CAB_Y0 + 0.05, CAB_Z1), (CAB_Y0, CAB_Z1 - 0.06)]
    m.use('paint').prism(prof, -W, W, bevel=0.05, seg=2)
    # 挡风玻璃所在的斜面：起点、沿斜面向上的单位向量、朝外的法线
    p0, p1 = Vector((0, CAB_Y1 + 0.02, 1.95)), Vector((0, CAB_Y1 - 0.20, 2.72))
    up = (p1 - p0).normalized()
    out = Vector((0, up.z, -up.y))
    L = (p1 - p0).length
    X = Vector((1, 0, 0))

    def on_ws(x, t, d=0.0):          # 斜面上的点：横向 x、沿斜面 t（0~L）、离面 d
        return p0 + X * x + up * t + out * d

    # 挡风玻璃的胶条框：两块玻璃中间一根立柱
    m.use('rubber')
    for x0, x1 in ((-1.04, -0.03), (0.03, 1.04)):
        cx, hw = (x0 + x1) / 2, (x1 - x0) / 2
        for t in (0.07, L - 0.07):
            m.obox(on_ws(cx, t, 0.006), X * hw, up * 0.016, out * 0.010, bevel=0.004)
        for x in (x0, x1):
            m.obox(on_ws(x, L / 2, 0.006), X * 0.016, up * (L / 2 - 0.07), out * 0.010, bevel=0.004)
    # 玻璃后面垫一层黑（玻璃碎了的地方看进去是黑的驾驶室）
    m.use('black').obox(on_ws(0, L / 2, 0.0015), X * 1.04, up * (L / 2 - 0.07), out * 0.0015)
    m.obox((-CAB_W - 0.004, 2.35, 2.30), (0.003, 0, 0), (0, 0.63, 0), (0, 0, 0.30))        # 左车窗也碎了，后面一样垫黑
    # 雨刮
    m.use('frame')
    for x, tilt in ((-0.55, 0.5), (0.5, 0.5)):
        d = (X * math.cos(tilt) + up * math.sin(tilt))
        m.obox(on_ws(x, 0.22, 0.03), d * 0.30, d.cross(out) * 0.008, out * 0.006)
        m.cyl(on_ws(x - 0.28 * math.cos(tilt), 0.10, 0.0), on_ws(x - 0.28 * math.cos(tilt), 0.10, 0.035), 0.012, 6)
    # 遮阳板
    m.use('paint')
    m.obox((0, CAB_Y1 - 0.12, 2.80), (1.12, 0, 0), Vector((0, 0.20, -0.07)), Vector((0, 0.07, 0.20)).normalized() * 0.012, bevel=0.008)
    for x in (-0.9, 0.9):
        m.obox((x, CAB_Y1 - 0.24, 2.82), (0.015, 0, 0), (0, 0.10, 0), (0, 0, 0.012))
    # 顶上三个示廓灯
    m.use('amber')
    for x in (-0.55, 0, 0.55):
        m.box(x - 0.06, CAB_Y1 - 0.62, CAB_Z1 - 0.005, x + 0.06, CAB_Y1 - 0.52, CAB_Z1 + 0.035, bevel=0.012)

    # ---- 车门：凸出一层的门板（门缝是真的台阶，不是画的）、窗框胶条、把手、合页、脚踏 ----
    for s in (-1, 1):
        x = s * W
        m.use('paint')
        m.box(min(x, x + s * 0.008), 1.60, 1.10, max(x, x + s * 0.008), 3.10, 2.72, bevel=0.006)
        # 门板下半截压一道筋
        m.box(min(x + s * 0.006, x + s * 0.016), 1.70, 1.42, max(x + s * 0.006, x + s * 0.016), 3.00, 1.50, bevel=0.008)
        m.use('black').obox((x + s * 0.0095, 2.35, 2.30), (0.001, 0, 0), (0, 0.63, 0), (0, 0, 0.30))   # 车窗后面的黑底
        m.use('rubber')   # 窗框
        wy0, wy1, wz0, wz1 = 1.72, 2.98, 2.00, 2.60
        xx = x + s * 0.012
        for z in (wz0, wz1):
            m.obox((xx, (wy0 + wy1) / 2, z), (0.010, 0, 0), (0, (wy1 - wy0) / 2 + 0.016, 0), (0, 0, 0.016), bevel=0.004)
        for y in (wy0, wy1, 2.62):
            m.obox((xx, y, (wz0 + wz1) / 2), (0.010, 0, 0), (0, 0.016, 0), (0, 0, (wz1 - wz0) / 2), bevel=0.004)
        m.use('steel')    # 把手
        m.obox((x + s * 0.022, 1.78, 1.80), (0.012, 0, 0), (0, 0.07, 0), (0, 0, 0.016), bevel=0.006)
        m.use('paint')    # 合页
        for z in (1.30, 2.45):
            m.cyl((x + s * 0.012, 3.10, z - 0.05), (x + s * 0.012, 3.10, z + 0.05), 0.016, 6)
        # 脚踏：两级，带支架
        m.use('frame')
        for z, w in ((0.50, 0.26), (0.80, 0.22)):
            m.box(min(s * 0.98, s * (0.98 + w)), 1.72, z, max(s * 0.98, s * (0.98 + w)), 2.02, z + 0.03, bevel=0.008)
        for y in (1.74, 2.00):
            m.box(min(s * 1.0, s * 1.03), y - 0.012, 0.50, max(s * 1.0, s * 1.03), y + 0.012, CAB_Z0)
        # 后视镜：从门前柱伸出去的弯管 + 镜壳
        mx, my = s * 1.43, 3.20
        m.path([(x, 3.16, 2.55), (mx, my, 2.50), (mx, my, 1.95), (x, 3.16, 1.90)], 0.011, 6)
        if s > 0:
            m.use('frame').obox((mx, my, 2.22), (0.022, 0, 0), (0, 0.10, 0), (0, 0, 0.19), bevel=0.012)
        else:               # 左后视镜被打坏了：镜壳歪着耷拉下来，镜面没了
            a = math.radians(38)
            m.use('frame').obox((mx - 0.07, my, 2.03), (0.022 * math.cos(a), 0, 0.022 * math.sin(a)), (0, 0.10, 0), (-0.19 * math.sin(a), 0, 0.19 * math.cos(a)), bevel=0.012)
        # 前轮挡泥板：轮子上方一段圆弧板
        m.use('paint')
        arc, r0, r1 = [], 0.60, 0.63
        n = 10
        for i in range(n + 1):
            a = math.radians(18 + (162 - 18) * i / n)
            arc.append((AXLES[0] + r1 * math.cos(a), WHEEL_Z + r1 * math.sin(a)))
        for i in range(n, -1, -1):
            a = math.radians(18 + (162 - 18) * i / n)
            arc.append((AXLES[0] + r0 * math.cos(a), WHEEL_Z + r0 * math.sin(a)))
        m.prism(arc, min(s * 0.84, s * 1.22), max(s * 0.84, s * 1.22))
        m.use('rubber').box(min(s * 0.86, s * 1.20), AXLES[0] - 0.60, 0.20, max(s * 0.86, s * 1.20), AXLES[0] - 0.585, 0.68)   # 挡泥皮

    # ---- 车头 ----
    yf = CAB_Y1
    # 格栅：凸出的框 + 黑底 + 横条
    m.use('paint')
    gx, gz0, gz1 = 0.52, 1.22, 1.78
    for z in (gz0, gz1):
        m.box(-gx - 0.03, yf, z - 0.03, gx + 0.03, yf + 0.035, z + 0.03, bevel=0.010)
    for x in (-gx, gx):
        m.box(x - 0.03, yf, gz0, x + 0.03, yf + 0.035, gz1, bevel=0.010)
    m.use('black').box(-gx, yf - 0.002, gz0, gx, yf + 0.006, gz1)
    m.use('paint')
    for i in range(7):
        z = gz0 + 0.07 + i * (gz1 - gz0 - 0.14) / 6
        m.box(-gx, yf + 0.004, z - 0.018, gx, yf + 0.026, z + 0.018, bevel=0.007)
    # 大灯：灯座 + 灯圈 + 灯面；旁边一个转向灯
    for s in (-1, 1):
        cx, cz = s * 0.86, 1.47
        m.use('paint').cyl((cx, yf - 0.01, cz), (cx, yf + 0.05, cz), 0.125, 16, bevel=0.012)
        if s > 0:
            m.use('steel').cyl((cx, yf + 0.05, cz), (cx, yf + 0.062, cz), 0.112, 16)
            m.use('lens').cyl((cx, yf + 0.062, cz), (cx, yf + 0.074, cz), 0.098, 16, r1=0.085)
        # 左大灯打烂了：灯座前面贴一张打烂的大灯（build_glass）
        m.use('amber').box(cx - 0.06, yf, cz + 0.20, cx + 0.06, yf + 0.03, cz + 0.27, bevel=0.010)
    # 保险杠：一根倒了圆角的钢梁，两个拖钩，车牌
    m.use('frame').box(-0.25, CAB_Y1 - 0.02, 0.62, 1.25, F, 0.90, bevel=0.022, seg=2)
    # 左边小半根撞弯了：从 x = -0.25 起折两道，越往外越往后、越往下耷，头上快顶到左前轮
    hd = (F - CAB_Y1 + 0.02) / 2
    bp_ = Vector((-0.22, (CAB_Y1 - 0.02 + F) / 2, 0.76))
    for ang, dz, ln in ((20, -0.14, 0.50), (37, -0.30, 0.50)):
        bd = Vector((-math.cos(math.radians(ang)), -math.sin(math.radians(ang)), dz)).normalized()
        bax = bd * (ln / 2 + 0.015)
        bay = Vector((bd.y, -bd.x, 0)).normalized() * hd
        m.obox(bp_ + bd * (ln / 2), bax, bay, bax.cross(bay).normalized() * 0.14, bevel=0.022, seg=2)
        bp_ = bp_ + bd * ln
    for x in (-0.62, 0.62):     # 保险杠支架接到大梁
        m.box(x - 0.05, CAB_Y1 - 0.5, 0.68, x + 0.05, CAB_Y1, 0.84)
    m.use('steel')
    for x in (-0.45, 0.45):
        m.path([(x - 0.05, F - 0.01, 0.70), (x - 0.05, F + 0.07, 0.70), (x + 0.05, F + 0.07, 0.70), (x + 0.05, F - 0.01, 0.70)], 0.014, 6)
    m.use('plate').box(-0.22, F, 0.70, 0.22, F + 0.006, 0.82, bevel=0.003)
    # 驾驶室下面：发动机舱（黑）
    m.use('frame').box(-0.80, 1.45, 0.50, 0.80, 3.30, CAB_Z0 + 0.02, bevel=0.02)
    # 排气管：驾驶室右后方竖起来
    m.use('frame').cyl((1.02, 1.18, 0.80), (1.02, 1.18, 2.95), 0.045, 10)
    m.use('steel').cyl((1.02, 1.18, 2.95), (1.02, 1.18, 3.10), 0.052, 10)
    m.use('frame')
    for z in (1.6, 2.5):
        m.box(1.0, 1.18, z - 0.015, 1.04, CAB_Y0 + 0.01, z + 0.015)
    return m.finish('cab')


def build_glass(solids):
    """玻璃、打烂的左大灯、弹孔贴片：都是平板，贴破损图集（ref/dmg/glass.webp，2048×2048），透明的地方裁掉。
    弹孔贴片贴在车身表面外 3 毫米（往 solids 里的物体打射线找表面），跟烘进车身贴图的那一层对齐：贴图那层管远看和周围的锈，贴片管近看的清晰"""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.verify()

    def rect(px, py, pw, ph, inset=3):               # 图集里的一块（像素，左上角起）→ (u0, v0, u1, v1)
        return ((px + inset) / 2048, 1 - (py + ph - inset) / 2048, (px + pw - inset) / 2048, 1 - (py + inset) / 2048)
    WS_L, WS_R, SIDE, LAMP = rect(0, 0, 768, 512), rect(0, 512, 768, 512), rect(768, 0, 1024, 512), rect(768, 512, 512, 512)
    CLEAN, MIRROR = rect(1280, 560, 768, 366), rect(1700, 600, 120, 240)

    def quad(pts, r, flip=False):                    # pts：从外面看 左下、右下、右上、左上
        u0, v0, u1, v1 = r
        if flip:
            u0, u1 = u1, u0
        f = bm.faces.new([bm.verts.new(p) for p in pts])
        for lp, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
            lp[uvl].uv = uv

    p0, p1 = Vector((0, CAB_Y1 + 0.02, 1.95)), Vector((0, CAB_Y1 - 0.20, 2.72))
    up = (p1 - p0).normalized()
    out = Vector((0, up.z, -up.y))
    L = (p1 - p0).length
    P = lambda x, t: p0 + Vector((x, 0, 0)) + up * t + out * 0.006
    t0, t1 = 0.07, L - 0.07
    # 挡风玻璃：左半边砸了个大洞（洞靠外侧），右半边一个弹孔
    quad([P(-0.03, t0), P(-1.04, t0), P(-1.04, t1), P(-0.03, t1)], WS_L, flip=True)
    quad([P(1.04, t0), P(0.03, t0), P(0.03, t1), P(1.04, t1)], WS_R)
    # 车窗：左边碎了只剩四边的碎碴，右边完整；后视镜只有右边还有镜面
    xl, xr = -CAB_W - 0.013, CAB_W + 0.012
    quad([(xl, 2.98, 2.00), (xl, 1.72, 2.00), (xl, 1.72, 2.60), (xl, 2.98, 2.60)], SIDE)
    quad([(xr, 1.72, 2.00), (xr, 2.98, 2.00), (xr, 2.98, 2.60), (xr, 1.72, 2.60)], CLEAN)
    quad([(1.455, 3.115, 2.05), (1.455, 3.285, 2.05), (1.455, 3.285, 2.39), (1.455, 3.115, 2.39)], MIRROR)
    # 左大灯：一张打烂的大灯（灯圈、碎灯面、瘪了的反光碗都在图上）
    cx, cy, cz, r, n = -0.86, CAB_Y1 + 0.053, 1.47, 0.127, 20
    u0, v0, u1, v1 = LAMP
    f = bm.faces.new([bm.verts.new((cx - math.cos(2 * math.pi * k / n) * r, cy, cz + math.sin(2 * math.pi * k / n) * r)) for k in range(n)])
    for k, lp in enumerate(f.loops):
        lp[uvl].uv = ((u0 + u1) / 2 + math.cos(2 * math.pi * k / n) * (u1 - u0) / 2, (v0 + v1) / 2 + math.sin(2 * math.pi * k / n) * (v1 - v0) / 2)
    # 弹孔贴片
    bpy.context.view_layer.update()
    for hx, hy, hz, cell, size, rot in HOLES:
        side = abs(hx) > 1.15
        nrm = Vector((math.copysign(1, hx), 0, 0)) if side else Vector((0, math.copysign(1, hy), 0))
        ax = Vector((0, 1, 0)) if side else Vector((1, 0, 0))

        def surf(a, b):                               # 这一点上车身表面沿法线方向的坐标
            best = None
            o = Vector((hx, hy, hz)) + ax * a + Vector((0, 0, b)) + nrm * 2.0
            if side: o.x = nrm.x * 3.0
            else: o.y = nrm.y * 6.0
            for ob in solids:
                ok, loc, _n, _i = ob.ray_cast(o, -nrm)
                if ok:
                    dd = loc.dot(nrm)
                    best = dd if best is None else max(best, dd)
            return best
        d0 = surf(0, 0)
        spread = [round((surf(a, b) or 0) - d0, 3) for a, b in ((-size / 5, 0), (size / 5, 0), (0, -size / 5), (0, size / 5))]
        print('HOLE', (hx, hy, hz), 'surface', round(d0, 3), 'around', spread)
        c0 = Vector((hx, hy, hz)); c0 -= nrm * c0.dot(nrm); c0 += nrm * (d0 + 0.003)
        c_, s_ = math.cos(math.radians(rot)) * size, math.sin(math.radians(rot)) * size
        pts, uvs = [], []
        for du, dv in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)):
            pts.append(c0 + ax * (c_ * du + s_ * dv) + Vector((0, 0, -s_ * du + c_ * dv)))
            uvs.append(((cell % 3 + du + 0.5) / 6, (2 - cell // 3 + dv + 0.5) / 6))
        f = bm.faces.new([bm.verts.new(p) for p in pts])
        for lp, uv in zip(f.loops, uvs):
            lp[uvl].uv = uv
    me = bpy.data.meshes.new('glass')
    bm.normal_update()
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('glass', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob



def build_body():
    m = Part()
    # ---- 底盘：两根大梁、横梁、车轴、钢板弹簧 ----
    m.use('frame')
    for x in (-0.50, 0.50):
        m.box(x - 0.05, R + 0.15, 0.62, x + 0.05, 3.25, 0.84, bevel=0.012)
    for y in (-3.2, -2.1, -0.9, 0.3, 1.4):
        m.box(-0.45, y - 0.05, 0.66, 0.45, y + 0.05, 0.80)
    for y in AXLES:
        m.cyl((-1.0, y, WHEEL_Z), (1.0, y, WHEEL_Z), 0.07, 10)
        m.lathe([(-0.18, 0.07), (-0.10, 0.19), (0.10, 0.19), (0.18, 0.07)], (0, y, WHEEL_Z), 12)   # 差速器
    for x in (-0.62, 0.62):
        m.box(x - 0.045, AXLES[2] - 0.45, 0.60, x + 0.045, AXLES[1] + 0.45, 0.66)       # 后桥钢板弹簧
        m.box(x - 0.045, AXLES[0] - 0.55, 0.58, x + 0.045, AXLES[0] + 0.55, 0.63)       # 前桥
    m.cyl((0, AXLES[1], WHEEL_Z), (0, 1.3, 0.70), 0.045, 8)                             # 传动轴
    # 油箱（左）+ 箍带，工具箱（右）
    m.use('steel').cyl((-0.92, -0.45, 0.72), (-0.92, 0.75, 0.72), 0.27, 16, bevel=0.03)
    m.use('frame')
    for y in (-0.15, 0.45):
        m.cyl((-0.92, y - 0.02, 0.72), (-0.92, y + 0.02, 0.72), 0.278, 16)
    m.cyl((-1.02, 0.55, 0.97), (-1.02, 0.55, 1.03), 0.035, 8)                           # 加油口
    m.use('paint').box(0.66, -0.40, 0.48, 1.20, 0.70, 0.98, bevel=0.018, seg=2)
    m.use('steel').box(1.20, 0.10, 0.70, 1.212, 0.20, 0.76)                             # 工具箱搭扣

    # ---- 货斗 ----
    m.use('frame')
    for x in (-0.50, 0.50):                                                             # 副梁
        m.box(x - 0.06, BED_Y0 + 0.05, 0.84, x + 0.06, BED_Y1 - 0.05, 1.03)
    n = 8
    for i in range(n):                                                                  # 地板下的横梁，两头露在外面
        y = BED_Y0 + 0.20 + i * (BED_Y1 - BED_Y0 - 0.40) / (n - 1)
        m.box(-BED_W + 0.02, y - 0.04, 1.03, BED_W - 0.02, y + 0.04, 1.13, bevel=0.008)
    m.use('wood').box(-BED_W + 0.05, BED_Y0 + 0.05, 1.13, BED_W - 0.05, BED_Y1 - 0.05, FLOOR)
    m.use('paint').box(-BED_W, BED_Y0, 1.13, BED_W, BED_Y1, 1.22, bevel=0.012)           # 地板的钢边框（比木板矮一点，木板露在上面）
    # 侧栏板：板 + 上沿包边 + 立筋 + 两道横压筋 + 下沿的绳钩
    for s in (-1, 1):
        xo, xi = s * BED_W, s * (BED_W - 0.05)
        m.use('paint')
        m.box(min(xo, xi), BED_Y0 + 0.07, FLOOR - 0.03, max(xo, xi), BED_Y1 - 0.07, BOARD, bevel=0.008)
        m.box(min(xo + s * 0.012, xi), BED_Y0 + 0.07, BOARD - 0.05, max(xo + s * 0.012, xi), BED_Y1 - 0.07, BOARD + 0.012, bevel=0.010)
        ns = 7
        ys = [BED_Y0 + 0.11 + i * (BED_Y1 - BED_Y0 - 0.22) / (ns - 1) for i in range(ns)]
        for y in ys:
            m.box(min(xo, xo + s * 0.03), y - 0.04, FLOOR - 0.05, max(xo, xo + s * 0.03), y + 0.04, BOARD - 0.05, bevel=0.010)
        for ya, yb in zip(ys, ys[1:]):
            for z in (FLOOR + 0.17, FLOOR + 0.40):
                m.box(min(xo, xo + s * 0.012), ya + 0.09, z - 0.045, max(xo, xo + s * 0.012), yb - 0.09, z + 0.045, bevel=0.010)
            m.use('steel').path([(xo + s * 0.005, (ya + yb) / 2 - 0.03, 1.16), (xo + s * 0.035, (ya + yb) / 2 - 0.03, 1.13),
                                 (xo + s * 0.035, (ya + yb) / 2 + 0.03, 1.13), (xo + s * 0.005, (ya + yb) / 2 + 0.03, 1.16)], 0.007, 5)
            m.use('paint')
    # 前挡板（护驾驶室，比栏板高）
    m.box(-BED_W, BED_Y1 - 0.06, FLOOR - 0.03, BED_W, BED_Y1, 2.05, bevel=0.008)
    for x in (-0.8, 0, 0.8):
        m.box(x - 0.04, BED_Y1, FLOOR, x + 0.04, BED_Y1 + 0.03, 2.05, bevel=0.010)
    # 后挡板：板 + 立筋 + 横压筋 + 两头的插销
    m.box(-BED_W, BED_Y0, FLOOR - 0.03, BED_W, BED_Y0 + 0.06, BOARD, bevel=0.008)
    m.box(-BED_W, BED_Y0 - 0.012, BOARD - 0.05, BED_W, BED_Y0 + 0.06, BOARD + 0.012, bevel=0.010)
    xs = [-1.17, -0.39, 0.39, 1.17]
    for x in xs:
        m.box(x - 0.04, BED_Y0 - 0.03, FLOOR - 0.05, x + 0.04, BED_Y0, BOARD - 0.05, bevel=0.010)
    for xa, xb in zip(xs, xs[1:]):
        for z in (FLOOR + 0.17, FLOOR + 0.40):
            m.box(xa + 0.09, BED_Y0 - 0.012, z - 0.045, xb - 0.09, BED_Y0, z + 0.045, bevel=0.010)
    m.use('steel')
    for s in (-1, 1):
        m.box(s * 1.19 - 0.03, BED_Y0 - 0.045, BOARD - 0.20, s * 1.19 + 0.03, BED_Y0 - 0.03, BOARD - 0.08, bevel=0.006)
        m.cyl((s * 1.19, BED_Y0 - 0.05, BOARD - 0.26), (s * 1.19, BED_Y0 - 0.05, BOARD - 0.02), 0.009, 6)
    # 篷杆：四道门形的钢管，从车尾看得见
    m.use('frame')
    for y in (BED_Y0 + 0.12, -2.0, -0.5, BED_Y1 - 0.15):
        m.path([(-1.17, y, BOARD - 0.3), (-1.17, y, 2.78), (-0.95, y, 3.00), (0.95, y, 3.00), (1.17, y, 2.78), (1.17, y, BOARD - 0.3)], 0.02, 6)
    for x in (-1.17, 1.17):
        m.path([(x, BED_Y0 + 0.12, 2.5), (x, BED_Y1 - 0.15, 2.5)], 0.014, 5)
    # ---- 车尾：尾灯、车牌、防护杠、挡泥皮 ----
    for s in (-1, 1):
        m.use('frame').box(s * 1.0 - 0.14, R + 0.01, 0.93, s * 1.0 + 0.14, R + 0.07, 1.06, bevel=0.012)
        m.use('red').box(s * 1.04 - 0.07, R - 0.004, 0.95, s * 1.04 + 0.07, R + 0.02, 1.04, bevel=0.008)
        m.use('amber').box(s * 0.92 - 0.035, R - 0.004, 0.95, s * 0.92 + 0.035, R + 0.02, 1.04, bevel=0.008)
        m.use('rubber').box(min(s * 0.60, s * 1.22), AXLES[2] - 0.66, 0.14, max(s * 0.60, s * 1.22), AXLES[2] - 0.645, 0.86)
        m.use('frame').box(s * 0.50 - 0.03, R + 0.12, 0.48, s * 0.50 + 0.03, R + 0.18, 0.64)
    m.use('frame').box(-1.15, R + 0.06, 0.42, 1.15, R + 0.16, 0.52, bevel=0.012)
    m.use('plate').box(-0.22, R + 0.05, 0.60, 0.22, R + 0.056, 0.72, bevel=0.003)
    return m.finish('body')


def build_wheel():
    """一个轮子：轴沿 x，外侧朝 +x，圆心在原点。左边的、双胎里面那个转 180°"""
    m = Part()
    m.use('frame').lathe([(-0.10, 0.0), (-0.10, 0.30), (-0.15, 0.335)], (0, 0, 0))
    m.use('rubber').lathe([(-0.15, 0.335), (-0.15, 0.43), (-0.125, 0.485), (-0.09, 0.505), (0.09, 0.505), (0.125, 0.485),
                           (0.15, 0.43), (0.15, 0.335)], (0, 0, 0))
    m.use('paint').lathe([(0.15, 0.335), (0.125, 0.30), (0.11, 0.285), (0.03, 0.26), (0.02, 0.14), (0.05, 0.12),
                          (0.075, 0.10), (0.075, 0.0)], (0, 0, 0))
    m.use('steel')
    for i in range(6):
        a = math.pi / 6 + i * math.pi / 3
        m.cyl((0.02, 0.20 * math.cos(a), 0.20 * math.sin(a)), (0.05, 0.20 * math.cos(a), 0.20 * math.sin(a)), 0.017, 6)
    return m.finish('wheel', sharp_deg=40)


WHEELS = [(1.02, AXLES[0], False), (-1.02, AXLES[0], True)]
for _y in AXLES[1:]:
    WHEELS += [(1.07, _y, False), (0.74, _y, True), (-1.07, _y, True), (-0.74, _y, False)]
# 每个轮子瘪了多少（0 = 有气，1 = 全瘪，轮辋快着地）：废弃的车不会十个胎都是满的（负责人定，#268）。
# 左前全瘪，最后一根轴右边的一对瘪了大半，其余的都亏气。顺序同 WHEELS
FLAT = [0.25, 1.0, 0.2, 0.2, 0.35, 0.35, 0.85, 0.85, 0.2, 0.2]
FLAT_DROP = 0.11                 # 全瘪时轮心下沉多少
FLAT_BULGE = 0.045               # 全瘪时胎侧在着地处往两边鼓出多少


def place_wheels(proto):
    """把做好的一个轮子复制到 10 个位置，合成一个网格（游戏里一次画完）"""
    obs = []
    for i, (x, y, flip) in enumerate(WHEELS):
        o = proto.copy()
        o.data = proto.data.copy()
        # 每个轮子转到不同角度，免得十个一模一样；直接把顶点摆到车上的位置，下面好按离地高度压瘪
        rot = Matrix.Rotation(math.pi if flip else 0, 4, 'Z') @ Matrix.Rotation((i * 2.399) % (2 * math.pi), 4, 'X')
        o.data.transform(Matrix.Translation((x, y, WHEEL_Z)) @ rot)
        o.location = (0, 0, 0)
        f = FLAT[i]
        cz = WHEEL_Z - FLAT_DROP * f
        for v in o.data.vertices:
            co = v.co
            co.z -= FLAT_DROP * f                                   # 轮心下沉
            if math.hypot(co.y - y, co.z - cz) > 0.33 and co.z < 0.16:   # 轮胎（不是轮辋）靠近地面的一段：往两边鼓
                co.x += (1 if co.x > x else -1) * FLAT_BULGE * f * (1 - max(co.z, 0) / 0.16)
            if co.z < 0.004:                                        # 压到地面以下的拍平成着地的一片
                co.z = 0.004
        bpy.context.scene.collection.objects.link(o)
        obs.append(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obs[0].name = obs[0].data.name = 'wheels'
    return obs[0]


# ============================================================
# 篷布：从 Tripo 底模里切出来
# ============================================================
def build_tarp(tex):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=SRC)
    new = [o for o in bpy.data.objects if o not in before]
    ob = next(o for o in new if o.type == 'MESH')
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    for o in new:
        if o is not ob:
            bpy.data.objects.remove(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    me = ob.data
    # 和原来整车的摆法一样：车头转到 +y，车长缩放到 7.2 米、落地（下面的切法按这个坐标量的）
    me.transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))
    lo = Vector([min(v.co[k] for v in me.vertices) for k in range(3)])
    hi = Vector([max(v.co[k] for v in me.vertices) for k in range(3)])
    s = 7.2 / (hi.y - lo.y)
    cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    for v in me.vertices:
        v.co = Vector((v.co.x - cx, v.co.y - cy, v.co.z - lo.z)) * s
    bm = bmesh.new()
    bm.from_mesh(me)
    # 下摆平着切一刀（按面取会留下锯齿），再只留货斗外面那层壳：两侧、顶、前脸、车尾卷起来的那一截；货斗里的货和栏板不要
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, TARP_CUT), plane_no=(0, 0, 1), clear_inner=True)
    kill = []
    for f in bm.faces:
        c = f.calc_center_median()
        keep = -3.7 < c.y < 0.45 and (abs(c.x) > 1.05 or c.z > 2.7 or c.y > -0.05 or (c.y < -3.2 and c.z > 2.6))
        if not keep:
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    ys = [v.co.y for v in bm.verts]
    y0, y1 = min(ys), max(ys)
    # 拉长到盖住新的货斗（前后各伸出一点）；宽和高不动
    ty0, ty1 = BED_Y0 - 0.05, BED_Y1 + 0.06
    k = (ty1 - ty0) / (y1 - y0)
    for v in bm.verts:
        v.co.y = ty0 + (v.co.y - y0) * k
    bm.to_mesh(me)
    bm.free()
    me.update()
    ob.name = me.name = 'tarp'
    print('PART tarp faces', len(me.polygons), 'stretch y %.2f' % k)
    if GEO:
        return ob
    # 贴图：原来和整车挤在一张 4K 图里，这里把篷布的 UV 岛重新排满一张图，再把颜色和法线烘过去
    src_uv = me.uv_layers[0].name
    mat = me.materials[0]
    nt = mat.node_tree
    for n in list(nt.nodes):
        if n.type == 'TEX_IMAGE' and not n.inputs['Vector'].is_linked:
            u = nt.nodes.new('ShaderNodeUVMap')
            u.uv_map = src_uv
            nt.links.new(u.outputs[0], n.inputs['Vector'])
    new_uv = me.uv_layers.new(name='bake')
    me.uv_layers.active = new_uv
    bpy.context.scene.tool_settings.use_uv_select_sync = True
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True, scale=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    diff = lib.bake(ob, mat, 'DIFFUSE', lib.new_image('truck_tarp_diff', tex), samples=1)
    nor = lib.bake(ob, mat, 'NORMAL', lib.new_image('truck_tarp_nor', tex, data=True), samples=1)
    me.uv_layers.remove(me.uv_layers[src_uv])
    fm = bpy.data.materials.new('truck_tarp')
    N = lib.Nodes(fm)
    out = N.n('ShaderNodeOutputMaterial')
    bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    bs.inputs['Roughness'].default_value = 0.93          # 帆布不反光（Tripo 给的粗糙度偏低，像塑料）
    bs.inputs['Metallic'].default_value = 0.0
    N.link(N.image(diff).outputs['Color'], bs.inputs['Base Color'])
    nm = N.n('ShaderNodeNormalMap')
    N.link(N.image(nor, colorspace='Non-Color').outputs['Color'], nm.inputs['Color'])
    N.link(nm.outputs['Normal'], bs.inputs['Normal'])
    me.materials.clear()
    me.materials.append(fm)
    return ob


# ============================================================
# 做旧材质（只用来烘焙）
# ============================================================
def build_number(cab, text='718'):
    """门上的白字（#301）：单独一张高清的字图（每米约 1,600 像素；原来烘在驾驶室 2048 的图里，每米两百多），
    贴在两扇门外面 2.5 毫米，面片照着门板抄下来（lib.conform_decal）。字高 16 厘米，中心在 y = 2.36、高 1.685。
    字的颜色在游戏里给（config.js 的 graphics.labelMaterials），图只管透明度"""
    path = os.path.join(lib.OUT, 'truck_number.png')
    alpha = os.path.join(lib.OUT, 'truck_number_alpha.png')
    dens = 1600.0
    w, h = lib.worn_text(alpha, text, round(230 * dens / 1067), 718, wear=(8, 10))
    subprocess.run(['magick', '-size', f'{w}x{h}', 'xc:white', alpha, '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', path], check=True)
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    n = 0
    for s in (-1, 1):                 # 从外面正对车门看，右手边是 s·y（车头 +y）
        pick = lambda f: f.normal.x * s > 0.8 and abs(f.calc_center_median().x) > 1.19
        n += lib.conform_decal(bm, uvl, cab, pick, (0, 2.36 - s * w / dens / 2, 1.685 - h / dens / 2), (0, s, 0), (0, 0, 1),
                               w / dens, h / dens, (s, 0, 0), 0.0025, (0, 0, 1, 1))
    me = bpy.data.meshes.new('number'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('number', me); bpy.context.scene.collection.objects.link(ob)
    me.materials.append(lib.decal_material('truck_number', path))
    print('PART number', n, 'faces', w, 'x', h, 'px')
    return ob


def proc_material(name, kind):
    """kind='body'：车身（按高度、轮拱、朝向加泥和浮土）；kind='wheel'：轮子（按半径加泥，胎面花纹）。
    返回 (材质, {'ao': 节点, 'edge': 节点, 'edge_raw': 输出})"""
    rust = lib.polyhaven('rust_coarse_01')
    mat = bpy.data.materials.new(name)
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial')
    bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    A, M, S = (lambda a, b: N.math('ADD', a, b)), (lambda a, b: N.math('MULTIPLY', a, b)), (lambda a, b: N.math('SUBTRACT', a, b))
    sat = lambda a: N.math('ADD', a, 0.0, clamp=True)
    lerp = lambda a, b, t: A(a, M(S(b, a), t))

    base = N.n('ShaderNodeAttribute', attribute_name='base').outputs['Color']
    pr = N.n('ShaderNodeSeparateXYZ')
    N.link(N.n('ShaderNodeAttribute', attribute_name='prop').outputs['Vector'], pr.inputs[0])
    p_rough, wear, muddy = pr.outputs['X'], pr.outputs['Y'], pr.outputs['Z']
    geo = N.n('ShaderNodeNewGeometry')
    tc = N.n('ShaderNodeTexCoord')
    obj = tc.outputs['Object']
    sep = N.n('ShaderNodeSeparateXYZ'); N.link(obj, sep.inputs[0])
    x, y, z = sep.outputs['X'], sep.outputs['Y'], sep.outputs['Z']
    sn = N.n('ShaderNodeSeparateXYZ'); N.link(geo.outputs['Normal'], sn.inputs[0])
    nz = sn.outputs['Z']

    white = bpy.data.images.get('white') or bpy.data.images.new('white', 4, 4)
    white.generated_color = (1, 1, 1, 1)
    ao_node = lib.image_node(N, white)
    ao = N.bw(ao_node.outputs['Color'])
    bev = N.n('ShaderNodeBevel', samples=8)
    bev.inputs['Radius'].default_value = 0.012
    dot = N.n('ShaderNodeVectorMath', operation='DOT_PRODUCT')
    N.link(bev.outputs[0], dot.inputs[0]); N.link(geo.outputs['Normal'], dot.inputs[1])
    edge_raw = N.bw(N.ramp(S(1.0, dot.outputs['Value']), 0.01, 0.12))
    edge_node = lib.image_node(N, white)
    edge = N.bw(edge_node.outputs['Color'])

    fine = N.noise(obj, 26.0, 8, 0.7)
    med = N.noise(obj, 6.0, 5, 0.6)
    big = N.noise(obj, 0.9, 4, 0.5)
    cav = N.bw(N.ramp(ao, 0.45, 0.9, (1, 1, 1, 1), (0, 0, 0, 1)))        # 缝隙、凹角

    if kind == 'body':
        low = N.bw(N.ramp(z, 0.35, 1.5, (1, 1, 1, 1), (0, 0, 0, 1)))     # 越靠下越大
        yz = N.n('ShaderNodeCombineXYZ'); N.link(y, yz.inputs[1]); N.link(z, yz.inputs[2])
        splash = None
        for ya in AXLES:                                                  # 轮拱：离轮心 0.6 ~ 1.1 米的一圈，车身外侧
            d = N.n('ShaderNodeVectorMath', operation='DISTANCE')
            N.link(yz.outputs[0], d.inputs[0]); d.inputs[1].default_value = (0, ya, WHEEL_Z)
            ring = N.bw(N.ramp(d.outputs['Value'], 0.62, 1.15, (1, 1, 1, 1), (0, 0, 0, 1)))
            splash = ring if splash is None else N.math('MAXIMUM', splash, ring)
        splash = M(splash, N.bw(N.ramp(N.math('ABSOLUTE', x), 0.55, 0.8)))
        mud = sat(M(A(M(low, 0.70), M(splash, 0.95)), A(0.55, M(med, 0.9))))
        mud = M(mud, N.bw(N.ramp(z, 0.0, 2.2, (1, 1, 1, 1), (0, 0, 0, 1))))   # 2.2 米以上没有泥
        top = N.bw(N.ramp(nz, 0.6, 0.95))
        dust = M(top, 0.42)                                               # 朝上的面落一层浮土
        film = A(0.08, M(med, 0.14))                                      # 全车一层很薄的灰
        bleach = M(top, 0.25)                                             # 朝上的面晒得更白
        rustbias = A(M(low, 0.45), M(splash, 0.25))                       # 锈往下半截、轮拱长
        side = N.bw(N.ramp(N.math('ABSOLUTE', nz), 0.2, 0.5, (1, 1, 1, 1), (0, 0, 0, 1)))
        streak = M(N.bw(N.ramp(N.noise(N.scaled_obj((7.0, 7.0, 0.3)), 1.0, 6, 0.6), 0.50, 0.74)), M(side, 0.65))   # 竖面上的雨水锈痕
        lowbias = M(low, 0.22)
        # 破损（#268）：弹孔是从破损图（ref/dmg/holes.png，3×3 九种）里一个一个印上去的，凹坑只做进法线，烟熏是一片黑
        W1, B0 = (1, 1, 1, 1), (0, 0, 0, 1)
        himg = bpy.data.images.load(os.path.join(HERE, 'ref', 'dmg', 'holes.webp'), check_existing=True)
        nx_, ny_ = N.math('ABSOLUTE', sn.outputs['X']), N.math('ABSOLUTE', sn.outputs['Y'])
        st_a = st_col = None
        for hx, hy, hz, cell, size, rot in HOLES:
            side = abs(hx) > 1.15                     # 在车身侧面：面内坐标是 (y, z)；车头、车尾是 (x, z)
            a_ = S(y, hy) if side else S(x, hx)
            b_ = S(z, hz)
            c_, s_ = math.cos(math.radians(rot)) / size, math.sin(math.radians(rot)) / size
            u = N.math('ADD', A(M(a_, c_), M(b_, -s_)), 0.5, clamp=True)
            v = N.math('ADD', A(M(a_, s_), M(b_, c_)), 0.5, clamp=True)
            uv = N.n('ShaderNodeCombineXYZ')
            N.link(M(A(u, cell % 3), 1 / 3), uv.inputs[0]); N.link(M(A(v, 2 - cell // 3), 1 / 3), uv.inputs[1])
            t = N.n('ShaderNodeTexImage', extension='EXTEND'); t.image = himg
            N.link(uv.outputs[0], t.inputs['Vector'])
            depth = N.math('ABSOLUTE', S(x, hx) if side else S(y, hy))
            gate = M(N.math('LESS_THAN', depth, 0.12), N.math('GREATER_THAN', nx_ if side else ny_, 0.7))     # 只印在这一面上，不透到对面
            al = M(t.outputs['Alpha'], gate)
            st_col = t.outputs['Color'] if st_col is None else N.mix(al, st_col, t.outputs['Color'])
            st_a = al if st_a is None else N.math('MAXIMUM', st_a, al)
        hole = st_a

        # 凹坑：位置用噪声搅一下，边缘是歪的、有褶，不是正圆
        wn = N.n('ShaderNodeTexNoise'); wn.inputs['Scale'].default_value = 4.5; wn.inputs['Detail'].default_value = 3.0
        N.link(obj, wn.inputs['Vector'])
        w1 = N.n('ShaderNodeVectorMath', operation='SUBTRACT'); N.link(wn.outputs['Color'], w1.inputs[0]); w1.inputs[1].default_value = (0.5, 0.5, 0.5)
        w2 = N.n('ShaderNodeVectorMath', operation='SCALE'); N.link(w1.outputs[0], w2.inputs[0]); w2.inputs['Scale'].default_value = 0.30
        w3 = N.n('ShaderNodeVectorMath', operation='ADD'); N.link(obj, w3.inputs[0]); N.link(w2.outputs[0], w3.inputs[1])
        wobj = w3.outputs[0]

        def nearest(points, scale=None):
            dm = None
            for i, pnt in enumerate(points):
                dn = N.n('ShaderNodeVectorMath', operation='DISTANCE')
                N.link(wobj, dn.inputs[0]); dn.inputs[1].default_value = pnt[:3]
                v = dn.outputs['Value'] if scale is None else N.math('DIVIDE', dn.outputs['Value'], scale[i])
                dm = v if dm is None else N.math('MINIMUM', dm, v)
            return dm
        dentv = N.bw(N.ramp(nearest(DENTS, [d[3] for d in DENTS]), 0.0, 1.0))
        soot = None
        for c, r in SCORCH:
            dn = N.n('ShaderNodeVectorMath', operation='DISTANCE')
            N.link(obj, dn.inputs[0]); dn.inputs[1].default_value = c
            s1 = N.bw(N.ramp(dn.outputs['Value'], r * 0.3, r, W1, B0))
            soot = s1 if soot is None else N.math('MAXIMUM', soot, s1)
        soot = sat(M(soot, A(0.3, M(big, 1.4))))
        rustbias = A(rustbias, M(S(1.0, dentv), 0.22))                    # 凹坑里漆裂了，更容易锈
    else:
        hole = st_a = st_col = dentv = soot = None
        yz = N.n('ShaderNodeCombineXYZ'); N.link(y, yz.inputs[1]); N.link(z, yz.inputs[2])
        ln = N.n('ShaderNodeVectorMath', operation='LENGTH'); N.link(yz.outputs[0], ln.inputs[0])
        r = ln.outputs['Value']
        th = N.math('DIVIDE', N.math('ARCTAN2', z, y), 2 * math.pi)
        phase = N.math('FRACT', A(A(M(th, 22.0), M(N.math('ABSOLUTE', x), 3.2)), 8.0))
        lug = N.bw(N.ramp(phase, 0.40, 0.52))                             # 人字花纹的胎块
        zone = N.bw(N.ramp(r, 0.468, 0.488))
        groove = M(zone, S(1.0, lug))
        mud = sat(A(M(N.bw(N.ramp(r, 0.34, 0.5)), A(0.35, M(med, 0.8))), M(groove, 0.8)))
        dust = M(N.bw(N.ramp(r, 0.10, 0.30, (1, 1, 1, 1), (0, 0, 0, 1))), 0.0)
        streak = None
        lowbias = 0.0
        edge = M(edge, 0.6)           # 车削出来的轮毂到处是弧面，棱边遮罩偏满，压一下，不然整个轮毂都是锈
        film = 0.12
        bleach = 0.0
        rustbias = 0.12

    mud = M(mud, muddy)
    # 掉漆：只在棱上，而且只有一部分棱（靠噪声挑），越靠下越多
    chip = M(N.bw(N.ramp(A(A(M(edge, 0.62), M(S(med, 0.5), 0.9)), lowbias), 0.46, 0.60)), wear)
    chip = M(chip, N.bw(N.ramp(edge, 0.05, 0.35)))
    # 成片的锈（学集装箱的做法，#268）：从棱、缝隙往外长，越靠下、越靠轮拱越多；车身上半截的大面只有零星几块
    acc = A(A(M(edge, 0.35), M(big, 0.60)), A(M(cav, 0.45), rustbias))
    spot = M(N.bw(N.ramp(A(acc, M(S(fine, 0.5), 0.6)), 0.60, 0.74)), wear)

    rtex = N.image(rust['diff'], N.scaled_obj(1 / 1.4), box=True)
    rcol = rtex.outputs['Color']
    fade = N.bw(N.ramp(big, 0.35, 0.7))
    col = N.mix(M(sat(A(M(fade, 0.24), bleach)), wear), base, (0.42, 0.42, 0.36, 1))      # 晒褪色：大块的深浅，朝上的面更白
    # 旧漆的斑驳：参考贴图的明暗归一到 1 附近再乘上去，只乘在漆面上
    pref = N.image(lib.polyhaven('rusty_painted_metal')['diff'], N.scaled_obj(1 / 2.0), box=True)
    pdet = A(M(N.bw(pref.outputs['Color']), 0.8), 0.74)
    cmb = N.n('ShaderNodeCombineColor')
    for i in range(3):
        N.link(pdet, cmb.inputs[i])
    col = N.mix(wear, col, cmb.outputs[0], 'MULTIPLY')
    # 门上的白字不在这里画（#301）：烘进整张图里近看是锯齿，改成贴在门板外面的贴片（build_number）
    chipcol = N.mix(N.bw(N.ramp(fine, 0.42, 0.6)), (0.035, 0.032, 0.03, 1), rcol)        # 露出的底漆 / 铁锈
    col = N.mix(chip, col, chipcol)
    col = N.mix(spot, col, rcol)
    if hole is not None:
        col = N.mix(st_a, col, st_col)
    if streak is not None:
        col = N.mix(M(streak, wear), col, (0.10, 0.075, 0.05, 1))
    mudcol = N.mix(med, (0.16, 0.125, 0.085, 1), (0.25, 0.20, 0.14, 1))
    col = N.mix(M(mud, 0.9), col, mudcol)
    col = N.mix(M(dust, muddy), col, (0.27, 0.23, 0.17, 1))
    col = N.mix(M(film, muddy), col, (0.30, 0.26, 0.20, 1))
    col = N.mix(M(cav, 0.45), col, (0.0, 0.0, 0.0, 1), 'MULTIPLY')
    if soot is not None:
        col = N.mix(M(soot, 0.93), col, (0.012, 0.011, 0.010, 1))
    N.link(col, bs.inputs['Base Color'])

    rr = lerp(p_rough, 0.82, chip)
    rr = lerp(rr, 0.93, spot)
    rr = lerp(rr, 0.96, sat(A(mud, M(dust, 2.0))))
    if soot is not None:
        rr = lerp(rr, 0.97, soot)
    if hole is not None:
        rr = lerp(rr, 0.80, st_a)
    N.link(sat(rr), bs.inputs['Roughness'])

    # 凹凸：掉漆的地方凹下去一层漆的厚度，锈起皮，泥有颗粒；漆面本身是平的
    b1 = N.n('ShaderNodeBump'); b1.inputs['Distance'].default_value = 0.0025; b1.inputs['Strength'].default_value = 1.0
    N.link(A(M(S(1.0, chip), 1.0), M(M(spot, N.bw(rcol)), 1.5)), b1.inputs['Height'])
    b2 = N.n('ShaderNodeBump'); b2.inputs['Distance'].default_value = 0.004
    N.link(M(mud, 0.8), b2.inputs['Strength']); N.link(fine, b2.inputs['Height'])
    b0 = N.n('ShaderNodeBump'); b0.inputs['Distance'].default_value = 0.012; b0.inputs['Strength'].default_value = 0.14     # 钢板上磕出来的浅坑
    N.link(N.noise(obj, 3.0, 4, 0.5), b0.inputs['Height'])
    N.link(b0.outputs[0], b2.inputs['Normal'])
    if hole is not None:
        bd_ = N.n('ShaderNodeBump'); bd_.inputs['Distance'].default_value = 0.035; bd_.inputs['Strength'].default_value = 1.0     # 大凹坑
        N.link(dentv, bd_.inputs['Height'])
        bh_ = N.n('ShaderNodeBump'); bh_.inputs['Distance'].default_value = 0.008; bh_.inputs['Strength'].default_value = 1.0     # 弹孔：翻起来的铁皮鼓出来，洞是黑的
        N.link(M(st_a, N.bw(st_col)), bh_.inputs['Height'])
        N.link(bh_.outputs[0], bd_.inputs['Normal'])
        N.link(bd_.outputs[0], b0.inputs['Normal'])
    N.link(b2.outputs[0], b1.inputs['Normal'])
    last = b1
    if kind == 'wheel':
        b3 = N.n('ShaderNodeBump'); b3.inputs['Distance'].default_value = 0.014; b3.inputs['Strength'].default_value = 1.0
        N.link(M(zone, lug), b3.inputs['Height'])
        N.link(b1.outputs[0], b3.inputs['Normal'])
        last = b3
    N.link(last.outputs[0], bs.inputs['Normal'])
    return mat, {'ao': ao_node, 'edge': edge_node, 'edge_raw': edge_raw}


def flat_material():
    mat = bpy.data.materials.new('flat')
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    N.link(N.n('ShaderNodeAttribute', attribute_name='base').outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value = 0.6
    return mat


def glass_material():
    """玻璃和打烂的大灯：直接用破损图集（ref/dmg/glass.png，damage_tex.py 出的），没有玻璃的地方按透明度裁掉"""
    mat = bpy.data.materials.new('truck_glass')
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    t = N.image(os.path.join(HERE, 'ref', 'dmg', 'glass.webp'), ext='EXTEND')
    N.link(t.outputs['Color'], bs.inputs['Base Color'])
    N.link(N.math('ROUND', t.outputs['Alpha']), bs.inputs['Alpha'])       # 四舍五入：导出成 alphaMode MASK
    bs.inputs['Roughness'].default_value = 0.5                            # 落了灰的旧玻璃、锈铁皮，都不亮
    bs.inputs['Metallic'].default_value = 0.0
    mat.use_backface_culling = False
    try:
        mat.blend_method = 'CLIP'; mat.alpha_threshold = 0.5
    except Exception:
        pass
    return mat


def bake_set(ob, kind, name, tex, hide=()):
    """展 UV、烘 AO 和棱边遮罩，再烘 颜色 / 粗糙度 / 法线，换上导出用的材质"""
    for o in hide:
        o.hide_render = True
    bpy.ops.object.select_all(action='DESELECT')     # 只展这一个：别的物体（尤其是垫的地面）也选着的话会一起排进同一张图
    lib.uv_unwrap(ob, margin=0.003)
    mat, nd = proc_material(name + '_proc', kind)
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    ao_img = lib.new_image(name + '_ao', tex // 2, data=True)
    lib.bake(ob, mat, 'AO', ao_img, samples=24)
    nd['ao'].image = ao_img
    edge_img = lib.new_image(name + '_edge', tex, data=True)
    lib.bake_value(ob, mat, nd['edge_raw'], edge_img, samples=6)
    nd['edge'].image = edge_img
    rough = lib.bake(ob, mat, 'ROUGHNESS', lib.new_image(name + '_rough', tex, data=True), samples=1)
    nor = lib.bake(ob, mat, 'NORMAL', lib.new_image(name + '_nor', tex, data=True), samples=1)
    diff = lib.bake(ob, mat, 'DIFFUSE', lib.new_image(name + '_diff', tex), samples=1)
    ob.data.materials.clear()
    ob.data.materials.append(lib.final_material(name, diff, rough, nor))
    for o in hide:
        o.hide_render = False


def strip_attrs(ob):
    """烘焙用的顶点色不能导出：glTF 的 COLOR_0 在 three.js 里会乘到贴图上"""
    for n in ('base', 'prop', 'tag'):
        a = ob.data.attributes.get(n)
        if a:
            ob.data.attributes.remove(a)


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def render_previews(outdir):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = int(os.environ.get('SPP', 48))
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1200, 800
    sc.view_settings.exposure = float(os.environ.get('EXPO', -2.6))
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    sky = w.node_tree.nodes.new('ShaderNodeTexSky')
    try:
        sky.sun_elevation = math.radians(38); sky.sun_rotation = math.radians(140)
    except Exception:
        pass
    w.node_tree.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.25
    bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, 0))
    g = bpy.context.active_object
    gm = bpy.data.materials.new('ground'); gm.use_nodes = True
    gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.10, 0.10, 0.10, 1)
    gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
    g.data.materials.append(gm)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    views = {
        'front34': ((5.2, 8.0, 2.4), (0, 0.6, 1.5), 35),
        'rear34': ((-5.5, -8.0, 3.0), (0, -0.8, 1.6), 35),
        'side': ((10.5, 0.0, 1.9), (0, 0, 1.5), 40),
        'bumper': ((1.5, 4.9, 1.45), (0.35, 3.3, 1.0), 24),
        'door': ((3.2, 3.6, 1.9), (1.2, 2.2, 1.6), 30),
        'damage': ((-4.0, 6.6, 2.5), (-0.5, 3.0, 1.75), 38),      # 左前方：碎玻璃、打烂的大灯、撞弯的保险杠、烟熏
        'boards': ((4.6, -2.2, 1.9), (1.25, -1.2, 1.5), 35),       # 右侧栏板：弹孔和凹坑
    }
    for name, (pos, tgt, lens) in views.items():
        if os.environ.get('VIEWS') and name not in os.environ['VIEWS'].split(','):
            continue
        cam.location = pos
        cam.data.lens = lens
        cam.rotation_euler = (Vector(tgt) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(outdir, name + '.png')
        bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(g)


def main():
    lib.reset()
    cab, body, wheel = build_cab(), build_body(), build_wheel()
    glass = build_glass([cab, body])
    glass.data.materials.append(glass_material())
    wheel.location = (20, 0, WHEEL_Z)        # 烘焙时挪到一边，不和车身互相遮挡
    tarp = build_tarp(TEX // 2)
    if GEO:
        fm = flat_material()
        for o in (cab, body, wheel):
            o.data.materials.append(fm)
        wheel.location = (0, 0, 0)
        wheels = place_wheels(wheel)
        bpy.data.objects.remove(wheel)
    else:
        bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
        ground = bpy.context.active_object
        # 烘车身的 AO 时轮子要在场（轮拱里是暗的）
        fm = flat_material()
        wheel.data.materials.append(fm)
        tmp = place_wheels(wheel)
        bake_set(cab, 'body', 'truck_cab', TEX)
        bake_set(body, 'body', 'truck_body', TEX)
        bpy.data.objects.remove(tmp)
        wheel.data.materials.clear()
        bake_set(wheel, 'wheel', 'truck_wheel', TEX // 2, hide=(cab, body, glass, tarp, ground))
        bpy.data.objects.remove(ground)
        wheel.location = (0, 0, 0)
        wheels = place_wheels(wheel)
        bpy.data.objects.remove(wheel)
    objs = [cab, body, wheels, glass, tarp] + ([] if GEO else [build_number(cab)])
    for o in objs:
        print('PART', o.name, tris(o), 'tris')
    print('PART total', sum(tris(o) for o in objs), 'tris')
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True)
        render_previews(PREVIEW)
    if not GEO:
        for o in (cab, body, wheels, glass):
            strip_attrs(o)
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_animations=False,
                                  export_skins=False, export_yup=True, export_image_format='AUTO', export_apply=True)
        print('WROTE', OUT, os.path.getsize(OUT) // 1024, 'KB')


main()
