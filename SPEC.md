# SPEC.md —— 技术契约（总管维护，任何人不得擅自改）

项目：情绪疗愈 2.5D 动态立体绘本生成系统（计算机图形学期末大作业，DDL：第 20 周）

## 1. 技术栈

- 前端：React 19 + Vite 7 + TypeScript（strict）+ Three.js
- 后端：Python 3.10+ + FastAPI + Uvicorn，轻量部署，普通笔记本可运行
- 严禁引入需高端独显的本地大模型；生成能力一律走云端 LLM / 生图 API（Key 放本地 `.env`，绝不进仓库）

## 2. 独占目录边界

| 成员 | 独占目录 | 职责 |
|---|---|---|
| 队长（Antigravity Pro） | `frontend/src/ui/` | 疗愈 UI 与视觉总装 |
| 队友 A（Codex） | `frontend/src/graphics/` | 2.5D 视差、翻页变形、情绪 Shader 与粒子 |
| 队友 B（Codex） | `backend/`、`assets/presets/`、`tests/` | FastAPI 生成管线、离线预设包、契约校验 |
| 队友 C（DSH + 人工） | `docs/` | 实验报告、PPT 文案、视频解说稿 |
| 总管（Muse） | 根目录 `SPEC.md`、`STATUS.md`、`.gitignore`、`README.md`，Gate 2 导出 `docs/tech_notes.md` | 建骨架、定契约、审 PR、提炼文档 |

- 每人只改自己独占目录下的文件；跨目录改动须先在群里说明、队长同意。
- `SPEC.md` 任何人不得擅自改；要改先提给总管，总管改后通知全组。

## 3. 绘本 JSON Schema

绘本定义文件为 `assets/presets/<preset_id>/book.json`，字段与 `assets/presets/mock_book/book.json` 逐字对应：

```json
{
"id": "mock_book",
"title": "呼出一口长气",
"theme": "焦虑舒缓",
"pages": [
{
"page": 1,
"stage": "共情",
"text": "每页 1–2 句温暖文案。",
"layers": [
{ "id": "bg", "z_depth": 0.0, "image_url": "layers/p1_bg.png", "depth_map_url": "layers/p1_depth.png"},
{ "id": "mg", "z_depth": 0.5, "image_url": "layers/p1_mg.png", "depth_map_url": "layers/p1_depth.png"},
{ "id": "fg", "z_depth": 1.0, "image_url": "layers/p1_fg.png", "depth_map_url": "layers/p1_depth.png"}
],
"palette": { "bg": "#DCE9F2", "accent": "#7C9EB2"},
"emotion_va": { "valence": 0.25, "arousal": 0.7}
}
]
}
```

规则：

- `pages` 为 4 页，`stage` 依次为 `共情` / `接纳` / `转化` / `希望`。
- 每页恰好 3 层，`id` 依次为 `bg`（背景）/ `mg`（中景）/ `fg`（前景），`z_depth` 依次为 `0.0` / `0.5` / `1.0`（严格递增）。
- `image_url` / `depth_map_url` 为相对 `book.json` 所在目录的路径，指向的文件必须真实存在；`depth_map_url` 可省略。
- `palette.bg` / `palette.accent` 为 `#RRGGBB` 颜色；`emotion_va.valence` / `emotion_va.arousal` 取值 0–1。
- 画风统一为水彩 / 剪纸绘本风；同一套绘本 3 层图画风一致。

### 落盘态与接口响应态（Gate 1 方案 A，2026-12-10 队长拍板）

- **磁盘落盘态**：`assets/presets/<preset_id>/book.json` 与 `assets/generated/<book_id>/book.json` 中的 `image_url`（必填）与 `depth_map_url`（可选）必须保持为相对 `book.json` 所在目录的 POSIX 相对路径（如 `layers/p1_bg.png`，禁止前导 `/`、反斜杠 `\` 或 `..` 越界），对应文件必须真实存在；`tests/test_contract.py` 只校验磁盘落盘态。
- **API 响应态与引擎入参态**：通过 HTTP API 返回给前端的 `BookDef`（结构同本节 Schema）由后端统一负责，将 `image_url` 及非空 `depth_map_url` 改写为浏览器可直接请求的站内根相对 URL（格式见第 5 节）；原图层省略 `depth_map_url` 时返回保持省略。
- **目录隔离**：离线预设固定存 `assets/presets/<preset_id>/`（入 Git）；`POST /api/generate` 产出的运行期绘本固定落盘至 `assets/generated/<book_id>/`（`.gitignore` 忽略，不入 Git，不混入 `GET /api/presets` 列表）。预设 ID 与生成 ID 仅允许 `[a-zA-Z0-9_-]+`。

## 4. PopUpBookEngine 方法签名

文件：`frontend/src/graphics/PopUpBookEngine.ts`。签名与该文件逐字一致，替换实现时不得改动签名：

```ts
export interface LayerDef { id: string; z_depth: number; image_url: string; depth_map_url?: string;}
export interface BookPage { page: number; stage: '共情' | '接纳' | '转化' | '希望'; text: string; layers: LayerDef[]; palette: { bg: string; accent: string}; emotion_va: { valence: number; arousal: number};}
export interface BookDef { id: string; title: string; theme: string; pages: BookPage[];}
export class PopUpBookEngine {
constructor(container: HTMLElement, book: BookDef);
loadBook(book: BookDef): void;
setEmotionVA(valence: number, arousal: number): void;
nextPage(): void; prevPage(): void; goToPage(n: number): void;
getCurrentPage(): number;
start(): void; stop(): void; dispose(): void;
}
```

### URL 消费契约与资源管理（Gate 1 方案 A）

- 传入 `constructor(container, book)` 与 `loadBook(book)` 的 `BookDef` 中，所有 `image_url` 与（若存在的）`depth_map_url` 均已是可直接加载的有效 URL（如 `/api/assets/...`、Vite 解析 URL 等）。引擎直接传给 `THREE.TextureLoader` 加载，**严禁在引擎内硬编码路径前缀或按 `book.id` 拼接路径**；类与方法签名 100% 保持原样。
- `depth_map_url` 省略或某张纹理加载失败时，引擎须安全降级（跳过深度位移或回退纯色占位），不得阻塞渲染循环；多次调用 `loadBook` 须防异步纹理乱序覆盖，并释放旧绘本的纹理、材质与几何体。
- `demo.html` 独立验收：优先 `fetch('/api/presets/mock_book')`；后端未启动时降级用 Vite 本地解析 `assets/presets/mock_book/` 的相对路径为可访问 URL 后再构造引擎。

Gate 1 实现要点（队友 A）：

- 2.5D 景深视差：多层透明图层按 `z_depth` 空间排布，基于深度图的视差偏移 / 顶点位移 Shader，随鼠标移动产生平滑相机视差，做好边缘防拉伸 / 防撕裂处理。
- 立体书翻页：翻页时三维曲面弯曲（贝塞尔或正弦顶点变形）；翻到新页时前景纸片绕底部铰链轴从 0° 平滑旋转立起至 90°。
- 情绪驱动 Shader 与粒子：`setEmotionVA` 实时插值控制色温、柔光（Bloom / 光晕）、暗角和氛围粒子（低效价偏冷雨丝 / 薄雾，高效价偏暖光斑 / 飘落花瓣）。
- 独立验收页：`frontend/src/graphics/demo.html`，加载 `assets/presets/mock_book/`，提供翻页与 VA 滑块测试按钮。

## 5. API 契约

Base URL（本地开发）：`http://127.0.0.1:8000`

前端代码统一请求同源相对路径 `/api/...`（开发态由 `frontend/vite.config.ts` 的 `/api` 代理转发，生产态同源部署）。

### GET /api/health

响应：

```json
{ "status": "ok"}
```

### GET /api/presets

扫描 `assets/presets/` 下含 `book.json` 的子目录，返回可用离线预设列表。

响应：

```json
{
"presets": [
{ "id": "mock_book", "title": "呼出一口长气", "theme": "焦虑舒缓"}
]
}
```

### GET /api/presets/{preset_id}

读取 `assets/presets/{preset_id}/book.json`，返回完整 `BookDef`，后端将每层 `image_url` / `depth_map_url` 改写为 `/api/assets/presets/{preset_id}/{relative_path}`（正斜杠、去 `./`）。

- 成功：`200 OK`，响应结构同第 3 节 Schema（`image_url` / `depth_map_url` 已改写）。
- `400`：`preset_id` 不符合 `^[a-zA-Z0-9_-]+$`（含路径穿越字符），`{"detail": "非法的预设 ID"}`。
- `404`：预设目录或 `book.json` 不存在，`{"detail": "预设不存在: <preset_id>"}`。
- `500`：`book.json` 损坏、缺关键字段或图层相对路径越界/文件缺失，`{"detail": "预设数据格式错误: <preset_id>"}`（不泄露服务器本机路径）。

### 静态资源挂载

- `GET /api/assets/presets/{preset_id}/{path}`：FastAPI `StaticFiles` 挂载至 `assets/presets/`。
- `GET /api/assets/generated/{book_id}/{path}`：FastAPI `StaticFiles` 挂载至 `assets/generated/`（服务启动时确保目录存在）。
- 命中返回 `200 OK`（正确 `Content-Type`，如 `image/png`）；文件不存在或越界返回 `404`。

### POST /api/generate

Gate 0 返回 501；Gate 1 由队友 B 实现。

请求（Gate 1）：

```json
{ "emotion_text": "最近工作压力很大，睡不着"}
```

响应（Gate 1，成功）：返回一本完整绘本，结构同第 3 节 JSON Schema（`id` 为新生成的预设 id，`pages` 为 4 页，分镜遵循“共情-接纳-转化-希望”结构）。

响应（Gate 0）：

```json
{ "detail": "Gate 1 实现：当前版本未接入任何模型"}
```

状态码 501。实现要求：经 `.env` 配置的云端 LLM API 输出情绪 VA 值与 4 页分镜，调文生图 API 生成插画并产出深度图与分层图；普通笔记本可运行，严禁依赖需高端独显的本地大模型。

请求体 `emotion_text` 为必填非空字符串，去首尾空白后长度 1–500 字符。

落盘与 URL 规则（Gate 1 方案 A）：调用云端 LLM API 与云端文生图 API 生成 4 页分镜、分层图与深度图（严禁本地高端独显大模型）；必须先将全部图片下载/处理落盘到 `assets/generated/{book_id}/layers/` 并写入相对路径版 `book.json`（严禁直接把第三方云端临时 URL 返回给前端），成功响应 `200 OK` 返回完整 `BookDef`，其中 `id` 为新生成的 `book_id`（如 `gen_<timestamp>_<rand>`），每层 `image_url` / `depth_map_url` 统一改写为 `/api/assets/generated/{book_id}/{relative_path}`。

错误响应（Gate 1 接入后）：`422`（`emotion_text` 缺失、为空白或超长）；`503`（未配置云端 API Key，`{"detail": "未配置云端生成 API Key，请检查 backend/.env"}`）；`502` / `504`（云端调用失败、超时或无法解析为合法 4 页绘本，`{"detail": "云端生成服务调用失败: <简要原因>"}`，后端清理本次未完成的临时目录）。

## 6. Git 协作规则

- 分支：每人只在自己的 `feat/xxx` 分支上改自己独占目录（队长 `feat/ui`、队友 A `feat/graphics`、队友 B `feat/backend`、队友 C `feat/docs`）。
- 绝不直接往 `main` 推代码；所有改动走 Pull Request。
- PR 须总管审：检查是否越界改文件、是否违反本 SPEC.md；未经队长确认，总管不合并，任何人不得擅自合并。
- 切分支前先同步：`git checkout main && git pull origin main`，再 `git checkout -b feat/xxx`。
- 提交前自查：`tests/test_contract.py` 全绿（队友 B 相关改动必跑）；控制台零报错。
- 密钥：真实 API Key 只放本地 `.env`（已被 `.gitignore` 排除），绝不提交；只提交 `.env.example`。
- 完工回执：每人完工后在 PR 描述里贴 AI 结尾的（改动文件列表、自测结果、是否符合 SPEC.md、风险）。
