# STATUS.md —— Gate 0–Gate 3 进度看板

项目：情绪疗愈 2.5D 动态立体绘本生成系统（DDL：第 20 周）
总管：Muse（建骨架 · 定契约 · 审 PR · 提炼文档）

| 关卡 | 负责人 | 本阶段核心任务 | 解锁下一关条件 | 状态 |
|---|---|---|---|---|
| Gate 0 框架就绪 | 总管 Muse（队长确认合并） | 一次性搭建前后端骨架、PopUpBookEngine 占位接口、1 套 Mock 绘本、SPEC.md 与 STATUS.md | main 分支前后端空壳可启动 | ✅ 已完成（2026-12-10） |
| Gate 1 四路并行 | 队长 + 队友 A / B / C | 队长做疗愈 UI；A 做图形学引擎；B 做后端 + 3 套离线预设 + 校验脚本；C 人工定 3 套疗愈故事与画风 | UI 完成、demo.html 特效达标、校验脚本全绿 | 未开始 |
| Gate 2 视觉总装 | 队长（Antigravity）+ 总管 Muse | 队长合并全部分支并在浏览器视觉调优后冻结代码；总管扫描终版源码输出 docs/tech_notes.md | 全流程流畅且技术素材就绪 | 未开始 |
| Gate 3 交付打包 | 队友 C + 全员 | C 用 DSH 轻润色文案，人工完成实验报告、PPT 与 Demo 视频录剪 | 演示视频 / 源码 / 实验文档三件套齐全，第 20 周前提交 | 未开始 |

## Gate 1 前置决策

- 预设 URL 方案 A 已定（2026-12-10，队长拍板）：磁盘 `book.json` 保持相对路径；后端新增 `GET /api/presets/{preset_id}` + StaticFiles 挂载 `/api/assets/presets` 与 `/api/assets/generated`，响应时统一改写为站内根相对 URL；生成绘本落盘 `assets/generated/`（已忽略）；引擎签名不动。已写入 `SPEC.md` 第 3、4、5 节。

## Gate 0 检查清单

- [x] 前端骨架：React + Vite + TypeScript + Three.js，`npm run dev` 可启动
- [x] `frontend/src/graphics/PopUpBookEngine.ts` 占位类（方法签名与 SPEC.md 一致）
- [x] 后端空壳：FastAPI `main.py` + `.env.example`（`/api/health`、`/api/presets`、`/api/generate` 占位 501）
- [x] Mock 绘本：`assets/presets/mock_book/`（4 页 + 16 张占位图）
- [x] 契约校验：`tests/test_contract.py`（PASS）
- [x] `SPEC.md`、`STATUS.md`、`.gitignore`、`README.md`
- [x] 队长确认合并到 `main`（2026-12-10，队长确认后由总管直接推 main：骨架提交 b53931a + 占位图提交 2f5bb0f）
- [x] Gate 0 审查通过（2026-12-10 12:00）：Antigravity 审查 + 总管 12 项复核全过；修了 8 项问题（presets 空目录过滤、契约脚本路径校验失效、depth_map_url 改可选、CORS + `/api` 代理、构建缓存文件、README 页数口径、JSON 格式化、App 舞台情绪同步），SPEC.md 与引擎契约未动；REVIEW-gate0.md 存总管工作区，不进仓库
