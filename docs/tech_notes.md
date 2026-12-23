# 情绪疗愈 2.5D 动态立体绘本生成系统 —— 技术架构与核心算法说明

> 本文档依据仓库源码整理，覆盖系统总体架构、核心计算机图形学算法、后端分层处理管线、前端交互与视听反馈实现、实测结果与本地运行说明，以及关键工程权衡记录。

---

## 1. 系统总体架构与模块划分

系统采用前后端分离、同源 API 代理与离线兜底并行的轻量架构，面向普通笔记本与移动端浏览器运行，不依赖高端独立显卡。用户从情绪倾诉或离线典藏出发，进入基于 WebGL（Three.js）的 4 页（`共情` → `接纳` → `转化` → `希望`）2.5D 动态立体绘本阅读舞台，并与情绪驱动的视觉着色、GPU 粒子、Web Audio 实时环境音及浏览器语音旁白联动。

### 1.1 系统架构图

```mermaid
flowchart TD
    subgraph Client["浏览器端（React 19 + Vite 7 + TypeScript strict）"]
        UI_Home["首页：情绪倾诉（HomeView）"]
        UI_Presets["典藏页：离线预设（PresetsView）"]
        UI_Reader["阅读页：立体书舞台与控制（ReaderView）"]
        UI_VA["2D VA 情绪画板（EmotionPad）"]
        UI_Media["视听反馈（Web Audio 合成 / Web Speech 旁白）"]
        UI_Fallback["离线绘本回落策略"]
        Engine["PopUpBookEngine（Three.js WebGL 渲染引擎）"]
        Shaders["自定义 GLSL Shader（纸张视差/翻页 + 150 GPU 粒子）"]
        Engine --> Shaders
    end

    subgraph Proxy["同源请求入口"]
        ViteProxy["Vite 开发代理（/api -> 127.0.0.1:8000）"]
    end

    subgraph Server["后端服务（Python 3.10+ / FastAPI / Uvicorn）"]
        API_Health["GET /api/health"]
        API_Presets["GET /api/presets 与 /api/presets/{preset_id}"]
        API_Gen["POST /api/generate"]
        Static_P["StaticFiles 挂载 /api/assets/presets"]
        Static_G["StaticFiles 挂载 /api/assets/generated"]
        Books["books.py：Pydantic 严格校验与 URL 改写"]
        Cloud["cloud.py：分镜调用与 split_scene 分层算法"]
        GenPresets["generate_presets.py：离线剪纸插画生成"]
    end

    subgraph Storage["本地存储与目录隔离"]
        Dir_Presets["assets/presets/{preset_id}/（入库）"]
        Dir_Gen["assets/generated/{book_id}/（忽略入库）"]
        Dir_Tmp[".building-* 临时目录（原子切换/回滚）"]
        Bundle["前端 Vite 打包静态预设资源"]
    end

    subgraph External["可选外部服务"]
        CloudSvc["云端故事与插画生成服务（需本地 backend/.env 密钥）"]
    end

    UI_Home --> UI_VA
    UI_Reader --> UI_VA
    UI_Reader --> Engine
    UI_Reader --> UI_Media
    UI_Presets --> ViteProxy
    UI_Home --> ViteProxy
    UI_Reader --> ViteProxy

    ViteProxy --> API_Health
    ViteProxy --> API_Presets
    ViteProxy --> API_Gen
    ViteProxy --> Static_P
    ViteProxy --> Static_G

    API_Presets --> Books --> Dir_Presets
    Static_P --> Dir_Presets
    Static_G --> Dir_Gen
    GenPresets --> Dir_Presets

    API_Gen --> Cloud
    Cloud -->|"配置密钥时"| CloudSvc
    CloudSvc -->|"分镜 JSON + 插画"| Cloud
    Cloud -->|"自动分层与深度合成"| Dir_Tmp
    Dir_Tmp -->|"校验通过后 rename"| Dir_Gen

    API_Gen -.->|"503 缺密钥 / 502 / 504 / 离线"| UI_Fallback
    UI_Fallback -.->|"优先拉取后端预设"| API_Presets
    UI_Fallback -.->|"后端离线兜底"| Bundle
    Bundle -.-> Engine
```

### 1.2 目录与模块职责划分

| 路径 | 职责角色 | 核心职责 |
|---|---|---|
| `frontend/src/graphics/` | 渲染引擎 | `PopUpBookEngine.ts` 渲染引擎主类、`shaders.ts` 四段 GLSL 着色器、`demo.html` / `demo.ts` 独立图形验证页 |
| `frontend/src/ui/`、`App.tsx`、`index.html` | 前端与视觉集成 | 三页式疗愈交互界面、2D VA 画板、API 客户端与离线回落、Web Audio 合成、Web Speech 旁白、样式与移动端适配 |
| `backend/` | 后端服务 | `main.py` FastAPI 路由与静态资源挂载、`books.py` Schema 校验与路径改写、`cloud.py` 云端生成适配与 `split_scene` 图像处理、`generate_presets.py` 离线剪纸生成 |
| `assets/presets/` | 后端服务 | 随库分发的离线预设绘本包（`breath`、`harbor`、`sunshower` 及验证示例 `mock_book`），每本含 `book.json` 与 4 页分层 PNG |
| `assets/generated/` | 后端服务 | 运行期 `POST /api/generate` 产出的绘本目录（`.gitignore` 忽略，服务启动时自动创建） |
| `tests/` | 文档与测试 / 后端服务 | `test_contract.py` 磁盘落盘态 Schema 与资源路径校验（仅依赖标准库）、`test_api.py` 本地临时服务接口与模拟上游全链路测试 |
| `docs/` | 文档与测试 | `tech_notes.md` 技术架构与算法说明 |
| 根目录 `SPEC.md`、`STATUS.md`、`README.md` | 项目统筹 | 技术契约、里程碑看板与仓库说明 |

### 1.3 落盘态与接口响应态 URL 改写方案（方案 A）

为了同时保证离线预设包可脱离服务端直接校验与打包、运行期生成资源不污染版本库，以及渲染引擎完全解耦路径拼接规则，系统采用“落盘态 / 响应态分离”策略：

1. **磁盘落盘态**：`assets/presets/<preset_id>/book.json` 与 `assets/generated/<book_id>/book.json` 中，每层的 `image_url`（必填）与 `depth_map_url`（可选）一律保持为相对 `book.json` 所在目录的 POSIX 相对路径（如 `layers/p1_bg.png`），禁止前导 `/`、反斜杠 `\`、冒号 `:`、空字节 `\0` 及 `..` 越界。`tests/test_contract.py` 仅校验磁盘落盘态。
2. **API 响应态与引擎入参态**：`backend/books.py` 的 `read_book()` 在读取并校验通过后，使用 `urllib.parse.quote` 对规范化相对路径编码，将 `image_url` 及非空 `depth_map_url` 统一改写为站内根相对 URL：
   - 预设绘本：`/api/assets/presets/{book_id}/{relative_path}`
   - 在线生成绘本：`/api/assets/generated/{book_id}/{relative_path}`
   - 原图层省略 `depth_map_url`（为 `None`）时，响应经 `model_dump(exclude_none=True)` 保持省略。
3. **引擎消费契约**：`PopUpBookEngine` 的 `constructor` 与 `loadBook` 直接将传入 URL 交给 `THREE.TextureLoader`，不在引擎内部硬编码前缀或按 `book.id` 拼装路径。前端离线回落或 `demo.ts` 独立验收时，先经 Vite `import.meta.glob(..., { eager: true, query: '?url', import: 'default' })` 将本地 PNG 解析为可用 URL，再传入引擎。
4. **目录隔离与 ID 约束**：离线预设目录位于 `assets/presets/` 并纳入 Git 管理；运行期 `POST /api/generate` 产物写入 `assets/generated/`，被 `.gitignore` 忽略且不会出现在 `GET /api/presets` 列表中。目录名与 `book.id` 均须通过正则 `^[a-zA-Z0-9_-]+$` 全匹配校验。

---

## 2. 核心计算机图形学算法详解

渲染核心位于 [PopUpBookEngine.ts](../frontend/src/graphics/PopUpBookEngine.ts) 与 [shaders.ts](../frontend/src/graphics/shaders.ts)，基于 Three.js 0.180 与 WebGL 2 实现真实透视投影、程序化三维精装书底座建模、三层纸艺曲面变形、有限差分法线与 Blinn-Phong 光照、`PCFSoftShadowMap` 硬件阴影映射以及三维空间体积粒子。

### 2.1 透视投影相机、3D 轨道视差与程序化精装书底座

引擎采用真实透视相机 `THREE.PerspectiveCamera(34, aspect, 0.1, 100)`（FOV `34°`），取代了平面正交斜切视差：

1. **动态视距与 3D 轨道视差（`PopUpBookEngine.ts`）**
   - `resize()` 按书页目标包络半高 `fitHalfH = 0.87`、半宽 `fitHalfW = 1.28` 与当前容器宽高比 `aspect` 动态计算基准视距：
     `baseCamZ = max(fitHalfH / tan(17°), fitHalfW / (tan(17°) * aspect)) + 0.14`
     确保桌面宽屏与移动端窄屏下整本精装书均完整居中展开且无书角裁切。
   - 指针坐标归一化至 `[-1, 1]`，经帧率无关指数阻尼 `view.lerp(pointer, 1 - exp(-7 * dt))`（`dt = min((now - last) / 1000, 0.08)`）驱动相机在三维空间平滑轨道偏移与微呼吸：
     - `camX = view.x * 0.34 + 0.012 * cos(t * 0.72)`
     - `camY = 0.30 + view.y * 0.22 + 0.018 * sin(t * 1.15)`
     - `camZ = baseCamZ - |view.x| * 0.05`
     - 始终注视书页中心 `(0, -0.02, 0.10)`，产生真实的近大远小透视视差。

2. **程序化 3D 精装立体书底座（`createBookBase`，共 7 个网格 / `300` 顶点 / `178` 三角面）**

   | 组件 | 几何体规格 | 顶点数 / 三角面 | 材质与纹理说明 |
   |---|---|---|---|
   | `deskPlane` | `PlaneGeometry(16, 12, 1, 1)` | `4 / 2` | 承影桌面（`z = -0.044`），颜色由暖米纸 `#f7f1e7` 与当前页 `palette.bg` 按 `0.36` 混色并随效价微调 HSL |
   | `hardcover` | `BoxGeometry(2.30, 1.58, 0.044)` | `24 / 12` | 硬壳精装封面，`256×256` 程序化亚麻布纹 `CanvasTexture`（零外部资源） |
   | `spineBack` | `CylinderGeometry(0.036, 0.036, 1.584, 16, 1)` | `100 / 64` | 圆弧外书脊（横向缩放 `1.2`、纵深 `0.65`） |
   | `endpaper` | `BoxGeometry(2.21, 1.49, 0.006)` | `24 / 12` | 精装环衬内页底纸 |
   | `pageBlockLeft` | `BoxGeometry(1.064, 1.432, 0.056)` | `24 / 12` | 左侧叠层书页块，侧边配 `128×128` 程序化横/纵纸页切口纹理 |
   | `pageBlockRight` | `BoxGeometry(1.064, 1.432, 0.056)` | `24 / 12` | 右侧叠层书页块，与左侧共享几何体及贴图 |
   | `spineMesh` | `CylinderGeometry(0.018, 0.018, 1.434, 16, 1)` | `100 / 64` | 凹陷三维书脊中缝槽 |

   底座全部实体组件均使用 `MeshStandardMaterial` 并启用 `castShadow` / `receiveShadow`（`deskPlane` 仅接收阴影）。

### 2.2 三层纸艺 3D 变形、底边铰链立起与柱面翻页

每页三层纸艺采用高密度 `3:2` 网格 `PlaneGeometry(2.10, 1.40, 80, 48)`（`HALF_W = 1.05`, `HALF_H = 0.70`），每层 `3,969` 顶点 / `7,680` 三角面，单页 3 层合计 `11,907` 顶点 / `23,040` 三角面。顶点着色器与阴影深度着色器共用同一段 `paperDeformChunk`，确保视觉网格与投影轮廓严格同步：

1. **深度基准、透视补偿缩放与浮雕位移**
   - 边缘衰减：`edge = smoothstep(0.0, 0.12, min(min(cuv.x, 1.0 - cuv.x), min(cuv.y, 1.0 - cuv.y)))`，浮雕采样 `h = texture2D(relief, cuv).r * hasRelief * edge`。
   - 翻页收拢与弹出包络：新页层随 `incomingPop = outgoing ? 0.12 + 0.88 * smooth((elapsed - 0.14) / 0.68) : 1` 弹出；旧页在翻页开始 `0.00–0.35` 阶段通过 `turnTuck = 1.0 - smoothstep(0.0, 0.35, turn)` 将弹出层先收拢贴合纸面（`popWeight = spreadPop * mix(1.0, 0.15 + 0.85 * turnTuck, step(0.001, turn))`），避免分层飞离或穿模。
   - 透视补偿缩放：`cardScale = mix(1.0, 1.0 - 0.088 * depth, popWeight)`，并将 `y` 微幅下沉 `(1.0 - cardScale) * HALF_H * 0.42`，防止前中景向 `+z` 弹出后在透视投影下溢出书页外框。
   - 书脊下凹与页面微拱（仅 `bg` 层，`isBg = 1.0 - step(0.2, depth)`）：`crease = -0.016 * exp(-48.0 * xNorm²) * isBg`、`arch = 0.008 * sin(|xNorm| * π) * isBg`。
   - 真实三维深度：`zBase = 0.082 + 0.255 * depth * popWeight`（静态 `bg = 0.082`、`mg = 0.2095`、`fg = 0.337`），叠加 `+0.064 * h * popWeight` 浮雕高度。

2. **前景剪纸底边铰链立起与柱面翻页变形**
   - 新页 `fg` 层（`j === 2`）绕底边 `hingeY = -HALF_H * cardScale - (1.0 - cardScale) * HALF_H * 0.42` 从平躺（`angle = 0`）沿 `+z` 平滑立起至竖直展示面（`angle = lift * π/2`），延迟包络 `lift = (old || j !== 2) ? 1 : smooth((elapsed - 0.31) / 0.78)`；`dy = p.y - hingeY`，`p.z += dy * cos(angle)`，`p.y = hingeY + dy * sin(angle)`。
   - 旧页翻页进度 `turn = smooth(elapsed / 0.85)`，方向 `direction = currentPage > outgoing ? 1 : -1`。书脊参数 `u = 0.5 + 0.5 * direction * (p.x / HALF_W)`，波动包络 `wave = sin(turn * π)`，弯折角钳制在 `[0, π]` 防止穿透书底：
     - `theta = clamp(turn * π + wave * (0.34 * u - 0.18 * yNorm + 0.08 * yNorm²), 0.0, π)`
     - `radius = 2.0 * HALF_W * u`
     - `p.x = direction * (-HALF_W + radius * cos(theta))`，`p.z += 0.48 * radius * sin(theta)`
     - `p.y = p.y * (1.0 + 0.045 * wave * u) + 0.032 * wave * u`
   - 渐隐与折痕压暗：`turnFade = 1.0 - smoothstep(0.74, 0.99, turn)`、`liftFade = mix(1.0, smoothstep(0.0, 0.14, lift), step(0.8, depth))`（`alpha < 0.01` 丢弃）；顶点明暗 `vTurnShade = 1.0 - waveTurn * (0.14 + 0.16 * sin(5.0 * uTurn - 4.0 * turn)) + waveTurn * 0.22 * smoothstep(0.82, 1.0, uTurn)`；片元叠加中缝环境遮蔽 `1.0 - 0.13 * base * exp(-120.0 * (st.x - 0.5)²)`、翻页书脊阴影 `1.0 - 0.12 * exp(-45.0 * spine) * sin(turn * π)` 及新页落页压暗 `shadow = (!old && outgoing) ? 0.22 * (1 - turn) : 0`。

### 2.3 动态解析法线、Blinn-Phong 光照与硬件阴影映射

1. **有限差分实时法线（`paperVertex`）**
   - 对每个顶点调用共用变形函数 `deformPoint(lp, uv)`，并沿 `lp.x` / `lp.y` 方向取微步长 `du = 0.026`、`dv = 0.029`（当 `uv > 0.98` 时改取向内负步长 `sU / sV = -1`），通过叉积 `rawNormal = cross((pU - p) * sU, (pV - p) * sV)` 实时计算包含深度浮雕坡度、铰链旋转与柱面翻页曲率的世界法线 `vWorldNormal`。
   - 片元阶段若 `!gl_FrontFacing`（翻页背面），将法线翻转 `N = -N` 并把反照率按 `0.80` 混入温润棉纸背色 `vec3(0.95, 0.90, 0.80)`，使纸背同样参与真实光照与受影。

2. **Blinn-Phong 光照与 `PCFSoftShadowMap`（`1024×1024`）**
   - 场景配置随效价 `v` 游走的主方向光 `THREE.DirectionalLight`（`position = (0.45 + 0.80 * v + 0.16 * sin(t * 0.43), 1.55 - 0.20 * v, 3.10)`，色值 `#dce9f7` → `#ffebd0`，`intensity = 1.85 + 0.45 * v`）与柔和半球补光 `THREE.HemisphereLight`（`intensity = 2.15`，天光 `#e6eff8` → `#fff8ed`，地光 `#ebdfd0`）。
   - 渲染器启用 `THREE.PCFSoftShadowMap`，主光阴影贴图分辨率 **`1024×1024`**，正交阴影视锥 `[-2.2, 2.2] × [-1.8, 1.8]`，`near = 0.5`、`far = 7.5`、`bias = -0.0006`、`normalBias = 0.018`、`radius = 2.6`、`intensity = 0.72`。
   - 每层纸艺均挂载 `customDepthMaterial`（`paperDepthVertex` 复用 `paperDeformChunk` 并与主材质共享 uniform 引用；`paperDepthFragment` 在 `alpha * turnFade * liftFade < 0.25` 时 `discard`，输出 `packDepthToRGBA(fragCoordZ)`），使前景剪影与翻起书页向后层和书壳投射实时动态软阴影。
   - 主材质开启 `lights: true`、`shadowSide = THREE.DoubleSide`，经 `THREE.UniformsUtils.merge([THREE.UniformsLib.lights, customUniforms])` 合并光照 uniform（随后重新绑定共享 `va` 与贴图引用），在片元中直接调用 Three.js 原生 `getShadow(...)` 获取 `shadowFactor = 1.0 - shadowVis`，按以下公式合成：

   | 光照/情绪项 | 真实着色器公式（`shaders.ts`） | 视觉效果 |
   |---|---|---|
   | 半球环境光 | `mix(coolBot↔warmBot, coolTop↔warmTop, 0.5 * N.y + 0.5)` | 保持水彩明朗通透，避免背光面发黑 |
   | 兰伯特漫反射 | `lightCol * max(dot(N, L), 0.0) * 0.56 * mix(vec3(1.0), shadowTint * 0.28, shadowFactor)` | 随曲面法线与硬件软阴影产生温润明暗层次 |
   | 纸面高光 | `lightCol * pow(max(dot(N, H), 0.0), 28.0) * (0.12 + 0.04 * v) * mix(1.0, 0.20, shadowFactor)` | 模拟铜版/棉纸翻动时的细腻柔和光泽 |
   | 边缘轮廓光 | `lightCol * pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.07` | 勾勒立起纸片边缘层次 |
   | 情绪色温乘子 | `mix(vec3(0.78, 0.89, 1.04), vec3(1.05, 0.95, 0.83), v)` | 冷蓝阴雨自然过渡到暖金纸光 |
   | 柔光辉光 | `exp(-6.0 * dot(lightSpot, lightSpot)) * (0.06 + 0.32 * v) * (1.0 + 0.14 * sin(clockTime * (0.7 + 2.0 * a)))` | 随唤醒度脉动的柔光光晕 |
   | 薄雾与暗角 | `mist = (1.0 - v) * (0.09 + 0.06 * sin(...))`；暗角 `1.0 - (0.10 + 0.36 * (1.0 - v) + 0.15 * a) * smoothstep(0.08, 0.58, dot(q, q))` | 低效价收束水雾感，高效价视野明亮开阔 |

```text
伪代码：paperVertex + paperFragment 真三维变形、法线与阴影管线
1. // 顶点阶段（paperDepthVertex 共享 deformPoint）
   p      ← deformPoint(position.xy, uv)       // 浮雕 + 透视补偿 + 中缝凹陷 + 铰链立起 + 柱面卷曲
   pU, pV ← deformPoint(lp + du*sU, uv + dU), deformPoint(lp + dv*sV, uv + dV)
   N_obj  ← normalize(cross((pU - p)*sU, (pV - p)*sV))
   wPos   ← modelMatrix * vec4(p, 1.0);  vWorldNormal ← normalize(mat3(modelMatrix) * N_obj)
   输出 vDirectionalShadowCoord[0]（供硬件阴影采样）与 gl_Position
2. // 阴影深度 pass（customDepthMaterial）
   if alpha * turnFade * liftFade < 0.25: discard
   gl_FragColor ← packDepthToRGBA(0.5 * z/w + 0.5)
3. // 片元光照与阴影合成（paperFragment）
   albedo ← gl_FrontFacing ? ink.rgb : mix(ink.rgb, warmBackPaper, 0.80)
   N      ← gl_FrontFacing ? normalize(vWorldNormal) : -normalize(vWorldNormal)
   shadow ← 1.0 - getShadow(directionalShadowMap[0], ..., vDirectionalShadowCoord[0])
   color  ← albedo * moodTint * (hemiAmbient + lambertDiffuse(N, L, shadow))
            + blinnPhongSpec(N, H, 28.0, shadow) + rimLight(N, V)
   color  ← applyGlowMistVignetteAndGutterAO(color, va, clockTime, turn)
   gl_FragColor ← vec4(color * vTurnShade * (1.0 - pageShadow), alpha)
```

### 2.4 3D 空间体积粒子、渲染排序与资源生命周期

- **3D 空间体积粒子（`150` 颗，单 DrawCall）**：粒子分布在立体书前方三维体积 `x ∈ [-1.25, 1.25]`、`y ∈ [-0.85, 0.85]`、`z ∈ [0.16, 0.92]` 内（独立 `aSeed` 属性，开启 `depthTest: true`、`depthWrite: false`），经 `projectionMatrix * modelViewMatrix` 真实透视投影，并按深度执行点径衰减 `persp = 3.8 / max(1.0, -mvPosition.z)`（`gl_PointSize` 钳制于 `[2.0, 64.0]`）；配合边界淡出 `vFade = edgeX * edgeY * mix(0.72, 1.0, nz)`，片元延续低效价细雨丝 SDF ↔ 高效价旋转花瓣/暖光斑（`smoothstep(0.25, 0.75, va.x)`）的连续形变，行进速度为 `dt * (0.12 + 0.48 * va.y) * (1.45 - 1.22 * va.x)`。
- **渲染排序与深度写入**：仅 `bg` 背景层开启 `depthWrite: true`（前中景纸片开启 `depthTest: true` 并关闭 `depthWrite` 以正确叠加半透明边缘）；`renderOrder` 设为当前页 `10 + j`、翻出旧页 `20 + j`、三维粒子 `100`。
- **独立纹理缓存与异步竞态防护**：每次调用 `loadBook()` 先执行 `releasePages()` 释放旧书几何体、材质、`customDepthMaterial` 与纹理，并实例化全新的 `Map`。闭包捕获 `const cache = this.textures`，晚到的 `TextureLoader.load` 回调检测到 `cache !== this.textures` 即就地 `loaded.dispose()`。缓存键按 `('rgb:' | 'depth:') + url` 区分色彩空间（RGB 贴图设 `THREE.SRGBColorSpace`，深度图保持线性空间）；缺图或失败时安全回退纸底色或零浮雕位移。
- **DPR 限制与显存彻底释放**：`ResizeObserver` 动态更新画布并将像素比限制在 `Math.min(window.devicePixelRatio || 1, 2)`；`dispose()` 具有 `this.disposed` 幂等保护，依次释放纸页网格与 `customDepthMaterial`、粒子资源、`bookRig` 全部几何体/材质/程序化贴图、`keyLight.shadow.map`、执行 `renderer.dispose()` 与 `renderer.forceContextLoss()` 并移除 `<canvas>`。

### 2.5 VA 情绪空间到视觉参数的心理学与色彩学依据

系统将情绪表示为二维正交向量 `va = (v, a) ∈ [0, 1]²`，其视觉映射方向参照以下经典实证研究：

- **二维情绪空间建模**：Russell (1980) *A Circumplex Model of Affect* 提出情绪可沿“愉悦度/效价（Valence）”与“激活度/唤醒度（Arousal）”两个正交维度连续分布。因此系统避免仅做离散情绪贴图切换，而是以连续 `va` 坐标平滑插值驱动全部视觉与听觉参数。
- **亮度、饱和度与情绪维度**：Valdez & Mehrabian (1994) *Effects of Color on Emotions* 指出，较高的亮度（Brightness）通常与更高的愉悦度正相关，而较高的饱和度或强对比刺激往往提升唤醒度。据此，低效价阶段收紧暗角、压低整体明度并引入薄雾散射；随着 `v` 升高，主光辉光权重递增、暗角减弱，画面趋向明亮舒展。
- **冷暖色温与情感极性**：Ou et al. (2004) *A study of colour emotion and colour preference* 对色彩情感维度的定量分析表明，蓝青冷色调与偏低温度感/沉静或微凉感受相关，橙黄暖色调则与温暖、明朗情绪显著正相关。因此色温乘子随 `v` 由冷青蓝向暖琥珀过渡，粒子同步在冰蓝细雨与暖金光斑/花瓣间形变。

> **参数性质说明**：上述文献仅用于约束映射的**单调方向**（如冷→暖、暗→亮、急→缓）。着色器中的具体数值系数（如色温乘子端点、柔光衰减系数、薄雾振幅、暗角权重与粒子速度公式）是在该方向约束下，面向水彩剪纸插画风格经视觉观感标定得到的工程参数；本项目未开展大规模用户心理量表实验。

---

## 3. 后端生成管线与图像处理算法

后端位于 [main.py](../backend/main.py)、[books.py](../backend/books.py)、[cloud.py](../backend/cloud.py) 与 [generate_presets.py](../backend/generate_presets.py)，使用 FastAPI + Uvicorn + Pydantic + Pillow + NumPy 构建。

### 3.1 预设读取与在线生成时序图

```mermaid
sequenceDiagram
    participant U as 浏览器前端
    participant V as Vite /api 代理
    participant F as FastAPI (main.py)
    participant B as books.py 校验与改写
    participant C as cloud.py 分层管线
    participant S as 云端故事与插画生成服务
    participant D as 本地磁盘 (assets/)

    rect rgb(246, 242, 233)
    Note over U,D: 流程 A：读取离线预设
    U->>V: GET /api/presets/{preset_id}
    V->>F: 转发同源请求
    F->>F: ID 正则校验 [a-zA-Z0-9_-]+（非法返回 400）
    F->>B: read_book(presets/{id}, "presets")
    B->>D: 校验非符号链接并读取 book.json 与 PNG 存在性
    B-->>F: 改写 URL 为 /api/assets/presets/{id}/...
    F-->>U: 200 OK (BookDef JSON)
    U->>F: GET /api/assets/presets/{id}/layers/*.png
    F-->>U: 200 OK (StaticFiles image/png)
    end

    rect rgb(238, 244, 241)
    Note over U,D: 流程 B：POST /api/generate 在线生成（含 503 无密钥回落）
    U->>V: POST /api/generate { emotion_text }
    V->>F: 转发同源请求
    F->>F: Pydantic 校验去空白长度 1–500（非法返回 422）
    F->>C: 读取 backend/.env 与环境变量
    alt 未配置 LLM_API_KEY 或 IMAGE_API_KEY
        F-->>U: 503 未配置云端生成 API Key
        U->>U: matchOfflinePreset 匹配本地主题
        U->>F: 回落调用 GET /api/presets/{matched_id}（离线则用打包资源）
    else 已配置完整密钥
        C->>S: POST /chat/completions 生成 4 页分镜 JSON
        S-->>C: 返回 title / theme / character / 4 页 Story
        C->>C: Story 严格校验 + check_pages 阶段顺序校验
        C->>D: 创建 .building-* 临时目录
        loop 第 1 至 4 页
            C->>S: POST /images/generations（n=1）
            S-->>C: 返回 b64_json 或可信 HTTPS URL
            C->>C: image_bytes 校验（白名单 / 禁重定向 / <=24MB）
            C->>C: split_scene 自动分层 + 遮挡补底 + 深度合成
            C->>D: 写入 layers/p{n}_{bg,mg,fg,depth}.png
        end
        C->>B: save_book 写入相对路径 book.json 并执行 read_book 自检
        alt 任意步骤超时 / 失败 / 数据非法
            C->>D: 退出 TemporaryDirectory 自动清理 .building-*
            F-->>U: 返回 504（超时）或 502（网络/数据异常）
            U->>U: 自动回落至离线预设并展示温和提示
        else 全部校验通过
            C->>D: folder.rename 原子移入 assets/generated/gen_{uuid}/
            F-->>U: 200 OK（URL 已改写为 /api/assets/generated/{id}/...）
        end
    end
    end
```

### 3.2 `generate_presets.py` 离线剪纸插画生成与深度合成

脚本随库内置 3 套正式疗愈主题（每套 4 页，`1200 × 800`；另保留 `mock_book` 验证示例，尺寸 `480 × 320`）。脚本采用确定性随机种子（`random.Random(100 * theme + n)` 与 `np.random.default_rng(n + theme * 10)`），只补建缺失的预设目录，已有目录直接跳过，并通过临时目录完成后再 `rename` 发布。

- **分层矢量剪纸绘制**：使用 Pillow 绘制 `bg`（RGB）、`mg`（RGBA）与 `fg`（RGBA）三层。背景以天空渐变、`sin/cos` 组合波浪远山、柔光日月星云构成；中景绘制主角与主题建筑（小兔与林地、小船与灯塔光束、蘑菇伞小鸭与雨丝）；前景绘制海浪弧线或花草剪影。合成输出时对每层 RGB 叠加均值为 `0`、标准差为 `3` 的高斯纸纹噪点并裁剪至 `[0, 255]`。
- **灰度深度合成**：先生成 `Image.linear_gradient("L")` 缩放到 `1200 × 800` 并缩放系数 `0.35`（远景基值约 `0–89`）；随后利用 `mg` 与 `fg` 的 Alpha 遮罩分别贴入深度常数 `155` 与 `242`（近亮远暗）；最后经 `GaussianBlur(3)` 柔化过渡边缘，输出 `p{n}_depth.png`。

| 预设 ID | 书名 | 主题 | 分辨率 | 4 页效价 `valence`（共情→希望） | 4 页唤醒度 `arousal`（共情→希望） |
|---|---|---|---|---|---|
| `breath` | 《山谷慢慢呼吸》 | 焦虑舒缓 | `1200 × 800` | `0.21 → 0.38 → 0.61 → 0.86` | `0.85 → 0.61 → 0.39 → 0.32` |
| `harbor` | 《灯塔留了一盏灯》 | 孤独陪伴 | `1200 × 800` | `0.21 → 0.38 → 0.61 → 0.86` | `0.20 → 0.25 → 0.43 → 0.56` |
| `sunshower` | 《雨停在蘑菇伞上》 | 雨后放晴 | `1200 × 800` | `0.21 → 0.38 → 0.61 → 0.86` | `0.63 → 0.44 → 0.41 → 0.64` |
| `mock_book` | 《呼出一口长气》 | 焦虑舒缓（验证示例） | `480 × 320` | `0.25 → 0.40 → 0.60 → 0.85` | `0.70 → 0.55 → 0.45 → 0.35` |

### 3.3 `cloud.py` `split_scene` 自动分层与遮挡补底算法

当云端生成接口返回单张平面插画时，`split_scene()` 在普通 CPU 上通过轻量图像处理将其切分为具备 2.5D 视差条件的 `bg` / `mg` / `fg` 三层图与近似深度图：

1. **尺寸与格式校验**：仅允许 `PNG` / `JPEG` / `WEBP`，校验总像素 `<= 16,000,000` 且最小边 `>= 64`，转 RGB 并经 `ImageOps.fit` 统一规格为 `1200 × 800`。
2. **高斯模糊纵向梯度边缘检测**：转灰度并执行 `GaussianBlur(6)` 抑制纸纹与笔触高频噪声，再计算纵向一阶绝对梯度 `edge = |∂gray / ∂y|`。
3. **正弦先验带最优轮廓分割**：在 `level ∈ {0.38, 0.77}` 两条高度基准附近构造低频正弦先验中心线 `center(x) = h * (level + 0.04 * sin(x / 105 + level * 10))`。对每列 `x` 最大化目标得分 `score(y, x) = min(edge(y, x), 6) - ((y - center(x)) / 35)²`（梯度上限截断为 `6` 以防孤立强边缘拉偏轮廓）。
4. **41 px 均值滤波平滑**：对提取出的轮廓曲线做两侧 `edge` 填充 `20` 像素，再与长度为 `41` 的均匀核卷积（`mode="valid"`）并取整，生成自然顺滑的横向剪纸切线 `cuts[0]`、`cuts[1]`。
5. **90 px 镜像延展遮挡补底**：对 `bg`（`i = 0`）与 `mg`（`i = 1`）两层，在前层即将遮挡的 `cuts[i]` 下方最多 `90 px` 区间内执行纵向镜像采样 `rows = min(y, cuts[i] - min(max(y - cuts[i], 0), 90))`，用切线上方的像素倒映填补被遮挡带，减少指针视差移动时露出的透明破缝。
6. **羽化 Alpha 与深度图合成**：`mg` / `fg` 层以 `mask = (y >= cuts[i - 1])` 经 `GaussianBlur(1)` 生成柔和透明边缘；灰度深度图初始化为纵向渐变 `y / h * 80`，每层在掩膜区域叠加 `+85`，最终经 `GaussianBlur(3)` 柔化保存。

```text
伪代码：split_scene(raw, directory, number)
1. 验证格式 ∈ {PNG, JPEG, WEBP}，像素数 ≤ 16,000,000 且 min(w,h) ≥ 64
2. frame ← ImageOps.fit(RGB(raw), (1200, 800))
3. gray  ← GaussianBlur(Grayscale(frame), radius=6)
4. edge  ← |gradient_y(gray)|
5. cuts  ← []
   for level in [0.38, 0.77]:
     center ← h * (level + 0.04 * sin(x / 105 + level * 10))
     score  ← min(edge, 6) - ((y - center) / 35)^2
     curve  ← argmax_y(score)
     smooth ← convolve_valid(pad_edge(curve, 20), ones(41) / 41)
     cuts.append(int(smooth))
6. depth ← broadcast(y / h * 80, (h, w))
7. for i, name in [(0, "bg"), (1, "mg"), (2, "fg")]:
     if i < 2:
       rows  ← min(y, cuts[i] - min(max(y - cuts[i], 0), 90))
       layer ← frame[rows, x]            // 90px 纵向镜像补底
     else:
       layer ← copy(frame)
     if i > 0:
       mask  ← (y >= cuts[i - 1])
       depth ← depth + mask * 85
       layer.alpha ← GaussianBlur(mask * 255, radius=1)
     save(layer, p{number}_{name}.png)
8. save(GaussianBlur(uint8(depth), radius=3), p{number}_depth.png)
```

### 3.4 契约校验、安全边界与原子落盘回滚

- **Pydantic 严格校验**：`books.py` 中 `Record` 基类开启 `ConfigDict(strict=True, str_strip_whitespace=True, str_min_length=1)`；颜色强制匹配 `^#[0-9a-fA-F]{6}$`；`valence` / `arousal` 限定 `[0, 1]`；`check_pages()` 强制 4 页顺序为 `(1,'共情')` 至 `(4,'希望')`；每页图层强制为 `('bg', 0)`、`('mg', 0.5)`、`('fg', 1)`；`Input.emotion_text` 限制 `max_length=500`（去首尾空白后 `1–500` 字符）。
- **路径穿越防护**：预设与生成编号均须匹配 `^[a-zA-Z0-9_-]+$`；`read_book()` 拒绝符号链接目录/文件，拦截前导 `/`、`..` 分段及 `\ : \0` 字符，并通过 `path.resolve().is_relative_to(folder.resolve())` 确保目标文件位于绘本目录内部；`Assets(StaticFiles)` 子类在响应前额外拦截请求路径中的 `..` 分段与反斜杠 `\`，越界一律返回 `404`。异常详情不向客户端泄露服务器本机路径。
- **SSRF 防护与 24 MB 上限**：`cloud.py` 的 `call()`（超时 `(10, 150) s`）与 `image_bytes()`（超时 `(10, 60) s`）均关闭自动重定向 `allow_redirects=False`；远程图片 URL 仅接受 `https` 协议、无用户名、端口为默认 `443` 或空、且主机名命中 `.env` 中 `IMAGE_HOSTS` 白名单；`b64_json`（解码前校验长度 `<= LIMIT * 4 // 3` 且 `validate=True`）及流式下载（按 `65,536` 字节分块累加）均受 `LIMIT = 24 * 1024 * 1024`（24 MB）硬上限约束。
- **临时目录原子切换与回滚**：`generate()` 在 `assets/` 下创建 `.building-*` 临时目录写入全部 4 页分层图与相对路径版 `book.json`，经 `save_book()` 落盘并调用 `read_book()` 自检完整无误后，才执行 `folder.rename(root / "generated" / book_id)` 原子切入正式目录；任何网络超时、上游异常或校验失败都会由上下文管理器自动清除临时目录，保证 `assets/generated/` 不留残缺文件。

### 3.5 单图自动分层（`split_scene`）的误差边界与改进方向

在线生成管线选用纯 NumPy 纵向梯度叠加正弦先验带的轻量算法，核心取舍在于遵守项目“普通笔记本可运行、不引入需高端独显的本地模型”的部署约束：CPU 端单张 `1200 × 800` 图像可在轻量依赖下快速完成切分，无需额外 GPU 显存。该方案的已知误差边界、已落实缓解手段及后续演进方向如下：

| 误差类型 | 产生原因 | 已落实的缓解手段 |
|---|---|---|
| 纵向跨带主体被横切 | 塔身、树干、人物等竖向物体同时穿过 `0.38` 或 `0.77` 先验高度带时，单调横向轮廓 `y = cuts[i](x)` 无法绕开主体 | 构图提示词 `STYLE` 显式约束“远山在上半部、主体居中、底部四分之一是近景植物”；`41 px` 均值滤波避免切口锯齿；离线预设 `generate_presets.py` 则直接从矢量分层绘制输出无误差 Alpha 遮罩与深度 |
| 强背景纹理干扰轮廓 | 纸纹、繁杂云边或高对比树影可能产生局部异常高梯度 | 先做 `GaussianBlur(6)` 抑制高频噪点，并对梯度幅值截断 `min(edge, 6)`，再配合二次先验惩罚 `((y - center) / 35)²` 稳定轮廓走向 |
| 视差移动时露底/硬边 | 单图切分后前层背后的像素缺失，横向视角偏移会暴露空洞或硬台阶 | 对 `bg` / `mg` 在切线下方执行最多 `90 px` 纵向镜像延展补底；前中景 Alpha 经 `GaussianBlur(1)` 羽化；渲染端再叠加边缘 `smoothstep` 衰减 |
| 近似深度缺少精细凹凸 | 深度图由纵向渐变 `y / h * 80` 与两层阶跃 `+85` 合成，无法还原物体表面真实连续起伏 | 深度图统一经 `GaussianBlur(3)` 柔化，避免顶点位移形成尖锐折断；在线模式下将其作为分层立体基面配合三维光照与投影使用 |

- **后续演进方向**：若部署环境具备稳定外部计算资源，可在 `cloud.py` 中保留可插拔接口，按配置接入云端单目深度估计与语义前景抠图服务，直接替换 `split_scene` 生成的 `depth` 灰度图与 `mg` / `fg` Alpha 掩膜，而无需改动 `book.json` 契约或前端 `PopUpBookEngine`。

---

## 4. 交互界面与视听反馈实现

前端交互层位于 [index.html](../frontend/index.html)、[App.tsx](../frontend/src/App.tsx) 与 `frontend/src/ui/` 目录，在严格不改动 `PopUpBookEngine` 签名的前提下实现三页式阅读交互、二维情绪控制、Web Audio 实时合成、浏览器语音旁白及离线绘本回落策略。

### 4.1 三页架构与引擎生命周期封装

- **入口与路由同步**：`index.html` 设置标题“纸间光景 · 情绪疗愈 2.5D 动态立体绘本”、主题色 `#F6F2E9` 及内联 SVG 翻开书本图标。`App.tsx` 顶层包裹 `ErrorBoundary` 防止运行时白屏，维护 `home`、`presets`、`reader` 三视图与 URL Hash（`#/`、`#/presets`、`#/read/<id>`）双向同步，支持直接带 ID 刷新进入。启动时并行调用 `checkHealth()` 与 `fetchPresets()`，并在顶部导航栏呈现 `服务已连接` / `离线模式` 状态标签。阅读模式下根容器 `.app-shell--reader` 动态绑定 `--page-bg` 与 `--page-accent`，触发多层水彩晕染与 `0.9s ease` 过渡。
- **情绪倾诉首页（`HomeView.tsx`）**：两栏暖纸布局，左侧提供 `1–500` 字情绪输入框与字数统计、3 条可点选的心情例句（焦虑/孤独/低落），右侧嵌入 `EmotionPad`；主按钮调用 `generateBookOrFallback()` 提交请求，底部列出 3 套离线典藏快捷入口卡片（后端封面图加载失败时经 `onError` 自动回退至前端预打包图片）。
- **离线典藏页（`PresetsView.tsx`）**：展示 `breath`、`harbor`、`sunshower` 三套精选绘本。封面由真实 `p4_bg.png`、`p4_mg.png`、`p4_fg.png` 叠合而成，指针移动时按三层不同位移系数（`4/3 px`、`9/6 px`、`16/10 px`）及缩放（`1.05 / 1.07 / 1.09`）实现轻量 CSS 2.5D 视差；卡片内置四阶段色彩演变条与导语。若 `/api/presets` 返回了 `mock_book`，页脚低调提供打开开发示例绘本的入口。
- **立体阅读页（`ReaderView.tsx`）**：顶部工具栏集成返回典藏、三套预设快捷切换、参数透视开关与全屏按钮；会话含 `notice` 时展示可关闭的暖米色提示条 `.notice-banner`。主体左侧放置 `BookStage`、四阶段书签式进度条与上/下一页按钮，右侧为衬线故事卡片（换页更新 `key` 触发 `0.34 s` 的 `story-page-in` 淡入微上浮动画）、`2×2` 音画与放映控制区以及紧凑版 `EmotionPad`。
  - **自动放映**：开启后每页停留约 `7000 ms`（底部显示 `.autoplay-bar` 细进度条）；若同时开启旁白，则等待朗读结束后再停留 `1000 ms`（最长 `15000 ms` 兜底）；到第 4 页、手动翻页或切换绘本时自动结束。
  - **完整快捷键**：`←` / `→` 翻页、`Space` 暂停或继续渲染、`1`–`4` 跳转对应阶段页、`R` 恢复本页默认情绪、`F` 切换全屏（输入框聚焦或按下修饰键时自动忽略）。
- **渲染引擎安全封装（`BookStage.tsx`）**：挂载时仅构造一次 `new PopUpBookEngine(container, initialBook)`（构造函数内部已调用 `loadBook`），切换绘本时复用 `loadBook()` 不重建 WebGL 上下文，`page`、`va`、`paused` 变化分别同步 `goToPage()`、`setEmotionVA()`、`stop()`/`start()`；兼容 React 19 StrictMode，卸载时执行 `stop()` 与 `dispose()`。启动前执行 `canUseWebGL()` 能力检测并包裹 `try/catch`，不支持 WebGL 时降级为 CSS 多层 2.5D 视差与冷暖渐变叠加舞台。
  - **提示淡出与全屏放映 HUD**：操作提示条在指针首次移入画布或 `3.5 s` 后自动淡出，避免长时间遮挡画面左下角；进入全屏模式时在舞台底部呈现半透明 `.book-stage__fs-hud` 放映条，展示当前页码/阶段、诗句、上一页/下一页与退出全屏按钮（非全屏默认隐藏）。

### 4.2 Russell 2D VA 情绪画板与联动机制

`EmotionPad.tsx` 提供可交互的二维效价-唤醒度坐标面板：

- 四象限标注为 `焦虑紧绷`（左上）、`明朗雀跃`（右上）、`低落孤单`（左下）、`宁静安稳`（右下）。角标缩小至 `0.66rem`（紧凑模式 `0.62rem`）并贴边外移（`z-index: 1`），拖拽圆点置于 `z-index: 3`，确保在 `V 0.21, A 0.85` 等角落坐标时文字与圆点互不遮挡。
- 交互区采用 Pointer Events + `setPointerCapture` + `touchAction: 'none'`，兼顾鼠标与触控屏拖拽，坐标量化至 `0.00–1.00`（步进 `0.01`），与下方 `效价 Valence`、`唤醒度 Arousal` 滑块保持 1:1 双向同步。
- `describeEmotionAtmosphere()` 将坐标映射为 9 段中文氛围描述（如 `细雨微凉 · 紧绷`、`深蓝夜海 · 孤单`、`晴日纸窗 · 明朗`、`暖阳花瓣 · 轻盈`）。
- 阅读页采用 `compact` 紧凑模式并标注 `跟随本页` / `手动调节` 状态，可点按 `恢复本页情绪`；翻页时自动恢复为目标页默认 VA，手动拖拽时实时联动 WebGL 着色器、GPU 粒子、`HealingAudioEngine` 音色与 `RenderInspector` 面板指标。

### 4.3 Web Audio API 空间混响环境音与翻页音效

`audioEngine.ts` 实现零外部音频依赖的 `HealingAudioEngine`，所有 Web Audio API 调用均以 `try/catch` 保护无音频上下文环境：

- **程序化室内木质卷积混响（`ConvolverNode`）**：生成约 `1.85 s` 立体声去相关粉红噪声脉冲响应（含 `12 ms` 预延迟、`(1 - t)^2.75` 指数衰减、逐样本一阶低通柔化金属感，以及左右声道非对称早期反射：`19/37/61 ms` 与 `23/43/67 ms`）。干湿混合总线按 `68%` 干声 + `32%` 湿声（湿声再过 `1950 Hz` 低通）输出。
- **粉红噪声雨/风双层**：启动时生成 4 秒双声道循环粉红噪声（Paul Kellet 滤波系数）。一路经 `bandpass`（`1480 Hz`, `Q = 0.65`）模拟细雨，增益目标 `max(0.01, (1 - v) * (0.24 + 0.11a))`；另一路经 `lowpass`（`260 + 340v + 180a Hz`, `Q = 0.85`）叠加 `0.085 Hz` 正弦 LFO（深度 `135`）模拟暖风，增益 `0.055 + 0.16v + 0.035a`。
- **双层合唱和弦衬底**：`Dm9 / Am7`（`146.83 / 220.0 / 261.63 / 329.63 Hz`）与 `Cmaj9`（`130.81 / 196.0 / 246.94 / 293.66 Hz`）经正余弦等功率权重 `cos(v·π/2)` / `sin(v·π/2)` 交叉淡化，每个和弦音叠加 `±4 cents` 失谐对（正弦波 + 三角波）增加合唱厚度，再过低通滤波（`460 + 520v + 260a Hz`）柔化。
- **双泛音电钢/竖琴拨奏（`playPluck()`）**：低效价（`v < 0.48`）取小调/五声音阶，高效价切至利底亚音阶（`v > 0.68` 随机升八度）；单音由基频正弦波、二次泛音三角波（失谐 `+2.5 cents`）及约 `18 ms` 窄带粉红噪声毛毡木槌瞬态组成，采用两段指数衰减（`14 ms` 起音 → `240 ms` 降至 `0.42×` → `2.75 s` 衰减），带轻度立体声声像分布（`±0.23`）并额外发送 `36%` 至混响总线。拨奏间隔 `baseMs = 3150 - 1900 * a` 加随机抖动（下限 `900 ms`）。
- **卡纸翻页音效（`playPageTurnSound()`）**：翻页且疗愈音乐开启时，复用粉红噪声随机片段经 `bandpass`（`Q = 1.1`）在 `270 ms` 内扫频（`900 Hz` → `0.11 s` 升至 `2300 Hz` → `0.26 s` 回落至 `750 Hz`，峰值 `0.105`），按 `80%` 干声 + `22%` 湿声送入 `ConvolverNode` 模拟木质室内翻书质感。
- **防爆音与回收**：主增益 `0.85 s` 线性淡入至 `0.26`，`0.4 s` 线性淡出至 `0.0001` 并在 `450 ms` 后挂起；`dispose()` 断开全部缓存节点并释放缓冲区。

### 4.4 Web Speech API 中文旁白

`narration.ts` 封装 `NarrationController`，以浏览器原生 `window.speechSynthesis` 实现轻量朗读：

- 调用 `isSupported()` 检测运行环境，不支持时自动禁用按钮并提示而不抛错。
- 音色匹配优先级为 `zh-cn` → `zh-hans` → 任意 `zh` 前缀；默认 `rate = 0.88`、`pitch = 1.02` 以保持温和舒缓语速。
- 每次播报前调用 `synth.cancel()` 清除旧队列；开启旁白后切换页面自动朗读新页文案，退出阅读页时自动取消朗读。

### 4.5 503 与离线绘本回落策略

`api.ts` 严格只请求同源相对路径 `/api/...`，并为每类请求设置 `AbortController` 超时（健康检查 `3 s`、预设列表 `4 s`、单本预设 `6 s`、在线生成 `90 s`）。所有接口返回的绘本对象均通过 `isValidBookDef()` 客户端结构校验（4 页、`共情→接纳→转化→希望`、每页 3 层、`#RRGGBB` 色板与 `[0, 1]` VA）。

当 `POST /api/generate` 返回 `503`（未配置云端密钥）、`501`、`502`、`504`、`422` 或出现网络异常时，`generateBookOrFallback()` 不会抛错导致白屏，而是执行双级回落：

1. **主题关键词与坐标匹配（`offlinePresets.ts` `matchOfflinePreset`）**：
   - 优先关键词正则匹配：`breath`（`焦虑|紧张|压力|考试|失眠|睡不着|急|催|慌|喘|心跳|工作|作业|ddl|赶`）、`harbor`（`孤独|孤单|寂寞|一个人|想家|深夜|冷清|空虚|没人|安静|失联|漂泊`）、`sunshower`（`难过|委屈|失落|哭|雨|低落|疲惫|累|伤心|沮丧|郁闷|放晴|阴天`）。
   - 无关键词命中时按 VA 坐标回退：`arousal >= 0.58 && valence < 0.6` 归入 `breath`，`arousal < 0.45 && valence < 0.6` 归入 `harbor`，其余默认 `sunshower`。
2. **数据源降级与透明提示**：匹配主题 ID 后仍优先调用 `fetchPresetBook(matched.id)` 拉取后端预设；若后端不可达，则回退至 Vite `import.meta.glob('../../../assets/presets/*/layers/*.png', { eager: true, query: '?url', import: 'default' })` 预打包的本地静态资源并深拷贝改写 `BookDef`。阅读页顶部通过温和提示条如实区分“未配置密钥 / 上游超时 / 服务离线”等回落原因。

### 4.6 渲染参数透视面板

`RenderInspector.tsx` 默认收起以保持阅读沉浸感，点击“渲染参数透视”后展开并开启 `BookStage` 的按需 `requestAnimationFrame` 采样（最近 `48` 帧滑动窗口，每 `420 ms` 回调一次 `StageMetrics`；收起或暂停渲染时自动停止采样）。展示参数严格对齐新版 [shaders.ts](../frontend/src/graphics/shaders.ts) 与 [PopUpBookEngine.ts](../frontend/src/graphics/PopUpBookEngine.ts)：

- **管线与画布芯片**：真实显示 `WebGL 2`（或 `CSS 视差降级`）、`PerspectiveCamera 34°`、`PCFSoftShadowMap 1024²`、`Blinn-Phong`、画布物理像素尺寸 `width × height` 与当前 `DPR`。
- **实时性能、几何与光照指标**：FPS、帧耗时（ms）、单页纸层 `3 × 80×48`（`11,907` 顶点 / `23,040` 三角面）+ 精装书底座 `7` 网格（`300v / 178t`）、`150` 颗 3D 体积粒子（`v <= 0.25` 雨丝、`v >= 0.75` 光斑花瓣、区间内过渡）、Blinn-Phong 主光强度 `1.85 + 0.45v`、高光权重 `0.12 + 0.04v`、半球补光 `2.15`、色温乘子 `RGB`、柔光峰值、薄雾与暗角 `0.10 + 0.36(1 - v) + 0.15a`。
- **48 帧耗时折线图（纯 SVG）**：绘制最近 `48` 帧耗时曲线与 `16.7 ms`（60 FPS 基准）参考虚线。
- **3D 透视视锥与分层剖面图（纯 SVG）**：低频节流（`65 ms`）接收指针偏移，标出 `FOV 34°` 透视视锥、随 `v` 游走的 `DirectionalLight` 方向、`bg 0.082` / `mg 0.210` / `fg 0.337` 真实 3D 深度位置与精装书底座。
- **3 组情绪着色对照快照**：提供 `冷雨 · 低效价 (0.15, 0.80)`、`微光 · 过渡 (0.50, 0.45)`、`暖阳 · 花瓣 (0.90, 0.35)` 同行等高按钮，底部附当前页 `bg`、`mg`、`fg` 与灰度 `depth` 深度图缩略图（标注浮雕 `+0.064`、边缘 `0.12` 衰减、阴影强度 `0.72`）。

### 4.7 纸艺装帧视觉体系与移动端适配

`styles.css` 以棉纸底 `#f6f2e9`、深棉纸 `#ede7da`、象牙卡片 `#fcf9f3`、墨炭 `#2a2520`、胡桃灰 `#6b6156`、鼠尾草绿 `#3c6358` 与暖陶琥珀 `#c27a4e` 构建温暖低饱和的纸艺出版物视觉，背景叠加透明度 `0.038` 的 `200×200` 内联 SVG `feTurbulence`（`baseFrequency="0.78"`）纸纤维肌理；故事卡与控制卡采用微透羊皮纸玻璃质感（`backdrop-filter: blur(12px)`），全站采用本地中文字体栈（避免外部字体加载阻塞）。

- **去重复书脊与画廊裱框**：升级为真实 WebGL 3D 书壳与三维书脊后，`.book-stage` 移除了旧版纯 CSS 伪造的书页叠边阴影，`.book-stage__frame::after` 去掉纯 CSS 竖向中缝折痕改为极轻四周画框内影，避免出现“双书脊”；典藏页与首页封面继续保留左侧书脊压痕高光/暗线与悬停上浮阴影。
- **防溢出与触控滑页**：全局设置 `html, body { overflow-x: hidden; }` 及 `min-width: 0`，按钮、导航与滑块高度保持 `>= 40px`；`BookStage` 同时监听 Pointer Events 与 `onTouchStart` / `onTouchEnd` / `onTouchCancel`（配 `260 ms` 节流去重），确保真机触控与合成触摸事件均可稳定左右滑页（`|dx| >= 48` 且 `|dx| > |dy| * 1.4`）。
- **响应式断点**：`max-width: 960px` 将首页两栏、阅读两栏与透视面板转为单列，典藏网格转为双列；`max-width: 640px` 将导航条独立成行均分、预设卡与情绪快照按钮单列堆叠、控制按钮保持 `2×2` 网格、四阶段进度改为 `2×2` 网格、舞台比例切为 `4 / 3` 并隐藏桌面操作提示条。同时响应 `prefers-reduced-motion: reduce` 减弱过渡动效。

---

## 5. 实测验证结果与本地运行说明

### 5.1 环境版本与全栈实测汇总

下列实测数据均在**无独立/核心 GPU 的 Linux 容器环境（Chromium SwiftShader CPU 软件光栅化）**下采集，帧率仅代表软件光栅化基线，不代表真实硬件显卡性能。临时验证进程与截图均未进入代码仓库。

| 检查维度 | 环境 / 用例 | 实测结果 |
|---|---|---|
| 运行环境 | Python `3.12.16` | `fastapi 0.163.2`、`uvicorn 0.54.0`、`pydantic 2.14.3`、`requests 2.34.2`、`Pillow 12.3.0`、`numpy 2.5.5` |
| 前端与浏览器 | Vite `7.3.8` / React 19 / Three.js `0.180` / TypeScript | Playwright Chromium `159.0.8154.6`（SwiftShader WebGL 2.0 / OpenGL ES 3.0） |
| 前端类型检查与构建 | `cd frontend && npm run build`（`tsc --noEmit && vite build`） | `exit 0`，`111 modules transformed`，耗时 `3.33s`（产物：`dist/index.html` `1.35 kB`、`dist/assets/index-C-e4YmEb.css` `32.64 kB`、`dist/assets/index-BpqK2H6i.js` `800.88 kB`） |
| 离线契约校验 | `python3 tests/test_contract.py` | `PASS`（校验 4 套预设磁盘 JSON Schema 与全部图层/深度图相对路径存在性） |
| 后端接口回归 | `python3 tests/test_api.py` | `5/5 OK`（`7.171s`，覆盖 `test_presets`、`test_bad_book`、`test_input`、`test_generated`、`test_failures`） |
| 引擎接口契约 | `PopUpBookEngine.ts` vs `SPEC.md` 第 4 节 | 导出类型与全部类方法签名逐字一致 |
| Vite 同源代理联调 | `127.0.0.1:5173` → `127.0.0.1:8000` | `GET /api/health`、`GET /api/presets`、`GET /api/presets/breath` 均返回 `200`；无 Key 时 `POST /api/generate` 返回 `503` |
| 控制台健康检查 | 全流程 WebGL 2 / GLSL 渲染与交互 | **零 GLSL 编译错误、零 WebGL 警告、零 `pageerror`**（唯一 console error 为预期的 `POST /api/generate` `503` 响应） |

#### 真三维渲染与 `RenderInspector` 实测指标（SwiftShader 软渲染）

- **渲染管线与规格**：`WebGL 2`、`PerspectiveCamera 34°`、`PCFSoftShadowMap 1024²`、`Blinn-Phong`，画布物理像素 `686×429`、`DPR 1.00`。单页纸层 `3 × 80×48`（`11,907` 顶点 / `23,040` 三角面）+ 程序化精装书底座 `7` 网格（`300` 顶点 / `178` 三角面）+ `150` 颗 3D 体积情绪粒子。
- **软件光栅化帧率**：SwiftShader 软渲染实测约 `6 FPS`（帧耗时 `167.7 ms`）。
- **`VA = (0.90, 0.35)` 参数透视实测**：主光强度 `2.25`、高光权重 `0.16`、色温乘子 `1.02 / 0.94 / 0.85`、半球补光 `2.15`、柔光峰值 `0.348`、薄雾基准 `0.009`、暗角 `0.189`、粒子 `光斑花瓣 (1.00)`；48 帧耗时折线 SVG 与 3D 透视视锥剖面 SVG 均正常。
- **三维交互与多书切换（平均绝对像素差）**：3D 指针轨道视差 `18.33`；翻页 `1 → 3` 差值 `36.50`（含中段 3D 曲页实拍确认）；快照 `冷雨` vs `暖阳` 差值 `17.33`；`harbor`（第 1 页方差 `2462.12`、翻页差 `14.58`）；`sunshower`（第 1 页方差 `1823.54`、翻页差 `18.28`）；`503` 回落加载《山谷慢慢呼吸》（Canvas 方差 `2014.03`）。
- **独立验收页 `src/graphics/demo.html`**：`732×488` Canvas 像素方差 `1849.81`，翻页像素差 `14.89`，零报错。
- **视觉人工复核**：真三维透视比例和谐、亚麻精装书壳与叠层纸边自然、无双书脊、无阴影痤疮或发暗发灰、`harbor` 夜景通透清晰，桌面端快捷键行单行齐平。

#### 多断点移动端适配与真实触摸滑页

| 视口断点 | 首页 / 典藏页 / 阅读页溢出检查 | 阅读页 Canvas 方差 / 触摸滑页结果 |
|---|---|---|
| `360 × 780` | 均 `scrollWidth === 360`（零横向溢出） | `1946.42–1986.34` 区间内，渲染正常 |
| `375 × 812` | 均 `scrollWidth === 375`（零横向溢出） | 派发真实 `TouchEvent`：左滑 `dx = -209.28px`（第 1 页「共情」→ 第 2 页「接纳」，Canvas 差 `20.81`）；右滑 `dx = +209.28px`（返回第 1 页） |
| `430 × 932` | 均 `scrollWidth === 430`（零横向溢出） | `1946.42–1986.34` 区间内，渲染正常 |
| `768 × 1024` | 均 `scrollWidth === 768`（零横向溢出） | `1946.42–1986.34` 区间内，渲染正常 |

#### 真机独立 / 核显实测记录栏（提交前补填）

> 说明：上表为容器环境 SwiftShader CPU 软渲染数据。课程提交或答辩前，可在真实笔记本核显/独显浏览器中打开「渲染参数透视」面板记录以下指标：

| 测试设备 / GPU | 浏览器与分辨率 / DPR | 稳态 FPS / 平均帧耗时 (ms) | 翻页与拖拽体感备注 |
|---|---|---|---|
| 待填写（如：笔记本核显） | 待填写（如：Chrome / 1440×900 / DPR 2.0） | 待填写 | 待填写 |
| 待填写（如：独立显卡或移动端真机） | 待填写 | 待填写 | 待填写 |

### 5.2 本地运行与测试说明

在包含 `SPEC.md` 的仓库根目录准备 Python `3.10+` 与 Node.js 环境：

1. **启动后端服务（默认 `http://127.0.0.1:8000`）**：

   ```bash
   python3 -m pip install -r backend/requirements.txt
   python3 -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
   ```

2. **启动前端开发服务器（默认 `http://127.0.0.1:5173`，自动代理 `/api`）**：

   ```bash
   cd frontend
   npm install
   npm run dev -- --host 127.0.0.1 --port 5173
   ```

   - 若仅验证图形渲染引擎本身，可访问 `http://127.0.0.1:5173/src/graphics/demo.html`（优先读取 `/api/presets/mock_book`，后端未启动时自动回退至 Vite 本地资源）。
   - 生产构建检查：`cd frontend && npm run build`。

3. **运行自动化校验（仓库根目录）**：

   ```bash
   python3 tests/test_contract.py
   python3 tests/test_api.py
   ```

4. **可选：开启云端故事与插画生成服务**
   - 离线状态下无需任何密钥即可完整体验 3 套精选典藏绘本与离线绘本回落。
   - 如需启用实时生成，将 `backend/.env.example` 复制为本地 `backend/.env`（已被 `.gitignore` 忽略，严禁提交），填写兼容 `/chat/completions` 与 `/images/generations` 的 `LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL`、`IMAGE_API_KEY`、`IMAGE_BASE_URL`、`IMAGE_MODEL`；若生图接口返回临时 HTTPS 链接，还需在 `IMAGE_HOSTS` 中列出可信域名（逗号分隔）。
   - 每次在线生成约发起 1 次分镜请求与 4 次生图请求，产物自动原子落盘至 `assets/generated/gen_{uuid}/`，不进入版本库亦不混入预设列表。

---

## 6. 工程实现中的关键权衡与调试记录

开发和联调过程中遇到过几类比较典型的图形学与浏览器生命周期问题，下面记录最终保留下来的处理思路及背后的取舍。

### 6.1 从正交 `0.92` overscan 演进到透视补偿缩放 `1 - 0.088 * depth`

早期正交投影阶段在片元着色器里用 `pan = view * 0.009` 叠加 `0.92` 过扫描缩放，以防指针移到边角时 UV 越界触发 `ClampToEdgeWrapping` 拉伸条纹（代价是画面放大约 `1.087×`）。升级为真实 `PerspectiveCamera(34°)` 后，视差由 3D 轨道相机位移直接产生，片元采样恢复为简洁的 `coord = 0.5 + (st - 0.5) * crop`。取而代之的新问题是前/中景向 `+z` 弹出后会在透视下变大并探出精装书页边缘，因此改在 `paperDeformChunk` 中施加透视补偿缩放 `cardScale = mix(1.0, 1.0 - 0.088 * depth, popWeight)` 并微幅下沉，使立起的纸艺既保持立体层次又稳稳落在书框以内。

### 6.2 边缘深度位移为何保留 `0.12` `smoothstep` 衰减

在 `PlaneGeometry(2.10, 1.40, 80, 48)` 上，如果直接将 `relief` 高度施加给全部顶点，外圈顶点会随深度图边缘色阶骤升骤降而产生接缝或毛刺。`paperDeformChunk` 在采样后乘以边界衰减：

`edge = smoothstep(0.0, 0.12, min(min(cuv.x, 1.0 - cuv.x), min(cuv.y, 1.0 - cuv.y)))`

同时使主视觉网格与 `customDepthMaterial` 共享同一函数，既让纸页四周平滑贴合精装书底座边缘，也避免阴影贴图边缘产生多余漏光。

### 6.3 视差与情绪插值为何采用 `1 - exp(-k * dt)`

如果每帧写死 `view.lerp(pointer, 0.1)`，在 `144 Hz` 显示器上响应速度会是 `60 Hz` 的两倍多，而在无独显软渲染下又会显得发粘。`PopUpBookEngine.tick` 改成了与帧率无关的指数阻尼 `1 - Math.exp(-k * dt)`：视线跟随取 `k = 7`（半衰期 `ln(2)/7 ≈ 0.099 s`），情绪氛围插值取 `k = 4`（半衰期 `ln(2)/4 ≈ 0.173 s`），桌面颜色过渡取 `k = 3.5`。同时把 `dt` 截断在 `0.08 s` 上限，避免浏览器切后台再切回时，一个巨大的 `dt` 让翻页和粒子位置瞬间跳变。

### 6.4 React StrictMode 下为何必须显式 `dispose()` 与 `forceContextLoss()`

React 19 开发态的 StrictMode 会刻意执行一次“挂载 → 卸载 → 重挂载”来暴露副作用泄漏。浏览器单页可同时持有的 WebGL 上下文数量是有限的（常见 Chromium 实现约 8–16 个），如果在清理函数里只删掉 `<canvas>` 节点而不回收显存，频繁切路由或热更新很快就会报上下文丢失并出现黑屏。因此在 `BookStage.tsx` 的清理函数中成对调用 `engine.stop()` 与 `engine.dispose()`；引擎内部则用 `this.disposed` 防重入，依次解绑 `ResizeObserver` 和指针监听、释放纸页网格与 `customDepthMaterial`、粒子资源、3D 书壳 `bookRig` 几何体/材质/程序化贴图以及 `keyLight.shadow.map`，最后执行 `renderer.dispose()` 与 `renderer.forceContextLoss()` 并移除 DOM。同时挂载时不再重复调用 `loadBook()`（构造函数里已经调用过一次），减少一轮无效的纹理加载与销毁。

### 6.5 `loadBook()` 为何要用局部 `cache` 闭包隔离异步纹理

用户如果在弱网下连续快速切书，`THREE.TextureLoader.load()` 的回调顺序是不确定的。如果旧书的 PNG 在 `releasePages()` 执行之后才加载完成，回调若继续操作共享的 `this.textures` 或写进新书的 uniform，轻则造成已经 `clear()` 的贴图永远驻留显存，重则把上一本书的画面覆盖到当前页面。现在的做法是：每次 `releasePages()` 在释放完旧贴图后直接把 `this.textures` 指向一个全新的 `new Map()`，而 `loadBook()` 在启动时用局部变量 `const cache = this.textures` 捕获本批次引用。任何晚到的异步回调只要发现 `cache !== this.textures`，就当场执行 `loaded.dispose()` 自我回收，不会污染正在渲染的新绘本。
