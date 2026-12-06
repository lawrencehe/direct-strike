# 油桶：把 Tripo 底模（raw/model.glb，在云盘；任务号 be421d3f，文字生成）修整成游戏用的母版（#98）。
#   blender -b --factory-startup --python assets-src/maps/yard/props/steel-drum/build.py
# 然后由 assets-src/maps/yard/props/build.sh drum 压缩到 assets/maps/yard/props/steel-drum.glb。
# 游戏里的碰撞仍是半径 0.3、高 0.9 的圆柱 / 方块（js/world.js 的 barrel、barrelLying），模型只管显示。
#
# 底模是一个完整的网格（没有碎片），自带 2048 的颜色 / ORM / 法线贴图。
# 这里只做：原点放底面中心，等比缩放到高 0.9 米（直径含桶箍约 0.61），重建成约 400 面的低模、贴图从高模烘过去（../rebake.py，#238）。
import bpy, os, sys
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import rebake
SRC = os.path.join(HERE, 'raw', 'model.glb')
OUT = os.path.join(HERE, 'steel-drum.glb')

BAKE = int(os.environ.get('BAKE', 1024))   # 烘出来的贴图边长
HEIGHT = 0.9          # 和地图里油桶的碰撞高度一样
TARGET_FACES = int(os.environ.get('FACES', 400))   # 地图上有 50 个（含卡车货斗），还要再画一遍阴影：面数压低保性能预算（#238，原来 1200）


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    ob = [o for o in bpy.data.objects if o.type == 'MESH'][0]
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    for o in list(bpy.data.objects):
        if o is not ob:
            bpy.data.objects.remove(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.name = ob.data.name = 'steel_drum'

    me = ob.data
    lo = Vector([min(v.co[k] for v in me.vertices) for k in range(3)])
    hi = Vector([max(v.co[k] for v in me.vertices) for k in range(3)])
    s = HEIGHT / (hi.z - lo.z)
    cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    for v in me.vertices:
        v.co = Vector((v.co.x - cx, v.co.y - cy, v.co.z - lo.z)) * s

    # 减面：重建一张连续的低模，再把贴图从高模烘过去（rebake.py，#238）。直接 Decimate 会沿贴图接缝裂开
    d = ob.dimensions.copy()
    ob = rebake.lowpoly_bake(ob, 'steel_drum', TARGET_FACES, BAKE)

    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True,
                              export_apply=True, export_image_format='AUTO')
    print('WROTE', OUT)


main()
