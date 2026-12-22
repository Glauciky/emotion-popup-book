"""离线绘本契约校验（Python 标准库）。HTTP 接口另见 test_api.py。

校验 assets/presets/ 下各预设（必须包含 mock_book）的 book.json 是否符合 SPEC.md
第 3 节的绘本 JSON Schema：
- 顶层包含非空字符串 id / title / theme（且 id 与目录名一致）
- 4 页，page 依次为 1–4，stage 顺序为 共情 / 接纳 / 转化 / 希望，text 非空
- 每页 3 层，id 依次为 bg / mg / fg，z_depth 依次为 0.0 / 0.5 / 1.0（严格递增）
- image_url（必填）与 depth_map_url（可省略）为相对 book.json 所在目录的路径且文件存在
- palette.bg / palette.accent 为 #RRGGBB 颜色
- emotion_va 的 valence / arousal 为 0–1 数值

运行：python tests/test_contract.py（仓库根目录）
通过输出 PASS，失败输出 FAIL 并以非零码退出。
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PRESETS_DIR = ROOT / "assets" / "presets"
MOCK_BOOK_JSON = PRESETS_DIR / "mock_book" / "book.json"

EXPECTED_STAGES = ["共情", "接纳", "转化", "希望"]
EXPECTED_LAYER_IDS = ["bg", "mg", "fg"]
EXPECTED_Z_DEPTHS = [0.0, 0.5, 1.0]
HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


def check(condition: bool, message: str, errors: list[str]) -> None:
    if not condition:
        errors.append(message)


def is_number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def validate_relative_asset(
    book_dir: Path,
    rel: object,
    label: str,
    errors: list[str],
) -> None:
    if not isinstance(rel, str) or not rel.strip():
        errors.append(f"{label} 必须为非空相对路径，实际为 {rel!r}")
        return
    rel_path = Path(rel)
    if rel_path.is_absolute() or ".." in rel.split("/") or any(c in rel for c in "\\:\0"):
        errors.append(f"{label} 必须使用安全的 POSIX 相对路径：{rel!r}")
        return
    resolved_root = book_dir.resolve()
    resolved_target = (book_dir / rel_path).resolve()
    try:
        resolved_target.relative_to(resolved_root)
    except ValueError:
        errors.append(f"{label} 路径越界（超出 book.json 所在目录）：{rel!r}")
        return
    check(
        resolved_target.is_file(),
        f"{label}={rel!r} 对应文件不存在：{resolved_target}",
        errors,
    )


def validate_book(book_json: Path, errors: list[str]) -> None:
    preset_id = book_json.parent.name
    prefix = f"[{preset_id}] "
    check(bool(re.fullmatch(r"[a-zA-Z0-9_-]+", preset_id)), prefix + "非法 ID", errors)

    try:
        book = json.loads(book_json.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        errors.append(f"{prefix}book.json 读取或解析失败：{exc}")
        return

    if not isinstance(book, dict):
        errors.append(f"{prefix}book.json 顶层必须为 JSON 对象")
        return

    for field in ("id", "title", "theme"):
        val = book.get(field)
        check(
            isinstance(val, str) and bool(val.strip()),
            f"{prefix}顶层字段 {field} 必须为非空字符串，实际为 {val!r}",
            errors,
        )
    if isinstance(book.get("id"), str):
        check(
            book["id"] == preset_id,
            f"{prefix}顶层 id ({book['id']!r}) 应与目录名 ({preset_id!r}) 一致",
            errors,
        )

    pages = book.get("pages")
    if not isinstance(pages, list):
        errors.append(f"{prefix}pages 必须为数组")
        return

    check(len(pages) == 4, f"{prefix}页数应为 4，实际为 {len(pages)}", errors)
    stages = [p.get("stage") if isinstance(p, dict) else None for p in pages]
    check(
        stages == EXPECTED_STAGES,
        f"{prefix}stage 顺序应为 {EXPECTED_STAGES}，实际为 {stages}",
        errors,
    )
    page_nums = [p.get("page") if isinstance(p, dict) else None for p in pages]
    check(
        all(type(n) is int for n in page_nums) and page_nums == [1, 2, 3, 4],
        f"{prefix}page 编号应为 [1, 2, 3, 4]，实际为 {page_nums}",
        errors,
    )

    for idx, page in enumerate(pages, start=1):
        if not isinstance(page, dict):
            errors.append(f"{prefix}第 {idx} 页必须为 JSON 对象")
            continue

        n = page.get("page", idx)
        text = page.get("text")
        check(
            isinstance(text, str) and bool(text.strip()),
            f"{prefix}第 {n} 页 text 必须为非空字符串",
            errors,
        )

        layers = page.get("layers")
        if not isinstance(layers, list):
            errors.append(f"{prefix}第 {n} 页 layers 必须为数组")
            layers = []

        check(
            len(layers) == 3,
            f"{prefix}第 {n} 页层数应为 3，实际为 {len(layers)}",
            errors,
        )
        ids = [layer.get("id") if isinstance(layer, dict) else None for layer in layers]
        check(
            ids == EXPECTED_LAYER_IDS,
            f"{prefix}第 {n} 页层 id 应为 {EXPECTED_LAYER_IDS}，实际为 {ids}",
            errors,
        )

        depths = [
            layer.get("z_depth") if isinstance(layer, dict) else None
            for layer in layers
        ]
        all_numeric = all(is_number(d) for d in depths)
        strictly_inc = all_numeric and all(
            depths[i] < depths[i + 1] for i in range(len(depths) - 1)
        )
        check(
            strictly_inc and depths == EXPECTED_Z_DEPTHS,
            f"{prefix}第 {n} 页 z_depth 应为 {EXPECTED_Z_DEPTHS}（严格递增），实际为 {depths}",
            errors,
        )

        for layer in layers:
            if not isinstance(layer, dict):
                errors.append(f"{prefix}第 {n} 页存在非对象图层定义")
                continue
            layer_id = layer.get("id")
            validate_relative_asset(
                book_json.parent,
                layer.get("image_url"),
                f"{prefix}第 {n} 页层 {layer_id} 的 image_url",
                errors,
            )
            if "depth_map_url" in layer and layer["depth_map_url"] is not None:
                validate_relative_asset(
                    book_json.parent,
                    layer["depth_map_url"],
                    f"{prefix}第 {n} 页层 {layer_id} 的 depth_map_url",
                    errors,
                )

        palette = page.get("palette")
        if not isinstance(palette, dict):
            errors.append(f"{prefix}第 {n} 页 palette 必须为 JSON 对象")
        else:
            for color_key in ("bg", "accent"):
                color_val = palette.get(color_key)
                check(
                    isinstance(color_val, str) and bool(HEX_COLOR_RE.match(color_val)),
                    f"{prefix}第 {n} 页 palette.{color_key} 应为 #RRGGBB 颜色，实际为 {color_val!r}",
                    errors,
                )

        va = page.get("emotion_va")
        if not isinstance(va, dict):
            errors.append(f"{prefix}第 {n} 页 emotion_va 必须为 JSON 对象")
        else:
            for key in ("valence", "arousal"):
                v = va.get(key)
                check(
                    is_number(v) and 0 <= v <= 1,
                    f"{prefix}第 {n} 页 emotion_va.{key} 应在 0–1 之间，实际为 {v!r}",
                    errors,
                )


def main() -> int:
    errors: list[str] = []

    check(MOCK_BOOK_JSON.is_file(), f"mock_book/book.json 不存在：{MOCK_BOOK_JSON}", errors)
    if errors:
        print("FAIL")
        for e in errors:
            print(f"  - {e}")
        return 1

    preset_books = sorted(
        p / "book.json"
        for p in PRESETS_DIR.iterdir()
        if p.is_dir() and (p / "book.json").is_file()
    )
    for name in ("breath", "harbor", "sunshower"):
        check((PRESETS_DIR / name / "book.json").is_file(), f"缺少离线包 {name}", errors)
    for book_json in preset_books:
        validate_book(book_json, errors)
        if book_json.parent.name in ("breath", "harbor", "sunshower"):
            for page in range(1, 5):
                for kind in (*EXPECTED_LAYER_IDS, "depth"):
                    file = book_json.parent / "layers" / f"p{page}_{kind}.png"
                    check(file.is_file() and file.stat().st_size > 0, f"缺少有效图片 {file}", errors)

    if errors:
        print("FAIL")
        for e in errors:
            print(f"  - {e}")
        return 1

    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
