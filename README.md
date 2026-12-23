# 情绪疗愈 2.5D 动态立体绘本生成系统

计算机图形学课程期末大作业（4 人小组，DDL：第 20 周）。

用户输入一段此刻的心情或从离线典藏中选择主题，系统以一本 4 页（`共情` → `接纳` → `转化` → `希望`）的动态立体绘本呈现：三层纸艺插画配灰度深度图、正交斜切景深视差、三维曲面翻页与前景立起、Russell 效价-唤醒度（Valence–Arousal）驱动的 GLSL 着色与粒子，并搭配 Web Audio 实时环境音合成与浏览器中文旁白。

## 主要实现

- **2.5D 深度视差与 Relief 浮雕**（`frontend/src/graphics/`）：基于正交相机将 `bg` / `mg` / `fg` 深度斜切至屏幕平面，叠加深度图浮雕位移、边缘衰减与过扫描裁切，指针移动时平滑阻尼跟随。
- **立体书翻页与铰链立起**：翻页时旧页按双向书脊镜像执行柱面波动弯曲，新页前景层绕底边 `y = -1` 铰链从水平平滑立起至直立，并带折痕明暗、书脊压暗、落页阴影与暖米色纸背着色。
- **情绪驱动着色与 GPU 粒子**：以二维 VA 坐标实时插值驱动冷暖色温、高斯柔光、正弦薄雾与暗角；单个着色器以一次 DrawCall 绘制 150 颗粒子，随效价在细雨丝与旋转花瓣/暖光斑间连续过渡。
- **后端分层管线与离线预设**（`backend/`）：FastAPI 提供 `/api/health`、`/api/presets`、`/api/presets/{id}` 与 `/api/generate`；磁盘 `book.json` 保持相对路径，响应时统一改写为站内根相对 URL。内置 3 套剪纸风格离线预设，在线接口支持将单张生成插画自动切分为三层图与近似深度图并原子落盘。
- **疗愈阅读界面与视听反馈**（`frontend/src/ui/`）：三页式 Hash 路由（情绪倾诉 / 离线典藏 / 立体阅读）、可拖拽 2D VA 情绪画板、Web Audio 粉红噪声雨风与双和弦/钟琴合成、Web Speech 朗读、无密钥 `503` 离线绘本回落策略，以及可折叠的渲染参数透视面板。

## 目录结构

```text
emotion-popup-book/
├── frontend/                  React 19 + Vite 7 + TypeScript + Three.js
│   ├── src/App.tsx            顶层 ErrorBoundary 与三页 Hash 路由
│   ├── src/ui/                疗愈 UI、2D VA 画板、API 客户端、音频合成与旁白
│   └── src/graphics/          PopUpBookEngine 引擎、GLSL 着色器与 demo 独立验证页
├── backend/                   FastAPI 服务、契约校验、分层算法与离线预设生成脚本
├── assets/
│   ├── presets/               随库分发的 3 套正式预设（breath / harbor / sunshower）及 mock_book
│   └── generated/             运行期生成绘本落盘目录（.gitignore 忽略，启动时自动创建）
├── tests/                     test_contract.py（标准库磁盘校验）与 test_api.py（接口测试）
├── docs/                      tech_notes.md 技术架构与算法说明
├── SPEC.md                    技术契约
├── STATUS.md                  里程碑进度看板
└── README.md                  项目说明与启动指南
```

## 快速启动

环境要求：Python `3.10+`、Node.js `18+`（普通笔记本即可运行，不需要独立显卡）。

### 1. 启动后端（仓库根目录）

```bash
python3 -m pip install -r backend/requirements.txt
python3 -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

- 默认监听 `http://127.0.0.1:8000`，接口调试文档在 `/docs`。
- `GET /api/health` → `{"status": "ok"}`
- `GET /api/presets` → 返回 `assets/presets/` 下可用的绘本列表
- `GET /api/presets/{preset_id}` → 返回 URL 已改写为 `/api/assets/presets/...` 的完整绘本 JSON
- `POST /api/generate` → 未配置云端密钥时返回 `503`，前端会自动回落至最贴近当前心境的离线绘本

### 2. 启动前端

```bash
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

- 浏览器访问 `http://127.0.0.1:5173`（Vite 开发代理已将 `/api` 转发至 `http://127.0.0.1:8000`）。
- 若只想单独查看渲染引擎效果，可访问 `http://127.0.0.1:5173/src/graphics/demo.html`（优先拉取 `/api/presets/mock_book`，后端未启动时自动使用本地打包资源）。
- 生产构建检查：`cd frontend && npm run build`。

### 3. 运行测试与校验（仓库根目录）

```bash
python3 tests/test_contract.py
python3 tests/test_api.py
```

- `test_contract.py` 只依赖 Python 标准库，检查 `assets/presets/` 下各绘本的 `book.json` 结构及图片相对路径存在性。
- `test_api.py` 在临时目录启动本地服务并模拟上游响应，不会消耗外部接口额度。

## 离线预设绘本

无需联网或配置任何密钥即可完整阅读以下 3 套正式预设（每本 4 页，分辨率 `1200 × 800`，附分层 PNG 与灰度深度图）：

| 预设 ID | 书名 | 主题 |
|---|---|---|
| `breath` | 《山谷慢慢呼吸》 | 焦虑舒缓 |
| `harbor` | 《灯塔留了一盏灯》 | 孤独陪伴 |
| `sunshower` | 《雨停在蘑菇伞上》 | 雨后放晴 |

另保留 `mock_book`（《呼出一口长气》，`480 × 320`）用于图形引擎独立验证。

## 可选：接入云端故事与插画生成服务

仅在需要实时生成新绘本时，将 `backend/.env.example` 复制为本地 `backend/.env`（已被 `.gitignore` 忽略，请勿提交到仓库），填写兼容 `POST /chat/completions` 与 `POST /images/generations` 的 `LLM_*`、`IMAGE_*` 配置项；若生图接口返回临时 HTTPS 图片地址，需同时在 `IMAGE_HOSTS` 中列出可信域名（逗号分隔）。

## 契约与文档

- 技术契约、Schema 与引擎签名：[SPEC.md](SPEC.md)
- 里程碑与验证记录：[STATUS.md](STATUS.md)
- 系统架构、算法公式与实测数据：[docs/tech_notes.md](docs/tech_notes.md)
