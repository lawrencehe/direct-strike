# ============================================================
# 从旧的中央平台（Tripo 生成，#72）里取出伪装网棚，存成新平台用的 ref/canopy-tripo.glb（#283）。
# 负责人觉得旧平台的顶棚好看（破洞多、形状不规则），代码建的网太规整；破洞是真的几何，不是贴图透明。
# 和卡车取 Tripo 底模里的篷布一样（#268）：不重新生成、不花积分。
#   1. 取旧的游戏用 glb：git show e8b29e2:assets/maps/yard/props/central-platform.glb > old.glb
#   2. node tools/mapkit/decode-props.mjs（解开 meshopt 压缩，贴图 2048）得到普通 glb
#   3. blender -b --factory-startup --python assets-src/maps/yard/props/central-platform/extract_canopy.py -- <普通 glb>
# 做的事：只留 canopy 节点，去掉四角往下伸的桩子尖（z < 3.52），原点挪到网的中心、网顶 z = 0，
# 新展一套 UV、把颜色和法线从原来那张整平台共用的 Tripo 贴图烘成网自己的 1024 贴图（原图里只有一小块是网）。
# ============================================================
import bpy, bmesh, sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import lib
SRC = sys.argv[sys.argv.index('--') + 1]
OUT = os.path.join(HERE, 'ref', 'canopy-tripo.glb')
TEX = 1024

lib.reset()
bpy.ops.import_scene.gltf(filepath=SRC)
ob = bpy.data.objects['canopy']
for o in list(bpy.data.objects):
    if o is not ob:
        bpy.data.objects.remove(o)
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bm = bmesh.new(); bm.from_mesh(ob.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if min(v.co.z for v in f.verts) < 3.52], context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]; zt = max(v.co.z for v in bm.verts)
cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
for v in bm.verts:
    v.co.x -= cx; v.co.y -= cy; v.co.z -= zt
bm.to_mesh(ob.data); bm.free()
src_mat = ob.data.materials[0]
# 原来的贴图按原来的 UV 取（显式接 UV 节点），新的 UV 当烘焙目标
nt = src_mat.node_tree
uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = ob.data.uv_layers[0].name
for n in nt.nodes:
    if n.type == 'TEX_IMAGE':
        nt.links.new(uvn.outputs[0], n.inputs['Vector'])
new = ob.data.uv_layers.new(name='bake')
ob.data.uv_layers.active = new
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004)
bpy.ops.uv.pack_islands(margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')
diff = lib.bake(ob, src_mat, 'DIFFUSE', lib.new_image('canopy_diff', TEX), 8)
nor = lib.bake(ob, src_mat, 'NORMAL', lib.new_image('canopy_nor', TEX, data=True), 8)
ob.data.uv_layers.remove(ob.data.uv_layers[0])
fin = lib.final_material('canopy', diff, os.path.join(lib.OUT, 'canopy_rough.png') if False else diff, nor)
# 粗糙度：网是布，一律 0.95（不要原来的 ORM）
bs = next(n for n in fin.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
for l in list(bs.inputs['Roughness'].links):
    fin.node_tree.links.remove(l)
bs.inputs['Roughness'].default_value = 0.95
fin.use_backface_culling = False
ob.data.materials.clear(); ob.data.materials.append(fin)
ob.name = 'canopy'
print('CANOPY', len(ob.data.polygons), 'faces', round(max(xs) - min(xs), 2), 'x', round(max(ys) - min(ys), 2), flush=True)
lib.export_glb([ob], OUT)
