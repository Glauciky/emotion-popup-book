"""磁盘绘本与浏览器绘本之间的边界。"""
import json
import re
from pathlib import Path
from urllib.parse import quote

from pydantic import BaseModel, ConfigDict, Field

ASSETS = Path(__file__).resolve().parents[1] / "assets"
STAGES = ("共情", "接纳", "转化", "希望")
LAYERS = ("bg", "mg", "fg")
ID = re.compile(r"[a-zA-Z0-9_-]+")
COLOR = r"^#[0-9a-fA-F]{6}$"


class Record(BaseModel):
    model_config = ConfigDict(strict=True, str_strip_whitespace=True, str_min_length=1)


class Palette(Record):
    bg: str = Field(pattern=COLOR)
    accent: str = Field(pattern=COLOR)


class Emotion(Record):
    valence: float = Field(ge=0, le=1)
    arousal: float = Field(ge=0, le=1)


class Page(Record):
    page: int
    stage: str
    text: str
    palette: Palette
    emotion_va: Emotion


class Layer(Record):
    id: str
    z_depth: float
    image_url: str
    depth_map_url: str | None = None


class Illustrated(Page):
    layers: list[Layer]


class Book(Record):
    id: str
    title: str
    theme: str
    pages: list[Illustrated]


def check_pages(pages):
    if [(p.page, p.stage) for p in pages] != list(enumerate(STAGES, 1)):
        raise ValueError("分镜顺序错误")


def read_book(folder: Path, kind: str) -> dict:
    source = folder / "book.json"
    if folder.resolve() != folder.absolute() or source.is_symlink():
        raise ValueError("绘本目录异常")
    book = Book.model_validate_json(source.read_bytes())
    if book.id != folder.name or not ID.fullmatch(book.id):
        raise ValueError("绘本编号错误")
    check_pages(book.pages)
    for page in book.pages:
        if [(l.id, l.z_depth) for l in page.layers] != list(zip(LAYERS, (0, .5, 1))):
            raise ValueError("图层错误")
        for layer in page.layers:
            for field in ("image_url", "depth_map_url"):
                rel = getattr(layer, field)
                if rel is None:
                    continue
                if rel.startswith("/") or ".." in rel.split("/") or any(c in rel for c in "\\:\0"):
                    raise ValueError("资源路径错误")
                path = folder / rel
                if not path.resolve().is_relative_to(folder.resolve()) or not path.is_file():
                    raise ValueError("资源不存在")
                url = quote(path.relative_to(folder).as_posix())
                setattr(layer, field, f"/api/assets/{kind}/{book.id}/{url}")
    return book.model_dump(exclude_none=True)


def save_book(folder, title, theme, pages, kind):
    for page in pages:
        prefix = f"layers/p{page['page']}_"
        page["layers"] = [
            dict(id=name, z_depth=i / 2, image_url=prefix + name + ".png",
                 depth_map_url=prefix + "depth.png")
            for i, name in enumerate(LAYERS)
        ]
    data = dict(id=folder.name, title=title, theme=theme, pages=pages)
    (folder / "book.json").write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf8")
    return read_book(folder, kind)
