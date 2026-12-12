# ============================================================
# 出生点的砖墙（#283）：BW1、BW2（原来叫 SB4、SB6）原来是 2 米高的沙袋墙，负责人觉得这么薄这么高的沙袋墙现实里站不住，换成砖墙。
#   blender -b --factory-startup --python assets-src/maps/yard/props/brick-wall/build.py        GEO=1 只建几何
# 然后由 assets-src/maps/yard/props/build.sh brick 压缩到 assets/maps/yard/props/brick-wall.glb。
#
# 形体是代码建的厚板，外露的棱倒角：
#   - 墙头不齐：按一块砖的长度零星缺砖，靠 -x 那头塌了个台阶状的豁口（最低 1.70，仍高过站着的眼睛 1.6）；
#   - 豁口底下的地上散着几块掉下来的砖；底下一道水泥基座。
# 墙面是"大平面"的做法（#301，docs/performance.md；原来是 codex 生成的整面照片烘成一张图，5 × 2 米的墙每米只有两百来个像素，近看是糊的）：
#   - 砖本身不烘贴图：游戏里按材质名换成平铺的砖（js/world.js 的 addTiled，地图 surfaces 的 brick，Poly Haven red_brick_03，
#     一张铺 1.05 米 = 14 皮砖，约每米 1,950 像素），基座换成平铺的水泥；
#   - 墙根返潮、墙头雨水冲黑、豁口一带熏黑、朝上的面落灰、AO、大块和小块的深浅记在顶点色里（vcol_wear，墙面先切成 0.3 米的网格）；
#   - 污渍贴片（stain，白底、游戏里相乘）：流痕、熏黑、霉斑、返潮，图是中央平台那套原图；
#   - 破损贴片（decal，按透明度裁）：弹坑、还挂在墙上的抹灰；盐渍（salt，半透明）单独一个材质。图是 codex 生成的（ref/gen/），decals.sh 处理成图集。
#   朝中场那面（+y）挨过枪：弹孔串、豁口一带的爆炸熏黑、剥落的抹灰；朝出生圈那面（-y）只是旧，没有弹孔和熏黑。
#   散落的砖贴的是从砖贴图里裁出来的一块砖面（ref/tex/loose-brick.webp）。
# 坐标（Blender）：x 沿墙、y 墙厚、z 高；原点在占地中心、底面高度 0。游戏里碰撞是一整块方块（js/world.js 的 brickWall）。
# ============================================================
import bpy, bmesh, sys, os, math, random, json
from mathutils import Vector, Matrix, noise
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import lib

GEO = os.environ.get('GEO') == '1'
OUT = os.path.join(HERE, 'brick-wall.glb')
TEXDIR = os.path.join(HERE, 'ref', 'tex')
ATLAS = json.load(open(os.path.join(TEXDIR, 'decal-atlas.json')))
STAINS = json.load(open(os.path.join(TEXDIR, 'stain-atlas.json')))
# 贴片离墙面多远（米）：污渍最贴墙，往外是抹灰、盐渍、弹坑；同一平面上不错开会闪
OFF_STAIN, OFF_PLASTER, OFF_SALT, OFF_IMPACT = 0.0015, 0.003, 0.0038, 0.0046
GRID = 0.3                      # 墙面切成多大的网格记顶点色
# 顶点色（线性值，乘在平铺的砖上）
WEAR = {'base': (0.80, 0.73, 0.69), 'big': 0.22, 'mottle': 0.16, 'damp': (0.36, 0.31, 0.27), 'rain': (0.52, 0.49, 0.47),
        'soot': (0.10, 0.095, 0.09), 'dust': (0.74, 0.70, 0.64), 'footing': (0.80, 0.79, 0.76), 'loose': (0.92, 0.86, 0.80)}

L, T, H = 5.0, 0.36, 2.0       # 长、厚（一砖半）、高
BASE_H, BASE_OUT = 0.12, 0.05   # 水泥基座高、往外多出
BRICK = 0.225                   # 一块砖带灰缝的长度：墙头按它一段段缺
COURSE = 0.075                  # 一皮砖的高度
BITE = (-2.45, -1.15, 1.70)     # 豁口：x 从、到，最低处高度（台阶状塌下去，仍高过站着的眼睛 1.6）。放在 -x 那头，和正面贴图里那片爆炸熏黑对上
SEED = 283


def top_profile(rng):
    """墙头轮廓：[(x, 高)]，从 -L/2 到 L/2"""
    pts = []
    x = -L / 2
    while x < L / 2 - 1e-6:
        m = x + BRICK / 4
        if BITE[0] < m < BITE[1]:                      # 豁口：中间最低，两边每皮缩进半块砖（砌墙塌下来的台阶）
            x1 = min(L / 2, x + BRICK / 2)
            t = 1 - abs((m - (BITE[0] + BITE[1]) / 2) / ((BITE[1] - BITE[0]) / 2))
            h = H - (H - BITE[2]) * min(1, t * 1.3)
            h = round((h - BASE_H) / COURSE) * COURSE + BASE_H
        else:                                          # 别处墙头只是零星缺一两块砖，不要像城垛一样整齐
            x1 = min(L / 2, x + BRICK * rng.choice((1, 2, 3, 4)))
            h = H - COURSE * rng.choice((0, 0, 0, 0, 0, 1))
        pts.append((x, x1, h))
        x = x1
    return pts


def build(rng):
    bm = bmesh.new()
    prof = top_profile(rng)
    # 正面轮廓（x, z）：底边 + 台阶状的墙头
    outline = [(-L / 2, BASE_H), (L / 2, BASE_H)]
    for x0, x1, h in reversed(prof):
        outline += [(x1, h), (x0, h)]
    # 去掉相邻同高的重复点
    clean = []
    for p in outline:
        if clean and abs(clean[-1][0] - p[0]) < 1e-6 and abs(clean[-1][1] - p[1]) < 1e-6:
            continue
        clean.append(p)
    front = [bm.verts.new((x, -T / 2, z)) for x, z in clean]
    back = [bm.verts.new((x, T / 2, z)) for x, z in clean]
    bm.faces.new(list(reversed(front)))
    bm.faces.new(back)
    n = len(clean)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[i], front[j], back[j], back[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.012, offset_type='OFFSET', segments=1, profile=0.5,
                    affect='EDGES', clamp_overlap=True)
    # 两面墙面切成网格（#301）：做旧记在顶点色里，要有顶点才记得住。只切墙面那两个平面，倒角和墙头的小面不动
    bm.normal_update()
    onface = lambda f: abs(f.normal.y) > 0.9 and abs(abs(f.calc_center_median().y) - T / 2) < 1e-3
    cuts = [((-L / 2 + GRID * k, 0, 0), (1, 0, 0)) for k in range(1, int(L / GRID - 1e-6) + 1)]
    cuts += [((0, 0, BASE_H + GRID * k), (0, 0, 1)) for k in range(1, int((H - BASE_H) / GRID - 1e-6) + 1)]
    for co, no in cuts:
        fs = [f for f in bm.faces if onface(f)]
        geom = set(fs) | {e for f in fs for e in f.edges} | {v for f in fs for v in f.verts}
        bmesh.ops.bisect_plane(bm, geom=list(geom), dist=1e-5, plane_co=co, plane_no=no)
    uvl = bm.loops.layers.uv.new('UVMap')
    done = set(bm.faces)                           # 到这里为止都是墙身（材质 0）
    # 水泥基座
    def box(x0, y0, z0, x1, y1, z1, bev=0.01):
        r = bmesh.ops.create_cube(bm, size=1.0)
        vs = r['verts']
        for v in vs:
            v.co = Vector(((x0 + x1) / 2 + v.co.x * (x1 - x0), (y0 + y1) / 2 + v.co.y * (y1 - y0), (z0 + z1) / 2 + v.co.z * (z1 - z0)))
        if bev:
            es = list({e for v in vs for e in v.link_edges})
            bmesh.ops.bevel(bm, geom=es, offset=bev, offset_type='OFFSET', segments=1, profile=0.5, affect='EDGES', clamp_overlap=True)
    box(-L / 2 - BASE_OUT, -T / 2 - BASE_OUT, 0, L / 2 + BASE_OUT, T / 2 + BASE_OUT, BASE_H, 0.02)
    for f in bm.faces:
        if f not in done:
            f.material_index = 1                   # 水泥基座
    done = set(bm.faces)
    # 豁口底下掉下来的砖（朝中场那面 +y）
    for k in range(6):
        x = rng.uniform(BITE[0] + 0.05, BITE[1] + 0.1)
        y = T / 2 + BASE_OUT + rng.uniform(0.05, 0.45)
        yaw = rng.uniform(0, math.pi)
        c, s = math.cos(yaw), math.sin(yaw)
        r = bmesh.ops.create_cube(bm, size=1.0)
        for v in r['verts']:
            lx, ly, lz = v.co.x * 0.215, v.co.y * 0.10, v.co.z * 0.065 + 0.0325
            v.co = Vector((x + lx * c - ly * s, y + lx * s + ly * c, lz + (0.065 if k == 5 else 0)))
        # 散砖贴一块砖面的图：每个面长边对着图的横向，按面的大小取图的一部分（图是 0.215 × 0.072 米的一块砖面）
        for f in {f for v in r['verts'] for f in v.link_faces}:
            f.material_index = 2
            lp = list(f.loops)
            if (lp[1].vert.co - lp[0].vert.co).length < (lp[2].vert.co - lp[1].vert.co).length:
                lp = lp[1:] + lp[:1]
            a = min(1.0, (lp[1].vert.co - lp[0].vert.co).length / 0.215); b_ = min(1.0, (lp[2].vert.co - lp[1].vert.co).length / 0.10)
            for l_, uv in zip(lp, ((0, 0), (a, 0), (a, b_), (0, b_))):
                l_[uvl].uv = uv
    me = bpy.data.meshes.new('brick_wall')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('brick_wall', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob, prof


def top_min(x0, x1, prof):
    """x0 ~ x1 这一段墙头最低多高"""
    return min(h for a, b_, h in prof if b_ > x0 and a < x1)


def face_point(face, u, z, off=0.0):
    """墙面上的点：face 'F' 朝中场（+y）、'B' 朝出生圈（-y）；u 是从外面正对这一面看、从左往右量的米数"""
    return Vector((L / 2 - u, T / 2 + off, z)) if face == 'F' else Vector((-L / 2 + u, -T / 2 - off, z))


def face_x(face, u):
    return L / 2 - u if face == 'F' else -L / 2 + u


def rect_uv(table, name, fu, fv):
    """图集里某一块（像素、左上角起）的 UV：fu 左 → 右、fv 下 → 上，都是 0 ~ 1"""
    x, y, w, h = table[name]
    W_, H_ = table['size']
    return ((x + fu * w) / W_, 1 - (y + (1 - fv) * h) / H_)


def tex_material(name, image, mode, rough=0.9):
    """贴片材质。mode：'MASK' 按透明度裁（弹坑、抹灰，边是硬的）、'BLEND' 半透明（盐渍）、'OPAQUE' 不透明（污渍，游戏里换成相乘）"""
    mat = bpy.data.materials.new(name)
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    t = N.image(image, ext='EXTEND')
    N.link(t.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value = rough
    if mode == 'MASK':
        N.link(N.math('ROUND', t.outputs['Alpha']), bs.inputs['Alpha'])       # 四舍五入：导出成 alphaMode MASK
        try:
            mat.blend_method = 'CLIP'; mat.alpha_threshold = 0.5
        except Exception:
            pass
    elif mode == 'BLEND':
        N.link(t.outputs['Alpha'], bs.inputs['Alpha'])
        try:
            mat.blend_method = 'BLEND'
        except Exception:
            pass
    return mat


def new_patch_object(name, parent):
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    def finish(mat):
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
        me.materials.append(mat)
        ob.parent = parent
        return ob
    return bm, uvl, finish


def build_patches(wall, prof):
    """污渍、破损、盐渍三个贴片物体（都挂在墙下面，游戏里跟着墙一起摆）。位置是写明的清单：
    不贴满，脏和破都有来由（#301 负责人定）——弹孔在朝中场那面齐胸高的一串，熏黑在豁口一带，流痕从墙头往下，返潮和盐渍贴着墙根"""
    rng = random.Random(SEED + 18)
    area = {'stain': 0.0, 'decal': 0.0, 'salt': 0.0}

    def zone(face, u0, u1):
        """这一段墙面露出来的范围（躲开倒角和墙头缺砖的台阶）"""
        xa, xb = sorted((face_x(face, u0), face_x(face, u1)))
        return BASE_H + 0.03, top_min(xa, xb, prof) - 0.03

    def quad(bm, uvl, kind, pts, uvs):
        f = bm.faces.new([bm.verts.new(p) for p in pts])
        for lp, uv in zip(f.loops, uvs):
            lp[uvl].uv = uv
        area[kind] += f.calc_area()

    # ---- 污渍（相乘）----
    sbm, suv, sdone = new_patch_object('stain', wall)

    def stain(face, name, u0, z0, u1, z1, flip=False):
        """(u0, z0) ~ (u1, z1) 的一片，超出墙面的部分裁掉（UV 跟着裁）"""
        za, zb = zone(face, u0, u1)
        a, b_, c, d = max(u0, 0.03), max(z0, za), min(u1, L - 0.03), min(z1, zb)
        if c - a < 0.05 or d - b_ < 0.05:
            return
        fu = lambda u: (u1 - u) / (u1 - u0) if flip else (u - u0) / (u1 - u0)
        fv = lambda z: (z - z0) / (z1 - z0)
        p0, p1 = face_point(face, a, b_, OFF_STAIN), face_point(face, c, b_, OFF_STAIN)
        dz = Vector((0, 0, d - b_))
        quad(sbm, suv, 'stain', [p0, p1, p1 + dz, p0 + dz],
             [rect_uv(STAINS, name, fu(a), fv(b_)), rect_uv(STAINS, name, fu(c), fv(b_)), rect_uv(STAINS, name, fu(c), fv(d)), rect_uv(STAINS, name, fu(a), fv(d))])

    aspect = lambda name: STAINS[name][2] / STAINS[name][3]
    # 流痕 (面, 图, 中心 u, 长)：从墙头往下
    for face, name, u, h in (('F', 'streak-algae', 0.45, 0.75), ('F', 'streak-water', 1.55, 0.95), ('F', 'streak-dirt', 2.75, 0.80),
                             ('B', 'streak-dirt', 1.05, 0.90), ('B', 'streak-water', 3.45, 0.85)):
        w = h * aspect(name) * rng.uniform(0.95, 1.15)
        top = zone(face, u - w / 2, u + w / 2)[1]
        stain(face, name, u - w / 2, top - h, u + w / 2, top, rng.random() < 0.5)
    # 返潮：贴着墙根，每面只一处（墙根整体发暗已经在顶点色里了，贴片盖住的地方要多画一遍，#301 比帧率时减的）
    for face, u in (('F', 0.75), ('B', 4.35)):
        w = rng.uniform(1.2, 1.5); h = rng.uniform(0.55, 0.75)
        stain(face, 'blotch-damp', u - w / 2, BASE_H + 0.03, u + w / 2, BASE_H + 0.03 + h, rng.random() < 0.5)
    # 熏黑：豁口一带（朝中场那面），从弹坑串的右头一直熏到豁口
    bu = L / 2 - (BITE[0] + BITE[1]) / 2
    stain('F', 'blotch-soot', bu - 0.80, 0.55, bu + 0.80, 2.15)
    # 背面只是旧：一块霉斑、一块脏水印
    stain('B', 'blotch-mould', 3.15, 0.18, 4.00, 1.03)
    stain('B', 'blotch-grime', 0.95, 0.65, 2.05, 1.75)
    stain_ob = sdone(tex_material('brick_wall_stain', os.path.join(TEXDIR, 'stain-atlas.webp'), 'OPAQUE', 1.0))

    # ---- 破损（按透明度裁）和盐渍（半透明）----
    dbm, duv, ddone = new_patch_object('decal', wall)
    tbm, tuv, tdone = new_patch_object('salt', wall)

    def plate(bm, uvl, kind, face, name, cu, cz, w, off, rot=0.0, flip=False):
        """中心 (cu, cz)、宽 w 的一片（高按图的比例），在墙面里转 rot；整片都要落在墙面里，放不下就报错"""
        x, y, iw, ih = ATLAS[name]
        h = w * ih / iw
        right = Vector((-1, 0, 0)) if face == 'F' else Vector((1, 0, 0))
        up = Vector((0, 0, 1))
        c, s = math.cos(rot), math.sin(rot)
        r, u_ = right * c + up * s, up * c - right * s
        ctr = face_point(face, cu, cz, off)
        cs = [ctr - r * w / 2 - u_ * h / 2, ctr + r * w / 2 - u_ * h / 2, ctr + r * w / 2 + u_ * h / 2, ctr - r * w / 2 + u_ * h / 2]
        za, zb = zone(face, cu - (abs(c) * w + abs(s) * h) / 2, cu + (abs(c) * w + abs(s) * h) / 2)
        assert all(za - 0.02 <= p.z <= zb + 0.02 and abs(p.x) <= L / 2 - 0.02 for p in cs), (name, face, cu, cz, [round(p.z, 2) for p in cs], zb)
        f0, f1 = (1, 0) if flip else (0, 1)
        quad(bm, uvl, kind, cs, [rect_uv(ATLAS, name, f0, 0), rect_uv(ATLAS, name, f1, 0), rect_uv(ATLAS, name, f1, 1), rect_uv(ATLAS, name, f0, 1)])

    # 还挂在墙上的抹灰 (面, 图, 中心 u, 中心高, 宽, 翻转)
    for face, name, u, z, w, flip in (('F', 'plaster-1', 0.95, 1.22, 1.20, False), ('F', 'plaster-3', 2.95, 0.52, 0.72, False), ('F', 'plaster-4', 4.45, 0.50, 0.40, True),
                                      ('B', 'plaster-2', 2.60, 1.02, 0.40, False), ('B', 'plaster-3', 4.15, 1.30, 0.70, True), ('B', 'plaster-4', 0.65, 1.30, 0.36, False)):
        plate(dbm, duv, 'decal', face, name, u, z, w, OFF_PLASTER, flip=flip)
    # 弹坑：只有朝中场那面，齐胸高的一串从中间打到右边（豁口那头），外加左边零星两三个 (图, 中心 u, 中心高, 宽)
    for i, (name, u, z, w) in enumerate((
            (1, 2.20, 1.06, 0.10), (6, 2.50, 1.19, 0.15), (2, 2.86, 1.02, 0.19), (1, 3.12, 1.24, 0.09), (3, 3.40, 1.05, 0.16),
            (4, 3.72, 1.30, 0.17), (1, 3.98, 1.12, 0.10), (5, 4.22, 0.90, 0.15),
            (4, 1.62, 0.84, 0.15), (1, 2.66, 1.50, 0.08))):
        plate(dbm, duv, 'decal', 'F', f'impact-{name}', u, z, w, OFF_IMPACT + (i % 3) * 0.0004, rot=rng.uniform(0, 2 * math.pi))
    # 盐渍（泛白）(面, 图, 中心 u, 中心高, 宽)：墙根上面一道、墙头底下往下淌的、零星的斑
    for face, name, u, z, w in (('F', 'salt-1', 2.05, 0.66, 0.95), ('F', 'salt-2', 1.95, 1.48, 0.80), ('F', 'salt-3', 3.55, 0.62, 0.70),
                                ('B', 'salt-4', 1.55, 0.64, 0.85), ('B', 'salt-3', 3.65, 0.60, 0.70), ('B', 'salt-2', 4.30, 1.48, 0.70)):
        plate(tbm, tuv, 'salt', face, name, u, z, w, OFF_SALT, flip=rng.random() < 0.5)
    atlas = os.path.join(TEXDIR, 'decal-atlas.webp')
    decal_ob = ddone(tex_material('brick_wall_decal', atlas, 'MASK', 0.9))
    salt_ob = tdone(tex_material('brick_wall_salt', atlas, 'BLEND', 1.0))
    print('PART 贴片：污渍 %.1f、破损 %.1f、盐渍 %.1f 平方米' % (area['stain'], area['decal'], area['salt']), flush=True)
    return [stain_ob, decal_ob, salt_ob]


def plain_material(name, rough=0.9):
    """墙身、基座导出用的材质：没有贴图，颜色接顶点色（导出成 COLOR_0）。游戏里按材质名换成平铺的砖 / 水泥（js/world.js 的 addTiled）"""
    mat = bpy.data.materials.new(name)
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    ca = N.n('ShaderNodeVertexColor'); ca.layer_name = 'Col'
    N.link(ca.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value = rough
    return mat


def loose_material():
    """散砖：一块砖面的图（从砖贴图里裁的）乘顶点色"""
    mat = bpy.data.materials.new('brick_wall_loose')
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial'); bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    t = N.image(os.path.join(TEXDIR, 'loose-brick.webp'), ext='EXTEND')
    N.link(t.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value = 0.9
    return mat


def vcol_wear(ob, hide=()):
    """做旧记进顶点色 Col（线性值，游戏里乘在平铺的砖 / 水泥 / 散砖的图上）：AO、大块的深浅、墙根返潮、墙头雨水冲黑、豁口一带熏黑、朝上的面落灰"""
    me = ob.data
    sc = bpy.context.scene
    bpy.ops.mesh.primitive_plane_add(size=40)            # 垫一块地面，墙根压暗
    gp = bpy.context.active_object
    ao = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
    me.color_attributes.active_color = ao
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 64
    for o in hide:
        o.hide_render = True
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    print('烘焙 AO → 顶点色', flush=True)
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS', use_clear=True)
    for o in hide:
        o.hide_render = False
    bpy.data.objects.remove(gp)
    sm = lambda a, b_, x: (lambda t: t * t * (3 - 2 * t))(max(0.0, min(1.0, (x - a) / (b_ - a))))
    kind = {}
    for p in me.polygons:
        for vi in p.vertices:
            kind[vi] = p.material_index
    col = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
    bite_c = Vector(((BITE[0] + BITE[1]) / 2, T / 2, BITE[2] + 0.05))
    for vi, v in enumerate(me.vertices):
        p = v.co
        a = 0.5 + 0.5 * min(1.0, ao.data[vi].color[0] * 1.2)
        k = kind.get(vi, 0)
        if k == 1:                                                                            # 水泥基座
            c = Vector(WEAR['footing']) * (1 + 0.12 * noise.noise(p * 1.3))
        elif k == 2:                                                                          # 散砖
            c = Vector(WEAR['loose']) * (1 + 0.10 * noise.noise(p * 5.0))
        else:
            c = Vector(WEAR['base']) * (1 + WEAR['big'] * noise.noise(p * 0.7 + Vector((3, 0, 5))))
            c *= 1 + WEAR['mottle'] * noise.noise(p * 2.6 + Vector((11, 4, 2)))                # 一块一块的深浅：旧墙的砖色不匀
            low = (1 - sm(BASE_H, 0.62, p.z)) * (0.7 + 0.3 * noise.noise(Vector((p.x * 1.9, p.y * 3, 2.0))))
            c = c.lerp(Vector(WEAR['damp']), 0.8 * max(0.0, low))                              # 墙根返潮
            rain = sm(1.25, 1.95, p.z) * max(0.0, 0.45 + 0.9 * noise.noise(Vector((p.x * 2.6, p.y * 3, 9.0))))
            c = c.lerp(Vector(WEAR['rain']), 0.55 * min(1.0, rain))                            # 墙头雨水冲黑，一段一段的
            if p.y > -0.02:                                                                    # 豁口一带熏黑（朝中场那面和墙头）
                c = c.lerp(Vector(WEAR['soot']), 0.8 * (1 - sm(0.2, 1.05, (p - bite_c).length)))
        if v.normal.z > 0.6:                                                                   # 朝上的面落灰
            c = c.lerp(Vector(WEAR['dust']), 0.35 + 0.25 * noise.noise(p * 4.0))
        c = c * a
        col.data[vi].color = (min(c.x, 1), min(c.y, 1), min(c.z, 1), 1.0)
    me.color_attributes.remove(me.color_attributes['ao'])
    me.color_attributes.active_color = me.color_attributes['Col']
    me.color_attributes.render_color_index = me.color_attributes.active_color_index


def main():
    lib.reset()
    rng = random.Random(SEED)
    ob, prof = build(rng)
    print('PART brick_wall 三角形', sum(len(p.vertices) - 2 for p in ob.data.polygons), '墙头最低 %.2f' % min(h for _, _, h in prof), flush=True)
    # 碰撞用的墙头轮廓：相邻同高的段并起来，[x0, x1, 高]（游戏里一段一个方块，豁口那里子弹能从上面过去）
    segs = []
    for x0, x1, h in prof:
        if segs and abs(segs[-1][2] - h) < 1e-6:
            segs[-1][1] = x1
        else:
            segs.append([x0, x1, h])
    ob['ds'] = json.dumps({'len': L, 'h': H, 'depth': T, 'low': round(min(h for _, _, h in prof), 3),
                           'top': [[round(a, 3), round(b, 3), round(h, 3)] for a, b, h in segs]})
    if GEO:
        m = bpy.data.materials.new('flat'); ob.data.materials.append(m)
        return
    for f in ob.data.polygons:
        f.use_smooth = False
    patches = build_patches(ob, prof)
    for m in (plain_material('brick_wall_base'), plain_material('brick_wall_footing', 0.95), loose_material()):
        ob.data.materials.append(m)
    vcol_wear(ob, hide=patches)
    objs = [ob] + patches
    for o in patches:
        print('PART', o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), '三角形', flush=True)
    lib.export_glb(objs, OUT, vcol=True, extras=True)
    print('WROTE', OUT, flush=True)


main()
