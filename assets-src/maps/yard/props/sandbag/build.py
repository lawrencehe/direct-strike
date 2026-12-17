# ============================================================
# 战场沙袋墙：TripoSG 生成的几种袋子，按"下宽上窄、随手垒"的样子堆成墙（#132，原来的整齐砌法见 #98）
# #283 试过脚本建的"枕头"袋子压缝砌，负责人看了觉得太圆润、假，回到这套；颜色压深、显得脏（顶点色那一步）
#   blender -b --factory-startup --python assets-src/maps/yard/props/sandbag/build.py
#   调试时 TEX=1024 跑得快；PREVIEW=1 只出预览不烘 AO
#
# 底模：base/*.glb（prep_triposg.py 从 TripoSG 原始输出整理的，长 1 米、底面中心在原点）。
#   参考图是负责人用 Gemini 画的四张（主沙袋、鼓胀、破口、压扁），压扁那张生成得不好，
#   所以压扁的袋子不用单独的模型：每个袋子放下去时按随机比例压矮、两侧鼓出来（SQUASH），越往下压得越扁。
#
# 流程：
# 1. 每种袋子：高模（6 万面）缩放到真实尺寸 → 复制一份减面到 VARIANTS 里的面数当低模 → 展 UV，
#    放进 2 × 2 图集里自己的一格 → Poly Haven 麻布（hessian_230，CC0）材质从高模烘到低模（颜色 / 粗糙度 / 法线）。
#    所有袋子、所有墙共用这一套图集。
# 2. 堆墙（stack）：一层一层往上垒，每层的厚度按梯形截面收窄（PROFILE：墙底厚、顶上只剩一排）。
#    每层横着分几"排"，每排随机是顺着墙放（顺砌）还是横过来放（丁砌）；沿墙方向一个挨一个放，
#    袋子大小、胖瘦、压扁程度、朝向都随机，袋子之间有的挤在一起、有的留缝，墙头两端也是一层比一层短、长短不齐。
#    每个袋子"掉"下去：在脚底下取 9 个点往下找下面的袋子（或地面），按这些点拟合一个斜面，
#    袋子顺着斜面歪着放、往下陷一点（压在一起不留缝），所以上面的袋子会跟着下面的起伏歪斜。
#    最上面一层随机空掉一些，墙头高低不平。
# 3. 看不见的面删掉（贴地的底面、袋子之间压住的面、墙芯）：每个面往外 64 个方向打射线，全被挡住就删，省一半左右的面数。
# 4. 每个袋子的颜色深浅（新旧）、底下沾的泥土、袋子缝里的 AO 烘进顶点色（glTF 的 COLOR_0，three.js 乘到贴图上）。
# 5. 量出每道墙实际的截面，写进节点的 extras（游戏里是 userData.ds）：
#    move = 挡人的方块厚度（墙底），shoot = 挡子弹的几层方块 [底, 顶, 厚]，跟着梯形截面收窄。world.js 按它摆碰撞。
#
# 输出：tools/out/props/sandbag-triposg.glb（游戏用，所有模块都在原点，按节点名 len_3_h12 / len_4_h12 / len_5_h20 取；没导出的见下面 UNUSED）
#       tools/out/props/sandbag-triposg-preview.glb（预览用，模块排开）
# 坐标（Blender：x 长、y 厚、z 高；导出 glTF 后 y 变成 -z）：原点在占地中心、底面高度 0。
# ============================================================
import bpy, bmesh, sys, os, math, random, json
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))   # lib.py 在上一级
import lib

TEX = int(os.environ.get('TEX', 2048))          # 图集边长（2 × 2 格，每种袋子一格）
PREVIEW = os.environ.get('PREVIEW') == '1'
BAG_L = 0.58          # 袋子长（米），宽和高按模型自己的比例
BAG_FLAT = 0.72       # TripoSG 的袋子像枕头一样鼓，装满沙的袋子没那么高，统一压一点
# 底模 → 低模面数、出现的权重
# 面数（#224）：原来每个袋子 220（破口的 300），下蹲掩体加了 6 道 1.2 米的墙（一道 120–165 个袋子）后一帧三角面超了性能预算，减半；
# 袋子是一坨不规则的形状，细节靠贴图，远近看都看不出差别
VARIANTS = [
    ('main-s42', 110, 3.0),
    ('main-s7', 110, 3.0),
    ('plump-s42', 110, 2.0),
    ('torn-s42', 160, 0.45),     # 破口的少量点缀，多给点面留住破洞
]
# 模块：名字 → (长, 高, 墙底厚, 墙顶厚[, 单边收坡])。tall 给两层叠起来的墙用。
# 单边收坡（lean=1）：朝 Blender -y（导出后是游戏的 +z）那面接近竖直，收窄都在另一面（像真实工事：外面有坡、里面陡），
# 截面不再对称，profile 给每层挡子弹的方块多记一个中心偏移
MODULES = {
    'len_2': (2.0, 0.9, 0.95, 0.35),
    'len_3': (3.0, 0.9, 0.95, 0.35),
    'len_4': (4.0, 0.9, 0.95, 0.35),
    'len_4_tall': (4.0, 1.8, 1.2, 0.35),
    'len_3_h15': (3.0, 1.5, 1.1, 0.35),   # 高 1.5：站着（眼睛 1.6）能看过去开枪，蹲下（1.1）整个挡住（#141，西道 SB2、东道 SB3）。放最后，前面几道墙的随机数不变
    'len_5_h20': (5.0, 2.0, 1.5, 0.45, 1),   # 小队对战中间出生点的掩体（#191）：长 5、高 2，挡住出生圈里看中场和对面的视线，坡朝中场、陡面贴着出生圈。放最后，前面几道墙的随机数不变
    # 下蹲掩体（#224）：高 1.2，蹲下（身高 1.1）整个挡住，站起来（眼睛 1.6）胸口以上露出来能开枪。
    # 西道 SB2、东道 SB3 用 3 米的，南北两排中间四段用 4 米的。放最后，前面几道墙的随机数不变
    'len_3_h12': (3.0, 1.2, 1.0, 0.35),
    'len_4_h12': (4.0, 1.2, 1.0, 0.35),
}
SINK = 0.16           # 袋子往下陷（压在一起）的比例，占袋子高度
SEED = 132

sc = lib.reset()
random.seed(SEED)
rng = random.Random(SEED)
U = rng.uniform


def select_only(*obs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or obs[0]


def drop_fragments(me, keep):
    """按连通块删掉小块：比最大块的 keep 倍小的都删（keep=1 只留最大块）"""
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    seen, parts = set(), []
    for v in bm.verts:
        if v in seen:
            continue
        st, part = [v], []
        seen.add(v)
        while st:
            x = st.pop()
            part.append(x)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y not in seen:
                    seen.add(y)
                    st.append(y)
        parts.append(part)
    parts.sort(key=len, reverse=True)
    for p in parts[1:]:
        if len(p) < len(parts[0]) * keep:
            bmesh.ops.delete(bm, geom=p, context='VERTS')
    bm.to_mesh(me)
    bm.free()


# ---------- 1. 底模：高模、低模、图集 ----------
hess = lib.polyhaven('hessian_230')
mat = bpy.data.materials.new('bag_proc')
N = lib.Nodes(mat)
out = N.n('ShaderNodeOutputMaterial')
bs = N.n('ShaderNodeBsdfPrincipled')
N.link(bs.outputs[0], out.inputs['Surface'])
obj = N.n('ShaderNodeTexCoord').outputs['Object']
# 麻布：一张贴图覆盖 0.35 米（织纹比真实的粗一些，远处才看得出是麻袋）；颜色取参考图里的土黄
htex = N.image(hess['diff'], N.scaled_obj(1 / 0.35), box=True)
hb = N.math('ADD', N.math('MULTIPLY', N.bw(htex.outputs['Color']), 1.2), 0.55)
cmb = N.n('ShaderNodeCombineColor')
for i in range(3):
    N.link(hb, cmb.inputs[i])
base = N.mix(N.bw(N.ramp(N.noise(obj, 9.0, 3, 0.5), 0.35, 0.65)), (0.5, 0.36, 0.19, 1), (0.44, 0.32, 0.18, 1))
color = N.mix(1.0, base, cmb.outputs[0], 'MULTIPLY')
dirt = N.bw(N.ramp(N.noise(obj, 14.0, 6, 0.65), 0.55, 0.8))       # 零星的深色污渍
color = N.mix(N.math('MULTIPLY', dirt, 0.45), color, (0.17, 0.13, 0.09, 1))
N.link(color, bs.inputs['Base Color'])
N.link(N.math('ADD', 0.86, N.math('MULTIPLY', dirt, 0.08)), bs.inputs['Roughness'])
bump = N.n('ShaderNodeBump')
bump.inputs['Strength'].default_value = 0.45
bump.inputs['Distance'].default_value = 0.002
N.link(N.bw(htex.outputs['Color']), bump.inputs['Height'])
N.link(bump.outputs[0], bs.inputs['Normal'])

lo_mat = bpy.data.materials.new('bag_bake')
lo_mat.use_nodes = True
imgs = {k: lib.new_image('sandbag_atlas_' + k, TEX, data=(k != 'diff')) for k in ('diff', 'rough', 'nor')}

TPL = []     # 每种袋子：dict(co=顶点 (n,3), faces=[(顶点号, uv)], size=(长, 宽, 高), weight)
for vi, (src, tris, weight) in enumerate(VARIANTS):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'base', src + '.glb'))
    hi = [o for o in bpy.data.objects if o.type == 'MESH'][0]
    select_only(hi)
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    hi.scale = (BAG_L, BAG_L, BAG_L * BAG_FLAT)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    hi.data.materials.clear()
    hi.data.materials.append(mat)
    drop_fragments(hi.data, 1.0)     # TripoSG 输出里有几个几毫米的小碎块，会白占低模的面数
    for p in hi.data.polygons:
        p.use_smooth = True
    lo = hi.copy()
    lo.data = hi.data.copy()
    sc.collection.objects.link(lo)
    lo.data.materials.clear()
    lo.data.materials.append(lo_mat)
    select_only(lo)
    # 低模：先按 1.2 厘米体素重建再抹平（去掉扎口的细褶皱和细绳），再分两步减面。
    # 直接从高模减到两三百面，Blender 会把褶皱多的地方塌成一团，整个袋子缩小一圈
    rm = lo.modifiers.new('rm', 'REMESH')
    rm.mode, rm.voxel_size, rm.adaptivity = 'VOXEL', 0.012, 0.0
    bpy.ops.object.modifier_apply(modifier='rm')
    smo = lo.modifiers.new('smo', 'SMOOTH')
    smo.iterations, smo.factor = 3, 0.5
    bpy.ops.object.modifier_apply(modifier='smo')
    for step in (3000, tris):
        dec = lo.modifiers.new('dec', 'DECIMATE')
        dec.ratio = min(1.0, step / len(lo.data.polygons))
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier='dec')
    drop_fragments(lo.data, 0.1)    # 断开的小块
    for p in lo.data.polygons:
        p.use_smooth = True
    for uv in list(lo.data.uv_layers):
        lo.data.uv_layers.remove(uv)
    lo.data.uv_layers.new(name='UVMap')
    lib.uv_unwrap(lo, margin=0.008)
    # 放进图集的第 vi 格
    ox, oy = (vi % 2) * 0.5, (vi // 2) * 0.5
    for d in lo.data.uv_layers.active.data:
        d.uv = (d.uv[0] * 0.5 + ox, d.uv[1] * 0.5 + oy)
    for kind, key in (('DIFFUSE', 'diff'), ('ROUGHNESS', 'rough'), ('NORMAL', 'nor')):
        nt = lo_mat.node_tree
        tgt = nt.nodes.get('__bake__') or nt.nodes.new('ShaderNodeTexImage')
        tgt.name = '__bake__'
        tgt.image = imgs[key]
        nt.nodes.active = tgt
        select_only(hi, lo, active=lo)
        sc.cycles.samples = 1
        kw = dict(type=kind, margin=6, use_clear=(vi == 0), use_selected_to_active=True,
                  cage_extrusion=0.05, max_ray_distance=0.15)   # 减到 400 面后底面和高模差得多，射线要够长，不然烘出黑块
        if kind == 'DIFFUSE':
            kw['pass_filter'] = {'COLOR'}
        if kind == 'NORMAL':
            kw['normal_space'] = 'TANGENT'
        print('烘焙', src, kind, flush=True)
        bpy.ops.object.bake(**kw)
    me = lo.data
    co = np.array([v.co[:] for v in me.vertices])
    uvl = me.uv_layers.active.data
    faces = [([me.loops[i].vertex_index for i in p.loop_indices], [tuple(uvl[i].uv) for i in p.loop_indices])
             for p in me.polygons]
    size = co.max(0) - co.min(0)
    TPL.append(dict(name=src, co=co, faces=faces, size=size, weight=weight))
    print('BAG', src, '三角形', sum(len(f[0]) - 2 for f in faces), '尺寸', size.round(3), flush=True)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
paths = {}
for k, img in imgs.items():
    img.filepath_raw = os.path.join(lib.OUT, img.name + '.png')
    img.file_format = 'PNG'
    img.save()
    paths[k] = img.filepath_raw

final = lib.final_material('sandbag', paths['diff'], paths['rough'], paths['nor'])
F = final.node_tree
bsdf = next(n for n in F.nodes if n.type == 'BSDF_PRINCIPLED')
dimg = bsdf.inputs['Base Color'].links[0].from_node
vc = F.nodes.new('ShaderNodeVertexColor')
vc.layer_name = 'Col'
mx = F.nodes.new('ShaderNodeMix')
mx.data_type, mx.blend_type = 'RGBA', 'MULTIPLY'
mx.inputs['Factor'].default_value = 1.0
F.links.new(dimg.outputs['Color'], mx.inputs[6])
F.links.new(vc.outputs['Color'], mx.inputs[7])
F.links.new(mx.outputs[2], bsdf.inputs['Base Color'])


# ---------- 2. 堆墙 ----------
def pick_variant():
    t = U(0, sum(v['weight'] for v in TPL))
    for v in TPL:
        t -= v['weight']
        if t <= 0:
            return v
    return TPL[0]


def bag_shape(v, sl, sw, sh, squash):
    """袋子的顶点（局部坐标，底面中心在原点，长沿 x）：缩放 + 压扁（变矮、腰部往外鼓）"""
    co = v['co'].copy()
    co[:, 0] *= sl
    co[:, 1] *= sw
    h = v['size'][2]
    t = np.clip(co[:, 2] / h, 0, 1)
    bulge = 1 + squash * 0.22 * (1 - (2 * t - 1) ** 2)     # 中间鼓得最多
    co[:, 0] *= 1 + (bulge - 1) * 0.4
    co[:, 1] *= bulge
    co[:, 2] *= sh * (1 - 0.42 * squash)
    return co


# 往外看的方向：上半球 + 略低于水平（玩家站着看墙，视线最多稍微往上看）
_g = (1 + 5 ** 0.5) / 2
DIRS = []
for i in range(160):
    z = 1 - (i + 0.5) / 160 * 2
    r = math.sqrt(max(0.0, 1 - z * z))
    a = 2 * math.pi * i / _g
    if z > -0.08:
        DIRS.append(Vector((r * math.cos(a), r * math.sin(a), z)))


def cull_hidden(bm):
    """删掉从外面任何方向都看不见的面：面中心沿法线挪一点，朝 DIRS 里跟法线同一侧的方向打射线，
    有一条射到外面（5 米内没碰到东西、也没碰到地面）就算看得见"""
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    bvh = BVHTree.FromBMesh(bm)
    dead = []
    for f in bm.faces:
        n = f.normal
        c = f.calc_center_median() + n * 0.004
        seen = False
        for d in DIRS:
            if d.dot(n) < 0.05:
                continue
            if c.z + d.z * 5 < 0 and d.z < 0:
                continue                      # 往下打到地面
            if bvh.ray_cast(c, d, 5.0)[0] is None:
                seen = True
                break
        if not seen:
            dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')


class Wall:
    def __init__(self, name, L, H, D0, Dt, lean=0):
        self.name, self.L, self.H, self.D0, self.Dt, self.lean = name, L, H, D0, Dt, lean
        self.bags = []          # dict(co=世界坐标顶点, v=底模, course, hidden, top)
        self.bvh = None

    def depth_at(self, z):
        return self.D0 + (self.Dt - self.D0) * min(1.0, max(0.0, z / self.H))

    def rebuild_bvh(self):
        vs, ps, off = [], [], 0
        for b in self.bags:
            vs.extend(map(tuple, b['co']))
            ps.extend([[i + off for i in f[0]] for f in b['v']['faces']])
            off += len(b['co'])
        self.bvh = BVHTree.FromPolygons(vs, ps) if vs else None

    def support(self, x, y):
        if self.bvh is None:
            return 0.0
        hit = self.bvh.ray_cast(Vector((x, y, 10.0)), Vector((0, 0, -1)))
        return max(0.0, hit[0].z) if hit[0] is not None else 0.0

    def drop(self, v, cx, cy, yaw, sl, sw, sh, squash, course):
        co = bag_shape(v, sl, sw, sh, squash)
        lo, hi = co.min(0), co.max(0)
        hb = hi[2]
        c, s = math.cos(yaw), math.sin(yaw)
        # 脚底下 3 × 3 个点找支撑，拟合斜面 z = a + b·u + c·w（u 沿袋子长、w 沿宽）
        A, Z = [], []
        for u in (-0.36, 0, 0.36):
            for w in (-0.32, 0, 0.32):
                lu, lw = u * (hi[0] - lo[0]), w * (hi[1] - lo[1])
                A.append((1, lu, lw))
                Z.append(self.support(cx + lu * c - lw * s, cy + lu * s + lw * c))
        A, Z = np.array(A), np.array(Z)
        a, b, cc = np.linalg.lstsq(A, Z, rcond=None)[0]
        # 斜面太陡就用高的那几个点（袋子会搭在高处，不会插进下面）
        base = max(a, np.percentile(Z, 60)) - SINK * hb
        pitch = max(-0.3, min(0.3, math.atan(b))) + U(-0.04, 0.04)
        roll = max(-0.3, min(0.3, math.atan(cc))) + U(-0.04, 0.04)
        m = (Matrix.Translation((cx, cy, max(-0.02, base))) @ Matrix.Rotation(yaw, 4, 'Z')
             @ Matrix.Rotation(-pitch, 4, 'Y') @ Matrix.Rotation(roll, 4, 'X'))
        M = np.array(m)
        wco = co @ M[:3, :3].T + M[:3, 3]
        bag = dict(co=wco, v=v, course=course, top=wco[:, 2].max())
        self.bags.append(bag)
        return bag

    def course(self, k, z_est, last):
        D = self.depth_at(z_est + 0.08)
        # 这一层分几排：顺砌（顺着墙，占宽约 0.33）或丁砌（横过来，占约 0.55），从一侧往另一侧排满 D
        lanes, acc = [], 0.0
        while acc < D - 0.12:
            rest = D - acc
            header = rest > 0.5 and rng.random() < 0.3
            wdt = 0.55 if header else 0.33
            lanes.append((header, wdt))
            acc += wdt * U(0.9, 1.0)
        # 对称墙每层居中；单边收坡的墙每层从陡面（-y）那边排起
        y = (-self.D0 / 2 if self.lean else -acc / 2) + U(-0.035, 0.035)
        lane_pos = []
        for header, wdt in lanes:
            lane_pos.append((header, y + wdt / 2))
            y += wdt * U(0.88, 0.98)
        # 两头：越往上越短（墙头是斜的），再加一点随机长短
        frac = min(1.0, z_est / self.H)
        shrink = frac * U(0.18, 0.38)
        x0 = -self.L / 2 + shrink + U(-0.12, 0.08)
        x1 = self.L / 2 - shrink + U(-0.08, 0.12)
        placed = []
        for header, ly in lane_pos:
            x = x0 + U(-0.1, 0.15)
            while True:
                v = pick_variant()
                sl, sw = U(0.85, 1.15), U(0.85, 1.15)
                # 越往下压得越扁；顶上的袋子多半是鼓的
                squash = min(1.0, max(0.0, rng.betavariate(2.2, 2.0) * (1.15 - 0.85 * frac) + U(-0.1, 0.1)))
                sh = U(0.9, 1.1)
                along = (v['size'][1] * sw) if header else (v['size'][0] * sl)
                gap = U(-0.07, 0.03)
                cx = x + along / 2
                if cx + along * 0.3 > x1:
                    break
                if last and rng.random() < 0.28:      # 墙头随机空掉一些
                    x = cx + along / 2 + gap
                    continue
                yaw = (math.pi / 2 if header else 0) + (math.pi if rng.random() < 0.5 else 0) + U(-0.14, 0.14)
                b = self.drop(v, cx + U(-0.02, 0.02), ly + U(-0.03, 0.03), yaw, sl, sw, sh, squash, k)
                placed.append(b)
                x = cx + along / 2 + gap
        return placed

    def stack(self):
        z, k = 0.0, 0
        H = self.H + 0.07                  # 每个袋子的最高点多半是翘起来的扎口，按它算会垒矮，目标抬高一点
        while z < H - 0.04:               # 垒到墙头（最上一层袋子最高点的中位数）离目标不到 4 厘米
            self.rebuild_bvh()
            last = H - z < 0.22
            placed = self.course(k, z, last)
            tops = [b['top'] for b in placed]
            if not tops:
                break
            z = float(np.percentile(tops, 60 if last else 50))
            k += 1

    def to_object(self):
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new('UVMap')
        tag = bm.faces.layers.int.new('bag')
        shown = self.bags
        for bi, b in enumerate(shown):
            vs = [bm.verts.new(tuple(p)) for p in b['co']]
            for idx, uvs in b['v']['faces']:
                try:
                    f = bm.faces.new([vs[i] for i in idx])
                except ValueError:
                    continue
                f.smooth = True
                f[tag] = bi
                for l, u in zip(f.loops, uvs):
                    l[uv].uv = u
        before = len(bm.faces)
        cull_hidden(bm)
        print('剔除', self.name, before, '→', len(bm.faces), '面', flush=True)
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(self.name, me)
        sc.collection.objects.link(ob)
        ob.data.materials.append(final)
        self.shown = shown
        return ob

    def profile(self):
        """量实际的截面：挡人的厚度（墙底），挡子弹的分层方块。厚度取各层顶点 |y| 的 97 分位，两边对称"""
        co = np.concatenate([b['co'] for b in self.bags])
        top = float(np.percentile(co[:, 2], 99.5))
        def d_in(z0, z1):
            s = co[(co[:, 2] >= z0) & (co[:, 2] < z1)]
            if self.lean:      # 不对称：两边各取 3 / 97 分位
                return round(float(np.percentile(s[:, 1], 97) - np.percentile(s[:, 1], 3)), 3)
            return round(float(np.percentile(np.abs(s[:, 1]), 97)) * 2, 3)
        def off_in(z0, z1):    # 这层截面中心（Blender y；导出后游戏里是 -z）
            s = co[(co[:, 2] >= z0) & (co[:, 2] < z1)]
            return round(float(np.percentile(s[:, 1], 97) + np.percentile(s[:, 1], 3)) / 2, 3)
        def len_in(z0, z1):
            s = co[(co[:, 2] >= z0) & (co[:, 2] < z1)]
            return round(float(np.percentile(s[:, 0], 99) - np.percentile(s[:, 0], 1)), 3)
        n = round(self.H / 0.3)
        cuts = [self.H * i / n for i in range(n)] + [top]
        shoot = [[round(cuts[i], 3), round(cuts[i + 1], 3), d_in(cuts[i], cuts[i + 1]), len_in(cuts[i], cuts[i + 1])]
                 + ([-off_in(cuts[i], cuts[i + 1])] if self.lean else []) for i in range(n)]
        prof = dict(move=d_in(0, 0.3), h=self.H, top=round(top, 3), shoot=shoot)
        if self.lean:          # 偏移都换成游戏坐标（+z），world.js 按墙的朝向转
            prof['moveOff'] = -off_in(0, 0.3)
            prof['lean'] = 1
        return prof


walls = {}
for name, spec in MODULES.items():
    w = Wall(name, *spec)
    w.stack()
    ob = w.to_object()
    prof = w.profile()
    ob['ds'] = json.dumps(prof)
    walls[name] = (ob, w)
    print('PART', name, '袋子', len(w.bags), '显示', len(w.shown), '三角形', sum(len(p.vertices) - 2 for p in ob.data.polygons),
          '截面', json.dumps(prof), flush=True)


# ---------- 4. 顶点色：AO × 新旧深浅 × 底下的泥土 ----------
bpy.ops.mesh.primitive_plane_add(size=30)
ground = bpy.context.active_object
ground.data.materials.append(bpy.data.materials.new('ground'))
for name, (ob, w) in walls.items():
    for o2, _ in walls.values():
        o2.hide_render = o2 is not ob
    me = ob.data
    ao = None
    if not PREVIEW:
        ao = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
        me.color_attributes.active_color = ao
        sc.cycles.samples = 48
        select_only(ob)
        print('烘焙 AO →顶点色', name, flush=True)
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS', use_clear=True)
    tint = []
    for b in w.shown:
        t = rng.random()
        # 颜色压深、偏褐（#283 负责人两次要"再深一点、做旧"）：整体只剩麻布贴图的三成亮、偏褐（顶点色乘在线性空间，压得少了在亮的麻布上看不出来），四分之一的袋子受潮发黑
        c = Vector((0.36, 0.32, 0.25)).lerp(Vector((0.27, 0.24, 0.18)), t) * U(0.8, 1.04)
        if rng.random() < 0.25:
            c *= 0.7
        zb = float(b['co'][:, 2].min())
        low = max(0.0, 1 - zb / 0.5)                      # 贴地的那几层沾泥土，更暗更褐
        c = c.lerp(Vector((0.42, 0.34, 0.25)), 0.65 * low)
        tint.append(c)
    vbag = [0] * len(me.vertices)
    bag_attr = me.attributes['bag'].data
    for p in me.polygons:
        for vi in p.vertices:
            vbag[vi] = bag_attr[p.index].value
    col = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
    for vi in range(len(me.vertices)):
        a = 1.0
        if ao is not None:
            a = ao.data[vi].color[0]
            a = 0.32 + 0.68 * min(1.0, a * 1.15)
        c = tint[vbag[vi]] * a
        col.data[vi].color = (c.x, c.y, c.z, 1.0)
    if ao is not None:
        me.color_attributes.remove(me.color_attributes['ao'])
    me.attributes.remove(me.attributes['bag'])
    me.color_attributes.active_color = me.color_attributes['Col']
    me.color_attributes.render_color_index = me.color_attributes.active_color_index
bpy.data.objects.remove(ground)
for ob, _ in walls.values():
    ob.hide_render = False


def export(objs, path):
    select_only(*objs)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_extras=True,
                              export_animations=False, export_skins=False, export_yup=True,
                              export_image_format='AUTO', export_apply=True, export_vertex_color='ACTIVE')
    print('WROTE', path, os.path.getsize(path) // 1024, 'KB')


# 两层叠起来的墙（len_4_tall）地图里已经没有了（出生点的掩体换成 len_5_h20，#191）：照样垒（后面几道墙的随机数不变），但不导出，省下载体积。
# 地图里再叠两道 0.9 的墙，游戏里退回两段普通的墙
# 0.9 米的 len_2 / len_3 / len_4 和 1.5 米的 len_3_h15 也没用了（#224：掩体统一成 1.2 米的下蹲掩体），同样照垒不导出。
# 地图里再放 0.9 / 1.5 的沙袋墙，游戏里退回方块；要用就从这里去掉、重新生成
UNUSED = {'len_4_tall', 'len_2', 'len_3', 'len_4', 'len_3_h15', 'len_5_h20'}   # len_5_h20：出生点换成砖墙了（#283）
objs = [ob for name, (ob, _) in walls.items() if name not in UNUSED]
export(objs, os.path.join(lib.OUT, 'sandbag-triposg.glb'))
place = {'len_3_h12': (-3, 3), 'len_4_h12': (3, 3)}
for ob in objs:
    ob.location = (*place[ob.name], 0)
export(objs, os.path.join(lib.OUT, 'sandbag-triposg-preview.glb'))
