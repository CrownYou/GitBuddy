# 把赞助二维码重排成和界面融合的样式：
# 只保留白色卡片（二维码 + 名字），去掉绿色背景，四角做圆角，背景透明。
import numpy as np
from PIL import Image, ImageDraw

SRC = ".tmp/sponsor-source.png"
OUT = ".tmp/sponsor-card.png"


def longest_run(row_mask: np.ndarray) -> int:
    """一行里最长的连续 True 长度"""
    padded = np.concatenate(([False], row_mask, [False]))
    diff = np.flatnonzero(padded[1:] != padded[:-1])
    if len(diff) == 0:
        return 0
    return int((diff[1::2] - diff[0::2]).max())


def blocks(mask: np.ndarray):
    """把布尔数组切成连续 True 的区间列表 [(start, end), ...]"""
    result = []
    start = None
    for index, value in enumerate(mask):
        if value and start is None:
            start = index
        elif not value and start is not None:
            result.append((start, index - 1))
            start = None
    if start is not None:
        result.append((start, len(mask) - 1))
    return result


img = Image.open(SRC).convert("RGB")
w, h = img.size
arr = np.asarray(img).astype(int)
white = (arr[:, :, 0] > 232) & (arr[:, :, 1] > 232) & (arr[:, :, 2] > 232)

# 白卡片所在的行：白色占比超过 10%，取最长的一段连续区域
# （二维码那几行黑块多、占比只有 25% 左右；卡片外的绿色是 0%，所以不会连起来）
row_ratio = white.sum(axis=1) / w
row_blocks = blocks(row_ratio > 0.1)
top_y, bottom_y = max(row_blocks, key=lambda item: item[1] - item[0])

band = white[top_y : bottom_y + 1]
col_ratio = band.sum(axis=0) / band.shape[0]
col_blocks = blocks(col_ratio > 0.3)
left_x, right_x = max(col_blocks, key=lambda item: item[1] - item[0])

card = img.crop((left_x, top_y, right_x + 1, bottom_y + 1))

radius = 22
mask = Image.new("L", card.size, 0)
ImageDraw.Draw(mask).rounded_rectangle(
    [0, 0, card.size[0] - 1, card.size[1] - 1], radius=radius, fill=255
)

out = card.convert("RGBA")
out.putalpha(mask)

# 纯白太扎眼：换成柔和的纸色，和深色界面放一起不刺眼（对比度仍然足够扫码）
pixels = np.asarray(out).copy()
is_white = (pixels[:, :, 0] > 246) & (pixels[:, :, 1] > 246) & (pixels[:, :, 2] > 246)
pixels[is_white] = [238, 242, 247, 255]
out = Image.fromarray(pixels, "RGBA")

if out.size[0] > 520:
    ratio = 520 / out.size[0]
    out = out.resize((520, int(out.size[1] * ratio)), Image.LANCZOS)

out.save(OUT)
print(f"card {out.size[0]}x{out.size[1]} -> {OUT}")
