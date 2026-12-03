# ============================================================
# 敌我识别灯（#190，参考图 refer/iff.jpeg）：挂在队友身上的两种小灯，纯脚本建模
#   blender -b --factory-startup --python-exit-code 1 --python assets-src/models/gear/iff-light/build.py
#
# 一个 glb 里两个物体，游戏里按名字取（js/character.js 的 IFF）：
#   strobe  爆闪灯：魔术贴底板 + 深色塑料壳 + 发光的灯罩，贴在背上、头盔后面
#   stick   荧光棒：发光的细棒 + 一头的盖子和挂环 + 两道固定的松紧带，别在肩带上
# 坐标（导出后的 glTF / 游戏里）：原点在安装面的中心，+z 朝外（离开身体），长边沿 y。
#   Blender 里对应：长边沿 z，朝外是 -y。
# 材质只有两个、不带贴图：iff_body（深色壳）和 iff_glow（发光部分）。发光的颜色和亮度游戏里按 config.squad.iff 改，这里的绿色只是预览用。
# 输出 tools/out/gear/iff-light.glb，build.sh 压缩进 assets/models/gear/。
# ============================================================
import bpy, os, math

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..'))
OUT = os.path.join(ROOT, 'tools', 'out', 'gear')
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, rough, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Roughness'].default_value = rough
    if emit:
        bs.inputs['Emission Color'].default_value = (*emit, 1)
        bs.inputs['Emission Strength'].default_value = strength
    return m


BODY = material('iff_body', (0.035, 0.04, 0.03), 0.75)
GLOW = material('iff_glow', (0.25, 0.9, 0.4), 0.35, (0.2, 1.0, 0.35), 4.0)


def box(size, loc, bevel=0.0, mat=BODY):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 2
        bpy.ops.object.modifier_apply(modifier='b')
    o.data.materials.append(mat)
    return o


def cyl(r, length, loc, mat=BODY, seg=12, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=length, vertices=seg, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.data.materials.append(mat)
    return o


def join(name, parts):
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = o.data.name = name
    bpy.ops.object.shade_smooth()
    try:
        bpy.ops.object.shade_auto_smooth(angle=math.radians(40))
    except Exception:
        pass
    return o


# ---- 爆闪灯：宽 3.6、高 6、厚 2.2 厘米 ----
parts = [
    box((0.044, 0.004, 0.070), (0, -0.002, 0)),                       # 魔术贴底板
    box((0.036, 0.016, 0.060), (0, -0.011, 0), bevel=0.004),          # 壳
    box((0.012, 0.006, 0.010), (0, -0.021, -0.022), bevel=0.002),     # 开关
]
bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=14, ring_count=8, location=(0, -0.017, 0.008))
lens = bpy.context.active_object
lens.scale = (0.014, 0.010, 0.019)                                     # 灯罩：鼓出来的半个椭球
bpy.ops.object.transform_apply(scale=True)
lens.data.materials.append(GLOW)
parts.append(lens)
strobe = join('strobe', parts)

# ---- 荧光棒：长 11、粗 1.4 厘米，平躺在安装面上 ----
R = 0.007
parts = [
    cyl(R, 0.094, (0, -R, -0.006), mat=GLOW),                          # 发光的棒身
    cyl(R + 0.0015, 0.016, (0, -R, 0.049)),                            # 盖子
    cyl(R + 0.0012, 0.007, (0, -R, 0.020)),                            # 两道松紧带
    cyl(R + 0.0012, 0.007, (0, -R, -0.030)),
]
bpy.ops.mesh.primitive_torus_add(major_radius=0.006, minor_radius=0.0014, major_segments=12, minor_segments=5,
                                 location=(0, -R, 0.062), rotation=(math.radians(90), 0, 0))   # 挂环
ring = bpy.context.active_object
ring.data.materials.append(BODY)
parts.append(ring)
stick = join('stick', parts)

bpy.ops.object.select_all(action='SELECT')
path = os.path.join(OUT, 'iff-light.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True)
tris = sum(len(p.vertices) - 2 for o in (strobe, stick) for p in o.data.polygons)
print('WROTE', path, '三角形', tris)
