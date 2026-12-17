# ============================================================
# yard 地图道具（集装箱、隔离墩、沙袋墙）建模脚本共用的工具（#50）
#
# 每个道具的脚本（container.py 等）用 Blender 无头模式跑：
#   blender -b --factory-startup --python assets-src/maps/yard/props/container.py
# 流程都一样：bmesh 建几何 → 展 UV → 节点材质（Poly Haven 的 CC0 贴图 + 程序生成的锈、污渍、磨损）
# → Cycles 烘焙成 颜色 / 粗糙度 / 法线 三张贴图 → 导出 glb（贴图嵌在里面）→ tools/glb.mjs 压缩进 assets/。
# 一次跑完整个流程用 build.sh。
# ============================================================
import bpy, bmesh, math, os, subprocess, json
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
DL = os.path.abspath(os.path.join(HERE, '../raw'))           # 原始下载（Poly Haven），不进 git，在云盘
OUT = os.path.join(ROOT, 'tools/out/props')                  # 中间产物（烘焙图、未压缩的 glb）
os.makedirs(DL, exist_ok=True)
os.makedirs(OUT, exist_ok=True)


# ---------- 素材 ----------
def polyhaven(pid, res='2k'):
    """下载 Poly Haven 材质（CC0），返回 {'diff','nor','rough'} 本地路径。下载过的不重复下载。"""
    want = {'Diffuse': 'diff', 'nor_gl': 'nor', 'Rough': 'rough'}
    paths = {s: os.path.join(DL, f'{pid}_{s}_{res}.jpg') for s in want.values()}
    if all(os.path.exists(p) for p in paths.values()):
        return paths
    # 用 curl：Python 默认的 User-Agent 会被 Poly Haven 拒绝（403）
    files = json.loads(subprocess.run(['curl', '-sSf', f'https://api.polyhaven.com/files/{pid}'],
                                      check=True, capture_output=True).stdout)
    for ph, s in want.items():
        if not os.path.exists(paths[s]):
            print('下载', pid, s)
            subprocess.run(['curl', '-sSfL', '-o', paths[s], files[ph][res]['jpg']['url']], check=True)
    return paths


# ---------- 场景 ----------
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.render.bake.margin = 8
    return sc


class Mesh:
    """用 bmesh 往一个网格里加零件，最后生成一个物体。单位米，Blender 坐标：x 长、y 宽、z 高。"""

    def __init__(self):
        self.bm = bmesh.new()
        self.sheets = set()     # 单面板的面，不参与自动翻法线

    def box(self, x0, y0, z0, x1, y1, z1, skip=()):
        """轴对齐的方块。skip 里写不要的面：'-x' '+x' '-y' '+y' '-z' '+z'（贴着别的零件、看不见的面）"""
        bm = self.bm
        v = [bm.verts.new((x, y, z)) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
        faces = {
            '-z': (0, 2, 3, 1), '+z': (4, 5, 7, 6), '-y': (0, 1, 5, 4),
            '+y': (2, 6, 7, 3), '-x': (0, 4, 6, 2), '+x': (1, 3, 7, 5),
        }
        for k, idx in faces.items():
            if k not in skip:
                bm.faces.new([v[i] for i in idx])

    def cylinder(self, p0, p1, r, seg=8, caps=True):
        """两点之间的圆柱（锁杆、把手）"""
        a, b = Vector(p0), Vector(p1)
        axis = (b - a).normalized()
        u = axis.orthogonal().normalized()
        w = axis.cross(u)
        bm = self.bm
        ring0, ring1 = [], []
        for i in range(seg):
            t = 2 * math.pi * i / seg
            off = (u * math.cos(t) + w * math.sin(t)) * r
            ring0.append(bm.verts.new(a + off))
            ring1.append(bm.verts.new(b + off))
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
        if caps:
            bm.faces.new(list(reversed(ring0)))
            bm.faces.new(ring1)

    def sheet(self, pts, a0, a1, axis, outward):
        """把一条折线（瓦楞的截面）沿 axis 方向从 a0 拉到 a1，成一片单面的板，正面朝 outward（如 (0, 1, 0)）。
        pts 是 [(p, q)...]：截面所在平面的两个坐标；axis='z' 时 (p,q)=(x,y)，axis='y' 时 (x,z)，axis='x' 时 (y,z)。
        单面的板没法自动判断朝向（recalc 只对封闭的零件可靠），所以按 outward 定。"""
        bm = self.bm
        out = Vector(outward)

        def P(p, q, a):
            return {'z': (p, q, a), 'y': (p, a, q), 'x': (a, p, q)}[axis]
        row0 = [bm.verts.new(P(p, q, a0)) for p, q in pts]
        row1 = [bm.verts.new(P(p, q, a1)) for p, q in pts]
        for i in range(len(pts) - 1):
            f = bm.faces.new((row0[i], row0[i + 1], row1[i + 1], row1[i]))
            f.normal_update()
            if f.normal.dot(out) < 0:
                f.normal_flip()
            self.sheets.add(f)

    def to_object(self, name, sharp_deg=35):
        bm = self.bm
        bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f not in self.sheets])
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        # 平滑着色 + 按角度标硬边（导出 glb 时分开法线）
        lim = math.radians(sharp_deg)
        bm2 = bmesh.new(); bm2.from_mesh(me)
        for e in bm2.edges:
            e.smooth = not (len(e.link_faces) != 2 or e.calc_face_angle(0) > lim)
        for f in bm2.faces:
            f.smooth = True
        bm2.to_mesh(me); bm2.free()
        return ob


def corrugation(length, pitch, depth, flat_out, flat_in, start=0.0):
    """梯形瓦楞的截面折线：沿长度方向 p 从 start 到 start+length，q 是向内的深度（0 = 外表面，depth = 凹进去）"""
    slope = (pitch - flat_out - flat_in) / 2
    pts, p = [(start, 0.0)], start
    seq = [(flat_out, 0.0), (slope, depth), (flat_in, depth), (slope, 0.0)]
    end = start + length
    while p < end - 1e-6:
        for d, q in seq:
            np_ = min(p + d, end)
            if np_ - p > 1e-6:
                # 截断在半截斜坡上时按比例插值深度
                q0 = pts[-1][1]
                frac = (np_ - p) / d
                pts.append((np_, q0 + (q - q0) * frac))
            p = np_
            if p >= end - 1e-6:
                break
    return pts


def uv_unwrap(ob, margin=0.004):
    """智能投影展 UV，并按面积打包（所有岛同一个像素密度）"""
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin, area_weight=0.0,
                             scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=margin, rotate=True, scale=True)
    bpy.ops.object.mode_set(mode='OBJECT')


# ---------- 节点 ----------
class Nodes:
    """少写点节点连线的样板代码"""

    def __init__(self, mat):
        mat.use_nodes = True
        self.nt = mat.node_tree
        self.nt.nodes.clear()

    def n(self, kind, **props):
        node = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(node, k, v)
        return node

    def link(self, a, b):
        self.nt.links.new(a, b)

    def math(self, op, a, b=None, clamp=False):
        m = self.n('ShaderNodeMath', operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                m.inputs[i].default_value = v
            else:
                self.link(v, m.inputs[i])
        return m.outputs[0]

    def mix(self, fac, a, b, blend='MIX'):
        """颜色混合：fac 为 0 取 a，为 1 取 b"""
        m = self.n('ShaderNodeMix', data_type='RGBA', blend_type=blend)
        for sock, v in ((m.inputs['Factor'], fac), (m.inputs[6], a), (m.inputs[7], b)):
            if isinstance(v, (int, float)):
                sock.default_value = v
            elif isinstance(v, tuple):
                sock.default_value = v
            else:
                self.link(v, sock)
        return m.outputs[2]

    def image(self, path, coords=None, colorspace='sRGB', box=False, ext='REPEAT'):
        """贴图节点。box=True 时按物体坐标做盒式投影（不依赖 UV，贴图按真实米数铺）"""
        t = self.n('ShaderNodeTexImage', extension=ext)
        t.image = bpy.data.images.load(path, check_existing=True)
        t.image.colorspace_settings.name = colorspace
        if box:
            t.projection = 'BOX'
            t.projection_blend = 0.25
        if coords is not None:
            self.link(coords, t.inputs['Vector'])
        return t

    def scaled_obj(self, scale):
        """物体坐标乘一个缩放（一张贴图覆盖 1/scale 米）"""
        tc = self.n('ShaderNodeTexCoord')
        mp = self.n('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (scale, scale, scale) if isinstance(scale, (int, float)) else scale
        self.link(tc.outputs['Object'], mp.inputs['Vector'])
        return mp.outputs[0]

    def noise(self, coords, scale, detail=4.0, rough=0.6):
        nz = self.n('ShaderNodeTexNoise')
        nz.inputs['Scale'].default_value = scale
        nz.inputs['Detail'].default_value = detail
        nz.inputs['Roughness'].default_value = rough
        if coords is not None:
            self.link(coords, nz.inputs['Vector'])
        return nz.outputs['Fac']

    def ramp(self, inp, a, b, ca=(0, 0, 0, 1), cb=(1, 1, 1, 1)):
        """把 inp 在 [a, b] 之间映射到 0..1（线性）"""
        r = self.n('ShaderNodeValToRGB')
        r.color_ramp.elements[0].position = a
        r.color_ramp.elements[0].color = ca
        r.color_ramp.elements[1].position = b
        r.color_ramp.elements[1].color = cb
        self.link(inp, r.inputs['Fac'])
        return r.outputs['Color']

    def bw(self, color):
        c = self.n('ShaderNodeRGBToBW')
        self.link(color, c.inputs[0])
        return c.outputs[0]


# ---------- 烘焙 ----------
def new_image(name, size, data=False):
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    return img


def bake(ob, mat, kind, img, samples=16):
    """把材质烘焙到 img（物体要已经展好 UV）。kind: 'DIFFUSE'（只要颜色）/ 'ROUGHNESS' / 'NORMAL' / 'AO'"""
    sc = bpy.context.scene
    sc.cycles.samples = samples
    nt = mat.node_tree
    tgt = nt.nodes.get('__bake__') or nt.nodes.new('ShaderNodeTexImage')
    tgt.name = '__bake__'
    tgt.image = img
    for n in nt.nodes:
        n.select = False
    tgt.select = True
    nt.nodes.active = tgt
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    kw = {'type': kind, 'margin': 8, 'use_clear': True}
    if kind == 'DIFFUSE':
        kw['pass_filter'] = {'COLOR'}
    if kind == 'NORMAL':
        kw['normal_space'] = 'TANGENT'
    print('烘焙', ob.name, kind, img.name, f'{img.size[0]}px', flush=True)
    bpy.ops.object.bake(**kw)
    path = os.path.join(OUT, img.name + '.png')
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    return path


def bake_value(ob, mat, socket, img, samples=8):
    """把材质里任意一个输出（遮罩、数值）烘成图：临时接到自发光上，用 EMIT 烘焙，再接回原来的表面"""
    nt = mat.node_tree
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    old = out.inputs['Surface'].links[0].from_socket
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(socket, em.inputs['Color'])
    nt.links.new(em.outputs[0], out.inputs['Surface'])
    path = bake(ob, mat, 'EMIT', img, samples)
    nt.links.new(old, out.inputs['Surface'])
    nt.nodes.remove(em)
    return path


def image_node(N, img, uv=True):
    """读一张已经烘好的图（按 UV）"""
    t = N.n('ShaderNodeTexImage')
    t.image = img
    if uv:
        u = N.n('ShaderNodeUVMap')
        N.link(u.outputs[0], t.inputs['Vector'])
    return t


def final_material(name, diff, rough, nor, metallic=0.0):
    """导出用的材质：只接烘焙好的三张图"""
    mat = bpy.data.materials.new(name)
    N = Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial')
    bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    bs.inputs['Metallic'].default_value = metallic
    d = N.image(diff)
    N.link(d.outputs['Color'], bs.inputs['Base Color'])
    r = N.image(rough, colorspace='Non-Color')
    N.link(r.outputs['Color'], bs.inputs['Roughness'])
    n = N.image(nor, colorspace='Non-Color')
    nm = N.n('ShaderNodeNormalMap')
    N.link(n.outputs['Color'], nm.inputs['Color'])
    N.link(nm.outputs['Normal'], bs.inputs['Normal'])
    return mat


def paint_impacts(ob, img, shots, rng, ppm_min=40):
    """弹坑（#283）：烘好的颜色贴图上一个个画上去（程序噪声打出来的坑太规整）。
    shots：[(起点, 方向)]，从外面朝物体打射线，打中的那个面上画一个坑。
    每个坑：中间黑洞、一圈崩掉表层露出的里层（边缘不圆）、外面一圈火药熏的灰。
    平面多边形的 UV 是仿射的：取它三个顶点解出面内坐标 → (u, v) 的映射，坑的位置换成像素。返回画了几个"""
    import numpy as np
    from mathutils.bvhtree import BVHTree
    me = ob.data
    uvl = me.uv_layers.active.data
    bvh = BVHTree.FromPolygons([v.co for v in me.vertices], [p.vertices for p in me.polygons])
    S = img.size[0]
    px = np.array(img.pixels[:], dtype=np.float32).reshape(S, S, 4)
    done = 0
    for (o, d, fresh_rgb) in shots:
        hit = bvh.ray_cast(Vector(o), Vector(d), 20.0)
        if hit[0] is None:
            continue
        p = me.polygons[hit[2]]
        n = p.normal
        ids = list(p.loop_indices)
        A = [me.vertices[me.loops[i].vertex_index].co for i in ids[:3]]
        B = [uvl[i].uv for i in ids[:3]]
        e1 = (A[1] - A[0]); e2 = (A[2] - A[0])
        t1 = e1.normalized(); t2 = n.cross(t1)
        M = np.array([[e1.dot(t1), e2.dot(t1)], [e1.dot(t2), e2.dot(t2)]])
        if abs(np.linalg.det(M)) < 1e-9:
            continue
        q = hit[0] - A[0]
        a, b = np.linalg.solve(M, [q.dot(t1), q.dot(t2)])
        u = B[0].x + a * (B[1].x - B[0].x) + b * (B[2].x - B[0].x)
        v = B[0].y + a * (B[1].y - B[0].y) + b * (B[2].y - B[0].y)
        k = np.linalg.solve(M, [1, 0])              # 面内走 1 米，UV 走多远（图块可能转过，两个分量都算）
        ppm = math.hypot(k[0] * (B[1].x - B[0].x) + k[1] * (B[2].x - B[0].x), k[0] * (B[1].y - B[0].y) + k[1] * (B[2].y - B[0].y)) * S
        if ppm < ppm_min:
            continue
        r = rng.uniform(0.016, 0.032) * ppm
        R = int(r * 2.6) + 2
        cx, cy = u * S, v * S
        x0, x1 = max(0, int(cx - R)), min(S, int(cx + R))
        y0, y1 = max(0, int(cy - R)), min(S, int(cy + R))
        if x1 <= x0 or y1 <= y0:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1]
        dx, dy = xx - cx, yy - cy
        dist = np.sqrt(dx * dx + dy * dy)
        ang = np.arctan2(dy, dx)
        ph = [rng.uniform(0, 6.28) for _ in range(3)]
        edge = r * (1 + 0.12 * np.sin(5 * ang + ph[0]) + 0.1 * np.sin(7 * ang + ph[1]) + 0.08 * np.sin(11 * ang + ph[2]))
        blk = px[y0:y1, x0:x1, :3]
        soot = np.clip(1 - (dist - edge) / (r * 1.5), 0, 1) * (dist > edge * 0.9)
        blk *= (1 - 0.3 * soot)[..., None]
        chip = (dist < edge).astype(np.float32)
        fresh = np.array(fresh_rgb, dtype=np.float32) * (0.85 + 0.3 * np.random.default_rng(done).random(dist.shape, dtype=np.float32))[..., None]
        blk[:] = blk * (1 - chip[..., None]) + fresh * chip[..., None]
        core = np.clip(1 - dist / (r * 0.38), 0, 1)
        blk *= (1 - 0.92 * np.clip(core * 2, 0, 1))[..., None]
        done += 1
    img.pixels.foreach_set(px.ravel())
    img.update()
    img.save()
    return done


# 打射线的方向：上半球为主，略带一点向下（cull_hidden 用）
_DIRS = []
for _i in range(64):
    _z = 1 - 2 * (_i + 0.5) / 64
    _r = math.sqrt(max(0.0, 1 - _z * _z))
    _a = math.pi * (3 - math.sqrt(5)) * _i
    if _z > -0.25:
        _DIRS.append(Vector((_r * math.cos(_a), _r * math.sin(_a), _z)))


def cull_hidden(bm):
    """删掉从外面任何方向都看不见的面（压住的、贴着的、贴地的，#132、#283）：面中心和每个顶点沿法线挪一点往外打射线，
    有一条 5 米内没碰到东西（也没往下打到地面）就算看得见"""
    import bmesh
    from mathutils.bvhtree import BVHTree
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    bvh = BVHTree.FromBMesh(bm)
    dead = []
    for f in bm.faces:
        n = f.normal
        seen = False
        for p in [f.calc_center_median()] + [v.co for v in f.verts]:
            c = p + n * 0.006
            for d in _DIRS:
                if d.dot(n) < 0.05 or (d.z < 0 and c.z + d.z * 5 < 0):
                    continue
                if bvh.ray_cast(c, d, 5.0)[0] is None:
                    seen = True
                    break
            if seen:
                break
        if not seen:
            dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')


def shade(ob, tints, ground=True, mud_h=0.3, tag='part', ao_lo=0.32, mud=(0.42, 0.34, 0.25)):
    """做旧烘进顶点色（glTF 的 COLOR_0，three.js 乘到贴图上，#283）：AO × 每块（按面属性 tag 的编号取 tints）的深浅
    × 贴地沾泥 × 朝上的面落浮土。ground：垫一块地面烘 AO（墙根压暗）"""
    import random
    me = ob.data
    sc = bpy.context.scene
    gp = None
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=30)
        gp = bpy.context.active_object
    ao = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
    me.color_attributes.active_color = ao
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 48
    others = [o for o in sc.objects if o is not ob and o is not gp]
    for o in others:
        o.hide_render = True
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    print('烘焙 AO → 顶点色', ob.name, flush=True)
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS', use_clear=True)
    for o in others:
        o.hide_render = False
    if gp:
        bpy.data.objects.remove(gp)
    vt = [0] * len(me.vertices)
    att = me.attributes[tag].data
    for p in me.polygons:
        for vi in p.vertices:
            vt[vi] = att[p.index].value
    rr = random.Random(len(me.vertices))
    col = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
    for vi, v in enumerate(me.vertices):
        a = ao.data[vi].color[0]
        a = ao_lo + (1 - ao_lo) * min(1.0, a * 1.15)
        c = Vector(tints[vt[vi]])
        low = max(0.0, 1 - v.co.z / mud_h) if ground else 0.0
        c = c.lerp(Vector(mud), 0.6 * low)
        up = max(0.0, v.normal.z - 0.55) / 0.45
        c = c.lerp(Vector((0.95, 0.9, 0.8)), 0.3 * up * rr.uniform(0.4, 1.0))
        c = c * a
        col.data[vi].color = (min(c.x, 1), min(c.y, 1), min(c.z, 1), 1.0)
    me.color_attributes.remove(me.color_attributes['ao'])
    me.color_attributes.active_color = me.color_attributes['Col']
    me.color_attributes.render_color_index = me.color_attributes.active_color_index
    me.attributes.remove(me.attributes[tag])


def tex_times_vcol(mat, img_node):
    """预览用：颜色贴图 × 顶点色接到 Base Color。导出前用 tex_only 改回直接接贴图（glTF 认不出乘法节点，顶点色作为 COLOR_0 单独导出）"""
    nt = mat.node_tree
    bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    nt.links.new(img_node.outputs['Color'], mul.inputs[6]); nt.links.new(ca.outputs['Color'], mul.inputs[7])
    nt.links.new(mul.outputs[2], bs.inputs['Base Color'])
    mat['tex_node'] = img_node.name


def tex_only(mat):
    nt = mat.node_tree
    t = nt.nodes.get(mat.get('tex_node', ''))
    if t:
        bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        nt.links.new(t.outputs['Color'], bs.inputs['Base Color'])


def conform_decal(bm, uvl, src, pick, origin, right, up, w, h, out, off, uv_rect, mat=0):
    """贴合表面的贴片（#301：字从烘焙的大图里拿出来，单独一张高清的图）。表面不平（集装箱的瓦楞、车门的压筋）时
    平的面片会悬空或者扎进去，所以把 src 物体上 pick(面) 选中的面抄一份，裁到矩形里，沿 out 往外推 off 米。
    矩形：origin 是左下角，right / up 是单位向量，宽 w 高 h（米）；UV 按点在矩形里的位置映射到 uv_rect = (u0, v0, u1, v1)。
    往 bm（uvl 是它的 UV 层）里加面，返回加了几个"""
    origin, right, up, out = Vector(origin), Vector(right).normalized(), Vector(up).normalized(), Vector(out).normalized()
    sb = bmesh.new(); sb.from_mesh(src.data); sb.faces.ensure_lookup_table(); sb.normal_update()
    tb = bmesh.new()
    for f in sb.faces:
        if pick(f):
            tb.faces.new([tb.verts.new(v.co) for v in f.verts])
    sb.free()
    for co, no in ((origin, -right), (origin + right * w, right), (origin, -up), (origin + up * h, up)):
        bmesh.ops.bisect_plane(tb, geom=tb.verts[:] + tb.edges[:] + tb.faces[:], dist=1e-6, plane_co=co, plane_no=no, clear_outer=True)
    u0, v0, u1, v1 = uv_rect
    n = 0
    for f in tb.faces:
        if f.calc_area() < 1e-8:
            continue
        nf = bm.faces.new([bm.verts.new(v.co + out * off) for v in f.verts])
        nf.material_index = mat
        nf.normal_update()
        if nf.normal.dot(out) < 0:
            nf.normal_flip()
        for lp in nf.loops:
            d = lp.vert.co - origin
            fu, fv = min(1, max(0, d.dot(right) / w)), min(1, max(0, d.dot(up) / h))
            lp[uvl].uv = (u0 + (u1 - u0) * fu, v0 + (v1 - v0) * fv)
        n += 1
    tb.free()
    return n


def worn_text(path, text, pointsize, seed, wear=(7, 8), font='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'):
    """一行模板字的透明度图（白 = 有漆），裁到字的外沿，带掉漆：细碎的小缺口和几块磨掉的，wear 是两样各掉百分之几的面积。
    掉漆是在最终分辨率上做的，近看缺口的边也是利的（原来字和掉漆一起烘在整张大图里，#301）。返回 (宽, 高) 像素"""
    tmp = path + '.t.png'
    subprocess.run(['magick', '-background', 'black', '-fill', 'white', '-font', font, '-pointsize', str(pointsize),
                    'label:' + text, '-trim', '+repage', tmp], check=True)
    wh = subprocess.run(['magick', 'identify', '-format', '%w %h', tmp], check=True, capture_output=True, text=True).stdout.split()
    w, h = int(wh[0]), int(wh[1])
    noise = ['-size', f'{w}x{h}', 'xc:gray50', '-seed', str(seed), '+noise', 'Random', '-colorspace', 'Gray']
    subprocess.run(['magick', tmp,
                    '(', *noise, '-blur', '0x2.4', '-equalize', '-threshold', f'{wear[0]}%', ')', '-compose', 'Multiply', '-composite',
                    '(', *noise[:4], str(seed + 7), *noise[5:], '-blur', '0x14', '-equalize', '-threshold', f'{wear[1]}%', ')', '-compose', 'Multiply', '-composite',
                    '-blur', '0x0.6', path], check=True)
    os.remove(tmp)
    return w, h


def decal_material(name, image_path, rough=0.6):
    """带透明度的贴片材质：颜色和透明度都取图（导出成 alphaMode BLEND，边缘是软的，远看不闪）"""
    mat = bpy.data.materials.new(name)
    N = Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    t = N.image(image_path, ext='EXTEND')
    N.link(t.outputs['Color'], bs.inputs['Base Color'])
    N.link(t.outputs['Alpha'], bs.inputs['Alpha'])
    bs.inputs['Roughness'].default_value = rough
    try:
        mat.blend_method = 'BLEND'
    except Exception:
        pass
    return mat


def export_glb(objs, path, vcol=False, extras=False):
    """vcol：把当前的顶点色导出成 COLOR_0（three.js 会乘到颜色上）。默认不导：烘焙时留下的顶点色不能带出去。
    extras：物体的自定义属性（ob['ds']）导出成节点的 extras，游戏里在 userData 里"""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    kw = {'export_vertex_color': 'ACTIVE'} if vcol else {}
    if extras:
        kw['export_extras'] = True
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True,
                              export_animations=False, export_skins=False, export_yup=True,
                              export_image_format='AUTO', export_apply=True, **kw)
    print('导出', path, os.path.getsize(path) // 1024, 'KB')
