# ============================================================
# 出生点的砖墙（#283）：BW1、BW2（原来叫 SB4、SB6）原来是 2 米高的沙袋墙，负责人觉得这么薄这么高的沙袋墙现实里站不住，换成砖墙。
#   blender -b --factory-startup --python assets-src/maps/yard/props/brick-wall/build.py
#   GEO=1 只建几何；TEX=1024 烘小图；PREVIEW=目录 渲染预览图
# 然后由 assets-src/maps/yard/props/build.sh brick 压缩到 assets/maps/yard/props/brick-wall.glb。
#
# 卡车那套（#268）：形体是代码建的厚板，外露的棱倒角；砖面是 Poly Haven 的 red_bricks_04（CC0）按真实尺寸铺，
#   两面墙面的颜色是 codex 生成的整面照片级贴图（#283 负责人要"更旧、更有废弃感"，代码画的不够；提示词在 ref/gen/，原图在 raw/ref-gen/codex/，
#   处理过的在 ref/tex/）：朝中场那面（+y）挨过枪——弹孔串、崩掉的砖面、一大片爆炸熏黑、剥落的抹灰、泛白的盐渍、雨水黑印、墙根返潮；
#   朝出生圈那面（-y）只是旧，没有弹孔和熏黑。墙头、两头、基座用 Poly Haven 的 red_bricks_04 平铺加程序做旧。
#   凹凸：墙面贴图的明暗当高度（灰缝、坑是暗的）。烘成一张自己的贴图（颜色 / 粗糙度 / 法线）。
#   - 墙头不齐：按一块砖的长度零星缺砖，靠 -x 那头塌了个台阶状的豁口（最低 1.70，仍高过站着的眼睛 1.6），和正面贴图里的爆炸熏黑对上；
#   - 豁口底下的地上散着几块掉下来的砖；底下一道水泥基座。
# 坐标（Blender）：x 沿墙、y 墙厚、z 高；原点在占地中心、底面高度 0。游戏里碰撞是一整块方块（js/world.js 的 brickWall）。
# ============================================================
import bpy, bmesh, sys, os, math, random, json
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import lib

GEO = os.environ.get('GEO') == '1'
TEX = int(os.environ.get('TEX', 2048))
PREVIEW = os.environ.get('PREVIEW')
OUT = os.path.join(HERE, 'brick-wall.glb')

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
    me = bpy.data.meshes.new('brick_wall')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('brick_wall', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob, prof


def material():
    """烘焙用的程序材质：砖 + 有重点的做旧"""
    mat = bpy.data.materials.new('brick_src')
    N = lib.Nodes(mat)
    out = N.n('ShaderNodeOutputMaterial')
    bs = N.n('ShaderNodeBsdfPrincipled')
    N.link(bs.outputs[0], out.inputs['Surface'])
    tex = lib.polyhaven('red_bricks_04')
    co = N.scaled_obj(1 / 2.5)                         # 一张图 2.5 米
    d = N.image(tex['diff'], co, box=True)
    r = N.image(tex['rough'], co, 'Non-Color', box=True)
    nimg = N.image(tex['nor'], co, 'Non-Color', box=True)
    tc = N.n('ShaderNodeTexCoord')
    sep = N.n('ShaderNodeSeparateXYZ'); N.link(tc.outputs['Object'], sep.inputs[0])
    z, y = sep.outputs['Z'], sep.outputs['Y']
    geo = N.n('ShaderNodeNewGeometry')
    nsep = N.n('ShaderNodeSeparateXYZ'); N.link(geo.outputs['Normal'], nsep.inputs[0])
    obj = tc.outputs['Object']
    col = d.outputs['Color']
    col = N.mix(0.18, col, (0.32, 0.27, 0.24, 1), 'MIX')   # 旧砖：压掉一点饱和度（压多了墙头、两头发灰发白，和两面墙皮的红砖对不上）
    # 散落的砖（豁口底下地上那几块）：一块就是一整块红砖，不用 2.5 米一张的砖墙贴图（会印上灰缝，加上落灰整块发白）
    loose = N.math('GREATER_THAN', N.math('ABSOLUTE', y), T / 2 + BASE_OUT + 0.02)
    col = N.mix(loose, col, N.ramp(N.noise(obj, 9.0), 0.3, 0.7, (0.10, 0.038, 0.026, 1), (0.21, 0.085, 0.055, 1)))
    # 水泥基座：深灰的旧水泥，不是砖（原来套着砖墙贴图又被墙头落灰刷成一圈白边）
    base = N.math('MULTIPLY', N.math('LESS_THAN', z, BASE_H + 0.002), N.math('SUBTRACT', 1.0, loose))
    col = N.mix(base, col, N.ramp(N.noise(obj, 4.0), 0.3, 0.7, (0.065, 0.062, 0.056, 1), (0.14, 0.135, 0.12, 1)))
    # 墙根返潮发暗（两面都有）
    damp = N.math('MULTIPLY', N.ramp(z, 0.0, 0.55, (1, 1, 1, 1), (0, 0, 0, 1)).node.outputs[0] if False else N.bw(N.ramp(z, 0.12, 0.6, (1, 1, 1, 1), (0, 0, 0, 1))),
                  N.noise(obj, 3.0), clamp=True)
    col = N.mix(N.math('MULTIPLY', damp, 1.4, clamp=True), col, (0.16, 0.12, 0.09, 1), 'MULTIPLY')
    col = N.mix(N.math('MULTIPLY', damp, 0.5, clamp=True), col, (0.30, 0.25, 0.19, 1))
    # 雨水从墙头往下流的脏印（竖条噪声，越靠上越重）
    sco = N.scaled_obj((14.0, 14.0, 0.8))
    streak = N.math('MULTIPLY', N.bw(N.ramp(N.noise(sco, 1.0, 2.0), 0.45, 0.7)), N.bw(N.ramp(z, 0.8, 1.95)), clamp=True)
    col = N.mix(N.math('MULTIPLY', streak, 0.55), col, (0.14, 0.12, 0.10, 1), 'MULTIPLY')
    # 墙头、基座顶、散砖顶上落一点灰（朝上的面）：只是斑驳的一层、颜色是土灰，盖不住砖色。
    # 原来是 0.55 的浅米色整片盖上去，墙头、墙根一圈、散砖在游戏里都是白的（负责人反馈）
    up = N.math('GREATER_THAN', nsep.outputs['Z'], 0.6)
    col = N.mix(N.math('MULTIPLY', N.math('MULTIPLY', up, N.noise(obj, 6.0), clamp=True), 0.45), col, (0.19, 0.165, 0.14, 1))
    # 弹坑不在节点里做（程序噪声打出来的坑太规整），烘完以后在颜色贴图上一个个画（paint_impacts）
    # 豁口一带熏黑（朝中场那面）
    bite_c = ((BITE[0] + BITE[1]) / 2, T / 2, BITE[2] + 0.1)
    dv = N.n('ShaderNodeVectorMath', operation='DISTANCE')
    N.link(obj, dv.inputs[0]); dv.inputs[1].default_value = bite_c
    soot = N.math('MULTIPLY', N.bw(N.ramp(dv.outputs['Value'], 0.15, 0.85, (1, 1, 1, 1), (0, 0, 0, 1))), N.noise(obj, 5.0), clamp=True)
    soot = N.math('MULTIPLY', soot, 2.2, clamp=True)
    col = N.mix(soot, col, (0.06, 0.05, 0.045, 1))
    # 两面墙面：codex 生成的整面贴图，按物体坐标对上去（从外面看过去图是正的：+y 那面图的左边是 +x）
    ny = nsep.outputs['Y']
    face = N.math('GREATER_THAN', N.math('ABSOLUTE', ny), 0.7)
    wall = N.math('GREATER_THAN', z, BASE_H - 0.005)
    front = N.math('GREATER_THAN', ny, 0.0)
    sx = sep.outputs['X']
    v = N.math('DIVIDE', N.math('SUBTRACT', z, BASE_H), H - BASE_H)
    def wall_img(name, flip):
        u = N.math('DIVIDE', N.math('SUBTRACT', L / 2, sx) if flip else N.math('ADD', sx, L / 2), L)
        uv = N.n('ShaderNodeCombineXYZ'); N.link(u, uv.inputs[0]); N.link(v, uv.inputs[1])
        t = N.image(os.path.join(HERE, 'ref', 'tex', name + '.webp'), ext='EXTEND')
        N.link(uv.outputs[0], t.inputs['Vector'])
        return t.outputs['Color']
    fimg, bimg = wall_img('wall-front', True), wall_img('wall-back', False)
    wimg = N.mix(front, bimg, fimg)
    on = N.math('MULTIPLY', face, wall)
    col = N.mix(on, col, wimg)
    N.link(col, bs.inputs['Base Color'])
    lum = N.bw(wimg)
    rough = N.math('MAXIMUM', r.outputs['Color'], N.math('MULTIPLY', soot, 0.95))
    rough = N.mix(on, rough, (0.9, 0.9, 0.9, 1))
    N.link(rough, bs.inputs['Roughness'])
    nm = N.n('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 1.0
    N.link(nimg.outputs['Color'], nm.inputs['Color'])
    bp = N.n('ShaderNodeBump'); bp.inputs['Distance'].default_value = 0.01
    N.link(N.math('MULTIPLY', on, 1.0), bp.inputs['Strength']); N.link(lum, bp.inputs['Height'])
    N.link(nm.outputs['Normal'], bp.inputs['Normal'])
    N.link(bp.outputs[0], bs.inputs['Normal'])
    return mat


def render_previews(outdir):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = int(os.environ.get('SPP', 32))
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1200, 800
    sc.view_settings.exposure = -2.4
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    sky = w.node_tree.nodes.new('ShaderNodeTexSky')
    try:
        sky.sun_elevation = math.radians(38); sky.sun_rotation = math.radians(30)
    except Exception:
        pass
    w.node_tree.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.3
    bpy.ops.mesh.primitive_plane_add(size=80)
    g = bpy.data.materials.new('g'); g.use_nodes = True
    g.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.12, 0.12, 0.11, 1)
    bpy.context.active_object.data.materials.append(g)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    views = {'mid': ((2.5, 7.5, 1.7), (0.3, 0, 1.0), 32),        # 从中场那面看
             'close': ((2.6, 2.6, 1.6), (1.6, 0, 1.4), 32),      # 豁口和弹坑
             'spawn': ((-3, -6.5, 1.7), (0, 0, 1.0), 32)}         # 出生圈那面
    for name, (pos, tgt, lens) in views.items():
        cam.location = pos; cam.data.lens = lens
        cam.rotation_euler = (Vector(tgt) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(outdir, name + '.png')
        bpy.ops.render.render(write_still=True)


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
    else:
        lib.uv_unwrap(ob, 0.006)
        src = material()
        ob.data.materials.append(src)
        imgs = {k: lib.new_image('brick_wall_' + k, TEX, data=(k != 'diff')) for k in ('diff', 'rough', 'nor')}
        p_d = lib.bake(ob, src, 'DIFFUSE', imgs['diff'], 8)
        p_r = lib.bake_value(ob, src, src.node_tree.nodes['Principled BSDF'].inputs['Roughness'].links[0].from_socket, imgs['rough'])
        p_n = lib.bake(ob, src, 'NORMAL', imgs['nor'], 8)
        fin = lib.final_material('brick_wall', p_d, p_r, p_n)
        ob.data.materials.clear(); ob.data.materials.append(fin)
        lib.export_glb([ob], OUT)
        # 导出时 extras 要带上（lib.export_glb 不带）：重新导出一次
        bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
        bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_extras=True,
                                  export_animations=False, export_skins=False, export_yup=True, export_image_format='AUTO', export_apply=True)
        print('WROTE', OUT, flush=True)
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True)
        render_previews(PREVIEW)


main()
