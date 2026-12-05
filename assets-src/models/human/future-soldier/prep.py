# 未来士兵：Tripo 原始模型 480 万面，先减面再交给 Tripo 绑骨（#222）
# blender -b --python prep.py  → raw/decimated.glb
import bpy, os
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'raw', 'inbox-original.glb')
DST = os.path.join(HERE, 'raw', 'decimated.glb')
TARGET = 20000
ROT_Z = -90    # 绕竖轴转的角度（度），让正面朝前  # 目标三角面数，和 tactical-soldier（1.9 万）同一档

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in meshes:
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    # 先粗减到约 40 万面，再减到目标，一步减 99.6% 容易塌
    for target in (400000, TARGET):
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        if tris <= target: continue
        m = o.modifiers.new('dec', 'DECIMATE')
        m.decimate_type = 'COLLAPSE'
        m.ratio = target / tris
        m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m.name)
    print('减面后三角面:', sum(len(p.vertices) - 2 for p in o.data.polygons))
# 原始模型面朝 +X、原点在身体中间：转到和另外两个士兵一样面朝前（Blender -Y，glTF +Z），脚底放到地面
import math, mathutils
for o in meshes:
    # 直接改网格顶点（glTF 导入的物体是四元数旋转，改物体变换再 apply 不可靠）
    o.data.transform(mathutils.Matrix.Rotation(math.radians(ROT_Z), 4, 'Z'))
    zmin = min(v.co.z for v in o.data.vertices)
    o.data.transform(mathutils.Matrix.Translation((0, 0, -zmin)))
    o.data.update()
    print('旋转后包围盒 X', round(min(v.co.x for v in o.data.vertices),3), round(max(v.co.x for v in o.data.vertices),3),
          'Y', round(min(v.co.y for v in o.data.vertices),3), round(max(v.co.y for v in o.data.vertices),3))
# 贴图缩到 2K，上传体积小一些（进游戏还会再缩）
for img in bpy.data.images:
    if img.size[0] > 2048:
        img.scale(2048, 2048)
bpy.ops.export_scene.gltf(filepath=DST, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=92)
print('导出', DST)
