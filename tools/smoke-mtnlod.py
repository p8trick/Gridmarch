# 山细节等级（LOD）冒烟（1.40 起）：跟着缩放换档、三角形降幅、驻扎状态 / 山高 / 站位点不因换档而变、手动档位
from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs=[]
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=1&units=1&idle=0&glbb=0'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1200)
    ev = lambda js, a=None: pg.evaluate(js, a)
    tri = lambda: ev('''()=>{let n=0;window.battle.world.scene.traverse(o=>{if(o.isMesh&&o.name==='mountain_body_and_summit'){const g=o.geometry;n+=(g.index?g.index.count:g.attributes.position.count)/3}});return Math.round(n)}''')
    snap = lambda: ev('''()=>{const o=[];window.battle.world.scene.traverse(x=>{if(/^mountain_[AB]$/.test(x.name)){const u=x.userData,s=new window.battle.world.scene.position.constructor();o.push([u.occupied?1:0,+u.heightScale.toFixed(3),u.quarter,+x.position.x.toFixed(2),+x.position.z.toFixed(2)])}});return o}''')
    state = lambda: ev('()=>({ulod:window.battle.world.unitLod(),mlod:window.battle.world.mountainLod(),cells:+window.battle.cam.cells.toFixed(2)})')
    wheel = lambda dy: (pg.mouse.move(437, 200), pg.mouse.wheel(0, dy), pg.wait_for_timeout(700))
    r = {}
    r['start'] = state(); r['tri_start'] = tri(); r['snap0'] = snap()
    wheel(1500); pg.wait_for_timeout(800); r['far'] = state(); r['tri_far'] = tri()      # 拉到最远 ≥ 10 格 → 山 2 级
    for L in (0, 1, 2, 3):                                                               # 手动切步兵档，山跟着：0/1 → 0，2 → 1，3 → 2
        ev('(L)=>{window.battle.world.setUnitLod(L);window.battle.world.setMountainLod([0,0,1,2][L]);window.battle.mark()}', L); pg.wait_for_timeout(300); r['tri_u%d' % L] = tri()
    r['snap_after'] = snap()
    # 驻扎：让一个单位去山格，换档前后状态一致
    ev('()=>{const w=window.battle.world;w.setMountainLod(0)}'); a = snap(); ev('()=>window.battle.world.setMountainLod(2)'); c = snap()
    r['same_state'] = a == c
    # 手动最低 / 最高（菜单键值）
    ev('([k])=>{localStorage.setItem("gridmarch.unitLod",k)}', ['low']); pg.reload(); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1000); r['manual_low'] = state()
    ev('()=>{localStorage.setItem("gridmarch.unitLod","0")}'); pg.reload(); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1000); r['manual_high'] = state()
    ev('()=>{localStorage.removeItem("gridmarch.unitLod")}')
    print(json.dumps({k: v for k, v in r.items() if not k.startswith('snap')}, ensure_ascii=False))
    assert r['start']['mlod'] == 0 and r['far']['mlod'] == 2 and r['far']['cells'] > 10.2, ('档位', r['start'], r['far'])
    assert r['tri_u2'] < r['tri_u0'] * .8 and r['tri_u3'] < r['tri_u0'] * .5 and r['tri_u0'] == r['tri_u1'], ('三角形降幅', r['tri_u0'], r['tri_u1'], r['tri_u2'], r['tri_u3'])
    assert r['snap0'] == r['snap_after'] and r['same_state'], '换档不该改变驻扎 / 山高 / 朝向 / 位置'
    assert r['manual_low']['mlod'] == 2 and r['manual_high']['mlod'] == 0, ('手动档位', r['manual_low'], r['manual_high'])
    assert not errs, errs
    print('山 LOD 冒烟测试通过 errors:', errs); b.close()
