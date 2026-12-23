# STATUS.md —— Gate 0–Gate 3 进度看板

项目：情绪疗愈 2.5D 动态立体绘本生成系统（DDL：第 20 周）
协作统筹：项目统筹（建骨架、定契约、审 PR、整理技术文档）

| 关卡 | 负责角色 | 本阶段核心任务 | 解锁下一关条件 | 状态 |
|---|---|---|---|---|
| Gate 0 框架就绪 | 项目统筹 | 搭建前后端骨架、`PopUpBookEngine` 占位接口、Mock 绘本、`SPEC.md` 与 `STATUS.md` | main 分支前后端可启动 | 已完成（2026-12-10） |
| Gate 1 四路并行 | 队长（前端与集成）/ 队友 A（图形渲染）/ 队友 B（后端与资源）/ 队友 C（文档与演示） | 渲染引擎完成视差、翻页变形、情绪 Shader 与粒子；后端完成 FastAPI 管线、3 套离线预设与校验脚本 | demo.html 特效达标、后端与离线预设及校验脚本全绿 | 已完成（PR #1、PR #2 已合并） |
| Gate 2 视觉总装与打磨 | 前端与集成 / 文档与演示 / 项目统筹 | 完成三页疗愈 UI、2D VA 画板、音频与旁白、`503` 离线回落、参数透视与体验打磨；完成全栈验证并输出 `docs/tech_notes.md` | 全流程流畅、移动端零溢出、技术说明与实测指标齐全 | 已完成（PR #3、PR #4 已合并） |
| 真三维渲染升级（方案 B） | 图形渲染 / 前端与集成 / 文档与演示 | 升级透视相机、3D 精装书壳建模、解析法线与 Blinn-Phong 光照、`PCFSoftShadowMap` 阴影映射、3D 体积粒子、Web Audio 空间混响、多断点移动端滑页验证与文档学术化深化 | `demo.html` 与主站零 GLSL 报错、多断点零溢出、技术文档与实测表同步 | 基本就绪（PR 待合并收尾） |
| Gate 3 交付打包 | 文档与演示 + 全体成员 | 整理最终课程实验报告、汇报 PPT 与 Demo 演示视频 | 演示视频、源码与实验文档齐全，第 20 周前提交 | 待课程最终交付 |

## 前置决策记录

- 预设 URL 方案 A 已确定（2026-12-10，小组确认）：磁盘 `book.json` 保持 POSIX 相对路径；后端提供 `GET /api/presets/{preset_id}` 并挂载 `/api/assets/presets` 与 `/api/assets/generated`，响应时统一改写为站内根相对 URL；运行期生成绘本落盘至 `assets/generated/`（已加入 `.gitignore`）；引擎方法签名保持不变。详见 `SPEC.md` 第 3、4、5 节。

## Gate 0 完成记录

- [x] 前端骨架：React + Vite + TypeScript + Three.js，`npm run dev` 可启动
- [x] `frontend/src/graphics/PopUpBookEngine.ts` 占位类（方法签名与 `SPEC.md` 一致）
- [x] 后端空壳：FastAPI `main.py` + `.env.example`（`/api/health`、`/api/presets`、`/api/generate` 占位 501）
- [x] Mock 绘本：`assets/presets/mock_book/`（4 页 + 16 张占位图）
- [x] 契约校验：`tests/test_contract.py`（PASS）
- [x] 根目录 `SPEC.md`、`STATUS.md`、`.gitignore`、`README.md`
- [x] 经小组确认合并到 `main`（2026-12-10：骨架提交 `b53931a`、占位图提交 `2f5bb0f`）
- [x] Gate 0 复核通过（2026-12-10 12:00）：修复 presets 空目录过滤、契约路径校验、`depth_map_url` 可选、CORS 与 `/api` 代理、缓存清理、README 页数口径、JSON 格式与情绪同步共 8 项问题，契约签名未动

## Gate 1 完成记录

- [x] 后端生成管线与离线预设（PR #1，合并提交 `244bab0`）：`backend/books.py`、`backend/cloud.py`（含 `split_scene` 分层与原子落盘）、`backend/generate_presets.py`、3 套正式预设（`breath`、`harbor`、`sunshower`）与 `tests/test_api.py`
- [x] 2.5D 渲染引擎与情绪特效（PR #2，合并提交 `8d58e9c`）：`PopUpBookEngine.ts`、`shaders.ts`、`demo.html` / `demo.ts` 验证页

## Gate 2 完成记录

- [x] 前端总装与交互打磨（PR #3，合并提交 `1b31d9e`）：三页路由、纸艺装帧与棉纸肌理、Russell 2D VA 水彩画板、Web Audio 环境音与翻页音效、Web Speech 旁白、全屏放映 HUD、自动放映、完整快捷键、`503` 离线回落、48 帧耗时折线与对照快照
- [x] 仓库文档清理与技术说明（PR #4，合并提交 `bce2171`）：清理 `SPEC.md`、`docs/README.md`、`README.md`、`STATUS.md` 与 `docs/tech_notes.md`，同步全栈验证数据（`npm run build` 4.71s、`test_contract.py` PASS、`test_api.py` 5/5 OK）

## 真三维渲染升级与文档深化（待合并）

- [x] 渲染引擎真 3D 升级（`feat/graphics-3d`）：`PerspectiveCamera(34°)` 透视投影、程序化 3D 精装书底座与叠层书页（7 网格 `300v/178t`）、解析法线与 Blinn-Phong 光照、`PCFSoftShadowMap`（`1024×1024`）阴影映射、透明剪影 `customDepthMaterial` 及 3D 体积粒子（`demo.html` 与主应用零 GLSL 错误、零 WebGL 警告）
- [x] 音频空间混响与透视面板同步（`feat/graphics-3d`）：Web Audio `ConvolverNode` 室内木质混响与双泛音琴声、去重复 CSS 书脊、`RenderInspector` 同步 3D 指标与视锥剖面图、`BookStage` 兼容真实 `TouchEvent` 滑页
- [x] 方案 B 全栈验收通过：`npm run build`（exit 0，`3.33s`，CSS `32.64 kB` / JS `800.88 kB`）、`tests/test_contract.py`（PASS）、`tests/test_api.py`（5/5 OK，`7.171s`）、4 个移动/平板断点（`360`/`375`/`430`/`768`）× 3 页零溢出、`375×812` 真实触摸滑页与 `demo.html` 均通过
- [x] 文档学术深化与实测同步（`feat/docs-final`）：升级 `docs/tech_notes.md` 第 2、4、5、6 节为终版真三维实现，补充 VA 心理学/色彩学依据、`split_scene` 误差分析及真机显卡实测记录栏
