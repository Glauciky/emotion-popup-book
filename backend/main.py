"""情绪疗愈 2.5D 动态立体绘本生成系统 —— 后端最小空壳（Gate 0）.

轻量 FastAPI 服务，普通笔记本可运行。
严禁引入需高端独显的本地大模型；生成能力在 Gate 1 由队友 B 接入云端 LLM / 生图 API。

启动（在仓库根目录执行）：
    pip install -r backend/requirements.txt
    uvicorn backend.main:app --reload
"""

import json
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="emotion-popup-book backend")

# 允许本地 Vite 前端开发服务器跨域访问后端接口。
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 仓库根目录的 assets/presets/（backend/ 的上一级）。
PRESETS_DIR = Path(__file__).resolve().parent.parent / "assets" / "presets"


@app.get("/api/health")
def health() -> dict:
    """健康检查。"""
    return {"status": "ok"}


@app.get("/api/presets")
def list_presets() -> dict:
    """扫描 assets/presets/ 下的绘本目录，返回可用离线预设列表。

    每个含 book.json 的子目录算一套预设；title / theme 读自 book.json，
    读不到时回落为目录名。
    """
    presets = []
    if PRESETS_DIR.is_dir():
        for preset_dir in sorted(p for p in PRESETS_DIR.iterdir() if p.is_dir()):
            book_json = preset_dir / "book.json"
            if not book_json.is_file():
                continue
            title = preset_dir.name
            theme = ""
            try:
                data = json.loads(book_json.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    title = data.get("title", title)
                    theme = data.get("theme", "")
            except (OSError, ValueError):
                pass
            presets.append({"id": preset_dir.name, "title": title, "theme": theme})
    return {"presets": presets}


@app.post("/api/generate")
def generate() -> dict:
    """生成接口占位：Gate 1 由队友 B 实现，当前版本直接返回 501。

    Gate 1 实现要点（见 SPEC.md）：接收情绪文本，调用云端 LLM API 输出情绪
    VA 值与 4 页疗愈分镜（共情-接纳-转化-希望），再调文生图 API 生成插画与
    分层图 / 深度图。本函数绝不调用任何模型。
    """
    raise HTTPException(
        status_code=501,
        detail="Gate 1 实现：当前版本未接入任何模型",
    )
