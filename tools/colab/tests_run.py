# Colab 上跑全套回归测试（tools/colab/tests.sh 调用，#271），边跑边打印，跑完把 tools/out/tests 打包成 /content/tests-out.tgz。
import os, subprocess, shlex
env = dict(os.environ, DS_GPU='nvidia', __EGL_VENDOR_LIBRARY_FILENAMES='/content/nvidia_egl.json',
           PATH='/content/node/bin:/content/blender:' + os.environ['PATH'],
           LD_LIBRARY_PATH='/usr/lib64-nvidia:' + os.environ.get('LD_LIBRARY_PATH', ''))
p = subprocess.Popen(['node', 'tools/run-tests.mjs', *shlex.split(os.environ.get('ARGS', ''))], cwd='/content/head', env=env,
                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
for line in p.stdout:
    print(line, end='', flush=True)
p.wait()
subprocess.run('tar -czf /content/tests-out.tgz -C /content/head/tools/out/tests .', shell=True)
print(f'run-tests 退出码 {p.returncode}')
