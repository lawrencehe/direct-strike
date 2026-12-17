# ============================================================
# 集装箱（20 尺干货箱）建模 + 烘焙（#50）
#   blender -b --factory-startup --python assets-src/maps/yard/props/container.py
#
# 外形和碰撞盒一样大：长 6、宽 2.44、高 2.6 米（js/world.js 的 C_L / C_W / C_H），原点在底面中心，
# Blender 里长边沿 x，门在 +x 端；导出 glb 后在游戏里长边沿 x、门朝 +x。
# 材质：油漆（按地图里的颜色）+ Poly Haven 的锈（rust_coarse_01，CC0）+ 程序生成的锈斑、雨水锈痕、底部脏污、边角掉漆，
# 烘焙成贴图。几何和法线、粗糙度所有颜色共用，颜色贴图每种颜色一张。
# 箱号是贴在侧板外面的贴片（#301，build_labels）：单独一张高清的字图，每个箱子用自己的箱号。
# 输出：tools/out/props/container.glb（带第一种颜色）和 container_<颜色>_diff.png，build.sh 再压缩进 assets/maps/yard/props/。
# ============================================================
import bpy, bmesh, sys, os, json, math, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
from lib import Mesh, corrugation

L, W, H = 6.0, 2.44, 2.6
TEX = int(os.environ.get('TEX', 2048))   # 烘焙贴图边长（调试时 TEX=512 跑得快）
POST = 0.16                 # 角柱截面
CAST = (0.178, 0.162, 0.118)  # 角件（长、宽、高）

# 地图里用到的颜色和箱号：每种颜色烘一张颜色贴图，箱号取这种颜色第一个箱子的
yard = json.load(open(os.path.join(lib.ROOT, 'maps/yard.json')))
YARD_OBJS = yard['layout']['objects'] if 'layout' in yard else yard['objects']     # 地图格式 v2 的物体在 layout 里（#115）
VARIANTS = {}
for o in YARD_OBJS:
    if o['type'] == 'container':
        VARIANTS.setdefault(o['color'].lstrip('#').lower(), o.get('label', ''))

lib.reset()


# ---------- 几何 ----------
def build():
    m = Mesh()
    x0, x1, y0, y1 = -L / 2, L / 2, -W / 2, W / 2

    # 角柱：四个角从底角件到顶角件
    for x in (x0, x1 - POST):
        for y in (y0, y1 - POST):
            m.box(x, y, CAST[2], x + POST, y + POST, H - CAST[2], skip=('-z', '+z'))
    # 角件：八个角稍微凸出一点
    e = 0.006
    for x in (x0 - e, x1 - CAST[0] + e):
        for y in (y0 - e, y1 - CAST[1] + e):
            for z in (0, H - CAST[2]):
                m.box(x, y, z, x + CAST[0], y + CAST[1], z + CAST[2])

    # 底梁、顶梁（两条长边）
    for y in (y0, y1 - 0.1):
        m.box(x0 + CAST[0], y, 0.0, x1 - CAST[0], y + 0.1, 0.16)                  # 底侧梁
        m.box(x0 + CAST[0], y + 0.01, H - 0.1, x1 - CAST[0], y + 0.09, H, skip=('-z',))  # 顶侧梁
    # 叉车槽：底侧梁上两个方口（凹进去的深色框）
    for cx in (-1.0, 1.0):
        for y, s in ((y0, -1), (y1, 1)):
            yy = y - s * 0.004
            m.box(cx - 0.18, min(yy, yy + s * 0.012), 0.02, cx + 0.18, max(yy, yy + s * 0.012), 0.14)
    # 两端的上下横梁
    for x, top_h, bot_h in ((x0, 0.12, 0.16), (x1 - 0.14, 0.22, 0.16)):
        m.box(x, y0 + CAST[1], H - top_h, x + 0.14, y1 - CAST[1], H, skip=('-z',))
        m.box(x, y0 + CAST[1], 0.0, x + 0.14, y1 - CAST[1], bot_h)

    # 侧板：竖向梯形瓦楞（截面沿 x），外表面在 y=±(W/2-0.012)，向里凹 3.6 厘米
    prof = corrugation(L - 2 * POST, 0.278, 0.036, 0.072, 0.07, start=x0 + POST)
    for side in (-1, 1):
        yo = side * (W / 2 - 0.012)
        pts = [(p, yo - side * q) for p, q in prof]
        m.sheet(pts, 0.16, H - 0.1, 'z', (0, side, 0))
    # 前端板（-x 端）：瓦楞截面沿 y
    prof = corrugation(W - 2 * POST, 0.23, 0.035, 0.06, 0.06, start=y0 + POST)
    xo = x0 + 0.012
    m.sheet([(xo + q, p) for p, q in prof], 0.16, H - 0.12, 'z', (-1, 0, 0))   # 截面沿 y，所以 (x, y) = (深度, p)
    # 顶板：很浅的横向瓦楞，低于顶梁 1 厘米
    prof = corrugation(L - 2 * CAST[0], 0.6, 0.012, 0.25, 0.25, start=x0 + CAST[0])
    zt = H - 0.012
    m.sheet([(p, zt - q) for p, q in prof], y0 + 0.08, y1 - 0.08, 'y', (0, 0, 1))
    # 底面（看不见，只为封口不漏光）
    m.box(x0 + 0.1, y0 + 0.1, 0.02, x1 - 0.1, y1 - 0.1, 0.021, skip=('+z', '-x', '+x', '-y', '+y'))

    # ---------- 门（+x 端）：两扇门板，横向压筋，四根锁杆 ----------
    xd = x1 - 0.03            # 门板外表面
    gap = 0.008
    leaf_z0, leaf_z1 = 0.16, H - 0.22
    for side in (-1, 1):
        ya, yb = (gap, W / 2 - POST) if side > 0 else (-(W / 2 - POST), -gap)
        m.box(xd - 0.03, ya, leaf_z0, xd, yb, leaf_z1, skip=('-x',))
        # 横向压筋：门板上四条凸起的横条
        for k in range(4):
            zc = leaf_z0 + (leaf_z1 - leaf_z0) * (k + 0.5) / 4
            m.box(xd - 0.002, ya + 0.06, zc - 0.17, xd + 0.018, yb - 0.06, zc + 0.17, skip=('-x',))
        # 铰链：门外沿四个
        yo = W / 2 - POST if side > 0 else -(W / 2 - POST)
        for zc in (0.45, 1.05, 1.65, 2.2):
            m.box(xd, yo - 0.05, zc - 0.07, xd + 0.05, yo + 0.05, zc + 0.07)
        # 锁杆：每扇门两根，上下有锁扣，中间三个导向卡，一个把手
        for frac in (0.22, 0.72):
            yb_ = side * (gap + (W / 2 - POST - gap) * frac)
            xb = xd + 0.045
            m.cylinder((xb, yb_, 0.06), (xb, yb_, H - 0.06), 0.0135, seg=8)
            for zc in (0.08, H - 0.08):                       # 锁扣（凸轮座）
                m.box(xb - 0.03, yb_ - 0.05, zc - 0.05, xb + 0.03, yb_ + 0.05, zc + 0.05)
            for zc in (0.55, 1.4, 2.05):                       # 导向卡
                m.box(xd, yb_ - 0.035, zc - 0.03, xb + 0.022, yb_ + 0.035, zc + 0.03)
            hz = 1.1                                           # 把手：从锁杆朝门中缝伸
            d = -side * 0.32
            m.cylinder((xb, yb_, hz), (xb + 0.04, yb_ + d * 0.15, hz), 0.012, seg=6)
            m.cylinder((xb + 0.04, yb_ + d * 0.15, hz), (xb + 0.04, yb_ + d, hz), 0.012, seg=6)
            m.box(xd, yb_ + d - 0.04, hz - 0.06, xb + 0.06, yb_ + d + 0.04, hz + 0.06)   # 把手卡座
    return m.to_object('container')


ob = build()
lib.uv_unwrap(ob, margin=0.003)

# AO 要有地面才对：烘 AO 时临时垫一块地
bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
ground = bpy.context.active_object

# ---------- 程序材质（只用来烘焙） ----------
rust = lib.polyhaven('rust_coarse_01')
paint_ref = lib.polyhaven('rusty_painted_metal')

mat = bpy.data.materials.new('container_proc')
ob.data.materials.append(mat)
N = lib.Nodes(mat)
out = N.n('ShaderNodeOutputMaterial')
bs = N.n('ShaderNodeBsdfPrincipled')
N.link(bs.outputs[0], out.inputs['Surface'])

geo = N.n('ShaderNodeNewGeometry')
tc = N.n('ShaderNodeTexCoord')
sep = N.n('ShaderNodeSeparateXYZ')
N.link(tc.outputs['Object'], sep.inputs[0])
z = sep.outputs['Z']

# AO（先放一张白图，烘完 AO 再换上）
ao_node = N.n('ShaderNodeTexImage')
ao_node.image = bpy.data.images.new('white', 4, 4)
ao_node.image.generated_color = (1, 1, 1, 1)
uvn = N.n('ShaderNodeUVMap')
N.link(uvn.outputs[0], ao_node.inputs['Vector'])
ao = ao_node.outputs['Color']

# 边：倒角法线和真实法线的差，越大越是棱角
bev = N.n('ShaderNodeBevel', samples=8)
bev.inputs['Radius'].default_value = 0.015
dot = N.n('ShaderNodeVectorMath', operation='DOT_PRODUCT')
N.link(bev.outputs[0], dot.inputs[0]); N.link(geo.outputs['Normal'], dot.inputs[1])
edge_raw = N.bw(N.ramp(N.math('SUBTRACT', 1.0, dot.outputs['Value']), 0.01, 0.12))
# 倒角节点要发很多光线，很慢：先单独烘成一张图（edge_img），后面的材质只读这张图
edge_node = lib.image_node(N, bpy.data.images['white'])
edge = N.bw(edge_node.outputs['Color'])

big = N.bw(N.ramp(N.noise(tc.outputs['Object'], 0.9, 6, 0.55), 0.6, 0.74))       # 大块锈斑
fine = N.noise(tc.outputs['Object'], 14.0, 10, 0.7)                                 # 细碎的边界
bottom = N.bw(N.ramp(z, 0.0, 0.55, (1, 1, 1, 1), (0, 0, 0, 1)))                    # 底部 0.55 米
cav = N.bw(N.ramp(ao, 0.55, 0.95, (1, 1, 1, 1), (0, 0, 0, 1)))                     # 缝隙、凹槽

acc = N.math('ADD', N.math('MULTIPLY', edge, 0.9), N.math('MULTIPLY', big, 0.6))
acc = N.math('ADD', acc, N.math('MULTIPLY', bottom, 0.8))
acc = N.math('ADD', acc, N.math('MULTIPLY', cav, 0.45))
acc = N.math('ADD', acc, N.math('MULTIPLY', N.math('SUBTRACT', fine, 0.5), 0.9))
rust_mask = N.bw(N.ramp(acc, 0.55, 0.72))

# 雨水锈痕：x、y 方向细、z 方向拉长的噪声，越往上越浓（从顶上往下流）
streak_coords = N.scaled_obj((7.0, 7.0, 0.35))
streak = N.bw(N.ramp(N.noise(streak_coords, 1.0, 6, 0.6), 0.52, 0.75))
streak = N.math('MULTIPLY', streak, N.bw(N.ramp(z, 0.4, 2.6)))

# 油漆：底色 × 晒褪色（大块噪声变浅）
paint_rgb = N.n('ShaderNodeRGB')
fade = N.bw(N.ramp(N.noise(tc.outputs['Object'], 0.6, 3, 0.5), 0.35, 0.75))
paint = N.mix(N.math('MULTIPLY', fade, 0.14), paint_rgb.outputs[0], (0.55, 0.52, 0.48, 1))
# 油漆上的细节：参考贴图的明暗（压痕、旧漆的斑驳），归一到 1 附近再乘
pref = N.image(paint_ref['diff'], N.scaled_obj(1 / 2.2), box=True)
pdet = N.math('ADD', N.math('MULTIPLY', N.bw(pref.outputs['Color']), 0.9), 0.72)
pm = N.n('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
pm.inputs['Factor'].default_value = 1.0
N.link(paint, pm.inputs[6])
cmb = N.n('ShaderNodeCombineColor')
for i in range(3):
    N.link(pdet, cmb.inputs[i])
N.link(cmb.outputs[0], pm.inputs[7])
paint = pm.outputs[2]

# 箱号不在这里画（#301）：烘进整张颜色图里一个字只有三十来个像素高，近看是锯齿。改成贴在侧板外面的贴片（build_labels）

# 锈：Poly Haven 的锈贴图，按真实尺寸盒式投影（一张覆盖 1.6 米）
rtex = N.image(rust['diff'], N.scaled_obj(1 / 1.6), box=True)
color = N.mix(rust_mask, paint, rtex.outputs['Color'])
color = N.mix(N.math('MULTIPLY', streak, 0.55), color, (0.22, 0.12, 0.06, 1))
color = N.mix(N.math('MULTIPLY', bottom, 0.35), color, (0.18, 0.15, 0.12, 1))      # 底部溅的泥
color = N.mix(N.math('MULTIPLY', cav, 0.4), color, (0.0, 0.0, 0.0, 1), 'MULTIPLY')   # 缝里发暗
N.link(color, bs.inputs['Base Color'])

# 粗糙度：油漆 0.55~0.7，锈 0.9
rr = N.math('ADD', 0.55, N.math('MULTIPLY', fade, 0.15))
rr = N.math('ADD', N.math('MULTIPLY', rr, N.math('SUBTRACT', 1.0, rust_mask)), N.math('MULTIPLY', rust_mask, 0.92))
rr = N.math('ADD', rr, N.math('MULTIPLY', streak, 0.08), clamp=True)
N.link(rr, bs.inputs['Roughness'])

# 凹凸：锈的地方起皮（锈贴图的明暗当高度），油漆面有轻微的凹痕
bump1 = N.n('ShaderNodeBump')
bump1.inputs['Distance'].default_value = 0.004
N.link(N.math('MULTIPLY', rust_mask, 0.9), bump1.inputs['Strength'])
N.link(N.bw(rtex.outputs['Color']), bump1.inputs['Height'])
bump2 = N.n('ShaderNodeBump')
bump2.inputs['Strength'].default_value = 0.15
bump2.inputs['Distance'].default_value = 0.01
N.link(N.noise(tc.outputs['Object'], 3.0, 4, 0.5), bump2.inputs['Height'])
N.link(bump2.outputs[0], bump1.inputs['Normal'])
N.link(bump1.outputs[0], bs.inputs['Normal'])


def hex_lin(h):
    """#rrggbb（sRGB）→ Blender 线性颜色"""
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c) + (1,)


# ---------- 箱号贴片（#301） ----------
# 字单独一张高清的图（label 图集），贴在两侧瓦楞板外面 2.5 毫米：面片是照着瓦楞抄下来的（lib.conform_decal），顺着起伏走。
# 图集 2048 × 2048：每个箱号一行（行高 LABEL_ROW 像素，从上往下按 LABELS 的顺序），最下面是所有箱子共用的规格那行小字。
# 模型里的面片按第一行的箱号排 UV，游戏里按这个箱子的箱号把大字那几个面的 UV 往下挪几行（js/world.js 的 addContainer，
# 行高和箱号表在节点的 extras 里）。字的颜色是材质的颜色，图只管透明度。
LABELS = []
for o in YARD_OBJS:
    if o['type'] == 'container' and o.get('label') and o['label'] not in LABELS:
        LABELS.append(o['label'])
LABEL_AT, LABEL_ROW = 2048, 224
SPEC = '22G1   MAX GROSS 30480 KG'
LABEL_PAINT = '#e7e6e1'


def build_labels(src):
    assert len(LABELS) * LABEL_ROW + 200 <= LABEL_AT, '箱号太多，图集放不下'
    tmp = os.path.join(lib.OUT, 'label_tmp.png')
    # 字的大小和原来一样（大字 230 磅对应每米 1000 像素），密度取图集放得下的最大值
    w1000 = max([lib.worn_text(tmp, t, 230, 1)[0] for t in LABELS] + [lib.worn_text(tmp, SPEC, 120, 1)[0]])
    os.remove(tmp)
    dens = min(1300.0, (LABEL_AT - 8) / w1000 * 1000)
    rows, comp = [], []
    for i, t in enumerate(LABELS + [SPEC]):
        spec = i == len(LABELS)
        p = os.path.join(lib.OUT, f'label_row{i}.png')
        w, h = lib.worn_text(p, t, round((120 if spec else 230) * dens / 1000), 301 + i * 13)
        assert h <= LABEL_ROW - 4 and w <= LABEL_AT, (t, w, h)
        rows.append((w, h))
        comp += [p, '-geometry', f'+0+{i * LABEL_ROW}', '-composite']
    alpha = os.path.join(lib.OUT, 'label_alpha.png')
    atlas = os.path.join(lib.OUT, 'container_labels.png')
    subprocess.run(['magick', '-size', f'{LABEL_AT}x{LABEL_AT}', 'xc:black', *comp, alpha], check=True)
    subprocess.run(['magick', '-size', f'{LABEL_AT}x{LABEL_AT}', 'xc:white', alpha, '-alpha', 'off',
                    '-compose', 'CopyOpacity', '-composite', atlas], check=True)
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    n = 0
    for side in (-1, 1):
        # 从外面正对这一面看：右手边是 -side·x。字从左端往里 0.42 米开始，大字的底在 2.08 米高，小字在 1.89 米
        right = (-side, 0, 0)
        pick = lambda f: f.normal.y * side > 0.2 and 1.15 < abs(f.calc_center_median().y) < 1.22
        for i, x_in, z0 in ((0, 0.42, 2.08), (len(LABELS), 0.43, 1.89)):
            w, h = rows[i]
            v_top = 1 - i * LABEL_ROW / LABEL_AT
            n += lib.conform_decal(bm, uvl, src, pick, (side * (L / 2 - x_in), 0, z0), right, (0, 0, 1), w / dens, h / dens,
                                   (0, side, 0), 0.0025, (0, v_top - h / LABEL_AT, w / LABEL_AT, v_top))
    me = bpy.data.meshes.new('container_label'); bm.to_mesh(me); bm.free()
    lab = bpy.data.objects.new('container_label', me); bpy.context.scene.collection.objects.link(lab)
    mat = lib.decal_material('container_label', atlas)
    me.materials.append(mat)
    lab['ds'] = json.dumps({'labels': LABELS, 'row': LABEL_ROW / LABEL_AT, 'fixed': len(LABELS) * LABEL_ROW / LABEL_AT, 'paint': LABEL_PAINT})
    print('箱号贴片', n, '个面，每米', round(dens), '像素，', len(LABELS), '个箱号')
    return lab


# ---------- 烘焙 ----------
# AO 和棱边遮罩要追踪光线，各烘一次（AO 是低频的，1024 就够）；后面的烘焙每像素采样 1 次就行
ao_img = lib.new_image('container_ao', TEX // 2, data=True)
lib.bake(ob, mat, 'AO', ao_img, samples=24)
ao_node.image = ao_img
bpy.data.objects.remove(ground)
edge_img = lib.new_image('container_edge', TEX, data=True)
lib.bake_value(ob, mat, edge_raw, edge_img, samples=6)
edge_node.image = edge_img

rough_path = lib.bake(ob, mat, 'ROUGHNESS', lib.new_image('container_rough', TEX, data=True), samples=1)
nor_path = lib.bake(ob, mat, 'NORMAL', lib.new_image('container_nor', TEX, data=True), samples=1)
diff_paths = {}
for hx, label in VARIANTS.items():
    paint_rgb.outputs[0].default_value = hex_lin(hx)
    diff_paths[hx] = lib.bake(ob, mat, 'DIFFUSE', lib.new_image(f'container_{hx}_diff', TEX), samples=1)

# ---------- 导出 ----------
first = next(iter(VARIANTS))
ob.data.materials.clear()
ob.data.materials.append(lib.final_material('container', diff_paths[first], rough_path, nor_path))
label_ob = build_labels(ob)
lib.export_glb([ob, label_ob], os.path.join(lib.OUT, 'container.glb'), extras=True)
print('三角形', sum(len(p.vertices) - 2 for p in ob.data.polygons), '颜色', list(VARIANTS))
