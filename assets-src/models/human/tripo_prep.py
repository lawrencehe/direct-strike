# Tripo 自动绑骨（Mixamo 骨架）出来的人物 → 游戏用的朝向、尺寸、静止姿态（#222）
#   blender -b --python-exit-code 1 -P tripo_prep.py -- 输入.glb 输出.glb 身高米 参考骨架.glb
# Tripo 把模型归一到约 1 米高、正面朝 glTF +Z、静止姿态是 A 字站姿（手臂斜向下）；
# 游戏里的士兵正面朝 -Z、真人尺寸（init_soldier 约 1.73 米），动画是在 T 字站姿的骨架上做的。
# 所以：根物体转 180°、缩放到目标身高；再把每根骨头摆成和参考骨架（init_soldier）静止时同一个方向，
# 网格跟着变形后把这个姿势设成新的静止姿态。这样 tools/rig.sh add-anim 移植动画时两边的静止姿态对得上。
import bpy, sys, math, re
from mathutils import Matrix
args = sys.argv[sys.argv.index('--') + 1:]
src, dst, height, ref_path = args[0], args[1], float(args[2]), args[3]
strip = lambda n: re.sub(r'^mixamorig\d*:?', '', n)
SKIP = {'Hips'}   # 根骨头不动，不然整个人会歪

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=ref_path)
ref_objs = list(bpy.data.objects)
ref = next(o for o in ref_objs if o.type == 'ARMATURE')
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.data.objects if o not in ref_objs]
tgt = next(o for o in objs if o.type == 'ARMATURE')
meshes = [o for o in objs if o.type == 'MESH']
bpy.context.view_layer.update()

# 1. 转 180°、缩放到目标身高
top = max((o.matrix_world @ v.co).z for o in meshes for v in o.data.vertices)
s = height / top
for ob in objs:
    if ob.parent is None:
        ob.rotation_mode = 'XYZ'
        ob.rotation_euler.z += math.pi
        ob.scale = [c * s for c in ob.scale]
bpy.context.view_layer.update()

# 2. 骨头摆成参考骨架静止时的方向（父骨头先摆）。方向用"指向同名子骨头"，和 tools/rig.py add-anim 检查静止姿态的算法一样；
#    没有同名子骨头的（指尖、脚尖末端）用骨头自身的朝向
ref_bones = {strip(b.name): b for b in ref.data.bones}
def ref_vec(rb, child_name):
    if child_name:
        rc = next(c for c in rb.children if strip(c.name) == child_name)
        return (ref.matrix_world @ rc.head_local) - (ref.matrix_world @ rb.head_local)
    return (ref.matrix_world @ rb.tail_local) - (ref.matrix_world @ rb.head_local)
order = []
def visit(b):
    order.append(b)
    for c in b.children: visit(c)
for b in tgt.pose.bones:
    if b.parent is None: visit(b)
changed = []
for b in order:
    n = strip(b.name)
    if n in SKIP or n not in ref_bones: continue
    rb = ref_bones[n]
    rchild = {strip(c.name) for c in rb.children}
    child = next((c for c in b.children if strip(c.name) in rchild), None)
    M = tgt.matrix_world @ b.matrix
    head = M.translation.copy()
    cur = ((tgt.matrix_world @ child.head) if child else (tgt.matrix_world @ b.tail)) - head
    q = cur.rotation_difference(ref_vec(rb, strip(child.name) if child else None))
    ang = math.degrees(q.angle)
    if ang < 2: continue
    b.matrix = tgt.matrix_world.inverted() @ (Matrix.Translation(head) @ q.to_matrix().to_4x4() @ Matrix.Translation(-head) @ M)
    bpy.context.view_layer.update()
    changed.append(f'{n} {ang:.0f}°')
print('RESULT 摆正的骨头:', ', '.join(changed))

# 3. 网格按这个姿势变形，再把姿势设成静止姿态
for m in meshes:
    mod = next((x for x in m.modifiers if x.type == 'ARMATURE'), None)
    if not mod: continue
    bpy.context.view_layer.objects.active = m
    bpy.ops.object.modifier_copy(modifier=mod.name)
    bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = tgt
tgt.select_set(True)
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')

# 4. 删掉参考骨架和所有动画，导出
for o in ref_objs: bpy.data.objects.remove(o, do_unlink=True)
for ob in objs:
    if ob.animation_data: ob.animation_data.action = None
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_animations=True, export_animation_mode='ACTIONS',
                          export_skins=True, export_image_format='AUTO', export_force_sampling=False)
print(f'RESULT 原高 {top:.3f} → {height} 米（×{s:.3f}），转 180°，静止姿态对齐 {ref_path.split("/")[-1]}')
