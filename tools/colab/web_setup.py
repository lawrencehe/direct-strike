# Colab 上准备跑游戏的环境（tools/colab/fps.sh 调用，#271）：Node、Playwright 的 Chromium、NVIDIA 的 EGL，
# 解开 /content/head.tgz（当前代码），有 /content/base.tgz（基准）时也解开，基准的 tools/ 换成当前的（同一把尺子）。
# tools/colab/tests.sh（全套回归测试）只传 head。
# 在 Colab 的 Jupyter 内核里跑，所以全用 subprocess 调 shell。
import os, subprocess, json, time

def sh(cmd):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, executable='/bin/bash')
    if r.returncode:
        print((r.stdout + r.stderr)[-3000:])
        raise SystemExit(f'失败：{cmd}')
    return r.stdout

t0 = time.time()
print(sh('nvidia-smi --query-gpu=name,driver_version --format=csv,noheader').strip(), '，CPU', sh('nproc').strip(), '核')
# Node：Colab 自带的版本不一定够新，装官方的 22
if not os.path.exists('/content/node/bin/node'):
    sh('mkdir -p /content/node && curl -fsSL https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.xz | tar -xJ --strip-components=1 -C /content/node')
os.environ['PATH'] = '/content/node/bin:' + os.environ['PATH']
# map-check 用 rsvg-convert 把俯视图转 PNG（map-layout、mapkit 测试要）
sh('command -v rsvg-convert >/dev/null || (apt-get -qq update && apt-get -qq install -y librsvg2-bin >/dev/null)')
# Blender（mapkit 测试要）：官方 Linux 版，版本和 astra 一样；装在 /content/blender，fps_run / tests_run 把它加进 PATH
BLENDER = 'https://download.blender.org/release/Blender5.3/blender-5.3.1-linux-x64.tar.xz'
if os.environ.get('NO_BLENDER', '1') != '1' and not os.path.exists('/content/blender/blender'):
    sh(f'mkdir -p /content/blender && curl -fsSL {BLENDER} | tar -xJ --strip-components=1 -C /content/blender')
    sh('apt-get -qq install -y libxkbcommon0 libsm6 libxi6 libxxf86vm1 libxfixes3 libxrender1 libgl1 >/dev/null 2>&1 || true')
    print(sh('/content/blender/blender -b --version 2>&1 | head -1').strip())
# Chromium 用 ANGLE 的 GL/EGL 后端时经 glvnd 找 EGL 厂商库；Colab 只登记了 Mesa，补一个指到 NVIDIA 的（fps_run.py 设环境变量用它）
nv = '/usr/lib64-nvidia/libEGL_nvidia.so.0'
if not os.path.exists(nv):
    raise SystemExit(f'没有 {nv}：这个会话没分到 NVIDIA 显卡？')
json.dump({'file_format_version': '1.0.0', 'ICD': {'library_path': nv}}, open('/content/nvidia_egl.json', 'w'))
HAS_BASE = os.path.exists('/content/base.tgz')
for d in ('head', 'base') if HAS_BASE else ('head',):
    sh(f'rm -rf /content/{d} && mkdir -p /content/{d} && tar -xzf /content/{d}.tgz -C /content/{d}')
if HAS_BASE:
    sh('rm -rf /content/base/tools && cp -r /content/head/tools /content/base/tools')
sh('cd /content/head/tools && npm ci --no-audit --no-fund --loglevel=error')
sh('cd /content/head/tools && npx playwright install --with-deps chromium > /content/pw-install.log 2>&1')
if HAS_BASE:
    sh('rm -rf /content/base/tools/node_modules && ln -s /content/head/tools/node_modules /content/base/tools/node_modules')
print(f'环境装好，{time.time() - t0:.0f} 秒')
