"""最小契约校验（Gate 0，Python 标准库）。

校验 assets/presets/mock_book/book.json 是否符合 SPEC.md 的绘本 JSON Schema：
- 4 页，stage 顺序为 共情 / 接纳 / 转化 / 希望
- 每页 3 层，id 为 bg / mg / fg，z_depth 严格递增
- 所有 image_url / depth_map_url 指向的文件真实存在
- emotion_va 的 valence / arousal 取值在 0–1 之间

运行：python tests/test_contract.py（仓库根目录）
通过输出 PASS，失败输出 FAIL 并以非零码退出。
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOK_JSON = ROOT / "assets" / "presets" / "mock_book" / "book.json"
LAYERS_DIR = BOOK_JSON.parent / "layers"

EXPECTED_STAGES = ["共情", "接纳", "转化", "希望"]
EXPECTED_LAYER_IDS = ["bg", "mg", "fg"]


def check(condition: bool, message: str, errors: list) -> None:
    if not condition:
        errors.append(message)


def main() -> int:
    errors: list = []

    check(BOOK_JSON.is_file(), f"book.json 不存在：{BOOK_JSON}", errors)
    if errors:
        print("FAIL")
        for e in errors:
            print(f"  - {e}")
        return 1

    book = json.loads(BOOK_JSON.read_text(encoding="utf-8"))
    pages = book.get("pages", [])

    check(len(pages) == 4, f"页数应为 4，实际为 {len(pages)}", errors)
    stages = [p.get("stage") for p in pages]
    check(
        stages == EXPECTED_STAGES,
        f"stage 顺序应为 {EXPECTED_STAGES}，实际为 {stages}",
        errors,
    )

    for page in pages:
        n = page.get("page")
        layers = page.get("layers", [])
        check(len(layers) == 3, f"第 {n} 页层数应为 3，实际为 {len(layers)}", errors)
        ids = [layer.get("id") for layer in layers]
        check(
            ids == EXPECTED_LAYER_IDS,
            f"第 {n} 页层 id 应为 {EXPECTED_LAYER_IDS}，实际为 {ids}",
            errors,
        )
        depths = [layer.get("z_depth") for layer in layers]
        check(
            depths == sorted(depths) and len(set(depths)) == len(depths),
            f"第 {n} 页 z_depth 应严格递增，实际为 {depths}",
            errors,
        )
        for layer in layers:
            for key in ("image_url", "depth_map_url"):
                rel = layer.get(key, "")
                target = LAYERS_DIR / Path(rel).name
                check(
                    bool(rel) and target.is_file(),
                    f"第 {n} 页层 {layer.get('id')} 的 {key}={rel!r} 对应文件不存在：{target}",
                    errors,
                )
        va = page.get("emotion_va", {})
        for key in ("valence", "arousal"):
            v = va.get(key)
            check(
                isinstance(v, (int, float)) and 0 <= v <= 1,
                f"第 {n} 页 emotion_va.{key} 应在 0–1 之间，实际为 {v!r}",
                errors,
            )

    if errors:
        print("FAIL")
        for e in errors:
            print(f"  - {e}")
        return 1

    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
