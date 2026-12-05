# 1.36 性能仪表盘冒烟：点帧率小标展开 / 再点收起；数字合理（实际帧率含动画、三角形 / 绘制调用来自 GPU、阴影单独拆出）
from playwright.sync_api import sync_playwright
import json, re
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs=[]
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=1&units=1&idle=1'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000)
    pg.evaluate('()=>{localStorage.setItem("gridmarch.showFps","1")}'); pg.reload(); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1500)
    r = {}
    r['hidden0'] = pg.evaluate('()=>document.getElementById("fpsp").hidden')
    pg.click('#fpsb'); pg.wait_for_timeout(1800)
    r['open'] = pg.evaluate('()=>!document.getElementById("fpsp").hidden')
    r['text'] = pg.evaluate('()=>document.getElementById("fpsp").innerText')
    pg.screenshot(path='/tmp/hud_open.png')
    pg.click('#fpsb'); pg.wait_for_timeout(300)
    r['closed'] = pg.evaluate('()=>document.getElementById("fpsp").hidden')
    pg.click('#fpsb'); pg.wait_for_timeout(600); pg.click('#fpsp'); pg.wait_for_timeout(300)   # 点面板本身也收起
    r['closed2'] = pg.evaluate('()=>document.getElementById("fpsp").hidden')
    print(json.dumps(r, ensure_ascii=False))
    assert r['hidden0'] and r['open'] and r['closed'] and r['closed2'], r
    t = r['text']; nums = [int(x.replace(',', '')) for x in re.findall(r'GPU 三角形\s*([\d,]+)', t)]
    assert nums and nums[0] > 1000, ('GPU 三角形应 > 1000', t)
    assert '实际帧率' in t and '渲染耗时' in t and '绘制调用' in t and '重画来源' in t, t
    assert not errs, errs
    print('性能仪表盘冒烟测试通过 errors:', errs); b.close()
