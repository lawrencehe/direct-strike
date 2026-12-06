# 高模 → 低模重新烘贴图（#238）：Tripo 的底模顶点在贴图接缝处是断开的（弹药箱更是 200 多块碎片），
# 直接 Decimate 减到几百面会沿接缝裂开、碎成片。这里换一个做法：
#   1. 高模体素重建成一张连续的外壳（Remesh），只留最外面那层，再 Decimate 到目标面数——轮廓还在，不会裂；
#      碎片汤重建不出一张壳，方盒子这类凸的东西用凸包（shape='hull'）；
#   2. 低模重新展 UV；
#   3. 颜色、粗糙度 / 金属度、法线从高模烘到低模上（Cycles，selected to active），细节都在贴图里。
# 用法：import rebake; low = rebake.lowpoly_bake(hi, 'ammo_crate', faces=400, size=2048)，返回低模物体（高模已删）。
import bpy, bmesh
import numpy as np


def _apply(ob, mod):
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier=mod.name)


def _outer_shell(ob):
    """体素重建后可能有里外两层（底模是薄壳、有缝时）：只留包围盒最大的那个连通块"""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    seen, comps = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, comp = [v], []
        seen.add(v.index)
        while stack:
            x = stack.pop(); comp.append(x)
            for e in x.link_edges:
                o = e.other_vert(x)
                if o.index not in seen:
                    seen.add(o.index); stack.append(o)
        comps.append(comp)
    def vol(comp):
        co = np.array([v.co[:] for v in comp]); d = co.max(0) - co.min(0)
        return float(d[0] * d[1] * d[2])
    keep = max(comps, key=vol)
    drop = [v for c in comps if c is not keep for v in c]
    if drop:
        bmesh.ops.delete(bm, geom=drop, context='VERTS')
    print('SHELL', len(comps), 'components, kept', len(keep), 'verts')
    bm.to_mesh(ob.data); bm.free()


def _image(name, size, data):
    img = bpy.data.images.new(name, size, size, alpha=False)
    if data:
        img.colorspace_settings.name = 'Non-Color'
    return img


def _hull(ob):
    """凸包：方盒子这类凸的东西用。碎片汤（一块块不相连的薄片）体素重建不出一张壳，凸包不怕"""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    r = bmesh.ops.convex_hull(bm, input=bm.verts[:])
    keep = {e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)}
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in keep], context='VERTS')
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in set(r['geom'])], context='FACES')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(ob.data); bm.free()


def lowpoly_bake(hi, name, faces, size, voxel=None, ray=None, samples=4, shape='voxel'):
    sc = bpy.context.scene
    dim = max(hi.dimensions)
    voxel = voxel or dim / 120
    ray = ray or dim * 0.04

    # 1. 低模：体素重建 → 外壳 → 减面
    low = bpy.data.objects.new(name, hi.data.copy())
    low.data.name = name
    sc.collection.objects.link(low)
    low.data.materials.clear()
    if shape == 'hull':
        _hull(low)
    else:
        m = low.modifiers.new('rm', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = voxel; m.adaptivity = 0
        _apply(low, m)
        _outer_shell(low)
    tris = sum(len(p.vertices) - 2 for p in low.data.polygons)
    m = low.modifiers.new('dec', 'DECIMATE'); m.ratio = min(1.0, faces / max(1, tris))
    _apply(low, m)
    m = low.modifiers.new('tri', 'TRIANGULATE')
    _apply(low, m)
    for p in low.data.polygons:
        p.use_smooth = shape != 'hull'   # 方盒子保持硬边

    # 2. 展 UV
    for o in sc.collection.objects:
        o.select_set(o is low)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.01)
    bpy.ops.object.mode_set(mode='OBJECT')

    # 3. 烘焙。颜色和 ORM 用自发光烘（原图的颜色原样搬过来，不受光照、金属度影响），法线用高模原来的材质烘
    src = hi.data.materials[0]
    nt = src.node_tree
    bsdf = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]
    out = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
    def tex_of(sock):
        n = bsdf.inputs[sock].links[0].from_node if bsdf.inputs[sock].links else None
        while n is not None and n.type != 'TEX_IMAGE':
            ins = [l.from_node for i in n.inputs for l in i.links]
            n = ins[0] if ins else None
        return n
    col_tex, orm_tex = tex_of('Base Color'), tex_of('Roughness')

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    lnt = mat.node_tree
    low.data.materials.append(mat)
    imgs = {'col': _image(name + '_col', size, False), 'orm': _image(name + '_orm', size, True), 'nor': _image(name + '_nor', size, True)}
    target = lnt.nodes.new('ShaderNodeTexImage')
    lnt.nodes.active = target

    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = samples
    bk = sc.render.bake
    bk.use_selected_to_active = True; bk.use_cage = False
    bk.cage_extrusion = ray; bk.max_ray_distance = ray * 2; bk.margin = 16
    hi.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low

    surf = out.inputs['Surface'].links[0].from_socket
    emit = nt.nodes.new('ShaderNodeEmission')
    for key, tex in (('col', col_tex), ('orm', orm_tex)):
        if tex is None:
            continue
        nt.links.new(tex.outputs['Color'], emit.inputs['Color'])
        nt.links.new(emit.outputs['Emission'], out.inputs['Surface'])
        target.image = imgs[key]
        bpy.ops.object.bake(type='EMIT')
        print('BAKED', name, key)
    nt.links.new(surf, out.inputs['Surface'])
    target.image = imgs['nor']
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT')
    print('BAKED', name, 'nor')

    # 低模的材质：颜色 / ORM（G 粗糙度、B 金属度）/ 法线
    lnt.nodes.remove(target)
    lb = [n for n in lnt.nodes if n.type == 'BSDF_PRINCIPLED'][0]
    def node(img):
        t = lnt.nodes.new('ShaderNodeTexImage'); t.image = img; return t
    lnt.links.new(node(imgs['col']).outputs['Color'], lb.inputs['Base Color'])
    if orm_tex is not None:
        sep = lnt.nodes.new('ShaderNodeSeparateColor')
        lnt.links.new(node(imgs['orm']).outputs['Color'], sep.inputs['Color'])
        lnt.links.new(sep.outputs['Green'], lb.inputs['Roughness'])
        lnt.links.new(sep.outputs['Blue'], lb.inputs['Metallic'])
    nm = lnt.nodes.new('ShaderNodeNormalMap')
    lnt.links.new(node(imgs['nor']).outputs['Color'], nm.inputs['Color'])
    lnt.links.new(nm.outputs['Normal'], lb.inputs['Normal'])
    for img in imgs.values():
        img.pack()

    bpy.data.objects.remove(hi)
    print('PART', name, len(low.data.polygons), 'faces', 'size', tuple(round(x, 3) for x in low.dimensions))
    return low
