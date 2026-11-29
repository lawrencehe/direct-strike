# Colab 上装 TripoSG 的环境（tools/colab/triposg.sh 调用，#132）。Colab 自带 PyTorch + CUDA，只装 TripoSG 的依赖
import subprocess, time, os
t0 = time.time()


def sh(c):
    print('$', c, flush=True)
    r = subprocess.run(c, shell=True, capture_output=True, text=True)
    if r.returncode:
        print(r.stdout[-2000:], r.stderr[-3000:], flush=True)
        raise SystemExit(f'失败: {c}')


sh('nvidia-smi --query-gpu=name,memory.total --format=csv')
if not os.path.isdir('/content/TripoSG'):
    # 固定版本，换版本要重新试
    sh('git clone -q https://github.com/VAST-AI-Research/TripoSG.git /content/TripoSG && cd /content/TripoSG && git checkout -q fc5c40990181e2a756c4e0b1c2f4d6b5202faf8c')
sh('pip install -q diffusers transformers einops huggingface_hub opencv-python-headless trimesh omegaconf scikit-image peft jaxtyping typeguard pymeshlab timm kornia')
# diso（网格提取加速）要现场编译 CUDA，约 90 秒；不加 --no-build-isolation 会找不到 torch 而失败
sh('pip install -q --no-build-isolation diso')
print('装环境用时', round(time.time() - t0), 's', flush=True)
