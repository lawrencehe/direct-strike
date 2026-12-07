# ============================================================
# 音效成品生成：从原始录音里切出要用的片段，再做"游戏化"的音效设计（#260），压成 mp3 放到 assets/sound/。
# 用 Blender 自带的 aud（读写音频、mp3 编码）和 numpy（剪切、滤波、混音），开发机不用另装 ffmpeg：
#   blender -b --python assets-src/sound/build.py            全部重做
#   blender -b --python assets-src/sound/build.py -- 名字…   只做这几段（例如 sniper-1 sniper-2）
# 听着哪段不对，改下面 CLIPS 里的切点 / 配方参数再跑一遍。来源和授权见 assets/LICENSES.md（#45）。
#
# 为什么要设计（#260）：真实枪声录音偏薄——能量集中在 250 Hz ~ 4 kHz，没有"咚"的低频冲击，只有开头约 10 ms 很响，
# 游戏里听着闷、不刺激。游戏要的是夸张的效果，所以每发枪声 / 爆炸在录音上叠几层合成的声音再压响：
#   低频冲击（正弦从高往低扫，"咚"）+ 轰鸣（低通噪声，手机外放也听得到的 50 ~ 400 Hz）+ 高频脆响（极短的高通噪声，"啪"）
#   + 中高频提亮 + 压缩（让响的部分持续更久）+ 饱和失真（更"脏"更狠）+ 立体声的室外回声（早反射 + 噪声尾巴）。
# 素材库是一对左右分开很远的麦克风，两个声道几乎不相关，平均成单声道会让起音变糊、损失 3 ~ 4 dB；
# 狙击（Tikka）的左声道几乎全是 20 Hz 以下的气浪冲麦声。所以只用一个声道：自动挑超低频占比少的那个。
# ============================================================
import os
import sys
import zlib
import aud
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(HERE, 'raw', 'Prepared SFX Library')   # The Free Firearm Sound Library 的 Prepared 版（CC0，329 MB，不入仓库，在云盘）
SRC = os.path.join(HERE, 'source')                  # 其他小素材（CC0，入仓库）
OUT = os.path.join(HERE, '..', '..', 'assets', 'sound')
RATE = 44100
BITRATE = 96000          # 换弹这种单声道的小段
BITRATE_STEREO = 128000  # 设计过的立体声枪声 / 爆炸
PEAK_DB = -3.0           # 设计过的段峰值归一化到这里：压缩过的声音转 mp3 后峰值会冒出 2 dB 左右，留余量免得解码后削波

def lib(p): return os.path.join(LIB, p)
def src(p): return os.path.join(SRC, p)

# 设计配方（参数含义见下面 gun() / heavy() / frag() / flash()）。负责人从样音里选定的版本（#260）：
GUN = dict(kick=(180, 65, 0.02, 0.06), kick_gain=0.35, crack=0.9, drive=3.0, tail=0.35, tail_decay=0.35, slap=0.12, presence=1.2)   # AK 选的 A 版"干脆有劲"，M4 同样
PISTOL = dict(GUN, kick=(220, 75, 0.015, 0.05), kick_gain=0.3, drive=3.5, tail=0.3, tail_decay=0.3, slap=0.1)
SNIPER = dict(kick=(110, 42, 0.04, 0.16), kick_gain=0.7, boom=0.5, drive=6.0, thresh=0.2, tail=0.7, tail_decay=0.8, slap=0.22)        # 第二版 C"重炮感"
FAR = dict(kick=(150, 60, 0.02, 0.05), kick_gain=0.2, crack=0.4, drive=2.0, tail=0.3, tail_decay=0.5, slap=0.15, presence=0.8)    # NPC 的中距枪声：轻一点处理，远近感靠游戏里按距离衰减和低通

# 每段：src 文件，at 在这个时间之后找起音（第一个超过 trigger × 这 dur 秒内峰值的采样），dur 保留多长，
# fade 结尾淡出多长，pre 起音前留多少（秒）。design 是设计配方的种类和参数；没有 design 的（换弹）照旧剪成单声道。
# 枪声文件里每个都录了好几发，at 选的是其中一发（近距 = near distance，中距 = mid distance，见素材库的 Prepared Master Sheet.csv）。
CLIPS = {
    # 自己开枪：近距录音，每把枪两发，播放时随机挑
    'ak-1':      dict(src=lib('AK-47/C_28P.wav'), at=0.5, dur=0.9, fade=0.15, design=('gun', GUN)),
    'ak-2':      dict(src=lib('AK-47/C_28P.wav'), at=3.1, dur=0.9, fade=0.15, design=('gun', GUN)),
    'm4-1':      dict(src=lib('AR-15/D_32P.wav'), at=0.6, dur=0.9, fade=0.15, design=('gun', GUN)),
    'm4-2':      dict(src=lib('AR-15/D_32P.wav'), at=5.5, dur=0.9, fade=0.15, design=('gun', GUN)),
    # 狙击枪（#110）：Tikka T3 栓动步枪 .30-06，比 AK 重得多，做成"重炮"：更厚的低频、更狠的压缩失真、更长的回声
    'sniper-1':  dict(src=lib('Tikka/W_29P.wav'), at=0.4, dur=1.9, fade=0.2, design=('heavy', SNIPER)),
    'sniper-2':  dict(src=lib('Tikka/W_29P.wav'), at=5.5, dur=1.9, fade=0.2, design=('heavy', SNIPER)),
    'pistol-1':  dict(src=lib('Walther PPQ/X_39P.wav'), at=1.3, dur=0.8, fade=0.15, design=('gun', PISTOL)),
    'pistol-2':  dict(src=lib('Walther PPQ/X_39P.wav'), at=6.3, dur=0.8, fade=0.15, design=('gun', PISTOL)),
    # NPC 开枪：中距录音（自带远处的回声尾巴）
    'ak-far':     dict(src=lib('AK-47/C_31P.wav'), at=0.2, dur=1.4, fade=0.4, design=('gun', FAR)),
    'm4-far':     dict(src=lib('AR-15/D_24P.wav'), at=3.8, dur=1.4, fade=0.4, design=('gun', FAR)),
    'pistol-far': dict(src=lib('Walther PPQ/X_31P.wav'), at=1.0, dur=1.2, fade=0.4, design=('gun', FAR)),
    # 换弹：气枪录的换弹声（Gun reload sounds）切成四个动作，不做设计
    'mag-out':      dict(src=src('oga-assaultriflereload1.wav'), at=0.1, dur=0.42, fade=0.12, trigger=0.15),
    'mag-in':       dict(src=src('oga-assaultriflereload1.wav'), at=0.95, dur=0.55, fade=0.2, trigger=0.15),
    'rack-back':    dict(src=src('oga-gunreload1.wav'), at=0.75, dur=0.32, fade=0.1, trigger=0.15),
    'rack-forward': dict(src=src('oga-gunreload1.wav'), at=1.2, dur=0.4, fade=0.15, trigger=0.15),
    # 手雷：礼炮的爆响 + Kenney 的低频轰鸣 + 合成的低频冲击、轰鸣、爆裂、碎片落地、第二下滚雷、长回声（负责人选的第二版 C）
    'frag':  dict(src=src('oga-bang-cannon_02.ogg'), at=0, dur=3.2, fade=0.2,
                  design=('frag', dict(layer=src('kenney-low_frequency_explosion_000.wav'), kick_gain=0.9, boom=0.7, drive=5.0, thresh=0.2, tail_decay=1.2, debris=0.8))),
    # 闪光弹：更短更尖的爆响，加脆响和短回声
    'flash': dict(src=src('oga-bang-cannon_03.ogg'), at=0, dur=1.2, fade=0.2, design=('flash', dict())),
}


def load(path):
    """读成 RATE 采样率的 float64 数组，形状 (采样数, 声道数)。"""
    d = aud.Sound(path).resample(RATE, True).data().astype(np.float64)
    return d if d.ndim == 2 else d.reshape(-1, 1)


def pick_channel(x):
    """立体声里挑一个声道：20 Hz 以下（气浪冲麦、听不见）的能量占比少的那个。"""
    if x.shape[1] == 1: return x[:, 0]
    def sub(y):
        S = np.abs(np.fft.rfft(y)) ** 2; f = np.fft.rfftfreq(len(y), 1 / RATE)
        return S[f < 20].sum() / max(1e-12, S.sum())
    return min((x[:, i] for i in range(x.shape[1])), key=sub)


_cache = {}
def cut(c, keep_channels=False):
    """按 at / trigger / pre / dur 切一段，返回 (数组, 起音位置相对片段开头的采样数)。"""
    path = c['src']
    if path not in _cache: _cache[path] = load(path)
    x = _cache[path]
    a = int(c['at'] * RATE)
    level = np.abs(x).max(axis=1)
    seg = level[a:]
    trig = c.get('trigger', 0.3) * seg[: int(RATE * c['dur'])].max()   # 只看 at 之后 dur 秒内的峰值，免得找到后面更响的一下
    on = a + int(np.argmax(seg > trig))
    pre = int(c.get('pre', 0.004) * RATE)
    start = max(0, on - pre)
    y = x[start: start + int(c['dur'] * RATE)].copy()
    if not keep_channels: y = y.mean(axis=1)
    return y, on - start


# ---------- 设计用的小工具 ----------
def filt(y, lo=0, hi=0, order=2):
    """频域里的巴特沃斯式高通（lo）/ 低通（hi），零相位。"""
    n = len(y); Y = np.fft.rfft(y, 2 * n); f = np.fft.rfftfreq(2 * n, 1 / RATE) + 1e-9; g = np.ones_like(f)
    if lo: g *= 1 / np.sqrt(1 + (lo / f) ** (2 * order))
    if hi: g *= 1 / np.sqrt(1 + (f / hi) ** (2 * order))
    return np.fft.irfft(Y * g)[:n]

def env(n, decay, attack=0.0005):
    t = np.arange(n) / RATE
    return np.minimum(1, t / attack) * np.exp(-t / decay)

def kick(n, f0, f1, sweep, decay):
    """低频冲击：正弦从 f0 往 f1 指数下滑（sweep 秒），音量按 decay 衰减。"""
    t = np.arange(n) / RATE
    f = f1 + (f0 - f1) * np.exp(-t / sweep)
    return np.sin(2 * np.pi * np.cumsum(f) / RATE) * env(n, decay)

def sat(y, drive): return np.tanh(y * drive) / np.tanh(drive)
def norm(y, db=-1.0): return y * (10 ** (db / 20)) / max(1e-9, np.abs(y).max())

def comp(y, thresh=0.25, ratio=6, attack=0.001, release=0.08):
    """峰值压缩：包络超过 thresh 的部分按 ratio 压下去。"""
    e = np.abs(y); a = np.exp(-1 / (attack * RATE)); r = np.exp(-1 / (release * RATE))
    out = np.empty_like(e); v = 0.0
    for i, x in enumerate(e):
        v = a * v + (1 - a) * x if x > v else r * v + (1 - r) * x
        out[i] = v
    g = np.where(out > thresh, (thresh + (out - thresh) / ratio) / np.maximum(out, 1e-9), 1)
    return y * g

def tail(rng, n, decay, hi, delay=0.0, rise=0.02):
    """室外回声的尾巴：滤过的噪声慢慢衰减。左右各生成一条，立体声就宽了。"""
    t = np.arange(n) / RATE
    e = np.where(t < delay, 0, np.minimum(1, (t - delay) / rise) * np.exp(-(t - delay) / decay))
    return filt(rng.standard_normal(n), 120, hi) * e

def echo(y, delay, lo, hi, gain):
    """一次墙面反射（slapback）。"""
    n = len(y); d = int(delay * RATE); out = np.zeros(n)
    out[d:] = filt(y, lo, hi)[: n - d] * gain
    return out

def fit(y, n):
    out = np.zeros(n); m = min(n, len(y)); out[:m] = y[:m]; return out


# ---------- 配方 ----------
def gun(c, p, rng):
    """步枪 / 手枪：录音（提亮中高频）+ 低频冲击 + 高频脆响，压缩、饱和，加左右不同的回声。"""
    x, _ = cut(c, keep_channels=True)
    n = int(c['dur'] * RATE)
    body = norm(fit(filt(pick_channel(x), 90, 9000), n))
    body = norm(body + filt(body, 1800, 7000) * p['presence'])
    k = kick(n, *p['kick']) * p['kick_gain']
    cr = filt(rng.standard_normal(n), 2500, 14000) * env(n, 0.012) * p['crack']
    dry = norm(sat(comp(body + k + cr, 0.3, 5), p['drive']))
    l = tail(rng, n, p['tail_decay'], 2500, 0.01) * p['tail'] + echo(dry, p['slap'], 200, 3000, 0.28)
    r = tail(rng, n, p['tail_decay'], 2500, 0.014) * p['tail'] + echo(dry, p['slap'] + 0.06, 200, 2000, 0.16)
    return np.stack([dry + l, dry + r], 1)

def heavy(c, p, rng):
    """狙击：在 gun 的基础上再叠 50 ~ 350 Hz 的轰鸣、压得更狠，回声更长更响。"""
    x, _ = cut(c, keep_channels=True)
    n = int(c['dur'] * RATE)
    body = norm(fit(filt(pick_channel(x), 90, 9000), n))
    body = norm(body + filt(body, 1800, 7000) * 1.6)
    k = kick(n, *p['kick']) * p['kick_gain']
    bm = norm(filt(rng.standard_normal(n), 60, 350, 3) * env(n, 0.12, 0.002)) * p['boom']
    cr = filt(rng.standard_normal(n), 2500, 14000) * env(n, 0.012) * 1.1
    dry = norm(sat(comp(body + k + bm + cr, p['thresh'], 8, release=0.12), p['drive']))
    l = tail(rng, n, p['tail_decay'], 1800, 0.01, 0.03) * p['tail'] + echo(dry, p['slap'], 150, 2500, 0.35)
    r = tail(rng, n, p['tail_decay'], 1800, 0.016, 0.03) * p['tail'] + echo(dry, p['slap'] + 0.09, 150, 1800, 0.22)
    return np.stack([dry + l, dry + r], 1)

def frag(c, p, rng):
    """手雷：礼炮 + 低频层 + 冲击 + 轰鸣 + 爆裂，压缩饱和；0.28 秒后再来一下滚雷；碎片落地的沙沙声和长回声铺在左右。"""
    n = int(c['dur'] * RATE)
    b, _ = cut(c); b = norm(fit(filt(b, 40, 10000), n))
    lay, _ = cut(dict(src=p['layer'], at=0, dur=c['dur'])); lay = norm(fit(lay, n))
    k = kick(n, 100, 38, 0.06, 0.4) * p['kick_gain']
    bm = norm(filt(rng.standard_normal(n), 50, 400, 3) * env(n, 0.35, 0.002)) * p['boom']
    cr = filt(rng.standard_normal(n), 1500, 16000) * env(n, 0.05) * 1.4
    deb = np.zeros(n)
    for _ in range(200):   # 碎片 / 砂石落地：一串随机的短"沙"声，越往后越稀越轻
        s = int(RATE * (0.1 + rng.exponential(0.45)))
        if s >= n - 400: continue
        deb[s: s + 300] += rng.standard_normal(300) * np.exp(-np.arange(300) / 40) * 0.5 * np.exp(-s / RATE / 0.8)
    deb = filt(deb, 2000, 12000) * p['debris']
    dry = sat(comp(b * 0.9 + lay * 0.8 + k + bm + cr, p['thresh'], 8, release=0.25), p['drive'])
    dry = norm(dry) + echo(dry, 0.28, 40, 600, 0.45)
    l = tail(rng, n, p['tail_decay'], 1400, 0.02, 0.06) * 0.75 + deb
    r = tail(rng, n, p['tail_decay'], 1400, 0.035, 0.06) * 0.75 + np.roll(deb, 90)
    return np.stack([dry + l, dry + r], 1)

def flash(c, p, rng):
    """闪光弹：尖锐的爆响 + 脆响，压缩，短回声。"""
    n = int(c['dur'] * RATE)
    b, _ = cut(c); b = norm(fit(filt(b, 80, 12000), n))
    cr = filt(rng.standard_normal(n), 2000, 16000) * env(n, 0.02) * 1.2
    k = kick(n, 160, 60, 0.02, 0.06) * 0.4
    dry = norm(sat(comp(b + cr + k, 0.25, 6), 3.0))
    l = tail(rng, n, 0.45, 3000, 0.01) * 0.35 + echo(dry, 0.13, 200, 3000, 0.25)
    r = tail(rng, n, 0.45, 3000, 0.015) * 0.35 + echo(dry, 0.19, 200, 2500, 0.15)
    return np.stack([dry + l, dry + r], 1)

RECIPES = dict(gun=gun, heavy=heavy, frag=frag, flash=flash)


def fade(y, c):
    """开头 2ms 淡入防爆音，结尾按 fade 淡出到静音。y 是 (采样数, 声道数)。"""
    fi = int(0.002 * RATE)
    y[:fi] *= np.linspace(0, 1, fi)[:, None]
    fo = min(len(y), int(c['fade'] * RATE))
    y[-fo:] *= (np.exp(np.linspace(0, -7, fo)) * np.linspace(1, 0, fo) ** 0.3)[:, None] if 'design' not in c else (np.linspace(1, 0, fo) ** 2)[:, None]
    return y


def build(name, c):
    if 'design' in c:
        kind, p = c['design']
        rng = np.random.default_rng(zlib.crc32(name.encode()))   # 每段固定的随机种子，重跑结果一样
        y = norm(fade(RECIPES[kind](c, p, rng), c), PEAK_DB)
        channels, bitrate = aud.CHANNELS_STEREO, BITRATE_STEREO
    else:
        y, _ = cut(c)
        y = norm(fade(y.reshape(-1, 1), c), -1)   # 峰值归一化到 -1 dBFS：各段之间的相对音量在 config.js 的 audio.samples 里调
        channels, bitrate = aud.CHANNELS_MONO, BITRATE
    out = os.path.join(OUT, name + '.mp3')
    aud.Sound.buffer(y.astype(np.float32), RATE).write(out, rate=RATE, channels=channels, format=aud.FORMAT_S16,
                                                       container=aud.CONTAINER_MP3, codec=aud.CODEC_MP3, bitrate=bitrate)
    m = y.mean(axis=1); on = int(np.argmax(np.abs(m) > 0.3 * np.abs(m).max()))
    rms = lambda s: 20 * np.log10(max(1e-9, np.sqrt((m[on: on + int(s * RATE)] ** 2).mean())))
    print('%-14s %.2fs  %d 声道  300ms 响度 %5.1f dBFS  %5.1f KB' % (name, len(y) / RATE, y.shape[1], rms(0.3), os.path.getsize(out) / 1024))


os.makedirs(OUT, exist_ok=True)
ONLY = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for k, v in CLIPS.items():
    if not ONLY or k in ONLY: build(k, v)
