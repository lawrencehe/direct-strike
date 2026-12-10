# ============================================================
# 中央战术平台：脚本建模（#283，照卡车 #268 的做法：规则的形体全用代码，外露的棱倒角）
#   blender -b --factory-startup --python assets-src/maps/yard/props/central-platform/build.py
#   GEO=1      只出几何（白模，各部件一种纯色），不烘贴图
#   PREVIEW=目录  渲染预览图；COVER=目录  预览时摆上台上的沙袋墙、弹药箱（decode-props 还原的 glb 所在目录）
#   COLL=1     预览时叠上碰撞方块（半透明红）
#
# 坐标（Blender）：x 朝东、y 朝北、z 朝上；原点在台子底面中心。导出 glTF 后游戏里 x 不变、z = -y（南为 +z）。
# 平台本体只有：水泥台、东西两道楼梯、栏杆、网棚（立柱、横梁、伪装网）。伪装网不是代码建的，是旧平台 Tripo 的那张（load_canopy、extract_canopy.py）。
# 水泥四面和台面的颜色是 codex 生成的整面贴图（ref/gen/、ref/tex/），见下面"贴图和做旧"。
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
CANOPY_SAG = 0.6         # 旧 Tripo 网从四角到中间最低处垂下多少（#283；0.85 像吊床）

X0, Y0 = W / 2, D / 2
OPEN = STAIR_W / 2 + CHEEK          # 楼梯口半宽（含挡墙），栏杆在这里断开
RUN = STEPS * TREAD                 # 楼梯往外伸出多远

COLORS = {'concrete': (0.62, 0.61, 0.58, 1), 'step': (0.50, 0.50, 0.48, 1), 'rail': (0.85, 0.66, 0.10, 1),
          'steel': (0.22, 0.23, 0.24, 1), 'net': (0.30, 0.36, 0.20, 1)}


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


def rail_run(m, a, b, top=RAIL_H, z=H, posts=True):
    """一段栏杆：a、b 是台面上的两点（x, y），立柱间距不超过 1.5 米，扶手、腰杆、踢脚板"""
    a, b = Vector((a[0], a[1], z)), Vector((b[0], b[1], z))
    L = (b - a).length
    n = max(1, math.ceil(L / 1.5))
    if posts:
        for k in range(n + 1):
            p = a.lerp(b, k / n)
            m.tube(p, p + Vector((0, 0, top)), 0.03, 10)
            m.bbox(p.x - 0.07, p.y - 0.07, z, p.x + 0.07, p.y + 0.07, z + 0.012)     # 底座
    m.tube(a + Vector((0, 0, top)), b + Vector((0, 0, top)), 0.025, 10)
    m.tube(a + Vector((0, 0, top * 0.5)), b + Vector((0, 0, top * 0.5)), 0.018, 8)
    d = (b - a).normalized(); nrm = Vector((-d.y, d.x, 0)) * 0.004
    p0, p1 = a - nrm, b + nrm
    m.bbox(min(p0.x, p1.x), min(p0.y, p1.y), z + 0.012, max(p0.x, p1.x), max(p0.y, p1.y), z + 0.11)


def build_rails():
    """台边一圈栏杆（东西两个楼梯口断开）+ 楼梯两边的斜扶手"""
    m = Part()
    xr, yr = X0 - RAIL_IN, Y0 - RAIL_IN
    runs = [((-xr, yr), (xr, yr)), ((-xr, -yr), (xr, -yr)),
            ((xr, yr), (xr, OPEN)), ((xr, -OPEN), (xr, -yr)),
            ((-xr, yr), (-xr, OPEN)), ((-xr, -OPEN), (-xr, -yr))]
    for a, b in runs:
        rail_run(m, a, b)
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
    """网棚的架子：四角立柱（带底板）、四周横梁。网是旧平台 Tripo 的那张（load_canopy），中间往下垂，没有屋脊（#283）"""
    m = Part()
    px, py = X0 - POST_IN, Y0 - POST_IN
    top = H + CANOPY
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * px, sy * py
            m.tube((x, y, H), (x, y, top), 0.065, 12)
            m.bbox(x - 0.16, y - 0.16, H, x + 0.16, y + 0.16, H + 0.02, bevel=0.005)
            collide(x - 0.08, y - 0.08, H, x + 0.08, y + 0.08, top, None if (sx, sy) != (-1, -1) else '网棚立柱（挡人挡子弹，#74）',
                    material='metalDark')
    # 四周横梁
    for sy in (-1, 1):
        m.tube((-px, sy * py, top), (px, sy * py, top), 0.05, 10)
    for sx in (-1, 1):
        m.tube((sx * px, -py, top), (sx * px, py, top), 0.05, 10)
    return m.finish('frame')


def load_canopy():
    """伪装网：旧平台（Tripo 生成，#72）的那张网（extract_canopy.py 取出来的 ref/canopy-tripo.glb，带自己的贴图），
    负责人觉得它破洞多、形状不规则，比代码建的网好（#283）。网的四角搭在立柱顶上，按新架子拉伸；中间往下垂，最低处离台面 2.5 米以上"""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'ref', 'canopy-tripo.glb'))
    ob = next(o for o in bpy.data.objects if o not in before and o.type == 'MESH')
    me = ob.data
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; zs = [v.co.z for v in me.vertices]
    hx, hy = (max(xs) - min(xs)) / 2, (max(ys) - min(ys)) / 2
    px, py = X0 - POST_IN + 0.15, Y0 - POST_IN + 0.15      # 网的四角盖过立柱一点
    sz = CANOPY_SAG / (max(zs) - min(zs))
    top = H + CANOPY + 0.07                                # 网顶压在横梁上
    for v in me.vertices:
        v.co.x *= px / hx; v.co.y *= py / hy; v.co.z = top + v.co.z * sz
    ob.matrix_world = ob.matrix_world.Identity(4)
    ob.parent = None
    ob.name = 'canopy'
    me.name = 'canopy'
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
        spot = N.bw(N.ramp(A(A(M(big, 0.45), M(foot, 0.5)), A(M(cav, 0.3), M(S(fine, 0.5), 0.5))), 0.72, 0.84))   # 锈：立柱脚最重，上面零星
        chipcol = N.mix(N.bw(N.ramp(fine, 0.42, 0.6)), (0.03, 0.03, 0.028, 1), rcol)
        col = N.mix(chip, col, chipcol)
        col = N.mix(spot, col, rcol)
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
    base, stairs, rails, frame, net = build_base(), build_stairs(), build_rails(), build_frame(), load_canopy()
    objs = [base, stairs, rails, frame, net]
    mats = {'base': 'concrete', 'stairs': 'step', 'rails': 'rail', 'frame': 'steel', 'canopy': 'net'}
    for o in objs:
        print('PART', o.name, tris(o), 'tris')
    if GEO:
        for o in objs:
            o.data.materials.append(flat(o.name, COLORS[mats[o.name]]))
    else:
        bpy.ops.mesh.primitive_plane_add(size=40)            # 烘 AO 时垫一块地面（墙根压暗），烘完删掉
        ground = bpy.context.active_object
        sizes = {'base': TEX, 'stairs': TEX // 2, 'rails': TEX // 2, 'frame': TEX // 4}
        only = os.environ.get('PARTS')            # 调材质时只烘某几个部件（逗号隔开），别的用纯色
        for o in objs:
            if o.name == 'canopy':
                continue                          # 网自带烘好的贴图（extract_canopy.py）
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
