// ============================================================
// 场景构建器：把地图数据（maps/*.json）变成 3D 场景
//
// 这里只放“怎么造”：每种物体的造型、材质，以及天空、光照这些所有地图共用的环境。
// “放在哪”全部在地图文件里，改布局不用改代码。格式说明见 docs/maps.md。
//
// 坐标约定：x 左右，z 前后（-z 为北），y 向上。
//
// 每个会挡人的物体同时登记为：
//   colliders  —— 碰撞盒（AABB），玩家和 NPC 不能穿过
//   shootables —— 子弹射线、NPC 视线可以打中/被挡住的物体
// 纯装饰的东西（水洼、碎石、远景）只进 shootables 或者什么都不进。
// ============================================================
Game.World = (function () {
  const T = Game.Textures;

  // 集装箱尺寸（米）
  const C_L = 6, C_H = 2.6, C_W = 2.44;

  // 加载地图文件。名字对应 maps/<名字>.json，由 config.js 的 map 指定
  // loadMapData 只读地图文件（几 KB，首页显示地图名要用）；loadMap 再把地图素材和开局天气一起下载好（点进入战斗时，#85）
  const mapData = {};
  // 本地地图（#115）：开发者模式里载入的 JSON（Blender 地图工具导出的），设了就代替 maps/<名字>.json，素材仍按它的 id 找
  let localMap = null;
  function setLocalMap(map) {
    if (map) checkFormat(map);
    localMap = map;
  }
  function checkFormat(map) {
    if (map.format !== 2 || !map.layout || !map.entities) throw new Error('地图格式不对：要 format 2（有 layout 和 entities），见 docs/maps.md');
  }
  function loadMapData(name) {
    if (localMap) return Promise.resolve(localMap);
    if (!mapData[name]) {
      const path = `maps/${name}.json`;
      mapData[name] = Game.Assets.ensure(path).then(() => fetch(Game.Assets.url(path))).then((res) => {
        if (!res.ok) throw new Error(`地图 ${name} 加载失败（HTTP ${res.status}）`);
        return res.json();
      }).then((map) => { checkFormat(map); return map; });
      mapData[name].catch(() => { delete mapData[name]; });
    }
    return mapData[name];
  }

  async function loadMap(name) {
    const map = await loadMapData(name);
    // 开局要用的天气素材和地图素材一起下载（其他天气第一次切过去时再下载）
    await Promise.all([loadAssets(map.id || name, map), loadWeather(currentWeatherKey()).catch(() => {})]);
    return map;
  }

  // 开局天气要用的素材目录（main.js 点进入战斗时一起预下载，算进进度条）
  function weatherDirs(key = currentWeatherKey()) {
    const p = presetOf(key);
    return [p.sky, p.env === 'sky' ? null : p.env].filter(Boolean).map((d) => `assets/weather/${d}/`);
  }

  // ---------- 天气素材（#77） ----------
  // 预设在 config.js 的 weather.presets；sky / env 是 assets/weather/ 下的目录名。
  // 按目录缓存下载结果（Promise），同一份素材只下一次；下载失败的那一项是 null，退回程序画的天空 / 地图自己的环境光
  const weatherCache = {};
  const presetOf = (key) => Game.Config.weather.presets[key] || Game.Config.weather.presets[Game.Config.weather.default];
  const currentWeatherKey = () => (Game.Settings ? Game.Settings.get('weather') : Game.Config.weather.default);

  function loadWeather(key) {
    const p = presetOf(key);
    const job = (kind, dir, load) => {
      if (!dir) return Promise.resolve(null);
      const id = `${kind}:${dir}`;
      if (!weatherCache[id]) {
        const d = `assets/weather/${dir}/`;
        weatherCache[id] = Game.Assets.prefetch(Game.Assets.under(d)).then(() => load(d)).catch((err) => {
          console.warn(`天气素材加载失败（${id}），退回默认：`, err);
          return null;
        });
      }
      return weatherCache[id];
    };
    return Promise.all([
      job('sky', p.sky, (d) => new THREE.TextureLoader().loadAsync(d + 'sky.webp').then((t) => {
        t.encoding = THREE.sRGBEncoding;
        // 同一张图再当环境光用（env: 'sky'）：反射里看到的就是头顶这片天，水洼不会映出天空里没有的亮光
        const env = t.clone();
        env.mapping = THREE.EquirectangularReflectionMapping;
        t.userData.env = env;
        return t;
      })),
      job('env', p.env === 'sky' ? null : p.env, (d) => new THREE.RGBELoader().loadAsync(d + 'env.hdr').then((t) => {
        t.mapping = THREE.EquirectangularReflectionMapping;
        return t;
      })),
    ]).then(([sky, env]) => ({ sky, env }));
  }

  // ---------- 真实材质（#50） ----------
  // 地图文件的 surfaces 列出这张图用哪些 PBR 材质，值是一张贴图在现实中覆盖多少米；
  // 贴图在 assets/maps/<地图>/textures/<名字>_{diff,nor,rough}.webp（颜色、法线、粗糙度），
  // environment 是环境光 HDRI（只给材质照明和反射，不当天空显示）。
  // 开局前全部下载好，build 时直接用；下载失败就退回 textures.js 画的贴图，游戏照常能玩。
  const loaded = { surfaces: {}, env: null, models: {}, containerDiff: {} };

  // 平铺的底（#301）：大平面的道具（水泥台、楼梯）不烘整面的大图，给它的材质加一段着色，
  // 颜色和凹凸用地面那套可平铺的材质（surf = loaded.surfaces 里的一种），按世界坐标从 x / y / z 三个方向各贴一次、
  // 按面朝向混合（triplanar），所以和模型怎么展 UV 无关，清晰度也和面有多大无关。
  // 模型自己只带顶点色（做旧：墙根返潮、踩暗、积灰、AO，three.js 自动乘上去）和贴片。参数在 Config.graphics.tiled。
  function addTiled(mat, surf, tile, tint, offset) {
    if (mat.userData.tiled) return;
    mat.userData.tiled = true;
    const T = Game.Config.graphics.tiled;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.tiledMap = { value: surf.diff };
      sh.uniforms.tiledNor = { value: surf.nor };
      sh.uniforms.tiledTint = { value: new THREE.Color(tint) };
      sh.uniforms.tiledParams = { value: new THREE.Vector2(1 / tile, T.normal) };
      sh.uniforms.tiledOffset = { value: new THREE.Vector3(...(offset || [0, 0, 0])) };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTiledPos;\nvarying vec3 vTiledNrm;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          {
            mat4 tm = modelMatrix;
            #ifdef USE_INSTANCING
              tm = modelMatrix * instanceMatrix;
            #endif
            vTiledPos = (tm * vec4(transformed, 1.0)).xyz;
            vTiledNrm = mat3(tm) * objectNormal;
          }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D tiledMap;
          uniform sampler2D tiledNor;
          uniform vec3 tiledTint;
          uniform vec2 tiledParams;    // 1 / 铺多少米, 凹凸强度
          uniform vec3 tiledOffset;    // 贴图挪多少米（砖缝要对上墙头缺砖的台阶）
          #if __VERSION__ >= 300
            #define TILED_SAMPLE(t, uv, dx, dy) textureGrad(t, uv, dx, dy)
          #else
            #define TILED_SAMPLE(t, uv, dx, dy) texture2D(t, uv)
          #endif
          varying vec3 vTiledPos;
          varying vec3 vTiledNrm;`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 tP = (vTiledPos + tiledOffset) * tiledParams.x;
          vec3 tW = pow(abs(normalize(vTiledNrm)), vec3(6.0));
          // 平的面几乎只有一个方向有分量：不到 2% 的方向不采样（墙面、台面每个像素从 6 次采样降到 2 次，#301）。
          // 分支里采样要自己给贴图坐标的变化率（分支外面先算好），不然分支边界上选错清晰度、出一条线
          tW *= step(vec3(0.02), tW);
          tW /= tW.x + tW.y + tW.z;
          vec3 tDx = dFdx(tP), tDy = dFdy(tP);
          vec3 tCol = vec3(0.0);
          if (tW.x > 0.0) tCol += tW.x * TILED_SAMPLE(tiledMap, tP.zy, tDx.zy, tDy.zy).rgb;
          if (tW.y > 0.0) tCol += tW.y * TILED_SAMPLE(tiledMap, tP.xz, tDx.xz, tDy.xz).rgb;
          if (tW.z > 0.0) tCol += tW.z * TILED_SAMPLE(tiledMap, tP.xy, tDx.xy, tDy.xy).rgb;
          diffuseColor.rgb *= tiledTint * tCol;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {
            // 三个方向的切线空间法线各自摆回世界坐标的偏移量（u、v 对着哪两根世界轴就偏到哪两根上），再转到视图空间加在法线上
            vec3 tN = vec3(0.0);
            if (tW.x > 0.0) { vec2 t = TILED_SAMPLE(tiledNor, tP.zy, tDx.zy, tDy.zy).xy * 2.0 - 1.0; tN += tW.x * vec3(0.0, t.y, t.x); }
            if (tW.y > 0.0) { vec2 t = TILED_SAMPLE(tiledNor, tP.xz, tDx.xz, tDy.xz).xy * 2.0 - 1.0; tN += tW.y * vec3(t.x, 0.0, t.y); }
            if (tW.z > 0.0) { vec2 t = TILED_SAMPLE(tiledNor, tP.xy, tDx.xy, tDy.xy).xy * 2.0 - 1.0; tN += tW.z * vec3(t.x, t.y, 0.0); }
            normal = normalize(normal + (viewMatrix * vec4(tN, 0.0)).xyz * tiledParams.y);
          }`);
    };
    mat.customProgramCacheKey = () => 'tiled';
    mat.needsUpdate = true;
  }

  // 污渍贴片（#301）：glb 里点了名的材质换成"和底下相乘"的材质。贴图是白底的污渍（白 = 不变），
  // 所以看不出面片的矩形边，底下水泥的纹理也透得出来；不受光照（底下已经算过了），不投影子、不写深度。
  // 相乘是在已经做完色调映射的画面上乘的，所以这个材质自己不做色调映射，也不吃雾（地图小，雾在这个距离上几乎没有）
  function stainMaterial(mat) {
    const m = new THREE.MeshBasicMaterial({
      name: mat.name, map: mat.map, blending: THREE.MultiplyBlending, transparent: true, depthWrite: false,
      toneMapped: false, fog: false,
    });
    m.userData.stain = true;
    return m;
  }

  // ---------- 贴片怎么画（#358）----------
  // 模型表面上的东西分三层：1 模型面（写深度）；2 静态贴片（污渍、字和喷漆、破损和静态弹坑）；3 开枪打出来的弹孔。
  // 贴片是浮在模型面外一两毫米的面片。它只和模型面比一次深度（没被别的东西挡住才画，带一个固定的深度偏移），自己**不写深度**；
  // 贴片和贴片谁盖住谁，靠画的先后（renderOrder，Config.graphics.decals.order），后画的盖住先画的，和离墙几毫米无关。
  // 以前贴片之间也靠离墙远近分前后（#313、#355）：两层只隔一两毫米，三十米外深度缓冲的一格就有一两毫米，分不清就一片一片地闪。
  // 顺序都是负数：贴片排在烟、血雾、枪口火光这些半透明的东西（renderOrder 0 起）前面画，不会透过烟显出来。
  // 同一个物体里互相叠着的贴片（平台的弹坑打在漆带上）一次画完、先后看三角面的顺序：按建模时离墙的远近排好（sortDecalTris），远的后画。
  function decalLayer(o, layer, D) {
    const m = o.material;
    m.userData.decal = layer;
    m.transparent = true;            // 进"半透明"那一批，才能按 renderOrder 排在污渍后面；按透明度裁的（MASK）照样裁
    m.depthWrite = false;
    m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = D.offset;
    o.renderOrder = D.order[layer];
    sortDecalTris(o.geometry);
  }

  // 贴片的三角面按"朝向相同的，离得远的排后面"重排：同一次绘制里后面的三角面盖住前面的
  function sortDecalTris(geo) {
    if (geo.userData.decalSorted || !geo.index) return;
    geo.userData.decalSorted = true;
    const pos = geo.attributes.position, idx = geo.index, n = idx.count / 3;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3();
    const tris = [];
    for (let t = 0; t < n; t++) {
      const i = [idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2)];
      a.fromBufferAttribute(pos, i[0]); b.fromBufferAttribute(pos, i[1]); c.fromBufferAttribute(pos, i[2]);
      nn.subVectors(b, a).cross(c.sub(a)).normalize();
      // 朝向取整到 0.1，同一面墙上的贴片分到一组；组内按沿法线的位置排
      const key = Math.round(nn.x * 10) * 441 + Math.round(nn.y * 10) * 21 + Math.round(nn.z * 10);
      tris.push({ i, key, d: a.dot(nn) });
    }
    tris.sort((p, q) => p.key - q.key || p.d - q.d);
    tris.forEach((t, k) => { idx.setX(k * 3, t.i[0]); idx.setX(k * 3 + 1, t.i[1]); idx.setX(k * 3 + 2, t.i[2]); });
    idx.needsUpdate = true;
  }

  // 一个材质里混着实物和贴片的（卡车的 truck_glass：嵌在窗框里的玻璃、大灯是实物，车身上的弹孔贴片也在这张图集上）：
  // 按 UV 落在图集的哪一块把贴片的三角面拆出来，成为同一个位置上的另一个物体、另一个材质（rule.to），再当贴片画。
  // 实物不能当贴片：贴片带着往镜头方向的深度偏移，嵌在窗框里的玻璃会从窗框边上露出来
  function splitDecal(o, rule, D) {
    const geo = o.geometry, idx = geo.index, uv = geo.attributes.uv;
    if (!idx || !uv) return;
    const [u0, v0, u1, v1] = rule.uv, e = 1e-3, keep = [], out = [];
    for (let t = 0; t < idx.count; t += 3) {
      const i = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      const inside = i.every((k) => uv.getX(k) >= u0 - e && uv.getX(k) <= u1 + e && uv.getY(k) >= v0 - e && uv.getY(k) <= v1 + e);
      (inside ? out : keep).push(...i);
    }
    if (!out.length) return;
    const part = geo.clone(); part.setIndex(out);
    geo.setIndex(keep);
    const mesh = new THREE.Mesh(part, o.material.clone());
    mesh.name = mesh.material.name = rule.to;
    mesh.position.copy(o.position); mesh.quaternion.copy(o.quaternion); mesh.scale.copy(o.scale);
    o.parent.add(mesh);
    decalLayer(mesh, D.materials[rule.to], D);
  }

  // 文字贴片（#301）：集装箱的箱号、卡车门上的白字原来烘在整个道具的大图里，一个字只有三十来个像素高，近看是锯齿。
  // 现在是贴在表面外 2.5 毫米的面片，用单独一张高清的字图。图只管透明度（哪里有漆），漆的颜色是材质的颜色（Config.graphics.labelMaterials）：
  // 压缩成 WebP 以后全透明的地方颜色是黑的，照着图的颜色画，字的边上会有一圈黑。不投影子。
  // 卡车门上的弹孔贴片要压在字上面（字被打穿了）：字在"漆"那一层，弹孔贴片在"破损"那一层，后画（decalLayer，#358）。
  function labelMaterial(mat, color) {
    if (mat.userData.label) return;
    mat.userData.label = true;
    mat.color.set(color).convertSRGBToLinear();
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n  diffuseColor.a *= texture2D( map, vUv ).a;\n#endif');
    };
    mat.customProgramCacheKey = () => 'label';
    mat.needsUpdate = true;
  }

  // 道具模型（#50）：地图文件的 models 列出 物体类型 → glb（相对 assets/maps/<地图>/），
  // 有模型的类型用模型显示，碰撞和子弹仍按原来的方块（看不见的碰撞盒），所以换模型不影响走位、NPC 和地图检查。
  // 没下载成功就退回方块，游戏照常能玩。
  function loadGLB(path) {
    return new Promise((resolve, reject) => {
      new THREE.GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(path, (g) => resolve(g.scene), undefined, reject);
    });
  }

  // 一张地图用到的素材目录（#340）：自己的 assets/maps/<id>/，加上它另外借的。
  // 借别人整套素材的地图（哨所的 id 是 yard）自己多出来的东西放 assets/maps/<另一个名字>/，免得被借的那张图也跟着多下载：
  // surfaces 里写成 { tile, dir: '<名字>' }，models 里写成 '../<名字>/props/xxx.glb'
  function assetDirs(map, name) {
    const dirs = new Set([`assets/maps/${map.id || name}/`]);
    for (const v of Object.values(map.surfaces || {})) if (v && v.dir) dirs.add(`assets/maps/${v.dir}/`);
    for (const f of Object.values(map.models || {})) { const m = /^\.\.\/([^/]+)\//.exec(f); if (m) dirs.add(`assets/maps/${m[1]}/`); }
    return [...dirs];
  }

  async function loadAssets(name, map) {
    const dir = `assets/maps/${name}/`;
    const at = (f) => (/^\.\.\//.test(f) ? 'assets/maps/' + f.slice(3) : dir + f);   // '../outpost/…' → assets/maps/outpost/…
    await Game.Assets.prefetch(assetDirs(map, name).flatMap(Game.Assets.under));   // 整个地图目录先读进内存（本地缓存有就不下载，#85）
    const texLoader = new THREE.TextureLoader();
    const tex = (file, srgb) => texLoader.loadAsync(file).then((t) => {
      if (srgb) t.encoding = THREE.sRGBEncoding;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      return t;
    });
    const jobs = Object.entries(map.surfaces || {}).map(async ([key, v]) => {
      const tile = v && v.tile !== undefined ? v.tile : v;
      const d = v && v.dir ? `assets/maps/${v.dir}/` : dir;
      const [diff, nor, rough] = await Promise.all([
        tex(`${d}textures/${key}_diff.webp`, true), tex(`${d}textures/${key}_nor.webp`), tex(`${d}textures/${key}_rough.webp`),
      ]);
      loaded.surfaces[key] = { diff, nor, rough, tile };
    });
    for (const [type, file] of Object.entries(map.models || {})) {
      jobs.push(loadGLB(at(file)).then((m) => { loaded.models[type] = m; }));
    }
    // 集装箱每种颜色一张颜色贴图（几何、法线、粗糙度共用），文件名 container_<颜色>_diff.webp，和 glb 放一起
    if (map.models && map.models.container) {
      const base = dir + map.models.container.replace(/[^/]*$/, '');
      const colors = new Set(map.layout.objects.filter((o) => o.type === 'container').map((o) => o.color.slice(1).toLowerCase()));
      for (const c of colors) {
        jobs.push(texLoader.loadAsync(`${base}container_${c}_diff.webp`).then((t) => {
          t.encoding = THREE.sRGBEncoding;
          t.flipY = false;          // 和 glb 里的贴图一样（glTF 的 UV 原点在左上）
          t.anisotropy = 8;
          loaded.containerDiff[c] = t;
        }));
      }
    }
    if (map.environment) {
      jobs.push(new THREE.RGBELoader().loadAsync(dir + map.environment).then((t) => {
        t.mapping = THREE.EquirectangularReflectionMapping;   // 渲染器会自动转成 PMREM
        loaded.env = t;
      }));
    }
    for (const r of await Promise.allSettled(jobs)) {
      if (r.status === 'rejected') console.warn('地图材质加载失败，退回程序生成的贴图：', r.reason);
    }
    // 道具模型的材质（#301）：贴图的各向异性过滤调高（GLTFLoader 默认是 1，斜着看的面会糊）；
    // 配置里点了名的材质换成平铺的底（addTiled）或污渍贴片（stainMaterial）；手喷字这类半透明贴片排在污渍后面画
    const G = Game.Config.graphics, T = G.tiled, D = G.decals;
    for (const m of Object.values(loaded.models)) {
      const splits = [];
      m.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const mat = o.material;
        for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) t.anisotropy = G.propAnisotropy;
        const key = T.materials[mat.name];
        if (key && loaded.surfaces[key]) addTiled(mat, loaded.surfaces[key], T.tile[key] || 1, T.tint[mat.name] || T.tint[key] || 0xffffff, (T.offset || {})[key]);
        if (G.labelMaterials[mat.name] !== undefined) labelMaterial(mat, G.labelMaterials[mat.name]);
        if (G.stainMaterials.includes(mat.name)) o.material = stainMaterial(mat);
        const layer = D.materials[o.material.name];
        if (layer) decalLayer(o, layer, D);
        else if (mat.transparent) o.renderOrder = 2;
        if (D.split[mat.name]) splits.push(o);
      });
      for (const o of splits) splitDecal(o, D.split[o.material.name], D);
    }
  }

  // 按真实尺寸铺贴图：UV 乘上"这个面有多少米 / 一张贴图覆盖多少米"，
  // 这样同一种材质在大小不同的物体上纹理一样大；再随机错开一点，相邻的墩子不会长得一模一样。
  // BoxGeometry 六个面依次是 +x, -x, +y, -y, +z, -z，每个面 4 个顶点
  function tileUV(geo, w, h, d, tile) {
    const uv = geo.attributes.uv;
    const spans = geo.type === 'BoxGeometry'
      ? [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
      : [[w, h]];
    const per = uv.count / spans.length;
    const ou = Math.random(), ov = Math.random();
    for (let i = 0; i < uv.count; i++) {
      const [su, sv] = spans[Math.floor(i / per)];
      uv.setXY(i, uv.getX(i) * su / tile + ou, uv.getY(i) * sv / tile + ov);
    }
    uv.needsUpdate = true;
  }

  function build(scene, map) {
    const L = map.layout;
    const colliders = [];
    const ladders = [];   // 爬梯子的判定（#144）：{ x, z 梯子中线在箱壁上的点, y0 底, top 顶, nx, nz 离开箱壁的方向, tx, tz 沿梯子横向 }
    const shootables = [];
    const animated = [];   // 每帧需要更新的东西（尘埃、云）

    // ---------- 工具 ----------
    // pen：子弹穿透时算哪一类（#102，config.penetration.materials）；不写就按材质猜（penOf），猜不出是 solid
    function register(mesh, { collide = true, shoot = true, pen = null } = {}) {
      mesh.updateMatrixWorld();
      if (collide) colliders.push(new THREE.Box3().setFromObject(mesh));
      if (shoot) {
        const p = pen || penOf(mesh.material);
        if (p) mesh.userData.pen = p;
        shootables.push(mesh);
      }
      return mesh;
    }

    // 材质 → 穿透类别（#102）：木头、油桶漆打得穿，其余（水泥、沙袋、铁皮…）按 solid；镂空的网 ballistics.js 自己认
    function penOf(m) {
      for (const [name, mat] of Object.entries(mats)) if (mat === m) return penOfName(name);
      return null;
    }
    function penOfName(name) {
      if (name === 'wood') return 'wood';
      if (/^barrel/.test(name || '')) return 'barrel';
      return null;
    }

    // y 指物体底部高度
    function addBox(w, h, d, x, y, z, material, opts) {
      const geo = new THREE.BoxGeometry(w, h, d);
      if (material.userData && material.userData.tile) tileUV(geo, w, h, d, material.userData.tile);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(x, y + h / 2, z);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      return register(mesh, opts);
    }

    // 只有碰撞、看不见的盒子（比如铁丝网上方的空气墙）
    function addBlocker(w, h, d, x, y, z) {
      colliders.push(new THREE.Box3(
        new THREE.Vector3(x - w / 2, y, z - d / 2),
        new THREE.Vector3(x + w / 2, y + h, z + d / 2)
      ));
    }

    function addCylinder(r, h, x, y, z, material, opts) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 18), material);
      mesh.position.set(x, y + h / 2, z);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      return register(mesh, opts);
    }

    // ---------- 材质 ----------
    const std = (map, extra = {}) => new THREE.MeshStandardMaterial({ map, roughness: 0.9, ...extra });

    // 有 PBR 贴图就用（颜色 + 法线 + 粗糙度，按真实尺寸铺），没有就用 fallback（Canvas 画的）
    const pbr = (key, fallback, extra = {}) => {
      const s = loaded.surfaces[key];
      if (!s) return fallback;
      const m = new THREE.MeshStandardMaterial({ map: s.diff, normalMap: s.nor, roughnessMap: s.rough, roughness: 1, ...extra });
      m.userData.tile = s.tile;
      return m;
    };

    const mats = {
      asphalt: pbr('asphalt', std(T.asphalt(9))),
      dirt: pbr('dirt', std(T.dirt(60))),
      // 水泥贴图本身偏白，太阳下发亮，乘一个颜色压暗；concreteDark 是同一张贴图再暗一档
      concrete: pbr('concrete', std(T.concrete(1)), { color: 0xa39f99 }),
      concreteDark: pbr('concrete', std(T.concrete(1, '#7d7b76')), { color: 0x7a7772 }),
      sandbag: std(T.sandbag()),
      wood: std(T.wood()),
      metal: std(T.metal(), { roughness: 0.6, metalness: 0.4 }),
      metalDark: std(T.metal('#3a3d41'), { roughness: 0.55, metalness: 0.5 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.95 }),
      barrelRed: std(T.barrel('#8a2f24'), { roughness: 0.6, metalness: 0.3 }),
      barrelBlue: std(T.barrel('#2d4f7a'), { roughness: 0.6, metalness: 0.3 }),
      barrelGrey: std(T.barrel('#5f6366'), { roughness: 0.6, metalness: 0.3 }),
      fence: new THREE.MeshStandardMaterial({
        map: T.chainlink(), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.5,
      }),
      // 水洼：边缘用 alphaMap 渐隐；粗糙度和不透明度跟着天气（weather.puddle）
      puddle: new THREE.MeshStandardMaterial({
        color: 0x2a3440, roughness: 0.3, metalness: 0.3, transparent: true, opacity: 0.6,
        alphaMap: T.softDisc('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), depthWrite: false,
      }),
      stain: new THREE.MeshBasicMaterial({
        map: T.softDisc('rgba(10,8,6,0.75)', 'rgba(10,8,6,0)'), transparent: true, depthWrite: false,
      }),
    };

    // 灯柱的灯头：所有灯共用，亮度跟着天气（lampGlow）
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xfff2cc, emissiveIntensity: 0.6 });

    // 集装箱材质：按颜色缓存，每种颜色生成一次贴图
    const containerCache = {};
    function containerMats(color, label) {
      if (!containerCache[color]) {
        const { map, bump } = T.container(color, label);
        const side = new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 0.02, roughness: 0.7, metalness: 0.35 });
        const top = side.clone(); top.map = map.clone(); top.map.repeat.set(1, 0.4); top.map.needsUpdate = true;
        const door = new THREE.MeshStandardMaterial({ map: T.containerDoor(color), roughness: 0.7, metalness: 0.35 });
        containerCache[color] = { side, top, door };
      }
      return containerCache[color];
    }

    // 放一个道具模型：模型原点在底面中心，rotY 绕竖轴转（弧度）。模型只管显示，不进碰撞和子弹判定
    function placeModel(type, x, y, z, rotY, materialFor) {
      const obj = loaded.models[type].clone();
      obj.userData.prop = type;          // 测试用：找到场景里的道具模型
      obj.position.set(x, y, z);
      obj.rotation.y = rotY;
      obj.traverse((o) => {
        if (!o.isMesh) return;
        o.receiveShadow = !o.material.userData.stain;                    // 污渍（相乘）不接影子：底下的墙已经算过了（#301）
        o.castShadow = !o.material.userData.decal;                       // 贴片都不投影子（贴着墙，投了底下发黑，#358）
        if (materialFor) o.material = materialFor(o.material);
      });
      scene.add(obj);
      return obj;
    }

    // 卡车货斗里的货（#155）：从车尾和篷布的破洞能看到里面，不能是空的、透光的（负责人定的）。
    // 车尾看得最清楚的两排摆真的弹药箱和油桶模型（地图本来就加载了，不多下载），一个模型一批画完（InstancedMesh）；
    // 再往里看不清，放一块暗色的"货堆"挡住视线，篷布底下本来就暗。货不进碰撞和子弹判定（货斗的方块已经挡住了）。
    // 坐标是车的局部坐标（车头 -z）：地板 1.25，两侧栏板内面 ±1.20，前挡板内面 z = -0.99，后挡板内面 z = 3.44（#268 代码建的货斗，尺寸在 build.py 开头）。
    function truckCargo(x0, z0) {
      const F = 1.25, CH = 0.34;   // 地板高、弹药箱高
      const crates = [], drums = [];
      const stack = (x, z, n, y = F, rot = 0) => { for (let i = 0; i < n; i++) crates.push([x, y + i * CH, z, rot + (i % 2 ? Math.PI : 0) + ((i * 7) % 5 - 2) * 0.03]); };
      stack(-0.75, 3.17, 4);              // 车尾第一排：左边码到篷布底下
      stack(-0.12, 3.17, 3);
      drums.push([0.75, F, 3.05, 0.4]);   // 右边一个油桶，上面横一个箱子
      stack(0.75, 3.05, 1, F + 0.9, 0.25);
      stack(-0.75, 2.81, 2);              // 第二排
      drums.push([-0.1, F, 2.5, 1.3], [0.75, F, 2.42, 2.2]);
      instanced('ammoCrate', crates, x0, z0);
      instanced('drum', drums, x0, z0);
      const pile = new THREE.Mesh(new THREE.BoxGeometry(2.16, 1.43, 3.0), truckPileMat);
      pile.position.set(x0, F + 0.02 + 1.43 / 2, z0 + 0.575);   // z -0.925 ~ 2.075：前挡板到第二排货后面
      pile.receiveShadow = true;
      scene.add(pile);
    }
    const truckPileMat = new THREE.MeshStandardMaterial({ color: 0x0c0b09, roughness: 1, envMapIntensity: 0.15 });   // 环境光反射压低，不然发灰
    // 同一个模型摆很多份：每个网格一个 InstancedMesh。list 是 [x, 底部高度, z, rotY]（相对 (x0, z0)）
    function instanced(type, list, x0, z0) {
      const M = loaded.models[type];
      if (!M || !list.length) return;
      M.updateMatrixWorld(true);
      const place = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
      M.traverse((m) => {
        if (!m.isMesh) return;
        const im = new THREE.InstancedMesh(m.geometry, m.material, list.length);
        list.forEach(([x, y, z, r], i) => {
          place.compose(new THREE.Vector3(x0 + x, y, z0 + z), q.setFromAxisAngle(up, r), one);
          im.setMatrixAt(i, place.multiply(m.matrixWorld));   // 压缩过的 glb 靠节点的位移和缩放还原顶点，要乘上
        });
        im.castShadow = false;      // 货在篷布底下，影子本来就落不到外面，不用再画一遍（#238）
        im.receiveShadow = true;
        im.frustumCulled = false;   // r149 的 InstancedMesh 按单个网格的包围球剔除，会把摆远了的剔掉
        im.userData.prop = 'truckCargo';   // 不记成 ammoCrate / drum：测试按 prop 数地图里的弹药箱、油桶
        scene.add(im);
      });
    }
    // 油桶换漆色（#100）：模型只有一套锈绿色贴图，按 Config.props.drumPaint 每种颜色克隆一份材质，
    // shader 里按贴图的 绿 / 红 比值认出漆面（锈是偏红的），漆面换成目标颜色、亮度不变，锈斑保留原样。
    const drumMats = {};
    function drumMaterial(base, name) {
      const P = Game.Config.props, hex = P.drumPaint[name];
      if (hex === undefined) return base;
      if (drumMats[name]) return drumMats[name];
      const m = base.clone();
      const paint = new THREE.Color(hex);   // 十六进制按 sRGB 读，内部是线性颜色，和贴图解码后的一致
      m.onBeforeCompile = (sh) => {
        sh.uniforms.drumPaint = { value: paint };
        sh.uniforms.drumMask = { value: new THREE.Vector2(P.drumPaintMask[0], P.drumPaintMask[1]) };
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 drumPaint;\nuniform vec2 drumMask;')
          .replace('#include <map_fragment>', `#include <map_fragment>
            {
              vec3 c = diffuseColor.rgb;
              // 比值在 sRGB 下算（和调参时看贴图的数一致）
              vec3 s = pow(max(c, vec3(1e-4)), vec3(1.0 / 2.2));
              float isPaint = smoothstep(drumMask.x, drumMask.y, s.g / max(s.r, 1e-3));
              const vec3 W = vec3(0.2126, 0.7152, 0.0722);
              vec3 recolor = drumPaint * (dot(c, W) / max(dot(drumPaint, W), 1e-3));
              diffuseColor.rgb = mix(c, recolor, isPaint);
            }`);
      };
      m.customProgramCacheKey = () => 'drumPaint';
      return (drumMats[name] = m);
    }

    // 轮胎障碍物（#219、#224）：几种单个轮胎模型（平放、原点在底面中心）摆成一片，是"障碍物"不是掩体：
    // 几小堆（每堆层数随机、大的在下，总高不超过 maxH，跳得上去、挡不住蹲着的人）加几个平躺的，都在直径 2 × spread 的圆里、互不重叠。
    // 随机数用点位坐标做种子，同一点位每次、每个玩家都一样（联网时双方一致）。每堆一个挡人挡子弹的方块；单个平躺的比台阶矮，走得上去。
    const TIRE_TYPES = ['tireCar', 'tireRim', 'tireTruck'];   // maps/*.json 的 models 里有哪种就用哪种
    const tireSize = {};
    function tireDims(type) {
      if (!tireSize[type]) {
        const v = new THREE.Box3().setFromObject(loaded.models[type]).getSize(new THREE.Vector3());
        tireSize[type] = { OD: Math.max(v.x, v.z), W: v.y };
      }
      return tireSize[type];
    }
    function tirePile(o) {
      const P = Game.Config.props.tires;
      let s = (Math.abs(Math.round(o.x * 73856 + o.z * 19349)) % 2147483646) + 1;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const types = TIRE_TYPES.filter((t) => loaded.models[t]);
      const pick = () => types[Math.floor(rnd() * types.length)];
      const tire = (type, x, y, z) => {
        const t = placeModel(type, x, y, z, rnd() * Math.PI * 2);
        t.rotation.x = (rnd() - 0.5) * 2 * P.tilt;
        t.rotation.z = (rnd() - 0.5) * 2 * P.tilt;
      };
      const nPiles = P.piles[0] + Math.floor(rnd() * (P.piles[1] - P.piles[0] + 1));
      const nLoose = P.loose[0] + Math.floor(rnd() * (P.loose[1] - P.loose[0] + 1));
      // 先定好每一件（一小堆或一个平躺的），再在半径 spread 的圆里一件件找位置：整件都在圆里、和已经放下的不重叠，找不到就不放
      const items = [];
      for (let i = 0; i < nPiles; i++) {
        // 一堆：往上加，加了会超过 maxH 就换一个，够两层后随机停；按外径从大到小排
        const layers = [];
        let h = 0;
        for (let k = 0; k < 4; k++) {
          const t = pick(), W = tireDims(t).W * 0.97;
          if (h + W > P.maxH) continue;
          layers.push(t); h += W;
          if (layers.length >= 2 && rnd() < 0.35) break;
        }
        layers.sort((p, q) => tireDims(q).OD - tireDims(p).OD);
        items.push(layers);
      }
      for (let i = 0; i < nLoose; i++) items.push([pick()]);
      const placed = [];
      for (const layers of items) {
        const od = Math.max(...layers.map((t) => tireDims(t).OD)), room = P.spread - od / 2;
        let at = null;
        for (let k = 0; k < 40 && !at && room > 0; k++) {
          const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * room;
          const x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r;
          if (placed.every((q) => Math.hypot(q.x - x, q.z - z) >= (q.od + od) / 2)) at = { x, z, od };
        }
        if (!at) continue;
        placed.push(at);
        let y = 0;
        for (const t of layers) {
          tire(t, at.x + (rnd() - 0.5) * 2 * P.jitter, y, at.z + (rnd() - 0.5) * 2 * P.jitter);
          y += tireDims(t).W * 0.97;
        }
        addProxy(od * 0.9, y, od * 0.9, at.x, 0, at.z);
      }
    }

    // 看不见、但挡人挡子弹的方块：配合 placeModel 用，尺寸和原来的方块一样
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    function addProxy(w, h, d, x, y, z) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), proxyMat);
      mesh.position.set(x, y + h / 2, z);
      scene.add(mesh);
      return register(mesh);
    }

    // 只挡子弹、不挡人的看不见的方块（沙袋墙的斜坡，#132）
    function addShootProxy(w, h, d, x, y, z) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), proxyMat);
      mesh.position.set(x, y + h / 2, z);
      scene.add(mesh);
      return register(mesh, { collide: false });
    }

    // 沙袋墙叠放：同一位置、同样长短朝向的另一道正好在上面 / 下面 0.9 米（#132）
    function sandbagStack(o) {
      const y = o.y || 0;
      const same = L.objects.filter((q) => q.type === 'sandbags' && !q.h && !o.h && q.x === o.x && q.z === o.z && q.len === o.len && !!q.alongZ === !!o.alongZ);
      const at = (h) => same.some((q) => Math.abs((q.y || 0) - h) < 0.01);
      return { above: at(y + 0.9), below: at(y - 0.9) };
    }

    // 沙袋墙模型节点里存的截面（build.py 写的 extras → userData.ds）：move 挡人方块的厚度，shoot 挡子弹的分层 [底, 顶, 厚, 长]
    function sandbagProfile(node) {
      let ds = node.userData.ds;
      if (typeof ds === 'string') ds = node.userData.ds = JSON.parse(ds);
      return ds || { move: 0.6, shoot: [[0, 0.9, 0.6, parseFloat(node.name.split('_')[1]) || 3]] };
    }

    // 套一层组摆模型节点：压缩过的 glb 靠节点自己的位移和缩放还原顶点坐标，不能直接改节点的 position
    function placeNode(node, x, y, z, rot, prop) {
      const obj = new THREE.Group();
      obj.userData.prop = prop;
      obj.add(node.clone());
      obj.position.set(x, y, z);
      obj.rotation.y = rot;
      // 污渍贴片（相乘）不投不接影子；半透明的贴片（手喷字、砖墙的弹坑和抹灰）贴着墙，不投影子（#301）
      obj.traverse((m) => {
        if (!m.isMesh) return;
        m.receiveShadow = !m.material.userData.stain;
        m.castShadow = !m.material.userData.decal && !m.material.transparent;
      });
      scene.add(obj);
      return obj;
    }
    const nodeDs = (node) => (typeof node.userData.ds === 'string' ? (node.userData.ds = JSON.parse(node.userData.ds)) : node.userData.ds);

    // 弹药箱堆（#283）：assets-src/maps/yard/props/ammo-box/build.py 码好的整堆模型，按节点名（o.pile）取。
    // line_a / line_b 是地上的下蹲掩体（2.2 × 0.76、高 1.2，A1、A2），deck_a / deck_b 是中央平台台上南北两沿的（4.6 长、高 1.2）。
    // 堆的规则"可以乱、不能透"（docs/maps.md 的"掩体和障碍物"）：碰撞是每个箱子一个方块（userData.ds.boxes，[x, 底, z, 宽, 高, 深]），
    // 和画面一致。rot 只认 90° 的倍数（方块不转）
    function ammoPile(o) {
      const y0 = o.y || 0, rot = o.rot || 0, c = Math.cos(rot), s = Math.sin(rot), turn = Math.abs(s) > 0.5;
      const M = loaded.models.ammoPile, node = M && M.getObjectByName(o.pile);
      const at = (x, z) => [o.x + x * c + z * s, o.z - x * s + z * c];
      if (!node) {
        const [w, h, d] = /^deck/.test(o.pile) ? [4.6, 1.2, 0.76] : [2.2, 1.2, 0.76];
        return addBox(turn ? d : w, h, turn ? w : d, o.x, y0, o.z, mats.wood, { pen: 'solid' });   // 弹药箱堆打不穿（#102）
      }
      for (const [x, y, z, w, h, d] of nodeDs(node).boxes) {
        const [wx, wz] = at(x, z);
        addProxy(turn ? d : w, h, turn ? w : d, wx, y0 + y, wz);
      }
      placeNode(node, o.x, y0, o.z, rot, 'ammoPile');
    }

    // 集装箱：alongZ=false 时长边沿 x 轴。y 指底部高度（叠放时传 C_H）
    const containerModelMats = {};
    // 箱号（#301）：模型里的箱号贴片按图集第一行排 UV，每个箱子按自己的箱号把大字那几个面的 UV 往下挪几行
    // （行高、箱号表、规格小字从哪一行开始在贴片节点的 userData.ds 里，container.py 的 build_labels 写的）。同一个箱号共用一份几何
    const containerLabelGeos = {};
    function setContainerLabel(mesh, label) {
      const ds = nodeDs(mesh), row = ds.labels.indexOf(label);
      if (row <= 0) return;                       // 第一行不用挪；图集里没有的箱号就用第一行的
      if (!containerLabelGeos[row]) {
        const g = mesh.geometry.clone(), src = g.attributes.uv, ry = mesh.material.map.repeat.y, oy = mesh.material.map.offset.y;
        const uv = new Float32Array(src.count * 2);
        for (let i = 0; i < src.count; i++) {
          const v = src.getY(i);
          uv[i * 2] = src.getX(i);
          uv[i * 2 + 1] = v * ry + oy < ds.fixed - 1e-4 ? v + row * ds.row / ry : v;
        }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        containerLabelGeos[row] = g;
      }
      mesh.geometry = containerLabelGeos[row];
    }
    function addContainer(x, y, z, alongZ, color, label) {
      if (loaded.models.container) {
        const c = color.slice(1).toLowerCase();
        const mat = (base) => {
          if (base.userData.label) return base;      // 箱号贴片用自己的材质
          if (!containerModelMats[c]) {
            containerModelMats[c] = base.clone();
            if (loaded.containerDiff[c]) containerModelMats[c].map = loaded.containerDiff[c];
          }
          return containerModelMats[c];
        };
        // 门朝哪头按位置定，同一排的箱子不会全朝一个方向
        const flip = (Math.round(x * 7 + z * 13 + y) & 1) ? Math.PI : 0;
        const obj = placeModel('container', x, y, z, (alongZ ? Math.PI / 2 : 0) + flip, mat);
        obj.traverse((o) => { if (o.isMesh && o.material.userData.label && label) setContainerLabel(o, label); });
        const w = alongZ ? C_W : C_L, d = alongZ ? C_L : C_W;
        return addProxy(w, C_H, d, x, y, z);
      }
      const m = containerMats(color, label);
      // BoxGeometry 的六个面顺序：+x, -x, +y, -y, +z, -z
      const faces = alongZ
        ? [m.side, m.side, m.top, m.top, m.door, m.door]
        : [m.door, m.door, m.top, m.top, m.side, m.side];
      const w = alongZ ? C_W : C_L, d = alongZ ? C_L : C_W;
      return addBox(w, C_H, d, x, y, z, faces);
    }

    // ---------- 天空、雾、灯光 ----------
    // 颜色、强度都在 setWeather 里按天气预设设，这里只建对象
    scene.fog = new THREE.Fog(0xffffff, 45, 260);

    // 天空球两种材质：程序画的（晴天，走色调映射）和天气贴图（已经调好色，不做色调映射，所见即所得）
    const proceduralSkyMat = new THREE.MeshBasicMaterial({ map: T.sky(), side: THREE.BackSide, fog: false, depthWrite: false });
    const imageSkyMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(280, 32, 16), proceduralSkyMat);
    scene.add(skyDome);

    // 程序画的太阳和云放一组，换成天空贴图时整组藏起来
    const proceduralSky = new THREE.Group();
    scene.add(proceduralSky);
    const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: T.softDisc('rgba(255,250,225,1)', 'rgba(255,230,180,0)'), fog: false, depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    sunSprite.scale.setScalar(60);
    proceduralSky.add(sunSprite);

    const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1);
    sun.castShadow = true;
    sun.shadow.mapSize.set(Game.Config.graphics.shadowMapSize, Game.Config.graphics.shadowMapSize);
    const sr = map.shadowRange;
    Object.assign(sun.shadow.camera, { left: -sr, right: sr, top: sr, bottom: -sr, near: 5, far: 140 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.target.position.set(map.yard.x || 0, 0, map.yard.z || 0);   // 阴影范围以场地中心为中心（#324）
    scene.add(sun, sun.target);

    // 云：积云贴在远处、低仰角的一圈，越低的越偏地平线的暖灰色；高处再挂几条淡淡的卷云
    const cloudTexes = [0, 1, 2].map((v) => T.cloud(v));
    const horizonTint = new THREE.Color(0xe9e1d3);
    const N = 16;
    for (let i = 0; i < N; i++) {
      const tex = cloudTexes[i % cloudTexes.length];
      const big = i % 3 === 0;                                            // 每三朵有一朵大的
      const elev = THREE.MathUtils.degToRad(big ? 6 + Math.random() * 8 : 9 + Math.random() * 14);   // 仰角 6° ~ 23°
      const a = (i / N) * Math.PI * 2 + Math.random() * 0.35, r = 205 + Math.random() * 45;
      const width = big ? 170 + Math.random() * 90 : 80 + Math.random() * 80;
      const mat = new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true, opacity: 0.85 + Math.random() * 0.15 });
      mat.color.copy(horizonTint).lerp(new THREE.Color(0xffffff), elev / 0.4);   // 低处的云偏暖灰
      const s = new THREE.Sprite(mat);
      s.position.set(Math.cos(a) * r, Math.tan(elev) * r, Math.sin(a) * r);
      s.scale.set(width, width * 0.5, 1);
      proceduralSky.add(s);
      animated.push({ obj: s, angle: a, radius: r, speed: 0.003 + Math.random() * 0.004 });
    }
    const cirrusTex = T.cirrus();
    for (let i = 0; i < 5; i++) {
      const elev = THREE.MathUtils.degToRad(28 + Math.random() * 22);
      const a = Math.random() * Math.PI * 2, r = 180 + Math.random() * 40;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cirrusTex, fog: false, depthWrite: false, transparent: true, opacity: 0.55, rotation: Math.random() * 0.4 - 0.2 }));
      s.position.set(Math.cos(a) * r, Math.tan(elev) * r, Math.sin(a) * r);
      const width = 150 + Math.random() * 80;
      s.scale.set(width, width * 0.25, 1);
      proceduralSky.add(s);
      animated.push({ obj: s, angle: a, radius: r, speed: 0.002 + Math.random() * 0.002 });
    }

    // 远山：一圈环形剪影
    const hills = new THREE.Mesh(
      new THREE.CylinderGeometry(190, 190, 60, 48, 1, true),
      new THREE.MeshBasicMaterial({ map: T.hills(), side: THREE.BackSide, transparent: true, depthWrite: false })
    );
    hills.material.map.repeat.set(3, 1);
    hills.position.y = 20;
    scene.add(hills);

    // ---------- 地面 ----------
    // 平面按真实尺寸铺贴图（只对 PBR 材质；Canvas 贴图自己带 repeat）
    const plane = (w, d, material) => {
      const geo = new THREE.PlaneGeometry(w, d);
      if (material.userData.tile) tileUV(geo, w, d, 0, material.userData.tile);
      return new THREE.Mesh(geo, material);
    };

    const ground = plane(400, 400, mats.dirt);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    scene.add(ground);
    ground.userData.pen = 'ground';   // 地面打不穿（#102）
    shootables.push(ground);
    colliders.push(new THREE.Box3(new THREE.Vector3(-200, -1, -200), new THREE.Vector3(200, 0, 200)));

    // 沥青场地：中心默认在原点，往一边扩的地图写 yard.x / yard.z（#324）
    const yardX = map.yard.x || 0, yardZ = map.yard.z || 0;
    const yard = plane(map.yard.w, map.yard.d, mats.asphalt);
    yard.rotation.x = -Math.PI / 2;
    yard.position.set(yardX, 0, yardZ);
    yard.receiveShadow = true;
    scene.add(yard);
    yard.userData.pen = 'ground';
    shootables.push(yard);

    // 水泥浇筑区（地图的 pads；yard 现在没有，#248）
    const padMat = pbr('concreteFloor', null);
    for (const { x, z, w, d } of L.pads) {
      let pad;
      if (padMat) pad = plane(w, d, padMat);
      else {
        pad = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mats.concreteDark.clone());
        pad.material.map = T.concrete(1, '#858279');
        pad.material.map.repeat.set(2, 1);
      }
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(x, 0.004, z);
      pad.receiveShadow = true;
      scene.add(pad);
      pad.userData.pen = 'ground';
      shootables.push(pad);
    }

    // 水洼和油渍（地图的 puddles / stains；yard 现在没有，#248，只剩雨天撒的水洼）
    const puddleGeo = new THREE.CircleGeometry(1, 24);
    const puddle = (x, z, w, d, rot, parent = scene) => {
      const m = new THREE.Mesh(puddleGeo, mats.puddle);
      m.rotation.set(-Math.PI / 2, 0, rot);
      m.scale.set(w, d, 1);
      m.position.set(x, 0.006, z);
      parent.add(m);
      return m;
    };
    L.puddles.forEach((p) => puddle(p.x, p.z, p.w, p.d, p.rot));
    // 下过雨的天气多撒的水洼（extraPuddles）：用固定种子的随机数，每次开局位置一样；按最多的那个天气建好，用几个显示几个
    const extraPuddles = [];
    {
      let seed = 77;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const most = Math.max(0, ...Object.values(Game.Config.weather.presets).map((p) => p.extraPuddles || 0));
      for (let i = 0; i < most; i++) {
        const w = 0.6 + rnd() * 1.6;
        const m = puddle(yardX + (rnd() - 0.5) * (map.yard.w - 3), yardZ + (rnd() - 0.5) * (map.yard.d - 3), w, w * (0.4 + rnd() * 0.4), rnd() * Math.PI);
        m.visible = false;
        extraPuddles.push(m);
      }
    }
    const stain = (x, z, r) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), mats.stain);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.007, z);
      scene.add(m);
    };
    L.stains.forEach((p) => stain(p.x, p.z, p.r));

    // ---------- 围栏：矮水泥墩 + 铁丝网 + 空气墙 ----------
    const fenceTexRepeat = (len) => {
      const m = mats.fence.clone();
      m.map = mats.fence.map.clone();
      m.map.repeat.set(len / 0.5, 2.5 / 0.5);
      m.map.needsUpdate = true;
      return m;
    };
    function fenceSide(len, x, z, alongX) {
      const w = alongX ? len : 0.5, d = alongX ? 0.5 : len;
      addBox(w, 1.0, d, x, 0, z, mats.concrete);                      // 水泥墩
      addBlocker(w, 2.6, d, x, 1.0, z);                                 // 铁丝网上的空气墙
      const net = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.5), fenceTexRepeat(len));
      net.position.set(x, 1.0 + 1.25, z);
      if (!alongX) net.rotation.y = Math.PI / 2;
      net.castShadow = true;
      scene.add(net);
      shootables.push(net);
      for (let i = -len / 2; i <= len / 2; i += 6) {                    // 立柱
        addBox(0.12, 3.6, 0.12, alongX ? x + i : x, 0, alongX ? z : z + i, mats.metalDark, { collide: false });
      }
    }
    L.fences.forEach((f) => fenceSide(f.len, f.x, f.z, f.alongX));

    // ---------- 地图物体：每种 type 一个造型，位置来自地图文件 ----------
    function material(name) {
      if (!mats[name]) throw new Error(`地图里用了不存在的材质：${name}`);
      return mats[name];
    }

    const builders = {
      // 通用方块。pos 的 y 指底部高度；collide、shoot 默认都是 true
      box(o) {
        const [w, h, d] = o.size, [x, y, z] = o.pos;
        addBox(w, h, d, x, y, z, material(o.material), { collide: o.collide !== false, shoot: o.shoot !== false });
      },
      // 只有碰撞、看不见的盒子
      blocker(o) {
        const [w, h, d] = o.size, [x, y, z] = o.pos;
        addBlocker(w, h, d, x, y, z);
      },
      // 模型（地图文件 models 里的名字），rot 绕竖轴转（弧度）。碰撞写在 colliders 里，坐标相对模型（没转过时的），
      // 跟着模型一起平移、旋转（#115）；碰撞盒只能是正的方块，所以碰撞按 rot 取最近的 90° 转
      model(o) {
        const y0 = o.y || 0, rot = o.rot || 0;
        if (loaded.models[o.model]) placeModel(o.model, o.x, y0, o.z, rot);
        const q = ((Math.round(rot / (Math.PI / 2)) % 4) + 4) % 4;
        const c = [1, 0, -1, 0][q], s = [0, 1, 0, -1][q];
        for (const k of o.colliders || []) {
          const [lx, ly, lz] = k.pos, [w, h, d] = k.size;
          // three.js 绕 y 转：x' = x·cos + z·sin，z' = −x·sin + z·cos
          builders.proxy({
            ...k, model: o.model,
            size: q % 2 ? [d, h, w] : [w, h, d],
            pos: [o.x + c * lx + s * lz, y0 + ly, o.z - s * lx + c * lz],
          });
        }
      },
      // 配合 model 的碰撞：看不见、挡人挡子弹的方块（shoot: false 时只挡人，比如栏杆）。pen 可选：子弹穿透算哪一类（config.penetration.materials）。
      // 写了 model 的，那个模型没加载上就把方块用 material 画出来，不会出现看不见的墙
      proxy(o) {
        const [w, h, d] = o.size, [x, y, z] = o.pos;
        if (o.model && !loaded.models[o.model]) {
          if (o.material) addBox(w, h, d, x, y, z, material(o.material), { shoot: o.shoot !== false, pen: o.pen || null });
          else if (o.shoot === false) addBlocker(w, h, d, x, y, z);
          return;
        }
        if (o.shoot === false) return addBlocker(w, h, d, x, y, z);
        const p = o.pen || penOfName(o.material);   // 木头、油桶的代理方块打得穿（#102）；写了 pen 的按它算（铁门是 plate，#346）
        const m = addProxy(w, h, d, x, y, z);
        if (p) m.userData.pen = p;
      },
      container(o) { addContainer(o.x, o.y || 0, o.z, o.alongZ, o.color, o.label); },
      // 集装箱外挂的直梯（#144）：x、z 是梯子中线贴着箱壁的点，rot 绕竖轴转（0 时梯子在箱壁的北面，即箱壁在梯子的 +z 一侧），
      // h 是梯子高度（默认 2.6，和集装箱顶齐平），y 是底部高度。梯子本身不挡人、不挡子弹（只有几根细钢条），
      // 能不能爬按 ladders 里的判定范围算（js/player.js、config.ladder），NPC 的寻路按它连上下（js/nav.js）
      ladder(o) {
        const y0 = o.y || 0, rot = o.rot || 0, h = o.h || 2.6;
        const nx = -Math.sin(rot), nz = -Math.cos(rot), tx = Math.cos(rot), tz = -Math.sin(rot);
        ladders.push({ id: o.id, x: o.x, z: o.z, y0, top: y0 + h, nx, nz, tx, tz });
        if (loaded.models.ladder && Math.abs(h - 2.6) < 0.01) { placeModel('ladder', o.x, y0, o.z, rot); return; }
        // 没加载上模型（或高度不是 2.6）：两根梯梁 + 横档的方块，不挡人不挡子弹
        const g = new THREE.Group();
        const m = mats.metalDark;
        const part = (w, hh, d, lx, ly, lz) => {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), m);
          mesh.position.set(lx, ly + hh / 2, lz);
          mesh.castShadow = true;
          g.add(mesh);
        };
        for (const s of [-1, 1]) part(0.02, h + 0.14, 0.06, s * 0.24, 0, -0.17);
        for (let k = 1; k <= Math.round(h / 0.29); k++) part(0.48, 0.03, 0.03, 0, (h * k) / Math.round(h / 0.29) - 0.015, -0.17);
        g.position.set(o.x, y0, o.z);
        g.rotation.y = rot;
        scene.add(g);
      },
      // 水泥隔离墩：有模型用模型（新泽西式断面、顶上两个吊环），碰撞仍是 2.4 × 0.85 × 0.5 的方块
      jersey(o) {
        const w = o.alongX ? 2.4 : 0.5, d = o.alongX ? 0.5 : 2.4;
        if (!loaded.models.jersey) return addBox(w, 0.85, d, o.x, 0, o.z, mats.concreteDark);
        const flip = (Math.round(o.x * 3 + o.z * 5) & 1) ? Math.PI : 0;
        placeModel('jersey', o.x, 0, o.z, (o.alongX ? 0 : Math.PI / 2) + flip);
        addProxy(w, 0.85, d, o.x, 0, o.z);
      },
      // 沙袋墙（#132）：随手垒的，下宽上窄，高约 0.9。len 是长度（米，模型有 2、3、4），alongZ 时长边沿 z；y 是底部高度。
      // 两道叠在一起的（同一位置 y=0 和 y=0.9，出生点的掩体）由下面那道摆一个 1.8 米高的 len_<len>_tall 模型，上面那道只加挡人的方块。
      // 碰撞：挡人是每道一个方块（高 0.9，厚度取墙底的厚度，叠起来的两道一样厚，墙上没有能站的台阶）；
      // 挡子弹是几层看不见的方块，跟着梯形截面往上收窄，子弹能贴着斜坡飞过去。截面尺寸是 build.py 量出来存在模型节点里的（userData.ds）。
      // 没加载上模型就退回原来的 0.6 厚方块
      sandbags(o) {
        const y = o.y || 0;
        const M = loaded.models.sandbags;
        const st = sandbagStack(o);
        const H = o.h || 0.9;   // 高墙（#141）：h 1.5 用 len_<长>_h15 模型，不和别的叠
        const tall = M && M.getObjectByName(`len_${o.len}_tall`);
        const part = M && (H !== 0.9 ? M.getObjectByName(`len_${o.len}_h${Math.round(H * 10)}`)
          : st.above && !st.below && tall ? tall : M.getObjectByName(`len_${o.len}`));
        if (!part) {
          const w = o.alongZ ? 0.6 : o.len, d = o.alongZ ? o.len : 0.6;
          return addBox(w, H, d, o.x, y, o.z, mats.sandbag);
        }
        const upper = st.below && tall && !sandbagStack({ ...o, y: y - 0.9 }).below;   // 叠着的上面那道：模型已经由下面那道摆了
        const ds = sandbagProfile(upper ? tall : part);
        // 朝向：对称的墙按位置随机掉个头（同一排的墙看着不一样）；单边收坡的墙（ds.lean，#191）陡面默认朝 +z（南），flip 朝北
        const rot = (o.alongZ ? Math.PI / 2 : 0) + (ds.lean ? (o.flip ? Math.PI : 0) : ((Math.round(o.x + o.z) & 1) ? Math.PI : 0));
        // off：截面中心沿墙厚方向的偏移（模型坐标 +z），按朝向转到世界坐标
        const box = (len, h, dep, y0, off = 0) => (o.alongZ ? [dep, h, len] : [len, h, dep])
          .concat([o.x + off * Math.sin(rot), y0, o.z + off * Math.cos(rot)]);
        addBlocker(...box(o.len, H, ds.move, y, ds.moveOff || 0));
        if (upper) return;
        for (const [y0, y1, dep, len, off] of ds.shoot) addShootProxy(...box(len, y1 - y0, dep, y + y0, off || 0));
        // 套一层组再摆：压缩过的 glb 靠节点自己的位移和缩放还原顶点坐标，不能直接改节点的 position
        const obj = new THREE.Group();
        obj.userData.prop = 'sandbags';
        obj.add(part.clone());
        obj.position.set(o.x, y, o.z);
        obj.rotation.y = rot;
        obj.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
        scene.add(obj);
      },
      // 油桶：有模型（Tripo 的锈绿色油桶，#98）用模型，碰撞和子弹判定仍是半径 0.3、高 0.9 的圆柱；
      // 没加载上就用 material 画圆柱。朝向按位置定，几个桶不会一模一样
      barrel(o) {
        if (!loaded.models.drum) return addCylinder(0.3, 0.9, o.x, 0, o.z, material(o.material));
        const drum = placeModel('drum', o.x, 0, o.z, (o.x * 2.3 + o.z * 1.7) % (Math.PI * 2), (m) => drumMaterial(m, o.material));
        drum.userData.paint = o.material;
        addCylinder(0.3, 0.9, o.x, 0, o.z, proxyMat, { pen: 'barrel' });   // 油桶打得穿（#102）
      },
      // 倒着的油桶：子弹打圆柱，挡人用方块。y 是桶身最低点的高度（码两层时上层写 0.6，#224），rot 是桶轴在水平面上的转角（不写 0.4），
      // material 是漆色（同 barrel，不写红色）
      barrelLying(o) {
        const y0 = o.y || 0, ry = o.rot === undefined ? 0.4 : o.rot, paint = o.material || 'barrelRed';
        const lying = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 18), loaded.models.drum ? proxyMat : mats.barrelRed);
        lying.rotation.z = Math.PI / 2; lying.rotation.y = ry;
        lying.position.set(o.x, y0 + 0.3, o.z);
        lying.castShadow = lying.receiveShadow = !loaded.models.drum;
        scene.add(lying);
        lying.userData.pen = 'barrel';   // 油桶打得穿（#102）
        shootables.push(lying);
        // 挡人的方块：转过角度的桶身（长 0.9、粗 0.6）在水平面上的外框
        const c = Math.abs(Math.cos(ry)), sn = Math.abs(Math.sin(ry));
        addBlocker(0.9 * c + 0.6 * sn, 0.6, 0.9 * sn + 0.6 * c, o.x, y0, o.z);
        if (!loaded.models.drum) return;
        // 模型原点在桶底中心：绕 z 放倒后桶身朝 -x，往 +x 挪半个桶长让桶身居中
        const drum = loaded.models.drum.clone();
        drum.rotation.z = Math.PI / 2;
        drum.position.x = 0.45;
        drum.traverse((m) => {
          if (!m.isMesh) return;
          m.castShadow = m.receiveShadow = true;
          m.material = drumMaterial(m.material, paint);
        });
        const obj = new THREE.Group();
        obj.userData.prop = 'drum';
        obj.userData.paint = paint;
        obj.add(drum);
        obj.position.set(o.x, y0 + 0.3, o.z);
        obj.rotation.y = ry;
        scene.add(obj);
      },
      // 一堆弹药箱（Tripo 模型，#98）：三层台阶，底层 2 × 3、中层 2 × 2、顶上 1 个，占地约 1.24 × 1.02、高约 1 米。
      // alongZ 时整堆转 90°。碰撞是每层一个看不见的方块（挡人挡子弹），没加载上模型就把这些方块用木头材质画出来
      // layers 只码几层（#224：码两层 0.68 米，是跳得上去的障碍物）
      // 写了 pile 的是脚本码好的整堆（#283，A1、A2 和中央平台台上的下蹲掩体），见上面的 ammoPile；yard 里的弹药箱现在都是这种
      ammoCrates(o) {
        if (o.pile) return ammoPile(o);   // #283：脚本码好的整堆（A1、A2 和中央平台台上）
        const L = 0.6, D = 0.33, H = 0.34, gap = 0.02;
        const layers = [
          { cols: 2, rows: 3 },
          { cols: 2, rows: 2 },
          { cols: 1, rows: 1 },
        ].slice(0, o.layers || 3);
        const rot = o.alongZ ? Math.PI / 2 : 0;
        const toWorld = (lx, lz) => (o.alongZ ? [o.x + lz, o.z - lx] : [o.x + lx, o.z + lz]);
        let n = 0;
        layers.forEach(({ cols, rows }, k) => {
          const w = cols * L + (cols - 1) * gap, d = rows * D + (rows - 1) * gap, y = k * H;
          const [bw, bd] = o.alongZ ? [d, w] : [w, d];
          if (!loaded.models.ammoCrate) return addBox(bw, H, bd, o.x, y, o.z, mats.wood, { pen: 'solid' });   // 弹药箱装满了弹药，按实心算（#102）
          addProxy(bw, H, bd, o.x, y, o.z);
          for (let c = 0; c < cols; c++) {
            for (let r = 0; r < rows; r++) {
              const lx = (c - (cols - 1) / 2) * (L + gap), lz = (r - (rows - 1) / 2) * (D + gap);
              const [x, z] = toWorld(lx, lz);
              // 每个箱子掉头、偏一点点，看着是人码的不是复制的
              const jit = ((n * 7919) % 13 - 6) * 0.006;
              placeModel('ammoCrate', x, y, z, rot + ((n * 5) % 3 === 0 ? Math.PI : 0) + jit);
              n++;
            }
          }
        });
      },
      // 砖墙（#283，出生点 BW1、BW2 的站立掩体）：assets-src/maps/yard/props/brick-wall/build.py 的模型，长 5、厚 0.36、高 2，墙头缺砖、一头有个塌下去的豁口。
      // 默认挨过枪的那面朝北（-z，中场），rot 转（只认 90° 的倍数）。碰撞：豁口最低处以下一整块，上面按墙头轮廓一段一个方块（userData.ds.top），子弹能从豁口上面过去
      brickWall(o) {
        const rot = o.rot || 0, c = Math.cos(rot), s = Math.sin(rot), turn = Math.abs(s) > 0.5;
        const node = loaded.models.brickWall && loaded.models.brickWall.getObjectByName('brick_wall');
        const T = 0.36;
        const seg = (x0, x1, y0, y1) => {
          const cx = (x0 + x1) / 2, w = x1 - x0;
          addProxy(turn ? T : w, y1 - y0, turn ? w : T, o.x + cx * c, y0, o.z - cx * s);
        };
        if (!node) return addBox(turn ? T : 5, 2, turn ? 5 : T, o.x, 0, o.z, mats.concrete);
        const ds = nodeDs(node);
        seg(-ds.len / 2, ds.len / 2, 0, ds.low);
        for (const [x0, x1, h] of ds.top) if (h > ds.low + 0.01) seg(x0, x1, ds.low, h);
        placeNode(node, o.x, 0, o.z, rot, 'brickWall');
      },
      // 灯柱：灯臂朝地图中心伸
      lampPost(o) {
        addCylinder(0.08, 7, o.x, 0, o.z, mats.metalDark);
        const armDir = o.x < 0 ? 1 : -1;
        addBox(1.2, 0.08, 0.08, o.x + armDir * 0.6, 6.8, o.z, mats.metalDark, { collide: false });
        const lamp = addBox(0.5, 0.18, 0.3, o.x + armDir * 1.1, 6.7, o.z, lampMat, { collide: false });
        lamp.castShadow = false;
      },
      // 轮胎堆
      tires(o) {
        if (TIRE_TYPES.some((t) => loaded.models[t])) return tirePile(o);
        for (let i = 0; i < 3; i++) {
          const t = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.13, 10, 20), mats.rubber);
          t.rotation.x = Math.PI / 2;
          t.position.set(o.x, 0.13 + i * 0.26, o.z);
          t.castShadow = t.receiveShadow = true;
          scene.add(t);
          shootables.push(t);
        }
        addBlocker(0.95, 0.8, 0.95, o.x, 0, o.z);
      },
      // 电缆盘
      cableReel(o) {
        addCylinder(0.75, 0.15, o.x, 0, o.z, mats.wood);
        addCylinder(0.3, 0.8, o.x, 0.15, o.z, mats.wood);
        addCylinder(0.75, 0.15, o.x, 0.95, o.z, mats.wood, { collide: false });
        addBlocker(1.5, 1.1, 1.5, o.x, 0, o.z);
      },
      // 木托盘堆 + 上面的木箱
      palletStack(o) {
        for (let i = 0; i < 5; i++) addBox(1.2, 0.14, 1.0, o.x, i * 0.14, o.z, mats.wood, { collide: false });
        addBox(0.9, 0.9, 0.8, o.x, 0.7, o.z, mats.wood, { collide: false });
        addBlocker(1.2, 1.6, 1.0, o.x, 0, o.z);
      },
      // 卡车（#155、#268）：车头朝北。模型 military-truck.glb 是平头的 6×4 军用货车：驾驶室、底盘、货斗、轮子是脚本建的，篷布取自 Tripo 的底模
      // （assets-src/maps/yard/props/military-truck/build.py）；没加载上就退回 truck.js 拼的平头货车（原来的碰撞：车身一堵空气墙、货斗上的货物一堵）。
      truck(o) {
        if (!loaded.models.truck) {
          const truck = Game.Truck.build(o.color);
          truck.group.position.set(o.x, 0, o.z);
          scene.add(truck.group);
          truck.group.updateMatrixWorld(true);
          shootables.push(...truck.meshes);
          addBlocker(2.5, 3.3, 7.7, o.x, 0, o.z);
          addBlocker(2.4, 3.0, 2.0, o.x, 2.0, o.z + 2.1);
          return;
        }
        placeModel('truck', o.x, 0, o.z, 0);
        // 挡人：整车一块（车身宽 2.5，后视镜伸出去的 0.2 米不算），寻路和出生点检查都按它
        addBlocker(2.5, 3.1, 7.1, o.x, 0, o.z);
        // 挡子弹和 NPC 视线：看不见的方块，模型只管显示。篷布打不穿（负责人定的），货斗连篷布当一整块实心掩体；
        // 车底车轮之间是空的，子弹能从车底钻过去；驾驶室和货斗之间有 25 厘米的缝。尺寸就是 build.py 开头那些数（车的局部坐标：车头 -z，原点底面中心）
        // [宽, 高, 长, x, 底部高度, z]
        for (const [w, h, d, x, y, z] of [
          [2.5, 2.1, 4.55, 0, 1.0, 1.225],      // 货斗 + 篷布：地板 1.25，篷布顶 3.1，前挡板到车尾
          [1.1, 0.45, 6.6, 0, 0.5, 0.05],       // 大梁
          [2.4, 0.55, 1.2, 0, 0.45, -0.15],     // 驾驶室后面两侧的油箱、工具箱
          [2.4, 1.8, 2.1, 0, 1.05, -2.35],      // 驾驶室（顶 2.85）
          [1.6, 0.55, 1.85, 0, 0.5, -2.375],    // 驾驶室下面的发动机舱
          [2.5, 0.3, 0.16, 0, 0.62, -3.43],     // 前保险杠
          [0.5, 1.0, 1.0, -1.0, 0, -2.45], [0.5, 1.0, 1.0, 1.0, 0, -2.45],       // 前轮
          [0.65, 1.0, 2.2, -0.9, 0, 2.1], [0.65, 1.0, 2.2, 0.9, 0, 2.1],         // 两排后轮（双胎，1.0 ~ 3.2）
        ]) addShootProxy(w, h, d, o.x + x, y, o.z + z);
        truckCargo(o.x, o.z);
      },
    };

    // 子弹打的是看不见的代理方块（proxyMat），弹孔和尘土要落在模型真正的表面上（#259）：
    // 每个物体建完，把这次新加的代理方块指向这次摆进场景的模型（userData.visual），weapon.js 打中代理后再对模型补一次射线
    for (const o of L.objects) {
      if (!builders[o.type]) throw new Error(`地图里用了不存在的物体类型：${o.type}`);
      const s0 = shootables.length, c0 = scene.children.length;
      builders[o.type](o);
      const visual = scene.children.slice(c0).filter((c) => c.userData.prop && c.userData.prop !== 'truckCargo');
      for (const m of shootables.slice(s0)) if (m.material === proxyMat && visual.length) m.userData.visual = visual;
    }

    // 碎石、水泥碎块：不碰撞，只增加地面细节。不规则的多面体压扁、贴水泥材质（方块在太阳下发白，像"白色小方块"，#50）
    const debrisMat = pbr('concrete', new THREE.MeshStandardMaterial({ color: 0x5b5955, roughness: 1 }), { color: 0x6e6b66 });
    for (let i = 0; i < L.debris; i++) {
      const s = 0.06 + Math.random() * 0.18;
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), debrisMat);
      m.scale.set(1, 0.35 + Math.random() * 0.3, 0.6 + Math.random() * 0.6);
      m.position.set(yardX + (Math.random() - 0.5) * (map.yard.w - 2), s * 0.12, yardZ + (Math.random() - 0.5) * (map.yard.d - 2));
      m.rotation.set(Math.random() * 0.3, Math.random() * Math.PI, Math.random() * 0.3);
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
    }

    // ---------- 场外远景 ----------
    const whMats = ['#6d6a63', '#55606a', '#7a6a58'].map((c) => std(T.warehouse(c), { roughness: 0.9 }));
    const far = (w, h, d, x, z, i) => {
      const m = addBox(w, h, d, x, 0, z, whMats[i % whMats.length], { collide: false, shoot: false });
      m.castShadow = false;
      return m;
    };
    L.backdrop.buildings.forEach((b) => far(b.w, b.h, b.d, b.x, b.z, b.style));
    // 龙门吊
    for (const { x, z } of L.backdrop.cranes) {
      addBox(1.2, 26, 1.2, x - 10, 0, z, mats.metalDark, { collide: false, shoot: false });
      addBox(1.2, 26, 1.2, x + 10, 0, z, mats.metalDark, { collide: false, shoot: false });
      addBox(26, 1.6, 1.6, x, 25, z, mats.metalDark, { collide: false, shoot: false });
    }
    // 水塔
    for (const { x, z } of L.backdrop.waterTowers) {
      addCylinder(0.6, 18, x, 0, z, mats.metalDark, { collide: false, shoot: false });
      addCylinder(4, 5, x, 18, z, mats.metal, { collide: false, shoot: false });
    }

    // ---------- 环境光 HDRI：给地图里的材质加环境照明和反射（#50） ----------
    // 只给这时场景里已有的地图物体加；人物、手里的枪不受影响。用哪张、多强跟着天气（setWeather）
    const envMats = new Set();
    scene.traverse((o) => {
      for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial && !m.envMap) envMats.add(m);
    });

    // 地面湿了变暗变光滑（#77）：记下这些材质原来的粗糙度和颜色，按天气的 wet 插值
    const wetMats = [mats.asphalt, mats.dirt, mats.concrete, mats.concreteDark, padMat, debrisMat]
      .filter((m) => m && m.isMeshStandardMaterial)
      .map((m) => ({ m, roughness: m.roughness, color: m.color.clone() }));

    // ---------- 空气中的尘埃 ----------
    const dustCount = 400;
    const dustW = map.yard.w - 1, dustD = map.yard.d - 1;   // 尘埃飘在场地范围内
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = yardX + (Math.random() - 0.5) * dustW;
      dustPos[i * 3 + 1] = 0.2 + Math.random() * 5;
      dustPos[i * 3 + 2] = yardZ + (Math.random() - 0.5) * dustD;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({   // 不透明度跟着天气（dust）
      map: T.softDisc('rgba(255,245,225,0.9)', 'rgba(255,245,225,0)'),
      size: 0.07, transparent: true, opacity: 0.55, depthWrite: false, sizeAttenuation: true,
    }));
    scene.add(dust);

    // ---------- 天气 / 时段（#77） ----------
    // 按预设改天空、雾、灯光、环境光、地面湿度；曝光和枪模场景的灯在 main.js（onWeather 回调）。
    // 素材没下载完先下载，下载期间又换了别的就不管这次
    const hillsBase = hills.material.color.clone();
    const tmp = new THREE.Color();
    const result = { onWeather: null, weather: null };
    let wanted = null;

    function applyWeather(key, assets) {
      const p = presetOf(key);
      const W = Game.Config.weather;
      const env = (p.env === 'sky' && assets.sky) ? assets.sky.userData.env : (assets.env || loaded.env);
      const useImage = !!assets.sky;

      if (useImage) {
        imageSkyMat.map = assets.sky;
        imageSkyMat.color.setHex(p.skyColor ?? 0xffffff);
        imageSkyMat.needsUpdate = true;
      }
      skyDome.material = useImage ? imageSkyMat : proceduralSkyMat;
      proceduralSky.visible = !useImage;

      scene.fog.color.setHex(p.fog.color);
      scene.fog.near = p.fog.near;
      scene.fog.far = p.fog.far;
      hemi.color.setHex(p.hemi.sky);
      hemi.groundColor.setHex(p.hemi.ground);
      hemi.intensity = p.hemi.intensity;
      const dir = new THREE.Vector3(...p.sun.dir).normalize();
      sun.color.setHex(p.sun.color);
      sun.intensity = p.sun.intensity;
      sun.position.copy(dir).multiplyScalar(60);
      sun.position.x += yardX; sun.position.z += yardZ;   // 阴影范围跟着场地中心（sun.target 在建灯时挪过去了）
      sunSprite.position.copy(dir).multiplyScalar(250);
      hills.material.color.copy(hillsBase).multiply(tmp.setHex(p.hills));
      lampMat.emissiveIntensity = p.lampGlow;
      dust.material.opacity = p.dust;
      dust.visible = p.dust > 0;

      for (const m of envMats) {
        if (m.envMap !== env) { m.envMap = env; m.needsUpdate = true; }
        m.envMapIntensity = env ? p.envIntensity : 0;
      }
      const wet = p.wet || 0;
      for (const { m, roughness, color } of wetMats) {
        m.roughness = roughness * THREE.MathUtils.lerp(1, W.wetGround.roughness, wet);
        m.color.copy(color).multiplyScalar(THREE.MathUtils.lerp(1, W.wetGround.color, wet));
      }
      mats.puddle.roughness = THREE.MathUtils.lerp(W.puddle.dry.roughness, W.puddle.wet.roughness, wet);
      mats.puddle.opacity = THREE.MathUtils.lerp(W.puddle.dry.opacity, W.puddle.wet.opacity, wet);
      mats.puddle.envMapIntensity *= THREE.MathUtils.lerp(W.puddle.dry.env, W.puddle.wet.env, wet);
      extraPuddles.forEach((m, i) => { m.visible = i < (p.extraPuddles || 0); });

      result.weather = key;
      if (result.onWeather) result.onWeather(p);
    }

    // 换天气：返回 Promise，素材下载完、换好了才 resolve
    function setWeather(key) {
      wanted = key;
      return loadWeather(key).then((assets) => { if (wanted === key) applyWeather(key, assets); });
    }
    // 开局时的天气素材在 loadMap 里已经下载好（缓存里有），这里同步换上，第一帧就是对的
    wanted = currentWeatherKey();
    applyWeather(wanted, { sky: null, env: null });
    setWeather(wanted);

    // ---------- 每帧更新：尘埃飘动、云移动 ----------
    let time = 0;
    function update(dt) {
      time += dt;
      const p = dust.geometry.attributes.position.array;
      for (let i = 0; i < dustCount; i++) {
        p[i * 3] += Math.sin(time * 0.5 + i) * 0.15 * dt + 0.08 * dt;
        p[i * 3 + 1] += Math.cos(time * 0.7 + i * 0.3) * 0.1 * dt;
        if (p[i * 3] > yardX + dustW / 2) p[i * 3] = yardX - dustW / 2;
        if (p[i * 3 + 1] < 0.1) p[i * 3 + 1] = 5;
        if (p[i * 3 + 1] > 5.2) p[i * 3 + 1] = 0.2;
      }
      dust.geometry.attributes.position.needsUpdate = true;

      for (const c of animated) {
        c.angle += c.speed * dt;
        c.obj.position.x = Math.cos(c.angle) * c.radius;
        c.obj.position.z = Math.sin(c.angle) * c.radius;
      }
    }

    const P = points(map);
    return Object.assign(result, {
      colliders, shootables, ladders, update, setWeather,
      mapName: map.name || Game.Config.map,   // 界面上显示的地图名
      map,                                     // 原始地图数据（map-check 画编号和区域用）
      ...P, bounds: map.bounds,
      spawn: new THREE.Vector3(P.spawns[0].x, P.spawns[0].y, P.spawns[0].z),
    });
  }

  // 玩法实体（entities）→ 游戏里用的点位列表（#115）。
  // 出生点：标了 start 的排第一个（玩家开局），标了 fallback 的排第四个（都被占了时 NPC 的兜底，bots.js 用 spawns[3]），其余按文件顺序。
  // buy 是固定购买区（#345）。note（备注标记）只给人看，游戏不管
  function points(map) {
    const E = map.entities, of = (t) => E.filter((e) => e.type === t);
    const sp = of('spawn'), start = sp.find((e) => e.start) || sp[0], fb = sp.find((e) => e.fallback && e !== start);
    const spawns = sp.filter((e) => e !== start && e !== fb);
    spawns.unshift(start);
    if (fb) spawns.splice(3, 0, fb);
    // y：出生点脚下的高度（二楼的点，#329），默认地面；backup：备用点，小队对战里自家别的点都不安全才用
    const pick = ({ id, x, y, z, yaw, backup }) => ({ id, x, y: y || 0, z, yaw: yaw || 0, backup: !!backup });
    const range = of('rangeSpawn')[0] || { ...start, y: 0 };
    return {
      spawns: spawns.map(pick),
      navPoints: of('nav').map(({ x, y, z, role, lane }) => ({ x, y: y || 0, z, role: role || null, lane: lane || null })),   // y：箱顶上的巡逻点（#141），默认地面；role：攻守地图里的守位 guard / 入口 entry（#329）/ 走廊路点 approach，lane 是哪条走廊（#333）
      assault: map.assault || null,   // 攻守地图（#329）：{ defender: 'north' | 'south', hold: { x, z, w, d } 守方要守的范围 }
      rangeSpawn: { x: range.x, y: range.y || 0, z: range.z, yaw: range.yaw || 0 },
      targetLayout: of('target').map(({ x, z, move }) => (move ? { x, z, move } : { x, z })),
      buys: of('buy').map(({ id, x, y, z }) => ({ id, x, y: y || 0, z })),   // 固定购买区（#345）：归哪一队和出生点一样按 z 在哪头算，economy.js 用
    };
  }

  return { build, loadMap, loadMapData, setLocalMap, checkFormat, weatherDirs, assetDirs };
})();
