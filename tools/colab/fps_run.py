# Colab 上轮流量基准和当前代码的渲染开销（tools/colab/fps.sh 调用，#271），结果写 /content/fps.json。
# 主要看 tools/render-bench.mjs：固定机位、藏起 NPC，画一帧几毫秒，同一份代码几轮之间差得很少，能比出改动的影响。
# 再各跑一次 verify 看整局的帧率作参考：NPC 走位、镜头朝向每次不同，加上 Colab 只有 2 核 CPU，同一份代码前后能差 20%，不拿它下结论。
# 每轮先基准后当前、下一轮反过来，抵掉"越跑越热"的偏差。
import os, re, subprocess, json, statistics

ROUNDS = int(os.environ.get('ROUNDS', '3'))
MODES = os.environ.get('MODES', 'duel,squad')
SECS = os.environ.get('SECONDS_PER', '5')
env = dict(os.environ, DS_GPU='nvidia', __EGL_VENDOR_LIBRARY_FILENAMES='/content/nvidia_egl.json',
           PATH='/content/node/bin:' + os.environ['PATH'],
           LD_LIBRARY_PATH='/usr/lib64-nvidia:' + os.environ.get('LD_LIBRARY_PATH', ''))

def run(side, args):
    r = subprocess.run(['node', *args], cwd=f'/content/{side}', env=env, capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr

bench = {'base': [], 'head': []}
gpu = None
for i in range(ROUNDS):
    for side in (('base', 'head') if i % 2 == 0 else ('head', 'base')):
        code, out = run(side, ['tools/render-bench.mjs', '--json', '/tmp/bench.json'])
        if not os.path.exists('/tmp/bench.json'):
            print(out[-2500:]); raise SystemExit(f'{side} 的 render-bench 没跑完（退出码 {code}）')
        b = json.load(open('/tmp/bench.json')); os.remove('/tmp/bench.json')
        gpu = gpu or b['gpu']
        bench[side].append(b)
        print(f'第 {i + 1} 轮 {side}：' + '，'.join(f"{s['name']} {s['ms']}ms（{'/'.join(map(str, s['passes']))}）" for s in b['spots']) + f"，合计 {b['total']}ms", flush=True)

fps = {}
for side in ('base', 'head'):
    code, out = run(side, ['tools/verify.mjs', '--modes', MODES, '--seconds', SECS])
    fps[side] = {m: float(f) for m, f in re.findall(r'^(\w+)\s+\d+x\d+\s+([\d.]+)fps', out, re.M)}
    if code: print(f'⚠ {side} 的 verify 有报错（退出码 {code}）：' + out[-800:])

print(f'\n显卡：{gpu}')
print('画一帧的耗时（毫秒，越小越好；每轮取各遍最小，再取几轮的中位数）：')
print(f'{"机位":<10}{"基准":>8}{"当前":>8}{"差":>9}')
summary = {}
names = [s['name'] for s in bench['base'][0]['spots']] + ['合计']
for idx, n in enumerate(names):
    pick = (lambda b: b['total']) if n == '合计' else (lambda b, idx=idx: b['spots'][idx]['ms'])
    mb = statistics.median(pick(b) for b in bench['base']); mh = statistics.median(pick(b) for b in bench['head'])
    d = (mh - mb) / mb * 100 if mb else 0
    summary[n] = {'base': mb, 'head': mh, 'diffPct': round(d, 1)}
    print(f'{n:<10}{mb:>8.2f}{mh:>8.2f}{d:>+8.1f}%')
spread = {s: [b['total'] for b in bench[s]] for s in bench}
print(f'每轮合计：基准 {spread["base"]}，当前 {spread["head"]}（同一边几轮之间的差就是误差）')
print('整局帧率（verify，参考，误差大）：' + '；'.join(f'{m} 基准 {fps["base"].get(m)} / 当前 {fps["head"].get(m)}' for m in fps['base']))
json.dump({'gpu': gpu, 'rounds': ROUNDS, 'summary': summary, 'bench': bench, 'verifyFps': fps}, open('/content/fps.json', 'w'), indent=2, ensure_ascii=False)
