"""在项目根目录运行 python -m uvicorn backend.main:app。"""
import re
from contextlib import asynccontextmanager

import requests
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import Field

from . import cloud
from .books import ASSETS, ID, Record, read_book


class Input(Record):
    emotion_text: str = Field(max_length=500)


class Assets(StaticFiles):
    async def get_response(self, path, scope):
        if ".." in re.split(r"[/\\]", scope["path"]) or "\\" in scope["path"]:
            raise HTTPException(404)
        return await super().get_response(path, scope)


def create_app(root=ASSETS):
    presets = root / "presets"
    generated = root / "generated"

    @asynccontextmanager
    async def lifespan(app):
        generated.mkdir(exist_ok=True, parents=True)
        yield

    app = FastAPI(title="情绪绘本", lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173",
                       "http://127.0.0.1:5173"], allow_methods=["GET", "POST"], allow_headers=["*"])
    for kind in ("presets", "generated"):
        app.mount("/api/assets/" + kind, Assets(directory=root / kind, check_dir=False))

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    @app.get("/api/presets")
    def index():
        results = []
        for folder in sorted(presets.iterdir()):
            if folder.is_dir() and ID.fullmatch(folder.name):
                try:
                    data = read_book(folder, "presets")
                except (ValueError, OSError, RuntimeError):
                    continue
                results.append({key: data[key] for key in ("id", "title", "theme")})
        return {"presets": results}

    @app.get("/api/presets/{preset_id:path}")
    def detail(preset_id: str):
        if not ID.fullmatch(preset_id):
            raise HTTPException(400, "非法的预设 ID")
        folder = presets / preset_id
        if not (folder / "book.json").is_file():
            raise HTTPException(404, f"预设不存在: {preset_id}")
        try:
            return read_book(folder, "presets")
        except (ValueError, OSError, RuntimeError):
            raise HTTPException(500, f"预设数据格式错误: {preset_id}") from None

    @app.post("/api/generate")
    def generate(body: Input):
        config = cloud.settings()
        if not all(config.get(k + "_API_KEY") for k in ("IMAGE", "LLM")):
            raise HTTPException(503, "未配置云端生成 API Key，请检查 backend/.env")
        try:
            return cloud.generate(body.emotion_text, config, root)
        except requests.Timeout:
            raise HTTPException(504, "云端生成服务调用失败: 请求超时") from None
        except requests.RequestException:
            raise HTTPException(502, "云端生成服务调用失败: 网络或上游接口异常") from None
        except (ValueError, KeyError, IndexError, TypeError, OSError, OverflowError):
            raise HTTPException(502, "云端生成服务调用失败: 请检查模型配置、分镜或图片数据") from None

    return app


app = create_app()
