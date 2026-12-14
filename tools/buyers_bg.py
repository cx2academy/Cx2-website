"""Draws site/buyers-bg.jpg (and buyers-bg-1200.jpg): an original sunset-over-a-skyline
background for the buyers-list page, so no stock-photo license is needed.
Run: python3 tools/buyers_bg.py   (needs Pillow and numpy)
To use a real photo instead, save it as site/buyers-bg.jpg and site/buyers-bg-1200.jpg."""
import os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 2400, 1350
HORIZON = int(H * 0.58)
random.seed(7)
here = os.path.dirname(os.path.abspath(__file__))

# sky: deep violet at the top, through rose, to a hot orange band at the horizon
stops = [(0.0, (46, 38, 104)), (0.35, (98, 64, 140)), (0.62, (214, 96, 92)), (0.86, (246, 128, 40)), (1.0, (255, 176, 70))]
y = np.linspace(0, 1, HORIZON)[:, None]
sky = np.zeros((HORIZON, 3))
for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
    m = ((y >= p0) & (y <= p1)).ravel()
    t = ((y[m] - p0) / (p1 - p0))
    sky[m] = np.array(c0) + (np.array(c1) - np.array(c0)) * t
img = np.zeros((H, W, 3), dtype=np.uint8)
img[:HORIZON] = sky[:, None, :].astype(np.uint8)
g = np.linspace(0, 1, H - HORIZON)[:, None]
img[HORIZON:] = (np.array((58, 36, 66)) * (1 - g) + np.array((12, 12, 26)) * g)[:, None, :].astype(np.uint8)
im = Image.fromarray(img)
d = ImageDraw.Draw(im)

def towers(x0, x1, base, hmin, hmax, wmin, wmax, color, gap=(4, 30)):
    x = x0
    out = []
    while x < x1:
        w = random.randint(wmin, wmax); h = random.randint(hmin, hmax)
        out.append((x, base - h, x + w, base))
        d.rectangle((x, base - h, x + w, base), fill=color)
        if random.random() < .25:   # a stepped or spired top
            d.rectangle((x + w // 4, base - h - h // 8, x + 3 * w // 4, base - h), fill=color)
        x += w + random.randint(*gap)
    return out

# far skyline: low, hazy, with a taller downtown cluster
towers(0, W, HORIZON, 10, 60, 18, 50, (92, 52, 88), gap=(0, 12))
towers(int(W * .30), int(W * .58), HORIZON, 120, 330, 36, 80, (64, 40, 78), gap=(6, 24))
towers(int(W * .70), int(W * .80), HORIZON, 90, 200, 34, 60, (70, 44, 82), gap=(6, 20))
# city sprawl: thousands of small lights, smaller and denser toward the horizon
for i in range(2200):
    t = random.random() ** 1.6
    yy = HORIZON + 4 + int(t * (H - HORIZON - 4))
    r = 1 + int(t * 2)
    xx = random.randint(0, W)
    c = random.choice([(255, 200, 120), (255, 222, 170), (250, 160, 70), (210, 220, 255)])
    d.ellipse((xx - r, yy - r, xx + r, yy + r), fill=c)
# near rooftops with lit windows, only at the edges so the middle stays calm behind the form
near = towers(0, int(W * .22), H, 220, 420, 120, 240, (16, 15, 30), gap=(0, 30)) + \
       towers(int(W * .80), W, H, 220, 420, 120, 240, (16, 15, 30), gap=(0, 30))
for (a, top, b, bot) in near:
    for wy in range(top + 24, bot, 34):
        for wx in range(a + 16, b - 16, 30):
            if random.random() < .38:
                d.rectangle((wx, wy, wx + 12, wy + 16), fill=random.choice([(255, 196, 110), (255, 214, 150), (250, 170, 80)]))
# a streak of tail lights along a highway
for i in range(120):
    yy = int(H * .93) + random.randint(-6, 6)
    xx = random.randint(0, W)
    d.line((xx, yy, xx + random.randint(60, 260), yy), fill=random.choice([(255, 90, 60), (255, 230, 200)]), width=2)

im = im.filter(ImageFilter.GaussianBlur(4))
im.save(os.path.join(here, "../site/buyers-bg.jpg"), quality=78, progressive=True)
im.resize((1200, 675), Image.LANCZOS).save(os.path.join(here, "../site/buyers-bg-1200.jpg"), quality=78, progressive=True)
print("wrote site/buyers-bg.jpg and site/buyers-bg-1200.jpg")
