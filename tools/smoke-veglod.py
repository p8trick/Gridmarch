# 森林 / 沼泽细节等级冒烟（1.41 起）：跟着缩放换档、三角形降幅、场景里始终只有一份沼泽和一份森林、手动档位、换档后树仍随单位避让
from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs=[]
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    URL = 'http://localhost:8099/index.html?go=battle&seed=1&units=1&idle=0'
    def load():
        pg.goto(URL); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1200)
    load()
    ev = lambda js, a=None: pg.evaluate(js, a)
    tri = lambda name: ev('''(n)=>{let t=0,c=0;window.battle.world.scene.children.forEach(g=>{if(g.name===n){c++;g.traverse(o=>{if(o.isMesh&&o.visible){const q=o.geometry;t+=(q.index?q.index.count:q.attributes.position.count)/3}})}});return [Math.round(t),c]}''', name)
    state = lambda: ev('()=>({ulod:window.battle.world.unitLod(),mlod:window.battle.world.mountainLod(),vlod:window.battle.world.vegLod(),cells:+window.battle.cam.cells.toFixed(2)})')
    r = {}
    r['start'] = state(); r['forest0'] = tri('forest_region'); r['swamp0'] = tri('swamp')
    pg.mouse.move(437, 200); pg.mouse.wheel(0, 1500); pg.wait_for_timeout(1500); r['far'] = state()
    r['forest2'] = tri('forest_region'); r['swamp2'] = tri('swamp')
    for L in (1, 0, 2):   # 手动来回切：每档的三角形稳定，场景里始终只有一份
        ev('(L)=>{window.battle.world.setVegLod(L);window.battle.mark()}', L); pg.wait_for_timeout(400); r['forest_L%d' % L] = tri('forest_region'); r['swamp_L%d' % L] = tri('swamp')
    # 森林「区域」在换档后仍按当前单位位置避让（隐藏的树不进区域）：区域里的树数 = 总数 − 被清掉的
    r['records'] = ev('()=>{let n=0;window.battle.world.scene.children.forEach(g=>{if(g.name==="forest_region")n=g.userData.records.length});return n}')
    ev('()=>{window.battle.world.setVegLod(0)}'); pg.wait_for_timeout(300); r['records0'] = ev('()=>{let n=0;window.battle.world.scene.children.forEach(g=>{if(g.name==="forest_region")n=g.userData.records.length});return n}')
    pg.evaluate('()=>{localStorage.setItem("gridmarch.unitLod","low")}'); load(); r['manual_low'] = state()
    pg.evaluate('()=>{localStorage.setItem("gridmarch.unitLod","0")}'); load(); r['manual_high'] = state()
    pg.evaluate('()=>{localStorage.removeItem("gridmarch.unitLod")}')
    print(json.dumps(r, ensure_ascii=False))
    assert r['start']['vlod'] == 0 and r['far']['vlod'] == 2, ('档位', r['start'], r['far'])
    assert r['forest_L0'] == r['forest0'] and r['swamp_L0'] == r['swamp0'], '回到 0 档应与开局逐项一致'
    assert r['forest2'][0] < r['forest0'][0] * .65 and r['swamp2'][0] < r['swamp0'][0] * .55, ('2 档降幅', r['forest0'], r['forest2'], r['swamp0'], r['swamp2'])
    assert r['forest_L1'][0] < r['forest0'][0] * .85 and r['swamp_L1'][0] < r['swamp0'][0] * .8, ('1 档降幅', r['forest_L1'], r['swamp_L1'])
    assert all(r[k][1] == 1 for k in ('forest_L0', 'forest_L1', 'forest_L2', 'swamp_L0', 'swamp_L1', 'swamp_L2')), '场景里应始终只有 1 份森林区域和 1 份沼泽'
    assert r['records'] == r['records0'], ('树数不一致', r['records'], r['records0'])
    assert r['manual_low']['vlod'] == 2 and r['manual_high']['vlod'] == 0, ('手动档位', r['manual_low'], r['manual_high'])
    assert not errs, errs
    print('森林 / 沼泽 LOD 冒烟测试通过 errors:', errs); b.close()
