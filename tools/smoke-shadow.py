# 1.37 阴影按需更新冒烟：水 / 河重画时不重画阴影；镜头平移时阴影每帧跟着；阴影相机半径随视距变化
from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs=[]
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=1&idle=1'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(2500)   # 无单位：只有水 / 河在重画
    perf = lambda: pg.evaluate('()=>({...window.battle.perf()})')
    r = {}
    a = perf(); pg.wait_for_timeout(3500); c = perf()
    r['still'] = {'renders': c['renders'] - a['renders'], 'shadowUpdates': c['shU'] - a['shU']}
    pg.mouse.move(437, 200); a = perf()
    for i in range(14): pg.evaluate('(d)=>{window.battle.cam.pan(d,0,874)}', 18 if i < 7 else -18); pg.wait_for_timeout(70)   # 用代码平移镜头（拖动手势在无头浏览器里不稳定）
    pg.wait_for_timeout(300); c = perf()
    r['pan'] = {'renders': c['renders'] - a['renders'], 'shadowUpdates': c['shU'] - a['shU']}
    rad = {}
    for cells in (3.5, 7, 11):
        pg.evaluate('(c)=>{const B=window.battle;B.cam.cells=c;B.cam.cellsGoal=null;B.cam.applyFrustum();B.mark()}', cells); pg.wait_for_timeout(900)
        rad[cells] = pg.evaluate('()=>window.battle.world.shadowRadius()')
    r['radius'] = rad
    # 1.38 道路合并：52 个小网格合成 1 个、不投影；几何不变（种子 1：964 个三角形）
    r['roads'] = pg.evaluate('''()=>{const g=window.battle.world.scene.getObjectByName('roads');let meshes=0,cast=0,tri=0;g.traverse(o=>{if(o.isMesh){meshes++;if(o.castShadow)cast++;tri+=(o.geometry.index?o.geometry.index.count:o.geometry.attributes.position.count)/3}});return {meshes,cast,tri,merge:window.battle.world.roadMerge}}''')
    print(json.dumps(r))
    assert r['roads']['meshes'] == 1 and r['roads']['cast'] == 0 and r['roads']['tri'] == 964 and r['roads']['merge']['before'] == 52, ('道路应合成 1 个网格、不投影、三角形不变', r['roads'])
    assert r['still']['renders'] >= 3, ('静止时水 / 河应该还在重画', r['still'])
    assert r['still']['shadowUpdates'] <= 1, ('只有水 / 河重画时不该重画阴影', r['still'])
    assert r['pan']['shadowUpdates'] >= max(2, r['pan']['renders'] * .6), ('平移时阴影应跟着每帧更新', r['pan'])
    assert rad[3.5] < rad[7] < rad[11], ('阴影相机半径应随视距变大', rad)
    assert not errs, errs
    print('阴影按需更新冒烟测试通过 errors:', errs); b.close()
