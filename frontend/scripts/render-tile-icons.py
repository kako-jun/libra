#!/usr/bin/env python3
# #203 段階 7: 既存の SVG タイルアイコン(TileIcon.tsx のパス。正本の写しは
# src/icons/svgReference.ts)を、黒(#000)単色・背景透明・256x256 の PNG と
# WebP(劣化なし)に描き出す。
# 新しいアイコン(約63種)は imagegen で1枚ずつ作り、採用は人が選ぶ(menu-tree.md §6.5)。
# このスクリプトが変換するのは、段階 7 時点で既にある 9 種だけ(comfort は §6.2 で
# 廃止し、返事は新しい `reply` に差し替わるため変換しない)。
#
# 依存: cairosvg(PNG 描画)と Pillow(WebP 変換・検証)。pip install cairosvg pillow
# 使い方: python3 scripts/render-tile-icons.py
# 出力: src/assets/icons/<key>.png / <key>.webp(どちらも 256x256)

import io
import os
import sys

SIZE = 256
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "assets", "icons")

# TileIcon.tsx(段階 7 より前)のパスデータ。viewBox 0 0 24 24、線の太さ 2.4
# (= 24 マスのうち 2.4 マスぶん。§6.5)、端と角は丸める。
PATHS = {
    "emergency": '<path d="M6 17V11a6 6 0 0 1 12 0v6"/><path d="M4 17h16"/><path d="M10 20.5h4"/><path d="M12 2.5V5"/>',
    "repeat": '<path d="M19.5 12a7.5 7.5 0 1 1-2.6-5.7"/><path d="M20 3.5V7.5H16"/>',
    "yes": '<circle cx="12" cy="12" r="8"/>',
    "no": '<path d="M5.5 5.5 18.5 18.5"/><path d="M18.5 5.5 5.5 18.5"/>',
    "discomfort": '<circle cx="12" cy="12" r="9"/><path d="M8.5 9.5v.5M15.5 9.5v.5"/><path d="M7.5 16.5a5 5 0 0 1 9 0"/>',
    "requests": '<path d="M4 5h16v11H11l-5 4v-4H4z"/><path d="M8.5 10.5h.5M12 10.5h.5M15.5 10.5h.5"/>',
    "letters": '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9.5h18M3 14.5h18M9 4v16M15 4v16"/>',
    # モールスだけは塗りの点を含む(短点は塗り、長点は太い線 3.2)
    "morse": '<circle cx="4.5" cy="12" r="1.6" fill="#000" stroke="none"/><path d="M10.5 12h10" stroke-width="3.2"/>',
    "back": '<path d="M11 5 4 12l7 7"/><path d="M4 12h16"/>',
}


def svg_for(inner: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{SIZE}" height="{SIZE}" '
        'viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.4" '
        f'stroke-linecap="round" stroke-linejoin="round">{inner}</svg>'
    )


def main() -> int:
    import cairosvg
    from PIL import Image

    os.makedirs(OUT_DIR, exist_ok=True)
    for key, inner in PATHS.items():
        png_bytes = cairosvg.svg2png(
            bytestring=svg_for(inner).encode("utf-8"),
            output_width=SIZE,
            output_height=SIZE,
        )
        img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
        # 検証: 256x256、四隅は透明、黒い線がある
        assert img.size == (SIZE, SIZE), (key, img.size)
        for corner in [(0, 0), (SIZE - 1, 0), (0, SIZE - 1), (SIZE - 1, SIZE - 1)]:
            assert img.getpixel(corner)[3] == 0, (key, corner, img.getpixel(corner))
        blacks = sum(1 for r, g, b, a in img.getdata() if a > 200 and r < 40 and g < 40 and b < 40)
        assert blacks > 100, (key, blacks)
        png_path = os.path.join(OUT_DIR, f"{key}.png")
        webp_path = os.path.join(OUT_DIR, f"{key}.webp")
        img.save(png_path, optimize=True)
        img.save(webp_path, lossless=True, method=6)
        # WebP(劣化なし)が PNG と画素一致で戻ることも確かめる
        back = Image.open(webp_path).convert("RGBA")
        assert list(back.getdata()) == list(img.getdata()), key
        print(f"{key}: png {os.path.getsize(png_path)} bytes, webp {os.path.getsize(webp_path)} bytes, black px {blacks}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
