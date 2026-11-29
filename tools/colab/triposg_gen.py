# Colab 上用 TripoSG 从参考图生成 3D 底模（tools/colab/triposg.sh 调用，#132）
# 输入 /content/in/<名字>.<扩展名>，输出 /content/out/<名字>-rgba.png（抠好的图）、<名字>-input.png（喂给模型的图）、
# <名字>-s<种子>.glb（只有形状，约 100 万面）、stats.json（每个模型的用时、面数、显存峰值）
import sys, os, time, glob, json
import numpy as np, torch
from PIL import Image
t0 = time.time()
os.chdir('/content/TripoSG')
sys.path[:0] = ['/content/TripoSG', '/content/TripoSG/scripts']
from huggingface_hub import snapshot_download
NAMES = os.environ['NAMES'].split(',')
SEEDS = [int(s) for s in os.environ.get('SEEDS', '42').split(',')]
os.makedirs('/content/out', exist_ok=True)

# 1. 抠图：BiRefNet（MIT）。不用 TripoSG 自带的 RMBG-1.4，它的授权不能商用
from transformers import AutoModelForImageSegmentation
from torchvision import transforms
# 带远端代码（trust_remote_code），固定版本，不会悄悄换成新代码
bir = AutoModelForImageSegmentation.from_pretrained('ZhengPeng7/BiRefNet', revision='e2bf8e4460fc8fa32bba5ea4d94b3233d367b0e4', trust_remote_code=True).cuda().eval().half()
tf = transforms.Compose([transforms.Resize((1024, 1024)), transforms.ToTensor(),
                         transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])])
for n in NAMES:
    im = Image.open(glob.glob(f'/content/in/{n}.*')[0]).convert('RGB')
    with torch.no_grad():
        pred = bir(tf(im).unsqueeze(0).cuda().half())[-1].sigmoid().float().cpu()[0, 0]
    rgba = im.copy()
    rgba.putalpha(transforms.functional.to_pil_image(pred).resize(im.size))
    rgba.save(f'/content/out/{n}-rgba.png')
del bir
torch.cuda.empty_cache()
print('抠图', round(time.time() - t0), 's', flush=True)

# 2. TripoSG（MIT，权重 VAST-AI/TripoSG，读图用 DINOv2）
from triposg.pipelines.pipeline_triposg import TripoSGPipeline
import triposg.schedulers.scheduling_rectified_flow, triposg.models.autoencoders, triposg.models.transformers  # 新版 diffusers 要先导入自定义组件
from image_process import prepare_image
import trimesh
wd = '/content/weights/TripoSG'
snapshot_download(repo_id='VAST-AI/TripoSG', local_dir=wd)
pipe = TripoSGPipeline.from_pretrained(wd).to('cuda', torch.float16)
print('加载模型', round(time.time() - t0), 's', flush=True)
stats = {}
for n in NAMES:
    img = prepare_image(f'/content/out/{n}-rgba.png', bg_color=np.array([1.0, 1.0, 1.0]), rmbg_net=None)
    img.save(f'/content/out/{n}-input.png')
    for s in SEEDS:
        t1 = time.time()
        with torch.no_grad():
            o = pipe(image=img, generator=torch.Generator(device='cuda').manual_seed(s),
                     num_inference_steps=50, guidance_scale=7.0).samples[0]
        mesh = trimesh.Trimesh(o[0].astype(np.float32), np.ascontiguousarray(o[1]))
        mesh.export(f'/content/out/{n}-s{s}.glb')
        stats[f'{n}-s{s}'] = dict(sec=round(time.time() - t1, 1), faces=int(len(mesh.faces)),
                                  peak_gb=round(torch.cuda.max_memory_allocated() / 1e9, 2))
        print(n, s, stats[f'{n}-s{s}'], flush=True)
json.dump(stats, open('/content/out/stats.json', 'w'), indent=1)
print('生成用时', round(time.time() - t0), 's', flush=True)
