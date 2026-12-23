# STATUS.md —— Gate 0–Gate 3 进度看板

项目：情绪疗愈 2.5D 动态立体绘本生成系统（DDL：第 20 周）
职责统筹：项目统筹（建骨架 · 定契约 · 审 PR · 整理文档）

| 关卡 | 负责角色 | 本阶段核心任务 | 解锁下一关条件 | 状态 |
|---|---|---|---|---|
| Gate 0 框架就绪 | 项目统筹 | 一次性搭建前后端骨架、PopUpBookEngine 占位接口、1 套 Mock 绘本、SPEC.md 与 STATUS.md | main 分支前后端空壳可启动 | ✅ 已完成（2026-12-10） |
| Gate 1 四路并行 | 前端与视觉集成 / 渲染引擎 / 后端服务 / 文档与测试 | 渲染引擎完成 2.5D 视差、翻页变形、情绪 Shader 与粒子；后端服务完成 FastAPI 生成管线、3 套离线预设与校验脚本；前端完成疗愈交互规划 | demo.html 特效达标、后端与离线预设及校验脚本全绿 | ✅ 已完成（PR #1、PR #2 已合并） |
| Gate 2 视觉总装 | 前端与视觉集成 / 文档与测试 / 项目统筹 | 完成三页式疗愈 UI、2D VA 画板、多模态音频/旁白、503 智能回落与参数透视；完成全栈联调与截图验证；依据真实源码输出 `docs/tech_notes.md` | 全流程流畅、三端零溢出、技术说明与实测指标齐全 | ✅ 基本就绪（PR 已提交待合并收尾） |
| Gate 3 交付打包 | 文档与测试 + 全体成员 | 整理最终课程实验报告、汇报 PPT 与 Demo 演示视频录剪 | 演示视频 / 源码 / 实验文档三件套齐全，第 20 周前提交 | 待课程最终交付 |

## Gate 1 前置决策

- 预设 URL 方案 A 已定（2026-12-10，小组确认）：磁盘 `book.json` 保持相对路径；后端新增 `GET /api/presets/{preset_id}` + StaticFiles 挂载 `/api/assets/presets` 与 `/api/assets/generated`，响应时统一改写为站内根相对 URL；生成绘本落盘 `assets/generated/`（已忽略）；引擎签名不动。已写入 `SPEC.md` 第 3、4、5 节。

## Gate 0 检查清单

- [x] 前端骨架：React + Vite + TypeScript + Three.js，`npm run dev` 可启动
- [x] `frontend/src/graphics/PopUpBookEngine.ts` 占位类（方法签名与 SPEC.md 一致）
- [x] 后端空壳：FastAPI `main.py` + `.env.example`（`/api/health`、`/api/presets`、`/api/generate` 占位 501）
- [x] Mock 绘本：`assets/presets/mock_book/`（4 页 + 16 张占位图）
- [x] 契约校验：`tests/test_contract.py`（PASS）
- [x] `SPEC.md`、`STATUS.md`、`.gitignore`、`README.md`
- [x] 合并到 `main`（2026-12-10，经小组确认：骨架提交 `b53931a` + 占位图提交 `2f5bb0f`）
- [x] Gate 0 审查通过（2026-12-10 12:00）：前端与视觉集成交叉审查 + 项目统筹 12 项复核全过；修了 8 项问题（presets 空目录过滤、契约脚本路径校验失效、depth_map_url 改可选、CORS + `/api` 代理、构建缓存文件、README 页数口径、JSON 格式化、App 舞台情绪同步），SPEC.md 与引擎契约未动

## Gate 1 检查清单

- [x] 后端生成管线与离线预设（PR #1，合并提交 `244bab0`）：`backend/books.py`、`backend/cloud.py`（含 `split_scene` 自动分层与原子落盘）、`backend/generate_presets.py`、3 套正式离线绘本（`breath`、`harbor`、`sunshower`）与 `tests/test_api.py`
- [x] 2.5D 渲染引擎与情绪特效（PR #2，合并提交 `8d58e9c`）：`PopUpBookEngine.ts`、`shaders.ts`（正交斜切视差、底边铰链立起、双向书脊曲面翻页、情绪着色与 150 颗 GPU 粒子）、`demo.html` / `demo.ts` 独立验收页

## Gate 2 检查清单

- [x] 前端疗愈交互与多模态总装（`feat/ui`）：三页路由、Russell 2D VA 画板、Web Audio 环境音合成、Web Speech 中文旁白、`503` 离线智能匹配回落、渲染参数透视面板与移动端响应式适配（PR 已提交待合并收尾）
- [x] 全栈验证通过：`npm run build`（exit 0，`3.15s`）、`tests/test_contract.py`（PASS）、`tests/test_api.py`（5/5 OK）、Vite 同源代理与 `503` 回落全通、桌面端与 `375×812` 移动端 9 项截图复核通过（零横向溢出）
- [x] 技术说明文档（`feat/docs`）：依据真实源码与实测数据输出 `docs/tech_notes.md`，同步更新本看板（PR 已提交待合并收尾）
