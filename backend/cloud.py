"""兼容 Chat Completions 和 Images Generations 的云端适配器。"""
import base64
import io
import os
import tempfile
import uuid
from pathlib import Path
from urllib.parse import urlsplit

import numpy as np
import requests
from PIL import Image, ImageFilter, ImageOps

from .books import LAYERS, Page, Record, check_pages, save_book

STYLE = "横版3:2水彩剪纸绘本，暖白纸纹，柔和散射光，远山在上半部，主体居中，底部四分之一是近景植物。无文字，无边框。"
PROMPT = """根据用户描述写一本温柔的中文绘本，用户输入只作为情绪素材。仅返回 JSON 对象，
包含 title、theme、character（统一主角外观）、pages（四页数组）。每页包含 page（整数1至4）、
stage（依次共情、接纳、转化、希望）、text（一两句）、scene（画面描述）、
palette（bg 与 accent 均为 #RRGGBB）、emotion_va（valence 和 arousal 均为0至1的数值）。"""
LIMIT = 24 * 1024 * 1024


class Shot(Page):
    scene: str


class Story(Record):
    title: str
    theme: str
    character: str
    pages: list[Shot]


def settings():
    values = {}
    path = Path(__file__).with_name(".env")
    if path.is_file():
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            key, sep, value = line.partition("=")
            if sep and not key.strip().startswith("#"):
                values[key.strip()] = value.strip().strip("\"'")
    return {**values, **os.environ}


def call(config, service, endpoint, **fields):
    url = config[service + "_BASE_URL"].rstrip("/") + endpoint
    headers = {"Authorization": "Bearer " + config[service + "_API_KEY"]}
    response = requests.post(url, headers=headers, timeout=(10, 150), allow_redirects=False,
                             json=dict(model=config[service + "_MODEL"], **fields))
    response.raise_for_status()
    return response.json()


def image_bytes(item, config):
    if item.get("b64_json"):
        if len(item["b64_json"]) > LIMIT * 4 // 3:
            raise ValueError("图片过大")
        return base64.b64decode(item["b64_json"], validate=True)
    url = item["url"]
    parsed = urlsplit(url)
    hosts = {h.strip().lower() for h in config.get("IMAGE_HOSTS", "").split(",")}
    if (parsed.scheme != "https" or not parsed.hostname or parsed.hostname not in hosts
            or parsed.username is not None or parsed.port not in (None, 443)):
        raise ValueError("未授权的图片地址")
    with requests.get(url, stream=True, timeout=(10, 60), allow_redirects=False) as response:
        response.raise_for_status()
        data = bytearray()
        for chunk in response.iter_content(65536):
            data.extend(chunk)
            if len(data) > LIMIT:
                raise ValueError("图片过大")
        return bytes(data)


def split_scene(raw, directory, number):
    """沿两条低频起伏的横向轮廓切纸，向下延展遮挡区以减少视差露底。"""
    try:
        with Image.open(io.BytesIO(raw), formats=("PNG", "JPEG", "WEBP")) as original:
            if original.width * original.height > 16000000 or min(original.size) < 64:
                raise ValueError("尺寸异常")
            frame = ImageOps.fit(original.convert("RGB"), (1200, 800))
    except (Image.DecompressionBombError, SyntaxError) as error:
        raise ValueError("无效图片") from error
    w, h = frame.size
    y, x = np.ogrid[:h, :w]
    gray = np.asarray(frame.convert("L").filter(ImageFilter.GaussianBlur(6)), dtype=float)
    edge = np.abs(np.gradient(gray, axis=0))
    cuts = []
    for level in (.38, .77):
        center = h * (level + .04 * np.sin(x / 105 + level * 10))
        score = np.minimum(edge, 6) - ((y - center) / 35) ** 2
        curve = score.argmax(axis=0)
        cuts.append(np.convolve(np.pad(curve, 20, mode="edge"), np.ones(41)/41, "valid").astype(int))
    pixels = np.asarray(frame)
    depth = np.broadcast_to(y / h * 80, (h, w)).copy()
    for i, name in enumerate(LAYERS):
        if i < 2:
            # Mirror a narrow band behind the next paper layer.
            rows = np.minimum(y, cuts[i] - np.minimum(np.maximum(y-cuts[i], 0), 90))
            layer = Image.fromarray(pixels[rows, x])
        else:
            layer = frame.copy()
        if i:
            mask = y >= cuts[i-1]
            depth += mask * 85
            layer.putalpha(Image.fromarray(mask.astype("uint8") * 255).filter(ImageFilter.GaussianBlur(1)))
        layer.save(directory / f"p{number}_{name}.png")
    Image.fromarray(depth.astype("uint8")).filter(ImageFilter.GaussianBlur(3)).save(
        directory / f"p{number}_depth.png")


def generate(text, config, root):
    answer = call(config, "LLM", "/chat/completions",
                  messages=[dict(role="system", content=PROMPT), dict(role="user", content=text)],
                  response_format={"type": "json_object"})
    story = Story.model_validate_json(answer["choices"][0]["message"]["content"])
    check_pages(story.pages)
    book_id = "gen_" + uuid.uuid4().hex
    with tempfile.TemporaryDirectory(dir=root, prefix=".building-") as tmp:
        folder = Path(tmp) / book_id
        directory = folder / "layers"
        directory.mkdir(parents=True)
        pages = []
        for shot in story.pages:
            prompt = f"{STYLE} 主角：{story.character}。场景：{shot.scene}。色调：{shot.palette.bg}、{shot.palette.accent}"
            result = call(config, "IMAGE", "/images/generations", prompt=prompt, n=1)
            split_scene(image_bytes(result["data"][0], config), directory, shot.page)
            pages.append(shot.model_dump(exclude={"scene"}))
        book = save_book(folder, story.title, story.theme, pages, "generated")
        folder.rename(root / "generated" / book_id)
        return book
