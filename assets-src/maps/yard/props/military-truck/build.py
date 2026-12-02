# 军用卡车：把 Tripo 底模（raw/model.glb，在云盘；任务号见 tripo.json，四视角生成）修整成游戏用的母版（#155）。
#   blender -b --factory-startup --python assets-src/maps/yard/props/military-truck/build.py
# 然后由 assets-src/maps/yard/props/build.sh truck 压缩到 assets/maps/yard/props/military-truck.glb。
#
# 参考图：codex 以 ref/sheet.jpeg（负责人给的多视角图）+ ref/back-src.jpeg（补的后视图）为风格基准重新生成的平光五视图 ref/front|left|back|right|top.jpg，
# 前左后右四张喂给 Tripo（开 delight，#173）。第一版底模 raw/model-v1-54bd7297.glb（tripo-v1.json）是直接裁原图生成的，光照烘进了贴图（#169）。
# 底模是许多互不相连的碎片共用一张 4K 贴图（颜色 / ORM / 法线），面数约 1.9 万，不减面（碎片很多，减面容易破）。
# 这里只做：车头转到 Blender +Y（游戏里的北，-z），等比缩放到车长 7.2 米（参考 ZIL-131：长 7.04、高 2.98），
# 原点放底面中心；再打射线量出货斗、车轮等尺寸打印出来（MEASURE），world.js 的碰撞和货物按这些数摆。
#
# 游戏里模型只管显示（js/world.js 的 truck）：挡人是一个大方块，挡子弹是几块看不见的方块（篷布打不穿，负责人定的），
# 货斗里的货（弹药箱、油桶模型 + 一块暗色的"货堆"）也在 world.js 里摆，不烘进这个模型，省得多下一份贴图。
import bpy, bmesh, math, os
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'raw', 'model.glb')
OUT = os.path.join(HERE, 'military-truck.glb')

LENGTH = 7.2      # 车长（米）；高、宽等比，得到高 3.13、车身宽约 2.5、连后视镜 2.7

# 贴图修正（负责人反映车头等处发白）：Tripo 把参考图里的光照画进了颜色贴图，朝上的面（发动机罩、驾驶室顶、篷布顶）
# 颜色亮度 0.57～0.62，侧面只有 0.14～0.29，游戏里太阳再从上面一照就发白；篷布顶粗糙度只有 0.38，帆布反光像塑料。
# 根子是生成时没开 delight（去光照，tripo.json 里 "delight": false）；以后生成带上 -p delight=true（/tripo skill），这里是给这份底模补救。
# 颜色：亮度（sRGB 值）超过 KNEE 的部分按 SLOPE 压缩，暗处不动，色相不变；"718" 的白字会跟着变灰白，像旧漆。
# 粗糙度：线性抬到 ROUGH_MIN ~ 1；金属度乘 METAL_SCALE（锈和旧漆不该反光）。
COLOR_KNEE = 0.25
COLOR_SLOPE = 0.30
ROUGH_MIN = 0.55
METAL_SCALE = 0.5
# 颜色压缩只给烘进了光照的底模用。现在的底模（#173，参考图平光、生成时开了 delight）顶面和侧面一样亮（albedo 渲染：顶 0.38 / 侧 0.36，
# 旧底模是 0.43 / 0.19），不压；粗糙度和金属度照样修。
FIX_COLOR = False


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
    ob.name = ob.data.name = 'military_truck'

    # Tripo 导出时车头朝 +X：转 90° 到 +Y，再居中、落地、缩放
    me = ob.data
    me.transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))
    lo = Vector([min(v.co[k] for v in me.vertices) for k in range(3)])
    hi = Vector([max(v.co[k] for v in me.vertices) for k in range(3)])
    s = LENGTH / (hi.y - lo.y)
    cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    for v in me.vertices:
        v.co = Vector((v.co.x - cx, v.co.y - cy, v.co.z - lo.z)) * s
    me.update()

    measure(ob)
    fix_textures()
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True,
                              export_apply=True, export_image_format='AUTO')
    print('PART military_truck', len(me.polygons), 'faces', 'size', tuple(round(x, 3) for x in ob.dimensions))
    print('WROTE', OUT)


def fix_textures():
    import numpy as np
    for img in bpy.data.images:
        if not img.size[0]:
            continue
        kind = img.name.split('_')[0]
        if kind not in ('Color', 'ORM'):
            continue
        a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
        img.pixels.foreach_get(a)
        a = a.reshape(-1, 4)
        if kind == 'Color' and not FIX_COLOR:
            continue
        if kind == 'Color':
            lum = a[:, 0] * 0.2126 + a[:, 1] * 0.7152 + a[:, 2] * 0.0722
            new = np.where(lum > COLOR_KNEE, COLOR_KNEE + (lum - COLOR_KNEE) * COLOR_SLOPE, lum)
            k = np.where(lum > 1e-4, new / np.maximum(lum, 1e-4), 1.0)
            a[:, :3] *= k[:, None]
            print('FIX color mean %.3f -> %.3f' % (lum.mean(), new.mean()))
        else:   # ORM：R 遮蔽、G 粗糙度、B 金属度
            r0 = a[:, 1].mean()
            a[:, 1] = ROUGH_MIN + (1 - ROUGH_MIN) * a[:, 1]
            a[:, 2] *= METAL_SCALE
            print('FIX rough mean %.2f -> %.2f' % (r0, a[:, 1].mean()))
        img.pixels.foreach_set(a.ravel())
        img.update()
        img.pack()   # 改过的像素重新打包，导出时用新图


def measure(ob):
    """打印游戏里摆碰撞和货物要用的尺寸。坐标是 Blender 的（x 宽、y 车长朝车头、z 高），
    换成游戏里车的局部坐标：x 不变，y = z，z = -y。"""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bvh = BVHTree.FromBMesh(bm)
    vs = [v.co.copy() for v in bm.verts]

    def hit(o, d):
        h = bvh.ray_cast(Vector(o), Vector(d), 20)
        return h[0]

    def med(xs):
        xs = sorted(x for x in xs if x is not None)
        return round(xs[len(xs) // 2], 2) if xs else None

    # 货斗：从货斗中间高度往下 / 往上打，得到地板和篷布内面
    floor = med([(hit((x, y, 1.9), (0, 0, -1)) or Vector((0, 0, -9))).z for x in (-0.6, 0, 0.6) for y in (-3, -2.4, -1.8, -1.2)])
    roof = med([(hit((x, y, 1.9), (0, 0, 1)) or Vector((0, 0, 9))).z for x in (-0.6, 0, 0.6) for y in (-3, -2.4, -1.8, -1.2)])
    left = med([(hit((0, y, z), (-1, 0, 0)) or Vector((-9, 0, 0))).x for y in (-2.5, -1.5) for z in (1.4, 2.2)])
    right = med([(hit((0, y, z), (1, 0, 0)) or Vector((9, 0, 0))).x for y in (-2.5, -1.5) for z in (1.4, 2.2)])
    rear = med([(hit((0, -1.5, z), (0, -1, 0)) or Vector((0, -9, 0))).y for z in (1.4, 1.5)])
    print('MEASURE bed floor', floor, 'roof', roof, 'x', left, right, 'rear wall y', rear)
    # 后挡板顶：从车尾外面往前平着打，找挡板最高被打中的高度
    tail = 0
    for i in range(60):
        z = 1.3 + i * 0.02
        h = hit((0, -4, z), (0, 1, 0))
        if h and h.y < rear + 0.3:
            tail = z
    print('MEASURE tailgate top', round(tail, 2))
    # 车轮：贴地的顶点按 y 分簇
    low = sorted(v.y for v in vs if v.z < 0.08)
    groups, cur = [], [low[0]]
    for y in low[1:]:
        if y - cur[-1] > 0.15:
            groups.append(cur); cur = [y]
        else:
            cur.append(y)
    groups.append(cur)
    print('MEASURE ground contact y', [(round(g[0], 2), round(g[-1], 2)) for g in groups])
    # 车身中线的顶面高度（驾驶室、发动机罩）
    prof = []
    for i in range(19):
        y = 3.6 - i * 0.4
        h = hit((0, y, 5), (0, 0, -1))
        prof.append((round(y, 1), round(h.z, 2) if h else None))
    print('MEASURE top profile', prof)
    bm.free()


main()
