# 生成窗口图标 PNG（与 assets/icon.svg 同一套几何）
from PIL import Image, ImageDraw

SIZE = 512
SS = 4  # 超采样
S = SIZE * SS

BG = (27, 39, 53, 255)
FG = (169, 201, 236, 255)

img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# 圆角矩形底
radius = int(58 / 256 * S)
draw.rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=BG)


def layer_ellipse(angle: int):
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx = cy = S / 2
    rx = 84 / 256 * S
    ry = 33 / 256 * S
    w = max(2, int(11 / 256 * S))
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=FG, width=w)
    return layer.rotate(angle, resample=Image.BICUBIC, center=(cx, cy))


for angle in (0, 60, 120):
    img.alpha_composite(layer_ellipse(angle))

draw = ImageDraw.Draw(img)


def dot(x, y, r):
    cx = x / 256 * S
    cy = y / 256 * S
    rr = r / 256 * S
    draw.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=FG)


dot(128, 128, 13)
for x, y, r in [(128, 44, 9), (128, 212, 9), (55, 86, 9), (201, 170, 9), (55, 170, 9), (201, 86, 9)]:
    dot(x, y, r)

img = img.resize((SIZE, SIZE), Image.LANCZOS)
img.save("assets/icon.png")
img.resize((256, 256), Image.LANCZOS).save("assets/icon-256.png")
print("icons written")
