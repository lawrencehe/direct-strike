# 枪模加工的公共步骤（#238）：第一人称网格减面，另加一份给 NPC 用的低面数网格 lod。
# 各把枪的 build.py 在导出前调用：
#   sys.path.insert(0, os.path.dirname(HERE)); import gunlod
#   gunlod.decimate(物体, 比例)                 第一人称的零件减面（比例 1 不动）
#   gunlod.add_lod(集合, [零件名…], 目标面数)   把几个零件合成一个网格 lod 再减到目标三角面数
# lod 和第一人称的零件共用材质和贴图，不多下载贴图；游戏加载后把它摘出来给 NPC 用
# （js/gunmodel.js 的 loadGun / loadedGun）：NPC 离得远、还要再画一遍阴影，用不着第一人称那么多面。
import bpy, bmesh, mathutils


def tris(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


def decimate(ob, ratio):
    if ratio >= 1:
        return
    bpy.context.view_layer.update()
    bpy.context.view_layer.objects.active = ob
    mod = ob.modifiers.new('dec', 'DECIMATE')
    mod.ratio = ratio
    bpy.ops.object.modifier_apply(modifier=mod.name)


def add_lod(col, names, target):
    bm = bmesh.new()
    mats = []
    for n in names:
        ob = bpy.data.objects[n]
        me = ob.data.copy()
        me.transform(mathutils.Matrix.Translation(ob.location))   # 弹匣、枪机的原点挪过，放回原处
        remap = []
        for m in me.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        for p in me.polygons:
            p.material_index = remap[p.material_index] if remap else 0
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    out = bpy.data.meshes.new('lod')
    bm.to_mesh(out)
    bm.free()
    for m in mats:
        out.materials.append(m)
    ob = bpy.data.objects.new('lod', out)
    col.objects.link(ob)
    decimate(ob, min(1.0, target / max(1, tris(out))))
    print(f'RESULT: lod 三角面 {tris(ob.data)}（NPC 用）')
    return ob
