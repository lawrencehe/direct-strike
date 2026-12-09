# ============================================================
# 下载 build.py 用到的 Sonniss #GameAudioGDC 原始录音（#264），放到 raw/sonniss/<年份 厂商 - 音效库>/。
#   python3 -I assets-src/sound/fetch.py          已有的跳过
# 平时不用跑：raw/ 在云盘（tools/drive.sh pull sound）。云盘丢了、或者要加新素材时才用。
#
# 为什么这样下：合集每年几十 GB、拆成好几个 zip，官网 downloads.sonniss.com 对脚本有 Cloudflare 验证；
# 官网列出的镜像 ftpmirror.your.org 支持 HTTP Range，所以只读 zip 末尾的目录，再按偏移量取出要的那几个 wav（一共约 100 MB）。
# 镜像只有 2015 ~ 2019 年的合集（目录 sonniss2016/ 这样，individual/ 下面是解开的文件可以直接浏览）；2020 年以后的只能从官网网页手动下载。
# 加新素材：在镜像的 individual/ 目录或官网的 track list 里找到文件，把 (年份, zip 名, zip 里的路径, 放到哪) 加进 FILES。
# 只用 Python 标准库。
# ============================================================
import os, struct, urllib.parse, urllib.request, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'raw', 'sonniss')
MIRROR = 'https://ftpmirror.your.org/pub/misc/sonniss%s/'
UA = {'User-Agent': 'direct-strike-asset-fetch'}

# (年份, zip 文件名, zip 里的路径, 放到 raw/sonniss/ 下的路径)
FILES = [
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 3of6.zip",
     "Pole Position Production -  Heckler & Koch HK416 5.56mm/HK_416_5.56mm_1m_left_off_axis_MKH416_clean_Six_shots_x_2.wav",
     "2016 Pole Position Production -  Heckler & Koch HK416 5.56mm/HK_416_5.56mm_1m_left_off_axis_MKH416_clean_Six_shots_x_2.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 3of6.zip",
     "Pole Position Production - AKM 7.62x39mm/AKM_7.62x39mm_1m_left_on_ground_DPA4062_clean_Triple_shots_x_1.wav",
     "2016 Pole Position Production - AKM 7.62x39mm/AKM_7.62x39mm_1m_left_on_ground_DPA4062_clean_Triple_shots_x_1.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 3of6.zip",
     "Pole Position Production - AKM 7.62x39mm/AKM_7.62x39mm_55m_in_front_off_axis_clean_Triple_shots_x_1.wav",
     "2016 Pole Position Production - AKM 7.62x39mm/AKM_7.62x39mm_55m_in_front_off_axis_clean_Triple_shots_x_1.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 3of6.zip",
     "Pole Position Production - Barrett M98B .338 Lapua/Barrett_M98B_.338_Lapua_2m_right_MKH60_clean_Single_shots_x_17.wav",
     "2016 Pole Position Production - Barrett M98B .338 Lapua/Barrett_M98B_.338_Lapua_2m_right_MKH60_clean_Single_shots_x_17.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 3of6.zip",
     "Pole Position Production - Heckler & Koch G36C 5.56mm/Heckler_&_Koch_G36C_5.56mm_50m_behind_Ehrlund_R2_clean_Six_shots_x_1.wav",
     "2016 Pole Position Production - Heckler & Koch G36C 5.56mm/Heckler_&_Koch_G36C_5.56mm_50m_behind_Ehrlund_R2_clean_Six_shots_x_1.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 4of6.zip",
     "Pole Position Production - Sig P229 9mm/SIG_P229_9mm_1m_left_on_ground_DPA4062_clean_Triple_shots_x_2.wav",
     "2016 Pole Position Production - Sig P229 9mm/SIG_P229_9mm_1m_left_on_ground_DPA4062_clean_Triple_shots_x_2.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 4of6.zip",
     "Pole Position Production - Sig P229 9mm/SIG_P229_9mm_50m_behind_Ehrlund_R1_clean_Triple_shots_x_2.wav",
     "2016 Pole Position Production - Sig P229 9mm/SIG_P229_9mm_50m_behind_Ehrlund_R1_clean_Triple_shots_x_2.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 4of6.zip",
     "Pole Position Production - Various Gun Foley & Handling/Heckler_&_Koch_G36C_5.56mm_foley_close_up_MKH60_mag_in_&_out.wav",
     "2016 Pole Position Production - Various Gun Foley & Handling/Heckler_&_Koch_G36C_5.56mm_foley_close_up_MKH60_mag_in_&_out.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 4of6.zip",
     "Pole Position Production - Various Gun Foley & Handling/SAIGA-12_12g_solid_slug_foley_close_up_RSM191_R_cocking.wav",
     "2016 Pole Position Production - Various Gun Foley & Handling/SAIGA-12_12g_solid_slug_foley_close_up_RSM191_R_cocking.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 6of6.zip",
     "Stuart Duffield - Bullet SFX/Bullet_Drop_Wood_04.wav",
     "2016 Stuart Duffield - Bullet SFX/Bullet_Drop_Wood_04.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 6of6.zip",
     "Stuart Duffield - Bullet SFX/ShotgunShell_Land_Concrete_02.wav",
     "2016 Stuart Duffield - Bullet SFX/ShotgunShell_Land_Concrete_02.wav"),
    ("2017", "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9.zip",
     "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9/Gamemaster Audio -  Bullet Impact Sounds/bullet_flyby_fast_05.wav",
     "2017 Gamemaster Audio -  Bullet Impact Sounds/bullet_flyby_fast_05.wav"),
    ("2017", "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9.zip",
     "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9/Gamemaster Audio -  Bullet Impact Sounds/bullet_impact_body_thump_02.wav",
     "2017 Gamemaster Audio -  Bullet Impact Sounds/bullet_impact_body_thump_02.wav"),
    ("2017", "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9.zip",
     "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9/Gamemaster Audio -  Bullet Impact Sounds/bullet_impact_concrete_brick_01.wav",
     "2017 Gamemaster Audio -  Bullet Impact Sounds/bullet_impact_concrete_brick_01.wav"),
    ("2017", "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9.zip",
     "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9/Gamemaster Audio -  Bullet Impact Sounds/bullet_impact_metal_heavy_08.wav",
     "2017 Gamemaster Audio -  Bullet Impact Sounds/bullet_impact_metal_heavy_08.wav"),
    ("2017", "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9.zip",
     "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9/Gamemaster Audio -  Explosion Sound Pack/explosion_far_distant_02.wav",
     "2017 Gamemaster Audio -  Explosion Sound Pack/explosion_far_distant_02.wav"),
    ("2017", "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9.zip",
     "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9/Gamemaster Audio -  Explosion Sound Pack/explosion_large_08.wav",
     "2017 Gamemaster Audio -  Explosion Sound Pack/explosion_large_08.wav"),
    ("2017", "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9.zip",
     "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9/Gamemaster Audio -  Explosion Sound Pack/explosion_large_no_tail_03.wav",
     "2017 Gamemaster Audio -  Explosion Sound Pack/explosion_large_no_tail_03.wav"),
    ("2017", "Sonniss.com - GDC 2017 - Game Audio Bundle Part 8of9.zip",
     "Sonniss.com - GDC 2017 - Game Audio Bundle Part 8of9/Tovusound - Edward – Foleyart Collection Add-On Extended Footsteps/015_Foley_Footsteps_Asphalt_Boot_Walk_Fast_Run_Jog_Close.wav",
     "2017 Tovusound - Edward – Foleyart Collection Add-On Extended Footsteps/015_Foley_Footsteps_Asphalt_Boot_Walk_Fast_Run_Jog_Close.wav"),
    ("2018", "Sonniss.com - GDC 2018 - Game Audio Bundle Part 3of8.zip",
     "Sonniss.com - GDC 2018 - Game Audio Bundle Part 3of8/Gamemaster Audio - Guns, Bullets and Explosions/bullet_flyby_fast_06.wav",
     "2018 Gamemaster Audio - Guns, Bullets and Explosions/bullet_flyby_fast_06.wav"),
    ("2018", "Sonniss.com - GDC 2018 - Game Audio Bundle Part 3of8.zip",
     "Sonniss.com - GDC 2018 - Game Audio Bundle Part 3of8/Gamemaster Audio - Guns, Bullets and Explosions/explosion_large_07.wav",
     "2018 Gamemaster Audio - Guns, Bullets and Explosions/explosion_large_07.wav"),
    ("2018", "Sonniss.com - GDC 2018 - Game Audio Bundle Part 4of8.zip",
     "Sonniss.com - GDC 2018 - Game Audio Bundle Part 4of8/Olivier Girardot - Guns & Explosions/Bullet Impact 22.wav",
     "2018 Olivier Girardot - Guns & Explosions/Bullet Impact 22.wav"),
    ("2019", "Sonniss.com - GDC 2019 - Game Audio Bundle Part 5of8.zip",
     "Sonniss.com - GDC 2019 - Game Audio Bundle Part 5of8/Red Libraries - Bodyfall/RL_bodyfall_Concrete_Generic_Feet_Mid_Mono_Med_Impact_02.wav",
     "2019 Red Libraries - Bodyfall/RL_bodyfall_Concrete_Generic_Feet_Mid_Mono_Med_Impact_02.wav"),
    ("2019", "Sonniss.com - GDC 2019 - Game Audio Bundle Part 5of8.zip",
     "Sonniss.com - GDC 2019 - Game Audio Bundle Part 5of8/Red Libraries - Bodyfall/RL_bodyfall_Dirt_M4_Close_Stereo_Hard_Impact_10.wav",
     "2019 Red Libraries - Bodyfall/RL_bodyfall_Dirt_M4_Close_Stereo_Hard_Impact_10.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 5of6.zip",
     "SoundBits -  Just Gore _ Add On/Stab_Punch_Hit_136.wav",
     "2016 SoundBits -  Just Gore _ Add On/Stab_Punch_Hit_136.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 5of6.zip",
     "SoundBits -  Screams & Shouts 2 - Humans/Male_Grunt-Shout_317.wav",
     "2016 SoundBits -  Screams & Shouts 2 - Humans/Male_Grunt-Shout_317.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 5of6.zip",
     "SoundBits -  Screams & Shouts 2 - Humans/Male_Shout-of-Pain_132.wav",
     "2016 SoundBits -  Screams & Shouts 2 - Humans/Male_Shout-of-Pain_132.wav"),
    ("2017", "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9.zip",
     "Sonniss.com - GDC 2017 - Game Audio Bundle Part 4of9/Gamemaster Audio -  Punch Sound Pack/punch_grit_wet_impact_05.wav",
     "2017 Gamemaster Audio -  Punch Sound Pack/punch_grit_wet_impact_05.wav"),
    ("2019", "Sonniss.com - GDC 2019 - Game Audio Bundle Part 1of8.zip",
     "Sonniss.com - GDC 2019 - Game Audio Bundle Part 1of8/Articulated Sounds - Fight Vocalizations/EMOTE Joshua, Man, Pain Hurt Grunt Big 03.wav",
     "2019 Articulated Sounds - Fight Vocalizations/EMOTE Joshua, Man, Pain Hurt Grunt Big 03.wav"),
    ("2019", "Sonniss.com - GDC 2019 - Game Audio Bundle Part 5of8.zip",
     "Sonniss.com - GDC 2019 - Game Audio Bundle Part 5of8/Sound Spark LLC – Gore/Melee_Deep_Wound_05.wav",
     "2019 Sound Spark LLC – Gore/Melee_Deep_Wound_05.wav"),
    ("2016", "Sonniss.com - GDC 2016- Game Audio Bundle Part 1of6.zip",
     "Bottle Rocket Fx - Scream/Grunt_Pain_Male_BB_10_SCREAM LIBRARY_BRFX-004.wav",
     "2016 Bottle Rocket Fx - Scream/Grunt_Pain_Male_BB_10_SCREAM LIBRARY_BRFX-004.wav"),
    ("2018", "Sonniss.com - GDC 2018 - Game Audio Bundle Part 1of8.zip",
     "Sonniss.com - GDC 2018 - Game Audio Bundle Part 1of8/Airborne Sound - Human/Scream,Male,Mid Thirties,Mouth Covered,Gasps,Fast,Shriek,Panic.wav",
     "2018 Airborne Sound - Human/Scream,Male,Mid Thirties,Mouth Covered,Gasps,Fast,Shriek,Panic.wav"),
    ("2018", "Sonniss.com - GDC 2018 - Game Audio Bundle Part 6of8.zip",
     "Sonniss.com - GDC 2018 - Game Audio Bundle Part 6of8/The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions/Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav",
     "2018 The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions/Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav"),
]


def rng(url, a, b):
    req = urllib.request.Request(url, headers=dict(UA, Range='bytes=%d-%d' % (a, b)))
    with urllib.request.urlopen(req, timeout=120) as r: return r.read()


def size(url):
    with urllib.request.urlopen(urllib.request.Request(url, method='HEAD', headers=UA), timeout=60) as r:
        return int(r.headers['Content-Length'])


def directory(url):
    """读 zip 的中央目录（支持 zip64），返回 {路径: (压缩方式, 压缩后大小, 本地头偏移)}。"""
    n = size(url); tail = rng(url, max(0, n - 70000), n - 1)
    i = tail.rfind(b'PK\x05\x06')
    cd_size, cd_off = struct.unpack('<II', tail[i + 12: i + 20])
    j = tail.rfind(b'PK\x06\x07')
    if j >= 0:
        loc = struct.unpack('<Q', tail[j + 8: j + 16])[0]
        cd_size, cd_off = struct.unpack('<QQ', rng(url, loc, loc + 55)[40:56])
    cd = rng(url, cd_off, cd_off + cd_size - 1); p = 0; out = {}
    while cd[p: p + 4] == b'PK\x01\x02':
        meth, = struct.unpack('<H', cd[p + 10: p + 12]); csz, usz = struct.unpack('<II', cd[p + 20: p + 28])
        fl, el, cl = struct.unpack('<HHH', cd[p + 28: p + 34]); off, = struct.unpack('<I', cd[p + 42: p + 46])
        name = cd[p + 46: p + 46 + fl].decode('utf-8', 'replace'); ex = cd[p + 46 + fl: p + 46 + fl + el]; q = 0
        while q + 4 <= len(ex):   # zip64 扩展字段：大小和偏移超过 4 GB 时放在这里
            hid, hl = struct.unpack('<HH', ex[q: q + 4]); d = ex[q + 4: q + 4 + hl]; k = 0
            if hid == 1:
                if usz == 0xFFFFFFFF: usz, = struct.unpack('<Q', d[k: k + 8]); k += 8
                if csz == 0xFFFFFFFF: csz, = struct.unpack('<Q', d[k: k + 8]); k += 8
                if off == 0xFFFFFFFF: off, = struct.unpack('<Q', d[k: k + 8]); k += 8
            q += 4 + hl
        out[name] = (meth, csz, off)
        p += 46 + fl + el + cl
    return out


def main():
    dirs = {}
    for year, zipname, inner, dest in FILES:
        path = os.path.join(OUT, dest)
        if os.path.exists(path): continue
        url = MIRROR % year + urllib.parse.quote(zipname)
        if url not in dirs: dirs[url] = directory(url)
        meth, csz, off = dirs[url][inner]
        h = rng(url, off, off + 29); fl, el = struct.unpack('<HH', h[26:30])
        data = rng(url, off + 30 + fl + el, off + 30 + fl + el + csz - 1)
        if meth == 8: data = zlib.decompress(data, -15)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, 'wb').write(data)
        print('下载', dest, '%.1f MB' % (len(data) / 1e6))
    print('完成')


if __name__ == '__main__':
    main()
