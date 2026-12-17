#!/usr/bin/env python3
# ============================================================
# 下载 yard 地图的 PBR 材质和环境光 HDRI（Poly Haven，全部 CC0），转成游戏用的文件（#50）
#
# 用法：python3 assets-src/maps/yard/fetch_textures.py [名字…]      写了名字（如 brick）就只做这几种贴图，不动别的和 HDRI
#   原始下载放 assets-src/maps/yard/raw/（不进 git，云盘有备份，也随时可重新下载）
#   成品放 assets/maps/yard/：贴图转 WebP，HDRI 原样复制
#
# 换材质：改下面的 TEXTURES，再跑一次脚本；js/world.js 的 SURFACES 按 key 取文件，
# 贴图在现实中覆盖多大（米）也写在那里。来源登记在 assets/LICENSES.md。
# 依赖：curl、ImageMagick（magick）
# ============================================================
import json, os, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../..'))
DL = os.path.join(HERE, 'raw')
OUT = os.path.join(ROOT, 'assets/maps/yard')

RES = '2k'          # 下载的分辨率（Poly Haven 提供 1k / 2k / 4k）
QUALITY = 88        # WebP 质量

# 游戏里的名字 → Poly Haven 资源 id
TEXTURES = {
    'asphalt': 'tarred_gravel',                   # 场地沥青：深灰、粗糙、有碎石的旧路面
    'concrete': 'dirty_concrete',                 # 水泥墩、高台、台阶、隔离墩：脏、有污渍
    'dirt': 'dirt',                               # 围栏外的土地：棕色、纹理均匀，大面积铺开不容易看出重复
    'brick': 'red_brick_03',                      # 出生点砖墙的平铺底（#301）：实拍的红砖墙，一张 1 米见方、14 皮砖，砖缝清楚
    'plaster': 'plastered_wall',                  # 哨所主楼和走廊的抹灰墙（#340）：灰白、粗糙、没有自带的污渍和色块，颜色（灰白 / 军绿墙裙）靠顶点色乘上去；只有哨所地图用
    'roofsheet': 'worn_corrugated_iron',          # 哨所两条走廊的波纹铁皮顶（#340）：发灰、带锈点；只有哨所地图用
}
# 每种贴图要的通道：Poly Haven 的名字 → 输出文件后缀
MAPS = {'Diffuse': 'diff', 'nor_gl': 'nor', 'Rough': 'rough'}
# 输出时缩小到多少像素（边长）。地面贴图大面积重复铺，法线和粗糙度 1k 看不出差别，
# 单张从 1.2–1.7 MB 降到几百 KB；颜色贴图离近了看得出，保留 2k（#105）
RESIZE = {'nor': 1024, 'rough': 1024}
# 个别贴图另外定：砖墙是贴着脸看的掩体，砖缝的凹凸靠法线，留 2k；粗糙度平铺底用不上（world.js 的 addTiled 只取颜色和法线），缩到最小
RESIZE_BY = {'brick': {'rough': 256}, 'plaster': {'rough': 256}, 'roofsheet': {'rough': 256}}
# 个别贴图放到别的地图目录：只有哨所用的放 assets/maps/outpost/，货场不跟着多下载（#340）
OUT_BY = {'plaster': 'outpost', 'roofsheet': 'outpost'}

HDRI = 'abandoned_parking'   # 环境光：中午、半阴的城市废墟，只用来给材质照明和反射，不当天空显示
HDRI_RES = '1k'


def api(path):
    # 用 curl 取：Python 默认的 User-Agent 会被 Poly Haven 拒绝（403）
    out = subprocess.run(['curl', '-sSf', f'https://api.polyhaven.com/{path}'], check=True, capture_output=True)
    return json.loads(out.stdout)


def download(url, dest):
    if os.path.exists(dest):
        return
    print('下载', url)
    subprocess.run(['curl', '-sSfL', '-o', dest + '.part', url], check=True)
    os.replace(dest + '.part', dest)


def main():
    os.makedirs(DL, exist_ok=True)
    os.makedirs(os.path.join(OUT, 'textures'), exist_ok=True)

    only = sys.argv[1:]
    for name, pid in TEXTURES.items():
        if only and name not in only:
            continue
        files = api(f'files/{pid}')
        for ph, suffix in MAPS.items():
            src = os.path.join(DL, f'{pid}_{suffix}_{RES}.jpg')
            download(files[ph][RES]['jpg']['url'], src)
            tdir = os.path.join(ROOT, 'assets/maps', OUT_BY[name], 'textures') if name in OUT_BY else os.path.join(OUT, 'textures')
            os.makedirs(tdir, exist_ok=True)
            dst = os.path.join(tdir, f'{name}_{suffix}.webp')
            px = RESIZE_BY.get(name, RESIZE).get(suffix)
            size = ['-resize', f'{px}x{px}'] if px else []
            subprocess.run(['magick', src, *size, '-quality', str(QUALITY), dst], check=True)
            print('  →', os.path.relpath(dst, ROOT), os.path.getsize(dst) // 1024, 'KB')

    if only:
        return
    files = api(f'files/{HDRI}')
    src = os.path.join(DL, f'{HDRI}_{HDRI_RES}.hdr')
    download(files['hdri'][HDRI_RES]['hdr']['url'], src)
    dst = os.path.join(OUT, 'env.hdr')
    shutil.copyfile(src, dst)
    print('  →', os.path.relpath(dst, ROOT), os.path.getsize(dst) // 1024, 'KB')


if __name__ == '__main__':
    main()
