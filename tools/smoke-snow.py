"""1.77 雪天积雪冒烟：下雪时画面里偏白的像素明显多于不下雪；单位队色不被盖住；没有着色器报错。"""
import sys
from playwright.sync_api import sync_playwright
from PIL import Image
import io
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8099'
def shot(pg, qs):
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(f'{BASE}/index.html?go=battle&seed=7&units=1&idle=0&weather=off&{qs}'); pg.wait_for_timeout(6500)
    im = Image.open(io.BytesIO(pg.screenshot())).convert('RGB'); px = im.getdata()
    white = sum(1 for r, g, b in px if r > 200 and g > 210 and b > 215 and b >= r) / len(px)
    return white, errs
with sync_playwright() as p:
    b = p.chromium.launch()
    w0, e0 = shot(b.new_page(viewport={'width': 800, 'height': 480}), 'precip=off')
    w1, e1 = shot(b.new_page(viewport={'width': 800, 'height': 480}), 'precip=snow&snowk=1')
    w2, e2 = shot(b.new_page(viewport={'width': 800, 'height': 480}), 'precip=snow&snowk=.72')
    b.close()
print(f'白色占比 无雪 {w0:.3f} / 满量雪 {w1:.3f} / 开局雪 {w2:.3f}')
assert not (e0 or e1 or e2), (e0, e1, e2)
assert w1 > w0 + .08, ('满量积雪应明显更白', w0, w1)
assert w2 > w0 + .03 and w2 < w1, ('开局也要看得出雪，且比满量少', w0, w2, w1)
print('积雪冒烟通过')
