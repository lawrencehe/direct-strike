"""从仓储站碰撞体导出灰盒。仓库根目录运行 blender -b -P assets-src/maps/depot/build.py。"""
import json
from pathlib import Path
import bpy

root = Path(__file__).resolve().parents[3]
level = json.loads((root / 'maps/depot.json').read_text())
layout = level['layout']
bpy.ops.wm.read_factory_settings(use_empty=True)
# 游戏坐标的 y 是底面高度，Blender 以 Z 为高。按材质合并，减少绘制次数。
for name, rgb in [('concrete', (.29, .30, .28)), ('concreteDark', (.13, .16, .15)),
                  ('metalDark', (.06, .08, .08))]:
    vertices, faces = [], []
    for o in layout['objects']:
        if o.get('model') != 'depotBuilding' or o.get('material') != name:
            continue
        x, y, z = o['pos']
        w, h, d = o['size']
        base = len(vertices)
        for height in (y, y+h):
            for u, v in ((-1,-1), (1,-1), (1,1), (-1,1)):
                vertices.append((x+u*w/2, -z+v*d/2, height))
        for face in [(3,2,1,0), (4,5,6,7), (0,1,5,4), (1,2,6,5), (2,3,7,6), (3,0,4,7)]:
            faces.append([base+i for i in face])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mat = bpy.data.materials.new('depot_' + name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*rgb, 1)
    shader.inputs['Roughness'].default_value = .88
    mesh.materials.append(mat)
    bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))
bpy.ops.export_scene.gltf(filepath=str(root / 'assets/maps/depot/props/depot.glb'), export_format='GLB')

# 旧客户端的开发者模式只能载入单个 JSON，使用相同方块和货场自带的材质。
# 仅供本地试玩，正式地图用上面的合并网格。
import sys
sys.path.insert(0, str(root / 'tools/mapkit'))
from ds_mapkit.mapformat import dumps

del level['models']['depotBuilding']
# 旧客户端没有单梯平台，用 M1 自带的碰撞方块显示台面和东梯，避免载入双梯模型。
del level['models']['centralPlatform']
layout['objects'] = [o for o in layout['objects'] if o['id'] != 'M2']
for o in layout['objects']:
    if o.get('model') == 'depotBuilding':
        del o['model']
        o['type'] = 'box'
(root / 'assets-src/maps/depot/depot-play.json').write_text(dumps(level))
