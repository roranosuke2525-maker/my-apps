"""アプリのアイコン（生成りの地に、深緑の蔵と墨の線）を作る。python3 scripts/make-icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
PAPER = (244, 239, 228, 255)
GREEN = (47, 93, 74, 255)
INK = (42, 39, 36, 255)
CREAM = (251, 248, 241, 255)


def icon(size: int, rounded: bool) -> Image.Image:
    s = size * 4  # 縮小してなめらかにする
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0) if rounded else PAPER)
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle((0, 0, s, s), radius=int(s * 0.22), fill=PAPER)
    # 蔵の屋根
    d.polygon([(s * 0.18, s * 0.36), (s * 0.5, s * 0.16), (s * 0.82, s * 0.36)], fill=INK)
    # 蔵の壁
    d.rectangle((s * 0.25, s * 0.36, s * 0.75, s * 0.82), fill=GREEN)
    # 開いた本のページ（中に線）
    d.rounded_rectangle((s * 0.33, s * 0.46, s * 0.67, s * 0.74), radius=int(s * 0.02), fill=CREAM)
    d.line((s * 0.5, s * 0.46, s * 0.5, s * 0.74), fill=GREEN, width=int(s * 0.012))
    for i in range(3):
        y = s * (0.53 + i * 0.06)
        d.line((s * 0.37, y, s * 0.46, y), fill=INK, width=int(s * 0.014))
        d.line((s * 0.54, y, s * 0.63, y), fill=INK, width=int(s * 0.014))
    return img.resize((size, size), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
icon(192, True).save(OUT / "icon-192.png")
icon(512, False).save(OUT / "icon-512.png")  # maskable 兼用なので全面塗り
icon(180, False).save(OUT / "apple-touch-icon.png")  # iOS が自動で角を丸める
print("icons written to", OUT)
