"""导出仓储站的单文件试玩版（depot-play.json）。仓库根目录运行 blender -b -P assets-src/maps/depot/build.py（ds_mapkit 要 Blender 的 Python）。
西楼的模型不在这里：assets-src/maps/depot/build.sh（#389）。"""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[3]
level = json.loads((root / 'maps/depot.json').read_text())
layout = level['layout']
# 旧客户端的开发者模式只能载入单个 JSON，西楼按碰撞方块显示、用货场自带的材质。仅供本地试玩
sys.path.insert(0, str(root / 'tools/mapkit'))
from ds_mapkit.mapformat import dumps

del level['models']['depotBuilding']
level['surfaces'].pop('plaster', None)      # 抹灰是西楼模型用的，贴图在哨所的目录里
# 旧客户端没有单梯平台，用 M1 自带的碰撞方块显示台面和东梯，避免载入双梯模型。
del level['models']['centralPlatform']
layout['objects'] = [o for o in layout['objects'] if o['id'] != 'M2']
for o in layout['objects']:
    if o.get('model') == 'depotBuilding':
        del o['model']
        o['type'] = 'box'
(root / 'assets-src/maps/depot/depot-play.json').write_text(dumps(level))
