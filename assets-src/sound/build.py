# ============================================================
# 音效成品生成：从 Sonniss #GameAudioGDC 合集的原始录音里切出要用的片段，压成 mp3 放到 assets/sound/（#264）。
# 用 Blender 自带的 aud（读写音频、mp3 编码）和 numpy（剪切、滤波），开发机不用另装 ffmpeg：
#   blender -b --python assets-src/sound/build.py            全部重做
#   blender -b --python assets-src/sound/build.py -- 名字…   只做这几段（例如 sniper-1 sniper-2）
# 听着哪段不对，改下面 CLIPS 里的切点再跑一遍。来源和授权见 assets/LICENSES.md。
#
# 只剪、不合成（#264）：v0.97 在录音上叠白噪声做的脆响、回声尾巴、碎片声，再加饱和失真（#260），负责人听着全是"沙沙、嘶嘶"的杂音。
# 现在全部换成专业音效公司做好的成品（真枪多麦克风录音 + 设计好的游戏爆炸），这里只做：
#   切出一发（或一步、一个动作）→ 高通去掉听不见的次声（气浪冲麦）→ 轻度压缩（只压峰值、不加失真）→ 淡入淡出 → 峰值归一化。
# 立体声的素材保留立体声，单声道的保持单声道。
# 原始录音 raw/sonniss/（约 160 MB）不进 git，在云盘 assets-raw/（tools/drive.sh pull sound），文件夹名是"年份 厂商 - 音效库"。
# ============================================================
import os
import sys
import aud
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(HERE, 'raw', 'sonniss')
OUT = os.path.join(HERE, '..', '..', 'assets', 'sound')
RATE = 44100
BITRATE = 96000          # 单声道
BITRATE_STEREO = 128000  # 立体声
PEAK_DB = -1.0           # 峰值归一化到这里（各段之间的相对音量在 config.js 的 audio.samples 里调）

PP = '2016 Pole Position Production - '   # 真枪录音：每把枪同一次射击，近处和 50 米外各放一支麦克风
GM = '2017 Gamemaster Audio -  '          # 游戏用的设计好的音效
def lib(p): return os.path.join(LIB, p)

# 每段：src 文件；at 在这个时间之后找起音（第一个超过 trigger × 之后 dur 秒内峰值的采样）；dur 保留多长；fade 结尾淡出多长；
# pre 起音前留多少；peak 峰值归一化到多少 dBFS（默认 PEAK_DB）；hp 高通（Hz）；comp 峰值压缩 (阈值, 压缩比)，不写不压；rate 变速（也变调）。
# decay：(hold, tau) 起音后 hold 秒保持原样，之后乘 exp(-(t - hold) / tau)，在 loud 之后做（不影响响度拉齐时找的限幅阈值）。
# loud：起音后 300ms 的响度目标（dBFS）。有的近处录音只有开头几毫秒的"啪"特别尖，归一化后整体很轻；用快速恢复的限幅把尖峰压下去、整体抬到这个响度。
# head：连发录音里只有最后一发后面没被下一发盖住，别的发只取开头 head 秒，接上 tail_at 那一发的尾巴（交叉淡化）。
GUN = dict(hp=40, loud=-16, fade=0.25)   # 几把枪起音后的响度拉齐，谁更响在 config.js 的 soundGain 里调
# 自己开枪：起音后只保留 0.10 秒原样，之后按时间常数 0.07 秒指数衰减（decay），收得干脆（#274）。
# 原来 0.2 ~ 0.35 秒内响度几乎不降（场地回声 + loud 压了开头的"啪"、相对抬高了后面），步枪 0.1 秒一发时 4 ~ 5 发的尾巴叠在一起发糊。
# 负责人从 0.15 / 0.10 / 0.06 秒三档里选了 0.10。狙击是"重炮"，保留时间 ×1.5、衰减 ×2，留住尾音。NPC 的 -far 录音不加：远处的回声就是"远"的感觉
OWN = dict(GUN, decay=(0.10, 0.07), dur=0.6)
SNIPER = dict(GUN, decay=(0.15, 0.14), dur=1.2, fade=0.4)
CLIPS = {
    # ---- 自己开枪：近处麦克风，每把枪两发随机挑 ----
    # AK：AKM 7.62x39，三连发（0.14 / 0.37 / 0.57 秒）。ak-1 用第三发（尾巴完整），ak-2 用第二发的开头接第三发的尾巴
    'ak-1': dict(OWN, src=lib(PP + 'AKM 7.62x39mm/AKM_7.62x39mm_1m_left_on_ground_DPA4062_clean_Triple_shots_x_1.wav'), at=0.5),
    'ak-2': dict(OWN, src=lib(PP + 'AKM 7.62x39mm/AKM_7.62x39mm_1m_left_on_ground_DPA4062_clean_Triple_shots_x_1.wav'), at=0.3, head=0.17, tail_at=0.5),
    # M4：HK416 5.56（M4 的同口径同类枪），六连发（约 0.23 秒一发）。m4-1 用第六发，m4-2 用第五发的开头接第六发的尾巴
    'm4-1': dict(OWN, src=lib(PP + ' Heckler & Koch HK416 5.56mm/HK_416_5.56mm_1m_left_off_axis_MKH416_clean_Six_shots_x_2.wav'), at=1.05),
    'm4-2': dict(OWN, src=lib(PP + ' Heckler & Koch HK416 5.56mm/HK_416_5.56mm_1m_left_off_axis_MKH416_clean_Six_shots_x_2.wav'), at=0.85, head=0.17, tail_at=1.05),
    # 手枪：SIG P229 9mm，两组三连发，各取最后一发
    'pistol-1': dict(OWN, src=lib(PP + 'Sig P229 9mm/SIG_P229_9mm_1m_left_on_ground_DPA4062_clean_Triple_shots_x_2.wav'), at=0.8),
    'pistol-2': dict(OWN, src=lib(PP + 'Sig P229 9mm/SIG_P229_9mm_1m_left_on_ground_DPA4062_clean_Triple_shots_x_2.wav'), at=3.7),
    # 狙击：Barrett M98B .338 Lapua 栓动狙击枪，2 米外，比步枪重得多
    'sniper-1': dict(SNIPER, src=lib(PP + 'Barrett M98B .338 Lapua/Barrett_M98B_.338_Lapua_2m_right_MKH60_clean_Single_shots_x_17.wav'), at=2.9),
    'sniper-2': dict(SNIPER, src=lib(PP + 'Barrett M98B .338 Lapua/Barrett_M98B_.338_Lapua_2m_right_MKH60_clean_Single_shots_x_17.wav'), at=6.9),
    # ---- NPC 开枪：同一次射击 50 米外的麦克风（自带远处的回声），取最后一发 ----
    'ak-far': dict(GUN, src=lib(PP + 'AKM 7.62x39mm/AKM_7.62x39mm_55m_in_front_off_axis_clean_Triple_shots_x_1.wav'), at=0.42, dur=1.4, fade=0.4, peak=-3),   # 立体声的尖峰转 mp3 后冒出 2 dB 多，多留余量
    'm4-far': dict(GUN, src=lib(PP + 'Heckler & Koch G36C 5.56mm/Heckler_&_Koch_G36C_5.56mm_50m_behind_Ehrlund_R2_clean_Six_shots_x_1.wav'), at=1.45, dur=1.4, fade=0.4),
    'pistol-far': dict(GUN, src=lib(PP + 'Sig P229 9mm/SIG_P229_9mm_50m_behind_Ehrlund_R1_clean_Triple_shots_x_2.wav'), at=0.8, dur=1.2, fade=0.4),
    # ---- 换弹：G36C 的弹匣卸下 / 插入，Saiga-12（AK 式机柄）拉机柄、放机柄；狙击拉栓也用后两段 ----
    'mag-out': dict(src=lib(PP + 'Various Gun Foley & Handling/Heckler_&_Koch_G36C_5.56mm_foley_close_up_MKH60_mag_in_&_out.wav'), at=4.0, dur=0.45, fade=0.12, trigger=0.15, hp=60),
    'mag-in': dict(src=lib(PP + 'Various Gun Foley & Handling/Heckler_&_Koch_G36C_5.56mm_foley_close_up_MKH60_mag_in_&_out.wav'), at=6.45, dur=0.5, fade=0.15, trigger=0.15, hp=60),
    'rack-back': dict(src=lib(PP + 'Various Gun Foley & Handling/SAIGA-12_12g_solid_slug_foley_close_up_RSM191_R_cocking.wav'), at=0.0, dur=0.29, fade=0.08, trigger=0.15, hp=60),
    'rack-forward': dict(src=lib(PP + 'Various Gun Foley & Handling/SAIGA-12_12g_solid_slug_foley_close_up_RSM191_R_cocking.wav'), at=0.33, dur=0.45, fade=0.15, trigger=0.15, hp=60),
    # ---- 手雷 / 闪光：Gamemaster 设计好的爆炸（立体声，自带碎片和回声）。近处两种随机挑，远处换成远爆 ----
    'frag': dict(src=lib(GM + 'Explosion Sound Pack/explosion_large_08.wav'), at=0, dur=3.3, fade=0.8, hp=30, trigger=0.1),
    'frag-2': dict(src=lib('2018 Gamemaster Audio - Guns, Bullets and Explosions/explosion_large_07.wav'), at=0, dur=2.5, fade=0.6, hp=30, trigger=0.1),
    'frag-far': dict(src=lib(GM + 'Explosion Sound Pack/explosion_far_distant_02.wav'), at=0, dur=3.5, fade=0.8, hp=30, trigger=0.1),
    'flash': dict(src=lib(GM + 'Explosion Sound Pack/explosion_large_no_tail_03.wav'), at=0, dur=1.2, fade=0.3, hp=60, rate=1.2, trigger=0.1),
    # ---- 子弹（新加，#264）：打中墙和地面、打中金属、擦着耳朵飞过、自己中弹 ----
    'impact-1': dict(src=lib(GM + 'Bullet Impact Sounds/bullet_impact_concrete_brick_01.wav'), at=0, dur=0.35, fade=0.1, hp=80, trigger=0.1),
    'impact-2': dict(src=lib('2018 Olivier Girardot - Guns & Explosions/Bullet Impact 22.wav'), at=0, dur=0.5, fade=0.2, hp=80, trigger=0.1),
    'impact-metal': dict(src=lib(GM + 'Bullet Impact Sounds/bullet_impact_metal_heavy_08.wav'), at=0, dur=0.7, fade=0.3, hp=80, trigger=0.1),
    'whiz-1': dict(src=lib(GM + 'Bullet Impact Sounds/bullet_flyby_fast_05.wav'), at=0, dur=0.5, fade=0.15, hp=200, trigger=0.05, pre=0.01),
    'whiz-2': dict(src=lib('2018 Gamemaster Audio - Guns, Bullets and Explosions/bullet_flyby_fast_06.wav'), at=0, dur=0.5, fade=0.15, hp=200, trigger=0.05, pre=0.01),
    # ---- 中弹（#266）：按一次掉血的多少分四档（config.js 的 hurtTiers），每档一个击中声 hit-N + 一声人声 pain-N，越重越痛苦；
    #      被击毙是重击 death-hit + 惨叫 death-cry（两种随机），再倒地（上面的 fall）。玩家和 NPC 共用 ----
    'hit-1': dict(src=lib('2016 SoundBits -  Just Gore _ Add On/Stab_Punch_Hit_136.wav'), at=0, dur=0.45, fade=0.15, hp=40, trigger=0.1),
    'hit-2': dict(src=lib(GM + 'Bullet Impact Sounds/bullet_impact_body_thump_02.wav'), at=0, dur=0.4, fade=0.15, hp=40, trigger=0.1),
    'hit-3': dict(src=lib(GM + 'Punch Sound Pack/punch_grit_wet_impact_05.wav'), at=0, dur=0.45, fade=0.15, hp=40, trigger=0.1),
    'hit-4': dict(src=lib('2018 The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions/Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav'), at=0, dur=0.21, fade=0.08, hp=40, trigger=0.1),
    'pain-1': dict(src=lib('2016 Bottle Rocket Fx - Scream/Grunt_Pain_Male_BB_10_SCREAM LIBRARY_BRFX-004.wav'), at=0, dur=0.45, fade=0.12, hp=80, trigger=0.1, pre=0.01),   # 轻伤：短促的一声"呃"
    'pain-2': dict(src=lib('2019 Articulated Sounds - Fight Vocalizations/EMOTE Joshua, Man, Pain Hurt Grunt Big 03.wav'), at=0, dur=0.55, fade=0.15, hp=80, trigger=0.05, pre=0.01),   # 闷哼
    'pain-3': dict(src=lib('2016 SoundBits -  Screams & Shouts 2 - Humans/Male_Grunt-Shout_317.wav'), at=0, dur=0.8, fade=0.25, hp=80, trigger=0.15, pre=0.02),   # 带喊的痛哼；开头 0.15 秒慢慢起来的气声切掉，反应要即时
    'pain-4': dict(src=lib('2016 SoundBits -  Screams & Shouts 2 - Humans/Male_Shout-of-Pain_132.wav'), at=0, dur=0.9, fade=0.3, hp=80, trigger=0.05, pre=0.01),   # 重伤：痛喊
    'death-hit': dict(src=lib('2019 Sound Spark LLC – Gore/Melee_Deep_Wound_05.wav'), at=0, dur=1.2, fade=0.5, hp=40, trigger=0.1),
    # 惨叫：Airborne Sound 的男声惊叫（捂着嘴、倒抽气），文件里三段，取前两段
    'death-cry-1': dict(src=lib('2018 Airborne Sound - Human/Scream,Male,Mid Thirties,Mouth Covered,Gasps,Fast,Shriek,Panic.wav'), at=0, dur=0.9, fade=0.25, hp=80, trigger=0.1, pre=0.01),
    'death-cry-2': dict(src=lib('2018 Airborne Sound - Human/Scream,Male,Mid Thirties,Mouth Covered,Gasps,Fast,Shriek,Panic.wav'), at=1.05, dur=0.5, fade=0.2, hp=80, trigger=0.1, pre=0.01),
    # ---- 弹壳落地（自己开枪后）、倒地（有人阵亡） ----
    'casing-1': dict(src=lib('2016 Stuart Duffield - Bullet SFX/Bullet_Drop_Wood_04.wav'), at=0, dur=0.5, fade=0.2, hp=300, rate=1.15, trigger=0.1),
    'casing-2': dict(src=lib('2016 Stuart Duffield - Bullet SFX/ShotgunShell_Land_Concrete_02.wav'), at=0, dur=0.4, fade=0.15, hp=300, rate=1.3, trigger=0.1),
    'fall-1': dict(src=lib('2019 Red Libraries - Bodyfall/RL_bodyfall_Concrete_Generic_Feet_Mid_Mono_Med_Impact_02.wav'), at=0, dur=0.9, fade=0.3, hp=40, trigger=0.1),
    'fall-2': dict(src=lib('2019 Red Libraries - Bodyfall/RL_bodyfall_Dirt_M4_Close_Stereo_Hard_Impact_10.wav'), at=0, dur=0.9, fade=0.3, hp=40, trigger=0.1),
    # ---- 脚步：军靴在柏油路上快走 / 小跑（Tovusound），挑四步 ----
    **{'step-%d' % (i + 1): dict(src=lib('2017 Tovusound - Edward – Foleyart Collection Add-On Extended Footsteps/015_Foley_Footsteps_Asphalt_Boot_Walk_Fast_Run_Jog_Close.wav'),
                                 at=t, dur=0.24, fade=0.08, hp=60, trigger=0.2) for i, t in enumerate([1.2, 3.7, 4.95, 5.93])},
}


def load(path, rate=1.0):
    """读成 RATE 采样率的 float64 数组，形状 (采样数, 声道数)。rate 变速：按 RATE × rate 重采样再当 RATE 用。"""
    if not os.path.exists(path): raise SystemExit('找不到原始录音：%s\n先 tools/drive.sh pull sound' % path)
    d = aud.Sound(path).resample(int(RATE / rate), True).data().astype(np.float64)
    return d if d.ndim == 2 else d.reshape(-1, 1)


_cache = {}
def cut(c, at=None):
    """按 at / trigger / pre / dur 切一段（保留声道），返回 (数组, 起音位置相对片段开头的采样数)。"""
    key = (c['src'], c.get('rate', 1.0))
    if key not in _cache: _cache[key] = load(*key)
    x = _cache[key]
    a = int((c['at'] if at is None else at) * RATE)
    level = np.abs(x).max(axis=1)
    seg = level[a:]
    trig = c.get('trigger', 0.3) * seg[: int(RATE * c['dur'])].max()   # 只看 at 之后 dur 秒内的峰值，免得找到后面更响的一下
    on = a + int(np.argmax(seg > trig))
    start = max(0, on - int(c.get('pre', 0.004) * RATE))
    y = np.zeros((int(c['dur'] * RATE), x.shape[1]))
    part = x[start: start + len(y)]
    y[: len(part)] = part
    return y, on - start


def highpass(y, lo, order=2):
    """频域里的巴特沃斯式高通，零相位（不改起音的形状）。"""
    n = len(y); Y = np.fft.rfft(y, 2 * n, axis=0); f = np.fft.rfftfreq(2 * n, 1 / RATE) + 1e-9
    g = 1 / np.sqrt(1 + (lo / f) ** (2 * order))
    return np.fft.irfft(Y * g[:, None], axis=0)[:n]


def comp(y, thresh, ratio, look=0.0015, release=0.06):
    """峰值压缩：两个声道共用一个包络，超过 thresh 的部分按 ratio 压下去（只改音量，不加失真）。
    包络先取前后 look 秒内的最大值（前瞻：尖峰到之前音量已经降下来，不会漏过去），再按 release 慢慢回升。"""
    e = np.abs(y).max(axis=1); k = int(look * RATE)
    p = np.pad(e, (k, k)); e = np.lib.stride_tricks.sliding_window_view(p, 2 * k + 1).max(axis=1)
    r = np.exp(-1 / (release * RATE))
    out = np.empty_like(e); v = 0.0
    for i, s in enumerate(e):
        v = s if s > v else r * v + (1 - r) * s
        out[i] = v
    g = np.where(out > thresh, (thresh + (out - thresh) / ratio) / np.maximum(out, 1e-9), 1)
    return y * g[:, None]


def norm(y, db): return y * (10 ** (db / 20)) / max(1e-9, np.abs(y).max())


def loud300(y):
    """起音后 300ms 的响度（dBFS），和 tools/tests/real-sfx.mjs 量的一样。"""
    m = y.mean(axis=1); o = int(np.argmax(np.abs(m) > 0.3 * np.abs(m).max()))
    return 20 * np.log10(max(1e-9, np.sqrt((m[o: o + int(0.3 * RATE)] ** 2).mean())))


def to_loud(y, target):
    """找一个限幅阈值，让归一化到 PEAK_DB 之后的 300ms 响度到 target：从轻到重试，够了就停，压得最少。
    限幅（压缩比 20）的恢复很快（8ms），只削开头的尖峰，后面的"轰"不跟着被压下去。已经够响就不压。"""
    y = norm(y, 0)
    if loud300(norm(y, PEAK_DB)) >= target: return y
    best = y
    for th in np.geomspace(0.7, 0.05, 24):
        z = comp(y, th, 20, release=0.008)
        if loud300(norm(z, PEAK_DB)) > loud300(norm(best, PEAK_DB)): best = z
        if loud300(norm(z, PEAK_DB)) >= target: return z
    return best


def decay(y, on, hold, tau):
    """起音（第 on 个采样）后 hold 秒保持原样，之后按时间常数 tau 指数衰减，把场地回声收掉（#274）。"""
    t = (np.arange(len(y)) - on) / RATE - hold
    return y * np.exp(-np.maximum(t, 0) / tau)[:, None]


def fade(y, c):
    """开头 2ms 淡入防爆音，结尾按 fade 淡出到静音。"""
    fi = int(0.002 * RATE)
    y[:fi] *= np.linspace(0, 1, fi)[:, None]
    fo = min(len(y), int(c['fade'] * RATE))
    y[-fo:] *= (np.linspace(1, 0, fo) ** 2)[:, None]
    return y


def build(name, c):
    y, on = cut(c)
    if 'head' in c:   # 连发：这一发的开头 + 最后一发的尾巴，15ms 交叉淡化
        t, on2 = cut(c, c['tail_at'])
        h = on + int(c['head'] * RATE); x = int(0.015 * RATE); h2 = on2 + int(c['head'] * RATE)
        mix = np.zeros_like(y)
        mix[:h] = y[:h]
        w = np.linspace(0, 1, x)[:, None]
        mix[h: h + x] = y[h: h + x] * (1 - w) + t[h2: h2 + x] * w
        rest = t[h2 + x:]
        mix[h + x: h + x + len(rest)] = rest[: len(mix) - h - x]
        y = mix
    y = norm(y, 0)
    if c.get('hp'): y = highpass(y, c['hp'])
    if c.get('comp'): y = comp(norm(y, 0), *c['comp'])
    if c.get('loud'): y = to_loud(y, c['loud'])
    if c.get('decay'): y = decay(y, on, *c['decay'])
    y = norm(fade(y, c), c.get('peak', PEAK_DB))
    stereo = y.shape[1] == 2
    out = os.path.join(OUT, name + '.mp3')
    # 末尾补 50ms 静音：aud 的 mp3 编码器最后一帧会写出满幅的垃圾采样（立体声尤其明显），播放到结尾"咔"一声（#264）
    pad = np.ascontiguousarray(np.concatenate([y, np.zeros((int(0.05 * RATE), y.shape[1]))]).astype(np.float32))
    aud.Sound.buffer(pad, RATE).write(out, rate=RATE, channels=aud.CHANNELS_STEREO if stereo else aud.CHANNELS_MONO,
                                                       format=aud.FORMAT_S16, container=aud.CONTAINER_MP3, codec=aud.CODEC_MP3,
                                                       bitrate=BITRATE_STEREO if stereo else BITRATE)
    print('%-14s %.2fs  %d 声道  300ms 响度 %5.1f dBFS  %5.1f KB' % (name, len(y) / RATE, y.shape[1], loud300(y), os.path.getsize(out) / 1024))


os.makedirs(OUT, exist_ok=True)
ONLY = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for k, v in CLIPS.items():
    if not ONLY or k in ONLY: build(k, v)
