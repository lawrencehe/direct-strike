# 战术士兵：Tripo 绑骨检查判"不能绑"，先合并重复顶点、删零碎几何再检查（#222）
# blender -b --python clean.py  → raw/clean.glb
import bpy, bmesh, os
HERE = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'raw', 'inbox-original.glb'))
for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    bm = bmesh.new(); bm.from_mesh(o.data)
    n0 = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(o.data); bm.free()
    print('顶点', n0, '→', len(o.data.vertices))
bpy.ops.export_scene.gltf(filepath=os.path.join(HERE, 'raw', 'clean.glb'), export_format='GLB', export_image_format='JPEG', export_jpeg_quality=92)
