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

渲染核心位于 [PopUpBookEngine.ts](../frontend/src/graphics/PopUpBookEngine.ts) 与 [shaders.ts](../frontend/src/graphics/shaders.ts)，采用 Three.js 驱动自定义 GLSL 顶点/片元着色器实现立体书视差、曲面翻页、前景铰链弹出、情绪调色与粒子氛围。

### 2.1 正交相机下的 2.5D 深度视差与 Relief 位移

引擎使用正交相机 `OrthographicCamera(-1, 1, 1, -1, 0.1, 100)`，相机位于 `z = 50`，每张纸层为覆盖 `[-1, 1] × [-1, 1]` 的平面网格。相比透视相机，正交投影避免远近缩放带来的边框畸变，系统改为在顶点着色器内将深度值沿视线方向斜切（shear）到屏幕平面 `p.xy`，在保持构图稳定的前提下呈现自然的 2.5D 纵深视差。

1. **边缘衰减与 Relief 浮雕高度（`paperVertex`）**
   - 边缘衰减系数防止深度偏移拉裂纸片四边：
     `edge = smoothstep(0.0, 0.12, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)))`
   - 采样灰度深度图并映射至 `[-0.5, 0.5]`，无深度图或纹理尚未加载完成时 `hasRelief = 0`，自动归零降级：
     `h = (texture2D(relief, uv).r - 0.5) * hasRelief * edge`
   - 图层基础深度叠加浮雕起伏（`depth` 取 `z_depth`：`bg = 0.0`、`mg = 0.5`、`fg = 1.0`，基础 `z` 对应 `0.00 / 0.14 / 0.28`，Relief 振幅最大 ±`0.0475`）：
     `p.z = depth * 0.28 + 0.095 * h`

2. **阻尼平滑视差与微呼吸偏移（`PopUpBookEngine.ts`）**
   - 监听画布 `pointermove` 事件将指针坐标归一化至 `[-1, 1]`；`pointerleave` / `pointercancel` 将目标归零。
   - 每帧计算截断时间步长 `dt = min((now - last) / 1000, 0.08)`（首帧 `dt = 0`），用帧率无关的指数阻尼函数平滑指针视角：
     `view.lerp(pointer, 1 - exp(-7 * dt))`
   - 组合指针视差与轻微呼吸正弦偏移：
     `viewOffset = (-0.18 * view.x, -0.16 * view.y + 0.014 * sin(clockTime * 1.4))`
   - 顶点着色器按深度与边缘衰减施加偏移：`p.xy += viewOffset * p.z * edge`。

3. **等比裁切与 Overscan `0.92` 防撕裂（`paperFragment`）**
   - 根据图片原始宽高比与舞台宽高比 `aspect` 计算 `ratio = (image.width / image.height) / aspect`，得到等比覆盖裁剪系数 `crop = (min(1, 1/ratio), min(1, ratio))`。
   - 叠加片元级微平移 `pan = view * 0.009`，采用 `0.92` 过扫描缩放（Overscan）：
     `coord = 0.5 + (st - 0.5 + pan) * crop * 0.92`
   - 通过将采样框向内收缩 8%，确保在最大指针位移下 UV 仍落在有效纹理区域内，避免边缘拉伸或黑边撕裂。
   - 背景层（`base > 0.5`）与 `page.palette.bg` 纸底色混合并强制 `alpha = 1.0`；中景与前景层在 `ink.a < 0.001` 时执行 `discard`。当贴图未就绪（`ready = 0`）时，背景层平滑显示纯纸底色，不阻塞动画循环。

### 2.2 立体书三维翻页曲面变形与底部铰链立起

翻页动画由“旧页三维曲面翻卷”和“新页前景剪纸绕底边立起”两段协同动作构成，使用统一归一化平滑函数 `smooth(x) = smoothstep(x, 0, 1)`。

1. **前景剪纸底部铰链立起（`fg` 层，`j === 2`）**
   - 旧页及新页的 `bg`、`mg` 层始终保持 `lift = 1`；新页的 `fg` 层在翻页开始 `0.31 s` 后启动延迟弹出，历时 `0.78 s`（`1.09 s` 处完全直立）：
     `lift = (old || j !== 2) ? 1 : smooth((elapsed - 0.31) / 0.78)`
   - 绕纸片底边 `y = -1` 执行 `0° → 90°` 铰链旋转：
     - `angle = lift * 1.5707963`
     - `p.z += (p.y + 1.0) * cos(angle)`
     - `p.y = -1.0 + (p.y + 1.0) * sin(angle)`

2. **双向书脊镜像、波动弯折角与柱面映射**
   - 翻页进度 `turn = smooth(elapsed / 0.85)`，`turn >= 1` 时清空 `outgoing = 0`；方向因子 `direction = (currentPage > outgoing) ? 1 : -1`。正向翻页书脊在左侧（`p.x = -1`），反向翻页自动镜像至右侧（`p.x = +1`）。
   - 统一书脊参数 `u ∈ [0, 1]`（`u = 0` 为书脊，`u = 1` 为自由边）：
     `u = 0.5 + 0.5 * direction * p.x`
   - 波动包络 `wave = sin(turn * 3.14159265)`，在起止帧归零、半翻状态达峰值 `1.0`。
   - 非均匀弯折角（自由边超前，上下边缘产生纸面拱曲）：
     `theta = turn * 3.14159265 + wave * (0.36 * u - 0.22 * p.y + 0.11 * p.y * p.y)`
   - 以 `radius = 2.0 * u * aspect` 进行柱面映射并修正画布宽高比：
     - `p.x = direction * (-1.0 + radius * cos(theta) / aspect)`
     - `p.z += radius * sin(theta)`
   - 翻页期间附加轻盈上浮与微微张开：`p.y *= 1.0 + 0.075 * wave * u`，`p.y += 0.055 * wave * u`。

3. **折痕明暗、书脊压暗、落页阴影与纸背着色**
   - 顶点折痕明暗与自由边高光：
     `shade = 1.0 - wave * (0.22 + 0.25 * sin(5.0 * u - 4.0 * turn)) + wave * 0.38 * smoothstep(0.83, 1.0, u)`
   - 片元书脊压暗（`spine = 0.5 + direction * (st.x - 0.5)`）：
     `color *= 1.0 - 0.12 * exp(-45.0 * spine) * sin(turn * 3.14159265)`
   - 落页阴影：新页在旧页翻过期间接收阴影 `shadow = (!old && outgoing) ? 0.32 * (1.0 - turn) : 0`，最终输出 `color * shade * (1.0 - shadow)`。
   - 双面纸背着色：材质启用 `side: THREE.DoubleSide` 与 `forceSinglePass = true`；背面片元触发 `if (!gl_FrontFacing) color = mix(color, vec3(0.94, 0.89, 0.77), 0.76);`，呈现 76% 暖米纸背与 24% 透印墨色的纸艺质感。

```text
伪代码：paperVertex 立体书铰链与翻页变形
输入：顶点 position (x, y, 0), uv, depth, hasRelief, reliefMap, lift, turn, direction, aspect, viewOffset
1. edge  ← smoothstep(0.0, 0.12, min(uv.x, 1-uv.x, uv.y, 1-uv.y))
2. h     ← (sample(reliefMap, uv).r - 0.5) * hasRelief * edge
3. p     ← position;  p.z ← depth * 0.28 + 0.095 * h
4. // 前景绕底边 y = -1 从水平立起至直立
   angle ← lift * (π / 2)
   p.z   ← p.z + (p.y + 1.0) * cos(angle)
   p.y   ← -1.0 + (p.y + 1.0) * sin(angle)
5. // 双向书脊镜像与柱面弯曲
   u     ← 0.5 + 0.5 * direction * p.x
   wave  ← sin(turn * π)
   theta ← turn * π + wave * (0.36 * u - 0.22 * p.y + 0.11 * p.y^2)
   r     ← 2.0 * u * aspect
   p.x   ← direction * (-1.0 + r * cos(theta) / aspect)
   p.xy  ← p.xy + viewOffset * p.z * edge
   p.z   ← p.z + r * sin(theta)
   p.y   ← p.y * (1.0 + 0.075 * wave * u) + 0.055 * wave * u
6. // 折痕明暗与自由边高光
   shade ← 1.0 - wave * (0.22 + 0.25 * sin(5.0 * u - 4.0 * turn))
           + wave * 0.38 * smoothstep(0.83, 1.0, u)
输出：gl_Position ← MVP * vec4(p, 1.0), varying shade, varying st=uv
```

### 2.3 Russell VA 情绪空间驱动着色与单 Shader GPU 粒子系统

引擎以 Russell 效价-唤醒度（Valence–Arousal）二维空间 `va = (v, a) ∈ [0, 1]²` 驱动整本书的光影氛围与粒子形态。运行时经 `va.lerp(target, 1 - exp(-4 * dt))` 平滑过渡；调用 `loadBook()` 切书时直接 `va.copy(target)` 避免跨书闪烁；`setEmotionVA()` 对非有限值做忽略并将有效输入钳制在 `[0, 1]`。

| 视觉维度 | 真实着色器/引擎公式 | 低效价（冷抑 / 紧绷）→ 高效价（暖悦 / 舒展）效果 |
|---|---|---|
| 色温矩阵（`paperFragment`） | `ink.rgb * mix(vec3(0.69, 0.86, 1.12), vec3(1.16, 0.96, 0.74), v)` | 冷青蓝偏色过渡到暖琥珀纸光 |
| 高斯柔光（`paperFragment`） | `light = q - vec2(0.19 + 0.05 * sin(clockTime * 0.43), 0.23)`；`glow = exp(-6.0 * dot(light, light)) * (0.06 + 0.32 * v) * (1.0 + 0.14 * sin(clockTime * (0.7 + 2.0 * a)))`；光色 `mix(vec3(0.54, 0.77, 1.0), vec3(1.0, 0.77, 0.39), v)` | 幽微冷光晕增强为随唤醒度呼吸脉动的暖阳辉光 |
| 正弦薄雾（`paperFragment`） | `mist = 0.09 + 0.06 * sin(10.0 * st.y + 2.0 * sin(4.0 * st.x + clockTime * 0.26))`；按 `(1.0 - v) * mist` 混入 `vec3(0.67, 0.78, 0.85)` | 湿冷波浪薄雾随效价升高逐渐消散 |
| 情绪暗角（`paperFragment`） | `1.0 - (0.12 + 0.42 * (1.0 - v) + 0.18 * a) * smoothstep(0.06, 0.55, dot(q, q))` | 低效价高唤醒时收束感更强，明亮舒缓时视野开阔 |
| 粒子双维行进（`tick`） | `travel += dt * (0.12 + 0.48 * va.y) * (1.45 - 1.22 * va.x)` | 冷雨急落（最高 `0.87`/s）过渡为暖阳缓飘（最低约 `0.0276`/s） |
| 粒子坐标（`particleVertex`） | `y = fract(position.y - travel * (0.42 + seed))`；`x = fract(position.x + 0.04 * sin(clockTime * 0.65 + seed * 55.0) + 0.1 * y)` | 循环下落带微斜飘与正弦摇曳 |
| 粒子尺寸（`particleVertex`） | `gl_PointSize = scale * (0.55 + seed) * mix(9.0 + va.y * 15.0, 19.0, va.x)`；其中 `scale = pixelRatio * clamp(h / 450, 0.6, 2)` | 雨丝随唤醒度拉长，暖态稳定适中 |
| SDF 雨丝（`particleFragment`） | `rain = 1.0 - smoothstep(0.22, 0.5, length(vec2((q.x + 0.10 * q.y) * 10.0, q.y)))` | 横向压缩 10 倍、带 `0.10` 斜率的细长雨丝 |
| SDF 旋转花瓣（`particleFragment`） | `t = seed * 33.0 + clockTime`，`p = R(t) * q`，`petal = 1.0 - smoothstep(0.36, 0.49, length(vec2(p.x, 2.3 * p.y + 0.35 * abs(p.x))))` | 带 `0.35 * abs(p.x)` 尖瓣收口的随风旋转花瓣 |
| 暖态分流与过渡（`particleFragment`） | `warm = seed > 0.55 ? petal : exp(-14.0 * dot(q, q))`；`alpha = mix(rain, warm, smoothstep(0.25, 0.75, va.x)) * (0.27 + 0.53 * va.y)` | 约 45% 花瓣 + 55% 暖光斑；在 `v ∈ [0.25, 0.75]` 平滑过渡 |
| 粒子色（`particleFragment`） | `mix(vec3(0.76, 0.9, 1.0), vec3(1.0, 0.78, 0.45), va.x)` | 冰蓝雨点过渡为暖金光点/花瓣 |

全部 `150` 颗粒子由单个 `THREE.Points` 对象与一对顶点/片元着色器在一次 DrawCall 内完成渲染，三维随机种子直接保存在 `position` 属性 `(x, y, seed)` 中。

### 2.4 渲染管线排序、资源生命周期与异步竞态防护

- **网格细分与几何规模**：每层采用 `THREE.PlaneGeometry(2, 2, 80, 40)`，即 `80 × 40` 分段、`81 × 41 = 3,321` 个顶点、`6,400` 个三角面；单页 3 层（`bg` / `mg` / `fg`）合计 `9,963` 个顶点、`19,200` 个三角面。
- **渲染层次排序**：纸层与粒子均关闭 `depthTest` 与 `depthWrite`，通过 `renderOrder` 实现确定性画家算法叠加：
  - 当前页 `bg` / `mg` / `fg`：`0` / `1` / `2`
  - 翻出中的旧页 `bg` / `mg` / `fg`：`10` / `11` / `12`（遮盖新页并呈现立体翻页）
  - 氛围粒子层（`frustumCulled = false`）：`100`（始终置顶）
- **独立纹理缓存与异步竞态防护**：每次调用 `loadBook()` 先执行 `releasePages()` 释放旧书几何体、材质与纹理，并实例化全新的 `Map`。闭包捕获当前缓存引用 `const cache = this.textures`，当 `TextureLoader.load` 的异步回调触发时，若 `cache !== this.textures`（说明用户已切换绘本），立即调用 `loaded.dispose()` 丢弃过期贴图，避免乱序覆盖或显存泄漏。缓存键采用 `('rgb:' | 'depth:') + url` 区分色彩空间（RGB 贴图设 `THREE.SRGBColorSpace`，深度图保持线性空间），同页 3 层共用同一张深度图时只加载一份纹理。
- **DPR 限制与显存彻底释放**：`ResizeObserver` 动态更新画布像素尺寸并将像素比限制在 `Math.min(window.devicePixelRatio, 2)`；`dispose()` 具有 `this.disposed` 幂等保护，按序执行 `stop()`、`observer.disconnect()`、解绑指针事件、`releasePages()`、释放粒子几何与材质、`scene.clear()`、`renderer.dispose()`、`renderer.forceContextLoss()` 并移除 `<canvas>` DOM 节点。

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

### 4.3 Web Audio API 情绪自适应环境音与翻页音效

`audioEngine.ts` 实现零外部音频依赖的 `HealingAudioEngine`，所有 Web Audio API 调用均以 `try/catch` 保护无音频上下文环境：

- **粉红噪声雨/风双层**：启动时生成 4 秒双声道循环粉红噪声（Paul Kellet 滤波系数）。一路经 `bandpass`（`1450 Hz`, `Q=0.65`）模拟细雨声，增益目标为 `max(0.012, (1 - v) * (0.26 + 0.12a))`；另一路经 `lowpass`（截止频率 `260 + 340v + 180a Hz`, `Q=0.9`）叠加 `0.09 Hz` 正弦 LFO（深度 `140`）模拟起伏暖风，增益为 `0.06 + 0.18v + 0.04a`。
- **双和弦衬底交叉淡化**：使用交替的正弦波与三角波（微幅失谐 `detune`）构建两组四音和弦，低效价偏向 `Dm9 / Am7` 色彩（`146.83 / 220.0 / 261.63 / 329.63 Hz`），高效价经正余弦等功率权重 `cos(v·π/2)` / `sin(v·π/2)` 交叉淡化至明亮 `Cmaj9`（`130.81 / 196.0 / 246.94 / 293.66 Hz`），经低通滤波（`480 + 520v + 260a Hz`）柔化。
- **八音盒钟琴拨奏与延时尾音**：低效价（`v < 0.48`）取小调/五声音阶，高效价（`v >= 0.48`）切至利底亚音阶（`v > 0.68` 时随机升八度）；单音由基频正弦波与泛音三角波叠加（`0.045 s` 起音、`2.4 s` 指数衰减），送入 `0.42 s` 延时 / `1800 Hz` 低通反馈环路（反馈增益 `0.32`，湿声 `0.28`）。拨奏疏密随唤醒度动态调节：`baseMs = 3100 - 1950 * a` 加随机抖动（最小间隔 `850 ms`）。
- **卡纸翻页音效（`playPageTurnSound()`）**：翻页且疗愈音乐处于开启状态时，复用内部 4 秒粉红噪声缓冲随机片段，经 `bandpass`（`Q = 1.1`）在 `260 ms` 内完成中心频率扫频（`900 Hz` → `0.11 s` 升至 `2300 Hz` → `0.26 s` 回落至 `750 Hz`），配合轻柔包络（峰值增益 `0.11`，衰减至 `0.0001`）模拟厚卡纸摩挲声；仅在 `ctx.state === 'running'` 且未释放时播放。
- **防爆音控制与回收**：启动时 `0.8 s` 线性淡入至主增益 `0.24`；停止时 `0.4 s` 线性淡出至 `0.0001`，`450 ms` 后挂起上下文；`dispose()` 清除定时器并关闭音频上下文。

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

`RenderInspector.tsx` 默认收起以保持阅读沉浸感，点击“渲染参数透视”后展开并开启 `BookStage` 的按需 `requestAnimationFrame` 采样（最近 `48` 帧滑动窗口，每 `420 ms` 回调一次 `StageMetrics`；收起或暂停渲染时自动停止采样）。面板内容严格对齐 [shaders.ts](../frontend/src/graphics/shaders.ts) 与 [PopUpBookEngine.ts](../frontend/src/graphics/PopUpBookEngine.ts)：

- **上下文与画布芯片**：真实读取并展示 `WebGL 2`（或 `CSS 视差降级`）、画布物理像素尺寸 `width × height` 与当前 `DPR`。
- **实时性能与几何指标**：FPS、帧耗时（ms）、几何规格（`3 层 × 80×40 网格 = 9,963 顶点 / 19,200 三角面`）与 `150` 颗 GPU 粒子实时状态（`v <= 0.25` 为`雨丝`、`v >= 0.75` 为`光斑花瓣`、区间内为`过渡`）、速率系数、透明度峰值、色温乘子 RGB、呼吸频角与薄雾峰值。
- **48 帧耗时折线图（纯 SVG）**：绘制最近 `48` 帧渲染耗时曲线与 `16.7 ms`（60 FPS 基准）参考虚线，直观观察软件渲染与硬件渲染的帧率稳定性。
- **2.5D Z-Depth 侧视剖面图（纯 SVG）**：低频节流（`65 ms`）接收舞台指针偏移 `pointerOffset.x`，按正交斜切方向 `shift = -pointerOffset.x * 16` 与深度权重 `z ∈ {0.0, 0.5, 1.0}` 实时微动 `bg`、`mg`、`fg` 三层竖线与投影连线。
- **3 组情绪着色对照快照**：提供 `冷雨 · 低效价 (0.15, 0.80)`、`微光 · 过渡 (0.50, 0.45)` 与 `暖阳 · 花瓣 (0.90, 0.35)` 快速切换按钮，便于在演示中连续观察色温、柔光、薄雾与粒子形态切换，底部附当前页 `bg`、`mg`、`fg` 与灰度 `depth` 深度图缩略图。

### 4.7 纸艺装帧视觉体系与移动端适配

`styles.css` 以棉纸底 `#f6f2e9`、深棉纸 `#ede7da`、象牙卡片 `#fcf9f3`、墨炭 `#2a2520`、胡桃灰 `#6b6156`、鼠尾草绿 `#3c6358` 与暖陶琥珀 `#c27a4e` 构建温暖低饱和的纸艺出版物视觉，背景叠加透明度 `0.038` 的 `200×200` 内联 SVG `feTurbulence`（`baseFrequency="0.78"`）纸纤维肌理；故事卡与控制卡采用微透羊皮纸玻璃质感（`backdrop-filter: blur(12px)`），全站采用本地中文字体栈（避免外部字体加载阻塞）。

- **实体立体书装帧**：`.book-stage` 设计暖白卡纸裱框、细暖金内衬线与三层错落纸页叠边厚度阴影；`.book-stage__frame::after` 在正中叠加柔和书脊中缝折痕（移动端收窄至 `36px`）；典藏页与首页封面（`.preset-card__cover::after`、`.quick-preset-card__thumb::after`）左侧添加书脊压痕高光/暗线与悬停上浮阴影。
- **防溢出与触控友好**：全局设置 `html, body { overflow-x: hidden; }` 及 `min-width: 0`，按钮、导航与滑块高度均保持 `>= 40px`；`BookStage` 支持移动端触控左右滑页（`pointerType === 'touch'` 且 `|dx| >= 48`、`|dx| > |dy| * 1.4`）。
- **响应式断点**：`max-width: 960px` 将首页两栏、阅读两栏与透视面板转为单列，典藏网格转为双列；`max-width: 640px` 将导航条独立成行均分、预设卡单列堆叠、控制按钮保持 `2×2` 网格、四阶段进度改为 `2×2` 网格、舞台比例切为 `4 / 3` 并隐藏桌面操作提示条。同时响应 `prefers-reduced-motion: reduce` 减弱过渡动效。

---

## 5. 实测验证结果与本地运行说明

### 5.1 环境版本与全栈实测汇总

实测均在无独立 GPU 的 Linux 容器环境下完成（WebGL 经 Chromium SwiftShader 软渲染执行），所有临时验证进程与脚本均未污染代码仓库。

| 检查维度 | 环境 / 用例 | 实测结果 |
|---|---|---|
| 运行环境 | Python `3.12.16` | `fastapi 0.163.2`、`uvicorn 0.54.0`、`pydantic 2.14.3`、`requests 2.34.2`、`Pillow 12.3.0`、`numpy 2.5.5` |
| 前端与浏览器 | Vite `7.3.8` / React 19 / Three.js / TypeScript | Playwright Chromium `159.0.8154.6`（SwiftShader WebGL 2.0 / OpenGL ES 3.0） |
| 前端类型检查与构建 | `cd frontend && npm run build`（`tsc --noEmit && vite build`） | `exit 0`，`111 modules transformed`，耗时 `4.71s`（产物：`dist/index.html` `1.35 kB`、`dist/assets/index-hKxSdKZd.css` `32.75 kB`、`dist/assets/index-DrotPmOF.js` `777.81 kB`） |
| 离线契约校验 | `python3 tests/test_contract.py` | `PASS`（校验 4 套预设磁盘 JSON Schema 与全部图层/深度图相对路径存在性） |
| 后端接口回归 | `python3 tests/test_api.py` | `5/5 OK`（`7.248s`，覆盖 `test_presets`、`test_bad_book`、`test_input`、`test_generated`、`test_failures`） |
| Vite 同源代理联调 | `127.0.0.1:5173` → `127.0.0.1:8000` | `GET /api/health`、`GET /api/presets`、`GET /api/presets/breath` 均返回 `200` |
| 缺密钥 `503` 回落 | 首页输入情绪描述并提交 | 真实触发 `POST /api/generate` 返回 `503`；前端自动回落至《山谷慢慢呼吸》（Canvas 像素方差 `1405.39`）并展示可关闭暖米色提示条，零白屏、零 `pageerror` |

#### WebGL 渲染、第二轮交互与视觉复核指标

- **渲染规格与参数透视**：真实读取 `WebGL 2`、画布物理像素 `682×426`、`DPR 1.00`，几何规格为 `3 层 × 80×40 网格 = 9,963 顶点 / 19,200 三角面`、`150` 颗 GPU 情绪粒子；无独显 SwiftShader 软渲染下约 `4–6 FPS`（帧耗时 `175.7–238.9 ms`，常规硬件 GPU 可流畅高帧率运行）。48 帧耗时纯 SVG 折线图（48 采样点）、2.5D Z-Depth 侧视剖面图 SVG 及当前页 4 张分层/深度缩略图均正常显示。
- **情绪快照与新交互验证**：
  - 3 组情绪对照快照按钮（`冷雨 · 低效价 0.15, 0.80` / `微光 · 过渡 0.50, 0.45` / `暖阳 · 花瓣 0.90, 0.35`）在桌面端同行等高显示，`冷雨` 与 `暖阳` 画面像素均值差 `22.97`；
  - 舞台提示条自动淡出（`opacity: 0`）；`V 0.21, A 0.85` 时情绪画板圆点与左上角标无重叠（留白约 `10 px`）；
  - 快捷键 `3` / `4` / `Space` / `R`（恢复本页 `V 0.61 · A 0.39`）均生效；自动放映开关与细进度条工作正常；疗愈音乐开关（含翻页卡纸音效路径）切换无报错。
- **翻页、视差与多书切换**：`breath` 第 1→3 页平均绝对像素差 `48.23`，指针视差像素差 `9.84`；切换 `harbor`（第 1 页方差 `1493.49`，翻页像素差 `22.64`）与 `sunshower`（第 1 页方差 `1273.82`，翻页像素差 `27.43`）均正常。
- **移动端 `375×812` 适配复核**：首页、典藏页与阅读页三页均满足 `document.documentElement.scrollWidth === 375 <= window.innerWidth`，零横向溢出；阅读页 Canvas 像素方差 `1413.55`。
- **装帧与排版复核**：棉纸纤维肌理、水彩阅读晕染、精装封面书脊压痕、摊开立体书叠层纸边与中缝折痕、典藏页三列色带基准线齐平、透视面板 3 列快照同行与快捷键尾行排版均经复测通过。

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

### 6.1 片元采样为何保留 `0.92` overscan

在 `paperFragment` 里，最终纹理坐标写成 `coord = 0.5 + (st - 0.5 + pan) * crop * 0.92`。其中 `pan = view * 0.009`（最大 ±`0.009`），如果直接按 `1.0` 采样，当指针移到舞台边角或 `aspect` 与原图接近时，UV 会越过 `[0, 1]` 边界，Three.js 默认的 `ClampToEdgeWrapping` 就会把最外圈一列像素拉成条纹。把采样框向内收 8%（乘以 `0.92`）后，即使在 `crop = 1.0` 且指针拉满时，采样坐标也落在 `[0.0317, 0.9683]` 内（四边各留约 `3.2%` 安全余量）。代价是画面相当于放大了约 `1.087×`、裁掉最外缘一小圈，但由于插画构图主体居中、边缘多为底色或草木，实际观感比拉出边缘条纹干净得多。

### 6.2 边缘深度位移为何要做 `0.12` `smoothstep` 衰减

早期测试时直接把 `relief` 高度和 `viewOffset * p.z` 施加给全部顶点，结果 `PlaneGeometry(2, 2, 80, 40)` 最外圈的顶点跟着往画面内缩，书框四周露出了三角形缺口。后来在 `paperVertex` 顶部加了一道边界衰减：

`edge = smoothstep(0.0, 0.12, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)))`

并把它同时乘进浮雕位移 `h` 和视差斜切 `viewOffset * p.z * edge`。这样距离四边 `0.12` 以内的区域平滑钉死在 NDC 框边上，内部主体依然保持完整景深偏移，不用再靠额外边框去硬遮破缝。

### 6.3 视差与情绪插值为何采用 `1 - exp(-k * dt)`

如果每帧写死 `view.lerp(pointer, 0.1)`，在 `144 Hz` 显示器上响应速度会是 `60 Hz` 的两倍多，而在无独显软渲染（`5–6 FPS`）下又会显得发粘。`PopUpBookEngine.tick` 改成了与帧率无关的指数阻尼 `1 - Math.exp(-k * dt)`：视线跟随取 `k = 7`（半衰期 `ln(2)/7 ≈ 0.099 s`），情绪氛围插值取 `k = 4`（半衰期 `ln(2)/4 ≈ 0.173 s`）。同时把 `dt` 截断在 `0.08 s` 上限，避免浏览器切后台再切回时，一个巨大的 `dt` 让翻页和粒子位置瞬间跳变。

### 6.4 React StrictMode 下为何必须显式 `dispose()` 与 `forceContextLoss()`

React 19 开发态的 StrictMode 会刻意执行一次“挂载 → 卸载 → 重挂载”来暴露副作用泄漏。浏览器单页可同时持有的 WebGL 上下文数量是有限的（常见 Chromium 实现约 8–16 个），如果在清理函数里只删掉 `<canvas>` 节点而不回收显存，频繁切路由或热更新很快就会报上下文丢失并出现黑屏。因此在 `BookStage.tsx` 的清理函数中成对调用 `engine.stop()` 与 `engine.dispose()`；引擎内部则用 `this.disposed` 防重入，依次解绑 `ResizeObserver` 和指针监听、释放几何体/材质/纹理、执行 `renderer.dispose()` 与 `renderer.forceContextLoss()` 后再移除 DOM。同时挂载时不再重复调用 `loadBook()`（构造函数里已经调用过一次），减少一轮无效的纹理加载与销毁。

### 6.5 `loadBook()` 为何要用局部 `cache` 闭包隔离异步纹理

用户如果在弱网下连续快速切书，`THREE.TextureLoader.load()` 的回调顺序是不确定的。如果旧书的 PNG 在 `releasePages()` 执行之后才加载完成，回调若继续操作共享的 `this.textures` 或写进新书的 uniform，轻则造成已经 `clear()` 的贴图永远驻留显存，重则把上一本书的画面覆盖到当前页面。现在的做法是：每次 `releasePages()` 在释放完旧贴图后直接把 `this.textures` 指向一个全新的 `new Map()`，而 `loadBook()` 在启动时用局部变量 `const cache = this.textures` 捕获本批次引用。任何晚到的异步回调只要发现 `cache !== this.textures`，就当场执行 `loaded.dispose()` 自我回收，不会污染正在渲染的新绘本。
