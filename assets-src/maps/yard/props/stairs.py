# ============================================================
# 集装箱外挂钢楼梯建模 + 烘焙（#141）
#   blender -b --factory-startup --python assets-src/maps/yard/props/stairs.py
#
# 靠在集装箱侧面爬上箱顶的钢楼梯：6 级，每级高 2.6/6 ≈ 0.433（不超过 config 的 stepHeight 0.45，人和 NPC 都能直接走上去）、深 0.35，
# 宽 1 米，最高一级和箱顶齐平（2.6），从最高一级往箱子那边一迈就上了箱顶。
# 坐标（Blender）：x 是爬升方向（-x 低、+x 高），y 是宽度，-y 一侧贴着集装箱（没有扶手），+y 一侧是扶手；原点在占地中心、底面。
#   游戏里（地图 json 的 model）：模型的 x 不变，z = -Blender y，所以贴箱子的一侧是 +z。C5 北面用 rot 0，C4 南面用 rot π。
# 造型：两侧钢板做的梯梁（把楼梯底下挡住，和游戏里实心的台阶碰撞一致）、6 块花纹钢板踏板、外侧扶手（立柱 + 斜扶手 + 中间一道横杆）。
# 材质：剥落的深绿色油漆（工地常见）+ 锈（Poly Haven rust_coarse_01，CC0）+ 程序生成的磨损：踏板中间、扶手顶面和棱角磨出铁色。
# 输出 tools/out/props/stairs.glb，build.sh 压缩进 assets/maps/yard/props/。
# ============================================================
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
from lib import Mesh

N_STEP = 6
RISE = 2.6 / N_STEP
RUN = 0.35
W = 1.0                  # 总宽（含梯梁）
PLATE = 0.012            # 梯梁钢板厚
TREAD_T = 0.03           # 踏板厚
L = RUN * N_STEP         # 2.1
X0 = -L / 2
TEX = int(os.environ.get('TEX', 1024))

lib.reset()


def build():
    m = Mesh()
    bm = m.bm
    y_in = W / 2 - PLATE           # 梯梁内侧
    # 踏板：每级一块，前缘略伸出一点（2 厘米），下面一道加强角钢
    for k in range(1, N_STEP + 1):
        x0, x1, h = X0 + RUN * (k - 1), X0 + RUN * k, RISE * k
        m.box(x0 - 0.02, -y_in, h - TREAD_T, x1, y_in, h)
        m.box(x0 - 0.02, -y_in, h - TREAD_T - 0.05, x0 + 0.03, y_in, h - TREAD_T, skip=('+z',))
    # 梯梁：两侧的钢板，顶边沿着踏板前缘的连线往上 6 厘米，最高一级之后平着到头；下面贴地
    slope = RISE / RUN
    def top(x):
        return min(2.6, RISE + slope * (x - X0)) + 0.06
    xs = [X0, X0 + RUN * (N_STEP - 1), L / 2]
    for side in (-1, 1):
        y0 = side * (W / 2) - (PLATE if side > 0 else 0)
        y1 = y0 + PLATE
        # 侧板拆成竖条拼（bmesh 不方便做斜边的厚板：每条是前后两个面的四边形，加上顶边）
        cols = [X0 + i * (L / 24) for i in range(25)]
        for a, b in zip(cols, cols[1:]):
            ta, tb = top(a), top(b)
            for y in (y0, y1):
                v = [bm.verts.new(p) for p in ((a, y, 0), (b, y, 0), (b, y, tb), (a, y, ta))]
                bm.faces.new(v)
            # 顶边
            v = [bm.verts.new(p) for p in ((a, y0, ta), (b, y0, tb), (b, y1, tb), (a, y1, ta))]
            bm.faces.new(v)
        # 两头的端面
        for x in (X0, L / 2):
            v = [bm.verts.new(p) for p in ((x, y0, 0), (x, y1, 0), (x, y1, top(x)), (x, y0, top(x)))]
            bm.faces.new(v)
    # 外侧（+y）扶手：立柱 + 顺着坡的扶手 + 中间一道
    yr = W / 2 - 0.03
    posts = [X0 + 0.08, X0 + L * 0.5, L / 2 - 0.05]
    for x in posts:
        m.cylinder((x, yr, top(x) - 0.06), (x, yr, top(x) - 0.06 + 1.0), 0.022, seg=8)
    rail = [(x, yr, top(x) - 0.06 + 1.0) for x in (posts[0], X0 + RUN * (N_STEP - 1), posts[-1])]
    for p, q in zip(rail, rail[1:]):
        m.cylinder(p, q, 0.024, seg=10)
        m.cylinder((p[0], yr, p[2] - 0.5), (q[0], yr, q[2] - 0.5), 0.016, seg=8)
    return m.to_object('stairs', sharp_deg=30)


ob = build()
lib.uv_unwrap(ob, margin=0.006)
bpy.ops.mesh.primitive_plane_add(size=10, location=(0, 0, 0))
ground = bpy.context.active_object

rust = lib.polyhaven('rust_coarse_01')
mat = bpy.data.materials.new('stairs_proc')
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
bev.inputs['Radius'].default_value = 0.012
dot = N.n('ShaderNodeVectorMath', operation='DOT_PRODUCT')
N.link(bev.outputs[0], dot.inputs[0]); N.link(geo.outputs['Normal'], dot.inputs[1])
edge_raw = N.bw(N.ramp(N.math('SUBTRACT', 1.0, dot.outputs['Value']), 0.005, 0.08))
edge_node = lib.image_node(N, white)
edge = N.bw(edge_node.outputs['Color'])

# 朝上的面（踏板、扶手顶）：被踩、被摸，磨得最多
nz = N.n('ShaderNodeSeparateXYZ')
N.link(geo.outputs['Normal'], nz.inputs[0])
up = N.bw(N.ramp(nz.outputs['Z'], 0.7, 0.95))

# 锈：一张贴图覆盖 1.2 米，盒式投影
rtex = N.image(rust['diff'], N.scaled_obj(1 / 1.2), box=True)
rrough = N.image(rust['rough'], N.scaled_obj(1 / 1.2), colorspace='Non-Color', box=True)
paint = (0.12, 0.17, 0.11, 1)            # 深橄榄绿油漆
# 油漆剥落：大块噪声 + 棱角 + 底部（雨水、泥）更容易锈
peel_n = N.noise(obj, 3.5, 6, 0.65)
low = N.bw(N.ramp(z, 0.0, 0.5, (1, 1, 1, 1), (0, 0, 0, 1)))
peel = N.math('ADD', N.math('ADD', N.math('MULTIPLY', edge, 0.5), N.math('MULTIPLY', low, 0.25)), peel_n)
rusty = N.bw(N.ramp(peel, 0.78, 0.86))
color = N.mix(rusty, paint, rtex.outputs['Color'])
# 磨损：踏板中间和扶手顶面磨出铁的颜色（暗灰带一点亮）
wear = N.math('MULTIPLY', up, N.bw(N.ramp(N.noise(obj, 14.0, 4, 0.6), 0.35, 0.65)))
color = N.mix(N.math('MULTIPLY', wear, 0.8), color, (0.28, 0.27, 0.26, 1))
# 缝里发暗
cav = N.bw(N.ramp(ao, 0.45, 0.95, (1, 1, 1, 1), (0, 0, 0, 1)))
color = N.mix(N.math('MULTIPLY', cav, 0.55), color, (0, 0, 0, 1), 'MULTIPLY')
N.link(color, bs.inputs['Base Color'])

rr = N.mix(rusty, (0.55, 0.55, 0.55, 1), rrough.outputs['Color'])     # 油漆面 0.55，锈处按锈的粗糙度贴图
rr = N.mix(N.math('MULTIPLY', wear, 0.8), rr, (0.38, 0.38, 0.38, 1))     # 磨亮的地方光滑一点
N.link(N.bw(rr), bs.inputs['Roughness'])
bs.inputs['Metallic'].default_value = 0.2

# 踏板的花纹钢板：朝上的面上一排排斜着的小凸起（凹凸），锈处再粗一点
wave = N.n('ShaderNodeTexWave', wave_type='BANDS', bands_direction='DIAGONAL')
wave.inputs['Scale'].default_value = 60.0
N.link(obj, wave.inputs['Vector'])
bump = N.n('ShaderNodeBump')
bump.inputs['Strength'].default_value = 0.5
bump.inputs['Distance'].default_value = 0.002
hgt = N.math('ADD', N.math('MULTIPLY', up, N.math('MULTIPLY', wave.outputs['Fac'], 0.6)), N.math('MULTIPLY', rusty, N.bw(rtex.outputs['Color'])))
N.link(hgt, bump.inputs['Height'])
N.link(bump.outputs[0], bs.inputs['Normal'])

ao_img = lib.new_image('stairs_ao', TEX // 2, data=True)
lib.bake(ob, mat, 'AO', ao_img, samples=24)
ao_node.image = ao_img
bpy.data.objects.remove(ground)
edge_img = lib.new_image('stairs_edge', TEX, data=True)
lib.bake_value(ob, mat, edge_raw, edge_img, samples=6)
edge_node.image = edge_img

diff = lib.bake(ob, mat, 'DIFFUSE', lib.new_image('stairs_diff', TEX), samples=1)
rough = lib.bake(ob, mat, 'ROUGHNESS', lib.new_image('stairs_rough', TEX, data=True), samples=1)
nor = lib.bake(ob, mat, 'NORMAL', lib.new_image('stairs_nor', TEX, data=True), samples=1)

ob.data.materials.clear()
ob.data.materials.append(lib.final_material('stairs', diff, rough, nor, metallic=0.2))
lib.export_glb([ob], os.path.join(lib.OUT, 'stairs.glb'))
print('三角形', sum(len(p.vertices) - 2 for p in ob.data.polygons))
