# ============================================================
# 弹药箱堆（#283）：照负责人给的参考（Hell Let Loose 战壕边上那几个深绿色、方正的小箱子），脚本建模
#   blender -b --factory-startup --python assets-src/maps/yard/props/ammo-box/build.py
#   GEO=1 只出几何；PREVIEW=目录 渲染预览图
#
# 箱子：深绿漆木箱，两种长短（长箱、短箱），深和高一样，码起来层和排都对得齐。箱体 + 挑出一点的盖板 + 两头的提手木条，外露的棱倒角。
# 贴图：codex 生成的照片级贴图（ref/gen/ 的提示词，原图在 raw/ref-gen/codex/，处理后存进 ref/tex/）拼成一张 1024 的图集：
#   长箱两种字样各一行、短箱一行，每行 侧面 / 端面 / 盖顶 三块。旧绿漆、黄色喷字、掉漆露木头、脏和灰都是图里的（代码画的太规整，#283 负责人要求用生成的图）。
#   每个箱子的深浅、AO、贴地的泥烘进顶点色（lib.shade）。
# 堆的规则（负责人定）：可以乱，但不能透。
#   乱：长短混搭、每个箱子歪几度、前后错开一点、顶层高低不齐；
#   不透：同一排箱子挨着放（按歪出去的宽度算间距，角碰角），前后两排的接缝错开，层与层压实。
#   堆完从前往后、从左往右打水平射线，凡是"这里应该有箱子挡着"的地方射线必须打中，透了就换个随机种子重堆（check_tight）。
# 堆的种类（PILES）：
#   line：2.2 × 0.76，三层，高约 1.2，地上的下蹲掩体（A1、A2）；
#   deck：4.6 × 0.76，三层 1.2，顶上不缺，中央平台台上南北两沿的下蹲掩体（负责人定台上不放沙袋，#283）。
# 看不见的面（压住的、贴着的、贴地的）打射线删掉，同沙袋墙。
# 碰撞：每个箱子一个方块（水平外框），写进节点 extras（游戏里 userData.ds.boxes：[x, 底, z, 宽, 高, 深]，游戏坐标）。
# 坐标（Blender）：x 长、y 深、z 高；原点在占地中心、底面高度 0。
# ============================================================
import bpy, bmesh, sys, os, math, json, random
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
import lib
RAWGEN = os.path.join(HERE, 'raw', 'ref-gen', 'codex')     # codex 原图（云盘）
TEXD = os.path.join(HERE, 'ref', 'tex')                     # 处理过的贴图（进 git），没有原图时用它

GEO = os.environ.get('GEO') == '1'
PREVIEW = os.environ.get('PREVIEW')
OUT = os.path.join(HERE, 'ammo-box.glb')

DEPTH, HEIGHT = 0.38, 0.40
BOXES = {'long': 0.60, 'short': 0.44}       # 长；深 DEPTH、高 HEIGHT 一样
LID = 0.05
# 图集：每种箱子一行（256 像素高），侧面 / 端面 / 盖顶从左到右排；每米 640 像素
ATLAS, PX = 2048, 1100      # 三行，每行 440 像素高
# 每种箱子：长短、侧面用哪张图（端面、盖顶共用 box-end / box-lid）
STYLES = [('long', 'box-long-a'), ('long', 'box-long-b'), ('short', 'box-short')]


def atlas_rects(si):
    """第 si 种箱子在图集里的三块（像素 x0, y0, w, h；y 从下往上）"""
    L = BOXES[STYLES[si][0]]
    y0 = si * 682
    sw, ew, h = round(L * PX), round(DEPTH * PX), round(HEIGHT * PX)
    return {'side': (0, y0, sw, h), 'end': (sw + 4, y0, ew, h), 'top': (sw + ew + 8, y0, sw, round(DEPTH * PX))}
# 名字 → (种类, 长, 随机种子)
PILES = {'line_a': ('line', 2.2, 11), 'line_b': ('line', 2.2, 23), 'deck_a': ('deck', 4.6, 5), 'deck_b': ('deck', 4.6, 41)}


def bev_box(bm, c, h, bevel=0.0):
    v = [bm.verts.new((c[0] + sx * h[0], c[1] + sy * h[1], c[2] + sz * h[2])) for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)]
    fs = [bm.faces.new([v[i] for i in q]) for q in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5))]
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list({e for f in fs for e in f.edges}), offset=bevel, offset_type='OFFSET',
                        segments=1, profile=0.5, affect='EDGES')


def box_mesh(L, si=None):
    """一个箱子的 bmesh，原点在底面中心；si 给了就按第 si 种箱子展 UV（按面朝向投到图集里的侧面 / 端面 / 盖顶）"""
    bm = bmesh.new()
    hl, hd, H = L / 2, DEPTH / 2, HEIGHT
    lid = LID
    bev_box(bm, (0, 0, (H - lid) / 2), (hl - 0.01, hd - 0.01, (H - lid) / 2), 0.012)     # 箱体
    bev_box(bm, (0, 0, H - lid / 2), (hl, hd, lid / 2), 0.01)                            # 盖板，四边挑出 1 厘米
    for s in (-1, 1):                                                                        # 两头的提手木条
        bev_box(bm, (s * (hl + 0.005), 0, H * 0.55), (0.02, hd * 0.55, 0.03), 0.006)
    if si is not None:
        R = atlas_rects(si)
        uvl = bm.loops.layers.uv.new('UVMap')
        bm.normal_update()
        cl = lambda t: min(1.0, max(0.0, t))
        for f in bm.faces:
            n = f.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            for l in f.loops:
                x, y, z = l.vert.co
                if ax == 1:      # 侧面：从外面看过去字是正的
                    key, u, v = 'side', (x + hl) / L if n.y < 0 else (hl - x) / L, z / H
                elif ax == 0:
                    key, u, v = 'end', (y + hd) / DEPTH if n.x > 0 else (hd - y) / DEPTH, z / H
                else:
                    key, u, v = 'top', (x + hl) / L, (y + hd) / DEPTH
                rx, ry, rw, rh = R[key]
                l[uvl].uv = ((rx + 2 + cl(u) * (rw - 4)) / ATLAS, (ry + 2 + cl(v) * (rh - 4)) / ATLAS)
    return bm


class Pile:
    def __init__(self, name, kind, length, seed):
        self.name, self.kind, self.length = name, kind, length
        self.rng = random.Random(seed)
        self.items = []     # (长, x, y, 底 z, 转角)
        self.base = None

    def layout(self):
        rng = self.rng
        z0 = 0.0
        layers = 3
        rows = [-DEPTH / 2, DEPTH / 2]
        span = self.length
        for layer in range(layers):
            top = layer == layers - 1
            # 顶层两头各缩一点、长短不齐；line 堆的顶层随机缺一两个（顶上高低不齐，不是缝）
            for r, ry in enumerate(rows):
                x0 = -span / 2 + rng.uniform(0.0, 0.06) + (rng.uniform(0.05, 0.35) if top and self.kind == 'line' else 0)
                x1 = span / 2 - rng.uniform(0.0, 0.06) - (rng.uniform(0.05, 0.35) if top and self.kind == 'line' else 0)
                x = x0
                skipped = 0
                while True:
                    L = BOXES['long' if rng.random() < 0.6 else 'short']
                    si = None
                    yaw = rng.uniform(-0.08, 0.08)
                    w2 = L * math.cos(yaw) + DEPTH * abs(math.sin(yaw))
                    if x + w2 > x1 + 0.08:
                        # 最后一个放不下：换短的试一次
                        L = BOXES['short']; w2 = L * math.cos(yaw) + DEPTH * abs(math.sin(yaw))
                        if x + w2 > x1 + 0.08:
                            break
                    skip = top and self.kind == 'line' and skipped < 1 and rng.random() < 0.18
                    if skip:
                        skipped += 1
                    else:
                        si = rng.choice([i for i, s in enumerate(STYLES) if BOXES[s[0]] == L])
                        self.items.append((L, x + w2 / 2, ry + rng.uniform(-0.035, 0.035),
                                           z0 + layer * HEIGHT, yaw + (math.pi if rng.random() < 0.5 else 0), si))
                    x += w2 - 0.004                # 角碰角，略压进去一点
        self.top = z0 + layers * HEIGHT

    def build(self):
        bm = bmesh.new()
        boxes = []
        tagl = None
        for bi, (L, x, y, z, yaw, si) in enumerate(self.items):
            b = box_mesh(L, si)
            m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(yaw, 4, 'Z')
            bmesh.ops.transform(b, matrix=m, verts=b.verts)
            me = bpy.data.meshes.new('t'); b.to_mesh(me); b.free()
            xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]
            boxes.append([round((min(xs) + max(xs)) / 2, 3), round(z, 3), round(-(min(ys) + max(ys)) / 2, 3),
                          round(max(xs) - min(xs), 3), HEIGHT, round(max(ys) - min(ys), 3)])
            n0 = len(bm.faces)
            bm.from_mesh(me); bpy.data.meshes.remove(me)
            tagl = bm.faces.layers.int.get('part') or bm.faces.layers.int.new('part')
            bm.faces.ensure_lookup_table()
            for f in bm.faces[n0:]:
                f[tagl] = bi
        nbox = len(bm.faces)
        bm.faces.ensure_lookup_table()
        for f in bm.faces[:nbox]:
            f.material_index = 0
        self.boxes = boxes
        return bm

    def check_tight(self, bm):
        """不能透：每个"应该有东西挡着"的点，前后、左右两个方向的水平射线都要打中"""
        bvh = BVHTree.FromBMesh(bm)
        miss = 0
        z_lo = 0.04
        for L, x, y, z, yaw, si in self.items:
            c, s = math.cos(yaw), math.sin(yaw)
            for u in (-0.4, -0.2, 0, 0.2, 0.4):
                px = x + u * L * c
                for dz in (0.06, 0.2, 0.34):
                    pz = z + dz
                    if pz < z_lo:
                        continue
                    # 从前往后（Blender -y → +y）
                    if bvh.ray_cast(Vector((px, -3, pz)), Vector((0, 1, 0)), 6)[0] is None:
                        miss += 1
        # 前后两排之间、箱子和箱子之间不能有一条直通的缝：沿 y 方向在整条堆上细扫
        x = -self.length / 2 + 0.15
        while x < self.length / 2 - 0.15:
            for pz in [z_lo + 0.02 + k * 0.05 for k in range(int((self.top - 0.1 - z_lo) / 0.05))]:
                covered = any(abs(x - it[1]) < it[0] / 2 - 0.02 and it[3] + 0.02 < pz < it[3] + HEIGHT - 0.02 for it in self.items)
                if covered and bvh.ray_cast(Vector((x, -3, pz)), Vector((0, 1, 0)), 6)[0] is None:
                    miss += 1
            x += 0.02
        return miss


def load_tex(name, w, h):
    """ref/tex/ 里处理过的 codex 贴图，缩放到 w × h，返回 numpy（y 从下往上，和 Blender 的像素一样）"""
    import numpy as np
    img = bpy.data.images.load(os.path.join(TEXD, name + '.webp'))
    img.scale(w, h)
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, :, :3]
    bpy.data.images.remove(img)
    return a


def box_atlas():
    """拼弹药箱图集（sRGB）：每种箱子一行，侧面用它自己的图，端面、盖顶共用一张。返回 bpy 图片"""
    import numpy as np
    S = ATLAS
    img = np.zeros((S, S, 3), dtype=np.float32)
    for si, (kind, side) in enumerate(STYLES):
        R = atlas_rects(si)
        for key, name in (('side', side), ('end', 'box-end'), ('top', 'box-lid')):
            x0, y0, w, h = R[key]
            img[y0:y0 + h, x0:x0 + w] = load_tex(name, w, h)
    out = bpy.data.images.new('ammo_box_atlas', S, S, alpha=False)
    px = np.ones((S, S, 4), dtype=np.float32); px[..., :3] = img
    out.pixels.foreach_set(px.ravel())
    out.filepath_raw = os.path.join(lib.OUT, 'ammo_box_atlas.png'); out.file_format = 'PNG'; out.save()
    return out


def box_material(atlas):
    mat = bpy.data.materials.new('ammo_box')
    mat.use_nodes = True
    nt = mat.node_tree
    bs = nt.nodes['Principled BSDF']
    bs.inputs['Roughness'].default_value = 0.8
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = atlas
    lib.tex_times_vcol(mat, t)
    return mat


def export(objs, path):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_extras=True,
                              export_animations=False, export_skins=False, export_yup=True,
                              export_image_format='AUTO', export_apply=True, export_vertex_color='ACTIVE')
    print('WROTE', path, os.path.getsize(path) // 1024, 'KB', flush=True)


def flat(name, rgba):
    mt = bpy.data.materials.new(name); mt.use_nodes = True
    b = mt.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = rgba; b.inputs['Roughness'].default_value = 0.85
    return mt


def make_pile(name, kind, length, seed, mats):
    for tries in range(20):
        p = Pile(name, kind, length, seed + tries * 1000)
        p.layout()
        bm = p.build()
        miss = p.check_tight(bm)
        if miss == 0:
            break
        print('透了', name, 'seed', seed + tries * 1000, '漏', miss, '处，重堆', flush=True)
        bm.free()
    else:
        raise SystemExit('堆不严实：' + name)
    before = len(bm.faces)
    lib.cull_hidden(bm)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob['ds'] = json.dumps({'boxes': p.boxes, 'top': round(p.top, 3)})
    if not GEO:
        r = random.Random(seed)
        tints = []
        for _ in p.items:            # 箱子：深浅、偶尔一个晒褪色发灰
            c = Vector((1, 1, 1)) * r.uniform(0.82, 1.08)
            if r.random() < 0.12:
                c = c.lerp(Vector((1.15, 1.12, 1.0)), 0.6)
            tints.append(c)
        lib.shade(ob, tints, ground=True, mud_h=0.25 if kind == 'line' else 0.12)
    print('PILE', name, '箱子', len(p.items), '面', before, '→ 三角形', len(me.polygons), '高 %.2f' % p.top, flush=True)
    return ob


def render_previews(outdir, piles):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = int(os.environ.get('SPP', 24))
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1200, 800
    sc.view_settings.exposure = -2.4
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    sky = w.node_tree.nodes.new('ShaderNodeTexSky')
    try:
        sky.sun_elevation = math.radians(38); sky.sun_rotation = math.radians(210)
    except Exception:
        pass
    w.node_tree.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.3
    bpy.ops.mesh.primitive_plane_add(size=80)
    bpy.context.active_object.data.materials.append(flat('ground', (0.12, 0.12, 0.11, 1)))
    place = {'line_a': (-3.0, 2.2), 'line_b': (0.0, 2.2), 'deck_a': (-2.0, -0.6), 'deck_b': (3.2, 0.4)}
    for n, o in piles.items():
        o.location = (*place[n], 0)
    # 标尺：1.1 米（蹲着的人）红、1.6 米（站着的眼睛）蓝
    for h, col, x in ((1.1, (0.8, 0.1, 0.1, 1), -4.6), (1.6, (0.1, 0.2, 0.8, 1), -4.8)):
        bpy.ops.mesh.primitive_cylinder_add(radius=0.03, depth=h, location=(x, 0.4, h / 2))
        bpy.context.active_object.data.materials.append(flat('m%s' % h, col))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    views = {'front': ((0.3, -9.0, 2.4), (0, 0.6, 0.6), 30), 'side34': ((6.5, -6.0, 2.6), (0.5, 0.6, 0.6), 30),
             'close': ((-1.0, -3.2, 1.5), (-2.0, -0.6, 0.7), 32), 'top': ((-5.5, 5.5, 4.0), (-1.0, 1.0, 0.6), 30)}
    for name, (pos, tgt, lens) in views.items():
        if os.environ.get('VIEWS') and name not in os.environ['VIEWS'].split(','):
            continue
        cam.location = pos; cam.data.lens = lens
        cam.rotation_euler = (Vector(tgt) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(outdir, name + '.png')
        bpy.ops.render.render(write_still=True)


def main():
    lib.reset()
    mats = [flat('box', (0.10, 0.14, 0.06, 1))] if GEO else [box_material(box_atlas())]
    piles = {n: make_pile(n, kind, L, seed, mats) for n, (kind, L, seed) in PILES.items()}
    t = box_mesh(BOXES['long']); print('BOX long', sum(len(f.verts) - 2 for f in t.faces), 'tris'); t.free()
    if not GEO:
        for m in mats:
            lib.tex_only(m)
    export(list(piles.values()), OUT)
    if PREVIEW:
        if not GEO:
            for m in mats:          # 预览接回乘法（看得到顶点色）
                nt = m.node_tree
                mul = next(n for n in nt.nodes if n.type == 'MIX')
                nt.links.new(mul.outputs[2], nt.nodes['Principled BSDF'].inputs['Base Color'])
        os.makedirs(PREVIEW, exist_ok=True)
        render_previews(PREVIEW, piles)


if __name__ == '__main__':
    main()
