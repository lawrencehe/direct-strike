# ============================================================
# 沙袋底模整理：TripoSG 原始输出 raw/（约 100 万面，在云盘）→ base/*.glb（6 万面，进仓库）（#132）
#   blender -b --factory-startup --python assets-src/maps/yard/props/sandbag/prep_triposg.py
#
# 原始输出在 raw/（不进仓库，在云盘：tools/drive.sh pull maps/yard/props/sandbag），丢了按同样的图和种子重新生成：
#   SEEDS=42,7 tools/colab/triposg.sh assets-src/maps/yard/props/sandbag/raw assets-src/maps/yard/props/sandbag/ref/{main,plump,torn}.jpeg
#   （输出文件名按图名：<图名>-s<种子>.glb；现有的原始输出是按旧图名 reference-<图名> 生成的）
#   （只用到 main 的 42、7 和 plump、torn 的 42；flat 那张生成得不好，没用）
# 做三件事：
# 1. 摆正：TripoSG 出来的袋子带一点倾斜（参考图是斜着俯拍的），按主成分分析把最短的轴（厚度）转到竖直，
#    最长的轴（长度）转到 x；平的那面朝下（袋子底面更平，顶面鼓）。
# 2. 原点放在底面中心，统一缩放到长 1 米（真实尺寸在 build.py 里定）。
# 3. 减面到 TRIS，只当烘焙用的高模和低模的来源，build.py 再减到每个袋子两三百面。
# ============================================================
import bpy, bmesh, os, sys
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw')
DST = os.path.join(HERE, 'base')
TRIS = 60000
# 底模名 → 原始输出（raw/reference-<参考图>-s<种子>.glb；参考图是负责人用 Gemini 画的）
SOURCES = {'main-s42': 'reference-main-s42', 'main-s7': 'reference-main-s7',
           'plump-s42': 'reference-plump-s42', 'torn-s42': 'reference-torn-s42'}

os.makedirs(DST, exist_ok=True)
for name, raw in SOURCES.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(RAW, raw + '.glb'))
    ob = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    me = ob.data
    co = np.array([v.co[:] for v in me.vertices])
    c = co.mean(0)
    w, vec = np.linalg.eigh(np.cov((co - c).T))      # 特征值从小到大：厚、宽、长
    R = np.stack([vec[:, 2], vec[:, 1], vec[:, 0]])   # 行：新的 x（长）、y（宽）、z（厚）
    if np.linalg.det(R) < 0:
        R[1] *= -1
    p = (co - c) @ R.T
    # 平的那面朝下：离底面 2% 厚度以内的点多的一面是底
    h = p[:, 2].max() - p[:, 2].min()
    near_lo = (p[:, 2] < p[:, 2].min() + 0.02 * h).sum()
    near_hi = (p[:, 2] > p[:, 2].max() - 0.02 * h).sum()
    if near_hi > near_lo:
        p[:, 1] *= -1
        p[:, 2] *= -1
    lo, hi = p.min(0), p.max(0)
    p -= np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
    p /= (hi[0] - lo[0])
    for v, q in zip(me.vertices, p):
        v.co = Vector(q)
    me.update()
    tris = sum(len(f.vertices) - 2 for f in me.polygons)
    d = ob.modifiers.new('d', 'DECIMATE')
    d.ratio = TRIS / tris
    bpy.ops.object.modifier_apply(modifier='d')
    for f in me.polygons:
        f.use_smooth = True
    dims = [round(x, 3) for x in ob.dimensions]
    out = os.path.join(DST, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_yup=True,
                              export_normals=False, export_materials='NONE')
    print('PREP', name, '原始', tris, '→', len(me.polygons), '面，尺寸（长=1）', dims,
          '倾斜修正（度）', round(float(np.degrees(np.arccos(abs(vec[2, 0])))), 1), os.path.getsize(out) // 1024, 'KB')
