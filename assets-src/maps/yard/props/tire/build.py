# 轮胎：把 Tripo 网页生成的底模修整成游戏用的母版（#219）。
#   blender -b --factory-startup --python assets-src/maps/yard/props/tire/build.py -- [名字…]
# 不写名字就做 raw/ 里所有 tire-*.glb；输出 <名字>.glb 在本目录，再由 ../build.sh tire 压缩进 assets/。
# 游戏里的碰撞用地图 json 的尺寸（js/world.js 的 tires），模型只管显示。
#
# 底模是一整块高模（几百万面，超清几何）+ 4K 颜色 / 粗糙度金属度 / 法线贴图，轮胎立着、车轴沿 X。这里：
#   1. 车轴转成竖直（平放，方便叠），等比缩放到外径 OD 米，原点放底面中心。
#   2. 复制一份 Decimate 到 TARGET_FACES 面（不跨 UV 缝，颜色贴图照用）。
#   3. 高模 → 低模烘法线（Cycles，selected to active，连高模自己的法线贴图一起烘进去），胎纹的凹凸减面后还在。
import bpy, os, sys, glob
from mathutils import Vector, Matrix
from math import pi

HERE = os.path.dirname(os.path.abspath(__file__))
OD = {'tire-car-worn': 0.64, 'tire-steel-rim': 0.75, 'tire-truck-heavy': 1.1}   # 外径（米）
TARGET_FACES = 1800   # 胎纹靠法线贴图，轮廓 1800 面够圆；地图上摆了快十个，压低保性能预算（tools/tests/perf-budget.mjs，#224）
ALBEDO = 0.24         # 颜色贴图的平均亮度（sRGB）压到这里：旧橡胶 0.2–0.3；Tripo 出的约 0.4，游戏正午阳光下发白（#219）
BAKE = int(os.environ.get('BAKE', '2048'))   # 法线贴图边长，调试设小一点


RIM = {'tire-steel-rim': 0.6}   # 带钢圈的：半径小于 外径/2 × 这个比例的是钢圈（不压暗、金属度保留）


def rubber_mask(ob, w, h, rim):
    """按低模的 UV 把每个三角形画进 w×h 的遮罩：橡胶 1、钢圈 0。没画到的（UV 岛之间的缝）算橡胶。"""
    import numpy as np
    me = ob.data
    me.calc_loop_triangles()
    uv = me.uv_layers.active.data
    R = max(ob.dimensions.x, ob.dimensions.y) / 2
    mask = np.ones((h, w), np.float32)
    if rim is None:
        return mask.ravel()
    for t in me.loop_triangles:
        c = sum((me.vertices[v].co for v in t.vertices), Vector()) / 3
        if (c.x ** 2 + c.y ** 2) ** 0.5 >= rim * R:
            continue
        P = np.array([[uv[l].uv[0] * w, uv[l].uv[1] * h] for l in t.loops])
        x0, y0 = np.floor(P.min(0)).astype(int); x1, y1 = np.ceil(P.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, w - 1), min(y1, h - 1)
        if x1 < x0 or y1 < y0:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        (ax, ay), (bx, by), (cx, cy) = P
        d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-9:
            continue
        l1 = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / d
        l2 = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / d
        inside = (l1 >= -0.01) & (l2 >= -0.01) & (l1 + l2 <= 1.01)
        sub = mask[y0:y1 + 1, x0:x1 + 1]; sub[inside] = 0
    return mask.ravel()   # Blender 的 pixels 从左下角按行排，和 UV 的 v 向上一致


def fix_textures(nt, ob, name):
    """橡胶部分颜色压暗到 ALBEDO（等比缩放，保留明暗细节）、金属度清零；钢圈不动。"""
    import numpy as np
    bsdf = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]
    col = bsdf.inputs['Base Color'].links[0].from_node.image
    w, h = col.size
    mask = rubber_mask(ob, w, h, RIM.get(name))
    px = np.empty(w * h * 4, np.float32); col.pixels.foreach_get(px); px = px.reshape(-1, 4)
    srgb = lambda l: np.where(l <= 0.0031308, l * 12.92, 1.055 * np.power(np.clip(l, 0, 1), 1 / 2.4) - 0.055)
    lin = lambda v: np.where(v <= 0.04045, v / 12.92, np.power((v + 0.055) / 1.055, 2.4))
    used = (px[:, :3].max(1) > 0.02) & (mask > 0.5)    # 只按橡胶、有内容的像素（不是纯黑底）算平均
    mean = px[used, :3].mean()
    k = (ALBEDO / mean) ** 2.2                          # sRGB 亮度比换成线性
    f = 1 + (k - 1) * mask[:, None]
    px[:, :3] = srgb(lin(px[:, :3]) * f)
    col.pixels.foreach_set(px.ravel()); col.update()
    # 金属度：glTF 的 金属度 / 粗糙度 贴图，B 通道是金属度。橡胶清零；没有钢圈的整个断开设 0
    if RIM.get(name) is None:
        for l in list(bsdf.inputs['Metallic'].links): nt.links.remove(l)
        bsdf.inputs['Metallic'].default_value = 0.0
    else:
        rm = [n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image and n.image.name.endswith('_rm.jpg')][0].image
        if tuple(rm.size) == (w, h):
            q = np.empty(w * h * 4, np.float32); rm.pixels.foreach_get(q); q = q.reshape(-1, 4)
            q[:, 2] *= 1 - mask; rm.pixels.foreach_set(q.ravel()); rm.update()
    print('FIX', name, 'rubber albedo', round(float(mean), 3), '->', ALBEDO, 'rubber share', round(float(mask.mean()), 2))


def build(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'raw', name + '.glb'))
    hi = [o for o in bpy.data.objects if o.type == 'MESH'][0]
    for o in list(bpy.data.objects):
        if o is not hi:
            bpy.data.objects.remove(o)
    me = hi.data
    # 最薄的方向是车轴，转成 Z
    d = hi.dimensions
    axis = min(range(3), key=lambda k: d[k])
    if axis == 0:
        me.transform(Matrix.Rotation(pi / 2, 4, 'Y'))
    elif axis == 1:
        me.transform(Matrix.Rotation(pi / 2, 4, 'X'))
    co = [v.co for v in me.vertices]
    lo = Vector([min(c[k] for c in co) for k in range(3)])
    up = Vector([max(c[k] for c in co) for k in range(3)])
    s = OD[name] / max(up.x - lo.x, up.y - lo.y)
    c = Vector(((lo.x + up.x) / 2, (lo.y + up.y) / 2, lo.z))
    me.transform(Matrix.Scale(s, 4) @ Matrix.Translation(-c))
    me.update()
    hi.name = 'hi'

    # 低模
    lo_ob = hi.copy(); lo_ob.data = me.copy(); lo_ob.name = lo_ob.data.name = name.replace('-', '_')
    bpy.context.collection.objects.link(lo_ob)
    bpy.context.view_layer.objects.active = lo_ob
    for o in bpy.data.objects: o.select_set(o is lo_ob)
    mod = lo_ob.modifiers.new('dec', 'DECIMATE')
    mod.ratio = TARGET_FACES / len(lo_ob.data.polygons)
    mod.delimit = {'SEAM', 'UV'}
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in lo_ob.data.polygons: p.use_smooth = True
    print('PART', name, len(lo_ob.data.polygons), 'faces', tuple(round(x, 3) for x in lo_ob.dimensions))

    # 低模换一份材质：颜色、粗糙度金属度沿用，法线换成烘出来的
    mat = lo_ob.data.materials[0].copy(); lo_ob.data.materials[0] = mat
    nt = mat.node_tree
    img = bpy.data.images.new(name + '_normal_bake', BAKE, BAKE, alpha=False, float_buffer=False)
    # 法线贴图不做颜色变换。astra 上 EPEL 装的 Blender 3.3 缺颜色管理配置，只有 Linear / sRGB，Linear 效果一样
    cs = img.colorspace_settings.bl_rna.properties['name'].enum_items.keys()
    img.colorspace_settings.name = 'Non-Color' if 'Non-Color' in cs else 'Linear'
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img
    for n in nt.nodes: n.select = False
    tex.select = True; nt.nodes.active = tex

    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.cycles.device = 'CPU'
    bk = sc.render.bake
    bk.use_selected_to_active = True; bk.use_cage = False
    bk.cage_extrusion = 0.01 * OD[name]; bk.max_ray_distance = 0.03 * OD[name]
    bk.margin = 8
    hi.select_set(True); lo_ob.select_set(True); bpy.context.view_layer.objects.active = lo_ob
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT')
    print('BAKED', name)

    # 接上新法线
    nm = [n for n in nt.nodes if n.type == 'NORMAL_MAP'][0]
    old = [n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image and 'normal' in n.image.name and n is not tex][0]
    nt.links.new(tex.outputs['Color'], nm.inputs['Color'])
    nt.nodes.remove(old)
    img.filepath_raw = os.path.join(HERE, 'raw', name + '_normal_bake.png'); img.file_format = 'PNG'; img.save()

    fix_textures(nt, lo_ob, name)
    bpy.data.objects.remove(hi)
    out = os.path.join(HERE, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True,
                              export_apply=True, export_image_format='AUTO')
    print('WROTE', out)


args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
names = args or sorted(os.path.basename(f)[:-4] for f in glob.glob(os.path.join(HERE, 'raw', 'tire-*.glb')))
for n in names:
    build(n)
