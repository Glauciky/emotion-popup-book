# 情绪疗愈 2.5D 动态立体绘本生成系统

计算机图形学 期末大作业（4 人小组，DDL：第 20 周）

用户选一种情绪，系统生成一本 4 页（共情 / 接纳 / 转化 / 希望）的疗愈绘本并“演”出来：分层视差、
立体书翻页、情绪驱动的 GLSL Shader 与粒子氛围，配旁白与音乐。

## 目录结构

```text
emotion-popup-book/
├── frontend/                 React + Vite + TypeScript + Three.js
│   ├── src/ui/               队长独占：疗愈 UI
│   └── src/graphics/         队友 A 独占：PopUpBookEngine 渲染引擎
├── backend/                  队友 B 独占：FastAPI 生成管线
├── assets/presets/           队友 B 独占：离线预设绘本包
│   └── mock_book/            Gate 0 Mock 绘本（4 页）
├── tests/                    队友 B 独占：契约校验脚本
├── docs/                     队友 C 独占：实验报告 / PPT / 视频文案
├── SPEC.md                   技术契约（总管维护，任何人不得擅自改）
├── STATUS.md                 Gate 0–Gate 3 进度看板
└── .gitignore
```

## 快速启动

前端：

```bash
cd frontend
npm install
npm run dev
```

打开 http://localhost:5173 ，可看到 Mock 绘本的占位渲染（Gate 0 为 2D 叠加展示，
Three.js 真实渲染由队友 A 在 Gate 1 接入）。生产构建校验：

```bash
cd frontend
npm run build
```

后端（在**仓库根目录**执行，建议使用虚拟环境 `.venv`）：

```bash
pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --reload
```

- 默认监听 `http://127.0.0.1:8000`（Vite 开发态已将 `/api` 代理到该地址）
- `GET /api/health` → `{"status": "ok"}`
- `GET /api/presets` → 扫描 `assets/presets/` 返回可用预设列表
- `POST /api/generate` → Gate 0 返回 501，Gate 1 由队友 B 实现
- 环境变量：Gate 1 需要配置云端 API Key 时，复制 `backend/.env.example` 为本地 `backend/.env`（已被 `.gitignore` 排除，严禁提交）

契约校验（在仓库根目录执行，仅依赖 Python 标准库）：

```bash
python tests/test_contract.py
```

## 契约与进度

- 技术栈、目录边界、绘本 JSON Schema、引擎方法签名、API 契约、Git 协作规则：见 [SPEC.md](SPEC.md)
- Gate 0–Gate 3 进度看板：见 [STATUS.md](STATUS.md)
