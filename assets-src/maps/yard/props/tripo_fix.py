# ============================================================
# Tripo 底模的贴图修正（#169）：参考图里的光照被画进了颜色贴图、漆面和帆布的粗糙度偏低时用。
# 原来在 military-truck/build.py 里（那辆整车由 Tripo 生成的卡车，#155）；卡车改成代码建模后（#268）挪到这里给别的 Tripo 底模用。
#
# 用法（在加工脚本里，导入 glb 以后、导出以前）：
#   import tripo_fix
#   tripo_fix.fix_textures(fix_color=True)      # 颜色也压；只修粗糙度和金属度就不写
#
# 颜色：亮度（sRGB 值）超过 knee 的部分按 slope 压缩，暗处不动，色相不变。
#   先比一比顶面和侧面的亮度：朝上的面明显更亮（例如 0.6 对 0.2）才压；生成时开了 delight 的底模一般不用。
# 粗糙度：线性抬到 rough_min ~ 1；金属度乘 metal_scale（锈和旧漆不该反光）。
# ============================================================
import bpy


def fix_textures(fix_color=False, knee=0.25, slope=0.30, rough_min=0.55, metal_scale=0.5):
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
        if kind == 'Color' and not fix_color:
            continue
        if kind == 'Color':
            lum = a[:, 0] * 0.2126 + a[:, 1] * 0.7152 + a[:, 2] * 0.0722
            new = np.where(lum > knee, knee + (lum - knee) * slope, lum)
            k = np.where(lum > 1e-4, new / np.maximum(lum, 1e-4), 1.0)
            a[:, :3] *= k[:, None]
            print('FIX color mean %.3f -> %.3f' % (lum.mean(), new.mean()))
        else:   # ORM：R 遮蔽、G 粗糙度、B 金属度
            r0 = a[:, 1].mean()
            a[:, 1] = rough_min + (1 - rough_min) * a[:, 1]
            a[:, 2] *= metal_scale
            print('FIX rough mean %.2f -> %.2f' % (r0, a[:, 1].mean()))
        img.pixels.foreach_set(a.ravel())
        img.update()
        img.pack()   # 改过的像素重新打包，导出时用新图
