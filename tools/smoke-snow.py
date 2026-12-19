"""1.77 雪天积雪冒烟：下雪时画面里偏白的像素明显多于不下雪；没有着色器报错。1.78：沙漠 / 沼泽格在积雪许可图里是 0，普通格是 255；开局雪量下平原几乎盖满。"""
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
    pg = b.new_page(viewport={'width': 800, 'height': 480}); pg.goto(f'{BASE}/index.html?go=battle&seed=7&units=1&idle=0&weather=off'); pg.wait_for_timeout(5000)
    mk = pg.evaluate('''async()=>{const C=await import('/src/game/cloud-fx.js');const d=C.CU.uSnowMask.value.image.data;const at=(x,z)=>d[((z+33)*66+(x+33))*4];
        return {swamp:at(-8,-5),plain:at(30,30),blockedCount:Array.from(d).filter((v,i)=>i%4==0&&v==0).length}}''')
    pg = b.new_page(viewport={'width': 800, 'height': 480}); pg.goto(f'{BASE}/index.html?go=battle&seed=7&units=1&idle=0&weather=off&precip=snow&snowk=1'); pg.wait_for_timeout(4500)
    nu = pg.evaluate('''()=>{const B=window.battle,g=B.game;g.funds[0]=99999;g.built.clear();const fs=[];for(const k in g.owners){const [x,y]=k.split(',').map(Number);if(g.owners[k]===0&&g.terrain[y][x]==='factory'&&!g.units.some(u=>u.x===x&&u.y===y))fs.push([x,y])}
        const made=[];['at','tank','arty','apc'].forEach((t,i)=>{if(fs[i]){const r=B.produce(t,fs[i][0],fs[i][1]);made.push(t+':'+(r.ok?'ok':r.err))}});return made}''')
    pg.wait_for_timeout(2500)
    bad = pg.evaluate('''()=>{const W=window.battle.world;let n=0,bad=0;for(const u of W.units)u.holder.traverse(o=>{if(o.isMesh&&o.material)for(const m of [].concat(o.material)){n++;if(!m.userData.noSnow)bad++}});return {n,bad}}''')
    b.close()
assert bad['n'] > 10 and bad['bad'] == 0, ('所有作战部队（含新生产的反坦克兵 / 战车）材质都要标 noSnow', nu, bad)
assert mk['swamp'] == 0, ('第一关 (-8,-5) 是沼泽格，不许积雪', mk)
assert mk['plain'] == 255 and mk['blockedCount'] >= 10, ('图外 / 普通格允许积雪，沙漠也要在图里', mk)
print(f'白色占比 无雪 {w0:.3f} / 满量雪 {w1:.3f} / 开局雪 {w2:.3f}')
assert not (e0 or e1 or e2), (e0, e1, e2)
assert w1 > w0 + .08, ('满量积雪应明显更白', w0, w1)
assert w2 > w0 + .03 and w2 < w1, ('开局也要看得出雪，且比满量少', w0, w2, w1)
print('积雪冒烟通过', bad)
