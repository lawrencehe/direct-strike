// ============================================================
// 游戏参数表
// 想调手感？改这里的数字，保存后刷新网页就能感受到变化。
// 单位：距离=米，时间=秒，角度=弧度（0.01 弧度 ≈ 0.57 度）
// ============================================================
window.Game = window.Game || {};

Game.Config = {
  map: 'yard',             // 默认用哪张地图，对应 maps/<名字>.json（玩家在首页选过的存在浏览器里，settings.js 写回这里）
  // 首页能选的地图（#324）：文件名 → 按钮上的字。地图卡片上的全名读地图文件里的 name；只有一张时首页不显示选择
  maps: { yard: '货场', outpost: '哨所', depot: '仓储站' },

  // 资源下载和本地缓存（js/assets.js，#85）。清单由部署脚本生成（tools/build-manifest.mjs），本地开发没有清单就不缓存
  assets: {
    manifest: 'assets/manifest.json',   // 资源清单：每个文件的大小、内容哈希，整体一个版本号
    cacheName: 'ds-assets',             // 浏览器 Cache Storage 的名字（改了等于让所有玩家重新下载一遍）
    versionKey: 'ds-assets-version',    // localStorage 里记本地资源版本号的键
  },

  view: {
    fov: 75,               // 视野角度（度）。越大看得越广，但边缘会变形
    weaponFov: 60,         // 枪模单独使用的视野，避免枪被拉伸
    mouseSensitivity: 0.0022,  // 鼠标灵敏度：每移动 1 像素转多少弧度
    fullscreen: true,      // 进入战斗时自动全屏，首页不全屏（浏览器规定必须由点击触发；玩家可在设置里关掉）
    keyboardLock: true,    // 全屏时接管键盘（Chrome / Edge）：短按 Esc 只暂停不退全屏，长按才退；浏览器快捷键（Ctrl+W 关标签页、Ctrl+T、Ctrl+Tab 等）全部不生效（#277）
    leaveConfirm: true,    // 对局中（离开首页以后）关闭或刷新页面先弹"确定离开吗"：没有 Keyboard Lock 的浏览器（Firefox、Safari）或窗口模式下误按 Ctrl+W 的兜底（#277）
    blurPauseDelay: 0.3,   // 窗口失去焦点多久（秒）还没回来就自动暂停（Mac 上 ⌘+空格 弹出聚焦搜索时）
    lockRetryDelay: 0.15,  // 锁定鼠标被浏览器拒绝后，隔多久（秒）自动再试一次
  },

  player: {
    height: 1.7,           // 身高（碰撞盒高度）
    eyeHeight: 1.6,        // 眼睛离地高度（摄像机位置）
    radius: 0.3,           // 身体半宽（碰撞盒）
    walkSpeed: 5.0,        // 走路速度 m/s
    sprintSpeed: 7.5,      // 奔跑速度 m/s
    slowWalkSpeed: 2.6,    // 按住 Shift 慢走（静步）的速度 m/s，没有脚步声，和 CS 一样约走路的一半（#277）
    crouchSpeed: 2.6,      // 下蹲时的移动速度 m/s
    crouchHeight: 1.1,     // 下蹲时的身高（碰撞盒）
    crouchEyeHeight: 1.0,  // 下蹲时眼睛离地高度
    crouchTime: 0.18,      // 站 ↔ 蹲 过渡时间（秒）
    groundAccel: 50,       // 地面加速度：越大起步/急停越"跟手"
    airAccel: 8,           // 空中加速度：越小空中越难改变方向
    jumpSpeed: 5.6,        // 起跳初速度（跳跃高度 ≈ jumpSpeed² / 2g）
    gravity: 15,           // 重力。现实是 9.8，游戏里通常更大，跳起来不"飘"
    stepHeight: 0.45,      // 不用跳就能直接走上去的台阶高度
    headBob: 0.035,        // 走路时镜头上下晃动幅度
    maxHealth: 100,        // 生命值
  },

  // 爬梯子（#144，js/player.js，像 CS）：走进梯子前面的范围就挂上去，没有重力。
  // 按 W / S 的方向按视线换算：看上方（或平视着梯子）按 W 往上爬，看下方按 W 往下，S 反过来；A / D 沿梯子左右挪，挪出梯子宽度就掉下来。
  // 爬到顶接着往前就迈上箱顶；空格向后跳下梯子；站在地上往下、往后走就是正常走开。
  // 梯子的位置和尺寸在地图里（type: ladder），判定范围按下面的数
  ladder: {
    climbSpeed: 2.5,       // 爬梯子速度 m/s（2.6 米的集装箱约 1 秒到顶）
    crouchMul: 0.5,        // 蹲着爬的速度倍数
    halfWidth: 0.35,       // 判定范围：梯子中线左右各多宽（梯子外宽 0.5，人的半宽 0.3，身体中心在这个范围里算挂着）
    reach: 0.75,           // 判定范围：离箱壁多远以内（身体中心）
    topMargin: 0.05,       // 脚底比梯子顶低这么多以内就算到顶、松手（再往前走就上箱顶）
    jumpOff: 4,            // 空格跳下：向后（离开箱壁）的速度 m/s
    jumpUp: 2.5,           // 空格跳下：向上的速度 m/s
    regrab: 0.4,           // 跳下后这几秒不会又挂回去
    botSpeed: 1.8,         // NPC 爬梯子的速度 m/s
  },

  // 中弹反应（#60）：玩家和 NPC 被枪打中、被手雷炸到后短暂硬直（不能开枪、不能走；玩家照样能转视角），
  // 玩家的镜头被打偏、画面边缘溅血、血条掉的那一截先留着再缩回去；NPC 身体往后一缩
  hitReaction: {
    stunBullet: 0.18,      // 枪打中：硬直几秒
    stunPerDamage: 0.006,  // 手雷：硬直 = 伤害 × 这个数（50 点伤害 0.3 秒）
    stunMax: 0.6,          // 硬直最多几秒
    stunImmune: 0.45,      // 硬直结束后这几秒内再中弹不会再硬直（否则被 AK 连发打中会一直定住）；手雷不受这个限制
    punchPitch: 0.08,      // 玩家镜头被打得往上抬：每 100 点伤害抬多少弧度（枪打中至少按 25 点算）
    punchRoll: 0.08,       // 玩家镜头往一侧歪（子弹从右边来就往左歪），每 100 点伤害多少弧度
    punchRecover: 7,       // 镜头回正的速度（越大回得越快）
    gunDip: 0.05,          // 手里的枪被震得往下一沉（米，乘伤害 / 100，最多 1 倍）
    bloodFade: 1.4,        // 画面边缘的血迹几秒淡完
    trailDelay: 0.45,      // 血条掉的那一截亮着留几秒再缩
    trailSpeed: 80,        // 然后每秒缩多少（满血 100）
    botFlinch: 0.35,       // NPC 中弹往后缩的角度（弧度，伤害 34 时的大小，按伤害缩放，最多 1.5 倍）
    botFlinchTime: 0.35,   // NPC 缩一下的总时长（秒）
  },

  graphics: {
    shadowMapSize: 2048,   // 阴影贴图分辨率。卡的话改成 1024
    propAnisotropy: 8,     // 道具模型贴图的各向异性过滤（#301）：斜着看的面（台面、墙面顺着看）不发糊，和地面贴图一样用 8；按像素算开销，调高前先用 tools/fps.sh 比
    // 平铺的底（#301）：大平面的道具（水泥台、楼梯）不烘整面的大图，颜色和凹凸用地面那套可平铺的材质
    // （地图文件的 surfaces，按世界坐标从三个方向贴，不用模型的 UV），模型只带顶点色（做旧）和贴片。见 docs/performance.md 的"大平面"
    tiled: {
      // glb 里的材质名 → 用哪种地面材质（平台的台子和楼梯是同一个材质；砖墙的墙身用砖、基座用水泥）
      materials: { platform_base: 'concrete', brick_wall_base: 'brick', brick_wall_footing: 'concrete',
        // 哨所的主楼和走廊（#340）：抹灰墙、水泥楼板和楼梯、断口露出来的砖、抹灰剥落露砖的面片、走廊的波纹铁皮顶
        outpost_plaster: 'plaster', outpost_concrete: 'concrete', outpost_brick: 'brick', outpost_brick_patch: 'brick', outpost_roof: 'roofsheet',
        // 仓储站的西楼（#389）：和哨所主楼同一套做法，配色在顶点色里（白墙、深蓝墙裙）
        depot_plaster: 'plaster', depot_concrete: 'concrete', depot_brick: 'brick', depot_brick_patch: 'brick' },
      // 一张贴图铺多少米：水泥 2048 的图铺 1.5 米 ≈ 每米 1,365 像素（地面自己是 4 米一铺）；
      // 砖的图是 14 皮砖，铺 1.05 米正好一皮 7.5 厘米（和砖墙模型墙头缺砖的台阶一样高），≈ 每米 1,950 像素
      tile: { concrete: 1.5, brick: 1.05, plaster: 2.0, roofsheet: 1.8 },
      // 乘在贴图上的颜色，可以按地面材质给，也可以按 glb 的材质名单独给（水泥贴图本身偏白，平台要旧一点、深一点）
      tint: { concrete: 0x7a756d, brick: 0xffffff, plaster: 0xffffff, roofsheet: 0xffffff, outpost_concrete: 0xa39d92, depot_concrete: 0xc4beb2 },   // 哨所屋里的楼板、天花板比外面的水泥墩浅一点（屋里没有直射光）；仓储站的西楼再浅一点，屋里要亮、看人清楚（#389）
      // 贴图挪多少米 [x, y, z]：砖缝要落在墙头台阶的高度上（基座高 0.12，往上每 7.5 厘米一皮）
      offset: { brick: [0, -0.023, 0] },
      normal: 1.0,                    // 凹凸强度（0 = 不要）
    },
    // 贴片（#358）：模型表面上浮着的面片（污渍、字、喷漆、破损、弹坑）。都不写深度、不投影子，只和底下的模型面比一次深度；
    // 贴片和贴片谁盖住谁只看画的先后，不看离墙几毫米（world.js 的"贴片怎么画"）。glb 里新加一种贴片材质必须登记在 materials 里，
    // 不登记就按普通物体画（写深度），离远了会和别的贴片抢深度、一片一片地闪——tools/tests/decal-layers.mjs 会报
    decals: {
      // 画的先后（renderOrder，小的先画、被后面的盖住）。都是负数：排在烟、血雾这些半透明特效（0 起）前面
      //   stain 污渍（相乘）→ paint 漆：字、喷漆、盐渍 → damage 破损：剥落露砖、掉漆、静态弹坑、标记牌 → hole 开枪打出来的弹孔
      order: { stain: -40, paint: -30, damage: -20, hole: -10 },
      offset: -3,                    // 静态贴片统一偏移，-2 在 T4 上会让车号闪烁（#377）；弹孔是 -4
      // glb 里的材质名 → 哪一层
      materials: {
        platform_stain: 'stain', brick_wall_stain: 'stain', outpost_stain: 'stain', depot_stain: 'stain',
        container_label: 'paint', truck_number: 'paint', platform_spray: 'paint', brick_wall_salt: 'paint', depot_stencil: 'paint',
        platform_decal: 'damage', brick_wall_decal: 'damage', outpost_decal: 'damage', outpost_brick_patch: 'damage', truck_decal: 'damage',
        depot_decal: 'damage', depot_brick_patch: 'damage',
      },
      // 一个材质里混着实物和贴片的：UV 落在图集这一块 [u0, v0, u1, v1] 里的三角面拆出来，改叫 to、当贴片画。
      // 卡车的 truck_glass：嵌在窗框里的玻璃、打烂的大灯是实物（照常写深度），车身上的弹孔贴片在图集左下四分之一（glTF 的 v 从上往下）
      split: { truck_glass: { to: 'truck_decal', uv: [0, 0.5, 0.5, 1] } },
    },
    // 污渍贴片（#301）：glb 里这些材质的面片和底下的颜色相乘（贴图是白底的污渍，白 = 不变）
    stainMaterials: ['platform_stain', 'brick_wall_stain', 'outpost_stain', 'depot_stain'],
    // 文字贴片（#301）：glb 里这些材质是贴在表面上的字（集装箱箱号、卡车门上的白字），用单独一张高清的字图。
    // 图只管哪里有漆，漆的颜色在这里给（网页上的 sRGB 颜色）
    labelMaterials: { container_label: 0xe7e6e1, truck_number: 0xcfcec7, depot_stencil: 0x2b3d63 },   // 仓储站西楼的模板字：和墙裙一样的深蓝（#389）
    // 画面亮度（曝光）和环境光强度跟着天气走，在下面 weather.presets 里
  },

  // 地图道具
  props: {
    // 油桶模型的漆色（#100）：地图里 barrel 的 material 名 → 漆色（sRGB 十六进制）。
    // 模型本来是锈绿色，shader 只把漆面换成这个颜色、保留原来的明暗，锈斑不动。
    drumPaint: {
      barrelRed: 0x9a1a14,
      barrelBlue: 0x1d4f8c,
      barrelGrey: 0x6a6d70,
    },
    drumPaintMask: [0.72, 0.88],  // 漆面判定：贴图 绿 / 红 的比值，低于前一个算锈、高于后一个算漆，中间过渡
    // 轮胎障碍物（#219、#224）：单个轮胎模型按点位坐标做种子随机摆一片，同一点位每次、每个玩家看到的都一样
    tires: {
      piles: [2, 3],        // 几小堆（最少, 最多）
      maxH: 0.7,            // 一堆最高多少米：障碍物跳得上去（跳跃高度约 1.05）、挡不住蹲着的人（身高 1.1）
      loose: [1, 2],        // 散放几个平躺的
      spread: 1.0,          // 摆开的半径（米）：所有轮胎都在这个圆里，占地不超过 2 米见方（P:F12 这种一格），两侧留路
      jitter: 0.04,         // 每层水平错开的最大距离（米）
      tilt: 0.04,           // 每层歪斜的最大角度（弧度）
    },
  },

  // 天气 / 时段（#77）：首页地图下面选，存在玩家设置里，切换立刻生效（不用重开）。
  // 每个预设管天空、雾、灯光、曝光、环境光和地面湿不湿；所有地图共用，地图只提供晴天的环境光（maps/*.json 的 environment）。
  // 素材在 assets/weather/<目录>/（sky.webp 天空、env.hdr 环境光），由 assets-src/weather/fetch_weather.py 生成；第一次用到时才下载。
  weather: {
    default: 'sunny',
    presets: {
      // 晴天：原来的样子。天空、云、太阳都是 textures.js 程序画的
      sunny: {
        name: '晴天',
        sky: null,                 // null = 程序画的天空 + 云 + 太阳；否则是 assets/weather/ 下的目录名，用里面的 sky.webp
        env: null,                 // 环境光：HDRI 的目录名（用里面的 env.hdr）；'sky' = 拿天空贴图当环境光；null = 用地图自己的 environment
        exposure: 1.0,             // 画面整体亮度（色调映射前的曝光）
        envIntensity: 0.5,         // 地图物体的环境光（HDRI）强度：越大越亮、金属反光越明显，0 等于不用（#50）
        fog: { color: 0xd6cbb8, near: 45, far: 260 },
        hemi: { sky: 0xbfd4ee, ground: 0x6b5a46, intensity: 0.55 },             // 半球光：天空色 / 地面反光色
        sun: { color: 0xffe3c0, intensity: 1.35, dir: [-0.55, 0.5, 0.42] },   // 平行光（投影子）
        weaponHemi: 0.8,           // 手里的枪单独一个场景，有自己的灯：半球光强度
        weaponSun: { color: 0xffe3c0, intensity: 0.9 },
        hills: 0xffffff,           // 远山剪影乘的颜色
        lampGlow: 0.6,             // 场边灯柱灯头的自发光强度
        dust: 0.55,                // 空中尘埃的不透明度
        wet: 0,                    // 地面湿度 0 ~ 1：越湿地面越暗、越光滑（反光），见下面 wetGround
        extraPuddles: 0,           // 除了地图里的水洼，再撒多少个（只撒在场地里，位置每次一样）
      },
      // 阴雨傍晚：厚云、冷蓝灰，刚下过雨，地面发暗发亮、水坑多。
      // 比参考图亮一档：1v1 要能看清对手，所以半球光不压太低
      rainDusk: {
        name: '阴雨傍晚',
        sky: 'rain-dusk',
        skyColor: 0xffffff,        // 天空贴图再乘的颜色（调亮暗用；贴图本身已经调过色，天空不做色调映射）
        env: 'sky',                // HDRI 的地平线有一圈亮光，水洼映出来是白斑；直接用调过色的天空，反射和看到的天一致
        exposure: 0.85,
        envIntensity: 0.9,
        fog: { color: 0x3a4554, near: 25, far: 190 },
        hemi: { sky: 0x8fa3c0, ground: 0x2c3036, intensity: 0.9 },
        sun: { color: 0xa8bcd8, intensity: 0.45, dir: [0.35, 0.75, -0.55] },  // 云后的天光：弱、冷、偏高，影子很淡
        weaponHemi: 0.75,
        weaponSun: { color: 0xb8c8e0, intensity: 0.45 },
        hills: 0x5d6a7c,
        lampGlow: 2.2,             // 天暗了，灯头亮起来
        dust: 0,
        wet: 1,
        extraPuddles: 16,
      },
    },
    // 地面湿透（wet = 1）时：粗糙度乘多少（越小越光滑、越能映出天光和灯）、颜色乘多少（湿了发暗）；中间按 wet 插值
    wetGround: { roughness: 0.55, color: 0.72 },
    // 水洼在 wet = 0 / 1 时的粗糙度、不透明度和反光（环境光强度再乘的倍数）。
    // 晴天别太光滑，否则对着太阳是一块刺眼的亮斑；雨天太亮会像一块浅蓝色的布（还没有实时反射，映不出周围的东西）
    puddle: { dry: { roughness: 0.3, opacity: 0.6, env: 1 }, wet: { roughness: 0.08, opacity: 0.7, env: 0.4 } },
  },

  // 武器。枪的参数按把写，共用的放外面
  weapons: {
    maxRange: 200,         // 最大射程
    recoilRecover: 5,      // 停火后枪口回正速度
    switchOut: 0.12,       // 切枪：收枪用时
    switchIn: 0.2,         // 切枪：掏枪用时
    // 子弹（对决和波次；训练场不限量）。玩家和 NPC 一样：每条命只有枪里那一个弹匣，没有备弹，多的要花钱买（economy.bulletPrice）。NPC 买不了（#7）
    spareMags: 0,          // 开局 / 每条命除了枪里那个，还带几个备用弹匣
    maxMags: 3,            // 每把枪最多带几个弹匣的子弹（含枪里那个）：AK 90 发、手枪 30 发

    // 第一人称手臂（所有武器共用一套模型，每把武器各摆一份）
    arms: {
      model: 'assets/models/arm/arm.glb',   // CC0，见 assets/LICENSES.md
      handLength: 0.1,       // 手腕到中指根的长度（米），模型按这个缩放
      palmGap: 0.012,        // 掌心离握把表面的距离（手掌厚度的一半）
      fingerRadius: 0.009,   // 手指半径：弯手指时让指节贴着"握把半径 + 这个值"的圆
      wristMaxBend: 20,      // 手腕最多弯多少度（相对蒙皮绑定姿势），超出的由手肘弯；太大手腕蒙皮会挤瘪
    },

    // 主武器（下面是默认数值；首页选的枪见后面的 loadout.rifle，可以覆盖其中任何一项）
    rifle: {
      name: 'AK',
      model: 'assets/models/gun/ak47.glb',
      auto: true,            // 按住连发
      fireInterval: 0.1,     // 两发之间的间隔 → 每分钟 600 发
      magSize: 30,           // 弹匣容量
      reloadTime: 1.6,       // 换弹时间

      // 散布：子弹偏离准星中心的角度
      baseSpread: 0.002,     // 站立不动时的基础散布
      moveSpread: 0.025,     // 移动时额外增加（按速度比例）
      airSpread: 0.08,       // 空中额外增加
      bloomPerShot: 0.006,   // 连续开火时每发累积的散布
      bloomMax: 0.04,        // 累积上限
      bloomRecover: 0.08,    // 每秒恢复多少
      crouchSpreadMul: 0.6,  // 下蹲时散布乘以这个系数（更准）

      // 后坐力：每发让枪口往上（和左右随机）跳
      recoilPitch: 0.012,    // 每发上跳
      recoilYaw: 0.006,      // 每发左右随机抖动范围

      // 打中不同部位的伤害（NPC 生命值 100）
      damage: { head: 100, body: 34, leg: 25 },
      knockback: 1,          // 打死人时的冲击力系数（布娃娃）
      penetration: 2,        // 穿透力（#102）：穿过东西时按 penetration.materials 扣，扣完子弹就停；打中人按剩下的比例打折伤害
    },

    // 副武器：半自动，一次扣扳机一发。伤害低一些，换弹快
    pistol: {
      name: '手枪',
      model: 'assets/models/gun/pistol.glb',   // 默认手枪的枪模（#106），和 loadout.pistol.beretta 一致
      auto: false,
      fireInterval: 0.16,
      magSize: 10,
      reloadTime: 1.25,
      baseSpread: 0.002,
      moveSpread: 0.018,
      airSpread: 0.06,
      bloomPerShot: 0.012,
      bloomMax: 0.04,
      bloomRecover: 0.14,
      crouchSpreadMul: 0.7,
      recoilPitch: 0.02,
      recoilYaw: 0.008,
      damage: { head: 100, body: 26, leg: 18 },
      knockback: 0.75,
      penetration: 1,        // 穿透力（#102）：手枪弱，穿得过网、擦边，油桶只能打穿边上
    },
  },

  // 子弹穿透（#102，js/ballistics.js）：子弹是一条射线，穿过每个挡子弹的东西都要扣穿透力：
  //   扣多少 = enter（进出一次的固定代价）+ 穿过的厚度（米）× perMeter，扣到不够就停在那个东西上。
  //   打中人时伤害 × 剩下的穿透力 / 枪的穿透力（没穿过东西就是满伤害）。枪的穿透力是 weapons.*.penetration（AK / M4 2、手枪 1、狙击 4）。
  //   负责人定的范围是"保守"：木头、网、油桶打得穿；集装箱、卡车、沙袋、水泥、砖墙、隔离墩、弹药箱堆都算 solid，只有擦边（AK 约 8 厘米以内）能过去。
  //   哪个东西算哪一类在 world.js 登记（userData.pen）；没登记的按 solid，镂空的材质（铁丝网、伪装网）自动算 net
  penetration: {
    materials: {
      net:    { enter: 0.05, perMeter: 0 },    // 铁丝网、伪装网：几乎不减
      wood:   { enter: 0.2, perMeter: 3 },     // 木头：30 厘米的木箱扣 1.1，AK 打穿后剩一半
      barrel: { enter: 0.3, perMeter: 1.2 },   // 油桶（薄铁皮）：正穿一个（0.6 米）扣约 1，AK 打穿一个剩一半、两个打不穿；手枪只穿得过桶边
      solid:  { enter: 0, perMeter: 25 },      // 实心的：AK 能穿 8 厘米、手枪 4、狙击 16，就是擦个边能过，正面打不穿
      plate:  { enter: Infinity, perMeter: 0 }, // 厚钢板（哨所正门的铁门，#346）：多薄都打不穿，狙击也不行。地图里的碰撞方块写 "pen": "plate"
      ground: { enter: Infinity, perMeter: 0 }, // 地面：打不穿
    },
  },

  // 投掷物。count 是开局 / 每条命带几个（训练场不限量），多的要花钱买（见下面的 economy）。玩家和 NPC 开局带一样多：一枚手雷，闪光和烟雾要买（#7）
  // 两道保险：按住左键拔掉拉环，但只要还攥着保险握片引信就不走，攥多久都不会炸；
  // 松开左键出手，握片弹开，fuse 秒后引爆。人死了手一松，雷掉在脚下，也是从这时开始算
  grenades: {
    throwSpeed: 15,        // 出手速度 m/s
    throwUp: 0.14,         // 出手时比准星略微上抬
    restitution: 0.38,     // 碰撞反弹系数
    groundFriction: 0.68,  // 落地时水平速度保留多少
    pullTime: 0.2,         // 拔环动作：点一下左键也要做完才出手
    swingTime: 0.28,       // 挥臂动作总时长
    releaseAt: 0.07,       // 挥臂开始多久后出手
    trailLife: 2.2,        // 飞行轨迹保留几秒

    frag: {
      name: '手雷', count: 1, fuse: 2.0,   // fuse：出手（握片弹开）后几秒爆炸，飞行时间也算在内（3 秒时雷落地后还要躺很久，对方早跑开了，#5）
      radius: 7,           // 爆炸半径；伤害随距离线性衰减，有掩体挡着不受伤
      damage: 150,         // 爆心伤害（2.3 米内必死）
      selfMul: 0.75,       // 炸到自己时伤害乘这个系数
    },
    flash: {
      name: '闪光', count: 0, fuse: 2.0,
      radius: 20,
      playerBlind: 3.8,    // 玩家正对爆点、距离很近时致盲几秒
      botBlind: 3.2,       // NPC 致盲几秒（期间不开枪、站在原地）
    },
    smoke: {
      name: '烟雾', count: 0, fuse: 2.0,
      radius: 3.8,         // 烟团半径：NPC 看不穿，也就不会开枪
      duration: 14,        // 持续几秒
    },
  },

  // 布娃娃（NPC 死亡）
  ragdoll: {
    gravity: 11,               // 比玩家的重力小一点，人倒下才有分量，不会一下子拍在地上
    corpseTime: 8,             // 尸体留几秒
    headPush: [3.4, 4.8],      // 爆头：水平冲击 m/s（打飞的感觉主要调这个）
    headLift: [1.7, 2.5],      // 爆头：把人掀离地面的速度
    bodyPush: [1.0, 1.8],      // 打身体：水平冲击
    blastPush: [3.0, 4.2],     // 爆炸：水平冲击（再乘距离系数）
    blastLift: [2.0, 2.8],     // 爆炸：向上
  },

  // 打中 NPC 的表现（#116）：准星上不画命中标记，靠闪红、血雾和爆头打飞头盔确认打中。
  // 血腥程度收着：只有血雾和血滴，不在人身上、墙上留伤口
  hitFx: {
    flash: 0.4,                // NPC 中弹全身闪红的强度（0 ~ 1，越大越红）
    flashDecay: 6,             // 闪红每秒褪多少（1 / 6 秒褪完）
    mistMinAngle: 0.012,       // 血雾在屏幕上最小占多大视角（弧度）：远了按距离放大，狙击也看得清
    exitMist: 0.3,             // 打中身体：背后出口冒出的血雾大小（米）
    headMist: [0.5, 0.8],      // 爆头：头后面那团血雾的大小（米），几团叠在一起
    headMistLife: 1.0,         // 爆头的血雾停留几秒
    helmetMeshes: ['Hats', 'vanguard_visor'],   // 爆头打飞的网格名：乌克兰士兵的头盔、特种兵的面罩。野战兵、重装兵、未来战士是一整块网格，没有可打飞的头盔（#222）
    helmetPush: [2.8, 4.2],    // 头盔顺着子弹方向飞出去的速度 m/s
    helmetLift: [2.2, 3.2],    // 向上的速度
    helmetSpin: [8, 14],       // 翻滚的角速度 rad/s
    helmetBounce: 0.35,        // 落地弹起：竖直速度保留多少
  },

  // 子弹打中墙、道具、地面（不是人）的效果（#259）：弹孔 + 一小团尘土 + 几粒碎屑，金属多一点火星。
  // 弹孔全部合在一个 InstancedMesh 里（一次绘制，每个 2 个三角面），碎屑共用一个 Points（一次绘制），不投阴影
  impactFx: {
    holeSize: [0.07, 0.1],     // 弹孔贴图的边长（米），随机取；中间的黑洞约占 1/4
    holeMax: 80,               // 场上最多留几个弹孔，多了删最早的
    dust: 0.22,                // 尘土刚冒出来的大小（米），颜色取被打中表面的颜色、提亮一点
    dustGrow: 0.9,             // 尘土每秒变大多少（米）
    dustLife: 0.55,            // 尘土几秒散完
    dustOpacity: 0.75,
    dustMinAngle: 0.006,       // 远处的尘土按距离放大，在屏幕上至少占这么大视角（弧度）
    chips: [4, 7],             // 每次溅出几粒碎屑
    chipSpeed: 2.6,            // 碎屑飞出的速度 m/s
    chipSize: 0.022,           // 碎屑大小（米）
    chipLife: 0.7,             // 碎屑最多存在几秒（落到东西上就消失）
    metalness: 0.45,           // 表面金属度（材质 metalness × 金属度贴图的平均值）大于这个当金属：火星代替一半碎屑，再闪一下
  },

  targets: {
    resetTime: 3,          // 靶子被击倒后几秒重新立起
  },

  // NPC 敌人（对战模式）
  // NPC 的装备：一定有主武器（只有手枪太弱，#90）——每次出生随机一把主武器 + 一把手枪（枪里各一个弹匣，weapons.spareMags 个备用弹匣）
  // + 三种雷各 grenades.*.count 个。NPC 没有经济买不了东西：两把枪都打空了就背离玩家跑开，不再交战。
  // 枪的射速、弹匣、换弹时间、各部位伤害都直接用上面 weapons 里的数值，这里只管 NPC 怎么用
  bots: {
    health: 100,
    walkSpeed: 2.4,        // 巡逻、交战时的移动速度
    runSpeed: 4.2,         // 搜索玩家时的奔跑速度
    preferredRange: [8, 20],   // 喜欢的交战距离：太远会靠近，太近会后退
    pistolPause: [0.28, 0.5],  // 手枪两发之间的间隔（人扣扳机没那么快）
    pistolRange: 15,       // AK 打空时：玩家在这个距离内就掏手枪，远了就换弹
    damageMul: 1,          // NPC 子弹伤害倍数。1 = 和玩家的枪一样（爆头 100、身体 34…）；嫌太难打就调小
    aimHeight: [0.45, 0.8],    // 不瞄头时瞄准玩家身高的哪一段（0 脚底 ~ 1 头顶）。头部是顶上 0.25 米；瞄头的概率看枪法（skill.effects.headChance）
    searchSpeed: 3.0,      // 搜索时拿不准玩家在哪：放慢脚步边走边张望（确定时用 runSpeed 跑过去）
    sureTime: 1.5,         // 刚看见 / 刚听到枪声 / 刚被打的这几秒算"确定玩家在哪"：直奔过去、只盯着那边，不张望
    searchRadius: 12,      // 搜索时只去离推算位置这么近的点
    searchPause: [0.6, 1.2],   // 到了一个点没看见人：站住张望几秒再去下一个
    scanAngle: 60,         // 张望：视线最多偏离前进方向多少度（站住时乘 scanStandMul）
    scanStandMul: 1.8,     // 站住张望时扫得更开
    scanInterval: [0.7, 1.5],  // 张望：多久换一个方向看（秒，随机范围）
    scanFocus: 0.45,       // 张望：有线索时，每次换方向有多大概率看线索那边
    scanAhead: 0.3,        // 张望：每次换方向有多大概率看回正前方
    patrolNear: 4,         // 巡逻：知道玩家大概在哪时，从离那最近的几个巡逻点里挑下一个

    // 记忆（#216，防蹲出生点）：NPC 阵亡时记下最后知道的敌人位置和自己死在哪，下一条命用。对决和小队对战有，波次没有重生。
    // 挑出生点一定用；重生后要不要主动绕过去清点看战术能力（skill.effects.recallChance）
    memory: {
      spawnAvoid: 18,      // 挑出生点：离记忆里的敌人不到这么远（米）、或从他那里看得见的点先不挑；都避不开就按原来的规则
      flankAngle: 70,      // 绕路：以敌人为中心，新路线和上次死的方向至少差这么多度（他多半还盯着那边）
      flankRange: [6, 16], // 绕路：先到离敌人这么远（米）、他看不见的一个点，再从那里摸过去
      nadeDist: 18,        // 绕到位后离记忆的位置不到这么远（米）才考虑先丢雷
      keepFlank: 4,        // 绕路途中又听到动静，离原来的目标不到这么远（米）就接着走原来的绕路点
      mateAngle: 45,       // 看得见的队友正在开枪：自己的进攻方向和他至少差这么多度，从另一侧夹击
      dangerTime: 25,      // 危险点（自己上次死的地方、看到的队友尸体）记几秒
      dangerReach: 25,     // 危险点离要进攻的地方不到这么远（米）才影响进攻方向
    },

    // 战场判断（#216）：NPC 没有目标时不闲逛，按 枪声 → 看到队友在开枪 → 上一条命的记忆 → 推算敌人出生点 决定去哪
    situation: {
      on: true,            // 关掉就是原来的随机巡逻（测试里用）
      shotMemory: 6,       // 几秒内的枪声还算数（包括自己阵亡期间的）
      bulletNear: 2.5,     // 子弹从身边这么近（米）擦过，就知道是从哪打来的
      bulletError: 0.3,    // 这时的方位误差 = 听枪声的误差（hearError）× 这个
      mateShot: 1.5,       // 看得见的队友几秒内开过枪，算他正在交火
      mateAhead: 15,       // 顺着队友枪口的方向最多往前推测多远（米），碰到墙就停
      spawnSearch: 4,      // 到了推算的出生点附近搜几秒，没人就去查下一个
      runDist: 12,         // 离要去的地方超过这么远（米）就跑，近了放慢脚步张望
    },

    // 投掷物：什么时候丢、丢哪种
    nadeDelay: [0.4, 1.0], // 丢失视线后等多久再判断玩家躲到了哪、丢不丢雷（秒，随机范围）
    fragMaxMiss: 3.5,      // 预演出的爆点离目标超过这个距离（或被墙挡住）就不丢手雷，留着
    flashMaxMiss: 6,       // 闪光弹同上
    fragRange: [8, 26],    // 手雷：离目标这个距离内才丢（太近会炸到自己）
    flashRange: [6, 22],   // 闪光弹：同上。丢完会背过身去，免得闪到自己
    smokeHealth: 50,       // 交战中血量低于这个值，丢烟雾弹挡住视线然后后撤
    retreatTime: 3,        // 丢完烟后撤几秒
    grenadeCooldown: 6,    // 两次丢雷至少隔几秒
    throwTime: 0.6,        // 丢雷动作时长（期间不开枪）
    gravity: 15,
    stepHeight: 0.45,      // NPC 能直接走上去的台阶高度
    // 寻路（#92，js/nav.js）：地图划成格子，巡逻和搜索用 A* 算路，沿拐角走，不再朝目标直线撞进死角
    nav: {
      cell: 0.25,          // 格子大小（米）。越小越能钻窄缝，建格子和算路越慢；比 NPC 半径大太多会漏掉窄通道
      margin: 0.1,         // 算路时 NPC 的半径比实际（0.3）大这么多：路线离墙留余量，不贴墙蹭、不卡墙角
      snap: 3,             // 目标点站不了人（贴着箱子、在墙里）时，改去这个距离内最近的可走点
      repath: 1.5,         // 最多隔几秒重新算一次路（目标挪动超过 1 米、卡住时立刻重算）
      reach: 0.4,          // 离拐角多近算走到了，接着去下一个
      dangerRadius: 4,     // 危险点（#216，memory.dangerTime）周围这么远（米）尽量不走
      dangerCost: 6,       // 在危险点周围走 1 米当成多走几米：绕得过去就绕，没别的路照样走
      dropCost: 20,        // 往下跳会摔伤的落差（fall.safeHeight 以上）当成多走几米（#329）：有梯子、楼梯就走，没有照样跳
    },
    // 攻守地图（#329，地图文件写了 assault 的，现在是哨所）：小队对战里一队守楼、一队攻楼，逻辑在 bots.js（guard / takePost / pickPost / pickEntry）
    assault: {
      postTime: [12, 24],  // 守方：一个守位守几秒换下一个
      postNear: 3,         // 守方：听到 / 看到楼外有动静时，在离动静最近的这几个守位里挑
      postRun: 8,          // 守方：离守位超过这么远（米）就跑过去
      entryDist: 30,       // 攻方挑入口：离入口每远这么多米，被挑中的机会减半左右（近的优先，但不是只走最近的）
      entryClimb: 0.7,     // 攻方挑入口：在楼外高处的入口（哨所东侧外楼梯的平台，y 0.5 ~ 4），权重乘几
      entryRoof: 0.5,      // 攻方挑入口：楼顶豁口（y > 4，爬高梯，爬的时候不能还手），权重乘几
      entryShared: 0.4,    // 攻方挑入口：队友已经选了的入口，权重乘几（分头进）
      laneUse: 0.7,        // 攻方去入口前穿走廊的机会（地图里 role 是 approach 的巡逻点，#333）：顺路时有这么大机会走，不是每次都走，守方猜不准
      laneDetour: 1.35,    // 穿走廊的总路程不超过直接去入口的这么多倍才算顺路（去正门的不会特地绕去东西两路）
    },

    // 下蹲（#223）：动作是 Mixamo 的单膝跪地端枪 / 蹲着端枪走（init_soldier/build.sh）。判定盒挂在骨骼上，跟着动作变矮；
    // 碰撞盒、被瞄准的高度、眼睛（看见别人、被别人看见）按下面的数值跟着蹲下的程度变
    crouch: {
      height: 1.15,        // 蹲下的身高（碰撞盒，别人瞄准的高度）。单膝跪地时头顶约 1.1 米，躲得进 1.2 米的下蹲掩体
      eye: 1.0,            // 蹲下时眼睛离地高度（和玩家一样）
      time: 0.25,          // 站 ↔ 蹲 要多久（秒）
      speed: 1.6,          // 蹲着走的速度（m/s），蹲着走没有脚步声
    },
    // 跳（#223）：寻路把一步跨不上去、但不高于 maxStep 的东西（轮胎、两层弹药箱这类障碍物，maps.md 的"掩体和障碍物"）当成跳得上去的格子
    jump: {
      speed: 5.6,          // 起跳初速度，和玩家一样（跳起约 1.05 米）
      maxStep: 0.75,       // 最高跳上多高的东西（米）。障碍物 0.7 米以下；隔离墩 0.85 跳不上去，绕开
      cost: 1.5,           // 跳一次当成多走几米：绕两步就过得去的不跳
      near: 0.7,           // 离落脚点多近（米，水平）起跳
    },
    // 用掩体（#223）：交战中找附近的掩体躲到后面，换弹、挨打时更想躲。会不会躲看战术能力（skill.effects.coverChance）。
    //   下蹲掩体（1.0 ~ 1.45 米的东西后面）：蹲着对方看不到头、站起来对方看得到胸口的点。蹲着躲一会儿 → 站起来打一阵 → 再蹲回去
    //   站立掩体（1.8 米以上的东西后面）：站着整个人都被挡住、往旁边挪一步就看得到对方的点。躲一会儿 → 侧身探出去打 → 缩回来
    //   掩体只防平地上的敌人：敌人在高处（箱顶、平台）时不找下蹲掩体
    cover: {
      radius: 9,           // 只找这么远（米）以内的掩体
      candidates: 30,      // 一次最多检查几个候选点（每个点两三条视线射线，约 0.1 毫秒），从近到远。长墙边的点多，太少会轮不到远一点的沙袋墙
      think: [1.5, 3],     // 交战中多久考虑一次要不要找掩体（秒，随机范围）
      minFoeDist: 5,       // 掩体离敌人至少这么远（米），不往敌人怀里钻
      hide: [0.8, 1.8],    // 躲多久（秒，随机范围）；换弹时躲到换完
      peek: [1.2, 2.6],    // 站起来 / 探出去打多久
      cycles: [2, 4],      // 躲、打来回几次就离开掩体（换个位置或压上去）
      lostTime: 4,         // 探出来以后这么久（秒）还看不见敌人，就离开掩体去找
      check: 0.5,          // 隔多久检查一次掩体还挡不挡得住（敌人绕到侧面就不挡了，离开）
      lean: 0.6,           // 站立掩体探身：从躲的点往旁边挪多远（米）
      leanAngle: 14,       // 探身时上半身往外歪多少度（动作）
      crouchNear: 2.5,     // 跑向下蹲掩体，离它这么近（米）就蹲着走过去
    },

    // NPC 能力（#154）：六项能力，每项 0 ~ 100，首页选对手时画成雷达图。
    // 等级（levels）就是六项能力的一组数值，玩家在首页选（存在浏览器里），每级的形状不一样，不是一刀切。
    // 每项能力管下面 effects 里的几个数值：能力 0 时取 range[0]、100 时取 range[1]，中间线性插值；
    // curve > 1 表示前面涨得慢、后面涨得快（例如爆头倾向只有枪法很好才明显）。range 的两端也可以是 [最小, 最大] 的随机范围。
    // 能力 50 大致是原来不分等级时的 NPC。逻辑在 bots.js 的 abilities()。
    skill: {
      level: 'average',      // 默认等级（玩家在首页选过的存在浏览器里，settings.js 写回这里）
      waveStep: 4,           // 波次模式：每多一波，六项能力各加几（到 100 封顶）。第 1 波就是选的等级
      // 雷达图的六个角，顺序就是从正上方开始顺时针
      axes: [
        { key: 'aim', name: '枪法', desc: '散布、爱不爱打头、点射长短' },
        { key: 'reaction', name: '反应', desc: '看见你到开第一枪要多久' },
        { key: 'awareness', name: '察觉', desc: '视野多宽多远、多久看一眼、听枪声多远' },
        { key: 'tracking', name: '跟枪', desc: '转身多快、你跑动时还打不打得准' },
        { key: 'movement', name: '身法', desc: '交战时横移躲子弹、走动中开枪稳不稳' },
        { key: 'tactics', name: '战术', desc: '丢雷、推算你躲到哪、搜多久、听声辨位' },
      ],
      // 首页按这个顺序从左到右排（弱 → 强）
      levels: {
        rookie:  { name: '菜鸟', en: 'ROOKIE',  desc: '刚摸枪的新兵：反应慢半拍，枪口乱飘，常常没发现你就倒下了。',
                   stats: { aim: 22, reaction: 20, awareness: 28, tracking: 25, movement: 35, tactics: 20 } },
        average: { name: '平庸', en: 'AVERAGE', desc: '普通士兵：打得中站着不动的你，你一跑动就跟不上。',
                   stats: { aim: 50, reaction: 50, awareness: 50, tracking: 48, movement: 50, tactics: 50 } },
        tough:   { name: '硬茬', en: 'TOUGH',   desc: '不好惹的老手：枪法和反应都过得去，你一大意、跑直线就会被它点掉。',
                   stats: { aim: 63, reaction: 62, awareness: 61, tracking: 62, movement: 58, tactics: 61 } },
        elite:   { name: '精锐', en: 'ELITE',   desc: '身经百战的老兵：发现得快、点射稳，会算你躲到哪、往那丢雷。',
                   stats: { aim: 76, reaction: 74, awareness: 72, tracking: 75, movement: 66, tactics: 72 } },
        godlike: { name: '逆天', en: 'GODLIKE', desc: '人形外挂：眼观六路，一照面就打头，别站着不动。',
                   stats: { aim: 96, reaction: 95, awareness: 92, tracking: 93, movement: 86, tactics: 90 } },
      },
      effects: {
        // 枪法
        spread:       { stat: 'aim', range: [0.075, 0.008] },          // 基础散布（弧度），越大越打不准
        headChance:   { stat: 'aim', range: [0, 0.4], curve: 2 },      // 每一枪有多大概率瞄头（其余瞄胸口到脖子）
        burstCount:   { stat: 'aim', range: [[2, 3], [4, 7]] },        // AK 每次点射几发（点射中每发的间隔 = 枪的 fireInterval）
        burstPause:   { stat: 'aim', range: [[1.1, 1.8], [0.35, 0.6]] },  // 两次点射之间停多久（秒）
        // 反应
        reactionTime: { stat: 'reaction', range: [[1.0, 1.5], [0.15, 0.25]] },  // 发现玩家后多久开第一枪（秒）
        // 察觉
        viewAngle:    { stat: 'awareness', range: [90, 160] },         // 视野角度（度），背后是盲区
        viewDistance: { stat: 'awareness', range: [30, 60] },          // 最远能看多远（米）
        perceive:     { stat: 'awareness', range: [0.3, 0.06] },       // 多久看一次（秒）：看见你要等到下一次"看"
        hearRange:    { stat: 'awareness', range: [20, 50] },          // 玩家开枪，这个距离内看不见玩家的 NPC 能听到
        // 跟枪
        turnSpeed:    { stat: 'tracking', range: [2.5, 10] },          // 每秒最多转多少弧度
        moveSpreadMul: { stat: 'tracking', range: [2.0, 0.2] },        // 玩家全速移动时，散布额外增加的倍数
        // 身法
        selfMoveSpread: { stat: 'movement', range: [1.8, 1.05] },      // 自己在走动时散布乘几
        strafeChance: { stat: 'movement', range: [0.35, 0.9] },        // 交战时每次换方向，有多大概率横移（否则站定打）
        strafeTime:   { stat: 'movement', range: [[1.2, 2.4], [0.4, 1.0]] },  // 多久换一次横移方向（秒），越短越难打
        // 战术
        grenadeChance: { stat: 'tactics', range: [0.2, 0.9] },         // 玩家躲起来或开枪暴露位置时，朝推算的位置丢雷的概率
        predictTime:  { stat: 'tactics', range: [0.4, 2.0] },          // 推算玩家位置：沿玩家消失时的方向最多往前推几秒（碰到墙就停）
        searchTime:   { stat: 'tactics', range: [6, 16] },             // 丢失目标后搜索多久（秒）
        hearError:    { stat: 'tactics', range: [3, 0.5] },            // 听声辨位的误差（米）
        stepHear:     { stat: 'awareness', range: [0.5, 1.1] },        // 听脚步的灵敏度：脚步传多远（footstep.radius）乘几（#216）
        recallChance: { stat: 'tactics', range: [0.3, 1] },            // 重生后记不记得上次敌人在哪、绕过去清点的概率（#216）
        coverChance:  { stat: 'tactics', range: [0.2, 0.9] },          // 交战中每次考虑（cover.think）时去找掩体的概率；换弹、血少时翻倍（#223）
        wallbangChance: { stat: 'tactics', range: [0.15, 0.85] },      // 目标刚躲到打得穿的东西后面时，隔着它扫射的概率（#102）
      },
    },
    // 隔墙扫射（#102，bots.js 的 tryWallbang）：交战中刚看不见目标（不是自己躲掩体），推算他在哪；
    // 从眼睛到那一点中间只隔着打得穿的东西（penetration.materials，比如油桶、铁丝网），而且穿过去还剩 minPower 以上，就按 wallbangChance 朝那里点射一阵，再去搜。
    // 瞄的是推算的位置不是真实位置，所以对方挪了就打空；打得穿不穿 NPC 心里有数（老兵都知道油桶挡不住子弹）
    wallbang: {
      lead: 0.3,             // 瞄准点：从最后看见的位置沿他当时的速度往前推几秒（碰到墙就停）
      aimHeight: 0.6,        // 瞄准点高度：对方身高的几成（胸口偏下，蹲着也打得到）
      time: [1.2, 2.2],      // 扫多久（秒）
      delay: 0.25,           // 看不见到开第一枪要多久（秒）
      minPower: 0.3,         // 穿过去至少还剩几成穿透力（= 伤害）才值得打
      spreadMul: 1.8,        // 散布乘几：看不见人，打得比平时散
      maxDist: 30,           // 超过这个距离不隔墙打（米）
    },
    firstWave: 2,         // 波次模式：第一波几个敌人
    perWave: 1,            // 每波多几个
    maxAlive: 7,           // 一波最多几个
    wavePause: 4,          // 两波之间休息几秒
  },

  // 经济（对决和波次）：打死敌人拿赏金，回到自己这条命的出生点（小队对战里还有本队的固定购买区，#345）买枪、子弹和投掷物。逻辑在 economy.js。
  // 出生只有手枪（枪里一个弹匣），主武器要在购买区买，死了主武器跟人一起没了（#90）。
  // 负责人定的原则：出生后一定买得起主武器，所以 startMoney 必须 ≥ 最贵的主武器（economy.js 开局会检查，不够会在控制台报错）。
  // 训练场也走同一套购买（B / F），但一切免费，钱不显示；训练场子弹和投掷物本来就不限量，所以只有买枪有意义。
  economy: {
    startMoney: 2000,      // 开局有多少钱；每次重生不足这个数补到这个数，多的保留。要够买主武器（#90）
    maxMoney: 4000,        // 存款上限：到了上限再打死人也不涨
    // 赏金只看最后一击（之前打掉的血不给钱）：爆头打死 / 其他打死（枪打身体或腿）/ 手雷炸死（算普通击杀）
    reward: { head: 500, body: 300, frag: 300 },
    // 枪的价格（#90）：key 和 loadout.rifle / loadout.pistol 一致。买到的枪枪里一个满弹匣、没有备弹，备弹另买。
    // 主武器买了另一把会换掉手上那把；手枪出生就有，换一把要花钱（现在换枪只换外观，#20）
    gunPrices: { ak: 1500, m4: 1500, sniper: 1800, beretta: 200, sg: 200 },
    prices: { frag: 300, flash: 200, smoke: 300 },   // 投掷物价格
    maxCarry: { frag: 2, flash: 2, smoke: 1 },       // 投掷物每种最多带几个
    bulletPrice: 2,        // 子弹一发多少钱（枪自己写了 bulletPrice 就按它，例如狙击枪）。一次买一个弹匣（AK 30 发 $60、手枪 10 发 $20），离上限（weapons.maxMags）不到一个弹匣就只补到上限
    buyRadius: 3.5,        // 购买区：出生点周围几米（地上有一圈环，所有模式一样大；和小队对战的出生无敌范围是两回事，#203）
    buyMark: {             // 购买区地上喷的购物车标识（#203）：一眼看出这里是武器购买点，也是出生点
      size: 1.1,           // 一个图标的边长（米）
      count: 4,            // 绕着出生点摆几个
      dist: 2,             // 离出生点多远（米）：在无敌光柱（半径 1 米）外面、环里面
      color: '#ff5f00',    // 颜色，和环一样
    },
    // 固定购买区（#345，地图里的 buy 实体，economy.js）：小队对战里每队自家那头固定的几个购买点，只有本队能用，位置整局不变、靠玩家自己记。
    // 出生点的购买区照旧（这条命出生的那个点），固定购买区是加在它之上的：打了一阵想补枪补子弹，不用找这条命是从哪出生的。
    // 负责人定的用意：在对方据点里补不了弹药，带的打完就得退回自家——一方不能一直蹲在对方家里。
    fixedZone: {
      radius: 3.5,         // 半径（米），和出生点的购买区一样大
      // 地面标识是弱提示（负责人定）：一圈细环 + 圈心一个购物车，平时很淡，走进去才亮；不做远处一眼认得出的立牌
      ringWidth: 0.07,     // 环的线宽（米；出生点的环是 0.12）
      opacity: 0.2,        // 平时的不透明度
      activeOpacity: 0.55, // 站在里面时
      markSize: 1.3,       // 圈心购物车的边长（米）
    },
    // 弹药不足的提示（#345，弹药数左边一行小字）：携带（备弹）为 0 时提醒，在对方那头补不了，要自己算着回家。
    // 出生、刚买的枪都是"枪里一个弹匣、携带 0"，所以不是携带一空就一直亮着，分两个时机：
    lowAmmo: {
      leaveTime: 3,        // 走出购买区时手上的枪携带为 0：提示"没带备弹"几秒（这时回头还能买）
      magRatio: 1 / 3,     // 携带为 0、枪里剩不到弹匣的这么多：提示"弹药不足"，一直亮到补上（该回家了）
    },
    boughtPulse: 0.7,      // 买成功后武器栏里那一格闪亮、放大回弹几秒（同时钱数闪一下、旁边飘 "-$价格"）
    cursorSpeed: 1,        // B 菜单开着时屏幕上的光标：鼠标移动 1 像素，光标走几像素（#81）。F 菜单没有光标
    // B 经典菜单的分类，一类一列，顺序就是数字键：先按分类的号、再按商品的号（#81）。
    // 商品：ak / m4 / beretta / sg 是枪（loadout 里的 key），rifle / pistol 是主武器 / 手枪一个弹匣的子弹，frag / flash / smoke 是一个投掷物
    categories: [
      { name: '主武器', items: ['ak', 'm4', 'sniper'] },
      { name: '手枪', items: ['beretta', 'sg'] },
      { name: '弹药', items: ['rifle', 'pistol'] },
      { name: '投掷物', items: ['frag', 'flash', 'smoke'] },
    ],
    // F 快捷菜单的套餐（后面还有一张"上次"，是上一次在 B 菜单里买完的装备）。按数字键就 Smart Buy，买完关面板（#81、#90）：
    // items 的顺序就是优先级，数字是"买到多少"——子弹按弹匣算（含枪里那个），投掷物按个，超过上限按上限（99 = 买满）。
    // primary = 主武器：手上有主武器就不换，没有才买，买的是上一次买的那把（没买过就是 loadout.rifle 的第一把）。
    // 已经够了的跳过；钱不够买下一件就跳过这一样，接着买后面的；没有主武器时主武器的子弹也跳过。
    packages: [
      { name: '全套', items: [['primary', 1], ['rifle', 3], ['frag', 1], ['flash', 1], ['pistol', 2]] },
      { name: '经济', items: [['rifle', 2], ['pistol', 2], ['flash', 1]] },
    ],
  },

  // 摔伤（#329）：从高处下来（二楼、集装箱顶、卡车顶）轻微掉血、腿软一下，让人下来前掂量一下。玩家和 NPC 共用，摔不死（最少剩 1 点血）。
  // 落差按"离地后到过的最高处 − 落地的高度"算：从 1.4 米的中央平台上跳下来（最高 2.45）不掉血，从 2.6 米的箱顶走下来掉 10
  fall: {
    on: true,
    safeHeight: 2.5,       // 落差在这以内不掉血（米）。楼顶豁口翻进二楼是 1.8 + 起身的一小跳，不掉血
    baseDamage: 10,        // 刚超过 safeHeight 掉多少血
    perMeter: 6,           // 每再高一米多掉多少：二楼 3.0 米 → 13，从箱顶跳起来再下 3.65 米 → 17，叠放的箱顶 5.2 米 → 26
    maxDamage: 40,         // 封顶
    slowTime: 0.5,         // 落地后腿软几秒：走得慢、不能跳
    slowMul: 0.3,          // 腿软时速度乘几
    dip: 0.1,              // 玩家落地时镜头往下一沉（弧度）
  },

  // 1v1 对决
  duel: {
    winScore: 5,           // 先打到几杀获胜（默认值；玩家在首页选过的存在浏览器里，优先于这里）
    winScoreOptions: [5, 10, 20],  // 首页可选的杀数（#350：原来是 3 / 5 / 10，3 杀太容易到；存着旧档位的玩家回到上面的默认值）
    respawnDelay: 3,       // 被击杀后几秒重生
  },

  // 关卡（#397）：单人打 NPC 的定额关卡。敌人一批一批出（出在离你远的地方），累计击杀到定额过关；
  // 你阵亡后重生，这一关已杀的数清零（场上的敌人不动）。经济、买枪和对决一样。逻辑在 bots.js 的 Manager（startLevel / spawnBatch）
  levels: {
    current: 0,            // 现在选的是第几关（从 0 数；玩家在首页选过的存在浏览器里，settings.js 写回这里）
    respawnDelay: 3,       // 阵亡后几秒重生
    batchPause: 2.5,       // 清完一批，隔几秒出下一批
    // 关卡表，一行一关，按顺序排：map 哪张地图（config.maps 里的）、quota 击杀定额、batch 同时在场几个敌人、skill 对手等级（bots.skill.levels 里的）
    // 换地图要刷新页面（场景一个页面只建一次，#324），所以同一张地图的关卡排在一起
    list: [
      { map: 'yard',    quota: 5,  batch: 1, skill: 'rookie' },
      { map: 'yard',    quota: 8,  batch: 2, skill: 'rookie' },
      { map: 'yard',    quota: 10, batch: 2, skill: 'average' },
      { map: 'depot',   quota: 8,  batch: 2, skill: 'average' },
      { map: 'depot',   quota: 10, batch: 3, skill: 'average' },
      { map: 'depot',   quota: 12, batch: 3, skill: 'tough' },
      { map: 'outpost', quota: 10, batch: 3, skill: 'average' },
      { map: 'outpost', quota: 12, batch: 3, skill: 'tough' },
      { map: 'outpost', quota: 15, batch: 4, skill: 'tough' },
    ],
  },

  // 小队对战（#187）：玩家 + NPC 队友 对 一队 NPC，按队伍杀数算赢（队友的击杀算本队），死了重生，不分回合。
  // 获胜杀数和对决共用（duel.winScore，首页选），对手等级敌我 NPC 都用首页选的那个。逻辑在 bots.js 的 Manager
  squad: {
    size: 3,               // 每队几个人（3 = 3v3：你 + 2 个队友 对 3 个敌人）。上限 = 出生点少的那一头的点数 − 1（备用点不算，#191、#329），超过按上限开局：货场每头 3 个点所以是 2v2，哨所每头 4 个所以是 3v3
    respawnDelay: 3,       // 阵亡后几秒重生（玩家和 NPC 一样）
    friendlyFire: false,   // 友军伤害：关着时子弹穿过队友、手雷不炸队友（自己的雷照样炸自己）
    homeSide: 'random',    // 两队各在哪头（HOME）：'random' 每局开局随机定一次、这一局内不变；'south' / 'north' 固定玩家那队在南 / 北（测试用，#255）
    sideZ: 5,              // 出生点 |z| 超过这个才算某一队那头的；|z| 不超过的是中路的点，两队都不当自家出生点，只在自家的点都不安全时用（#191）
    spawnNear: 12,         // 重生挑点（#191，bots.js 的 pickSquadSpawn）：离最近的敌人不到这么远（米）、或被敌人看得见的点不挑
    followFar: 8,          // 队友离你超过这么远（米）就跑回你身边
    followNear: 4,         // 跑到这么近就停下，在你附近的巡逻点之间走动、张望
    targetStick: 0.6,      // 挑目标：正在打的那个按距离 × 这个算，别的敌人近很多才换目标，不来回甩
    // 敌我识别（#190）：不靠服装（以后卖皮肤、服装能混穿），队友身上挂发光的识别灯 + 头顶一个小箭头；敌人什么都没有。
    marker: {              // 队友头顶的绿色双箭头：隔着墙也看得见，大小不随距离变。近处看得见人时变淡（看灯就够了），远处或被挡住时全亮
      color: '#12b82c',    // 深一点的绿：太浅的话晴天衬着天空看不见（#214）
      size: 0.026,         // 大小（屏幕高度的比例，不随距离变）
      height: 2.15,        // 离脚底多高（米）
      nearDist: 8,         // 看得见、离你不到这么远（米）时最淡
      farDist: 20,         // 超过这么远全亮，中间渐变
      nearOpacity: 0.55,   // 最淡时的不透明度
    },
    // 识别灯：Blender 做的小模型（assets-src/models/gear/iff-light/），挂在骨骼上跟着人动，换什么形象都在；阵亡就灭。
    // 灯本身很小，远处靠光晕认：一张朝着镜头的光晕贴图，被墙和身体挡住就看不见（不透视），远了不会缩到看不见。灯常亮、不闪，只有背、头盔后、两肩这四处，不再多挂（负责人定，#214）
    iff: {
      model: 'assets/models/gear/iff-light.glb',
      color: 0x0fd633,     // 灯和光晕的颜色（深一点、饱和的绿，#214）
      glow: {
        size: 0.3,         // 光晕直径（米）
        minScreen: 0.011,  // 远处光晕最小多大（屏幕高度的比例）：再远也不小于这个
        opacity: 0.95,
        lift: 0.1,         // 光晕往镜头方向挪这么远（米），不被衣服的褶皱切掉
      },
      // 挂在哪：part 是模型里的物体（strobe 爆闪灯 / stick 荧光棒），bone 是骨骼名，
      // pos 是离骨骼多远（米，人站直时：x 右、y 上、z 后，人脸朝 -z），rot 是灯怎么转（度；不转时灯面朝后、长边竖着）
      // 背、头盔后面、两肩前面各一个，哪个角度至少看得到一个。all = 光晕从侧面也看得见（荧光棒是圆的）
      mounts: [
        { part: 'strobe', bone: 'Spine2', pos: [0, 0.06, 0.15], rot: [0, 0, 0] },
        { part: 'strobe', bone: 'Head', pos: [0, 0.1, 0.125], rot: [-8, 0, 0] },
        { part: 'stick', bone: 'LeftShoulder', pos: [-0.07, 0.01, -0.12], rot: [12, 180, 14], all: true },
        { part: 'stick', bone: 'RightShoulder', pos: [0.07, 0.01, -0.12], rot: [12, 180, -14], all: true },
      ],
    },
  },

  // 出生保护（#97）：对决和波次里玩家、NPC 刚出生的一小段时间不掉血。
  // 玩家：屏幕边缘泛蓝光、血条右边一个盾牌带倒计时环，结束时盾牌裂开 + "咔"（#162）。
  // NPC：身上罩一层蓝色半透明护盾外壳（边缘亮、中间透），结束时外壳胀开散掉（#162，原来是闪烁，容易看成卡顿）。
  // 自己开枪就提前结束，不能顶着无敌打人。出生点怎么选见下面的 spawnPick
  // 小队对战另有一套（#191，见 squad）：时间更长，但走出无敌范围、开枪、扔雷、跳起来都立刻结束；保护中人是半透明的，子弹穿过去，NPC 不打不追。
  // 无敌范围是出生点上立着的一根半透明光柱（#203，不跟人走），和购买区（economy.buyRadius）分开：出了光柱还能在购买区里买东西
  spawnProtect: {
    time: 1.2,             // 保护几秒（对决、波次）
    squad: {
      time: 3,             // 小队对战保护几秒
      radius: 1,           // 无敌范围的半径（米，直径 2 米）：出生点上的光柱就这么粗，走出去保护就结束（#191、#203）
      ghostOpacity: 0.4,   // 保护中 NPC 身体的不透明度（半透明，一眼看出打不了）
      // 出生点的地面标记（#348，bots.js 的 SpawnMarks）：小队对战里每个出生点地上一直喷着一圈蓝色虚线（就是无敌范围那么大）和一个盾牌，
      // 两队都看得到：告诉敌人"这里随时可能冒出一个无敌的人"，蹲出生点有风险
      mark: {
        color: '#5cc8ff',  // 颜色（和光柱一样）
        opacity: 0.8,      // 不透明度
        size: 2.5,         // 贴片边长（米）；虚线圈的半径按上面的 radius 画
      },
      // 光柱（#203，bots.js 的 SpawnField）：罩在出生点上的半透明圆柱，玩家和 NPC 都有。底部亮、往上淡，光环一圈圈往上升，
      // 顶上一道亮边随剩余时间往下降（降到地面 = 时间到），结束时往外胀开散掉
      field: {
        height: 1.75,      // 光柱高（米），和人一样高（NPC 1.8 米，光柱底离地 0.04）：再高会从掩体上面露出来，远处一看就知道哪儿有人出生（#203）
        color: 0x5cc8ff,   // 颜色
        opacity: 0.55,     // 最亮处的不透明度（叠加混合）
        breakTime: 0.35,   // 结束时胀开散掉用几秒
      },
    },
    shell: {
      color: 0x5cc8ff,     // 外壳颜色
      opacity: 0.85,       // 边缘最亮处的不透明度
      size: [0.55, 1.05],  // 外壳的半宽、半高（米），罩住整个人
      breakTime: 0.3,      // 结束时胀开散掉用几秒
    },
  },

  // 关键事件的表现（#162，js/hudfx.js）：击杀、被击杀、胜负、波次不再只靠一行字
  eventFx: {
    killMark: 0.7,         // 击杀图标（准星下方的骷髅）显示几秒
    moneyFly: 0.7,         // 赏金 "+$" 从准星飞到钱数用几秒
    death: {
      lookDelay: 0.6,      // 死后几秒镜头开始转向杀你的人（先倒下）
      lookTime: 0.8,       // 转过去用几秒
      cardDelay: 1.0,      // 死后几秒出对手卡片
      muffle: 600,         // 死了以后声音变闷：低通截止频率（Hz），重生恢复
    },
    // 决胜一击的慢动作：只是本地画面效果（游戏时间变慢），以后联网也不影响别人
    slowmo: {
      scale: 0.3,          // 游戏时间乘几
      time: 1.0,           // 持续几秒（真实时间），放完徽章砸下来
    },
    resultDelay: 2.2,      // 徽章出来后几秒进结算界面
  },

  // 出生点怎么挑（#145，bots.js 的 pickSpawn）：对决和波次里玩家、NPC 重生都用这一套，让对方蹲着不动也猜不到人从哪儿出来。
  // 先去掉对方看得见的点和离对方太近的点，剩下的按距离加权随机挑，不连着两次用同一个点；
  // 都被去掉了就退一步：看不见的点里挑最远的，还没有就挑最远的
  spawnPick: {
    minDist: 15,               // 离对方至少几米（场地 36 × 52 米）
    distPower: 1,              // 越远越容易被挑中：权重 = 距离 ^ distPower（0 = 完全平均，越大越偏向远处）
    checkHeights: [1.6, 1.0],  // 看不看得见：从对方眼睛往出生点这几个高度（米，头、胸）打射线，有一条没被挡住就算看得见
  },

  // 装备的物料：枪在局内的购买区买（#90），上一次买的那把记在浏览器里，下次出生的手枪、F 套餐里的主武器都用它
  // （settings.js 写回 weapons.rifle / weapons.pistol）；NPC 每次出生随机挑一把主武器、一把手枪和一个形象。
  // 每一项的 key 是存档用的名字，不要随便改；第一项是默认值。
  // 枪：name 显示名，model 枪模（null = 代码拼的），sound 枪声录音的前缀（assets/sound/<sound>-1 / -2 / -far.mp3，见 audio.samples）。数值默认和上面 weapons.rifle / weapons.pistol 一样，
  //     想让某把枪不同，在这一项里写同名参数覆盖，例如 m4: { ..., fireInterval: 0.08, damage: { head: 100, body: 30, leg: 22 } }。
  //     枪在画面里的位置、手握在哪，在 weapon.js 的 Weapon.VIEW 里按 key 写。
  // 加一把新枪：模型放 assets/models/gun/，这里加一项，Weapon.VIEW 加一项，再截图对手的位置（docs/architecture.md）。
  // NPC：model 是 Mixamo 骨骼、带 Idle / Walk / Run 动画的 glb（见 assets/LICENSES.md 的"换模型"）。
  // 模型都是选中了才下载。来源和授权登记在 assets/LICENSES.md。
  loadout: {
    rifle: {
      ak: { name: 'AK', model: 'assets/models/gun/ak47.glb', sound: 'ak' },   // assets-src/models/gun/ak47/build.py 加工
      m4: { name: 'M4', model: 'assets/models/gun/m4.glb', sound: 'm4' },     // assets-src/models/gun/m4/build.py 加工
      // 狙击枪（#110）：栓动，右键开镜。模型是负责人用 Tripo 生成的，assets-src/models/gun/sniper/build.py 加工。
      // 枪声是 Barrett M98B .338 Lapua 栓动狙击枪的录音（assets-src/sound/build.py 的 sniper-1 / sniper-2，#264）
      sniper: {
        name: '狙击枪', model: 'assets/models/gun/sniper.glb', sound: 'sniper',
        npc: false,            // NPC 不拿（NPC 没有开镜的逻辑，栓动枪在它手里没法用）
        auto: false,
        fireInterval: 1.3,     // 两发之间：拉栓上膛的时间（拉栓动作和声音按这个时长走）
        magSize: 5,
        reloadTime: 3.0,
        bulletPrice: 10,       // 子弹一发多少钱（覆盖 economy.bulletPrice）：一个弹匣 5 发 $50
        baseSpread: 0.04,      // 不开镜的散布：盲狙基本打不准
        moveSpread: 0.09,      // 移动时额外增加（开镜也算），跑着开镜打不中
        airSpread: 0.15,
        bloomPerShot: 0, bloomMax: 0, bloomRecover: 1,   // 一枪一拉栓，没有连射累积
        crouchSpreadMul: 0.7,
        recoilPitch: 0.035,
        recoilYaw: 0.01,
        damage: { head: 100, body: 100, leg: 70 },   // 打头、打身体一枪死，打腿 70
        knockback: 1.8,
        penetration: 4,        // 穿透力（#102）：狙击强，一次能打穿三个油桶，擦边能多过一点
        crosshair: false,      // 不开镜时不显示准星（开镜看镜里的十字线）
        // 瞄准镜：右键（keys.aim）开 / 关。开枪后拉栓时自动退出，拉完自动回到镜里；换弹、切枪、死了就关掉
        scope: {
          zoom: 4,             // 放大倍数（视野角度按这个缩小）
          spread: 0.0006,      // 开镜后的基础散布（还会加上移动、空中的散布）
          sensitivity: 1,      // 开镜时鼠标灵敏度再乘这个（已经按放大倍数自动降低了）
          time: 0.12,          // 开镜过渡用时（秒）；过渡完才是开镜的散布
          moveSlow: 0.55,      // 开镜时移动速度乘这个
        },
        boltRack: [0.15, 0.35, 0.55, 0.75],   // 拉栓动作在 fireInterval 里的进度：开始拉 / 拉到底 / 开始推回 / 推到位
      },
    },
    pistol: {
      // 默认手枪（#106）：负责人买的模型（Tripo 生成，黑钢枪身 + 雕花木握把），assets-src/models/gun/pistol/build.py 加工。key 是存档名，不改
      beretta: { name: '手枪', model: 'assets/models/gun/pistol.glb', sound: 'pistol' },
      sg: { name: 'SG 手枪', model: 'assets/models/gun/sg.glb', sound: 'pistol' }, // assets-src/models/gun/sg/build.py 加工
    },
    npc: {
      ukrainian: { name: '乌克兰士兵', model: 'assets/models/human/ukrainian-soldier.glb' },
      soldier: { name: '特种兵', model: 'assets/models/human/init_soldier.glb' },
      // 下面三个是 Tripo 生成、Tripo 自动绑骨（Mixamo 骨架）的，assets-src/models/human/<名字>/build.sh 加工（#222）
      field: { name: '野战兵', model: 'assets/models/human/field-soldier.glb' },
      tactical: { name: '重装兵', model: 'assets/models/human/tactical-soldier.glb' },
      future: { name: '未来战士', model: 'assets/models/human/future-soldier.glb' },
    },
  },

  // NPC 外观
  character: {
    // NPC 形象从 loadout.npc 里每次出生随机挑（#90），只挑已经下载好的；都加载失败时退回方块小人
    walkAnimSpeed: 1.7,    // 走路动画本来的前进速度（m/s）。加载模型时会自动量，这里只是量不出来时的备用值
    runAnimSpeed: 4.4,
    walkRunBlend: [2.2, 3.6],  // 速度在这个区间内从走路动画过渡到跑步动画
    maxTwist: 55,          // 上半身最多能相对腿扭多少度：横移时腿斜着跨、枪照样指着你
    showHitboxes: false,   // 调试用：显示头/身/腿的判定盒
  },

  // 脚步声（#216，bots.js 的 updateSteps）：玩家听得到所有人的，NPC 听得到敌人的。蹲着走、玩家按住 Shift 慢走（#277）没有声音
  footstep: {
    minSpeed: 1,           // 慢过这个速度（米/秒）不响
    stride: [0.8, 0.2],    // 一步多长（米）= 前一个 + 后一个 × 速度
    speed: [2, 7.5],       // 速度在这个范围里，下面的传播距离从小到大
    radius: [8, 20],       // 传多远（米）：NPC 慢走约 9，玩家走路约 15，奔跑 20
    volume: 0.9,           // 别人的脚步（再按距离衰减）
    ownVolume: 0.22,       // 自己的脚步
    botInterval: 0.8,      // NPC 听到脚步后至少隔几秒才重新判断方位
    errorMul: 2,           // NPC 听脚步的方位误差 = 听枪声的误差（hearError）× 这个
  },

  audio: {
    volume: 0.5,           // 默认音量 0 ~ 1（玩家在设置里改过的存在浏览器里，优先于这里）

    // 录音音效（#45）：Sonniss #GameAudioGDC 合集里专业音效公司的成品（#264），点开始后后台下载，下完之前用合成声顶着。
    // 命中、击杀、购买这类提示音、烟雾嘶声仍是合成的（js/audio.js）。
    // 文件由 assets-src/sound/build.py 从原始录音剪出来，只剪切、去次声、压尖峰、归一化，不叠合成层（v0.97 的合成层是杂音的来源，#264）。
    // 枪声起音后的响度在 build.py 里拉齐了，谁更响在下面 gain / soundGain 里调。名字带 -1 / -2… 的是同一种声音的几个版本，每次随机挑一个。
    samples: {
      dir: 'assets/sound/',
      files: ['ak-1', 'ak-2', 'ak-far', 'm4-1', 'm4-2', 'm4-far', 'pistol-1', 'pistol-2', 'pistol-far', 'sniper-1', 'sniper-2',
        'mag-out', 'mag-in', 'rack-back', 'rack-forward', 'frag', 'frag-2', 'frag-far', 'flash',
        'impact-1', 'impact-2', 'impact-metal', 'whiz-1', 'whiz-2', 'casing-1', 'casing-2', 'fall-1', 'fall-2',
        'hit-1', 'hit-2', 'hit-3', 'hit-4', 'pain-1', 'pain-2', 'pain-3', 'pain-4', 'death-hit', 'death-cry-1', 'death-cry-2',
        'step-1', 'step-2', 'step-3', 'step-4'],
      gain: {
        shot: 0.9,         // 自己开枪（每把枪两发随机挑），再乘下面 soundGain 里这把枪的倍数
        botShot: 1.0,      // NPC 开枪（50 米外的录音），再按距离衰减：× 1 / (1 + 距离 / botRolloff)
        reload: 0.5,       // 换弹的四个动作、狙击拉栓
        explosion: 1.8,    // 手雷，按距离衰减：× 1 / (1 + 距离 / 10)。手雷要有震撼感，比枪声响（#260）
        explosionFar: 1.8, // 手雷在 fragFar 外时叠的远爆回声层，同样按距离衰减（#272）
        flash: 1.2,        // 闪光弹，按距离衰减：× 1 / (1 + 距离 / 12)
        impact: 0.45,      // 子弹打中墙、地面、道具（#264）：自己打的和 NPC 打在你附近的，按距离衰减：× 1 / (1 + 距离 / 6)
        whiz: 0.7,         // NPC 的子弹从你耳边擦过（#264），越近越响
        hit: 0.75,         // 中弹没死：肉体被击中的声音 hit-N（按 hurtTiers 分四档，#266）
        pain: 0.6,         // 中弹没死：痛苦的人声 pain-N，档越高越痛苦（#266）
        deathHit: 0.9,     // 被击毙：更重的击中声（#266）
        deathCry: 0.75,    // 被击毙：惨叫（两种随机，#266），再过 fallDelay 秒倒地
        npcHurt: 1.0,      // NPC 中弹 / 被击毙的声音再乘这个，并按距离衰减：× 1 / (1 + 距离 / 8)，远了也更闷（#266）
        casing: 0.25,      // 弹壳落地（#264）
        fall: 0.8,         // 有人阵亡倒地（#264），按距离衰减：× 1 / (1 + 距离 / 8)
        step: 1.6,         // 脚步录音（#264）：再乘 footstep.volume / ownVolume 和距离衰减
      },
      // 每把枪自己开枪的音量倍数（按 loadout 里的 sound 前缀），没写的是 1。狙击是"重炮"，比步枪响（#260）
      soundGain: { ak: 1, m4: 1, pistol: 0.9, sniper: 1.3 },
      fragFar: 25,         // 手雷离你超过这么远（米）在爆炸声上再叠一层远处的爆炸录音（滚雷一样的回声，#264）。只叠不换：远爆录音几乎全是低频，小扬声器放不出来（#272）
      impactHear: 14,      // NPC 的子弹打在离你多近（米）的墙上 / 地上听得到（#264）
      whizRadius: 1.6,     // NPC 的子弹离你的头多近（米）算擦过耳边，响一声"咻"（#264）；打中你不响
      casingDelay: [0.35, 0.55],   // 开枪后多久听到弹壳落地（秒，随机）；狙击是拉栓退壳时（#264）
      fallDelay: 0.45,     // 阵亡后多久听到倒地（秒，布娃娃落地大概这么久）
      // 中弹声分档（#266）：一次掉血占满血的比例，< 25% 第 1 档（轻伤），25% ~ 50% 第 2 档，50% ~ 75% 第 3 档，≥ 75% 第 4 档（重伤）
      hurtTiers: [0.25, 0.5, 0.75],
      hurtWindow: 0.2,     // 第一发中弹后这么多秒内的伤害加在一起，只放一次（连发扫到 3 发每发 10%，算一次 30%）；声音因此晚这么久（#266）
      hurtHear: 40,        // NPC 中弹 / 被击毙离你超过这么远（米）听不到（#266）
      botRolloff: 8,       // NPC 枪声的距离衰减（米），越小远处越轻
      pitchJitter: 0.04,   // 每发音高随机抖动 ±4%，连发不机械
      muffle: [16000, 1500, 50],  // 远处变闷：低通截止频率从 0 米的 16000Hz 降到 50 米的 1500Hz（中间按指数过渡）
    },
    // 总输出的限幅器（DynamicsCompressor，#260）：枪声、爆炸调响以后几个声音叠在一起会削顶爆音，超过 threshold（dB）的部分按 ratio 压下去
    // softClip [knee, ceiling]：限幅器后面的软削波，knee 以下原样通过，以上平滑压到 ceiling 以内（压缩器起效前的那一下）
    limiter: { threshold: -4, knee: 2, ratio: 20, attack: 0.002, release: 0.15, softClip: [0.8, 0.98] },
  },

  // 界面和设置页
  ui: {
    crosshairColors: ['#33ff66', '#ffffff', '#ffd23f', '#3fe0ff', '#ff4b3a'],  // 设置里可选的准星颜色，第一个是默认
    sensitivityRange: [0.2, 3],   // 鼠标灵敏度倍率的范围（乘 view.mouseSensitivity）
    fovRange: [60, 100],          // 视野角度的范围（度）
    mapPreview: 'assets/ui/maps/', // 地图预览图目录，文件名 <地图名>.webp（用游戏截图生成，见 docs/ui.md）
    menuCamera: { pos: [16, 6, -22], lookAt: [-2, 1, 4] },  // 首页背景的镜头位置和朝向
  },

  // 默认按键。值是 KeyboardEvent.code（KeyW、ShiftLeft、Space…）或 Mouse0 ~ Mouse4。
  // 玩家在设置里改过的按键会存到浏览器 localStorage，优先级高于这里。
  // 开发者模式（js/devlog.js）：录真机上的帧数据和画面，上传给开发分析。要服务器校验密码才能打开
  dev: {
    api: '/api/dev',       // 开发接口的路径前缀（线上由 fps-game 的 Caddy 转给 fps-api 容器，本地由 start.sh 的服务处理）
    seconds: 60,           // 内存里保留最近多少秒的帧数据（环形缓冲，满了覆盖最旧的）
    maxFps: 250,           // 按这个帧率预留缓冲区：seconds × maxFps 帧。帧率更高时保留的秒数会短一些
    maxEvents: 4000,       // 事件（开火、换弹、切枪、标记…）最多保留多少条
    markerKey: 'F8',       // 打标记的键：玩的时候觉得"刚才那下不对"就按一下
    panelKey: 'Equal',     // 打开开发者面板的快捷键：Mac 上 ⇧⌘ + 这个键，Windows 上 Ctrl+Shift + 这个键（Equal 就是 = 键）
    hudInterval: 0.25,     // 战斗浮层多久刷新一次（秒）。每帧刷新会拖慢页面
    hitchFactor: 2,        // 帧间隔超过中位数的几倍算一次卡顿
    video: {
      width: 960,          // 录画面的分辨率（宽；高按屏幕比例），不需要高清，够看清动作就行
      fps: 30,             // 录画面的帧率
      bitrate: 1500000,    // 码率（bit/s）：1.5 Mbps，5 秒一片约 1 MB
      segment: 5,          // 每片多少秒：每片都是一个能单独播放的 webm
      keep: 6,             // 内存里保留最近几片（6 × 5 = 30 秒）
    },
  },

  keys: {
    forward:    ['KeyW'],
    back:       ['KeyS'],
    left:       ['KeyA'],
    right:      ['KeyD'],
    jump:       ['Space'],
    crouch:     ['ControlLeft', 'ControlRight'],   // 和 CS / Valorant 一样 Ctrl 蹲。蹲着按 W 就是 Ctrl+W：全屏时 Keyboard Lock 接管，不会关标签页（#277）
    walk:       ['ShiftLeft', 'ShiftRight'],       // 按住慢走（静步）：慢、没有脚步声（#277）
    sprint:     ['CapsLock'],
    fire:       ['Mouse0'],
    aim:        ['Mouse2'],     // 开镜（只有带瞄准镜的枪：狙击枪）
    reload:     ['KeyR'],
    slotRifle:  ['Digit1'],
    slotPistol: ['Digit2'],
    slotFrag:   ['Digit3'],
    slotFlash:  ['Digit4'],
    slotSmoke:  ['Digit5'],
    lastWeapon: ['KeyQ'],       // 切回上一把武器（滚轮也能切枪）
    buy:        ['KeyB'],       // 在出生点打开经典购买菜单（数字键先选分类再选商品，也能鼠标点）
    quickBuy:   ['KeyF'],       // 在出生点打开快捷套餐菜单（按数字键或点一下买一整套）
    resetStats: ['KeyT'],
    scoreboard: ['Tab'],        // 按住显示左上角战绩（击杀、命中率…），平时隐藏，不打扰沉浸（#118）
  },
};
