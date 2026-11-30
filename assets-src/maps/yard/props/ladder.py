# ============================================================
# 集装箱外挂钢直梯建模 + 烘焙（#144，参考图 refer/container-ladder.png）
#   blender -b --factory-startup --python assets-src/maps/yard/props/ladder.py
#
# 挂在集装箱侧面的竖直钢梯：两根扁钢梯梁、9 根圆钢横档（间距 2.6/9 ≈ 0.29，最高一根和箱顶齐平），
# 三对支架把梯梁撑在箱壁上，梯梁顶端弯过来勾住箱顶边沿，底下两块小脚板。
# 坐标（Blender）：x 是梯子的宽度方向，y 是离开箱壁的方向（y=0 是箱壁外表面，梯子在 +y 一侧），z 向上；原点在箱壁上、梯子中线的地面。
#   游戏里（地图 json 的 ladder，js/world.js）：模型的 x 不变，z = -Blender y，所以箱壁在模型的 +z 一侧、梯子在 -z 一侧（贴箱子的一侧是 +z）。
# 尺寸（游戏里爬梯子的判定按这些数，改了要同步 config.js 的 ladder）：外宽 W_OUT 0.5、梯梁中心离箱壁 D 0.17、顶 2.6。
# 材质：褪色的土黄色油漆 + 锈（Poly Haven rust_coarse_01，CC0）+ 程序生成的磨损：横档被踩、被抓，磨出铁色。
# 输出 tools/out/props/ladder.glb，build.sh 压缩进 assets/maps/yard/props/。
# ============================================================
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
from lib import Mesh

H = 2.6                   # 箱顶高度
N_RUNG = 9
PITCH = H / N_RUNG        # 横档间距 ≈ 0.289
W_OUT = 0.5               # 梯子外宽（两根梯梁外沿）
RAIL_T = 0.016            # 梯梁扁钢厚（x 方向）
RAIL_D = 0.06             # 梯梁扁钢宽（y 方向）
D = 0.17                  # 梯梁中心离箱壁
RUNG_R = 0.014            # 横档半径
TOP = H + 0.14            # 梯梁伸出箱顶的高度，再弯过来勾住箱顶
TEX = int(os.environ.get('TEX', 1024))

lib.reset()


def build():
    m = Mesh()
    xr = W_OUT / 2 - RAIL_T / 2                  # 梯梁中心的 x
    y0, y1 = D - RAIL_D / 2, D + RAIL_D / 2
    for s in (-1, 1):
        x0, x1 = s * xr - RAIL_T / 2, s * xr + RAIL_T / 2
        # 竖直的梯梁
        m.box(x0, y0, 0.0, x1, y1, TOP)
        # 顶上弯回来：水平一段伸到箱顶上方（越过箱壁 0.12），再往下一小段勾住
        m.box(x0, -0.12, TOP - RAIL_D * 0.6, x1, y0, TOP, skip=('+y',))
        m.box(x0, -0.12, H + 0.01, x1, -0.12 + RAIL_D * 0.6, TOP - RAIL_D * 0.6, skip=('+z',))
        # 脚板
        m.box(s * xr - 0.05, D - 0.05, 0.0, s * xr + 0.05, D + 0.05, 0.012)
        # 三对支架：扁钢从梯梁里侧伸到箱壁，箱壁上一块方垫板（参考图上是铆在箱壁上的）
        for z in (0.42, 1.42, 2.36):
            m.box(x0 - 0.004, 0.012, z - 0.025, x1 + 0.004, y0, z + 0.025, skip=('+y',))
            m.box(s * xr - 0.045, 0.0, z - 0.06, s * xr + 0.045, 0.012, z + 0.06)
            m.cylinder((s * xr, 0.012, z), (s * xr, 0.024, z), 0.012, seg=8)      # 螺栓头
    # 横档：圆钢，两头插进梯梁
    for k in range(1, N_RUNG + 1):
        z = PITCH * k
        m.cylinder((-xr, D, z), (xr, D, z), RUNG_R, seg=10, caps=False)
    return m.to_object('ladder', sharp_deg=30)


ob = build()
lib.uv_unwrap(ob, margin=0.006)
bpy.ops.mesh.primitive_plane_add(size=10, location=(0, 0, 0))
ground = bpy.context.active_object
# 烘 AO 时要有箱壁挡着（支架、梯梁里侧发暗），烘完删掉
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.5, H / 2))
wall = bpy.context.active_object
wall.scale = (4, 1, H)

rust = lib.polyhaven('rust_coarse_01')
mat = bpy.data.materials.new('ladder_proc')
ob.data.materials.append(mat)
N = lib.Nodes(mat)
out = N.n('ShaderNodeOutputMaterial')
bs = N.n('ShaderNodeBsdfPrincipled')
N.link(bs.outputs[0], out.inputs['Surface'])
geo = N.n('ShaderNodeNewGeometry')
tc = N.n('ShaderNodeTexCoord')
sep = N.n('ShaderNodeSeparateXYZ')
N.link(tc.outputs['Object'], sep.inputs[0])
obj = tc.outputs['Object']
z = sep.outputs['Z']

white = bpy.data.images.new('white', 4, 4)
white.generated_color = (1, 1, 1, 1)
ao_node = lib.image_node(N, white)
ao = ao_node.outputs['Color']

bev = N.n('ShaderNodeBevel', samples=8)
bev.inputs['Radius'].default_value = 0.008
dot = N.n('ShaderNodeVectorMath', operation='DOT_PRODUCT')
N.link(bev.outputs[0], dot.inputs[0]); N.link(geo.outputs['Normal'], dot.inputs[1])
edge_raw = N.bw(N.ramp(N.math('SUBTRACT', 1.0, dot.outputs['Value']), 0.005, 0.08))
edge_node = lib.image_node(N, white)
edge = N.bw(edge_node.outputs['Color'])

# 横档（离梯梁中心线近、在梯子中间的那段）：手抓脚踩，磨得最多。按物体坐标判断：|x| 小于梯梁内侧、y 在梯梁那一排
absx = N.math('ABSOLUTE', sep.outputs['X'])
inner = N.bw(N.ramp(absx, W_OUT / 2 - 0.05, W_OUT / 2 - 0.03, (1, 1, 1, 1), (0, 0, 0, 1)))
rungy = N.bw(N.ramp(N.math('ABSOLUTE', N.math('SUBTRACT', sep.outputs['Y'], D)), 0.016, 0.022, (1, 1, 1, 1), (0, 0, 0, 1)))
rung = N.math('MULTIPLY', inner, rungy)
nz = N.n('ShaderNodeSeparateXYZ')
N.link(geo.outputs['Normal'], nz.inputs[0])
up = N.bw(N.ramp(nz.outputs['Z'], 0.3, 0.9))

rtex = N.image(rust['diff'], N.scaled_obj(1 / 0.8), box=True)
rrough = N.image(rust['rough'], N.scaled_obj(1 / 0.8), colorspace='Non-Color', box=True)
paint = (0.36, 0.25, 0.06, 1)            # 褪色的土黄色油漆（参考图的梯子）
# 油漆剥落：噪声 + 棱角 + 底部（泥水）+ 支架和箱壁接缝（AO 暗处）更容易锈
peel_n = N.noise(obj, 5.0, 6, 0.65)
low = N.bw(N.ramp(z, 0.0, 0.45, (1, 1, 1, 1), (0, 0, 0, 1)))
crev = N.bw(N.ramp(ao, 0.35, 0.8, (1, 1, 1, 1), (0, 0, 0, 1)))
peel = N.math('ADD', N.math('ADD', N.math('MULTIPLY', edge, 0.45), N.math('MULTIPLY', low, 0.3)), N.math('ADD', peel_n, N.math('MULTIPLY', crev, 0.2)))
rusty = N.bw(N.ramp(peel, 0.74, 0.84))
color = N.mix(rusty, paint, rtex.outputs['Color'])
# 磨损：横档朝上的一面磨出铁色，越往中间越亮
wear = N.math('MULTIPLY', N.math('MULTIPLY', rung, up), N.bw(N.ramp(N.noise(obj, 20.0, 3, 0.6), 0.3, 0.6)))
color = N.mix(N.math('MULTIPLY', wear, 0.85), color, (0.30, 0.28, 0.26, 1))
cav = N.bw(N.ramp(ao, 0.45, 0.95, (1, 1, 1, 1), (0, 0, 0, 1)))
color = N.mix(N.math('MULTIPLY', cav, 0.55), color, (0, 0, 0, 1), 'MULTIPLY')
N.link(color, bs.inputs['Base Color'])

rr = N.mix(rusty, (0.5, 0.5, 0.5, 1), rrough.outputs['Color'])
rr = N.mix(N.math('MULTIPLY', wear, 0.85), rr, (0.32, 0.32, 0.32, 1))
N.link(N.bw(rr), bs.inputs['Roughness'])
bs.inputs['Metallic'].default_value = 0.25

bump = N.n('ShaderNodeBump')
bump.inputs['Strength'].default_value = 0.4
bump.inputs['Distance'].default_value = 0.002
N.link(N.math('MULTIPLY', rusty, N.bw(rtex.outputs['Color'])), bump.inputs['Height'])
N.link(bump.outputs[0], bs.inputs['Normal'])

ao_img = lib.new_image('ladder_ao', TEX // 2, data=True)
lib.bake(ob, mat, 'AO', ao_img, samples=24)
ao_node.image = ao_img
bpy.data.objects.remove(ground)
bpy.data.objects.remove(wall)
edge_img = lib.new_image('ladder_edge', TEX, data=True)
lib.bake_value(ob, mat, edge_raw, edge_img, samples=6)
edge_node.image = edge_img

diff = lib.bake(ob, mat, 'DIFFUSE', lib.new_image('ladder_diff', TEX), samples=1)
rough = lib.bake(ob, mat, 'ROUGHNESS', lib.new_image('ladder_rough', TEX, data=True), samples=1)
nor = lib.bake(ob, mat, 'NORMAL', lib.new_image('ladder_nor', TEX, data=True), samples=1)

ob.data.materials.clear()
ob.data.materials.append(lib.final_material('ladder', diff, rough, nor, metallic=0.25))
lib.export_glb([ob], os.path.join(lib.OUT, 'ladder.glb'))
print('三角形', sum(len(p.vertices) - 2 for p in ob.data.polygons))
