# 1.35 步兵细节等级（LOD）冒烟：缩放自动换档、滞后、阵营色保持、三角形降幅、手动档位
from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs=[]
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=1&units=1&idle=0'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1200)
    ev = lambda js, a=None: pg.evaluate(js, a)
    tri = lambda: ev('''()=>{const w=window.battle.world;let inf=0;w.scene.traverse(o=>{if(o.isInstancedMesh&&o.visible&&o.count>0&&!/wheel|track|pad|hull|turret/i.test(o.name)){const g=o.geometry;inf+=(g.index?g.index.count:g.attributes.position.count)/3*o.count}});return Math.round(inf)}''')
    state = lambda: ev('()=>({lod:window.battle.world.unitLod(),cells:+window.battle.cam.cells.toFixed(2)})')
    wheel = lambda dy: (pg.mouse.move(437, 200), pg.mouse.wheel(0, dy), pg.wait_for_timeout(700))
    r = {}
    r['start'] = state()                                   # 默认 7 格 → 自动 1 级
    wheel(-400); wheel(-400); wheel(-400); pg.wait_for_timeout(800); r['zoomIn'] = state()      # 拉近 → 0 级
    wheel(400); r['mid'] = state()                         # 回到约 4.7~6 格：滞后区，不该抖
    wheel(1500); pg.wait_for_timeout(800); r['zoomOut'] = state()   # 拉远 → 2 级
    # 三角形降幅：镜头不动（拉到最远，所有单位都在视野里），手动切 0 / 1 / 2 级各量一次
    for L in (0, 1, 2):
        ev('(L)=>{window.battle.world.setUnitLod(L);window.battle.mark()}', L); pg.wait_for_timeout(400); r['tri%d' % L] = tri()
    # 阵营色：切档后每个单位的蒙皮几何仍带自己阵营
    r['faction'] = ev('''()=>{const w=window.battle.world;let ok=0,bad=0;for(const u of w.units){(u.actors||[]).forEach(a=>{const f=a.unit.userData.faction;a.unit.performanceMeshes.forEach(m=>{const g=m.geometry,mk=g.attributes.factionMask;if(mk&&mk.array.some(x=>x!==0)){if(g.userData.faction===f||(f==='neutral'&&!g.userData.faction))ok++;else bad++}})})}return {ok,bad}}''')
    # 手动档位：最高 / 最低（菜单键值），再回自动
    for mode, key in [('high', '0'), ('low', '2')]:
        ev('([k])=>{localStorage.setItem("gridmarch.unitLod",k)}', [key])
    pg.reload(); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1000)
    r['manual_low'] = state()
    ev('()=>{localStorage.setItem("gridmarch.unitLod","0")}'); pg.reload(); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1000)
    r['manual_high'] = state()
    ev('()=>{localStorage.removeItem("gridmarch.unitLod")}')
    print(json.dumps(r, ensure_ascii=False))
    assert r['start']['lod'] == 1, ('默认 7 格应自动 1 级', r['start'])
    assert r['zoomIn']['lod'] == 0 and r['zoomIn']['cells'] < 5, ('拉近应 0 级', r['zoomIn'])
    assert r['mid']['lod'] in (0, 1), r['mid']
    assert r['zoomOut']['lod'] == 2 and r['zoomOut']['cells'] > 8.8, ('拉远应 2 级', r['zoomOut'])
    assert r['tri1'] < r['tri0'] * .5 and r['tri2'] < r['tri0'] * .4, ('三角形降幅', r['tri0'], r['tri1'], r['tri2'])
    assert r['faction']['bad'] == 0 and r['faction']['ok'] > 5, ('阵营色', r['faction'])
    assert r['manual_low']['lod'] == 2 and r['manual_high']['lod'] == 0, ('手动档位', r['manual_low'], r['manual_high'])
    assert not errs, errs
    print('步兵 LOD 冒烟测试通过 errors:', errs); b.close()
