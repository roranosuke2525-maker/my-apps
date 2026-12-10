"""アプリのアイコン（夜の藍の地に、月の黄色のマイク）を作る。python3 scripts/make-icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
NIGHT = (30, 36, 64, 255)
MOON = (233, 196, 106, 255)


def icon(size: int, rounded: bool) -> Image.Image:
    s = size * 4  # 縮小してなめらかにする
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0) if rounded else NIGHT)
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle((0, 0, s, s), radius=int(s * 0.22), fill=NIGHT)
    w = int(s * 0.05)
    # マイクの頭
    d.rounded_rectangle((s * 0.40, s * 0.22, s * 0.60, s * 0.56), radius=int(s * 0.10), fill=MOON)
    # 受け
    d.arc((s * 0.30, s * 0.30, s * 0.70, s * 0.66), start=0, end=180, fill=MOON, width=w)
    d.line((s * 0.5, s * 0.66, s * 0.5, s * 0.76), fill=MOON, width=w)
    d.line((s * 0.40, s * 0.77, s * 0.60, s * 0.77), fill=MOON, width=w)
    # 小さな星
    d.ellipse((s * 0.72, s * 0.20, s * 0.78, s * 0.26), fill=MOON)
    return img.resize((size, size), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
icon(192, True).save(OUT / "icon-192.png")
icon(512, False).save(OUT / "icon-512.png")  # maskable 兼用なので全面塗り
icon(180, False).save(OUT / "apple-touch-icon.png")  # iOS が自動で角を丸める
print("icons written to", OUT)
