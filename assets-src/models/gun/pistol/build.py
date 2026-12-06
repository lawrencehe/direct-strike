# ============================================================
# 默认手枪第一人称枪模：把负责人买的模型加工成游戏用的 glb（#106）
#
# 原始模型：raw/classic-steel-pistol.glb（负责人购买，云盘 refer/guns/ 的 "classic steel pistol 3d model.glb"，
#   见 assets/LICENSES.md；在云盘 assets-raw/，tools/drive.sh pull models/gun/pistol）。
#   是 Tripo 生成的单网格：490 万面、一套 4K 贴图（颜色 / ORM / 法线），黑钢枪身 + 雕花木握把，不对应哪一把真枪。
# 运行：blender -b --factory-startup -P assets-src/models/gun/pistol/build.py -- 输出.glb
# 然后：node tools/glb.mjs optimize 输出.glb assets/models/gun/pistol.glb --texture-size 1024
#
# 原始坐标：长轴是 Blender 的 Y，枪口在 -Y（y ≈ -0.49），握把在 +Y、往 -Z 伸下去，上方 +Z，全长 0.98。
# 游戏里开枪、换弹的动作是 weapon.js 用代码做的，所以按坐标把面拆成三个网格（和 SG 一样）：
#   slide  套筒（开枪时往后坐）：枪身上半截，后端到击锤前面；枪口那段连下面的复进簧管一起
#   mag    弹匣：握把底下的底板；原始模型没有弹匣体，补一个（插在握把里，平时看不见，换弹抽出来才看到）
#   body   其余（套筒座、扳机、击锤、握把）
# 下面的 *_Z / *_Y 都是原始坐标（量法：Cycles 渲染正侧面、叠 5 厘米网格读数）。
#
# 坐标约定和 gunmodel.js 的手枪一样：glTF 坐标 x 向右，y 向上，枪口朝 -z，
# 枪口中心在 (0, BORE_Y, MUZZLE_Z)，全长 LENGTH。另外导出空节点 muzzle 标出枪口位置。
# ============================================================
import bpy, bmesh, mathutils, math, sys, os

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'raw', 'classic-steel-pistol.glb')
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/pistol.glb'

DECIMATE = 0.003      # 减面比例：490 万 → 约 1.5 万面（原来留 6 万面，是全项目面数最多的单个模型，#238）
LOD_FACES = 1500      # NPC 用的低面数网格 lod 的三角面数（#238）
LENGTH = 0.217        # 全长（米），Beretta 92 / M1911 都是 0.217 左右
MUZZLE_Z = -0.14      # 枪口（glTF z），和原来代码拼的手枪差不多，手的位置不用动
BORE_Y = 0.03         # 枪管轴线高度（glTF y）

BORE_Z0 = 0.245       # 原始坐标：枪口圆孔中心的高度
SLIDE_Z0 = 0.195      # 套筒下沿（中段）
SLIDE_Y1 = 0.26       # 套筒后端（击锤前面）
FRONT_Y = -0.10       # 这里往前，枪身上半截（z > FRONT_Z0）都算套筒（套筒前端包着复进簧管）
FRONT_Z0 = 0.13
MAG_Z = -0.285        # 握把底下的弹匣底板
# 补的弹匣体：底板顶面 → 套筒座下面，沿握把倾斜（往上每升 1，y 变 MAG_SLOPE）
MAG_TOP = 0.10
MAG_Y0 = 0.36         # 底板中心
MAG_SLOPE = -0.18
MAG_W, MAG_D = 0.09, 0.14

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC, merge_vertices=True)   # 焊上贴图接缝处断开的顶点，不然减面会沿接缝裂开（#238）
src = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
bpy.context.view_layer.objects.active = src
dec = src.modifiers.new('decimate', 'DECIMATE')
dec.ratio = DECIMATE
bpy.ops.object.modifier_apply(modifier=dec.name)
mat_world = src.matrix_world.copy()


def is_slide(c):
    return (c.z > SLIDE_Z0 and c.y < SLIDE_Y1) or (c.z > FRONT_Z0 and c.y < FRONT_Y)


def is_mag(c):
    return c.z < MAG_Z


def extract(name, keep):
    """复制原网格，只留 keep(面中心) 为真的面，去掉没有面的顶点"""
    me = src.data.copy()
    me.name = name
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(mat_world)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.calc_center_median())], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(me)
    bm.free()
    return me


meshes = {
    'slide': extract('slide', is_slide),
    'mag': extract('mag', is_mag),
    'body': extract('body', lambda c: not (is_slide(c) or is_mag(c))),
}

# 补弹匣体（单独一个深色钢材质，贴图里没有它）
steel = bpy.data.materials.new('mag_steel')
steel.use_nodes = True
p = steel.node_tree.nodes['Principled BSDF']
p.inputs['Base Color'].default_value = (0.03, 0.03, 0.035, 1)
p.inputs['Metallic'].default_value = 0.8
p.inputs['Roughness'].default_value = 0.45
mag = meshes['mag']
mag.materials.clear()
mag.materials.append(src.data.materials[0])
mag.materials.append(steel)
bm = bmesh.new()
bm.from_mesh(mag)
vs = [bm.verts.new((sx * MAG_W / 2, MAG_Y0 + sy * MAG_D / 2 + MAG_SLOPE * (z - MAG_Z), z))
      for z in (MAG_Z, MAG_TOP) for sy in (-1, 1) for sx in (-1, 1)]
for f in [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]:
    bm.faces.new([vs[i] for i in f]).material_index = 1
bm.to_mesh(mag)
bm.free()

# 缩放、转向、平移：枪口从 -Y 转到 +Y（绕 Z 转 180 度，导出成 glTF 就是 -Z），原来的 -X 侧转到 +X（枪的右侧）
allv = [v.co for n in ('slide', 'body') for v in meshes[n].vertices]
y0, y1 = min(c.y for c in allv), max(c.y for c in allv)   # y0 是枪口
scale = LENGTH / (y1 - y0)
turn = mathutils.Matrix.Rotation(math.radians(180), 4, 'Z')
fit = (mathutils.Matrix.Translation((0, -MUZZLE_Z, BORE_Y))
       @ mathutils.Matrix.Scale(scale, 4)
       @ turn
       @ mathutils.Matrix.Translation((0, -y0, -BORE_Z0)))
for me in meshes.values():
    me.transform(fit)


def bbox(me):
    cs = [v.co for v in me.vertices]
    return (mathutils.Vector([min(c[i] for c in cs) for i in range(3)]),
            mathutils.Vector([max(c[i] for c in cs) for i in range(3)]))


col = bpy.data.collections.new('pistol')
bpy.context.scene.collection.children.link(col)
for name, me in meshes.items():
    if name != 'mag':
        me.materials.clear()
        me.materials.append(src.data.materials[0])
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    if name == 'mag':        # 原点放在弹匣顶部中间
        mn, mx = bbox(me)
        pivot = mathutils.Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mx.z))
        me.transform(mathutils.Matrix.Translation(-pivot))
        ob.location = pivot

muzzle = bpy.data.objects.new('muzzle', None)
muzzle.location = (0, -MUZZLE_Z, BORE_Y)
col.objects.link(muzzle)

for o in list(bpy.data.objects):
    if o.name not in col.objects:
        bpy.data.objects.remove(o, do_unlink=True)

for name, me in meshes.items():
    mn, mx = bbox(me)
    loc = bpy.data.objects[name].location
    print(f'RESULT: {name} 面 {len(me.polygons)}  范围(glTF) x {mn.x + loc.x:.3f}~{mx.x + loc.x:.3f}  '
          f'y {mn.z + loc.z:.3f}~{mx.z + loc.z:.3f}  z {-(mx.y + loc.y):.3f}~{-(mn.y + loc.y):.3f}')
print(f'RESULT: 缩放 {scale:.4f}')


# 减面，再加一份 NPC 用的低面数网格（#238，gunlod.py）
sys.path.insert(0, os.path.dirname(HERE))
import gunlod
gunlod.add_lod(col, ['body', 'slide', 'mag'], LOD_FACES)
for n in ['body', 'slide', 'mag']:
    print(f'RESULT: {n} 三角面 {gunlod.tris(bpy.data.objects[n].data)}')

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=False, export_skins=False,
                          export_yup=True, export_apply=True)
print(f'RESULT: 导出 {OUT}')
