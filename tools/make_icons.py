
from PIL import Image, ImageDraw, ImageFont
import os

BASE = r"E:\work\tools\bilibili-collect-save\icons"
PAPER = (232, 228, 216, 255)
SEAL  = (178, 58, 47, 255)

def make(size):
    S = size * 8  # 放大后缩小，获得平滑边缘
    img = Image.new("RGBA", (S, S), (0,0,0,0))
    d = ImageDraw.Draw(img)
    # 纸面底
    d.rounded_rectangle([0,0,S-1,S-1], radius=int(S*0.20), fill=PAPER)
    # 朱红方框
    m = int(S*0.145)
    w = max(2, int(S*0.048))
    d.rounded_rectangle([m,m,S-1-m,S-1-m], radius=int(S*0.045), outline=SEAL, width=w)
    # 字形
    font = None
    for path in [r"C:\Windows\Fonts\simsun.ttc", r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\simhei.ttf"]:
        if os.path.exists(path):
            try:
                font = ImageFont.truetype(path, int(S*0.50))
                break
            except Exception:
                pass
    if font:
        text = "存"
        box = d.textbbox((0,0), text, font=font)
        tw, th = box[2]-box[0], box[3]-box[1]
        d.text(((S-tw)/2 - box[0], (S-th)/2 - box[1]), text, font=font, fill=SEAL)
    return img.resize((size, size), Image.LANCZOS)

for s in (16, 48, 128):
    make(s).save(os.path.join(BASE, f"icon{s}.png"))
print("done")
