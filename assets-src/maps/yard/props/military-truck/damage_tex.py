"""军用卡车的破损贴图（#268）：把 codex 生成的 5 张破损参考图处理成建模脚本直接用的两张图。
用法：blender -b --factory-startup --python assets-src/maps/yard/props/military-truck/damage_tex.py
输入：raw/ref-gen/codex/dmg-*.png（提示词在 ref/gen/codex-dmg-*.txt）
输出：ref/dmg/holes.webp  3×3 九种弹孔 / 弹片伤，漆面抠成透明（只留孔、翻起的铁皮、露铁、锈），烘进车身贴图（远看的那一层）
      ref/dmg/glass.webp  破损图集 2048×2048，游戏里直接用：上半张是碎掉的左挡风玻璃、带弹孔的右挡风玻璃、车窗的碎碴、
                          打烂的大灯、一块完整的脏玻璃（洋红 = 没有玻璃的地方，抠成透明）；左下角是 holes 那九格（贴片用）
为什么用生成的图：破损的形状（撕开的铁皮、玻璃的裂纹）用代码画出来都是规整的圆和三角形，一眼假。"""
import bpy, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw', 'ref-gen', 'codex')
DST = os.path.join(HERE, 'ref', 'dmg')


def load(name):
    im = bpy.data.images.load(os.path.join(RAW, name))
    w, h = im.size
    a = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[::-1].copy()        # 行 0 在上；值是 sRGB 原值（0~1）


def save(arr, name):
    h, w = arr.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=True)
    im.alpha_mode = 'STRAIGHT'
    im.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).astype(np.float32).ravel())
    im.filepath_raw = os.path.join(DST, name)
    im.file_format = 'WEBP'
    im.save(quality=92)
    print('WROTE', name, w, h)


def blur(a, r, n=3):
    """盒式模糊 n 遍，近似高斯"""
    for _ in range(n):
        for ax in (0, 1):
            pad = [(0, 0)] * a.ndim
            pad[ax] = (r + 1, r)
            c = np.cumsum(np.pad(a, pad, mode='edge'), axis=ax, dtype=np.float64)
            hi = np.take(c, range(2 * r + 1, c.shape[ax]), axis=ax)
            lo = np.take(c, range(0, c.shape[ax] - 2 * r - 1), axis=ax)
            a = ((hi - lo) / (2 * r + 1)).astype(np.float32)
    return a


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def resize(a, w, h):
    """双线性缩放（缩小前先模糊一下，免得锯齿）"""
    H, W = a.shape[:2]
    k = int(max(W / w, H / h) / 2)
    if k >= 1:
        a = blur(a, k, 1)
    ys = (np.arange(h) + 0.5) * H / h - 0.5
    xs = (np.arange(w) + 0.5) * W / w - 0.5
    y0 = np.clip(np.floor(ys).astype(int), 0, H - 2); x0 = np.clip(np.floor(xs).astype(int), 0, W - 2)
    fy = np.clip(ys - y0, 0, 1)[:, None, None]; fx = np.clip(xs - x0, 0, 1)[None, :, None]
    A, B = a[y0][:, x0], a[y0][:, x0 + 1]
    C, D = a[y0 + 1][:, x0], a[y0 + 1][:, x0 + 1]
    return (A * (1 - fx) + B * fx) * (1 - fy) + (C * (1 - fx) + D * fx) * fy


def holes():
    a = load('dmg-holes.png')
    rgb = a[..., :3]
    paint = np.median(rgb.reshape(-1, 3), axis=0)
    d = np.sqrt(((rgb - paint) ** 2).sum(-1))
    al = smooth(blur(d, 2, 2), 0.055, 0.14)          # 跟漆色差得远的才留：黑洞、灰铁、橙锈、翻起来的亮边
    al = np.maximum(al, smooth(blur(al, 5, 2), 0.25, 0.7))   # 把孔中间零碎的缝补上
    # 每格四周羽化到 0，贴的时候不会露出方块边
    H, W = al.shape
    n = 3
    yy = (np.arange(H) + 0.5) / H * n % 1.0; xx = (np.arange(W) + 0.5) / W * n % 1.0
    wy = smooth(np.minimum(yy, 1 - yy), 0.03, 0.14); wx = smooth(np.minimum(xx, 1 - xx), 0.03, 0.14)
    al = al * wy[:, None] * wx[None, :]
    rgb = rgb * np.array([0.74, 0.70, 0.66], dtype=np.float32)     # 压暗一点、偏暖：车身是脏的旧漆，原图的灰铁皮贴上去太白
    out = np.dstack([rgb, al])
    out = resize(out, 1024, 1024)
    save(out, 'holes.webp')
    return out


def key(name):
    """洋红抠成透明，去掉边上的洋红溢色，透明的地方填上附近玻璃的颜色（免得缩小后渗出洋红边）"""
    a = load(name)
    rgb = a[..., :3].copy()
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mag = np.minimum(r, b) - g
    al = 1 - smooth(mag, 0.12, 0.40)
    al = smooth(blur(al, 1, 1), 0.45, 0.95)         # 往里收一个像素
    spill = np.clip(mag, 0, 1)
    rgb[..., 0] -= spill; rgb[..., 2] -= spill
    solid = (al > 0.9).astype(np.float32)
    fill = blur(rgb * solid[..., None], 12, 2) / np.maximum(blur(solid, 12, 2), 1e-4)[..., None]
    far = blur(rgb * solid[..., None], 60, 1) / np.maximum(blur(solid, 60, 1), 1e-4)[..., None]
    fill = np.where(blur(solid, 12, 2)[..., None] > 0.02, fill, far)
    rgb = rgb * solid[..., None] + fill * (1 - solid[..., None])
    return np.dstack([np.clip(rgb, 0, 1), al])


def glass(hole_img):
    atlas = np.zeros((2048, 2048, 4), dtype=np.float32)
    atlas[1024:, :1024] = hole_img

    def put(img, x, y, w, h):
        atlas[y:y + h, x:x + w] = resize(img, w, h)
    wl, wr = key('dmg-ws-left.png'), key('dmg-ws-right.png')
    put(wl, 0, 0, 768, 512)
    put(wr, 0, 512, 768, 512)
    put(key('dmg-side.png'), 768, 0, 1024, 512)
    lamp = key('dmg-lamp.png'); lamp[..., :3] *= 0.8          # 压暗一点，跟脏车身接得上
    put(lamp, 768, 512, 512, 512)
    H, W = wr.shape[:2]
    clean = wr[int(H * 0.08):int(H * 0.60), int(W * 0.52):int(W * 0.98)][:, ::-1]     # 右挡风玻璃上没有弹孔的一块，当完整的脏玻璃
    clean[..., 3] = 1
    put(clean, 1280, 512, 768, 512)
    save(atlas, 'glass.webp')


os.makedirs(DST, exist_ok=True)
glass(holes())
